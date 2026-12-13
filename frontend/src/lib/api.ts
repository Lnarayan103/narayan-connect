import {
  ApiError,
  type ApiErrorCode,
  type ApiErrorPayload,
  type AuditLogEntry,
  type AuditLogsResponse,
  type CallHistoryItem,
  type CallHistoryResponse,
  type CallingStatusResponse,
  type Device,
  type DevicePermission,
  type DevicePermissionsResponse,
  type DevicesResponse,
  type DialRequest,
  type DialResponse,
  type HealthResponse,
  type HotspotActionResponse,
  type MasterGatewayInfo,
  type NetworkInterface,
  type NetworkInterfacesResponse,
  type NetworkStatusResponse,
  type PairingCompleteRequest,
  type PairingCompleteResponse,
  type PairingTokenResponse,
  type RevokeDeviceResponse,
  type UpdateDevicePermissionsRequest,
} from '../types/api';
import { demoHandlers } from './demoStore';

export const DEFAULT_API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'https://api.sntrades.in/api/v1';

interface ClientConfig {
  baseUrl: string;
  demoMode: boolean;
}

// Keep authentication tokens strictly in memory (never browser localStorage).
let inMemoryToken = '';

let clientConfig: ClientConfig = {
  baseUrl: DEFAULT_API_BASE_URL,
  demoMode: false,
};

export function configureApiClient(next: Partial<ClientConfig>): void {
  if (next.baseUrl !== undefined) {
    clientConfig.baseUrl = next.baseUrl.trim().replace(/\/+$/, '') || DEFAULT_API_BASE_URL;
  }
  if (next.demoMode !== undefined) {
    clientConfig.demoMode = next.demoMode;
  }
}

export function getApiBaseUrl(): string {
  return clientConfig.baseUrl;
}

export function getBackendOrigin(baseUrl = clientConfig.baseUrl): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return 'http://127.0.0.1:8765';
  }
}

export function getAuthToken(): string {
  return inMemoryToken;
}

export function setAuthToken(token: string): void {
  inMemoryToken = token.trim();
}

export function clearAuthToken(): void {
  inMemoryToken = '';
}

const OWNER_REFRESH_KEY = 'narayan_connect_owner_refresh';
let refreshInFlight: Promise<string | null> | null = null;

function readOwnerRefreshToken(): string {
  try { return window.localStorage.getItem(OWNER_REFRESH_KEY) ?? ''; } catch { return ''; }
}
export function hasOwnerRefreshSession(): boolean {
  return Boolean(readOwnerRefreshToken());
}
function saveOwnerRefreshToken(token: string): void {
  try { if (token) window.localStorage.setItem(OWNER_REFRESH_KEY, token); else window.localStorage.removeItem(OWNER_REFRESH_KEY); } catch { /* browser storage unavailable */ }
}
function notifyAuthTokenChanged(token: string): void {
  window.dispatchEvent(new CustomEvent('narayan-auth-token-updated', { detail: { token } }));
}

export async function enrollOwnerSession(): Promise<void> {
  if (!inMemoryToken) throw new Error('Apply a valid Owner access token first.');
  const response = await fetch(`${clientConfig.baseUrl}/auth/session/enroll`, {
    method: 'POST',
    headers: { Accept: 'application/json', Authorization: `Bearer ${inMemoryToken}` },
  });
  const payload = await response.json().catch(() => ({})) as { refreshToken?: string };
  if (!response.ok || !payload.refreshToken) throw new Error('Could not enable automatic Owner session renewal. Verify the Owner token.');
  saveOwnerRefreshToken(payload.refreshToken);
}

export async function restoreOwnerSession(): Promise<string | null> {
  const refreshToken = readOwnerRefreshToken();
  if (!refreshToken) return null;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${clientConfig.baseUrl}/auth/session/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      const payload = await response.json().catch(() => ({})) as { accessToken?: string; refreshToken?: string };
      if (!response.ok || !payload.accessToken || !payload.refreshToken) {
        // Another open dashboard tab may have rotated this token already.
        if (response.status === 401 && readOwnerRefreshToken() === refreshToken) saveOwnerRefreshToken('');
        return null;
      }
      saveOwnerRefreshToken(payload.refreshToken);
      inMemoryToken = payload.accessToken;
      notifyAuthTokenChanged(payload.accessToken);
      return payload.accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function revokeOwnerSession(): Promise<void> {
  const refreshToken = readOwnerRefreshToken();
  if (refreshToken) {
    try {
      await fetch(`${clientConfig.baseUrl}/auth/session/revoke`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    } catch { /* local logout must still complete */ }
  }
  saveOwnerRefreshToken('');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && !Number.isNaN(value) ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function classifyError(status: number, payload?: ApiErrorPayload): {
  code: ApiErrorCode;
  message: string;
} {
  const serverMessage = payload?.message || payload?.error;
  const rawCode = payload?.code;

  if (rawCode === 'not_configured' || status === 501) {
    return {
      code: rawCode === 'not_configured' ? 'NOT_CONFIGURED' : 'NOT_IMPLEMENTED',
      message: serverMessage || 'Integration not implemented yet.',
    };
  }

  switch (status) {
    case 401:
      return {
        code: 'UNAUTHORIZED',
        message: serverMessage || 'Authentication required. Provide a valid bearer token in Settings.',
      };
    case 403:
      return {
        code: 'FORBIDDEN',
        message: serverMessage || 'Access denied. This device or token lacks the required permission.',
      };
    case 409:
      return {
        code: 'CONFLICT',
        message: serverMessage || 'Request conflicted with the current backend state.',
      };
    default:
      return {
        code: 'HTTP_ERROR',
        message: serverMessage || `Backend returned HTTP ${status}.`,
      };
  }
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    authenticated?: boolean;
    signal?: AbortSignal;
    overrideBaseUrl?: string;
    skipAuthRefresh?: boolean;
  } = {},
): Promise<T> {
  const { method = 'GET', body, authenticated = true, signal, overrideBaseUrl, skipAuthRefresh = false } = options;
  const baseUrl = (overrideBaseUrl ?? clientConfig.baseUrl).replace(/\/+$/, '');
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (authenticated && inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: isAbort
        ? 'Request cancelled.'
        : `Cannot reach Narayan Connect backend at ${baseUrl}. Verify the configured API URL and service health.`,
      details: err,
    });
  }

  const contentType = response.headers.get('content-type') || '';
  let parsed: unknown = undefined;
  if (contentType.includes('application/json')) {
    try {
      parsed = await response.json();
    } catch {
      parsed = undefined;
    }
  } else {
    const text = await response.text().catch(() => '');
    if (text) {
      parsed = { message: text };
    }
  }

  if (!response.ok && response.status === 401 && authenticated && !skipAuthRefresh && hasOwnerRefreshSession()) {
    const renewed = await restoreOwnerSession();
    if (renewed) return request<T>(path, { ...options, skipAuthRefresh: true });
  }

  if (!response.ok) {
    const payload = (parsed && typeof parsed === 'object' ? parsed : undefined) as
      | ApiErrorPayload
      | undefined;
    const classified = classifyError(response.status, payload);
    throw new ApiError({
      status: response.status,
      code: classified.code,
      rawCode: payload?.code,
      message: classified.message,
      details: payload?.details ?? payload,
    });
  }

  return parsed as T;
}

/* Normalizers map camelCase and snake_case backend payloads without fabricating missing data */
function normalizeDevice(raw: unknown): Device | null {
  const r = asRecord(raw);
  if (!r) return null;
  const id = asString(r.id) ?? asString(r.deviceId) ?? asString(r.device_id);
  if (!id) return null;
  const revokedAt = asString(r.revokedAt) ?? asString(r.revoked_at) ?? null;
  const rawStatus =
    asString(r.status) ??
    (revokedAt ? 'revoked' : asBoolean(r.online) === true ? 'online' : asBoolean(r.online) === false ? 'offline' : 'offline');

  return {
    id,
    name: asString(r.name) ?? asString(r.deviceName) ?? asString(r.device_name) ?? id,
    role: asString(r.role) ?? asString(r.deviceRole) ?? asString(r.device_role),
    deviceType: asString(r.deviceType) ?? asString(r.device_type) ?? asString(r.type),
    platform: asString(r.platform) ?? asString(r.os),
    model: asString(r.model),
    appVersion: asString(r.appVersion) ?? asString(r.app_version),
    batteryPercent: asNumber(r.batteryPercent) ?? asNumber(r.battery_percent) ?? null,
    connection: asString(r.connection),
    status: rawStatus,
    lastSeen: asString(r.lastSeen) ?? asString(r.last_seen) ?? null,
    pairedAt: asString(r.pairedAt) ?? asString(r.paired_at) ?? asString(r.createdAt) ?? asString(r.created_at) ?? null,
    revokedAt,
    ipAddress: asString(r.ipAddress) ?? asString(r.ip_address) ?? asString(r.ip) ?? null,
    isTrusted: asBoolean(r.isTrusted) ?? asBoolean(r.trusted),
    capabilities: Array.isArray(r.capabilities) ? (r.capabilities as string[]) : undefined,
  };
}

function normalizeDevices(data: unknown): DevicesResponse {
  const rec = asRecord(data);
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(rec?.devices)
      ? rec.devices
      : Array.isArray(rec?.items)
        ? rec.items
        : Array.isArray(rec?.data)
          ? rec.data
          : [];
  const devices = rawList.map(normalizeDevice).filter((d): d is Device => d !== null);
  return { devices };
}

function normalizePermissions(deviceId: string, data: unknown): DevicePermissionsResponse {
  const rec = asRecord(data);
  const rawPerms = Array.isArray(data)
    ? data
    : Array.isArray(rec?.permissions)
      ? rec.permissions
      : asRecord(rec?.permissions);

  let permissions: DevicePermission[] = [];
  if (Array.isArray(rawPerms)) {
    permissions = rawPerms
      .map((item): DevicePermission | null => {
        const p = asRecord(item);
        if (!p) return null;
        const key = asString(p.permission) ?? asString(p.name) ?? asString(p.key);
        if (!key) return null;
        return {
          permission: key,
          allowed: Boolean(p.allowed ?? p.enabled ?? p.granted),
          description: asString(p.description),
          updatedAt: asString(p.updatedAt) ?? asString(p.updated_at),
        };
      })
      .filter((p): p is DevicePermission => p !== null);
  } else if (rawPerms && typeof rawPerms === 'object') {
    permissions = Object.entries(rawPerms).map(([permission, allowed]) => ({
      permission,
      allowed: Boolean(allowed),
    }));
  }

  return { deviceId, permissions };
}

function normalizePairingToken(data: unknown): PairingTokenResponse {
  const r = asRecord(data) ?? {};
  const token =
    asString(r.token) ?? asString(r.pairingToken) ?? asString(r.pairing_token) ?? '';
  return {
    token,
    role: (r.role === 'master' || r.role === 'client' || r.role === 'guest') ? r.role : undefined,
    expiresAt: asString(r.expiresAt) ?? asString(r.expires_at),
    expiresInSeconds:
      asNumber(r.expiresInSeconds) ?? asNumber(r.expires_in) ?? asNumber(r.ttlSeconds),
    qrPayload: asString(r.qrPayload) ?? asString(r.qr_payload),
    serverUrl: asString(r.serverUrl) ?? asString(r.server_url),
  };
}

function normalizePairingComplete(data: unknown): PairingCompleteResponse {
  const r = asRecord(data) ?? {};
  const device = normalizeDevice(r.device ?? r) ?? {
    id: asString(r.deviceId) ?? asString(r.id) ?? 'paired-device',
    name: asString(r.name) ?? 'Paired Device',
    status: 'online',
  };
  return {
    device,
    authToken: asString(r.authToken) ?? asString(r.auth_token) ?? asString(r.token),
    accessToken: asString(r.accessToken) ?? asString(r.access_token),
    message: asString(r.message),
  };
}

function normalizeReportedNetworkInterface(item: unknown): NetworkInterface | null {
  const row = asRecord(item);
  if (!row) return null;
  const name = asString(row.name);
  if (!name) return null;
  return {
    id: asString(row.id),
    name,
    type: asString(row.kind) ?? asString(row.type) ?? 'other',
    status: asString(row.state) ?? asString(row.status) ?? 'unknown',
    ipv4: asString(row.address) ?? asString(row.ipv4) ?? null,
    isDefaultGateway: asBoolean(row.isDefault) ?? asBoolean(row.isDefaultGateway),
    deviceId: asString(row.deviceId) ?? asString(row.device_id),
    deviceName: asString(row.deviceName) ?? asString(row.device_name),
    updatedAt: asString(row.updatedAt) ?? asString(row.updated_at),
  };
}

function normalizeNetworkStatus(data: unknown): NetworkStatusResponse {
  const r = asRecord(data) ?? {};
  const internetRec = asRecord(r.internet);
  const usbRec = asRecord(r.usbTethering ?? r.usb_tethering);
  const hotspotRec = asRecord(r.hotspot);
  const routerRec = asRecord(r.externalRouterMode ?? r.external_router_mode);
  const throughputRec = asRecord(r.throughput ?? r.bandwidth);
  const capabilities = asRecord(r.capabilities);
  const internetState = asString(r.internet);
  const hotspotState = asString(r.hotspot);

  const internetConnected =
    asBoolean(internetRec?.connected) ??
    asBoolean(r.internetConnected) ??
    asBoolean(r.internet_connected) ??
    (internetState ? internetState === 'online' : undefined);

  const usbConnected =
    asBoolean(usbRec?.connected) ??
    asBoolean(r.usbTetheringConnected) ??
    asBoolean(r.usb_tethering_connected);

  const hotspotActive =
    asBoolean(hotspotRec?.active) ??
    asBoolean(r.hotspotActive) ??
    asBoolean(r.hotspot_active);

  return {
    host: asString(r.host),
    interfaces: Array.isArray(r.interfaces)
      ? r.interfaces.map(normalizeReportedNetworkInterface).filter((item): item is NetworkInterface => item !== null)
      : undefined,
    reportedInterfaces: Array.isArray(r.reportedInterfaces)
      ? r.reportedInterfaces.map(normalizeReportedNetworkInterface).filter((item): item is NetworkInterface => item !== null)
      : undefined,
    internet:
      internetRec || internetConnected !== undefined || internetState !== undefined
        ? {
            connected: Boolean(internetConnected),
            status: asString(internetRec?.status) ?? internetState,
            publicIp: asString(internetRec?.publicIp) ?? asString(internetRec?.public_ip) ?? null,
            latencyMs: asNumber(internetRec?.latencyMs) ?? asNumber(internetRec?.latency_ms) ?? null,
            gateway: asString(internetRec?.gateway) ?? null,
          }
        : undefined,
    usbTethering:
      usbRec || usbConnected !== undefined || capabilities?.usbTetheringDetection === false
        ? {
            connected: Boolean(usbConnected),
            status: asString(usbRec?.status) ?? (capabilities?.usbTetheringDetection === false ? 'not_configured' : undefined),
            interfaceName:
              asString(usbRec?.interfaceName) ?? asString(usbRec?.interface_name) ?? null,
            deviceName: asString(usbRec?.deviceName) ?? asString(usbRec?.device_name) ?? null,
            ipAddress: asString(usbRec?.ipAddress) ?? asString(usbRec?.ip_address) ?? null,
          }
        : undefined,
    hotspot:
      hotspotRec || hotspotActive !== undefined || hotspotState !== undefined || capabilities?.hotspotControl === false
        ? {
            active: Boolean(hotspotActive),
            supported: asBoolean(hotspotRec?.supported) ?? asBoolean(capabilities?.hotspotControl),
            status: asString(hotspotRec?.status) ?? (capabilities?.hotspotControl === false ? 'not_configured' : hotspotState),
            ssid: asString(hotspotRec?.ssid) ?? null,
            band: asString(hotspotRec?.band) ?? null,
            connectedClients:
              asNumber(hotspotRec?.connectedClients) ??
              asNumber(hotspotRec?.connected_clients) ??
              null,
          }
        : undefined,
    externalRouterMode: routerRec || capabilities?.routerControl === false
      ? {
          enabled: Boolean(routerRec?.enabled),
          supported: asBoolean(routerRec?.supported) ?? asBoolean(capabilities?.routerControl),
          status: asString(routerRec?.status) ?? (capabilities?.routerControl === false ? 'not_configured' : undefined),
          mode: asString(routerRec?.mode) ?? null,
          upstreamInterface:
            asString(routerRec?.upstreamInterface) ??
            asString(routerRec?.upstream_interface) ??
            null,
        }
      : undefined,
    throughput: throughputRec
      ? {
          rxBytesPerSec:
            asNumber(throughputRec.rxBytesPerSec) ??
            asNumber(throughputRec.rx_bytes_per_sec) ??
            null,
          txBytesPerSec:
            asNumber(throughputRec.txBytesPerSec) ??
            asNumber(throughputRec.tx_bytes_per_sec) ??
            null,
          totalRxBytes:
            asNumber(throughputRec.totalRxBytes) ??
            asNumber(throughputRec.total_rx_bytes) ??
            null,
          totalTxBytes:
            asNumber(throughputRec.totalTxBytes) ??
            asNumber(throughputRec.total_tx_bytes) ??
            null,
          measuredAt:
            asString(throughputRec.measuredAt) ?? asString(throughputRec.measured_at) ?? null,
        }
      : null,
    status: asString(r.status),
    code: asString(r.code),
    message: asString(r.message) ?? asString(r.note),
  };
}

function normalizeInterfaces(data: unknown): NetworkInterfacesResponse {
  const rec = asRecord(data);
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(rec?.interfaces)
      ? rec.interfaces
      : Array.isArray(rec?.data)
        ? rec.data
        : [];

  const interfaces: NetworkInterface[] = rawList
    .map((item): NetworkInterface | null => {
      const r = asRecord(item);
      if (!r) return null;
      const name = asString(r.name) ?? asString(r.interface) ?? asString(r.id);
      if (!name) return null;
      return {
        id: asString(r.id),
        name,
        type: asString(r.type) ?? asString(r.kind) ?? 'unknown',
        status: asString(r.status) ?? asString(r.state) ?? (asBoolean(r.up) ? 'up' : 'down'),
        ipv4: asString(r.ipv4) ?? asString(r.ip) ?? asString(r.address) ?? null,
        ipv6: asString(r.ipv6) ?? null,
        mac: asString(r.mac) ?? asString(r.macAddress) ?? asString(r.mac_address) ?? null,
        speedMbps: asNumber(r.speedMbps) ?? asNumber(r.speed_mbps) ?? null,
        rxBytes: asNumber(r.rxBytes) ?? asNumber(r.rx_bytes) ?? null,
        txBytes: asNumber(r.txBytes) ?? asNumber(r.tx_bytes) ?? null,
        isDefaultGateway: asBoolean(r.isDefaultGateway) ?? asBoolean(r.is_default_gateway),
      };
    })
    .filter((i): i is NetworkInterface => i !== null);

  return {
    interfaces,
    status: asString(rec?.status),
    code: asString(rec?.code),
    message: asString(rec?.message),
  };
}

function normalizeCallingStatus(data: unknown): CallingStatusResponse {
  const r = asRecord(data) ?? {};
  const gw = asRecord(r.masterGateway ?? r.master_gateway ?? r.gateway);
  const masterGateway: MasterGatewayInfo | null = gw
    ? {
        id: asString(gw.id) ?? asString(gw.deviceId) ?? asString(gw.device_id) ?? 'gateway',
        name: asString(gw.name) ?? asString(gw.deviceName) ?? 'Master Gateway',
        platform: asString(gw.platform),
        online: Boolean(gw.online ?? gw.status === 'online'),
        compatible: Boolean(gw.compatible ?? true),
        compatibilityNotes:
          asString(gw.compatibilityNotes) ?? asString(gw.compatibility_notes),
        simOperator: asString(gw.simOperator) ?? asString(gw.sim_operator) ?? null,
        simSlot: asString(gw.simSlot) ?? asString(gw.sim_slot) ?? null,
        signalStrength:
          asNumber(gw.signalStrength) ?? asNumber(gw.signal_strength) ?? null,
        audioBridgeReady:
          asBoolean(gw.audioBridgeReady) ?? asBoolean(gw.audio_bridge_ready),
      }
    : null;

  return {
    available: Boolean(r.available),
    remoteCommandDispatch: asBoolean(r.remoteCommandDispatch) ?? false,
    configured: asBoolean(r.configured),
    status: asString(r.status),
    reason: asString(r.reason) ?? asString(r.message),
    code: asString(r.code),
    adapterName: asString(r.adapterName) ?? asString(r.adapter_name) ?? null,
    masterGateway,
    activeCall: (r.activeCall ?? r.active_call ?? null) as CallingStatusResponse['activeCall'],
  };
}

function normalizeCallHistory(data: unknown): CallHistoryResponse {
  const rec = asRecord(data);
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(rec?.calls)
      ? rec.calls
      : Array.isArray(rec?.history)
        ? rec.history
        : Array.isArray(rec?.items)
          ? rec.items
          : [];

  const calls: CallHistoryItem[] = rawList
    .map((item, idx): CallHistoryItem | null => {
      const r = asRecord(item);
      if (!r) return null;
      return {
        id: asString(r.id) ?? asString(r.callId) ?? asString(r.call_id) ?? `call-${idx}`,
        number: asString(r.number) ?? asString(r.phoneNumber) ?? asString(r.phone_number) ?? 'Unknown',
        contactName: asString(r.contactName) ?? asString(r.contact_name) ?? null,
        direction: asString(r.direction) ?? 'outgoing',
        status: asString(r.status) ?? 'completed',
        durationSeconds:
          asNumber(r.durationSeconds) ?? asNumber(r.duration_seconds) ?? asNumber(r.duration) ?? null,
        gatewayId: asString(r.gatewayId) ?? asString(r.gateway_id) ?? null,
        gatewayName: asString(r.gatewayName) ?? asString(r.gateway_name) ?? null,
        startedAt:
          asString(r.startedAt) ??
          asString(r.started_at) ??
          asString(r.createdAt) ??
          asString(r.timestamp) ??
          new Date().toISOString(),
        endedAt: asString(r.endedAt) ?? asString(r.ended_at) ?? null,
      };
    })
    .filter((c): c is CallHistoryItem => c !== null);

  return {
    calls,
    available: asBoolean(rec?.available),
    status: asString(rec?.status),
    message: asString(rec?.message),
  };
}

function normalizeAudit(data: unknown): AuditLogsResponse {
  const rec = asRecord(data);
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(rec?.events)
      ? rec.events
      : Array.isArray(rec?.logs)
        ? rec.logs
        : Array.isArray(rec?.audit)
          ? rec.audit
          : Array.isArray(rec?.items)
            ? rec.items
            : [];

  const events: AuditLogEntry[] = rawList
    .map((item, idx): AuditLogEntry | null => {
      const r = asRecord(item);
      if (!r) return null;
      return {
        id: asString(r.id) ?? `audit-${idx}`,
        timestamp:
          asString(r.timestamp) ??
          asString(r.createdAt) ??
          asString(r.created_at) ??
          new Date().toISOString(),
        action: asString(r.action) ?? asString(r.event) ?? asString(r.type) ?? 'audit.event',
        actor: asString(r.actor) ?? asString(r.actorName) ?? asString(r.actor_name) ?? null,
        actorDeviceId: asString(r.actorDeviceId) ?? asString(r.actor_device_id) ?? null,
        target: asString(r.target) ?? asString(r.resource) ?? null,
        severity: asString(r.severity) ?? asString(r.level),
        outcome: asString(r.outcome) ?? asString(r.result) ?? asString(r.status),
        ipAddress: asString(r.ipAddress) ?? asString(r.ip_address) ?? asString(r.ip) ?? null,
        message: asString(r.message) ?? asString(r.details) ?? null,
        metadata: asRecord(r.metadata) ?? undefined,
      };
    })
    .filter((e): e is AuditLogEntry => e !== null);

  return { events };
}

export const api = {
  async getHealth(overrideBaseUrl?: string): Promise<HealthResponse> {
    if (clientConfig.demoMode && !overrideBaseUrl) {
      return demoHandlers.getHealth();
    }
    const raw = await request<Record<string, unknown>>('/health', {
      method: 'GET',
      authenticated: true,
      overrideBaseUrl,
    });
    return {
      status: asString(raw?.status) ?? 'ok',
      service: asString(raw?.service) ?? asString(raw?.name),
      version: asString(raw?.version),
      uptimeSeconds: asNumber(raw?.uptimeSeconds) ?? asNumber(raw?.uptime_seconds) ?? asNumber(raw?.uptime),
      timestamp: asString(raw?.timestamp),
      authenticated: asBoolean(raw?.authenticated),
      components: asRecord(raw?.components) as HealthResponse['components'],
    };
  },

  async createPairingToken(role: 'master' | 'client' = 'client'): Promise<PairingTokenResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.createPairingToken(role);
    }
    const raw = await request<unknown>('/pairing/token', {
      method: 'POST',
      body: { role },
    });
    return normalizePairingToken(raw);
  },

  async completePairing(body: PairingCompleteRequest): Promise<PairingCompleteResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.completePairing(body);
    }
    const raw = await request<unknown>('/pairing/complete', {
      method: 'POST',
      body,
    });
    return normalizePairingComplete(raw);
  },

  async getDevices(): Promise<DevicesResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.getDevices();
    }
    const raw = await request<unknown>('/devices');
    return normalizeDevices(raw);
  },

  async getDevicePermissions(deviceId: string): Promise<DevicePermissionsResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.getDevicePermissions(deviceId);
    }
    const raw = await request<unknown>(`/devices/${encodeURIComponent(deviceId)}/permissions`);
    return normalizePermissions(deviceId, raw);
  },

  async patchDevicePermissions(
    deviceId: string,
    body: UpdateDevicePermissionsRequest,
  ): Promise<DevicePermissionsResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.patchDevicePermissions(deviceId, body.permissions);
    }
    await request<unknown>(`/devices/${encodeURIComponent(deviceId)}/permissions`, {
      method: 'PATCH',
      body,
    });
    const updated = await request<unknown>(`/devices/${encodeURIComponent(deviceId)}/permissions`);
    return normalizePermissions(deviceId, updated);
  },

  async revokeDevice(deviceId: string): Promise<RevokeDeviceResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.revokeDevice(deviceId);
    }
    return request<RevokeDeviceResponse>(`/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
      body: {},
    });
  },

  async getLoginAccounts(): Promise<{ accounts: Array<{id:string;username:string;displayName:string;role:'master'|'client';enabled:boolean;createdAt:string}> }> {
    return request('/auth/accounts');
  },

  async createLoginAccount(body: {username:string;displayName:string;role:'master'|'client';password:string}) {
    return request<{account:{id:string;username:string;displayName:string;role:'master'|'client';enabled:boolean}}>('/auth/accounts', {method:'POST',body});
  },

  async updateLoginAccount(id:string, body:{displayName?:string;enabled?:boolean;password?:string}) {
    return request<{ok:boolean}>(`/auth/accounts/${encodeURIComponent(id)}`, {method:'PATCH',body});
  },

  async deleteLoginAccount(id:string) {
    return request<{ok:boolean}>(`/auth/accounts/${encodeURIComponent(id)}`, {method:'DELETE'});
  },

  async getNetworkStatus(): Promise<NetworkStatusResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.getNetworkStatus();
    }
    const raw = await request<unknown>('/network/status');
    return normalizeNetworkStatus(raw);
  },

  async getNetworkInterfaces(): Promise<NetworkInterfacesResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.getNetworkInterfaces();
    }
    const raw = await request<unknown>('/network/interfaces');
    return normalizeInterfaces(raw);
  },

  async startHotspot(): Promise<HotspotActionResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.startHotspot();
    }
    return request<HotspotActionResponse>('/network/hotspot/start', {
      method: 'POST',
      body: {},
    });
  },

  async stopHotspot(): Promise<HotspotActionResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.stopHotspot();
    }
    return request<HotspotActionResponse>('/network/hotspot/stop', {
      method: 'POST',
      body: {},
    });
  },

  async getCallingStatus(): Promise<CallingStatusResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.getCallingStatus();
    }
    const raw = await request<unknown>('/calling/status');
    return normalizeCallingStatus(raw);
  },

  async dialCall(body: DialRequest): Promise<DialResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.dialCall(body.number, body.gatewayId);
    }
    return request<DialResponse>('/calling/dial', {
      method: 'POST',
      body: { ...body, clientRequestId: crypto.randomUUID() },
    });
  },

  async getCallHistory(): Promise<CallHistoryResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.getCallHistory();
    }
    const raw = await request<unknown>('/calling/history');
    return normalizeCallHistory(raw);
  },

  async getAuditLogs(): Promise<AuditLogsResponse> {
    if (clientConfig.demoMode) {
      return demoHandlers.getAuditLogs();
    }
    const raw = await request<unknown>('/audit');
    return normalizeAudit(raw);
  },
};
