import { Router } from 'express';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/database';
import { requireDevice, requireOwner } from '../middleware/auth';
import { issueDeviceToken } from '../services/tokens';
import { audit } from '../services/audit';

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().trim().min(3).max(64),
  password: z.string().min(10).max(200),
  deviceName: z.string().trim().min(1).max(80),
  deviceType: z.enum(['master_android', 'client_android']),
  platform: z.string().max(80).optional(),
  model: z.string().max(100).optional(),
  appVersion: z.string().max(40).optional(),
});

const accountSchema = z.object({
  username: z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  displayName: z.string().trim().min(1).max(80),
  role: z.enum(['master', 'client']),
  password: z.string().min(10).max(200),
});

function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function safeAccount(row: any) {
  return { id: row.id, username: row.username, displayName: row.display_name, role: row.role,
    enabled: !!row.enabled, createdAt: row.created_at, updatedAt: row.updated_at };
}

authRouter.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR' });
  const p = parsed.data;
  const account = db.prepare(`SELECT * FROM login_accounts WHERE username_norm=?`).get(p.username.toLowerCase()) as any;
  if (!account || !account.enabled || account.role !== (p.deviceType === 'master_android' ? 'master' : 'client')) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS' });
  }
  const candidate = scryptSync(p.password, account.password_salt, 64);
  const stored = Buffer.from(account.password_hash, 'hex');
  if (candidate.length !== stored.length || !timingSafeEqual(candidate, stored)) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS' });
  }

  const deviceId = randomUUID();
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO devices (id,owner_id,name,device_type,role,platform,model,app_version,status,last_seen,login_account_id)
      VALUES (?,?,?,?,?,?,?,?, 'online',CURRENT_TIMESTAMP,?)`)
      .run(deviceId, account.owner_id, p.deviceName, p.deviceType, account.role, p.platform ?? 'Android', p.model ?? null, p.appVersion ?? null, account.id);
    db.prepare('INSERT INTO gateway_profiles (device_id,adapter,state) VALUES (?,?,?)')
      .run(deviceId, 'none', account.role === 'master' ? 'unverified' : 'not_applicable');
    const permissions = account.role === 'master'
      ? ['gateway.report','gateway.call_events','network.report']
      : ['network.access','call.outgoing','call.history','messages.send','files.read','files.write','messages.read'];
    const ins = db.prepare('INSERT INTO device_permissions (device_id,permission,allowed) VALUES (?,?,1)');
    for (const permission of permissions) ins.run(deviceId, permission);
    // Network reporting is opt-in for Client devices; the Owner can enable it per device.
    if (account.role === 'client') {
      db.prepare('INSERT INTO device_permissions (device_id,permission,allowed) VALUES (?,?,0)')
        .run(deviceId, 'network.report');
    }
  });
  tx();
  const token = issueDeviceToken(deviceId, account.owner_id, account.role);
  audit('auth.device_login','success',account.owner_id,deviceId,{role:account.role,accountId:account.id});
  res.status(200).json({ device: { id: deviceId, name: p.deviceName, role: account.role, deviceType: p.deviceType }, ...token });
});

authRouter.get('/accounts', requireDevice, requireOwner, (req, res) => {
  const rows = db.prepare('SELECT id,username,display_name,role,enabled,created_at,updated_at FROM login_accounts WHERE owner_id=? ORDER BY created_at DESC')
    .all(req.device!.ownerId);
  res.json({ accounts: rows.map(safeAccount) });
});

authRouter.post('/accounts', requireDevice, requireOwner, (req, res) => {
  const parsed = accountSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
  const p = parsed.data;
  const credentials = hashPassword(p.password);
  const id = randomUUID();
  try {
    db.prepare(`INSERT INTO login_accounts (id,owner_id,username,username_norm,display_name,role,password_salt,password_hash,enabled)
      VALUES (?,?,?,?,?,?,?,?,1)`).run(id, req.device!.ownerId, p.username, p.username.toLowerCase(), p.displayName, p.role, credentials.salt, credentials.hash);
  } catch {
    return res.status(409).json({ error: 'USERNAME_ALREADY_EXISTS' });
  }
  audit('auth.account_created','success',req.device!.ownerId,req.device!.id,{accountId:id,role:p.role});
  const row = db.prepare('SELECT id,username,display_name,role,enabled,created_at,updated_at FROM login_accounts WHERE id=?').get(id);
  res.status(201).json({ account: safeAccount(row) });
});

authRouter.patch('/accounts/:id', requireDevice, requireOwner, (req, res) => {
  const schema = z.object({ displayName: z.string().trim().min(1).max(80).optional(), enabled: z.boolean().optional(), password: z.string().min(10).max(200).optional() }).refine(v => Object.keys(v).length > 0);
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR' });
  const current = db.prepare('SELECT id FROM login_accounts WHERE id=? AND owner_id=?').get(req.params.id, req.device!.ownerId);
  if (!current) return res.status(404).json({ error: 'ACCOUNT_NOT_FOUND' });
  const p = parsed.data;
  const fields: string[] = []; const values: any[] = [];
  if (p.displayName !== undefined) { fields.push('display_name=?'); values.push(p.displayName); }
  if (p.enabled !== undefined) { fields.push('enabled=?'); values.push(p.enabled ? 1 : 0); }
  if (p.password !== undefined) { const h = hashPassword(p.password); fields.push('password_salt=?','password_hash=?'); values.push(h.salt,h.hash); }
  fields.push('updated_at=CURRENT_TIMESTAMP');
  values.push(req.params.id, req.device!.ownerId);
  db.prepare(`UPDATE login_accounts SET ${fields.join(',')} WHERE id=? AND owner_id=?`).run(...values);
  if (p.enabled === false || p.password !== undefined) {
    db.prepare(`UPDATE device_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE device_id IN
      (SELECT id FROM devices WHERE login_account_id=?) AND revoked_at IS NULL`).run(req.params.id);
    db.prepare(`UPDATE devices SET status=? WHERE login_account_id=?`)
      .run(p.enabled === false ? 'revoked' : 'offline', req.params.id);
  }
  audit('auth.account_updated','success',req.device!.ownerId,req.device!.id,{accountId:req.params.id,disabled:p.enabled===false,passwordChanged:p.password!==undefined});
  res.json({ ok: true });
});

authRouter.delete('/accounts/:id', requireDevice, requireOwner, (req, res) => {
  const row = db.prepare('SELECT id FROM login_accounts WHERE id=? AND owner_id=?').get(req.params.id, req.device!.ownerId);
  if (!row) return res.status(404).json({ error: 'ACCOUNT_NOT_FOUND' });
  db.prepare(`UPDATE device_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE device_id IN
    (SELECT id FROM devices WHERE login_account_id=?) AND revoked_at IS NULL`).run(req.params.id);
  db.prepare(`UPDATE devices SET status='revoked' WHERE login_account_id=?`).run(req.params.id);
  db.prepare('DELETE FROM login_accounts WHERE id=? AND owner_id=?').run(req.params.id, req.device!.ownerId);
  audit('auth.account_deleted','success',req.device!.ownerId,req.device!.id,{accountId:req.params.id});
  res.json({ ok: true });
});

// Long-lived Owner dashboard session. Only a hash of the rotating refresh secret is stored server-side.
const OWNER_REFRESH_TTL_SECONDS = 90 * 24 * 60 * 60;
const refreshSchema = z.object({ refreshToken: z.string().min(40).max(256) });

authRouter.post('/session/enroll', requireDevice, requireOwner, (req,res) => {
  const refreshToken = randomBytes(48).toString('base64url');
  const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
  const expiresAt = Math.floor(Date.now()/1000) + OWNER_REFRESH_TTL_SECONDS;
  db.prepare("UPDATE owner_refresh_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE device_id=? AND revoked_at IS NULL")
    .run(req.device!.id);
  db.prepare('INSERT INTO owner_refresh_sessions (id,device_id,token_hash,expires_at) VALUES (?,?,?,?)')
    .run(randomUUID(), req.device!.id, tokenHash, expiresAt);
  res.status(201).json({ refreshToken, refreshExpiresAt: new Date(expiresAt*1000).toISOString() });
});

authRouter.post('/session/refresh', (req,res) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error:'VALIDATION_ERROR' });
  const tokenHash = createHash('sha256').update(parsed.data.refreshToken).digest('hex');
  const now = Math.floor(Date.now()/1000);
  const session = db.prepare(`
    SELECT s.id AS session_id,d.id AS device_id,d.owner_id,d.role
    FROM owner_refresh_sessions s
    JOIN devices d ON d.id=s.device_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?
      AND d.role='owner' AND d.status!='revoked'
  `).get(tokenHash, now) as {session_id:string;device_id:string;owner_id:string;role:string}|undefined;
  if (!session) return res.status(401).json({ error:'SESSION_EXPIRED_OR_REVOKED' });

  const nextRefreshToken = randomBytes(48).toString('base64url');
  const nextHash = createHash('sha256').update(nextRefreshToken).digest('hex');
  const nextExpiresAt = now + OWNER_REFRESH_TTL_SECONDS;
  try {
    const result = db.transaction(() => {
      const revoked = db.prepare("UPDATE owner_refresh_sessions SET revoked_at=CURRENT_TIMESTAMP,last_used_at=CURRENT_TIMESTAMP WHERE id=? AND revoked_at IS NULL")
        .run(session.session_id);
      if (revoked.changes !== 1) throw new Error('SESSION_ALREADY_USED');
      const access = issueDeviceToken(session.device_id, session.owner_id, session.role);
      db.prepare('INSERT INTO owner_refresh_sessions (id,device_id,token_hash,expires_at) VALUES (?,?,?,?)')
        .run(randomUUID(), session.device_id, nextHash, nextExpiresAt);
      return access;
    })();
    res.json({ ...result, refreshToken:nextRefreshToken, refreshExpiresAt:new Date(nextExpiresAt*1000).toISOString() });
  } catch {
    res.status(401).json({ error:'SESSION_EXPIRED_OR_REVOKED' });
  }
});

authRouter.post('/session/revoke', (req,res) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error:'VALIDATION_ERROR' });
  const tokenHash = createHash('sha256').update(parsed.data.refreshToken).digest('hex');
  db.prepare("UPDATE owner_refresh_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=? AND revoked_at IS NULL")
    .run(tokenHash);
  res.json({ ok:true });
});

authRouter.post('/refresh', requireDevice, (req,res)=>{
 const tx=db.transaction(()=>{db.prepare('UPDATE device_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE jti=? AND revoked_at IS NULL').run(req.device!.jti);return issueDeviceToken(req.device!.id,req.device!.ownerId,req.device!.role);});
 res.json(tx());
});
authRouter.post('/logout', requireDevice, (req,res)=>{
 db.prepare('UPDATE device_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE jti=?').run(req.device!.jti);
 res.json({ok:true});
});
