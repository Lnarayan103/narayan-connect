import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  clearAuthToken,
  configureApiClient,
  DEFAULT_API_BASE_URL,
  enrollOwnerSession,
  hasOwnerRefreshSession,
  restoreOwnerSession,
  revokeOwnerSession,
  setAuthToken as setClientAuthToken,
} from '../lib/api';
import {
  type DemoSimulationFlags,
  getDemoFlags,
  resetDemoStore,
  setDemoFlags,
  subscribeDemoStore,
} from '../lib/demoStore';

export type ThemeMode = 'dark' | 'light';

export interface StartupPreferences {
  launchAtLogin: boolean;
  startMinimizedToTray: boolean;
  autoReconnectDaemon: boolean;
  confirmBeforeRevoke: boolean;
}

export interface ToastNotice {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
}

interface AppConfigContextValue {
  apiBaseUrl: string;
  setApiBaseUrl: (url: string) => void;
  authToken: string;
  setAuthToken: (token: string) => void;
  clearToken: () => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  demoMode: boolean;
  setDemoMode: (enabled: boolean) => void;
  demoFlags: DemoSimulationFlags;
  updateDemoFlags: (partial: Partial<DemoSimulationFlags>) => void;
  resetDemo: () => void;
  startupPrefs: StartupPreferences;
  updateStartupPrefs: (partial: Partial<StartupPreferences>) => void;
  toasts: ToastNotice[];
  pushToast: (notice: Omit<ToastNotice, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const THEME_PREF_KEY = 'narayan_connect_ui_theme';
const API_URL_PREF_KEY = 'narayan_connect_api_base_url';
const STARTUP_PREF_KEY = 'narayan_connect_startup_prefs';
const AUTH_TOKEN_PREF_KEY = 'narayan_connect_owner_token';

const DEFAULT_STARTUP_PREFS: StartupPreferences = {
  launchAtLogin: false,
  startMinimizedToTray: true,
  autoReconnectDaemon: true,
  confirmBeforeRevoke: true,
};

function readNonSecretPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeNonSecretPref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

function readRememberedToken(): string {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_PREF_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeRememberedToken(token: string): void {
  try {
    if (token) window.localStorage.setItem(AUTH_TOKEN_PREF_KEY, token);
    else window.localStorage.removeItem(AUTH_TOKEN_PREF_KEY);
  } catch {
    // Storage may be disabled by browser policy.
  }
}

const AppConfigContext = createContext<AppConfigContextValue | null>(null);

export function AppConfigProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();

  const [apiBaseUrl, setApiBaseUrlState] = useState<string>(() => {
    const saved = readNonSecretPref(API_URL_PREF_KEY)?.trim().replace(/\/+$/, '');
    // Migrate the previous local-daemon default to the hosted API endpoint.
    const initialUrl = !saved || saved === 'http://127.0.0.1:8765/api/v1' || saved === 'http://localhost:8765/api/v1'
      ? DEFAULT_API_BASE_URL
      : saved;
    if (initialUrl !== saved) writeNonSecretPref(API_URL_PREF_KEY, initialUrl);
    configureApiClient({ baseUrl: initialUrl, demoMode: false });
    return initialUrl;
  });

  // Remember the Owner token on this browser profile so reloads do not log the dashboard out.
  const [authToken, setAuthTokenState] = useState<string>(() => {
    const savedToken = readRememberedToken();
    setClientAuthToken(savedToken);
    return savedToken;
  });

  // Restore the rotating Owner session on every dashboard start. Existing valid access tokens
  // are upgraded once so the user does not need to paste a new token on each restart.
  useEffect(() => {
    let active = true;
    const onTokenUpdated = (event: Event) => {
      const token = (event as CustomEvent<{ token?: string }>).detail?.token ?? '';
      if (!active || !token) return;
      setAuthTokenState(token);
      writeRememberedToken(token);
      setClientAuthToken(token);
    };
    window.addEventListener('narayan-auth-token-updated', onTokenUpdated);
    if (hasOwnerRefreshSession()) {
      void restoreOwnerSession().then((token) => {
        if (active && token) {
          setAuthTokenState(token);
          writeRememberedToken(token);
        }
      });
    } else if (authToken) {
      void enrollOwnerSession().catch(() => {
        // A valid current Owner access token can be upgraded later from Settings.
      });
    }
    return () => {
      active = false;
      window.removeEventListener('narayan-auth-token-updated', onTokenUpdated);
    };
    // Run once per browser profile startup; refresh-token rotation is managed by api.ts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = readNonSecretPref(THEME_PREF_KEY);
    return saved === 'light' ? 'light' : 'dark';
  });

  // Demo mode is always OFF by default so real backend state is never hidden.
  const [demoMode, setDemoModeState] = useState<boolean>(false);
  const [demoFlags, setDemoFlagsState] = useState<DemoSimulationFlags>(() => getDemoFlags());

  const [startupPrefs, setStartupPrefsState] = useState<StartupPreferences>(() => {
    const raw = readNonSecretPref(STARTUP_PREF_KEY);
    if (!raw) return DEFAULT_STARTUP_PREFS;
    try {
      return { ...DEFAULT_STARTUP_PREFS, ...JSON.parse(raw) };
    } catch {
      return DEFAULT_STARTUP_PREFS;
    }
  });

  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    writeNonSecretPref(THEME_PREF_KEY, theme);
  }, [theme]);

  useEffect(() => {
    configureApiClient({ baseUrl: apiBaseUrl, demoMode });
  }, [apiBaseUrl, demoMode]);

  useEffect(() => {
    return subscribeDemoStore(() => {
      setDemoFlagsState(getDemoFlags());
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((notice: Omit<ToastNotice, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...notice, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const setApiBaseUrl = useCallback(
    (url: string) => {
      const cleaned = url.trim().replace(/\/+$/, '') || DEFAULT_API_BASE_URL;
      setApiBaseUrlState(cleaned);
      writeNonSecretPref(API_URL_PREF_KEY, cleaned);
      configureApiClient({ baseUrl: cleaned });
      void queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const setAuthToken = useCallback(
    (token: string) => {
      const cleaned = token.trim();
      setAuthTokenState(cleaned);
      setClientAuthToken(cleaned);
      writeRememberedToken(cleaned);
      void queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const clearToken = useCallback(() => {
    void revokeOwnerSession();
    setAuthTokenState('');
    clearAuthToken();
    writeRememberedToken('');
    void queryClient.invalidateQueries();
  }, [queryClient]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setDemoMode = useCallback(
    (enabled: boolean) => {
      setDemoModeState(enabled);
      configureApiClient({ demoMode: enabled });
      void queryClient.invalidateQueries();
      pushToast({
        tone: enabled ? 'warning' : 'info',
        title: enabled ? 'Demo mode enabled' : 'Returned to live backend mode',
        detail: enabled
          ? 'Showing simulated data. Disable Demo mode to query the configured API.'
          : `Live requests now target ${apiBaseUrl}.`,
      });
    },
    [apiBaseUrl, pushToast, queryClient],
  );

  const updateDemoFlags = useCallback(
    (partial: Partial<DemoSimulationFlags>) => {
      setDemoFlags(partial);
      setDemoFlagsState(getDemoFlags());
      void queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const resetDemo = useCallback(() => {
    resetDemoStore();
    setDemoFlagsState(getDemoFlags());
    void queryClient.invalidateQueries();
  }, [queryClient]);

  const updateStartupPrefs = useCallback((partial: Partial<StartupPreferences>) => {
    setStartupPrefsState((prev) => {
      const next = { ...prev, ...partial };
      writeNonSecretPref(STARTUP_PREF_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const value = useMemo<AppConfigContextValue>(
    () => ({
      apiBaseUrl,
      setApiBaseUrl,
      authToken,
      setAuthToken,
      clearToken,
      theme,
      setTheme,
      toggleTheme,
      demoMode,
      setDemoMode,
      demoFlags,
      updateDemoFlags,
      resetDemo,
      startupPrefs,
      updateStartupPrefs,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      apiBaseUrl,
      setApiBaseUrl,
      authToken,
      setAuthToken,
      clearToken,
      theme,
      setTheme,
      toggleTheme,
      demoMode,
      setDemoMode,
      demoFlags,
      updateDemoFlags,
      resetDemo,
      startupPrefs,
      updateStartupPrefs,
      toasts,
      pushToast,
      dismissToast,
    ],
  );

  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}

export function useAppConfig(): AppConfigContextValue {
  const ctx = useContext(AppConfigContext);
  if (!ctx) {
    throw new Error('useAppConfig must be used inside AppConfigProvider');
  }
  return ctx;
}
