import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Cloud,
  LayoutDashboard,
  KeyRound,
  Menu,
  MessageSquare,
  Moon,
  Network,
  PhoneCall,
  Plus,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  Workflow,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAppConfig } from '../context/AppConfigContext';
import { useRealtime } from '../context/RealtimeContext';
import { StatusText } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  section: 'core' | 'modules' | 'system';
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, section: 'core' },
  { to: '/calling', label: 'SIM & Calling', icon: PhoneCall, section: 'core' },
  { to: '/network', label: 'Network Manager', icon: Network, section: 'core' },
  { to: '/devices', label: 'Connected Devices', icon: Smartphone, section: 'core' },
  { to: '/accounts', label: 'Login Accounts', icon: KeyRound, section: 'core' },
  { to: '/data-usage', label: 'Data Usage', icon: BarChart3, section: 'core' },
  { to: '/private-cloud', label: 'Private Cloud', icon: Cloud, section: 'modules' },
  { to: '/messaging', label: 'Messaging', icon: MessageSquare, section: 'modules' },
  { to: '/automation', label: 'Automation', icon: Workflow, section: 'modules' },
  { to: '/security', label: 'Security Center', icon: ShieldCheck, section: 'system' },
  { to: '/settings', label: 'Settings', icon: Settings, section: 'system' },
];

function BrandMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="5"
        className="fill-blue-600/15 stroke-blue-500"
        strokeWidth="1.5"
      />
      <path
        d="M7.5 16.5V7.5L16.5 16.5V7.5"
        className="stroke-blue-500 dark:stroke-blue-400"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16.5" cy="7.5" r="1.5" className="fill-teal-500 dark:fill-teal-400" />
    </svg>
  );
}

export function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const {
    theme,
    toggleTheme,
    demoMode,
    setDemoMode,
    demoFlags,
    updateDemoFlags,
    toasts,
    dismissToast,
  } = useAppConfig();

  const { socketState, simulateDemoIncomingCall } = useRealtime();

  const healthQuery = useQuery({
    queryKey: ['health', demoMode],
    queryFn: () => api.getHealth(),
    retry: false,
    refetchInterval: demoMode ? false : 30_000,
  });

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to),
    ) ?? NAV_ITEMS[0];

  const backendStatus = demoMode
    ? { tone: 'warn' as const, label: 'Demo mode' }
    : healthQuery.isLoading
      ? { tone: 'muted' as const, label: 'Checking daemon…' }
      : healthQuery.isSuccess
        ? {
            tone: 'ok' as const,
            label: socketState === 'connected' ? 'Daemon connected' : 'REST connected',
          }
        : { tone: 'error' as const, label: 'Daemon offline' };

  const renderNavSection = (section: NavItem['section'], label: string) => {
    const items = NAV_ITEMS.filter((i) => i.section === section);
    return (
      <div className="space-y-0.5">
        <p className="px-3 pb-1.5 pt-3 text-[11px] font-medium text-zinc-500 dark:text-zinc-500">
          {label}
        </p>
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileNavOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-600/12 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                    : 'text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0 opacity-85" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#F0F2F5] dark:bg-[#12151B]">
      <div className="flex flex-col overflow-y-auto px-3 py-4">
        <div className="flex items-center justify-between px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              navigate('/');
              setMobileNavOpen(false);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <BrandMark />
            <span className="font-display text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
              Narayan Connect
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="mt-1 space-y-2">
          {renderNavSection('core', 'Core OS')}
          {renderNavSection('modules', 'Workspace Modules')}
          {renderNavSection('system', 'System')}
        </nav>
      </div>

      <div className="border-t border-zinc-200 p-3 dark:border-zinc-800/90">
        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-md px-2.5 py-2 text-xs">
            <label
              htmlFor="demo-mode-switch"
              className="cursor-pointer font-medium text-zinc-700 dark:text-zinc-300"
            >
              Demo mode
            </label>
            <button
              id="demo-mode-switch"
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

          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800/80"
          >
            <span>{theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}</span>
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-zinc-600" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F7F9] text-zinc-900 dark:bg-[#0F1115] dark:text-zinc-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-62 shrink-0 border-r border-zinc-200 dark:border-zinc-800/90 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-64 max-w-[80vw] border-r border-zinc-200 dark:border-zinc-800">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-zinc-200 bg-white/95 px-4 backdrop-blur-sm dark:border-zinc-800/90 dark:bg-[#12151B]/95 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="rounded-md p-2 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-zinc-500 dark:text-zinc-400 sm:inline whitespace-nowrap">
                Narayan Connect
              </span>
              <span className="hidden text-zinc-400 dark:text-zinc-600 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                {currentNav.label}
              </span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="hidden items-center gap-2 rounded-md px-2 py-1 text-xs transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800/80 sm:inline-flex"
              title="Inspect backend connection settings"
            >
              <StatusText tone={backendStatus.tone} label={backendStatus.label} showDot />
            </button>

            <button
              type="button"
              onClick={() => navigate('/devices?pair=1')}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Pair Device
            </button>
          </div>
        </header>

        {/* Explicit, visually-labelled Demo Mode bar — only rendered when Demo mode is switched ON */}
        {demoMode ? (
          <div className="border-b border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200 sm:px-6">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="font-semibold">Demo mode active</span>
                <span aria-hidden="true">·</span>
                <span>
                  Simulated local OS data is displayed. Real backend requests are paused.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={demoFlags.telephonyAvailable}
                    onChange={(e) => updateDemoFlags({ telephonyAvailable: e.target.checked })}
                    className="h-3.5 w-3.5 rounded border-amber-600 accent-blue-600"
                  />
                  <span>Telephony adapter ready</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={demoFlags.networkControlsImplemented}
                    onChange={(e) =>
                      updateDemoFlags({ networkControlsImplemented: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded border-amber-600 accent-blue-600"
                  />
                  <span>Hotspot controls ready</span>
                </label>
                <button
                  type="button"
                  onClick={simulateDemoIncomingCall}
                  className="rounded border border-amber-600/40 px-2.5 py-1 font-medium transition-colors hover:bg-amber-500/15 whitespace-nowrap"
                >
                  Trigger incoming call
                </button>
                <button
                  type="button"
                  onClick={() => setDemoMode(false)}
                  className="font-semibold underline underline-offset-2 hover:opacity-80 whitespace-nowrap"
                >
                  Exit Demo mode
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>

      {/* Live Toast Stack */}
      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2"
        >
          {toasts.map((toast) => {
            const borderTone =
              toast.tone === 'error'
                ? 'border-red-500/40'
                : toast.tone === 'warning'
                  ? 'border-amber-500/40'
                  : toast.tone === 'success'
                    ? 'border-emerald-500/40'
                    : 'border-blue-500/40';
            return (
              <div
                key={toast.id}
                className={`flex items-start justify-between gap-3 rounded-lg border bg-white p-3.5 shadow-lg dark:bg-[#191D25] ${borderTone}`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {toast.title}
                  </p>
                  {toast.detail ? (
                    <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">{toast.detail}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
