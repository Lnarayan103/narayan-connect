import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/database';
import { requireDevice,requireOwner } from '../middleware/auth';
import { audit } from '../services/audit';
import { emitOwner } from '../services/events';
export const devicesRouter=Router(); devicesRouter.use(requireDevice);
const permissionSchema=z.object({permissions:z.array(z.object({permission:z.string().min(1).max(80),allowed:z.boolean()})).min(1).max(40)});
const allowed=new Set(['network.access','call.outgoing','call.incoming','call.answer','call.reject','call.history','gateway.report','gateway.call_events','network.report','files.read','files.write','messages.send','messages.read','admin.manage_devices']);
devicesRouter.get('/',(req,res)=>{
 const devices=db.prepare(`SELECT id,name,device_type AS deviceType,role,platform,model,app_version AS appVersion,battery_percent AS batteryPercent,connection,status,last_seen AS lastSeen,created_at AS createdAt FROM devices WHERE owner_id=? AND status!='revoked' ORDER BY created_at`).all(req.device!.ownerId);
 res.json({devices});
});
devicesRouter.get('/:id',(req,res)=>{
 const d=db.prepare(`SELECT id,name,device_type AS deviceType,role,platform,model,app_version AS appVersion,battery_percent AS batteryPercent,connection,status,last_seen AS lastSeen,created_at AS createdAt FROM devices WHERE id=? AND owner_id=?`).get(req.params.id,req.device!.ownerId);
 if(!d)return res.status(404).json({error:'DEVICE_NOT_FOUND'}); res.json({device:d});
});
devicesRouter.get('/:id/permissions',(req,res)=>{
 if(req.device!.role!=='owner'&&req.device!.id!==req.params.id)return res.status(403).json({error:'FORBIDDEN'});
 const rows=db.prepare('SELECT permission,allowed,updated_at AS updatedAt FROM device_permissions WHERE device_id=?').all(req.params.id);
 res.json({deviceId:req.params.id,permissions:rows});
});
devicesRouter.patch('/:id/permissions',requireOwner,(req,res)=>{
 const p=permissionSchema.safeParse(req.body);if(!p.success)return res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});
 const exists=db.prepare('SELECT id FROM devices WHERE id=? AND owner_id=? AND status!=\'revoked\'').get(req.params.id,req.device!.ownerId);if(!exists)return res.status(404).json({error:'DEVICE_NOT_FOUND'});
 for(const x of p.data.permissions)if(!allowed.has(x.permission))return res.status(400).json({error:'UNKNOWN_PERMISSION',permission:x.permission});
 const up=db.prepare(`INSERT INTO device_permissions (device_id,permission,allowed) VALUES (?,?,?) ON CONFLICT(device_id,permission) DO UPDATE SET allowed=excluded.allowed,updated_at=CURRENT_TIMESTAMP`);
 const tx=db.transaction(()=>{for(const x of p.data.permissions)up.run(req.params.id,x.permission,x.allowed?1:0);});tx();
 audit('device.permissions.updated','success',req.device!.ownerId,req.device!.id,{targetDeviceId:req.params.id,permissions:p.data.permissions});
 emitOwner(req.device!.ownerId,'device.permissions.updated',{deviceId:req.params.id});res.json({ok:true});
});
devicesRouter.post('/:id/revoke',requireOwner,(req,res)=>{
 if(req.params.id===req.device!.id)return res.status(400).json({error:'CANNOT_REVOKE_CURRENT_OWNER_DEVICE'});
 const target=db.prepare('SELECT id FROM devices WHERE id=? AND owner_id=?').get(req.params.id,req.device!.ownerId);if(!target)return res.status(404).json({error:'DEVICE_NOT_FOUND'});
 const tx=db.transaction(()=>{db.prepare("UPDATE devices SET status='revoked' WHERE id=? AND owner_id=?").run(req.params.id,req.device!.ownerId);db.prepare('UPDATE device_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE device_id=?').run(req.params.id);});tx();
 audit('device.revoked','success',req.device!.ownerId,req.device!.id,{targetDeviceId:req.params.id});emitOwner(req.device!.ownerId,'device.revoked',{deviceId:req.params.id});res.json({ok:true});
});
devicesRouter.post('/:id/heartbeat',(req,res)=>{
 if(req.device!.id!==req.params.id)return res.status(403).json({error:'DEVICE_ID_MISMATCH'});
 const p=z.object({appVersion:z.string().max(40).optional(),batteryPercent:z.number().int().min(0).max(100).optional(),connection:z.enum(['wifi','usb','ethernet','unknown']).optional()}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});
 db.prepare("UPDATE devices SET status='online',last_seen=CURRENT_TIMESTAMP,app_version=COALESCE(?,app_version),battery_percent=COALESCE(?,battery_percent),connection=COALESCE(?,connection) WHERE id=?").run(p.data.appVersion??null,p.data.batteryPercent??null,p.data.connection??null,req.device!.id);
 emitOwner(req.device!.ownerId,'device.heartbeat',{deviceId:req.device!.id,...p.data,at:new Date().toISOString()});res.json({ok:true,serverTime:new Date().toISOString()});
});
