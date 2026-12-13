import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { Server as SocketServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env,allowedOrigins } from './config/env';
import { db } from './db/database';
import { setIO,emitOwner } from './services/events';
import { healthRouter } from './routes/health';
import { bootstrapRouter } from './routes/bootstrap';
import { pairingRouter } from './routes/pairing';
import { devicesRouter } from './routes/devices';
import { networkRouter } from './routes/network';
import { callingRouter } from './routes/calling';
import { messagingRouter } from './routes/messaging';
import { automationRouter } from './routes/automation';
import { settingsRouter } from './routes/settings';
import { auditRouter } from './routes/audit';
import { filesRouter } from './routes/files';
import { authRouter } from './routes/auth';
import { getHostInterfaces } from './services/network-diagnostics';

const app=express();app.disable('x-powered-by');app.set('trust proxy',false);
app.use(helmet({crossOriginResourcePolicy:{policy:'same-site'}}));
app.use(cors({origin(origin,cb){if(!origin||allowedOrigins.includes(origin))return cb(null,true);return cb(new Error('CORS_ORIGIN_DENIED'));},credentials:false}));
app.use(express.json({limit:env.MAX_JSON_BODY}));
app.use((req,res,next)=>{res.setHeader('X-Request-Id',randomUUID());next();});
const authLimiter=rateLimit({windowMs:60_000,limit:20,standardHeaders:true,legacyHeaders:false,message:{error:'RATE_LIMITED'}});
const messageLimiter=rateLimit({windowMs:60_000,limit:60,standardHeaders:true,legacyHeaders:false,message:{error:'RATE_LIMITED'}});
const fileLimiter=rateLimit({windowMs:60_000,limit:15,standardHeaders:true,legacyHeaders:false,message:{error:'RATE_LIMITED'}});
app.use('/api/v1/health',healthRouter);
app.use('/api/v1/auth',authLimiter,authRouter);
app.use('/api/v1/bootstrap',authLimiter,bootstrapRouter);
app.use('/api/v1/pairing',authLimiter,pairingRouter);
app.use('/api/v1/devices',devicesRouter);
app.use('/api/v1/network',networkRouter);
app.use('/api/v1/calling',authLimiter,callingRouter);
app.use('/api/v1/messages',messageLimiter,messagingRouter);
app.use('/api/v1/files',fileLimiter);
app.use('/api/v1/files/upload',express.raw({type:'application/octet-stream',limit:env.MAX_FILE_SIZE_BYTES}));
app.use('/api/v1/files',filesRouter);
app.use('/api/v1/automation',automationRouter);
app.use('/api/v1/settings',settingsRouter);
app.use('/api/v1/audit',auditRouter);
app.get('/api/v1/capabilities',(_req,res)=>res.json({version:'1.0.2',features:{devicePairing:true,devicePermissions:true,realtimeEvents:true,networkTelemetry:true,deviceScopedNetworkReports:true,networkOsControl:false,callRequestValidation:true,gatewayCommandQueue:true,cellularCallControl:false,cellularCallAudioBridge:false,messagingRelay:true,messageE2EE:false,automationStorage:true,automationExecution:false,fileTransferStorage:true},limitations:['Windows hotspot and ICS control require a separately installed Windows service with administrator consent.','Android cellular call control requires the native gateway app and physical-device verification.','Cellular two-way call audio is not implemented or verified and may require OEM/system privileges or external hardware.','Remote call commands are queued and dispatched to an online master gateway; native call execution still requires Android permissions and physical-device verification.','File storage is local to this PC and requires backup and retention management.']}));
app.use((_req,res)=>res.status(404).json({error:'NOT_FOUND'}));
app.use((err:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
 if(err instanceof SyntaxError)return res.status(400).json({error:'INVALID_JSON'});
 const status=(err as {status?:number})?.status;if(status===413)return res.status(413).json({error:'REQUEST_TOO_LARGE'});if(status===400)return res.status(400).json({error:'BAD_REQUEST'});
 const message=err instanceof Error?err.message:'UNKNOWN_ERROR';
 if(message==='CORS_ORIGIN_DENIED')return res.status(403).json({error:'CORS_ORIGIN_DENIED'});
 console.error('[api-error]',err);return res.status(500).json({error:'INTERNAL_SERVER_ERROR'});
});

const isLoopback=env.HOST==='127.0.0.1'||env.HOST==='localhost'||env.HOST==='::1';
if(!isLoopback&&!env.TLS_CERT_PATH&&!env.ALLOW_INSECURE_PROXY)throw new Error('Refusing insecure LAN bind. Configure TLS_CERT_PATH and TLS_KEY_PATH, or explicitly enable ALLOW_INSECURE_PROXY only behind a private reverse proxy/Docker network with no published API port.');
const server=env.TLS_CERT_PATH&&env.TLS_KEY_PATH
 ? https.createServer({cert:fs.readFileSync(env.TLS_CERT_PATH),key:fs.readFileSync(env.TLS_KEY_PATH)},app)
 : http.createServer(app);
const io=new SocketServer(server,{cors:{origin:allowedOrigins,credentials:false},maxHttpBufferSize:256*1024, pingInterval:25000,pingTimeout:20000});
setIO(io);
io.use((socket,next)=>{
 const raw=socket.handshake.auth?.token;if(typeof raw!=='string')return next(new Error('AUTH_REQUIRED'));
 try{
  const p=jwt.verify(raw,env.JWT_SECRET) as jwt.JwtPayload;
  if(!p.sub||!p.jti)return next(new Error('INVALID_TOKEN'));
  const d=db.prepare(`SELECT d.id,d.owner_id,d.role FROM devices d JOIN device_tokens t ON t.device_id=d.id WHERE d.id=? AND t.jti=? AND t.revoked_at IS NULL AND t.expires_at>? AND d.status!='revoked'`).get(p.sub,p.jti,Math.floor(Date.now()/1000)) as {id:string;owner_id:string;role:string}|undefined;
  if(!d)return next(new Error('TOKEN_REVOKED_OR_DEVICE_UNAVAILABLE'));
  socket.data.device=d;next();
 }catch{return next(new Error('INVALID_TOKEN'));}
});
io.on('connection',socket=>{
 const d=socket.data.device as {id:string;owner_id:string;role:string};socket.join(`device:${d.id}`);socket.join(`owner:${d.owner_id}`);
 db.prepare("UPDATE devices SET status='online',last_seen=CURRENT_TIMESTAMP WHERE id=?").run(d.id);
 socket.emit('server.ready',{deviceId:d.id,serverTime:new Date().toISOString(),protocolVersion:1});
 emitOwner(d.owner_id,'device.online',{deviceId:d.id,at:new Date().toISOString()});
 socket.on('client.heartbeat',(payload:unknown,ack?: (r:unknown)=>void)=>{
  const p=z.object({appVersion:z.string().max(40).optional()}).safeParse(payload);
  if(!p.success){ack?.({ok:false,error:'VALIDATION_ERROR'});return;}
  db.prepare("UPDATE devices SET status='online',last_seen=CURRENT_TIMESTAMP,app_version=COALESCE(?,app_version) WHERE id=?").run(p.data.appVersion??null,d.id);
  ack?.({ok:true,serverTime:new Date().toISOString()});
 });
 socket.on('disconnect',()=>{db.prepare("UPDATE devices SET status='offline' WHERE id=? AND status!='revoked'").run(d.id);emitOwner(d.owner_id,'device.offline',{deviceId:d.id,at:new Date().toISOString()});});
});

// Start the Windows adapter snapshot asynchronously so the first UI request stays fast.
getHostInterfaces();
server.listen(env.PORT,env.HOST,()=>console.log(`Narayan Connect API listening at ${env.TLS_CERT_PATH?'https':'http'}://${env.HOST}:${env.PORT}`));
let shuttingDown=false;
function shutdown(){if(shuttingDown)return;shuttingDown=true;const force=setTimeout(()=>process.exit(1),10000);force.unref();io.close(()=>{db.close();clearTimeout(force);process.exit(0);});}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
