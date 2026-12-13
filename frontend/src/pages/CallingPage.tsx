import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Delete,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  RefreshCw,
  Shield,
  Smartphone,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatDuration } from '../lib/format';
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
} from '../components/ui';
import { ApiError } from '../types/api';

const DIAL_PAD_KEYS: Array<{ digit: string; letters: string }> = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

const CALLING_PERMISSION_KEYS = ['calling.dial', 'calling.receive'];

export function CallingPage() {
  const queryClient = useQueryClient();
  const { demoMode, pushToast } = useAppConfig();
  const {
    incomingCall,
    dismissIncomingCall,
    simulateDemoCallAnswer,
    simulateDemoCallEnd,
  } = useRealtime();

  const [phoneNumber, setPhoneNumber] = useState('');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [dialFeedback, setDialFeedback] = useState<{
    tone: 'success' | 'error' | 'warning';
    title: string;
    detail?: string;
  } | null>(null);

  const callingStatusQuery = useQuery({
    queryKey: ['callingStatus', demoMode],
    queryFn: () => api.getCallingStatus(),
    retry: false,
  });

  const callHistoryQuery = useQuery({
    queryKey: ['callHistory', demoMode],
    queryFn: () => api.getCallHistory(),
    retry: false,
  });

  const devicesQuery = useQuery({
    queryKey: ['devices', demoMode],
    queryFn: () => api.getDevices(),
    retry: false,
  });

  const activeDevices = (devicesQuery.data?.devices ?? []).filter((d) => d.status !== 'revoked');

  useEffect(() => {
    if (activeDevices.length === 0) {
      if (selectedDeviceId !== '') setSelectedDeviceId('');
      return;
    }
    const exists = activeDevices.some((d) => d.id === selectedDeviceId);
    if (!exists) {
      setSelectedDeviceId(activeDevices[0].id);
    }
  }, [activeDevices, selectedDeviceId]);

  const devicePermsQuery = useQuery({
    queryKey: ['devicePermissions', selectedDeviceId, demoMode],
    queryFn: () => api.getDevicePermissions(selectedDeviceId),
    enabled: Boolean(selectedDeviceId),
    retry: false,
  });

  const callingStatus = callingStatusQuery.data;
  const statusError = callingStatusQuery.error;

  // Explicitly disable call controls unless /calling/status positively confirms available: true
  const gatewayCommandReady = Boolean(
    callingStatus?.remoteCommandDispatch && callingStatus.masterGateway?.online,
  );
  const adapterUnavailable =
    callingStatusQuery.isLoading ||
    callingStatusQuery.isError ||
    !callingStatus ||
    (callingStatus.available !== true && !gatewayCommandReady);

  const adapterNotConfigured =
    (callingStatusQuery.isSuccess && callingStatus?.available === false && !gatewayCommandReady) ||
    (statusError instanceof ApiError && statusError.isNotImplemented);

  const gatewayId = callingStatus?.masterGateway?.id || '';
  const currentCall = incomingCall ?? callingStatus?.activeCall ?? null;

  const dialMutation = useMutation({
    mutationFn: () => api.dialCall({ number: phoneNumber.trim(), gatewayId }),
    onSuccess: (res) => {
      setDialFeedback({
        tone: 'warning',
        title: `Call command ${res.status}`,
        detail: res.message || `The request was queued for gateway ${gatewayId}. This does not confirm that a cellular call has started; wait for the gateway acknowledgement and call-state event.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['callHistory'] });
      void queryClient.invalidateQueries({ queryKey: ['callingStatus'] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.isNotImplemented) {
        setDialFeedback({
          tone: 'warning',
          title: 'Telephony adapter not configured (HTTP 501)',
          detail:
            err.message ||
            'Cellular call placement is not implemented by the local backend yet. No call was placed.',
        });
      } else {
        setDialFeedback({
          tone: 'error',
          title:
            err instanceof ApiError
              ? `Call failed (HTTP ${err.status || 'Network'})`
              : 'Call failed',
          detail: err instanceof Error ? err.message : 'Unable to place call.',
        });
      }
    },
  });

  const updatePermMutation = useMutation({
    mutationFn: (payload: { deviceId: string; permission: string; allowed: boolean }) =>
      api.patchDevicePermissions(payload.deviceId, {
        permissions: [{ permission: payload.permission, allowed: payload.allowed }],
      }),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['devicePermissions', variables.deviceId],
      });
      pushToast({
        tone: 'success',
        title: 'Calling permission updated',
        detail: `${variables.permission} set to ${variables.allowed ? 'Allowed' : 'Blocked'}.`,
      });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Failed to update permission',
        detail: err instanceof Error ? err.message : 'Backend rejected permission change.',
      });
    },
  });

  const callingPermissions = (devicePermsQuery.data?.permissions ?? []).filter(
    (p) =>
      CALLING_PERMISSION_KEYS.includes(p.permission) ||
      p.permission.toLowerCase().includes('call'),
  );

  const handleDialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (adapterUnavailable || !phoneNumber.trim()) return;
    setDialFeedback(null);
    dialMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="SIM & Calling"
        description="Manage your Android Master SIM Gateway, place cellular calls when a telephony adapter is configured, and enforce per-device calling permissions."
        actions={
          <button
            type="button"
            onClick={() => {
              void callingStatusQuery.refetch();
              void callHistoryQuery.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#191D25] dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh Status
          </button>
        }
      />

      {/* Explicit Adapter Not Configured Banner */}
      {adapterNotConfigured ? (
        <InlineBanner
          tone="warning"
          title="Telephony adapter not configured"
          detail={
            callingStatus?.reason ||
            'The local backend returned available: false for /calling/status. Cellular call placement and audio bridging controls are disabled until an adapter is configured.'
          }
        />
      ) : callingStatusQuery.isError ? (
        <ErrorNotice
          error={callingStatusQuery.error}
          title="Unable to check calling status"
          onRetry={() => void callingStatusQuery.refetch()}
        />
      ) : null}

      {/* Top Row: Master Gateway + Incoming Call Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Surface className="lg:col-span-7">
          <SurfaceHeader
            title="Master SIM Gateway"
            subtitle="Linked Android handset providing cellular SIM access"
            action={
              <StatusText
                tone={
                  callingStatus?.available || gatewayCommandReady
                    ? 'ok'
                    : callingStatus?.masterGateway?.online
                      ? 'warn'
                      : 'muted'
                }
                label={
                  callingStatus?.available
                    ? 'Adapter ready'
                    : gatewayCommandReady
                      ? 'Gateway transport ready'
                      : adapterNotConfigured
                        ? 'Telephony adapter not configured'
                        : 'Unavailable'
                }
                showDot={Boolean(callingStatus?.available || gatewayCommandReady)}
              />
            }
          />
          {callingStatusQuery.isLoading ? (
            <SkeletonRows rows={3} />
          ) : !callingStatus?.masterGateway ? (
            <EmptyState
              icon={Smartphone}
              title="No master gateway detected"
              description="Pair and connect an Android device with SIM gateway support to view cellular compatibility and carrier telemetry."
            />
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {callingStatus.masterGateway.name}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <span>{callingStatus.masterGateway.platform || 'Android'}</span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono">{callingStatus.masterGateway.id}</span>
                  </p>
                </div>
                <StatusText
                  tone={callingStatus.masterGateway.online ? 'ok' : 'muted'}
                  label={callingStatus.masterGateway.online ? 'Gateway online' : 'Gateway offline'}
                  showDot={callingStatus.masterGateway.online}
                />
              </div>

              <div className="grid grid-cols-2 divide-x divide-zinc-200 dark:divide-zinc-800/80 sm:grid-cols-4">
                <div className="p-4">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Compatibility</p>
                  <p className="mt-1 text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {callingStatus.masterGateway.compatible ? 'Compatible' : 'Unsupported'}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">SIM / Carrier</p>
                  <p className="mt-1 text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {callingStatus.masterGateway.simOperator || 'Not reported'}
                    {callingStatus.masterGateway.simSlot
                      ? ` · ${callingStatus.masterGateway.simSlot}`
                      : ''}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Signal</p>
                  <p className="mt-1 font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {callingStatus.masterGateway.signalStrength != null
                      ? `${callingStatus.masterGateway.signalStrength} dBm`
                      : 'Unavailable'}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Audio Bridge</p>
                  <p className="mt-1 text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {callingStatus.masterGateway.audioBridgeReady ? 'Ready' : 'Not configured'}
                  </p>
                </div>
              </div>

              {callingStatus.masterGateway.compatibilityNotes ? (
                <div className="px-5 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                  {callingStatus.masterGateway.compatibilityNotes}
                </div>
              ) : null}
            </div>
          )}
        </Surface>

        {/* Incoming Call Panel */}
        <Surface className="lg:col-span-5">
          <SurfaceHeader
            title="Incoming Call Panel"
            subtitle="Driven by Socket.IO call.incoming / call.answered / call.ended"
          />
          {currentCall ? (
            <div className="space-y-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                    {currentCall.state === 'answered'
                      ? 'Active call'
                      : currentCall.direction === 'outgoing'
                        ? 'Outgoing call dialing'
                        : 'Incoming call ringing'}
                  </p>
                  <p className="mt-1 font-mono text-lg font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                    {currentCall.number}
                  </p>
                  {currentCall.contactName ? (
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      {currentCall.contactName}
                    </p>
                  ) : null}
                </div>
                <PhoneIncoming className="h-5 w-5 text-blue-500" aria-hidden="true" />
              </div>

              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Gateway: {currentCall.gatewayName || currentCall.gatewayId || 'Default'}
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                Started {formatDateTime(currentCall.startedAt)}
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {demoMode ? (
                  <>
                    {currentCall.state === 'ringing' ? (
                      <button
                        type="button"
                        onClick={simulateDemoCallAnswer}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        Answer (Demo)
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={simulateDemoCallEnd}
                      className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700"
                    >
                      <PhoneOff className="h-3.5 w-3.5" />
                      End Call (Demo)
                    </button>
                  </>
                ) : incomingCall ? (
                  <button
                    type="button"
                    onClick={dismissIncomingCall}
                    className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Dismiss Alert
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <EmptyState
              icon={PhoneIncoming}
              title="No active or incoming calls"
              description="When the local daemon emits a call.incoming Socket.IO event from the linked Android gateway, caller details appear here."
            />
          )}
        </Surface>
      </div>

      {/* Middle Row: Dial Pad + Device Calling Permissions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Dial Pad */}
        <Surface className="lg:col-span-5">
          <SurfaceHeader
            title="Dial Pad"
            subtitle={
              adapterUnavailable
                ? 'Disabled — Telephony adapter not configured'
                : `Routing via ${callingStatus?.masterGateway?.name || gatewayId}`
            }
          />
          <form onSubmit={handleDialSubmit} className="space-y-4 p-5">
            <div>
              <label htmlFor="dial-number-input" className="sr-only">
                Phone number
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="dial-number-input"
                  type="tel"
                  value={phoneNumber}
                  disabled={adapterUnavailable || dialMutation.isPending}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="+91 98201 00000"
                  className="w-full rounded-md border border-zinc-300 bg-white px-3.5 py-2.5 font-mono text-base tracking-wider text-zinc-900 placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100 tabular-nums"
                />
                <button
                  type="button"
                  disabled={adapterUnavailable || phoneNumber.length === 0}
                  onClick={() => setPhoneNumber((prev) => prev.slice(0, -1))}
                  aria-label="Backspace digit"
                  className="rounded-md border border-zinc-300 p-2.5 text-zinc-600 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <Delete className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {DIAL_PAD_KEYS.map((key) => (
                <button
                  key={key.digit}
                  type="button"
                  disabled={adapterUnavailable || dialMutation.isPending}
                  onClick={() => setPhoneNumber((prev) => prev + key.digit)}
                  className="flex flex-col items-center justify-center rounded-md border border-zinc-200 bg-zinc-50 py-2.5 transition-colors hover:bg-zinc-100 active:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-800 dark:bg-[#1A1E26] dark:hover:bg-[#222732]"
                >
                  <span className="font-mono text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    {key.digit}
                  </span>
                  <span className="h-3 text-[10px] tracking-widest text-zinc-500 dark:text-zinc-400">
                    {key.letters}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={
                  adapterUnavailable ||
                  dialMutation.isPending ||
                  phoneNumber.trim().length === 0 ||
                  !gatewayId
                }
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                {dialMutation.isPending ? 'Placing call…' : 'Place Call'}
              </button>
              <button
                type="button"
                disabled={adapterUnavailable || phoneNumber.length === 0}
                onClick={() => {
                  setPhoneNumber('');
                  setDialFeedback(null);
                }}
                className="rounded-md border border-zinc-300 px-3.5 py-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Clear
              </button>
            </div>

            {dialFeedback ? (
              <InlineBanner
                tone={dialFeedback.tone}
                title={dialFeedback.title}
                detail={dialFeedback.detail}
              />
            ) : null}
          </form>
        </Surface>

        {/* Device-specific Calling Permission Controls */}
        <Surface className="lg:col-span-7">
          <SurfaceHeader
            title="Device Calling Permissions"
            subtitle="Control which paired devices may initiate or receive cellular calls"
            action={
              activeDevices.length > 0 ? (
                <select
                  aria-label="Select device to manage calling permissions"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-200"
                >
                  {activeDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              ) : null
            }
          />
          {devicesQuery.isLoading || devicePermsQuery.isLoading ? (
            <SkeletonRows rows={3} />
          ) : devicesQuery.isError ? (
            <div className="p-4">
              <ErrorNotice error={devicesQuery.error} onRetry={() => void devicesQuery.refetch()} />
            </div>
          ) : activeDevices.length === 0 ? (
            <EmptyState
              icon={Shield}
              title="No active paired devices"
              description="Pair a device first to configure device-specific calling permissions."
            />
          ) : devicePermsQuery.isError ? (
            <div className="p-4">
              <ErrorNotice
                error={devicePermsQuery.error}
                onRetry={() => void devicePermsQuery.refetch()}
              />
            </div>
          ) : callingPermissions.length === 0 ? (
            <EmptyState
              icon={Shield}
              title="No calling permissions reported"
              description="The backend did not return calling-scoped permission keys for this device. Check the full permissions editor under Connected Devices."
            />
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {callingPermissions.map((perm) => (
                <div
                  key={perm.permission}
                  className="flex items-center justify-between gap-4 px-5 py-4"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {perm.permission}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      {perm.description || 'Controls access to telephony actions through the master gateway.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={perm.allowed}
                    disabled={updatePermMutation.isPending}
                    onClick={() =>
                      updatePermMutation.mutate({
                        deviceId: selectedDeviceId,
                        permission: perm.permission,
                        allowed: !perm.allowed,
                      })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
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
        </Surface>
      </div>

      {/* Call History */}
      <Surface>
        <SurfaceHeader
          title="Call History"
          subtitle="Recent calls reported by GET /calling/history"
        />
        {callHistoryQuery.isLoading ? (
          <SkeletonRows rows={4} />
        ) : callHistoryQuery.isError ? (
          <div className="p-4">
            <ErrorNotice
              error={callHistoryQuery.error}
              onRetry={() => void callHistoryQuery.refetch()}
            />
          </div>
        ) : (callHistoryQuery.data?.calls ?? []).length === 0 ? (
          <EmptyState
            icon={PhoneCall}
            title="No call history available"
            description="Completed, outgoing, and missed cellular calls bridged through the master gateway will be logged here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                  <th className="px-5 py-2.5 font-medium">Direction</th>
                  <th className="px-5 py-2.5 font-medium">Number / Contact</th>
                  <th className="px-5 py-2.5 font-medium">Gateway</th>
                  <th className="px-5 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Duration</th>
                  <th className="px-5 py-2.5 text-right font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {(callHistoryQuery.data?.calls ?? []).map((call) => {
                  const DirectionIcon =
                    call.direction === 'incoming'
                      ? PhoneIncoming
                      : call.direction === 'missed'
                        ? PhoneMissed
                        : PhoneOutgoing;
                  return (
                    <tr
                      key={call.id}
                      className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/35"
                    >
                      <td className="px-5 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs capitalize text-zinc-700 dark:text-zinc-300">
                          <DirectionIcon className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
                          {call.direction}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                          {call.number}
                        </div>
                        {call.contactName ? (
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            {call.contactName}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 text-xs text-zinc-600 dark:text-zinc-400">
                        {call.gatewayName || call.gatewayId || '—'}
                      </td>
                      <td className="px-5 py-3">
                        <StatusText
                          tone={
                            call.status === 'completed' || call.status === 'answered'
                              ? 'ok'
                              : call.status === 'missed' || call.status === 'failed'
                                ? 'error'
                                : 'muted'
                          }
                          label={call.status.charAt(0).toUpperCase() + call.status.slice(1)}
                        />
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-zinc-600 dark:text-zinc-300 tabular-nums">
                        {formatDuration(call.durationSeconds)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatDateTime(call.startedAt)}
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
