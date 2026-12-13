import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/database';
import { requireDevice, requireOwner, requirePermission } from '../middleware/auth';
import { emitOwner } from '../services/events';
import { getHostInterfaces, getInternetConnectivity } from '../services/network-diagnostics';

export const networkRouter = Router();
networkRouter.use(requireDevice);

networkRouter.get('/status', async (req, res) => {
  const [interfaces, internet] = await Promise.all([Promise.resolve(getHostInterfaces()), getInternetConnectivity()]);
  const active = db.prepare("SELECT mode,state,started_at AS startedAt FROM network_sessions WHERE state='active' AND device_id IN (SELECT id FROM devices WHERE owner_id=?) ORDER BY started_at DESC LIMIT 1")
    .get(req.device!.ownerId);
  const reportedInterfaces = db.prepare(`
    SELECT ni.id,ni.name,ni.kind,ni.address,ni.state,ni.is_default AS isDefault,
           ni.updated_at AS updatedAt,ni.device_id AS deviceId,d.name AS deviceName
    FROM network_interfaces ni
    JOIN devices d ON d.id=ni.device_id
    WHERE d.owner_id=? AND d.status!='revoked'
    ORDER BY ni.updated_at DESC,ni.name
  `).all(req.device!.ownerId);
  const usbUplink = interfaces.find((item) => item.kind === 'usb' && item.status === 'up');
  res.json({
    host: 'windows',
    mode: active ?? 'not_configured',
    internet: { connected: internet.connected, status: internet.status, latencyMs: internet.latencyMs },
    usbTethering: {
      connected: Boolean(usbUplink),
      status: usbUplink ? 'connected' : 'disconnected',
      interfaceName: usbUplink?.name ?? null,
      deviceName: usbUplink?.description ?? null,
      ipAddress: usbUplink?.ipv4 ?? null
    },
    hotspot: { active: false, supported: false, status: 'not_configured' },
    externalRouterMode: { enabled: false, supported: false, status: 'not_configured' },
    interfaces,
    reportedInterfaces,
    capabilities: { usbTetheringDetection: true, hotspotControl: false, routerControl: false, trafficCapture: false },
    note: 'USB tethering is detected from Windows adapter metadata. Internet reachability is probed; hotspot control still requires the Windows service.'
  });
});

networkRouter.get('/interfaces', requireOwner, (req, res) => {
  const hostInterfaces = getHostInterfaces();
  const reportedInterfaces = db.prepare(`
    SELECT ni.*,ni.is_default AS isDefault,d.name AS deviceName
    FROM network_interfaces ni
    JOIN devices d ON d.id=ni.device_id
    WHERE d.owner_id=? AND d.status!='revoked'
    ORDER BY d.name,ni.name
  `).all(req.device!.ownerId) as Array<{
    id:string;name:string;kind:string;address:string|null;state:string;isDefault:number;deviceName:string;
  }>;
  const combined = [
    ...hostInterfaces,
    ...reportedInterfaces.map((item) => ({
      id: item.id,
      name: `${item.name} · ${item.deviceName}`,
      kind: item.kind,
      status: item.state,
      state: item.state,
      address: item.address ?? undefined,
      ipv4: item.address ?? undefined,
      isDefaultGateway: item.isDefault === 1
    }))
  ];
  res.json({ interfaces: combined, hostInterfaces, reportedInterfaces });
});

networkRouter.post('/report', requirePermission('network.report'), (req, res) => {
  const parsed = z.object({
    interfaces: z.array(z.object({
      name: z.string().trim().min(1).max(120),
      kind: z.enum(['usb', 'wifi', 'ethernet', 'virtual', 'other']),
      address: z.string().max(100).optional(),
      state: z.enum(['up', 'down', 'unknown']),
      isDefault: z.boolean().default(false)
    })).max(30),
    internet: z.enum(['online', 'offline', 'unknown']).default('unknown'),
    hotspot: z.enum(['on', 'off', 'unsupported', 'unknown']).default('unknown')
  }).safeParse(req.body);

  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });

  const replaceDeviceInterfaces = db.transaction(() => {
    // Each gateway owns only its own reported rows; other devices are never deleted.
    db.prepare('DELETE FROM network_interfaces WHERE device_id=?').run(req.device!.id);
    const insert = db.prepare(`
      INSERT INTO network_interfaces
        (id,device_id,name,kind,address,state,is_default,updated_at)
      VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
    `);
    for (const item of parsed.data.interfaces) {
      insert.run(randomUUID(), req.device!.id, item.name, item.kind, item.address ?? null, item.state, item.isDefault ? 1 : 0);
    }
  });
  replaceDeviceInterfaces();

  emitOwner(req.device!.ownerId, 'network.status', {
    deviceId: req.device!.id,
    internet: parsed.data.internet,
    hotspot: parsed.data.hotspot,
    interfaces: parsed.data.interfaces,
    at: new Date().toISOString()
  });
  res.json({ ok: true, accepted: parsed.data.interfaces.length, deviceId: req.device!.id });
});

networkRouter.post('/usage', requirePermission('network.report'), (req, res) => {
  const parsed = z.object({
    samples: z.array(z.object({
      deviceId: z.string().uuid(),
      uploadBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      downloadBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      sampleKey: z.string().min(1).max(100)
    })).min(1).max(100)
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', details: parsed.error.flatten() });

  const insert = db.prepare('INSERT OR IGNORE INTO usage_records (id,device_id,upload_bytes,download_bytes,sample_key) VALUES (?,?,?,?,?)');
  let accepted = 0;
  const tx = db.transaction(() => {
    for (const sample of parsed.data.samples) {
      // A non-owner device may report usage only for itself, never for another paired device.
      if (req.device!.role !== 'owner' && sample.deviceId !== req.device!.id) continue;
      const exists = db.prepare('SELECT id FROM devices WHERE id=? AND owner_id=? AND status!=\'revoked\'')
        .get(sample.deviceId, req.device!.ownerId);
      if (!exists) continue;
      accepted += insert.run(randomUUID(), sample.deviceId, sample.uploadBytes, sample.downloadBytes, sample.sampleKey).changes;
    }
  });
  tx();
  res.json({ ok: true, accepted });
});

networkRouter.get('/usage', requireOwner, (req, res) => {
  const rows = db.prepare(`
    SELECT d.id AS deviceId,d.name,
      COALESCE(SUM(u.upload_bytes),0) AS uploadBytes,
      COALESCE(SUM(u.download_bytes),0) AS downloadBytes
    FROM devices d
    LEFT JOIN usage_records u ON u.device_id=d.id
    WHERE d.owner_id=? AND d.status!='revoked'
    GROUP BY d.id ORDER BY d.name
  `).all(req.device!.ownerId);
  res.json({ usage: rows });
});

networkRouter.post('/hotspot/start', requireOwner, (_req, res) => res.status(501).json({
  error: 'WINDOWS_ADAPTER_NOT_INSTALLED',
  message: 'No Windows hotspot service is installed. No network settings were changed.'
}));
networkRouter.post('/hotspot/stop', requireOwner, (_req, res) => res.status(501).json({
  error: 'WINDOWS_ADAPTER_NOT_INSTALLED',
  message: 'No Windows hotspot service is installed. No network settings were changed.'
}));
networkRouter.post('/router/configure', requireOwner, (_req, res) => res.status(501).json({
  error: 'ROUTER_ADAPTER_NOT_INSTALLED',
  message: 'Router configuration is intentionally outside the current scope. No router settings were changed.'
}));
