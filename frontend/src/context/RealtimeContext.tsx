import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { getBackendOrigin } from '../lib/api';
import { getDemoUsageRecords } from '../lib/demoStore';
import type {
  ActiveCallState,
  DeviceUsageRecord,
  LiveEventRecord,
  SocketEventName,
} from '../types/api';
import { useAppConfig } from './AppConfigContext';

export type SocketConnectionState = 'connected' | 'connecting' | 'disconnected' | 'error' | 'demo';

interface RealtimeContextValue {
  socketState: SocketConnectionState;
  socketError: string | null;
  lastServerReadyAt: string | null;
  liveEvents: LiveEventRecord[];
  incomingCall: ActiveCallState | null;
  liveUsageRecords: DeviceUsageRecord[];
  reconnectSocket: () => void;
  clearEvents: () => void;
  dismissIncomingCall: () => void;
  simulateDemoIncomingCall: () => void;
  simulateDemoCallAnswer: () => void;
  simulateDemoCallEnd: () => void;
}

const SOCKET_EVENTS: SocketEventName[] = [
  'server.ready',
  'device.online',
  'device.offline',
  'device.heartbeat',
  'device.permissions.updated',
  'device.revoked',
  'network.status',
  'message.received',
  'network.connected',
  'network.disconnected',
  'call.incoming',
  'call.outgoing',
  'call.answered',
  'call.ended',
  'call.failed',
  'call.command.updated',
  'gateway.status',
  'gateway.error',
  'usage.updated',
  'security.alert',
];

function summarizeEvent(event: SocketEventName, payload: Record<string, unknown>): {
  summary: string;
  severity: 'info' | 'warning' | 'critical';
} {
  const name = typeof payload.name === 'string' ? payload.name : typeof payload.deviceName === 'string' ? payload.deviceName : undefined;
  const number = typeof payload.number === 'string' ? payload.number : undefined;
  const message = typeof payload.message === 'string' ? payload.message : undefined;

  switch (event) {
    case 'server.ready':
      return { summary: message || 'Local daemon socket stream ready', severity: 'info' };
    case 'device.online':
      return { summary: `${name || 'Device'} came online`, severity: 'info' };
    case 'device.offline':
      return { summary: `${name || 'Device'} went offline`, severity: 'warning' };
    case 'device.heartbeat':
      return { summary: `${name || 'Device'} heartbeat received`, severity: 'info' };
    case 'device.permissions.updated':
      return { summary: 'Device permissions updated', severity: 'info' };
    case 'device.revoked':
      return { summary: 'Device access revoked', severity: 'warning' };
    case 'network.status':
      return { summary: message || 'Network status reported', severity: 'info' };
    case 'message.received':
      return { summary: 'Encrypted message received', severity: 'info' };
    case 'network.connected':
      return { summary: message || 'Network link connected', severity: 'info' };
    case 'network.disconnected':
      return { summary: message || 'Network link disconnected', severity: 'warning' };
    case 'call.incoming':
      return { summary: `Incoming call from ${number || 'unknown caller'}`, severity: 'info' };
    case 'call.outgoing':
      return { summary: `Outgoing call to ${number || 'unknown number'}`, severity: 'info' };
    case 'call.answered':
      return { summary: `Call answered (${number || 'active line'})`, severity: 'info' };
    case 'call.ended':
      return { summary: `Call ended (${number || 'line cleared'})`, severity: 'info' };
    case 'call.failed':
      return { summary: message || 'Cellular call failed', severity: 'warning' };
    case 'call.command.updated':
      return { summary: message || 'Gateway call command status updated', severity: 'info' };
    case 'gateway.status':
      return { summary: message || 'Master gateway status reported', severity: 'info' };
    case 'gateway.error':
      return { summary: message || 'Master gateway reported an error', severity: 'critical' };
    case 'usage.updated':
      return { summary: message || 'Network usage telemetry updated', severity: 'info' };
    case 'security.alert':
      return { summary: message || 'Security alert received from daemon', severity: 'critical' };
  }
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { apiBaseUrl, authToken, demoMode, demoFlags, pushToast } = useAppConfig();

  const socketRef = useRef<Socket | null>(null);
  const [socketState, setSocketState] = useState<SocketConnectionState>('disconnected');
  const [socketError, setSocketError] = useState<string | null>(null);
  const [lastServerReadyAt, setLastServerReadyAt] = useState<string | null>(null);
  const [liveEvents, setLiveEvents] = useState<LiveEventRecord[]>([]);
  const [incomingCall, setIncomingCall] = useState<ActiveCallState | null>(null);
  const [liveUsageRecords, setLiveUsageRecords] = useState<DeviceUsageRecord[]>([]);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const appendLiveEvent = useCallback((event: SocketEventName, payload: Record<string, unknown>) => {
    const { summary, severity } = summarizeEvent(event, payload);
    const entry: LiveEventRecord = {
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      event,
      receivedAt: new Date().toISOString(),
      summary,
      severity,
      payload,
    };
    setLiveEvents((prev) => [entry, ...prev].slice(0, 50));
  }, []);

  useEffect(() => {
    if (demoMode) {
      socketRef.current?.disconnect();
      socketRef.current = null;
      setSocketState('demo');
      setSocketError(null);
      setLiveUsageRecords(getDemoUsageRecords());
      return;
    }

    setLiveUsageRecords([]);
    setIncomingCall(null);

    const origin = getBackendOrigin(apiBaseUrl);
    setSocketState('connecting');
    setSocketError(null);

    const socket = io(origin, {
      path: '/socket.io',
      auth: { token: authToken || undefined },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 4,
      reconnectionDelay: 2000,
      timeout: 5000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketState('connected');
      setSocketError(null);
    });

    socket.on('disconnect', (reason) => {
      setSocketState('disconnected');
      if (reason && reason !== 'io client disconnect') {
        setSocketError(`Disconnected: ${reason}`);
      }
    });

    socket.on('connect_error', (err) => {
      setSocketState('error');
      setSocketError(err?.message || `Unable to connect to Socket.IO at ${origin}`);
    });

    for (const eventName of SOCKET_EVENTS) {
      socket.on(eventName, (rawPayload: unknown) => {
        const payload =
          rawPayload && typeof rawPayload === 'object'
            ? (rawPayload as Record<string, unknown>)
            : {};

        appendLiveEvent(eventName, payload);

        switch (eventName) {
          case 'server.ready':
            setLastServerReadyAt(new Date().toISOString());
            void queryClient.invalidateQueries({ queryKey: ['health'] });
            break;
          case 'device.online':
          case 'device.offline':
          case 'device.heartbeat':
          case 'device.revoked':
            void queryClient.invalidateQueries({ queryKey: ['devices'] });
            void queryClient.invalidateQueries({ queryKey: ['audit'] });
            break;
          case 'device.permissions.updated':
            void queryClient.invalidateQueries({ queryKey: ['devicePermissions'] });
            break;
          case 'network.status':
            void queryClient.invalidateQueries({ queryKey: ['networkStatus'] });
            void queryClient.invalidateQueries({ queryKey: ['networkInterfaces'] });
            break;
          case 'message.received':
            break;
          case 'network.connected':
          case 'network.disconnected':
            void queryClient.invalidateQueries({ queryKey: ['networkStatus'] });
            void queryClient.invalidateQueries({ queryKey: ['networkInterfaces'] });
            break;
          case 'call.incoming': {
            const call: ActiveCallState = {
              callId: String(payload.callId || `call-${Date.now()}`),
              number: String(payload.number || 'Unknown'),
              contactName: typeof payload.contactName === 'string' ? payload.contactName : null,
              gatewayId: typeof payload.gatewayId === 'string' ? payload.gatewayId : undefined,
              gatewayName: typeof payload.gatewayName === 'string' ? payload.gatewayName : undefined,
              direction: 'incoming',
              state: 'ringing',
              startedAt:
                typeof payload.startedAt === 'string'
                  ? payload.startedAt
                  : new Date().toISOString(),
            };
            setIncomingCall(call);
            void queryClient.invalidateQueries({ queryKey: ['callingStatus'] });
            break;
          }
          case 'call.outgoing':
            void queryClient.invalidateQueries({ queryKey: ['callingStatus'] });
            void queryClient.invalidateQueries({ queryKey: ['callHistory'] });
            break;
          case 'call.answered':
            setIncomingCall((prev) =>
              prev ? { ...prev, state: 'answered', answeredAt: new Date().toISOString() } : prev,
            );
            void queryClient.invalidateQueries({ queryKey: ['callingStatus'] });
            break;
          case 'call.ended':
          case 'call.failed':
            setIncomingCall(null);
            void queryClient.invalidateQueries({ queryKey: ['callingStatus'] });
            void queryClient.invalidateQueries({ queryKey: ['callHistory'] });
            break;
          case 'call.command.updated':
          case 'gateway.status':
            void queryClient.invalidateQueries({ queryKey: ['callingStatus'] });
            void queryClient.invalidateQueries({ queryKey: ['callHistory'] });
            break;
          case 'gateway.error':
            pushToast({
              tone: 'error',
              title: 'Gateway error',
              detail: typeof payload.message === 'string' ? payload.message : 'Check SIM gateway status.',
            });
            void queryClient.invalidateQueries({ queryKey: ['callingStatus'] });
            break;
          case 'usage.updated': {
            if (Array.isArray(payload.devices)) {
              setLiveUsageRecords(payload.devices as DeviceUsageRecord[]);
            } else if (typeof payload.deviceId === 'string') {
              const record: DeviceUsageRecord = {
                deviceId: payload.deviceId,
                deviceName: String(payload.deviceName || payload.deviceId),
                uploadBytes: Number(payload.uploadBytes || 0),
                downloadBytes: Number(payload.downloadBytes || 0),
                periodStart:
                  typeof payload.periodStart === 'string'
                    ? payload.periodStart
                    : new Date().toISOString(),
                periodEnd:
                  typeof payload.periodEnd === 'string'
                    ? payload.periodEnd
                    : new Date().toISOString(),
                lastUpdated: new Date().toISOString(),
              };
              setLiveUsageRecords((prev) => {
                const idx = prev.findIndex((item) => item.deviceId === record.deviceId);
                if (idx === -1) return [...prev, record];
                const next = [...prev];
                next[idx] = record;
                return next;
              });
            }
            void queryClient.invalidateQueries({ queryKey: ['networkStatus'] });
            break;
          }
          case 'security.alert':
            pushToast({
              tone: 'warning',
              title: 'Security alert',
              detail:
                typeof payload.message === 'string'
                  ? payload.message
                  : 'Inspect the Security Center audit log.',
            });
            void queryClient.invalidateQueries({ queryKey: ['audit'] });
            break;
        }
      });
    }

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [apiBaseUrl, authToken, demoMode, reconnectNonce, appendLiveEvent, pushToast, queryClient]);

  useEffect(() => {
    if (demoMode) {
      setLiveUsageRecords(getDemoUsageRecords());
    }
  }, [demoMode, demoFlags.usageMeasurementsAvailable]);

  const reconnectSocket = useCallback(() => {
    setReconnectNonce((n) => n + 1);
  }, []);

  const clearEvents = useCallback(() => {
    setLiveEvents([]);
  }, []);

  const dismissIncomingCall = useCallback(() => {
    setIncomingCall(null);
  }, []);

  const simulateDemoIncomingCall = useCallback(() => {
    if (!demoMode) return;
    const call: ActiveCallState = {
      callId: `demo-call-${Date.now().toString(36)}`,
      number: '+91 98201 44190',
      contactName: 'Rohan Sharma (Demo)',
      gatewayId: 'dev-pixel-gw01',
      gatewayName: 'Pixel 9 Pro (SIM Gateway)',
      direction: 'incoming',
      state: 'ringing',
      startedAt: new Date().toISOString(),
    };
    setIncomingCall(call);
    appendLiveEvent('call.incoming', {
      callId: call.callId,
      number: call.number,
      contactName: call.contactName,
      gatewayId: call.gatewayId,
      demo: true,
    });
  }, [appendLiveEvent, demoMode]);

  const simulateDemoCallAnswer = useCallback(() => {
    if (!demoMode || !incomingCall) return;
    setIncomingCall({
      ...incomingCall,
      state: 'answered',
      answeredAt: new Date().toISOString(),
    });
    appendLiveEvent('call.answered', {
      callId: incomingCall.callId,
      number: incomingCall.number,
      demo: true,
    });
  }, [appendLiveEvent, demoMode, incomingCall]);

  const simulateDemoCallEnd = useCallback(() => {
    if (!demoMode || !incomingCall) return;
    appendLiveEvent('call.ended', {
      callId: incomingCall.callId,
      number: incomingCall.number,
      demo: true,
    });
    setIncomingCall(null);
  }, [appendLiveEvent, demoMode, incomingCall]);

  const value = useMemo<RealtimeContextValue>(
    () => ({
      socketState,
      socketError,
      lastServerReadyAt,
      liveEvents,
      incomingCall,
      liveUsageRecords,
      reconnectSocket,
      clearEvents,
      dismissIncomingCall,
      simulateDemoIncomingCall,
      simulateDemoCallAnswer,
      simulateDemoCallEnd,
    }),
    [
      socketState,
      socketError,
      lastServerReadyAt,
      liveEvents,
      incomingCall,
      liveUsageRecords,
      reconnectSocket,
      clearEvents,
      dismissIncomingCall,
      simulateDemoIncomingCall,
      simulateDemoCallAnswer,
      simulateDemoCallEnd,
    ],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error('useRealtime must be used inside RealtimeProvider');
  }
  return ctx;
}
