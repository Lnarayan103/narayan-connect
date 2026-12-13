import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime, formatRoleLabel } from '../lib/format';
import { useAppConfig } from '../context/AppConfigContext';
import {
  ConfirmDialog,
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
import type { Device, DevicePermission } from '../types/api';

type DeviceFilter = 'all' | 'online' | 'offline' | 'revoked';

export function DevicesPage() {
  const queryClient = useQueryClient();
  const { demoMode, pushToast } = useAppConfig();

  const [filter, setFilter] = useState<DeviceFilter>('all');
  const [search, setSearch] = useState('');

  // Permissions editor drawer state
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [draftPermissions, setDraftPermissions] = useState<DevicePermission[]>([]);

  // Per-device telemetry panel and revoke dialog state
  const [detailsDevice, setDetailsDevice] = useState<Device | null>(null);
  const [revokingDevice, setRevokingDevice] = useState<Device | null>(null);

  const deviceNetworkQuery = useQuery({
    queryKey: ['deviceNetworkStatus', detailsDevice?.id, demoMode],
    queryFn: () => api.getNetworkStatus(),
    enabled: Boolean(detailsDevice),
    refetchInterval: 15_000,
    retry: false,
  });

  const devicesQuery = useQuery({
    queryKey: ['devices', demoMode],
    queryFn: () => api.getDevices(),
    retry: false,
  });

  const permissionsQuery = useQuery({
    queryKey: ['devicePermissions', editingDevice?.id, demoMode],
    queryFn: () => api.getDevicePermissions(editingDevice!.id),
    enabled: Boolean(editingDevice),
    retry: false,
  });

  useEffect(() => {
    setDraftPermissions([]);
  }, [editingDevice?.id]);

  useEffect(() => {
    if (permissionsQuery.data?.permissions) {
      setDraftPermissions(permissionsQuery.data.permissions);
    }
  }, [permissionsQuery.data]);

  useEffect(() => {
    if (!editingDevice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingDevice(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingDevice]);

  const savePermissionsMutation = useMutation({
    mutationFn: () =>
      api.patchDevicePermissions(editingDevice!.id, {
        permissions: draftPermissions.map((p) => ({
          permission: p.permission,
          allowed: p.allowed,
        })),
      }),
    onSuccess: () => {
      pushToast({
        tone: 'success',
        title: 'Permissions saved',
        detail: `Updated access policy for ${editingDevice?.name}.`,
      });
      void queryClient.invalidateQueries({
        queryKey: ['devicePermissions', editingDevice?.id],
      });
      void queryClient.invalidateQueries({ queryKey: ['audit'] });
      setEditingDevice(null);
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (deviceId: string) => api.revokeDevice(deviceId),
    onSuccess: () => {
      pushToast({
        tone: 'warning',
        title: 'Device revoked',
        detail: `${revokingDevice?.name} credentials have been revoked.`,
      });
      setRevokingDevice(null);
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
      void queryClient.invalidateQueries({ queryKey: ['audit'] });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Revocation failed',
        detail: err instanceof Error ? err.message : 'Unable to revoke device.',
      });
    },
  });

  const devices = devicesQuery.data?.devices ?? [];

  const filteredDevices = useMemo(() => {
    return devices.filter((d) => {
      if (filter !== 'all' && d.status !== filter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        d.name.toLowerCase().includes(q) ||
        (d.platform || '').toLowerCase().includes(q) ||
        (d.role || '').toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q)
      );
    });
  }, [devices, filter, search]);

  const counts = useMemo(
    () => ({
      all: devices.length,
      online: devices.filter((d) => d.status === 'online').length,
      offline: devices.filter((d) => d.status === 'offline').length,
      revoked: devices.filter((d) => d.status === 'revoked').length,
    }),
    [devices],
  );

  const openPairModal = () => {
    // New devices authenticate with managed role-specific username/password accounts.
    window.location.assign('/accounts');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connected Devices"
        description="View signed-in Android and Windows devices, manage per-device permissions, and revoke compromised sessions. New phones sign in with their assigned username and password from Login Accounts."
        actions={
          <>
            <button
              type="button"
              onClick={() => void devicesQuery.refetch()}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#191D25] dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
            <button
              type="button"
              onClick={openPairModal}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Manage Login Accounts
            </button>
          </>
        }
      />

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Filter devices by status"
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-[#15181E]"
        >
          {(['all', 'online', 'offline', 'revoked'] as DeviceFilter[]).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={filter === tab}
              onClick={() => setFilter(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {tab} <span className="ml-1 font-mono opacity-75 tabular-nums">{counts[tab]}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, platform, role…"
            aria-label="Search devices"
            className="w-full rounded-md border border-zinc-300 bg-white py-2 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-700 dark:bg-[#15181E] dark:text-zinc-100"
          />
        </div>
      </div>

      {/* Devices Table */}
      <Surface>
        <SurfaceHeader
          title="Device Registry"
          subtitle="Loaded from GET /devices"
        />
        {devicesQuery.isLoading ? (
          <SkeletonRows rows={4} />
        ) : devicesQuery.isError ? (
          <div className="p-4">
            <ErrorNotice error={devicesQuery.error} onRetry={() => void devicesQuery.refetch()} />
          </div>
        ) : filteredDevices.length === 0 ? (
          <EmptyState
            icon={Smartphone}
            title={devices.length === 0 ? 'No devices registered' : 'No matching devices'}
            description={
              devices.length === 0
                ? 'Create a Master or Client username/password in Login Accounts, then sign in on that phone. No pairing code is required.'
                : 'Adjust your search term or status filter to view other registered devices.'
            }
            action={
              devices.length === 0 ? (
                <button
                  type="button"
                  onClick={openPairModal}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Manage Login Accounts
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                  <th className="px-5 py-2.5 font-medium">Name</th>
                  <th className="px-5 py-2.5 font-medium">Role</th>
                  <th className="px-5 py-2.5 font-medium">Platform</th>
                  <th className="px-5 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 font-medium">Last Seen</th>
                  <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {filteredDevices.map((device) => {
                  const tone: StatusTone =
                    device.status === 'online'
                      ? 'ok'
                      : device.status === 'revoked'
                        ? 'error'
                        : 'muted';
                  const isRevoked = device.status === 'revoked';

                  return (
                    <tr
                      key={device.id}
                      className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/35"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {device.name}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          {device.id}
                          {device.ipAddress ? ` · ${device.ipAddress}` : ''}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-zinc-700 dark:text-zinc-300">
                        {formatRoleLabel(device.role)}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-zinc-600 dark:text-zinc-400">
                        <span>{device.platform || device.deviceType || 'Unknown'}</span>
                        {device.appVersion ? (
                          <>
                            <span className="mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono tabular-nums">v{device.appVersion}</span>
                          </>
                        ) : null}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusText
                          tone={tone}
                          label={device.status.charAt(0).toUpperCase() + device.status.slice(1)}
                          showDot={device.status === 'online'}
                        />
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatRelativeTime(device.lastSeen)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailsDevice(device)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              savePermissionsMutation.reset();
                              setEditingDevice(device);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                          >
                            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                            Permissions
                          </button>
                          <button
                            type="button"
                            disabled={isRevoked}
                            onClick={() => setRevokingDevice(device)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-500/35 px-2.5 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40 dark:text-red-400 whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Revoke
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {detailsDevice ? (
        <Surface>
          <div className="flex items-start justify-between gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{detailsDevice.name}</h2>
              <p className="mt-0.5 font-mono text-[11px] text-zinc-500">{detailsDevice.id}</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Per-device heartbeat and network telemetry</p>
            </div>
            <button type="button" onClick={() => setDetailsDevice(null)} className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs dark:border-zinc-700">Close</button>
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="text-[11px] text-zinc-500">Model</p><p className="mt-1 text-sm font-medium">{detailsDevice.model || 'Not reported'}</p></div>
            <div><p className="text-[11px] text-zinc-500">Platform</p><p className="mt-1 text-sm font-medium">{detailsDevice.platform || 'Not reported'}</p></div>
            <div><p className="text-[11px] text-zinc-500">App version</p><p className="mt-1 text-sm font-medium">{detailsDevice.appVersion || 'Not reported'}</p></div>
            <div><p className="text-[11px] text-zinc-500">Battery</p><p className="mt-1 text-sm font-medium">{detailsDevice.batteryPercent == null ? 'Not reported' : `${detailsDevice.batteryPercent}%`}</p></div>
            <div><p className="text-[11px] text-zinc-500">Connection</p><p className="mt-1 text-sm font-medium capitalize">{detailsDevice.connection || 'Unknown'}</p></div>
            <div><p className="text-[11px] text-zinc-500">Status</p><p className="mt-1 text-sm font-medium capitalize">{detailsDevice.status}</p></div>
            <div><p className="text-[11px] text-zinc-500">Last heartbeat</p><p className="mt-1 text-sm font-medium">{formatRelativeTime(detailsDevice.lastSeen)}</p></div>
            <div><p className="text-[11px] text-zinc-500">Role</p><p className="mt-1 text-sm font-medium">{formatRoleLabel(detailsDevice.role)}</p></div>
          </div>
          <div className="border-t border-zinc-200 p-4 dark:border-zinc-800">
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Reported network interfaces</h3>
            {deviceNetworkQuery.isLoading ? (
              <p className="mt-3 text-xs text-zinc-500">Loading device telemetry…</p>
            ) : deviceNetworkQuery.isError ? (
              <ErrorNotice error={deviceNetworkQuery.error} onRetry={() => void deviceNetworkQuery.refetch()} />
            ) : (
              (() => {
                const interfaces = deviceNetworkQuery.data?.reportedInterfaces?.filter((item) => item.deviceId === detailsDevice.id) ?? [];
                return interfaces.length === 0 ? (
                  <p className="mt-3 text-xs text-zinc-500">No network interface telemetry has been reported by this device yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead><tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800"><th className="py-2 pr-3">Interface</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Address</th><th className="py-2 pr-3">State</th><th className="py-2">Updated</th></tr></thead>
                      <tbody>{interfaces.map((item) => <tr key={item.id || item.name} className="border-b border-zinc-100 dark:border-zinc-800/70"><td className="py-2 pr-3">{item.name}</td><td className="py-2 pr-3 capitalize">{item.type}</td><td className="py-2 pr-3 font-mono">{item.ipv4 || '—'}</td><td className="py-2 pr-3 capitalize">{item.status}</td><td className="py-2">{formatRelativeTime(item.updatedAt)}</td></tr>)}</tbody>
                    </table>
                  </div>
                );
              })()
            )}
          </div>
        </Surface>
      ) : null}

      {/* Per-Device Permissions Drawer */}
      {editingDevice ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="permissions-drawer-title"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-[#15181E]">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
              <div className="min-w-0">
                <h2
                  id="permissions-drawer-title"
                  className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Permissions · {editingDevice.name}
                </h2>
                <p className="mt-0.5 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                  {editingDevice.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDevice(null)}
                aria-label="Close permissions editor"
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {editingDevice.status === 'revoked' ? (
                <div className="p-5">
                  <InlineBanner
                    tone="warning"
                    title="Device is revoked"
                    detail="Permissions cannot be modified for a revoked device. Pair the device again to restore access."
                  />
                </div>
              ) : null}

              {permissionsQuery.isLoading ? (
                <SkeletonRows rows={5} />
              ) : permissionsQuery.isError ? (
                <div className="p-5">
                  <ErrorNotice
                    error={permissionsQuery.error}
                    onRetry={() => void permissionsQuery.refetch()}
                  />
                </div>
              ) : draftPermissions.length === 0 ? (
                <EmptyState
                  icon={Shield}
                  title="No permission rules returned"
                  description="The backend returned an empty permission list for this device."
                />
              ) : (
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                  {draftPermissions.map((perm) => (
                    <div
                      key={perm.permission}
                      className="flex items-center justify-between gap-4 px-5 py-4"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                          {perm.permission}
                        </p>
                        {perm.description ? (
                          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                            {perm.description}
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={perm.allowed}
                        disabled={editingDevice.status === 'revoked'}
                        onClick={() =>
                          setDraftPermissions((prev) =>
                            prev.map((item) =>
                              item.permission === perm.permission
                                ? { ...item, allowed: !item.allowed }
                                : item,
                            ),
                          )
                        }
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                          perm.allowed ? 'bg-blue-600' : 'bg-zinc-300 dark:bg-zinc-700'
                        }`}
                      >
                        <span className="sr-only">Toggle {perm.permission}</span>
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            perm.allowed ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {savePermissionsMutation.isError ? (
                <div className="p-5">
                  <ErrorNotice error={savePermissionsMutation.error} />
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setEditingDevice(null)}
                className="rounded-md border border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  editingDevice.status === 'revoked' ||
                  savePermissionsMutation.isPending ||
                  draftPermissions.length === 0
                }
                onClick={() => savePermissionsMutation.mutate()}
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {savePermissionsMutation.isPending ? 'Saving…' : 'Save Permissions'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Revoke Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(revokingDevice)}
        title={`Revoke ${revokingDevice?.name ?? 'device'}?`}
        description="Revoking this device immediately invalidates its bearer credentials and disconnects any active Socket.IO session. To reconnect it, sign in again with its assigned username and password."
        confirmLabel="Revoke Device"
        danger
        busy={revokeMutation.isPending}
        onConfirm={() => {
          if (revokingDevice) {
            revokeMutation.mutate(revokingDevice.id);
          }
        }}
        onClose={() => setRevokingDevice(null)}
      />
    </div>
  );
}
