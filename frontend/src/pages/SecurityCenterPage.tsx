import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatRelativeTime, formatRoleLabel } from '../lib/format';
import { useAppConfig } from '../context/AppConfigContext';
import { useRealtime } from '../context/RealtimeContext';
import {
  EmptyState,
  ErrorNotice,
  PageHeader,
  SkeletonRows,
  StatusText,
  Surface,
  SurfaceHeader,
  type StatusTone,
} from '../components/ui';

interface ControlItem {
  name: string;
  description: string;
  implemented: boolean;
}

const SECURITY_CONTROLS: ControlItem[] = [
  {
    name: 'One-time Pairing Tokens',
    description: 'Short-lived single-use tokens issued by POST /pairing/token before device registration.',
    implemented: true,
  },
  {
    name: 'Per-Device Granular Permissions',
    description: 'Explicit permission matrix enforced per paired device via /devices/:id/permissions.',
    implemented: true,
  },
  {
    name: 'Immediate Device Revocation',
    description: 'Revokes device credentials and blocks further authenticated calls via /devices/:id/revoke.',
    implemented: true,
  },
  {
    name: 'In-Memory Token Handling',
    description: 'Frontend holds development bearer tokens strictly in memory—never persisted in browser localStorage.',
    implemented: true,
  },
  {
    name: 'Security Audit Log',
    description: 'Immutable event trail of authentication, pairing, permission updates, and revocations via /audit.',
    implemented: true,
  },
  {
    name: 'Windows Hello / OS Keyring Vault',
    description: 'Native desktop secret storage backed by Windows DPAPI / Credential Manager.',
    implemented: false,
  },
  {
    name: 'Mutual TLS & Certificate Pinning',
    description: 'Pinned device certificates for LAN and USB tethering transport encryption.',
    implemented: false,
  },
  {
    name: 'Automated Intrusion Lockout',
    description: 'Automatic temporary IP quarantine on repeated 401/403 authentication bursts.',
    implemented: false,
  },
];

export function SecurityCenterPage() {
  const { apiBaseUrl, authToken, demoMode } = useAppConfig();
  const { socketState } = useRealtime();
  const [auditSearch, setAuditSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'success' | 'denied'>('all');

  const auditQuery = useQuery({
    queryKey: ['audit', demoMode],
    queryFn: () => api.getAuditLogs(),
    retry: false,
  });

  const devicesQuery = useQuery({
    queryKey: ['devices', demoMode],
    queryFn: () => api.getDevices(),
    retry: false,
  });

  const trustedDevices = useMemo(
    () => (devicesQuery.data?.devices ?? []).filter((d) => d.status !== 'revoked'),
    [devicesQuery.data],
  );

  const revokedCount = useMemo(
    () => (devicesQuery.data?.devices ?? []).filter((d) => d.status === 'revoked').length,
    [devicesQuery.data],
  );

  const filteredAudit = useMemo(() => {
    const events = auditQuery.data?.events ?? [];
    return events.filter((e) => {
      if (outcomeFilter === 'denied' && e.outcome !== 'denied' && e.outcome !== 'failure') {
        return false;
      }
      if (outcomeFilter === 'success' && e.outcome !== 'success') {
        return false;
      }
      if (!auditSearch.trim()) return true;
      const q = auditSearch.toLowerCase();
      return (
        e.action.toLowerCase().includes(q) ||
        (e.actor || '').toLowerCase().includes(q) ||
        (e.target || '').toLowerCase().includes(q) ||
        (e.message || '').toLowerCase().includes(q)
      );
    });
  }, [auditQuery.data, auditSearch, outcomeFilter]);

  const isLocalhost =
    apiBaseUrl.includes('127.0.0.1') || apiBaseUrl.includes('localhost');

  const implementedControls = SECURITY_CONTROLS.filter((c) => c.implemented);
  const plannedControls = SECURITY_CONTROLS.filter((c) => !c.implemented);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security Center"
        description="Inspect pairing and access security posture, review trusted devices, audit backend events, and distinguish active controls from planned hardening."
        actions={
          <button
            type="button"
            onClick={() => {
              void auditQuery.refetch();
              void devicesQuery.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#191D25] dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh Audit
          </button>
        }
      />

      {/* Pairing & Access Security Status Strip */}
      <Surface>
        <div className="grid grid-cols-1 divide-y divide-zinc-200 dark:divide-zinc-800/90 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">API Auth Token</p>
            <div className="mt-2">
              <StatusText
                tone={authToken ? 'ok' : demoMode ? 'warn' : 'warn'}
                label={
                  authToken
                    ? 'Loaded in memory'
                    : demoMode
                      ? 'Demo session'
                      : 'Not configured'
                }
                showDot={Boolean(authToken)}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              {authToken
                ? 'Attached as Bearer header (not in localStorage)'
                : 'Set development token in Settings'}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Daemon Binding</p>
            <div className="mt-2">
              <StatusText
                tone={isLocalhost ? 'ok' : 'warn'}
                label={isLocalhost ? 'Loopback local-first' : 'Remote endpoint'}
              />
            </div>
            <p className="mt-1.5 truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
              {apiBaseUrl}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Trusted Devices</p>
            <p className="mt-1.5 font-mono text-lg font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {devicesQuery.isSuccess ? trustedDevices.length : '—'}
            </p>
            <p className="mt-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {devicesQuery.isSuccess ? `${revokedCount} revoked` : 'Awaiting device registry'}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Live Event Stream</p>
            <div className="mt-2">
              <StatusText
                tone={
                  socketState === 'connected'
                    ? 'ok'
                    : socketState === 'demo'
                      ? 'warn'
                      : 'muted'
                }
                label={
                  socketState === 'connected'
                    ? 'Authenticated stream'
                    : socketState === 'demo'
                      ? 'Demo mode'
                      : `Socket ${socketState}`
                }
                showDot={socketState === 'connected'}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Listens for security.alert events
            </p>
          </div>
        </div>
      </Surface>

      {/* Implemented vs Planned Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Surface>
          <SurfaceHeader
            title="Implemented Security Controls"
            subtitle="Active in the current backend and frontend build"
          />
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {implementedControls.map((ctrl) => (
              <div key={ctrl.name} className="flex items-start gap-3 px-5 py-3.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {ctrl.name}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {ctrl.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Surface>

        <Surface>
          <SurfaceHeader
            title="Planned Security Controls"
            subtitle="Roadmap hardening — not yet implemented by backend"
          />
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {plannedControls.map((ctrl) => (
              <div key={ctrl.name} className="flex items-start gap-3 px-5 py-3.5">
                <Clock
                  className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    {ctrl.name}
                    <span className="ml-2 font-normal text-zinc-500 dark:text-zinc-400">
                      · Planned
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {ctrl.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Surface>
      </div>

      {/* Trusted Devices Table */}
      <Surface>
        <SurfaceHeader
          title="Trusted Devices"
          subtitle="Non-revoked devices authorized to communicate with this host"
          action={
            <Link
              to="/devices"
              className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
            >
              Manage permissions &amp; revocations
            </Link>
          }
        />
        {devicesQuery.isLoading ? (
          <SkeletonRows rows={3} />
        ) : devicesQuery.isError ? (
          <div className="p-4">
            <ErrorNotice error={devicesQuery.error} onRetry={() => void devicesQuery.refetch()} />
          </div>
        ) : trustedDevices.length === 0 ? (
          <EmptyState
            icon={Smartphone}
            title="No trusted devices"
            description="No active paired devices are currently trusted by this host."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                  <th className="px-5 py-2.5 font-medium">Device</th>
                  <th className="px-5 py-2.5 font-medium">Role</th>
                  <th className="px-5 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Paired</th>
                  <th className="px-5 py-2.5 text-right font-medium">Last Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {trustedDevices.map((device) => (
                  <tr
                    key={device.id}
                    className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/35"
                  >
                    <td className="px-5 py-3 font-medium text-zinc-900 dark:text-zinc-100">
                      {device.name}
                    </td>
                    <td className="px-5 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                      {formatRoleLabel(device.role)}
                    </td>
                    <td className="px-5 py-3">
                      <StatusText
                        tone={device.status === 'online' ? 'ok' : 'muted'}
                        label={device.status === 'online' ? 'Online' : 'Offline'}
                        showDot={device.status === 'online'}
                      />
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {formatRelativeTime(device.pairedAt)}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {formatRelativeTime(device.lastSeen)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Audit Log Table */}
      <Surface>
        <SurfaceHeader
          title="Audit Log"
          subtitle="Security and device events from GET /audit"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-zinc-200 p-0.5 dark:border-zinc-800">
                {(['all', 'success', 'denied'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setOutcomeFilter(f)}
                    className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                      outcomeFilter === f
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="relative w-52">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter audit events…"
                  aria-label="Filter audit events"
                  className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100"
                />
              </div>
            </div>
          }
        />
        {auditQuery.isLoading ? (
          <SkeletonRows rows={5} />
        ) : auditQuery.isError ? (
          <div className="p-4">
            <ErrorNotice error={auditQuery.error} onRetry={() => void auditQuery.refetch()} />
          </div>
        ) : filteredAudit.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No audit events match"
            description="Security events recorded by the local daemon will appear in chronological order."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                  <th className="px-5 py-2.5 font-medium">Timestamp</th>
                  <th className="px-5 py-2.5 font-medium">Action</th>
                  <th className="px-5 py-2.5 font-medium">Actor</th>
                  <th className="px-5 py-2.5 font-medium">Outcome</th>
                  <th className="px-5 py-2.5 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {filteredAudit.map((entry) => {
                  const tone: StatusTone =
                    entry.outcome === 'denied' || entry.outcome === 'failure'
                      ? 'error'
                      : entry.severity === 'warning'
                        ? 'warn'
                        : 'ok';
                  return (
                    <tr
                      key={entry.id}
                      className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/35"
                    >
                      <td className="px-5 py-3 font-mono text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap tabular-nums">
                        {formatDateTime(entry.timestamp)}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                        {entry.action}
                      </td>
                      <td className="px-5 py-3 text-xs text-zinc-700 dark:text-zinc-300">
                        <div>{entry.actor || 'System'}</div>
                        {entry.ipAddress ? (
                          <div className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                            {entry.ipAddress}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3">
                        <StatusText
                          tone={tone}
                          label={
                            entry.outcome
                              ? entry.outcome.charAt(0).toUpperCase() + entry.outcome.slice(1)
                              : 'Logged'
                          }
                        />
                      </td>
                      <td className="px-5 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                        {entry.message || entry.target || '—'}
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
