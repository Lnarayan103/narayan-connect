import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Network,
  Play,
  RefreshCw,
  Router,
  Square,
  Stethoscope,
  Usb,
  Wifi,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatRate } from '../lib/format';
import { useAppConfig } from '../context/AppConfigContext';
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

interface DiagnosticCheck {
  name: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export function NetworkManagerPage() {
  const queryClient = useQueryClient();
  const { demoMode } = useAppConfig();

  const [hotspotFeedback, setHotspotFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  const [diagnostics, setDiagnostics] = useState<DiagnosticCheck[] | null>(null);
  const [runningDiagnostics, setRunningDiagnostics] = useState(false);

  const networkStatusQuery = useQuery({
    queryKey: ['networkStatus', demoMode],
    queryFn: () => api.getNetworkStatus(),
    retry: false,
  });

  const interfacesQuery = useQuery({
    queryKey: ['networkInterfaces', demoMode],
    queryFn: () => api.getNetworkInterfaces(),
    retry: false,
  });

  const handleHotspotError = (err: unknown) => {
    if (err instanceof ApiError && err.isNotImplemented) {
      setHotspotFeedback({
        tone: 'warning',
        title: 'Integration not implemented yet',
        detail:
          'Backend returned HTTP 501 / not_configured for PC hotspot control. No hotspot state was changed.',
      });
      return;
    }
    setHotspotFeedback({
      tone: 'error',
      title:
        err instanceof ApiError
          ? `Hotspot control failed (HTTP ${err.status || 'Network'})`
          : 'Hotspot control failed',
      detail: err instanceof Error ? err.message : 'Unable to change PC hotspot state.',
    });
  };

  const startHotspotMutation = useMutation({
    mutationFn: () => api.startHotspot(),
    onSuccess: (res) => {
      if (res.status === 'not_configured' || res.code === 'not_configured') {
        setHotspotFeedback({
          tone: 'warning',
          title: 'Integration not implemented yet',
          detail: res.message || 'Backend reported PC hotspot control is not configured.',
        });
        return;
      }
      setHotspotFeedback({
        tone: 'success',
        title: 'PC hotspot started',
        detail: res.message || 'Local Windows hotspot is active.',
      });
      void queryClient.invalidateQueries({ queryKey: ['networkStatus'] });
      void queryClient.invalidateQueries({ queryKey: ['networkInterfaces'] });
    },
    onError: handleHotspotError,
  });

  const stopHotspotMutation = useMutation({
    mutationFn: () => api.stopHotspot(),
    onSuccess: (res) => {
      if (res.status === 'not_configured' || res.code === 'not_configured') {
        setHotspotFeedback({
          tone: 'warning',
          title: 'Integration not implemented yet',
          detail: res.message || 'Backend reported PC hotspot control is not configured.',
        });
        return;
      }
      setHotspotFeedback({
        tone: 'info',
        title: 'PC hotspot stopped',
        detail: res.message || 'Local Windows hotspot is inactive.',
      });
      void queryClient.invalidateQueries({ queryKey: ['networkStatus'] });
      void queryClient.invalidateQueries({ queryKey: ['networkInterfaces'] });
    },
    onError: handleHotspotError,
  });

  const runDiagnostics = async () => {
    setRunningDiagnostics(true);
    const results: DiagnosticCheck[] = [];

    const check = async (name: string, fn: () => Promise<string>) => {
      const start = performance.now();
      try {
        const detail = await fn();
        results.push({ name, ok: true, latencyMs: Math.round(performance.now() - start), detail });
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.isNotImplemented
              ? 'Integration not implemented yet (501)'
              : err.message
            : err instanceof Error
              ? err.message
              : 'Failed';
        results.push({ name, ok: false, latencyMs: Math.round(performance.now() - start), detail: msg });
      }
    };

    await check('Local daemon (/health)', async () => {
      const h = await api.getHealth();
      return `Status: ${h.status}${h.version ? ` · v${h.version}` : ''}`;
    });

    await check('Network status (/network/status)', async () => {
      const n = await api.getNetworkStatus();
      return `Internet: ${n.internet?.connected ? 'Connected' : 'Disconnected'} · USB Tether: ${n.usbTethering?.connected ? 'Connected' : 'Disconnected'}`;
    });

    await check('Interfaces (/network/interfaces)', async () => {
      const i = await api.getNetworkInterfaces();
      return `${i.interfaces.length} interface(s) enumerated`;
    });

    setDiagnostics(results);
    setRunningDiagnostics(false);
  };

  const net = networkStatusQuery.data;
  const hotspotNotConfigured =
    net?.hotspot?.status === 'not_configured' ||
    net?.hotspot?.supported === false ||
    net?.code === 'not_configured';
  const routerNotConfigured =
    !net?.externalRouterMode?.supported ||
    net?.externalRouterMode?.status === 'not_configured';

  const interfaces = interfacesQuery.data?.interfaces ?? [];
  const throughput = net?.throughput;
  const hasBandwidth =
    throughput !== null &&
    throughput !== undefined &&
    (throughput.rxBytesPerSec != null || throughput.txBytesPerSec != null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Network Manager"
        description="Inspect USB tethering uplinks, internet reachability, local Windows hotspot controls, external router mode, and host network interfaces."
        actions={
          <button
            type="button"
            onClick={() => {
              void networkStatusQuery.refetch();
              void interfacesQuery.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#191D25] dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {networkStatusQuery.isError ? (
        <ErrorNotice
          error={networkStatusQuery.error}
          onRetry={() => void networkStatusQuery.refetch()}
        />
      ) : net?.status === 'not_configured' || net?.code === 'not_configured' ? (
        <InlineBanner
          tone="info"
          title="Integration not implemented yet"
          detail={
            net.message ||
            'The local backend returned not_configured for /network/status. Network orchestration controls remain inactive until implemented.'
          }
        />
      ) : null}

      {/* Top Subsystem Strip */}
      <Surface>
        <div className="grid grid-cols-1 divide-y divide-zinc-200 dark:divide-zinc-800/90 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">USB Tethering</span>
              <Usb className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </div>
            <div className="mt-2">
              <StatusText
                tone={net?.usbTethering?.connected ? 'ok' : 'muted'}
                label={
                  networkStatusQuery.isLoading
                    ? 'Checking…'
                    : net?.usbTethering?.connected
                      ? 'Connected'
                      : net?.usbTethering?.status === 'not_configured'
                        ? 'Not configured'
                        : 'Disconnected'
                }
                showDot={Boolean(net?.usbTethering?.connected)}
              />
            </div>
            <p className="mt-1.5 truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {net?.usbTethering?.interfaceName || 'No USB RNDIS interface detected'}
            </p>
          </div>

          <div className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">Internet Connectivity</span>
              <Network className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </div>
            <div className="mt-2">
              <StatusText
                tone={net?.internet?.connected ? 'ok' : networkStatusQuery.isError ? 'error' : 'muted'}
                label={
                  networkStatusQuery.isLoading
                    ? 'Checking…'
                    : net?.internet?.connected
                      ? 'Online'
                      : 'Offline / Unknown'
                }
                showDot={Boolean(net?.internet?.connected)}
              />
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {net?.internet?.publicIp
                ? `${net.internet.publicIp}${net.internet.latencyMs != null ? ` · ${net.internet.latencyMs} ms` : ''}`
                : 'No WAN address reported'}
            </p>
          </div>

          <div className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">PC Hotspot</span>
              <Wifi className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </div>
            <div className="mt-2">
              <StatusText
                tone={net?.hotspot?.active ? 'ok' : 'muted'}
                label={
                  networkStatusQuery.isLoading
                    ? 'Checking…'
                    : net?.hotspot?.active
                      ? 'Active'
                      : hotspotNotConfigured
                        ? 'Not implemented'
                        : 'Stopped'
                }
                showDot={Boolean(net?.hotspot?.active)}
              />
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {net?.hotspot?.ssid
                ? `${net.hotspot.ssid} · ${net.hotspot.band ?? ''}`
                : 'Control awaits OS integration'}
            </p>
          </div>

          <div className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">External Router Mode</span>
              <Router className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </div>
            <div className="mt-2">
              <StatusText
                tone={net?.externalRouterMode?.enabled ? 'ok' : 'muted'}
                label={
                  net?.externalRouterMode?.enabled
                    ? 'Enabled'
                    : routerNotConfigured
                      ? 'Not implemented'
                      : 'Disabled'
                }
              />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              {net?.externalRouterMode?.upstreamInterface || 'Ethernet bridge not configured'}
            </p>
          </div>
        </div>
      </Surface>

      {/* Controls Grid: PC Hotspot + External Router Mode */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Surface>
          <SurfaceHeader
            title="PC Hotspot Controls"
            subtitle="POST /network/hotspot/start and /network/hotspot/stop"
          />
          <div className="space-y-4 p-5">
            {hotspotNotConfigured ? (
              <InlineBanner
                tone="info"
                title="Integration not implemented yet"
                detail="The local backend currently reports PC hotspot control as not configured. Clicking Start or Stop will send the real request and report any HTTP 501 response honestly."
              />
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Windows Hosted Wi-Fi Hotspot
                </p>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Share the USB-tethered SIM uplink over this PC&apos;s Wi-Fi adapter.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={startHotspotMutation.isPending || stopHotspotMutation.isPending}
                  onClick={() => {
                    setHotspotFeedback(null);
                    startHotspotMutation.mutate();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {startHotspotMutation.isPending ? 'Starting…' : 'Start Hotspot'}
                </button>
                <button
                  type="button"
                  disabled={startHotspotMutation.isPending || stopHotspotMutation.isPending}
                  onClick={() => {
                    setHotspotFeedback(null);
                    stopHotspotMutation.mutate();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  {stopHotspotMutation.isPending ? 'Stopping…' : 'Stop Hotspot'}
                </button>
              </div>
            </div>

            {hotspotFeedback ? (
              <InlineBanner
                tone={hotspotFeedback.tone}
                title={hotspotFeedback.title}
                detail={hotspotFeedback.detail}
              />
            ) : null}
          </div>
        </Surface>

        <Surface>
          <SurfaceHeader
            title="External Router Mode"
            subtitle="Bridge cellular uplink over Ethernet to a dedicated LAN router"
          />
          <div className="space-y-4 p-5">
            <InlineBanner
              tone="info"
              title="Integration not implemented yet"
              detail="Windows ICS / Ethernet WAN bridge orchestration is planned. Once the local daemon exposes external router endpoints, bridge controls will unlock automatically."
            />
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-zinc-500 dark:text-zinc-400">Upstream Uplink</p>
                <p className="mt-1 font-mono text-zinc-900 dark:text-zinc-100">
                  {net?.usbTethering?.interfaceName || 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="text-zinc-500 dark:text-zinc-400">LAN Bridge Target</p>
                <p className="mt-1 font-mono text-zinc-900 dark:text-zinc-100">
                  {net?.externalRouterMode?.upstreamInterface || 'Not configured'}
                </p>
              </div>
            </div>
          </div>
        </Surface>
      </div>

      {/* Interfaces Table */}
      <Surface>
        <SurfaceHeader
          title="Host Network Interfaces"
          subtitle="Enumerated from GET /network/interfaces"
        />
        {interfacesQuery.isLoading ? (
          <SkeletonRows rows={4} />
        ) : interfacesQuery.isError ? (
          <div className="p-4">
            <ErrorNotice
              error={interfacesQuery.error}
              onRetry={() => void interfacesQuery.refetch()}
            />
          </div>
        ) : interfacesQuery.data?.code === 'not_configured' ||
          interfacesQuery.data?.status === 'not_configured' ? (
          <div className="p-5">
            <InlineBanner
              tone="info"
              title="Integration not implemented yet"
              detail={
                interfacesQuery.data?.message ||
                'Backend reported network interface enumeration is not configured.'
              }
            />
          </div>
        ) : interfaces.length === 0 ? (
          <EmptyState
            icon={Network}
            title="No network interfaces reported"
            description="No host interfaces were returned by the local daemon."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                  <th className="px-5 py-2.5 font-medium">Interface</th>
                  <th className="px-5 py-2.5 font-medium">Type</th>
                  <th className="px-5 py-2.5 font-medium">State</th>
                  <th className="px-5 py-2.5 font-medium">IPv4</th>
                  <th className="px-5 py-2.5 font-medium">MAC</th>
                  <th className="px-5 py-2.5 text-right font-medium">Link Speed</th>
                  <th className="px-5 py-2.5 text-right font-medium">Rx / Tx</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {interfaces.map((iface) => {
                  const stateTone: StatusTone = iface.status === 'up' ? 'ok' : 'muted';
                  return (
                    <tr
                      key={iface.id || iface.name}
                      className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/35"
                    >
                      <td className="px-5 py-3">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {iface.name}
                        </div>
                        {iface.isDefaultGateway ? (
                          <div className="text-[11px] text-blue-600 dark:text-blue-400">
                            Default route
                          </div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 text-xs uppercase text-zinc-600 dark:text-zinc-400">
                        {iface.type}
                      </td>
                      <td className="px-5 py-3">
                        <StatusText
                          tone={stateTone}
                          label={iface.status === 'up' ? 'Up' : 'Down'}
                          showDot={iface.status === 'up'}
                        />
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-zinc-700 dark:text-zinc-300 tabular-nums">
                        {iface.ipv4 || '—'}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {iface.mac || '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-zinc-600 dark:text-zinc-300 tabular-nums">
                        {iface.speedMbps != null ? `${iface.speedMbps} Mbps` : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {iface.rxBytes != null || iface.txBytes != null
                          ? `${formatBytes(iface.rxBytes)} / ${formatBytes(iface.txBytes)}`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Diagnostics & Bandwidth */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Surface>
          <SurfaceHeader
            title="Connection Diagnostics"
            subtitle="Live round-trip probe against local daemon endpoints"
            action={
              <button
                type="button"
                disabled={runningDiagnostics}
                onClick={() => void runDiagnostics()}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                {runningDiagnostics ? 'Running…' : 'Run Diagnostics'}
              </button>
            }
          />
          {!diagnostics ? (
            <EmptyState
              icon={Stethoscope}
              title="Diagnostics ready"
              description="Run an on-demand check to measure response time and endpoint availability across /health, /network/status, and /network/interfaces."
            />
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {diagnostics.map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-4 px-5 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {item.name}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{item.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {item.latencyMs} ms
                    </span>
                    <StatusText tone={item.ok ? 'ok' : 'error'} label={item.ok ? 'Pass' : 'Fail'} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>

        <Surface>
          <SurfaceHeader
            title="Bandwidth Usage"
            subtitle="Real-time link throughput reported by /network/status"
          />
          {!hasBandwidth ? (
            <EmptyState
              icon={Activity}
              title="Bandwidth metrics unavailable"
              description="No real-time throughput counters have been reported by the local backend yet."
            />
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              <div className="flex items-center justify-between px-5 py-4">
                <span className="text-xs text-zinc-500 dark:text-zinc-400">Current Download</span>
                <span className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatRate(throughput?.rxBytesPerSec)}
                </span>
              </div>
              <div className="flex items-center justify-between px-5 py-4">
                <span className="text-xs text-zinc-500 dark:text-zinc-400">Current Upload</span>
                <span className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatRate(throughput?.txBytesPerSec)}
                </span>
              </div>
              <div className="flex items-center justify-between px-5 py-4">
                <span className="text-xs text-zinc-500 dark:text-zinc-400">Session Total (Rx / Tx)</span>
                <span className="font-mono text-xs font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                  {formatBytes(throughput?.totalRxBytes)} / {formatBytes(throughput?.totalTxBytes)}
                </span>
              </div>
            </div>
          )}
        </Surface>
      </div>
    </div>
  );
}
