import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db/database';
import { env } from '../config/env';

declare global { namespace Express { interface Request { device?: { id: string; role: string; ownerId: string; jti: string }; } } }
export function requireDevice(req: Request, res: Response, next: NextFunction) {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'AUTH_REQUIRED' });
  try {
    const payload = jwt.verify(header.slice(7), env.JWT_SECRET) as jwt.JwtPayload;
    if (!payload.sub || !payload.jti || !payload.role || !payload.ownerId) return res.status(401).json({ error: 'INVALID_TOKEN' });
    const row = db.prepare(`SELECT d.id,d.role,d.owner_id,t.jti FROM devices d JOIN device_tokens t ON t.device_id=d.id WHERE d.id=? AND t.jti=? AND t.revoked_at IS NULL AND t.expires_at>? AND d.status!='revoked'`)
      .get(payload.sub, payload.jti, Math.floor(Date.now()/1000)) as {id:string;role:string;owner_id:string;jti:string}|undefined;
    if (!row) return res.status(401).json({ error: 'TOKEN_REVOKED_OR_DEVICE_UNAVAILABLE' });
    req.device = { id: row.id, role: row.role, ownerId: row.owner_id, jti: row.jti };
    next();
  } catch { return res.status(401).json({ error: 'INVALID_OR_EXPIRED_TOKEN' }); }
}
export function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (req.device?.role !== 'owner') return res.status(403).json({ error: 'OWNER_REQUIRED' });
  next();
}
export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.device?.role === 'owner') return next();
    const row = db.prepare('SELECT allowed FROM device_permissions WHERE device_id=? AND permission=?').get(req.device!.id, permission) as {allowed:number}|undefined;
    if (!row?.allowed) return res.status(403).json({ error: 'PERMISSION_DENIED', permission });
    next();
  };
}
