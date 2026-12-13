import { Router } from 'express';
import { db } from '../db/database';
export const healthRouter = Router();
healthRouter.get('/', (_req,res) => {
  try { db.prepare('SELECT 1').get(); res.json({ok:true,service:'narayan-connect',version:'1.0.2',database:'connected',timestamp:new Date().toISOString()}); }
  catch { res.status(503).json({ok:false,service:'narayan-connect',database:'unavailable'}); }
});
