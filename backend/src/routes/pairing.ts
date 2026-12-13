import { Router } from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/database';
import { env } from '../config/env';
import { requireDevice, requireOwner } from '../middleware/auth';
import { issueDeviceToken } from '../services/tokens';
import { audit } from '../services/audit';
export const pairingRouter=Router();
const createSchema=z.object({role:z.enum(['master','client','guest'])});
const completeSchema=z.object({token:z.string().min(20).max(200),name:z.string().trim().min(1).max(80),deviceType:z.enum(['master_android','client_android']),platform:z.string().max(80).optional(),model:z.string().max(100).optional(),appVersion:z.string().max(40).optional(),publicKey:z.string().max(2048).optional()});
pairingRouter.post('/token',requireDevice,requireOwner,(req,res)=>{
 const parsed=createSchema.safeParse(req.body); if(!parsed.success)return res.status(400).json({error:'VALIDATION_ERROR',details:parsed.error.flatten()});
 const raw=randomBytes(32).toString('base64url'), hash=createHash('sha256').update(raw).digest('hex');
 const expires=Math.floor(Date.now()/1000)+env.PAIRING_TOKEN_TTL_SECONDS;
 db.prepare('INSERT INTO pairing_tokens (token_hash,owner_id,requested_role,expires_at) VALUES (?,?,?,?)').run(hash,req.device!.ownerId,parsed.data.role,expires);
 audit('pairing.token.created','success',req.device!.ownerId,req.device!.id,{role:parsed.data.role});
 res.status(201).json({token:raw,role:parsed.data.role,expiresAt:new Date(expires*1000).toISOString()});
});
pairingRouter.post('/complete',(req,res)=>{
 const p=completeSchema.safeParse(req.body); if(!p.success)return res.status(400).json({error:'VALIDATION_ERROR',details:p.error.flatten()});
 const hash=createHash('sha256').update(p.data.token).digest('hex');
 const row=db.prepare('SELECT owner_id,requested_role,expires_at,used_at FROM pairing_tokens WHERE token_hash=?').get(hash) as {owner_id:string;requested_role:string;expires_at:number;used_at:string|null}|undefined;
 if(!row||row.used_at||row.expires_at<Math.floor(Date.now()/1000))return res.status(400).json({error:'PAIRING_TOKEN_INVALID_OR_EXPIRED'});
 if ((row.requested_role==='master') !== (p.data.deviceType==='master_android')) return res.status(400).json({error:'PAIRING_ROLE_DEVICE_TYPE_MISMATCH'});
 const id=randomUUID(), role=row.requested_role;
 const tx=db.transaction(()=>{
  const used=db.prepare('UPDATE pairing_tokens SET used_at=CURRENT_TIMESTAMP WHERE token_hash=? AND used_at IS NULL AND expires_at>=?').run(hash,Math.floor(Date.now()/1000));
  if(!used.changes)throw new Error('PAIRING_TOKEN_ALREADY_USED');
  db.prepare(`INSERT INTO devices (id,owner_id,name,device_type,role,platform,model,app_version,public_key,status,last_seen) VALUES (?,?,?,?,?,?,?,?,?,'online',CURRENT_TIMESTAMP)`)
   .run(id,row.owner_id,p.data.name,p.data.deviceType,role,p.data.platform??null,p.data.model??null,p.data.appVersion??null,p.data.publicKey??null);
  db.prepare('INSERT INTO gateway_profiles (device_id,adapter,state) VALUES (?,?,?)').run(id,'none',role==='master'?'unverified':'not_applicable');
  const defaults=role==='master'?['gateway.report','gateway.call_events','network.report']:role==='client'?['network.access','call.outgoing','call.history','messages.send','files.read','files.write','messages.read']:['network.access'];
  const ins=db.prepare('INSERT INTO device_permissions (device_id,permission,allowed) VALUES (?,?,?)');
  for(const perm of defaults)ins.run(id,perm,1);
  if(role==='client'){ins.run(id,'call.incoming',0);ins.run(id,'call.answer',0);}
 });
 try{tx();}catch(e){return res.status(409).json({error:'PAIRING_CONFLICT',message:(e as Error).message});}
 const token=issueDeviceToken(id,row.owner_id,role);
 audit('device.paired','success',row.owner_id,id,{deviceType:p.data.deviceType,role});
 res.status(201).json({device:{id,name:p.data.name,deviceType:p.data.deviceType,role,status:'online'},...token});
});
