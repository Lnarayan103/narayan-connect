import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env';

const dbPath = path.resolve(env.DATABASE_PATH);
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = NORMAL');

db.exec(`
CREATE TABLE IF NOT EXISTS owners (
  id TEXT PRIMARY KEY, display_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  name TEXT NOT NULL, device_type TEXT NOT NULL CHECK(device_type IN ('windows_host','master_android','client_android')),
  role TEXT NOT NULL CHECK(role IN ('owner','master','client','guest')),
  platform TEXT, model TEXT, app_version TEXT, public_key TEXT,
  status TEXT NOT NULL DEFAULT 'offline' CHECK(status IN ('online','offline','revoked')),
  last_seen TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_devices_owner ON devices(owner_id);
CREATE TABLE IF NOT EXISTS device_tokens (
  jti TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS owner_refresh_sessions (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_owner_refresh_sessions_device
  ON owner_refresh_sessions(device_id, expires_at);
CREATE TABLE IF NOT EXISTS pairing_tokens (
  token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  requested_role TEXT NOT NULL CHECK(requested_role IN ('master','client','guest')),
  expires_at INTEGER NOT NULL, used_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS device_permissions (
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  permission TEXT NOT NULL, allowed INTEGER NOT NULL DEFAULT 0 CHECK(allowed IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(device_id, permission)
);
CREATE TABLE IF NOT EXISTS gateway_profiles (
  device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  adapter TEXT NOT NULL DEFAULT 'none', capabilities_json TEXT NOT NULL DEFAULT '{}',
  state TEXT NOT NULL DEFAULT 'unverified', last_reported_at TEXT
);
CREATE TABLE IF NOT EXISTS network_interfaces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, address TEXT,
  state TEXT NOT NULL DEFAULT 'unknown', is_default INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS network_sessions (
  id TEXT PRIMARY KEY, device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
  interface_id TEXT, mode TEXT NOT NULL, state TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, ended_at TEXT
);
CREATE TABLE IF NOT EXISTS usage_records (
  id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  upload_bytes INTEGER NOT NULL DEFAULT 0, download_bytes INTEGER NOT NULL DEFAULT 0,
  sample_key TEXT, recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_usage_device_time ON usage_records(device_id, recorded_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_sample ON usage_records(device_id, sample_key) WHERE sample_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS call_requests (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES devices(id), gateway_id TEXT NOT NULL REFERENCES devices(id), gateway_call_id TEXT,
  direction TEXT NOT NULL CHECK(direction IN ('outgoing','incoming')),
  phone_number_hash TEXT, status TEXT NOT NULL, failure_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS gateway_events (
  event_id TEXT PRIMARY KEY, gateway_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS call_events (
  id TEXT PRIMARY KEY, call_id TEXT NOT NULL REFERENCES call_requests(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL, payload_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  sender_device_id TEXT NOT NULL REFERENCES devices(id), receiver_device_id TEXT NOT NULL REFERENCES devices(id),
  encrypted_payload TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, read_at TEXT
);
CREATE TABLE IF NOT EXISTS file_transfers (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  sender_device_id TEXT NOT NULL REFERENCES devices(id), receiver_device_id TEXT NOT NULL REFERENCES devices(id),
  file_name TEXT NOT NULL, mime_type TEXT, file_size INTEGER NOT NULL, sha256 TEXT,
  state TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS automation_rules (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  name TEXT NOT NULL, trigger_type TEXT NOT NULL, condition_json TEXT NOT NULL DEFAULT '{}',
  action_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS app_settings (
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  setting_key TEXT NOT NULL, setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(owner_id, setting_key)
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY, owner_id TEXT REFERENCES owners(id) ON DELETE SET NULL,
  actor_device_id TEXT, action TEXT NOT NULL, result TEXT NOT NULL,
  details_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at);
`);

// Forward-only, idempotent migrations. Existing owner/device/token records remain untouched.
const columns = (table: string) => new Set(
  (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((column) => column.name),
);

// Managed Master/Client login accounts. Password material is scrypt-hashed; plaintext is never stored.
db.exec(`
CREATE TABLE IF NOT EXISTS login_accounts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  username_norm TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('master','client')),
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_id, username_norm)
);
`);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_login_accounts_username_norm ON login_accounts(username_norm)');
const deviceColumns = columns('devices');
if (!deviceColumns.has('login_account_id')) {
  db.exec('ALTER TABLE devices ADD COLUMN login_account_id TEXT REFERENCES login_accounts(id) ON DELETE SET NULL');
}
if (!deviceColumns.has('battery_percent')) {
  db.exec('ALTER TABLE devices ADD COLUMN battery_percent INTEGER CHECK(battery_percent BETWEEN 0 AND 100)');
}
if (!deviceColumns.has('connection')) {
  db.exec("ALTER TABLE devices ADD COLUMN connection TEXT CHECK(connection IN ('wifi','usb','ethernet','unknown'))");
}
// Existing Client devices receive an explicit disabled toggle; the Owner must opt in.
db.prepare(`INSERT OR IGNORE INTO device_permissions (device_id,permission,allowed)
  SELECT id,'network.report',0 FROM devices WHERE role='client'`).run();

const networkColumns = columns('network_interfaces');
if (!networkColumns.has('device_id')) {
  db.exec('ALTER TABLE network_interfaces ADD COLUMN device_id TEXT REFERENCES devices(id) ON DELETE CASCADE');
}
const callColumns = columns('call_requests');
if (!callColumns.has('client_request_id')) {
  db.exec('ALTER TABLE call_requests ADD COLUMN client_request_id TEXT');
}
db.exec(`
CREATE INDEX IF NOT EXISTS idx_network_interfaces_device ON network_interfaces(device_id, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_call_request_idempotency
  ON call_requests(owner_id, device_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_calls_gateway_session ON call_requests(gateway_id, gateway_call_id);
CREATE TABLE IF NOT EXISTS gateway_commands (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  gateway_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  requested_by_device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  call_id TEXT REFERENCES call_requests(id) ON DELETE SET NULL,
  command_type TEXT NOT NULL CHECK(command_type IN ('dial','answer','reject','hangup')),
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','executing','succeeded','failed','expired')),
  expires_at INTEGER NOT NULL,
  acknowledged_at TEXT,
  completed_at TEXT,
  result_json TEXT,
  failure_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_gateway_commands_pending ON gateway_commands(gateway_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_gateway_commands_call ON gateway_commands(call_id);
`);
