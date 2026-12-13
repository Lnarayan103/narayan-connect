import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Moon,
  RefreshCw,
  RotateCcw,
  Sun,
  Terminal,
} from 'lucide-react';
import { api, DEFAULT_API_BASE_URL, enrollOwnerSession, getBackendOrigin } from '../lib/api';
import { formatDateTime, formatUptime } from '../lib/format';
import { useAppConfig } from '../context/AppConfigContext';
import { useRealtime } from '../context/RealtimeContext';
import {
  InlineBanner,
  PageHeader,
  StatusText,
  Surface,
  SurfaceHeader,
} from '../components/ui';
import { ApiError, type HealthResponse } from '../types/api';

const APP_VERSION = '0.1.0';

export function SettingsPage() {
  const {
    apiBaseUrl,
    setApiBaseUrl,
    authToken,
    setAuthToken,
    clearToken,
    theme,
    setTheme,
    demoMode,
    setDemoMode,
    resetDemo,
    startupPrefs,
    updateStartupPrefs,
    pushToast,
  } = useAppConfig();

  const { socketState, socketError, lastServerReadyAt, liveEvents, reconnectSocket, clearEvents } =
    useRealtime();

  const [urlInput, setUrlInput] = useState(apiBaseUrl);
  const [tokenInput, setTokenInput] = useState(authToken);
  const [showToken, setShowToken] = useState(false);

  useEffect(() => {
    setUrlInput(apiBaseUrl);
  }, [apiBaseUrl]);

  useEffect(() => {
    setTokenInput(authToken);
  }, [authToken]);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    message: string;
    health?: HealthResponse;
  } | null>(null);

  const [copiedDiag, setCopiedDiag] = useState(false);

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setApiBaseUrl(urlInput);
    pushToast({
      tone: 'success',
      title: 'Backend URL updated',
      detail: `Active API endpoint set to ${urlInput.trim() || DEFAULT_API_BASE_URL}`,
    });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    const target = urlInput.trim().replace(/\/+$/, '') || DEFAULT_API_BASE_URL;
    const start = performance.now();
    try {
      const health = await api.getHealth(target);
      setTestResult({
        ok: true,
        latencyMs: Math.round(performance.now() - start),
        message: `Connected to ${health.service || 'Narayan Connect daemon'} (status: ${health.status})`,
        health,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? `${err.message}${err.status ? ` (HTTP ${err.status})` : ''}`
          : err instanceof Error
            ? err.message
            : 'Connection test failed.';
      setTestResult({
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        message: msg,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleApplyToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthToken(tokenInput);
    try {
      await enrollOwnerSession();
      pushToast({
        tone: 'success',
        title: 'Owner session saved on this PC',
        detail: 'Automatic renewal is enabled for up to 90 days at a time. You will not need to paste a token on each restart.',
      });
    } catch (error) {
      pushToast({
        tone: 'error',
        title: 'Automatic renewal could not be enabled',
        detail: error instanceof Error ? error.message : 'Verify the Owner token and try again.',
      });
    }
  };

  const copyDiagnostics = async () => {
    const payload = {
      app: 'Narayan Connect Frontend',
      appVersion: APP_VERSION,
      apiBaseUrl,
      socketOrigin: getBackendOrigin(apiBaseUrl),
      socketState,
      socketError,
      lastServerReadyAt,
      demoMode,
      tokenLoadedInMemory: Boolean(authToken),
      theme,
      recentEvents: liveEvents.slice(0, 10),
      capturedAt: new Date().toISOString(),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedDiag(true);
      window.setTimeout(() => setCopiedDiag(false), 1800);
    } catch {
      pushToast({ tone: 'info', title: 'Clipboard unavailable in this browser context' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Configure the Narayan Connect API URL, Owner dashboard token, appearance, desktop startup preferences, and diagnostics."
      />

      {/* Backend URL & Connection Test */}
      <Surface>
        <SurfaceHeader
          title="Backend Connection"
          subtitle="Defaults to https://api.sntrades.in/api/v1 (VITE_API_BASE_URL)"
        />
        <form onSubmit={handleSaveUrl} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="backend-url-input"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              API Base URL
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input
                id="backend-url-input"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={DEFAULT_API_BASE_URL}
                className="flex-1 rounded-md border border-zinc-300 bg-white px-3.5 py-2 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100"
              />
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
              >
                Save URL
              </button>
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTestConnection()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {testing ? 'Testing…' : 'Test Connection'}
              </button>
            </div>
            <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              Socket.IO connects to origin{' '}
              <span className="font-mono text-zinc-700 dark:text-zinc-300">
                {getBackendOrigin(urlInput)}
              </span>
              .
            </p>
          </div>

          {testResult ? (
            <InlineBanner
              tone={testResult.ok ? 'success' : 'error'}
              title={
                testResult.ok
                  ? `Connection succeeded (${testResult.latencyMs} ms)`
                  : `Connection failed (${testResult.latencyMs} ms)`
              }
              detail={
                testResult.health?.uptimeSeconds != null
                  ? `${testResult.message} · Uptime ${formatUptime(testResult.health.uptimeSeconds)}`
                  : testResult.message
              }
            />
          ) : null}
        </form>
      </Surface>

      {/* In-Memory Auth Token */}
      <Surface>
        <SurfaceHeader
          title="Session Authentication Token"
          subtitle="Owner-only bearer token for the PC dashboard; Android Master/Client passwords do not authenticate this dashboard"
        />
        <form onSubmit={handleApplyToken} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="bearer-token-input"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Owner Dashboard Token
            </label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <KeyRound
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                  aria-hidden="true"
                />
                <input
                  id="bearer-token-input"
                  type={showToken ? 'text' : 'password'}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste the Owner device bearer token"
                  autoComplete="off"
                  className="w-full rounded-md border border-zinc-300 bg-white py-2 pl-9 pr-9 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
              >
                Apply Token
              </button>
              <button
                type="button"
                disabled={!authToken && !tokenInput}
                onClick={() => {
                  setTokenInput('');
                  clearToken();
                  pushToast({ tone: 'info', title: 'Owner session revoked on this PC' });
                }}
                className="rounded-md border border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                Clear
              </button>
            </div>
            <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              The Owner access token is remembered in this Windows browser profile. Applying it also creates a rotating 90-day session so the dashboard can renew authentication after restarts. Anyone who can use this signed-in Windows/browser profile may access the dashboard; keep your Windows account password protected and use Clear to revoke this PC session. Master and Client passwords are only for Android apps.
            </p>
          </div>
        </form>
      </Surface>

      {/* Appearance & Startup Preferences */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Surface>
          <SurfaceHeader
            title="Appearance & Demo Mode"
            subtitle="Theme defaults to restrained dark charcoal"
          />
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
            <div className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Color Theme</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Choose between charcoal dark mode and crisp light mode.
                </p>
              </div>
              <div className="inline-flex rounded-md border border-zinc-200 p-0.5 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    theme === 'dark'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  Dark
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    theme === 'light'
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  Light
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">Demo Mode</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Explicitly simulate local OS responses when no backend daemon is running.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {demoMode ? (
                  <button
                    type="button"
                    onClick={resetDemo}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Demo
                  </button>
                ) : null}
                <button
                  type="button"
                  role="switch"
                  aria-checked={demoMode}
                  onClick={() => setDemoMode(!demoMode)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    demoMode ? 'bg-amber-500' : 'bg-zinc-300 dark:bg-zinc-700'
                  }`}
                >
                  <span className="sr-only">Toggle Demo mode</span>
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      demoMode ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </Surface>

        <Surface>
          <SurfaceHeader
            title="Desktop Startup Preferences"
            subtitle="UI preferences for Windows desktop host wrapper (planned OS integration)"
          />
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {(
              [
                {
                  key: 'launchAtLogin',
                  title: 'Launch Narayan Connect at Windows sign-in',
                  desc: 'Starts the console automatically when your workstation boots.',
                },
                {
                  key: 'startMinimizedToTray',
                  title: 'Start minimized to system tray',
                  desc: 'Keep the console tucked in the notification area until opened.',
                },
                {
                  key: 'autoReconnectDaemon',
                  title: 'Auto-reconnect Socket.IO stream',
                  desc: 'Retry connecting to the local daemon when it restarts.',
                },
                {
                  key: 'confirmBeforeRevoke',
                  title: 'Require confirmation before revoking devices',
                  desc: 'Prompt before invalidating device tokens.',
                },
              ] as const
            ).map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 px-5 py-3.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={startupPrefs[item.key]}
                  onClick={() => updateStartupPrefs({ [item.key]: !startupPrefs[item.key] })}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    startupPrefs[item.key] ? 'bg-blue-600' : 'bg-zinc-300 dark:bg-zinc-700'
                  }`}
                >
                  <span className="sr-only">{item.title}</span>
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      startupPrefs[item.key] ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>
        </Surface>
      </div>

      {/* App Version & Diagnostics */}
      <Surface>
        <SurfaceHeader
          title="App Version & Diagnostics"
          subtitle="Frontend build metadata and live Socket.IO event stream inspector"
          action={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={reconnectSocket}
                disabled={demoMode}
                className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                Reconnect Socket
              </button>
              <button
                type="button"
                onClick={() => void copyDiagnostics()}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                {copiedDiag ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    Copied JSON
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Diagnostics
                  </>
                )}
              </button>
            </div>
          }
        />
        <div className="grid grid-cols-1 divide-y divide-zinc-200 border-b border-zinc-200 dark:divide-zinc-800/80 dark:border-zinc-800/80 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Frontend Version</p>
            <p className="mt-1 font-mono text-sm font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
              v{APP_VERSION}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Socket.IO State</p>
            <div className="mt-1.5">
              <StatusText
                tone={
                  socketState === 'connected'
                    ? 'ok'
                    : socketState === 'error'
                      ? 'error'
                      : socketState === 'demo'
                        ? 'warn'
                        : 'muted'
                }
                label={socketState}
                showDot={socketState === 'connected'}
              />
            </div>
          </div>
          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Last server.ready</p>
            <p className="mt-1 font-mono text-xs text-zinc-700 dark:text-zinc-300 tabular-nums">
              {lastServerReadyAt ? formatDateTime(lastServerReadyAt) : 'Not received'}
            </p>
          </div>
          <div className="p-4">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Captured Live Events</p>
            <p className="mt-1 font-mono text-sm font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
              {liveEvents.length}
            </p>
          </div>
        </div>

        {socketError && !demoMode ? (
          <div className="border-b border-zinc-200 px-5 py-3 text-xs text-amber-700 dark:border-zinc-800/80 dark:text-amber-300">
            Socket.IO error: {socketError}
          </div>
        ) : null}

        <div className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              Recent Socket.IO Event Buffer
            </div>
            {liveEvents.length > 0 ? (
              <button
                type="button"
                onClick={clearEvents}
                className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              >
                Clear log
              </button>
            ) : null}
          </div>

          {liveEvents.length === 0 ? (
            <p className="rounded-md border border-zinc-200 bg-zinc-50 px-4 py-6 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-[#0F1115] dark:text-zinc-400">
              No Socket.IO events received during this session yet.
            </p>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-md border border-zinc-200 bg-zinc-50 font-mono text-xs dark:border-zinc-800 dark:bg-[#0F1115]">
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {liveEvents.map((evt) => (
                  <div
                    key={evt.id}
                    className="flex items-start justify-between gap-4 px-3.5 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        {evt.event}
                      </span>
                      <span className="ml-2 text-zinc-700 dark:text-zinc-300">{evt.summary}</span>
                    </div>
                    <span className="shrink-0 text-zinc-500 tabular-nums">
                      {formatDateTime(evt.receivedAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Surface>
    </div>
  );
}
