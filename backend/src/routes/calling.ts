import { Router, type Request, type Response } from 'express';
import { randomUUID, createHmac } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/database';
import { env } from '../config/env';
import { requireDevice, requirePermission } from '../middleware/auth';
import { audit } from '../services/audit';
import { emitDevice, emitOwner } from '../services/events';

export const callingRouter = Router();
callingRouter.use(requireDevice);

const COMMAND_TTL_SECONDS = 45;
type CommandType = 'dial' | 'answer' | 'reject' | 'hangup';

function findOnlineGateway(ownerId: string, gatewayId?: string) {
  if (gatewayId) {
    return db.prepare(`SELECT d.id FROM devices d JOIN gateway_profiles g ON g.device_id=d.id
      WHERE d.id=? AND d.owner_id=? AND d.device_type='master_android' AND d.role='master'
        AND d.status='online' AND g.state='ready'`)
      .get(gatewayId, ownerId) as { id: string } | undefined;
  }
  return db.prepare(`SELECT d.id FROM devices d JOIN gateway_profiles g ON g.device_id=d.id
    WHERE d.owner_id=? AND d.device_type='master_android' AND d.role='master'
      AND d.status='online' AND g.state='ready' ORDER BY d.last_seen DESC LIMIT 1`)
    .get(ownerId) as { id: string } | undefined;
}

function queueGatewayCommand(input: {
  ownerId: string;
  gatewayId: string;
  requestedByDeviceId: string;
  callId: string;
  commandType: CommandType;
  payload: Record<string, unknown>;
}) {
  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + COMMAND_TTL_SECONDS;
  db.prepare(`
    INSERT INTO gateway_commands
      (id,owner_id,gateway_id,requested_by_device_id,call_id,command_type,payload_json,status,expires_at)
    VALUES (?,?,?,?,?,?,?,'pending',?)
  `).run(id, input.ownerId, input.gatewayId, input.requestedByDeviceId, input.callId,
    input.commandType, JSON.stringify(input.payload), expiresAt);

  const command = {
    commandId: id,
    callId: input.callId,
    type: input.commandType,
    payload: input.payload,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(expiresAt * 1000).toISOString()
  };
  return command;
}

callingRouter.get('/status', (req, res) => {
  const gateway = db.prepare(`
    SELECT d.id,d.name,d.platform,d.model,d.status,p.adapter,p.state,p.capabilities_json AS capabilitiesJson,p.last_reported_at AS lastReportedAt
    FROM devices d
    LEFT JOIN gateway_profiles p ON p.device_id=d.id
    WHERE d.owner_id=? AND d.device_type='master_android' AND d.role='master' AND d.status!='revoked'
    ORDER BY CASE WHEN d.status='online' THEN 0 ELSE 1 END,d.last_seen DESC LIMIT 1
  `).get(req.device!.ownerId) as {
    id:string;name:string;platform:string|null;model:string|null;status:string;
    adapter:string|null;state:string|null;capabilitiesJson:string|null;lastReportedAt:string|null;
  } | undefined;
  let reportedCapabilities: Record<string, boolean> = {};
  try { reportedCapabilities = gateway?.capabilitiesJson ? JSON.parse(gateway.capabilitiesJson) as Record<string, boolean> : {}; } catch { reportedCapabilities = {}; }
  const remoteCommandDispatch = Boolean(gateway && gateway.status === 'online' && gateway.state === 'ready');
  res.json({
    available: false,
    adapter: gateway?.adapter ?? 'none',
    cellularCallControl: false,
    twoWayAudio: false,
    remoteCommandDispatch,
    commandProtocol: 'gateway.command.v1',
    masterGateway: gateway ? {
      id: gateway.id,
      name: gateway.name,
      platform: gateway.platform ?? 'Android',
      online: gateway.status === 'online',
      compatible: true,
      compatibilityNotes: gateway.state ? `Gateway transport: ${gateway.state}` : 'Gateway has not reported readiness.',
      audioBridgeReady: false
    } : null,
    reportedCapabilities,
    lastReportedAt: gateway?.lastReportedAt ?? null,
    reason: !gateway
      ? 'No master Android gateway is paired.'
      : !remoteCommandDispatch
        ? 'Master gateway is online/offline but has not confirmed the gateway.command listener is ready.'
        : 'Command transport is ready. Cellular call control and two-way audio remain unverified until Android implementation and physical-device tests pass.'
  });
});

callingRouter.post('/gateway-status', requirePermission('gateway.report'), (req, res) => {
  const parsed = z.object({
    adapter: z.enum(['android_telecom', 'oem', 'external_hardware', 'none']),
    state: z.enum(['connecting', 'ready', 'degraded', 'unavailable']),
    capabilities: z.record(z.string(), z.boolean()).refine((value) => Object.keys(value).length <= 40, 'Too many capability fields')
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });
  const master = db.prepare("SELECT id FROM devices WHERE id=? AND owner_id=? AND device_type='master_android' AND role='master' AND status!='revoked'")
    .get(req.device!.id, req.device!.ownerId);
  if (!master) return res.status(403).json({ error: 'MASTER_GATEWAY_REQUIRED' });
  db.prepare("UPDATE devices SET status='online',last_seen=CURRENT_TIMESTAMP WHERE id=?").run(req.device!.id);
  db.prepare(`
    INSERT INTO gateway_profiles (device_id,adapter,capabilities_json,state,last_reported_at)
    VALUES (?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(device_id) DO UPDATE SET
      adapter=excluded.adapter,
      capabilities_json=excluded.capabilities_json,
      state=excluded.state,
      last_reported_at=CURRENT_TIMESTAMP
  `).run(req.device!.id, parsed.data.adapter, JSON.stringify(parsed.data.capabilities), parsed.data.state);
  emitOwner(req.device!.ownerId, 'gateway.status', {
    deviceId: req.device!.id,
    adapter: parsed.data.adapter,
    state: parsed.data.state,
    capabilities: parsed.data.capabilities,
    at: new Date().toISOString()
  });
  audit('gateway.status.reported', 'success', req.device!.ownerId, req.device!.id, {
    adapter: parsed.data.adapter, state: parsed.data.state
  });
  res.json({ ok: true, state: parsed.data.state, remoteCommandDispatch: parsed.data.state === 'ready' });
});

callingRouter.post('/dial', requirePermission('call.outgoing'), (req, res) => {
  const parsed = z.object({
    number: z.string().regex(/^\+?[0-9]{7,15}$/),
    gatewayId: z.string().uuid(),
    clientRequestId: z.string().min(8).max(100)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });

  const existing = db.prepare('SELECT id,status,gateway_id AS gatewayId FROM call_requests WHERE owner_id=? AND device_id=? AND client_request_id=?')
    .get(req.device!.ownerId, req.device!.id, parsed.data.clientRequestId) as { id: string; status: string; gatewayId: string } | undefined;
  if (existing) return res.status(200).json({ ok: true, duplicate: true, callId: existing.id, status: existing.status, gatewayId: existing.gatewayId });

  const gateway = findOnlineGateway(req.device!.ownerId, parsed.data.gatewayId);
  if (!gateway) return res.status(409).json({ error: 'MASTER_GATEWAY_UNAVAILABLE' });

  const callId = randomUUID();
  const numberHash = createHmac('sha256', env.JWT_SECRET).update(parsed.data.number).digest('hex');
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO call_requests
        (id,owner_id,device_id,gateway_id,direction,phone_number_hash,status,client_request_id)
      VALUES (?,?,?,?,'outgoing',?,'queued',?)
    `).run(callId, req.device!.ownerId, req.device!.id, gateway.id, numberHash, parsed.data.clientRequestId);
    return queueGatewayCommand({
      ownerId: req.device!.ownerId,
      gatewayId: gateway.id,
      requestedByDeviceId: req.device!.id,
      callId,
      commandType: 'dial',
      payload: { number: parsed.data.number }
    });
  });
  const command = tx();
  emitDevice(gateway.id, 'gateway.command', command);
  audit('call.request.queued', 'success', req.device!.ownerId, req.device!.id, { callId, gatewayId: gateway.id, commandId: command.commandId });
  return res.status(202).json({ ok: true, callId, status: 'queued', gatewayId: gateway.id, command });
});

callingRouter.get('/history', (req, res) => {
  const calls = db.prepare(`
    SELECT id,direction,status,failure_code AS failureCode,
      created_at AS createdAt,updated_at AS updatedAt
    FROM call_requests
    WHERE owner_id=? AND (device_id=? OR gateway_id=?)
    ORDER BY created_at DESC LIMIT 100
  `).all(req.device!.ownerId, req.device!.id, req.device!.id);
  res.json({ calls });
});

// Master gateway polling fallback for commands emitted while its Socket.IO connection was unavailable.
callingRouter.get('/commands/pending', requirePermission('gateway.call_events'), (req, res) => {
  const master = db.prepare("SELECT id FROM devices WHERE id=? AND device_type='master_android' AND role='master' AND status!='revoked'")
    .get(req.device!.id);
  if (!master) return res.status(403).json({ error: 'MASTER_GATEWAY_REQUIRED' });

  const now = Math.floor(Date.now() / 1000);
  db.prepare("UPDATE gateway_commands SET status='expired',failure_code='COMMAND_EXPIRED',updated_at=CURRENT_TIMESTAMP WHERE gateway_id=? AND status='pending' AND expires_at<?")
    .run(req.device!.id, now);
  const rows = db.prepare(`
    SELECT id AS commandId,call_id AS callId,command_type AS type,payload_json AS payloadJson,
      expires_at AS expiresAt,created_at AS createdAt
    FROM gateway_commands
    WHERE gateway_id=? AND status='pending' AND expires_at>=?
    ORDER BY created_at LIMIT 50
  `).all(req.device!.id, now) as Array<{ commandId: string; callId: string; type: CommandType; payloadJson: string; expiresAt: number; createdAt: string }>;

  res.json({
    commands: rows.map((row) => ({
      commandId: row.commandId,
      callId: row.callId,
      type: row.type,
      payload: JSON.parse(row.payloadJson) as Record<string, unknown>,
      expiresAt: new Date(row.expiresAt * 1000).toISOString(),
      createdAt: row.createdAt
    }))
  });
});

// The Android master acknowledges command receipt/execution/result through this authenticated endpoint.
callingRouter.post('/commands/:id/ack', requirePermission('gateway.call_events'), (req, res) => {
  const parsed = z.object({
    status: z.enum(['accepted', 'executing', 'succeeded', 'failed']),
    gatewayCallId: z.string().min(1).max(120).optional(),
    failureCode: z.string().min(1).max(120).optional(),
    result: z.record(z.string(), z.unknown()).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });

  const master = db.prepare("SELECT id FROM devices WHERE id=? AND device_type='master_android' AND role='master' AND status!='revoked'")
    .get(req.device!.id);
  if (!master) return res.status(403).json({ error: 'MASTER_GATEWAY_REQUIRED' });

  const command = db.prepare('SELECT * FROM gateway_commands WHERE id=? AND gateway_id=?')
    .get(req.params.id, req.device!.id) as {
      id: string; owner_id: string; requested_by_device_id: string; call_id: string | null;
      command_type: CommandType; status: string; expires_at: number;
    } | undefined;
  if (!command) return res.status(404).json({ error: 'COMMAND_NOT_FOUND' });
  if (command.status === parsed.data.status) return res.json({ ok: true, duplicate: true, status: command.status });
  if (['succeeded', 'failed', 'expired'].includes(command.status)) {
    return res.status(409).json({ error: 'COMMAND_ALREADY_TERMINAL', status: command.status });
  }
  const allowedNext: Record<string, string[]> = {
    pending: ['accepted', 'executing', 'succeeded', 'failed'],
    accepted: ['executing', 'succeeded', 'failed'],
    executing: ['succeeded', 'failed']
  };
  if (!allowedNext[command.status]?.includes(parsed.data.status)) {
    return res.status(409).json({ error: 'INVALID_COMMAND_STATE_TRANSITION', current: command.status, requested: parsed.data.status });
  }
  if (command.expires_at < Math.floor(Date.now() / 1000) && command.status === 'pending') {
    db.prepare("UPDATE gateway_commands SET status='expired',failure_code='COMMAND_EXPIRED',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(command.id);
    return res.status(410).json({ error: 'COMMAND_EXPIRED' });
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE gateway_commands
      SET status=?,acknowledged_at=COALESCE(acknowledged_at,CURRENT_TIMESTAMP),
          completed_at=CASE WHEN ? IN ('succeeded','failed') THEN CURRENT_TIMESTAMP ELSE completed_at END,
          result_json=?,failure_code=?,updated_at=CURRENT_TIMESTAMP
      WHERE id=? AND gateway_id=?
    `).run(parsed.data.status, parsed.data.status,
      parsed.data.result ? JSON.stringify(parsed.data.result) : null,
      parsed.data.failureCode ?? null, command.id, req.device!.id);

    if (command.call_id) {
      if (parsed.data.gatewayCallId) {
        db.prepare('UPDATE call_requests SET gateway_call_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
          .run(parsed.data.gatewayCallId, command.call_id);
      }
      const callStatus = parsed.data.status === 'failed'
        ? 'failed'
        : parsed.data.status === 'executing'
          ? (command.command_type === 'dial' ? 'dialing' : 'control_executing')
          : parsed.data.status === 'succeeded'
            ? (command.command_type === 'answer' ? 'answered' : command.command_type === 'hangup' ? 'ended' : command.command_type === 'reject' ? 'rejected' : 'dialing')
            : 'gateway_accepted';
      db.prepare(`
        UPDATE call_requests
        SET status=CASE
              WHEN ?='dial' AND status IN ('answered','ended','failed','rejected','missed') THEN status
              ELSE ?
            END,
            failure_code=CASE
              WHEN ?='dial' AND status IN ('answered','ended','failed','rejected','missed') THEN failure_code
              ELSE ?
            END,
            updated_at=CURRENT_TIMESTAMP
        WHERE id=?
      `).run(command.command_type, callStatus, command.command_type,
        parsed.data.failureCode ?? null, command.call_id);
      db.prepare('INSERT INTO call_events (id,call_id,event_type,payload_json) VALUES (?,?,?,?)')
        .run(randomUUID(), command.call_id, 'command.' + parsed.data.status, JSON.stringify({ commandId: command.id, failureCode: parsed.data.failureCode ?? null }));
    }
  });
  tx();

  const update = { commandId: command.id, callId: command.call_id, status: parsed.data.status, failureCode: parsed.data.failureCode ?? null, at: new Date().toISOString() };
  emitDevice(command.requested_by_device_id, 'call.command.updated', update);
  emitOwner(command.owner_id, 'call.command.updated', update);
  audit('gateway.command.acknowledged', parsed.data.status, req.device!.ownerId, req.device!.id, { commandId: command.id, commandType: command.command_type });
  res.json({ ok: true, commandId: command.id, status: parsed.data.status });
});

function queueCallControl(req: Request, res: Response, commandType: 'answer' | 'reject' | 'hangup') {
  const call = db.prepare('SELECT * FROM call_requests WHERE id=? AND owner_id=?')
    .get(req.params.id, req.device!.ownerId) as {
      id: string; device_id: string; gateway_id: string; direction: string; status: string;
    } | undefined;
  if (!call) return res.status(404).json({ error: 'CALL_NOT_FOUND' });
  if (req.device!.role !== 'owner' && call.device_id !== req.device!.id) return res.status(403).json({ error: 'CALL_NOT_ASSIGNED_TO_DEVICE' });
  if (['ended', 'failed', 'rejected'].includes(call.status)) return res.status(409).json({ error: 'CALL_ALREADY_FINISHED', status: call.status });
  if ((commandType === 'answer' || commandType === 'reject') && call.direction !== 'incoming') {
    return res.status(409).json({ error: 'INVALID_CALL_DIRECTION' });
  }
  const gateway = findOnlineGateway(req.device!.ownerId, call.gateway_id);
  if (!gateway) return res.status(409).json({ error: 'MASTER_GATEWAY_UNAVAILABLE' });

  const command = queueGatewayCommand({
    ownerId: req.device!.ownerId,
    gatewayId: gateway.id,
    requestedByDeviceId: req.device!.id,
    callId: call.id,
    commandType,
    payload: {}
  });
  db.prepare("UPDATE call_requests SET status='control_queued',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(call.id);
  emitDevice(gateway.id, 'gateway.command', command);
  audit('call.control.queued', 'success', req.device!.ownerId, req.device!.id, { callId: call.id, commandId: command.commandId, commandType });
  return res.status(202).json({ ok: true, callId: call.id, status: 'queued', command });
}

callingRouter.post('/:id/answer', requirePermission('call.answer'), (req, res) => queueCallControl(req, res, 'answer'));
callingRouter.post('/:id/reject', requirePermission('call.reject'), (req, res) => queueCallControl(req, res, 'reject'));
callingRouter.post('/:id/hangup', requirePermission('call.outgoing'), (req, res) => queueCallControl(req, res, 'hangup'));

// Master gateway event ingestion. Event IDs are inserted transactionally so retries are idempotent.
callingRouter.post('/gateway-events', requirePermission('gateway.call_events'), (req, res) => {
  const parsed = z.object({
    eventId: z.string().min(8).max(100),
    event: z.enum(['incoming', 'answered', 'ended', 'failed']),
    gatewayCallId: z.string().min(1).max(120),
    number: z.string().regex(/^\+?[0-9]{7,15}$/).optional(),
    reason: z.string().max(120).optional()
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });

  const master = db.prepare("SELECT id FROM devices WHERE id=? AND owner_id=? AND device_type='master_android' AND role='master' AND status='online'")
    .get(req.device!.id, req.device!.ownerId);
  if (!master) return res.status(403).json({ error: 'MASTER_GATEWAY_REQUIRED' });

  const callHash = parsed.data.number
    ? createHmac('sha256', env.JWT_SECRET).update(parsed.data.number).digest('hex')
    : null;
  const notifications: Array<{ deviceId: string; callId: string }> = [];
  const tx = db.transaction(() => {
    const inserted = db.prepare('INSERT OR IGNORE INTO gateway_events (event_id,gateway_id,event_type) VALUES (?,?,?)')
      .run(parsed.data.eventId, req.device!.id, parsed.data.event);
    if (!inserted.changes) return false;

    if (parsed.data.event === 'incoming') {
      const clients = db.prepare(`
        SELECT d.id FROM devices d
        JOIN device_permissions p ON p.device_id=d.id
        WHERE d.owner_id=? AND d.status='online' AND d.device_type='client_android'
          AND p.permission='call.incoming' AND p.allowed=1
      `).all(req.device!.ownerId) as Array<{ id: string }>;

      for (const client of clients) {
        const callId = randomUUID();
        db.prepare(`
          INSERT INTO call_requests
            (id,owner_id,device_id,gateway_id,gateway_call_id,direction,phone_number_hash,status)
          VALUES (?,?,?,?,?,'incoming',?,'ringing')
        `).run(callId, req.device!.ownerId, client.id, req.device!.id, parsed.data.gatewayCallId, callHash);
        db.prepare('INSERT INTO call_events (id,call_id,event_type,payload_json) VALUES (?,?,?,?)')
          .run(randomUUID(), callId, 'incoming', JSON.stringify({ gatewayEventId: parsed.data.eventId }));
        notifications.push({ deviceId: client.id, callId });
      }
    } else {
      const rows = db.prepare('SELECT id,device_id AS deviceId FROM call_requests WHERE gateway_id=? AND gateway_call_id=?')
        .all(req.device!.id, parsed.data.gatewayCallId) as Array<{ id: string; deviceId: string }>;
      const status = parsed.data.event === 'answered' ? 'answered' : parsed.data.event === 'ended' ? 'ended' : 'failed';
      for (const row of rows) {
        db.prepare('UPDATE call_requests SET status=?,failure_code=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
          .run(status, parsed.data.event === 'failed' ? (parsed.data.reason ?? 'CALL_FAILED') : null, row.id);
        db.prepare('INSERT INTO call_events (id,call_id,event_type,payload_json) VALUES (?,?,?,?)')
          .run(randomUUID(), row.id, parsed.data.event, JSON.stringify({ gatewayEventId: parsed.data.eventId, reason: parsed.data.reason ?? null }));
        notifications.push({ deviceId: row.deviceId, callId: row.id });
      }
    }
    return true;
  });

  const wasInserted = tx();
  if (!wasInserted) return res.json({ ok: true, duplicate: true });

  for (const notification of notifications) {
    const payload = {
      callId: notification.callId,
      gatewayCallId: parsed.data.gatewayCallId,
      at: new Date().toISOString()
    };
    emitDevice(notification.deviceId, parsed.data.event === 'incoming' ? 'call.incoming' : `call.${parsed.data.event}`, payload);
  }
  audit('gateway.call_event.received', 'success', req.device!.ownerId, req.device!.id, {
    event: parsed.data.event, gatewayCallId: parsed.data.gatewayCallId
  });
  res.json({ ok: true, notifications: notifications.length });
});
