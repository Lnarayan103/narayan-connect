import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Network,
  PhoneCall,
  Plus,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatRate, formatRelativeTime, formatUptime } from '../lib/format';
import { useAppConfig } from '../context/AppConfigContext';
import { useRealtime } from '../context/RealtimeContext';
import {
  EmptyState,
  ErrorNotice,
  InlineBanner,
  PageHeader,
  SkeletonRows,
  StatusText,
  Surface,
  SurfaceHeader,
  type StatusTone,
} from '../components/ui';
import { ApiError } from '../types/api';

function subsystemStatus(
  isLoading: boolean,
  error: unknown,
  readyText: string,
  inactiveText: string,
  active: boolean | undefined,
  notConfigured?: boolean,
): { tone: StatusTone; label: string } {
  if (isLoading) return { tone: 'muted', label: 'Checking…' };
  if (error instanceof ApiError) {
    if (error.isNetworkError) return { tone: 'error', label: 'Offline' };
    if (error.isUnauthorized) return { tone: 'warn', label: 'Auth required' };
    if (error.isNotImplemented) return { tone: 'muted', label: 'Not implemented' };
    return { tone: 'error', label: `Error ${error.status || ''}`.trim() };
  }
  if (error) return { tone: 'error', label: 'Error' };
  if (notConfigured) return { tone: 'muted', label: 'Not configured' };
  if (active === true) return { tone: 'ok', label: readyText };
  if (active === false) return { tone: 'muted', label: inactiveText };
  return { tone: 'muted', label: 'Unavailable' };
}

export function OverviewPage() {
  const { demoMode, setDemoMode, apiBaseUrl } = useAppConfig();
  const { socketState, liveEvents, reconnectSocket } = useRealtime();

  const healthQuery = useQuery({
    queryKey: ['health', demoMode],
    queryFn: () => api.getHealth(),
    retry: false,
  });

  const networkQuery = useQuery({
    queryKey: ['networkStatus', demoMode],
    queryFn: () => api.getNetworkStatus(),
    retry: false,
  });

  const callingQuery = useQuery({
    queryKey: ['callingStatus', demoMode],
    queryFn: () => api.getCallingStatus(),
    retry: false,
  });

  const devicesQuery = useQuery({
    queryKey: ['devices', demoMode],
    queryFn: () => api.getDevices(),
    retry: false,
  });

  const auditQuery = useQuery({
    queryKey: ['audit', demoMode],
    queryFn: () => api.getAuditLogs(),
    retry: false,
  });

  const refreshAll = () => {
    void healthQuery.refetch();
    void networkQuery.refetch();
    void callingQuery.refetch();
    void devicesQuery.refetch();
    void auditQuery.refetch();
    if (!demoMode && (socketState === 'error' || socketState === 'disconnected')) {
      reconnectSocket();
    }
  };

  const backendOffline =
    !demoMode && healthQuery.error instanceof ApiError && healthQuery.error.isNetworkError;

  const authRequired =
    !demoMode &&
    !backendOffline &&
    [healthQuery.error, devicesQuery.error, networkQuery.error, callingQuery.error, auditQuery.error].some(
      (err) => err instanceof ApiError && err.isUnauthorized,
    );

  const backendState = subsystemStatus(
    healthQuery.isLoading,
    healthQuery.error,
    'Connected',
    'Degraded',
    healthQuery.data ? healthQuery.data.status === 'ok' : undefined,
  );

  const internetState = subsystemStatus(
    networkQuery.isLoading,
    networkQuery.error,
    'Connected',
    'Disconnected',
    networkQuery.data?.internet?.connected,
    networkQuery.data?.internet?.status === 'not_configured',
  );

  const hotspotState = subsystemStatus(
    networkQuery.isLoading,
    networkQuery.error,
    'Active',
    'Inactive',
    networkQuery.data?.hotspot?.active,
    networkQuery.data?.hotspot?.status === 'not_configured' ||
      networkQuery.data?.hotspot?.supported === false,
  );

  const gatewayState = subsystemStatus(
    callingQuery.isLoading,
    callingQuery.error,
    callingQuery.data?.masterGateway?.name || 'Ready',
    callingQuery.data?.masterGateway?.online
      ? 'Adapter not configured'
      : 'Gateway offline',
    callingQuery.data?.available,
    callingQuery.data?.status === 'not_configured',
  );

  const devices = devicesQuery.data?.devices ?? [];
  const onlineCount = devices.filter((d) => d.status === 'online').length;
  const offlineCount = devices.filter((d) => d.status === 'offline').length;
  const revokedCount = devices.filter((d) => d.status === 'revoked').length;

  const throughput = networkQuery.data?.throughput;
  const hasMeasurements =
    throughput !== null &&
    throughput !== undefined &&
    (throughput.rxBytesPerSec != null ||
      throughput.txBytesPerSec != null ||
      throughput.totalRxBytes != null ||
      throughput.totalTxBytes != null);

  const auditEvents = auditQuery.data?.events ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Overview"
        description="Live status of your local Narayan Connect daemon, linked Android gateway, network routing, and recent security activity."
        actions={
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#191D25] dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {backendOffline ? (
        <InlineBanner
          tone="warning"
          title={`Local daemon not reachable at ${apiBaseUrl}`}
          detail="Start the Narayan Connect Windows service on port 8765, configure a different endpoint in Settings, or enable Demo mode to preview simulated local OS state."
          action={
            <div className="flex items-center gap-2">
              <Link
                to="/settings"
                className="rounded-md border border-amber-600/40 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-amber-500/15 whitespace-nowrap"
              >
                Connection Settings
              </Link>
              <button
                type="button"
                onClick={() => setDemoMode(true)}
                className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-amber-700 whitespace-nowrap"
              >
                Enable Demo mode
              </button>
            </div>
          }
        />
      ) : authRequired ? (
        <InlineBanner
          tone="warning"
          title="Authentication token required (HTTP 401)"
          detail="The local Narayan Connect daemon responded, but protected endpoints require an Authorization: Bearer token. Load your development token in memory from Settings."
          action={
            <Link
              to="/settings"
              className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-amber-700 whitespace-nowrap"
            >
              Configure Bearer Token
            </Link>
          }
        />
      ) : null}

      {/* System Status Strip (single elevation, hairline divided) */}
      <Surface>
        <div className="grid grid-cols-1 divide-y divide-zinc-200 dark:divide-zinc-800/90 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Backend Daemon</p>
            <div className="mt-2">
              <StatusText tone={backendState.tone} label={backendState.label} showDot />
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {healthQuery.data?.uptimeSeconds != null
                ? `Uptime ${formatUptime(healthQuery.data.uptimeSeconds)}`
                : socketState === 'connected'
                  ? 'Socket live'
                  : 'Socket ' + socketState}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Internet Link</p>
            <div className="mt-2">
              <StatusText tone={internetState.tone} label={internetState.label} showDot />
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {networkQuery.data?.internet?.latencyMs != null
                ? `${networkQuery.data.internet.latencyMs} ms · ${networkQuery.data.internet.publicIp ?? 'No IP'}`
                : networkQuery.data?.internet?.gateway || 'No link metrics'}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">PC Hotspot</p>
            <div className="mt-2">
              <StatusText tone={hotspotState.tone} label={hotspotState.label} showDot />
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {networkQuery.data?.hotspot?.ssid
                ? `${networkQuery.data.hotspot.ssid} · ${networkQuery.data.hotspot.connectedClients ?? 0} clients`
                : 'Not broadcasting'}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Master Gateway</p>
            <div className="mt-2">
              <StatusText tone={gatewayState.tone} label={gatewayState.label} showDot />
            </div>
            <p className="mt-1.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              {callingQuery.data?.masterGateway?.simOperator
                ? `${callingQuery.data.masterGateway.name} · ${callingQuery.data.masterGateway.simOperator}`
                : callingQuery.data?.masterGateway?.name || 'No gateway linked'}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Connected Devices</p>
            <p className="mt-1.5 font-mono text-xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {devicesQuery.isSuccess ? onlineCount : '—'}
              <span className="ml-1.5 font-sans text-xs font-normal text-zinc-500 dark:text-zinc-400">
                {devicesQuery.isSuccess ? `of ${devices.length} registered` : 'unavailable'}
              </span>
            </p>
            <p className="mt-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {devicesQuery.isSuccess
                ? `${offlineCount} offline · ${revokedCount} revoked`
                : 'Awaiting device registry'}
            </p>
          </div>
        </div>
      </Surface>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Link
          to="/devices?pair=1"
          className="group flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3.5 transition-colors hover:border-blue-500/50 dark:border-zinc-800/90 dark:bg-[#15181E] dark:hover:border-blue-500/50"
        >
          <div className="flex items-center gap-3">
            <Plus className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Pair new device</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Issue one-time pairing token &amp; QR code
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
        </Link>

        <Link
          to="/network"
          className="group flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3.5 transition-colors hover:border-blue-500/50 dark:border-zinc-800/90 dark:bg-[#15181E] dark:hover:border-blue-500/50"
        >
          <div className="flex items-center gap-3">
            <Network className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Open Network Manager
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                USB tethering, interfaces &amp; hotspot controls
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
        </Link>

        <Link
          to="/calling"
          className="group flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3.5 transition-colors hover:border-blue-500/50 dark:border-zinc-800/90 dark:bg-[#15181E] dark:hover:border-blue-500/50"
        >
          <div className="flex items-center gap-3">
            <PhoneCall className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                View Calling Status
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                SIM gateway compatibility, dialer &amp; history
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      {/* Throughput & Live Activity Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Network Throughput & Data Usage */}
        <Surface className="lg:col-span-5">
          <SurfaceHeader
            title="Network Throughput & Data Usage"
            subtitle="Measured directly from local backend telemetry"
            action={
              <Link
                to="/data-usage"
                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                Open Data Usage
              </Link>
            }
          />
          {networkQuery.isLoading ? (
            <SkeletonRows rows={3} />
          ) : networkQuery.isError ? (
            <div className="p-4">
              <ErrorNotice error={networkQuery.error} onRetry={() => void networkQuery.refetch()} />
            </div>
          ) : !hasMeasurements ? (
            <EmptyState
              icon={Activity}
              title="Measurements unavailable"
              description="The backend has not reported live throughput or transfer counters yet. Values will appear automatically once network telemetry is implemented."
            />
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              <div className="grid grid-cols-2 divide-x divide-zinc-200 dark:divide-zinc-800/80">
                <div className="p-5">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Download rate</p>
                  <p className="mt-1.5 font-mono text-lg font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {formatRate(throughput?.rxBytesPerSec)}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Upload rate</p>
                  <p className="mt-1.5 font-mono text-lg font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {formatRate(throughput?.txBytesPerSec)}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 divide-x divide-zinc-200 dark:divide-zinc-800/80">
                <div className="p-5">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Total received</p>
                  <p className="mt-1.5 font-mono text-base font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">
                    {formatBytes(throughput?.totalRxBytes)}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Total transmitted</p>
                  <p className="mt-1.5 font-mono text-base font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">
                    {formatBytes(throughput?.totalTxBytes)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between px-5 py-3 text-xs text-zinc-500 dark:text-zinc-400">
                <span>Last sample</span>
                <span className="font-mono tabular-nums">
                  {formatRelativeTime(throughput?.measuredAt)}
                </span>
              </div>
            </div>
          )}
        </Surface>

        {/* Recent Device Activity & Security Events */}
        <Surface className="lg:col-span-7">
          <SurfaceHeader
            title="Recent Device Activity & Security Events"
            subtitle="Audit trail from /audit and live Socket.IO stream"
            action={
              <Link
                to="/security"
                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
              >
                Security Center
              </Link>
            }
          />
          {auditQuery.isLoading ? (
            <SkeletonRows rows={4} />
          ) : auditQuery.isError && liveEvents.length === 0 ? (
            <div className="p-4">
              <ErrorNotice error={auditQuery.error} onRetry={() => void auditQuery.refetch()} />
            </div>
          ) : auditEvents.length === 0 && liveEvents.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="No recent activity recorded"
              description="Device pairing, permission updates, revocations, and live Socket.IO events will appear here."
            />
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {liveEvents.slice(0, 3).map((evt) => (
                <div
                  key={evt.id}
                  className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {evt.summary}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="font-mono">{evt.event}</span>
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span>Live Socket.IO event</span>
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {formatRelativeTime(evt.receivedAt)}
                  </span>
                </div>
              ))}
              {auditEvents.slice(0, 6).map((item) => {
                const outcomeTone: StatusTone =
                  item.outcome === 'denied' || item.outcome === 'failure'
                    ? 'error'
                    : item.severity === 'warning'
                      ? 'warn'
                      : 'ok';
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {item.message || item.action}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="font-mono">{item.action}</span>
                        {item.actor ? (
                          <>
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span>{item.actor}</span>
                          </>
                        ) : null}
                        {item.outcome ? (
                          <>
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <StatusText tone={outcomeTone} label={item.outcome} />
                          </>
                        ) : null}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {formatRelativeTime(item.timestamp)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      </div>

      {/* Connected Devices Snapshot */}
      <Surface>
        <SurfaceHeader
          title="Registered Devices"
          subtitle="Devices paired with this local Narayan Connect host"
          action={
            <Link
              to="/devices"
              className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
            >
              Manage all devices
            </Link>
          }
        />
        {devicesQuery.isLoading ? (
          <SkeletonRows rows={3} />
        ) : devicesQuery.isError ? (
          <div className="p-4">
            <ErrorNotice error={devicesQuery.error} onRetry={() => void devicesQuery.refetch()} />
          </div>
        ) : devices.length === 0 ? (
          <EmptyState
            icon={Smartphone}
            title="No devices paired yet"
            description="Pair an Android phone or secondary controller using a one-time token to establish your local device mesh."
            action={
              <Link
                to="/devices?pair=1"
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Pair First Device
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                  <th className="px-5 py-2.5 font-medium">Device</th>
                  <th className="px-5 py-2.5 font-medium">Platform</th>
                  <th className="px-5 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Last Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {devices.slice(0, 5).map((device) => {
                  const tone: StatusTone =
                    device.status === 'online'
                      ? 'ok'
                      : device.status === 'revoked'
                        ? 'error'
                        : 'muted';
                  return (
                    <tr
                      key={device.id}
                      className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/35"
                    >
                      <td className="px-5 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                        {device.name}
                      </td>
                      <td className="px-5 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                        {device.platform || device.deviceType || 'Unknown'}
                      </td>
                      <td className="px-5 py-3">
                        <StatusText
                          tone={tone}
                          label={device.status.charAt(0).toUpperCase() + device.status.slice(1)}
                          showDot={device.status === 'online'}
                        />
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatRelativeTime(device.lastSeen)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>
    </div>
  );
}
