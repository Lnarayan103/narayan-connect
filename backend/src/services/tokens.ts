import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { db } from '../db/database';
import { env } from '../config/env';
export function issueDeviceToken(deviceId: string, ownerId: string, role: string) {
  const jti = randomUUID();
  const expiresAt = Math.floor(Date.now()/1000) + env.ACCESS_TOKEN_TTL_MINUTES*60;
  const token = jwt.sign({ role, ownerId }, env.JWT_SECRET, { subject: deviceId, jwtid: jti, expiresIn: env.ACCESS_TOKEN_TTL_MINUTES*60 });
  db.prepare('INSERT INTO device_tokens (jti,device_id,expires_at) VALUES (?,?,?)').run(jti,deviceId,expiresAt);
  return { accessToken: token, tokenType: 'Bearer', expiresAt: new Date(expiresAt*1000).toISOString() };
}
