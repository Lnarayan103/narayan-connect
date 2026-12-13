import React, { useEffect } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, RefreshCw, WifiOff, X } from 'lucide-react';
import { ApiError } from '../types/api';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-zinc-200 pb-5 dark:border-zinc-800/90 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          {title}
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{description}</p>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>
      ) : null}
    </div>
  );
}

export function Surface({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-lg border border-zinc-200 bg-white dark:border-zinc-800/90 dark:bg-[#15181E] ${className}`}
    >
      {children}
    </section>
  );
}

export function SurfaceHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800/90">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>
        {subtitle ? (
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{subtitle}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export type StatusTone = 'ok' | 'warn' | 'error' | 'muted' | 'info';

const STATUS_DOT_STYLES: Record<StatusTone, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  error: 'bg-red-500',
  info: 'bg-blue-500',
  muted: 'bg-zinc-400 dark:bg-zinc-500',
};

const STATUS_TEXT_STYLES: Record<StatusTone, string> = {
  ok: 'text-emerald-700 dark:text-emerald-400',
  warn: 'text-amber-700 dark:text-amber-400',
  error: 'text-red-700 dark:text-red-400',
  info: 'text-blue-700 dark:text-blue-400',
  muted: 'text-zinc-600 dark:text-zinc-400',
};

export function StatusText({
  tone,
  label,
  showDot = false,
  className = '',
}: {
  tone: StatusTone;
  label: string;
  showDot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap ${STATUS_TEXT_STYLES[tone]} ${className}`}
    >
      {showDot ? (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT_STYLES[tone]}`}
        />
      ) : null}
      <span>{label}</span>
    </span>
  );
}

export function ErrorNotice({
  error,
  title,
  onRetry,
  className = '',
}: {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  className?: string;
}) {
  const apiErr = error instanceof ApiError ? error : null;
  const isOffline = apiErr?.isNetworkError;
  const isNotImpl = apiErr?.isNotImplemented;
  const isAuth = apiErr?.isUnauthorized || apiErr?.isForbidden;

  const heading =
    title ||
    (isOffline
      ? 'Local backend unreachable'
      : isNotImpl
        ? 'Integration not implemented yet'
        : apiErr?.isUnauthorized
          ? 'Authentication required (HTTP 401)'
          : apiErr?.isForbidden
            ? 'Permission denied (HTTP 403)'
            : apiErr?.isConflict
              ? 'State conflict (HTTP 409)'
              : 'Request failed');

  const detail =
    apiErr?.message ||
    (error instanceof Error ? error.message : 'An unexpected error occurred while contacting the backend.');

  const Icon = isOffline
    ? WifiOff
    : isNotImpl
      ? Info
      : isAuth || apiErr?.isConflict
        ? AlertTriangle
        : AlertCircle;

  const containerStyle = isNotImpl
    ? 'border-zinc-300 bg-zinc-50 text-zinc-800 dark:border-zinc-700 dark:bg-[#191D24] dark:text-zinc-200'
    : isOffline || isAuth || apiErr?.isConflict
      ? 'border-amber-500/35 bg-amber-500/8 text-amber-900 dark:text-amber-200'
      : 'border-red-500/35 bg-red-500/8 text-red-900 dark:text-red-200';

  return (
    <div
      role="alert"
      className={`flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-start sm:justify-between ${containerStyle} ${className}`}
    >
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-medium">{heading}</p>
          <p className="mt-0.5 text-xs opacity-90">{detail}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md border border-current/25 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5 whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function InlineBanner({
  tone,
  title,
  detail,
  action,
  className = '',
}: {
  tone: 'info' | 'warning' | 'error' | 'success';
  title: string;
  detail?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  const styles = {
    info: 'border-blue-500/30 bg-blue-500/8 text-blue-900 dark:text-blue-200',
    warning: 'border-amber-500/35 bg-amber-500/8 text-amber-900 dark:text-amber-200',
    error: 'border-red-500/35 bg-red-500/8 text-red-900 dark:text-red-200',
    success: 'border-emerald-500/35 bg-emerald-500/8 text-emerald-900 dark:text-emerald-200',
  }[tone];

  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'error'
        ? AlertCircle
        : tone === 'warning'
          ? AlertTriangle
          : Info;

  return (
    <div
      className={`flex flex-col gap-3 rounded-lg border px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${styles} ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-medium">{title}</p>
          {detail ? <p className="mt-0.5 text-xs opacity-90">{detail}</p> : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-[#1B1F27] dark:text-zinc-400">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-44 rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-2.5 w-64 rounded bg-zinc-100 dark:bg-zinc-800/60" />
          </div>
          <div className="h-3.5 w-20 rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>
      ))}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-[#15181E]">
        <div className="flex items-start justify-between gap-4">
          <h2
            id="confirm-dialog-title"
            className="text-base font-semibold text-zinc-900 dark:text-zinc-100"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
            className="rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
          {description}
        </p>
        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-md border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-md px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
