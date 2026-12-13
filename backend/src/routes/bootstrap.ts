import { Router } from 'express';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/database';
import { env } from '../config/env';
import { issueDeviceToken } from '../services/tokens';
import { audit } from '../services/audit';
export const bootstrapRouter = Router();
const schema = z.object({ displayName:z.string().trim().min(1).max(80), hostName:z.string().trim().min(1).max(80).default('Narayan Connect PC') });
bootstrapRouter.get('/status', (_req,res) => res.json({ initialized: !!db.prepare('SELECT id FROM owners LIMIT 1').get() }));
bootstrapRouter.post('/initialize', (req,res) => {
  const supplied = req.header('x-bootstrap-secret') ?? '';
  const a = Buffer.from(supplied), b = Buffer.from(env.BOOTSTRAP_SECRET);
  if (a.length !== b.length || !timingSafeEqual(a,b)) return res.status(401).json({error:'INVALID_BOOTSTRAP_SECRET'});
  if (db.prepare('SELECT id FROM owners LIMIT 1').get()) return res.status(409).json({error:'ALREADY_INITIALIZED'});
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});
  const ownerId=randomUUID(), deviceId=randomUUID();
  const tx=db.transaction(()=>{
    db.prepare('INSERT INTO owners (id,display_name) VALUES (?,?)').run(ownerId,parsed.data.displayName);
    db.prepare(`INSERT INTO devices (id,owner_id,name,device_type,role,platform,status,last_seen) VALUES (?,?,?,'windows_host','owner','Windows', 'online',CURRENT_TIMESTAMP)`).run(deviceId,ownerId,parsed.data.hostName);
  }); tx();
  const token=issueDeviceToken(deviceId,ownerId,'owner');
  audit('system.initialized','success',ownerId,deviceId);
  res.status(201).json({owner:{id:ownerId,displayName:parsed.data.displayName},device:{id:deviceId,name:parsed.data.hostName,role:'owner'},...token});
});
