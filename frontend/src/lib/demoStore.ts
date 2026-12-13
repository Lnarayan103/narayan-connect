import {
  ApiError,
  type AuditLogEntry,
  type CallHistoryItem,
  type CallingStatusResponse,
  type Device,
  type DevicePermission,
  type DeviceUsageRecord,
  type HealthResponse,
  type NetworkInterface,
  type NetworkStatusResponse,
  type PairingCompleteRequest,
  type PairingCompleteResponse,
  type PairingTokenResponse,
} from '../types/api';

export interface DemoSimulationFlags {
  telephonyAvailable: boolean;
  networkControlsImplemented: boolean;
  usageMeasurementsAvailable: boolean;
}

interface DemoState {
  devices: Device[];
  permissionsByDevice: Record<string, DevicePermission[]>;
  callHistory: CallHistoryItem[];
  auditLogs: AuditLogEntry[];
  interfaces: NetworkInterface[];
  usageRecords: DeviceUsageRecord[];
  hotspotActive: boolean;
  externalRouterEnabled: boolean;
  activeTokens: Set<string>;
  flags: DemoSimulationFlags;
}

const DEFAULT_PERMISSIONS: Array<{ permission: string; description: string }> = [
  { permission: 'calling.dial', description: 'Initiate outgoing cellular calls via master gateway' },
  { permission: 'calling.receive', description: 'Receive incoming call alerts and answer calls' },
  { permission: 'network.read', description: 'Inspect network status, interfaces, and link metrics' },
  { permission: 'network.control', description: 'Toggle PC hotspot and routing controls' },
  { permission: 'devices.manage', description: 'Pair new devices and modify device permissions' },
  { permission: 'audit.read', description: 'Read security center audit events' },
];

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

function createInitialState(): DemoState {
  const devices: Device[] = [
    {
      id: 'dev-pixel-gw01',
      name: 'Pixel 9 Pro (SIM Gateway)',
      role: 'master_gateway',
      deviceType: 'android',
      platform: 'Android 15',
      appVersion: '0.9.4',
      status: 'online',
      lastSeen: minutesAgo(1),
      pairedAt: hoursAgo(120),
      ipAddress: '192.168.42.129',
      isTrusted: true,
      capabilities: ['usb_tether', 'sim_gateway', 'telephony_bridge'],
    },
    {
      id: 'dev-win-main',
      name: 'Workstation-WIN11',
      role: 'controller',
      deviceType: 'windows',
      platform: 'Windows 11 Pro 24H2',
      appVersion: '0.9.4',
      status: 'online',
      lastSeen: minutesAgo(0),
      pairedAt: hoursAgo(144),
      ipAddress: '127.0.0.1',
      isTrusted: true,
      capabilities: ['dashboard', 'hotspot_host', 'local_daemon'],
    },
    {
      id: 'dev-tab-s9',
      name: 'Galaxy Tab S9',
      role: 'client',
      deviceType: 'android',
      platform: 'Android 14',
      appVersion: '0.9.2',
      status: 'offline',
      lastSeen: hoursAgo(5),
      pairedAt: hoursAgo(48),
      ipAddress: '192.168.137.42',
      isTrusted: true,
      capabilities: ['network_client'],
    },
    {
      id: 'dev-old-phone',
      name: 'OnePlus 9 (Retired)',
      role: 'client',
      deviceType: 'android',
      platform: 'Android 13',
      appVersion: '0.8.1',
      status: 'revoked',
      lastSeen: hoursAgo(260),
      pairedAt: hoursAgo(400),
      revokedAt: hoursAgo(72),
      ipAddress: null,
      isTrusted: false,
      capabilities: [],
    },
  ];

  const permissionsByDevice: Record<string, DevicePermission[]> = {
    'dev-pixel-gw01': DEFAULT_PERMISSIONS.map((p) => ({
      ...p,
      allowed: p.permission !== 'devices.manage',
      updatedAt: hoursAgo(24),
    })),
    'dev-win-main': DEFAULT_PERMISSIONS.map((p) => ({
      ...p,
      allowed: true,
      updatedAt: hoursAgo(24),
    })),
    'dev-tab-s9': DEFAULT_PERMISSIONS.map((p) => ({
      ...p,
      allowed: p.permission === 'network.read' || p.permission === 'calling.receive',
      updatedAt: hoursAgo(12),
    })),
    'dev-old-phone': DEFAULT_PERMISSIONS.map((p) => ({
      ...p,
      allowed: false,
      updatedAt: hoursAgo(72),
    })),
  };

  const callHistory: CallHistoryItem[] = [
    {
      id: 'call-901',
      number: '+91 98201 44190',
      contactName: 'Rohan Sharma',
      direction: 'incoming',
      status: 'completed',
      durationSeconds: 184,
      gatewayId: 'dev-pixel-gw01',
      gatewayName: 'Pixel 9 Pro (SIM Gateway)',
      startedAt: minutesAgo(42),
      endedAt: minutesAgo(39),
    },
    {
      id: 'call-900',
      number: '+91 98110 72014',
      contactName: 'Fiber ISP Desk',
      direction: 'outgoing',
      status: 'completed',
      durationSeconds: 95,
      gatewayId: 'dev-pixel-gw01',
      gatewayName: 'Pixel 9 Pro (SIM Gateway)',
      startedAt: hoursAgo(3),
      endedAt: hoursAgo(2.97),
    },
    {
      id: 'call-899',
      number: '+91 80411 09211',
      contactName: null,
      direction: 'missed',
      status: 'missed',
      durationSeconds: 0,
      gatewayId: 'dev-pixel-gw01',
      gatewayName: 'Pixel 9 Pro (SIM Gateway)',
      startedAt: hoursAgo(7),
      endedAt: hoursAgo(7),
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud-101',
      timestamp: minutesAgo(4),
      action: 'device.heartbeat',
      actor: 'Pixel 9 Pro (SIM Gateway)',
      actorDeviceId: 'dev-pixel-gw01',
      target: 'local-daemon',
      severity: 'info',
      outcome: 'success',
      ipAddress: '192.168.42.129',
      message: 'USB gateway link verified over RNDIS interface',
    },
    {
      id: 'aud-102',
      timestamp: minutesAgo(26),
      action: 'permissions.updated',
      actor: 'Workstation-WIN11',
      actorDeviceId: 'dev-win-main',
      target: 'Galaxy Tab S9',
      severity: 'info',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: 'Updated calling.receive permission for Galaxy Tab S9',
    },
    {
      id: 'aud-103',
      timestamp: hoursAgo(2),
      action: 'auth.rejected',
      actor: 'Unknown client',
      target: '/api/v1/devices',
      severity: 'warning',
      outcome: 'denied',
      ipAddress: '192.168.137.88',
      message: 'Rejected request with expired bearer token',
    },
    {
      id: 'aud-104',
      timestamp: hoursAgo(72),
      action: 'device.revoked',
      actor: 'Workstation-WIN11',
      actorDeviceId: 'dev-win-main',
      target: 'OnePlus 9 (Retired)',
      severity: 'warning',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: 'Revoked credentials and invalidated active Socket.IO session',
    },
  ];

  const interfaces: NetworkInterface[] = [
    {
      id: 'if-rndis0',
      name: 'USB RNDIS (Pixel 9 Pro)',
      type: 'usb',
      status: 'up',
      ipv4: '192.168.42.104',
      ipv6: 'fe80::4a2c:19ff:fe88:1a04',
      mac: '48:2C:19:88:1A:04',
      speedMbps: 425,
      rxBytes: 1_842_910_208,
      txBytes: 412_384_512,
      isDefaultGateway: true,
    },
    {
      id: 'if-wlan0',
      name: 'Intel Wi-Fi 6E AX211',
      type: 'wifi',
      status: 'up',
      ipv4: '192.168.137.1',
      ipv6: 'fe80::9c12:77ff:fe01:552b',
      mac: '9E:12:77:01:55:2B',
      speedMbps: 866,
      rxBytes: 620_114_920,
      txBytes: 1_190_442_100,
      isDefaultGateway: false,
    },
    {
      id: 'if-eth0',
      name: 'Realtek PCIe 2.5GbE',
      type: 'ethernet',
      status: 'down',
      ipv4: null,
      ipv6: null,
      mac: 'A4:BB:6D:14:90:C1',
      speedMbps: null,
      rxBytes: 0,
      txBytes: 0,
      isDefaultGateway: false,
    },
  ];

  const usageRecords: DeviceUsageRecord[] = [
    {
      deviceId: 'dev-win-main',
      deviceName: 'Workstation-WIN11',
      uploadBytes: 382_400_120,
      downloadBytes: 1_412_880_640,
      periodStart: hoursAgo(24),
      periodEnd: new Date().toISOString(),
      lastUpdated: minutesAgo(1),
    },
    {
      deviceId: 'dev-tab-s9',
      deviceName: 'Galaxy Tab S9',
      uploadBytes: 48_910_000,
      downloadBytes: 329_450_200,
      periodStart: hoursAgo(24),
      periodEnd: new Date().toISOString(),
      lastUpdated: hoursAgo(5),
    },
  ];

  return {
    devices,
    permissionsByDevice,
    callHistory,
    auditLogs,
    interfaces,
    usageRecords,
    hotspotActive: false,
    externalRouterEnabled: false,
    activeTokens: new Set<string>(),
    flags: {
      telephonyAvailable: false,
      networkControlsImplemented: false,
      usageMeasurementsAvailable: true,
    },
  };
}

let state: DemoState = createInitialState();
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

export function subscribeDemoStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDemoFlags(): DemoSimulationFlags {
  return { ...state.flags };
}

export function setDemoFlags(partial: Partial<DemoSimulationFlags>): void {
  state = {
    ...state,
    flags: { ...state.flags, ...partial },
  };
  notify();
}

export function resetDemoStore(): void {
  state = createInitialState();
  notify();
}

export function getDemoUsageRecords(): DeviceUsageRecord[] {
  return state.flags.usageMeasurementsAvailable ? [...state.usageRecords] : [];
}

function appendAudit(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): void {
  state.auditLogs = [
    {
      id: `aud-${Date.now()}`,
      timestamp: new Date().toISOString(),
      ...entry,
    },
    ...state.auditLogs,
  ];
}

export const demoHandlers = {
  async getHealth(): Promise<HealthResponse> {
    return {
      status: 'ok',
      service: 'narayan-connect-daemon (demo)',
      version: '0.9.4-demo',
      uptimeSeconds: 18420,
      timestamp: new Date().toISOString(),
      authenticated: true,
      components: {
        deviceRegistry: 'ready',
        pairing: 'ready',
        auditLog: 'ready',
        networkControl: state.flags.networkControlsImplemented ? 'ready' : 'not_implemented',
        telephonyAdapter: state.flags.telephonyAvailable ? 'ready' : 'not_configured',
      },
    };
  },

  async createPairingToken(role: 'master' | 'client' = 'client'): Promise<PairingTokenResponse> {
    const token = `NC-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;
    state.activeTokens.add(token);
    appendAudit({
      action: 'pairing.token_issued',
      actor: 'Workstation-WIN11',
      target: 'pairing-service',
      severity: 'info',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: 'Generated one-time pairing token (5 min TTL)',
    });
    return {
      token,
      role,
      expiresInSeconds: 300,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      serverUrl: 'http://127.0.0.1:8765/api/v1',
    };
  },

  async completePairing(body: PairingCompleteRequest): Promise<PairingCompleteResponse> {
    if (!body.token || !state.activeTokens.has(body.token)) {
      throw new ApiError({
        status: 409,
        code: 'CONFLICT',
        message: 'Pairing token is invalid, expired, or already consumed.',
      });
    }
    state.activeTokens.delete(body.token);
    const id = `dev-${Date.now().toString(36)}`;
    const newDevice: Device = {
      id,
      name: body.name.trim(),
      role: body.deviceType === 'master_android' ? 'master' : 'client',
      deviceType: body.deviceType,
      platform: body.platform || 'Android',
      appVersion: body.appVersion || '0.9.4',
      status: 'online',
      lastSeen: new Date().toISOString(),
      pairedAt: new Date().toISOString(),
      ipAddress: '192.168.137.65',
      isTrusted: true,
    };
    state.devices = [newDevice, ...state.devices];
    state.permissionsByDevice[id] = DEFAULT_PERMISSIONS.map((p) => ({
      ...p,
      allowed: p.permission === 'network.read',
      updatedAt: new Date().toISOString(),
    }));
    appendAudit({
      action: 'pairing.completed',
      actor: newDevice.name,
      actorDeviceId: newDevice.id,
      target: newDevice.name,
      severity: 'info',
      outcome: 'success',
      ipAddress: newDevice.ipAddress,
      message: `Paired new ${newDevice.deviceType} device (${newDevice.platform})`,
    });
    notify();
    return {
      device: newDevice,
      message: 'Device paired in Demo mode.',
    };
  },

  async getDevices(): Promise<{ devices: Device[] }> {
    return { devices: [...state.devices] };
  },

  async getDevicePermissions(deviceId: string): Promise<{ deviceId: string; permissions: DevicePermission[] }> {
    const perms = state.permissionsByDevice[deviceId] ?? DEFAULT_PERMISSIONS.map((p) => ({ ...p, allowed: false }));
    return { deviceId, permissions: perms.map((p) => ({ ...p })) };
  },

  async patchDevicePermissions(
    deviceId: string,
    updates: Array<{ permission: string; allowed: boolean }>,
  ): Promise<{ deviceId: string; permissions: DevicePermission[] }> {
    const device = state.devices.find((d) => d.id === deviceId);
    if (device?.status === 'revoked') {
      throw new ApiError({
        status: 409,
        code: 'CONFLICT',
        message: 'Cannot modify permissions for a revoked device.',
      });
    }
    const current = state.permissionsByDevice[deviceId] ?? DEFAULT_PERMISSIONS.map((p) => ({ ...p, allowed: false }));
    const next = current.map((item) => {
      const match = updates.find((u) => u.permission === item.permission);
      return match ? { ...item, allowed: match.allowed, updatedAt: new Date().toISOString() } : item;
    });
    state.permissionsByDevice[deviceId] = next;
    appendAudit({
      action: 'permissions.updated',
      actor: 'Workstation-WIN11',
      target: device?.name ?? deviceId,
      severity: 'info',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: `Updated ${updates.length} permission rule(s)`,
    });
    notify();
    return { deviceId, permissions: next };
  },

  async revokeDevice(deviceId: string): Promise<{ deviceId: string; revoked: boolean; revokedAt: string }> {
    const target = state.devices.find((d) => d.id === deviceId);
    if (target?.status === 'revoked') {
      throw new ApiError({
        status: 409,
        code: 'CONFLICT',
        message: 'Device is already revoked.',
      });
    }
    const revokedAt = new Date().toISOString();
    state.devices = state.devices.map((d) =>
      d.id === deviceId ? { ...d, status: 'revoked', revokedAt, isTrusted: false } : d,
    );
    appendAudit({
      action: 'device.revoked',
      actor: 'Workstation-WIN11',
      target: target?.name ?? deviceId,
      severity: 'warning',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: `Revoked access for ${target?.name ?? deviceId}`,
    });
    notify();
    return { deviceId, revoked: true, revokedAt };
  },

  async getNetworkStatus(): Promise<NetworkStatusResponse> {
    return {
      internet: {
        connected: true,
        status: 'connected',
        publicIp: '103.84.212.19',
        latencyMs: 28,
        gateway: '192.168.42.129',
      },
      usbTethering: {
        connected: true,
        status: 'connected',
        interfaceName: 'USB RNDIS (Pixel 9 Pro)',
        deviceName: 'Pixel 9 Pro (SIM Gateway)',
        ipAddress: '192.168.42.104',
      },
      hotspot: {
        active: state.hotspotActive,
        supported: state.flags.networkControlsImplemented,
        status: state.flags.networkControlsImplemented
          ? state.hotspotActive
            ? 'active'
            : 'inactive'
          : 'not_configured',
        ssid: state.hotspotActive ? 'Narayan-PC-5G' : null,
        band: state.hotspotActive ? '5 GHz' : null,
        connectedClients: state.hotspotActive ? 1 : 0,
      },
      externalRouterMode: {
        enabled: state.externalRouterEnabled,
        supported: false,
        status: 'not_configured',
        mode: null,
        upstreamInterface: null,
      },
      throughput: state.flags.usageMeasurementsAvailable
        ? {
            rxBytesPerSec: 1_840_000,
            txBytesPerSec: 412_000,
            totalRxBytes: 1_742_330_840,
            totalTxBytes: 431_310_120,
            measuredAt: new Date().toISOString(),
          }
        : null,
    };
  },

  async getNetworkInterfaces(): Promise<{ interfaces: NetworkInterface[] }> {
    return { interfaces: [...state.interfaces] };
  },

  async startHotspot(): Promise<{ active: boolean; status: string; message: string }> {
    if (!state.flags.networkControlsImplemented) {
      throw new ApiError({
        status: 501,
        code: 'NOT_IMPLEMENTED',
        rawCode: 'not_configured',
        message: 'Integration not implemented yet',
      });
    }
    state.hotspotActive = true;
    appendAudit({
      action: 'network.hotspot_started',
      actor: 'Workstation-WIN11',
      target: 'Intel Wi-Fi 6E AX211',
      severity: 'info',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: 'Started local PC hotspot (Demo simulation)',
    });
    notify();
    return { active: true, status: 'active', message: 'Hotspot started (Demo mode).' };
  },

  async stopHotspot(): Promise<{ active: boolean; status: string; message: string }> {
    if (!state.flags.networkControlsImplemented) {
      throw new ApiError({
        status: 501,
        code: 'NOT_IMPLEMENTED',
        rawCode: 'not_configured',
        message: 'Integration not implemented yet',
      });
    }
    state.hotspotActive = false;
    appendAudit({
      action: 'network.hotspot_stopped',
      actor: 'Workstation-WIN11',
      target: 'Intel Wi-Fi 6E AX211',
      severity: 'info',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: 'Stopped local PC hotspot (Demo simulation)',
    });
    notify();
    return { active: false, status: 'inactive', message: 'Hotspot stopped (Demo mode).' };
  },

  async getCallingStatus(): Promise<CallingStatusResponse> {
    return {
      available: state.flags.telephonyAvailable,
      configured: state.flags.telephonyAvailable,
      status: state.flags.telephonyAvailable ? 'active' : 'not_configured',
      reason: state.flags.telephonyAvailable
        ? undefined
        : 'Telephony adapter not configured. Enable "Simulate telephony adapter" in the Demo bar to preview active calling controls.',
      adapterName: state.flags.telephonyAvailable ? 'Android HFP/ADB Audio Bridge (Demo)' : null,
      masterGateway: {
        id: 'dev-pixel-gw01',
        name: 'Pixel 9 Pro (SIM Gateway)',
        platform: 'Android 15',
        online: true,
        compatible: true,
        compatibilityNotes: state.flags.telephonyAvailable
          ? 'SIM 1 ready · Audio bridge active (Demo)'
          : 'Device online · Cellular audio bridge not configured',
        simOperator: 'Jio 5G',
        simSlot: 'SIM 1',
        signalStrength: -78,
        audioBridgeReady: state.flags.telephonyAvailable,
      },
      activeCall: null,
    };
  },

  async dialCall(number: string, gatewayId: string): Promise<{ callId: string; status: string; number: string; gatewayId: string }> {
    if (!state.flags.telephonyAvailable) {
      throw new ApiError({
        status: 501,
        code: 'NOT_IMPLEMENTED',
        rawCode: 'not_configured',
        message: 'Telephony adapter not configured. Cellular call placement is not implemented yet.',
      });
    }
    const callId = `call-${Date.now().toString(36)}`;
    state.callHistory = [
      {
        id: callId,
        number,
        contactName: null,
        direction: 'outgoing',
        status: 'completed',
        durationSeconds: 12,
        gatewayId,
        gatewayName: 'Pixel 9 Pro (SIM Gateway)',
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      },
      ...state.callHistory,
    ];
    appendAudit({
      action: 'calling.dial',
      actor: 'Workstation-WIN11',
      target: number,
      severity: 'info',
      outcome: 'success',
      ipAddress: '127.0.0.1',
      message: `Dialed ${number} via ${gatewayId} (Demo mode)`,
    });
    notify();
    return { callId, status: 'dialing', number, gatewayId };
  },

  async getCallHistory(): Promise<{ calls: CallHistoryItem[]; available: boolean }> {
    return {
      calls: [...state.callHistory],
      available: state.flags.telephonyAvailable,
    };
  },

  async getAuditLogs(): Promise<{ events: AuditLogEntry[] }> {
    return { events: [...state.auditLogs] };
  },
};
