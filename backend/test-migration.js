const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Database = require('./node_modules/better-sqlite3');
const root = __dirname;
const source = path.join(root, 'data', 'narayan-connect-v1.pre-fix-backup.sqlite');
const target = path.join(root, 'data', 'narayan-connect-migration-test.sqlite');
for (const suffix of ['', '-wal', '-shm']) {
  const file = target + suffix;
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
}
fs.copyFileSync(source, target);
process.env.DATABASE_PATH = target;
process.env.JWT_SECRET = 'test-secret-that-is-at-least-forty-eight-characters-long';
process.env.BOOTSTRAP_SECRET = 'test-bootstrap-secret-that-is-long-enough';
process.env.HOST = '127.0.0.1';
process.env.PORT = '18765';
const migrated = require('./dist/db/database.js').db;
const networkColumns = migrated.prepare('PRAGMA table_info(network_interfaces)').all().map(x => x.name);
const callColumns = migrated.prepare('PRAGMA table_info(call_requests)').all().map(x => x.name);
const deviceColumns = migrated.prepare('PRAGMA table_info(devices)').all().map(x => x.name);
const loginAccountsTable = migrated.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='login_accounts'").get();
assert.ok(networkColumns.includes('device_id'), 'network_interfaces.device_id migration missing');
assert.ok(callColumns.includes('client_request_id'), 'call_requests.client_request_id migration missing');
assert.ok(deviceColumns.includes('login_account_id'), 'devices.login_account_id migration missing');
assert.ok(loginAccountsTable, 'login_accounts table missing');
const loginColumns = migrated.prepare('PRAGMA table_info(login_accounts)').all().map(x => x.name);
assert.ok(loginColumns.includes('password_hash') && loginColumns.includes('password_salt'), 'password hash columns missing');
const commandTable = migrated.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='gateway_commands'").get();
assert.ok(commandTable, 'gateway_commands table missing');
const originalCounts = new Database(source, { readonly: true });
const migratedOwners = migrated.prepare('SELECT COUNT(*) AS count FROM owners').get().count;
const sourceOwners = originalCounts.prepare('SELECT COUNT(*) AS count FROM owners').get().count;
assert.equal(migratedOwners, sourceOwners, 'owner rows changed during migration');
const migratedDevices = migrated.prepare('SELECT COUNT(*) AS count FROM devices').get().count;
const sourceDevices = originalCounts.prepare('SELECT COUNT(*) AS count FROM devices').get().count;
assert.equal(migratedDevices, sourceDevices, 'device rows changed during migration');
console.log(JSON.stringify({ migration: 'PASS', networkDeviceColumn: true, callIdempotencyColumn: true, commandQueueTable: true, ownersPreserved: migratedOwners, devicesPreserved: migratedDevices }));
migrated.close();
originalCounts.close();
for (const suffix of ['', '-wal', '-shm']) {
  const file = target + suffix;
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
}
