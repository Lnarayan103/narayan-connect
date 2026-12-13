import { randomUUID } from 'node:crypto';
import { db } from '../db/database';
export function audit(action: string, result: string, ownerId?: string, actorDeviceId?: string, details?: unknown) {
  db.prepare(`INSERT INTO audit_logs (id,owner_id,actor_device_id,action,result,details_json) VALUES (?,?,?,?,?,?)`)
    .run(randomUUID(), ownerId ?? null, actorDeviceId ?? null, action, result, details === undefined ? null : JSON.stringify(details));
}
