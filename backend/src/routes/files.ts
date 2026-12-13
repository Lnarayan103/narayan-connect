import { Router } from 'express';
import { randomUUID,createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db/database';
import { env } from '../config/env';
import { requireDevice,requirePermission } from '../middleware/auth';
import { audit } from '../services/audit';
export const filesRouter=Router();filesRouter.use(requireDevice);
const storage=path.resolve(env.FILE_STORAGE_PATH);fs.mkdirSync(storage,{recursive:true});
filesRouter.get('/',requirePermission('files.read'),(req,res)=>{
 const rows=db.prepare(`SELECT id,sender_device_id AS senderDeviceId,receiver_device_id AS receiverDeviceId,file_name AS fileName,mime_type AS mimeType,file_size AS fileSize,sha256,state,created_at AS createdAt FROM file_transfers WHERE owner_id=? AND state='available' AND (sender_device_id=? OR receiver_device_id=?) ORDER BY created_at DESC LIMIT 100`).all(req.device!.ownerId,req.device!.id,req.device!.id);res.json({files:rows});
});
filesRouter.post('/upload',requirePermission('files.write'),(req,res)=>{
 if(!Buffer.isBuffer(req.body))return res.status(415).json({error:'EXPECTED_OCTET_STREAM'});
 const body=req.body as Buffer;if(body.length===0)return res.status(400).json({error:'EMPTY_FILE'});if(body.length>env.MAX_FILE_SIZE_BYTES)return res.status(413).json({error:'FILE_TOO_LARGE',maxBytes:env.MAX_FILE_SIZE_BYTES});
 const receiverId=req.header('x-receiver-device-id')??'';const receiver=db.prepare("SELECT d.id,d.role,p.allowed FROM devices d LEFT JOIN device_permissions p ON p.device_id=d.id AND p.permission='files.read' WHERE d.id=? AND d.owner_id=? AND d.status!='revoked'").get(receiverId,req.device!.ownerId) as {id:string;role:string;allowed:number|null}|undefined;if(!receiver)return res.status(404).json({error:'RECEIVER_NOT_FOUND'});if(receiver.role!=='owner'&&!receiver.allowed)return res.status(403).json({error:'RECEIVER_CANNOT_READ_FILES'});
 const rawName=req.header('x-file-name')??'upload.bin';const fileName=path.basename(rawName).replace(/[\\\r\n\0]/g,'_').slice(0,180)||'upload.bin';const requestedMime=req.header('content-type')??'application/octet-stream';const mimeType=/^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(requestedMime)?requestedMime:'application/octet-stream';const id=randomUUID();const sha256=createHash('sha256').update(body).digest('hex');
 const destination=path.join(storage,id);try{fs.writeFileSync(destination,body,{flag:'wx'});db.prepare('INSERT INTO file_transfers (id,owner_id,sender_device_id,receiver_device_id,file_name,mime_type,file_size,sha256,state) VALUES (?,?,?,?,?,?,?,?,?)').run(id,req.device!.ownerId,req.device!.id,receiverId,fileName,mimeType,body.length,sha256,'available');}catch(e){try{fs.unlinkSync(destination);}catch{};throw e;}
 audit('file.uploaded','success',req.device!.ownerId,req.device!.id,{fileId:id,size:body.length});res.status(201).json({id,fileName,mimeType,fileSize:body.length,sha256,state:'available'});
});
filesRouter.get('/:id/download',requirePermission('files.read'),(req,res)=>{
 const row=db.prepare('SELECT sender_device_id,receiver_device_id,file_name,mime_type,file_size FROM file_transfers WHERE id=? AND owner_id=? AND state=\'available\'').get(req.params.id,req.device!.ownerId) as {sender_device_id:string;receiver_device_id:string;file_name:string;mime_type:string;file_size:number}|undefined;
 if(!row)return res.status(404).json({error:'FILE_NOT_FOUND'});if(row.sender_device_id!==req.device!.id&&row.receiver_device_id!==req.device!.id)return res.status(403).json({error:'FILE_ACCESS_DENIED'});
 const source=path.join(storage,req.params.id);if(!fs.existsSync(source))return res.status(410).json({error:'FILE_CONTENT_MISSING'});
 res.setHeader('Content-Type',row.mime_type??'application/octet-stream');res.setHeader('Content-Length',String(row.file_size));res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(row.file_name)}`);fs.createReadStream(source).pipe(res);
});
filesRouter.delete('/:id',requirePermission('files.write'),(req,res)=>{
 const row=db.prepare('SELECT sender_device_id FROM file_transfers WHERE id=? AND owner_id=?').get(req.params.id,req.device!.ownerId) as {sender_device_id:string}|undefined;if(!row)return res.status(404).json({error:'FILE_NOT_FOUND'});if(row.sender_device_id!==req.device!.id&&req.device!.role!=='owner')return res.status(403).json({error:'FILE_DELETE_DENIED'});
 db.prepare("UPDATE file_transfers SET state='deleted' WHERE id=?").run(req.params.id);try{fs.unlinkSync(path.join(storage,req.params.id));}catch{};audit('file.deleted','success',req.device!.ownerId,req.device!.id,{fileId:req.params.id});res.json({ok:true});
});
