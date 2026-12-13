import { Router } from 'express';import { randomUUID } from 'node:crypto';import { z } from 'zod';
import { db } from '../db/database';import { requireDevice,requirePermission } from '../middleware/auth';import { emitDevice } from '../services/events';
export const messagingRouter=Router();messagingRouter.use(requireDevice);
messagingRouter.post('/',requirePermission('messages.send'),(req,res)=>{
 const p=z.object({receiverDeviceId:z.string().uuid(),encryptedPayload:z.string().min(1).max(20000)}).safeParse(req.body);if(!p.success)return res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});
 const receiver=db.prepare("SELECT d.id,d.role,p.allowed FROM devices d LEFT JOIN device_permissions p ON p.device_id=d.id AND p.permission='messages.read' WHERE d.id=? AND d.owner_id=? AND d.status='online'").get(p.data.receiverDeviceId,req.device!.ownerId) as {id:string;role:string;allowed:number|null}|undefined;if(!receiver)return res.status(404).json({error:'RECEIVER_NOT_AVAILABLE'});if(receiver.role!=='owner'&&!receiver.allowed)return res.status(403).json({error:'RECEIVER_CANNOT_READ_MESSAGES'});
 const id=randomUUID();db.prepare('INSERT INTO messages (id,owner_id,sender_device_id,receiver_device_id,encrypted_payload) VALUES (?,?,?,?,?)').run(id,req.device!.ownerId,req.device!.id,p.data.receiverDeviceId,p.data.encryptedPayload);
 emitDevice(p.data.receiverDeviceId,'message.received',{id,senderDeviceId:req.device!.id,createdAt:new Date().toISOString()});res.status(201).json({id,accepted:true});
});
messagingRouter.get('/',requirePermission('messages.read'),(req,res)=>{
 const rows=db.prepare('SELECT id,sender_device_id AS senderDeviceId,receiver_device_id AS receiverDeviceId,encrypted_payload AS encryptedPayload,created_at AS createdAt,read_at AS readAt FROM messages WHERE owner_id=? AND (sender_device_id=? OR receiver_device_id=?) ORDER BY created_at DESC LIMIT 100').all(req.device!.ownerId,req.device!.id,req.device!.id);res.json({messages:rows});
});
