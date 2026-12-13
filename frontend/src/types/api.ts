export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'NOT_IMPLEMENTED'
  | 'NOT_CONFIGURED'
  | 'NETWORK_ERROR'
  | 'HTTP_ERROR';

export interface ApiErrorPayload {
  error?: string;
  code?: string;
  message?: string;
  details?: unknown;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly rawCode?: string;
  public readonly details?: unknown;

  constructor(params: {
    message: string;
    status: number;
    code: ApiErrorCode;
    rawCode?: string;
    details?: unknown;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.rawCode = params.rawCode;
    this.details = params.details;
  }

  get isNotImplemented(): boolean {
    return (
      this.status === 501 ||
      this.code === 'NOT_IMPLEMENTED' ||
      this.code === 'NOT_CONFIGURED' ||
      this.rawCode === 'not_configured' ||
      this.rawCode === 'not_implemented'
    );
  }

  get isUnauthorized(): boolean {
    return this.status === 401 || this.code === 'UNAUTHORIZED';
  }

  get isForbidden(): boolean {
    return this.status === 403 || this.code === 'FORBIDDEN';
  }

  get isConflict(): boolean {
    return this.status === 409 || this.code === 'CONFLICT';
  }

  get isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR' || this.status === 0;
  }
}

/* --- Health --- */
export interface HealthResponse {
  status: 'ok' | 'degraded' | 'error' | string;
  service?: string;
  version?: string;
  uptimeSeconds?: number;
  timestamp?: string;
  authenticated?: boolean;
  components?: Record<string, string | boolean>;
}

/* --- Pairing --- */
export interface PairingTokenResponse {
  token: string;
  role?: 'master' | 'client' | 'guest';
  expiresAt?: string;
  expiresInSeconds?: number;
  qrPayload?: string;
  serverUrl?: string;
}

export interface PairingCompleteRequest {
  token: string;
  name: string;
  deviceType: 'master_android' | 'client_android';
  platform?: string;
  appVersion?: string;
}

export interface PairingCompleteResponse {
  device: Device;
  authToken?: string;
  accessToken?: string;
  message?: string;
}

/* --- Devices & Permissions --- */
export type DeviceStatus = 'online' | 'offline' | 'revoked' | 'pending' | string;
export type DeviceRole = 'master_gateway' | 'controller' | 'client' | 'gateway' | 'admin' | string;

export interface Device {
  id: string;
  name: string;
  role?: DeviceRole;
  deviceType?: string;
  platform?: string;
  model?: string;
  appVersion?: string;
  batteryPercent?: number | null;
  connection?: string | null;
  status: DeviceStatus;
  lastSeen?: string | null;
  pairedAt?: string | null;
  revokedAt?: string | null;
  ipAddress?: string | null;
  isTrusted?: boolean;
  capabilities?: string[];
}

export interface DevicesResponse {
  devices: Device[];
}

export interface DevicePermission {
  permission: string;
  allowed: boolean;
  description?: string;
  updatedAt?: string;
}

export interface DevicePermissionsResponse {
  deviceId: string;
  permissions: DevicePermission[];
}

export interface UpdateDevicePermissionsRequest {
  permissions: Array<{
    permission: string;
    allowed: boolean;
  }>;
}

export interface RevokeDeviceResponse {
  deviceId?: string;
  revoked: boolean;
  revokedAt?: string;
  message?: string;
}

/* --- Network --- */
export type SubsystemState =
  | 'connected'
  | 'disconnected'
  | 'active'
  | 'inactive'
  | 'degraded'
  | 'not_configured'
  | 'unavailable'
  | string;

export interface NetworkThroughput {
  rxBytesPerSec?: number | null;
  txBytesPerSec?: number | null;
  totalRxBytes?: number | null;
  totalTxBytes?: number | null;
  measuredAt?: string | null;
}

export interface NetworkStatusResponse {
  host?: string;
  interfaces?: NetworkInterface[];
  reportedInterfaces?: NetworkInterface[];
  internet?: {
    connected: boolean;
    status?: SubsystemState;
    publicIp?: string | null;
    latencyMs?: number | null;
    gateway?: string | null;
  };
  usbTethering?: {
    connected: boolean;
    status?: SubsystemState;
    interfaceName?: string | null;
    deviceName?: string | null;
    ipAddress?: string | null;
  };
  hotspot?: {
    active: boolean;
    supported?: boolean;
    status?: SubsystemState;
    ssid?: string | null;
    band?: string | null;
    connectedClients?: number | null;
  };
  externalRouterMode?: {
    enabled: boolean;
    supported?: boolean;
    status?: SubsystemState;
    mode?: string | null;
    upstreamInterface?: string | null;
  };
  throughput?: NetworkThroughput | null;
  status?: SubsystemState;
  code?: string;
  message?: string;
}

export interface NetworkInterface {
  id?: string;
  name: string;
  type: 'usb' | 'wifi' | 'ethernet' | 'cellular' | 'virtual' | 'loopback' | string;
  status: 'up' | 'down' | 'unknown' | string;
  ipv4?: string | null;
  ipv6?: string | null;
  mac?: string | null;
  speedMbps?: number | null;
  rxBytes?: number | null;
  txBytes?: number | null;
  isDefaultGateway?: boolean;
  deviceId?: string;
  deviceName?: string;
  updatedAt?: string;
}

export interface NetworkInterfacesResponse {
  interfaces: NetworkInterface[];
  status?: SubsystemState;
  code?: string;
  message?: string;
}

export interface HotspotActionResponse {
  active?: boolean;
  status?: SubsystemState;
  code?: string;
  message?: string;
}

/* --- Calling / Telephony --- */
export interface MasterGatewayInfo {
  id: string;
  name: string;
  platform?: string;
  online: boolean;
  compatible: boolean;
  compatibilityNotes?: string;
  simOperator?: string | null;
  simSlot?: string | null;
  signalStrength?: number | null;
  audioBridgeReady?: boolean;
}

export interface CallingStatusResponse {
  available: boolean;
  remoteCommandDispatch?: boolean;
  configured?: boolean;
  status?: SubsystemState;
  reason?: string;
  code?: string;
  adapterName?: string | null;
  masterGateway?: MasterGatewayInfo | null;
  activeCall?: ActiveCallState | null;
}

export interface DialRequest {
  number: string;
  gatewayId: string;
}

export interface DialResponse {
  callId?: string;
  status: string;
  number?: string;
  gatewayId?: string;
  message?: string;
}

export interface CallHistoryItem {
  id: string;
  number: string;
  contactName?: string | null;
  direction: 'incoming' | 'outgoing' | 'missed' | string;
  status: 'completed' | 'missed' | 'rejected' | 'failed' | 'ringing' | 'answered' | string;
  durationSeconds?: number | null;
  gatewayId?: string | null;
  gatewayName?: string | null;
  startedAt: string;
  endedAt?: string | null;
}

export interface CallHistoryResponse {
  calls: CallHistoryItem[];
  available?: boolean;
  status?: SubsystemState;
  message?: string;
}

export interface ActiveCallState {
  callId: string;
  number: string;
  contactName?: string | null;
  gatewayId?: string;
  gatewayName?: string;
  direction: 'incoming' | 'outgoing';
  state: 'ringing' | 'dialing' | 'answered' | 'ended';
  startedAt: string;
  answeredAt?: string | null;
}

/* --- Audit & Security --- */
export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  actor?: string | null;
  actorDeviceId?: string | null;
  target?: string | null;
  severity?: 'info' | 'warning' | 'critical' | string;
  outcome?: 'success' | 'denied' | 'failure' | string;
  ipAddress?: string | null;
  message?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AuditLogsResponse {
  events: AuditLogEntry[];
}

/* --- Data Usage --- */
export interface DeviceUsageRecord {
  deviceId: string;
  deviceName: string;
  uploadBytes: number;
  downloadBytes: number;
  periodStart: string;
  periodEnd: string;
  lastUpdated: string;
}

/* --- Socket.IO Live Events --- */
export type SocketEventName =
  | 'server.ready'
  | 'device.online'
  | 'device.offline'
  | 'device.heartbeat'
  | 'device.permissions.updated'
  | 'device.revoked'
  | 'network.status'
  | 'message.received'
  | 'network.connected'
  | 'network.disconnected'
  | 'call.incoming'
  | 'call.outgoing'
  | 'call.answered'
  | 'call.ended'
  | 'call.failed'
  | 'call.command.updated'
  | 'gateway.status'
  | 'gateway.error'
  | 'usage.updated'
  | 'security.alert';

export interface LiveEventRecord {
  id: string;
  event: SocketEventName;
  receivedAt: string;
  summary: string;
  severity: 'info' | 'warning' | 'critical';
  payload: Record<string, unknown>;
}
