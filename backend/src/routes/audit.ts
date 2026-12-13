import { Router } from 'express';import { db } from '../db/database';import { requireDevice,requireOwner } from '../middleware/auth';
export const auditRouter=Router();auditRouter.use(requireDevice,requireOwner);
auditRouter.get('/',(req,res)=>{const limit=Math.min(Math.max(Number(req.query.limit)||100,1),500);const rows=db.prepare('SELECT id,actor_device_id AS actorDeviceId,action,result,details_json AS details,created_at AS createdAt FROM audit_logs WHERE owner_id=? ORDER BY created_at DESC LIMIT ?').all(req.device!.ownerId,limit);res.json({logs:rows});});
