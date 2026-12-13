import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, RefreshCw, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatDateTime } from '../lib/format';
import { useAppConfig } from '../context/AppConfigContext';
import { useRealtime } from '../context/RealtimeContext';
import {
  EmptyState,
  PageHeader,
  Surface,
  SurfaceHeader,
} from '../components/ui';

type DateRange = 'today' | '7d' | '30d' | 'all';

const RANGE_LABELS: Record<DateRange, string> = {
  today: 'Today',
  '7d': '7 Days',
  '30d': '30 Days',
  all: 'All Time',
};

export function DataUsagePage() {
  const { demoMode } = useAppConfig();
  const { liveUsageRecords } = useRealtime();
  const [range, setRange] = useState<DateRange>('today');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('all');

  const networkStatusQuery = useQuery({
    queryKey: ['networkStatus', demoMode],
    queryFn: () => api.getNetworkStatus(),
    retry: false,
  });

  const filteredRecords = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === 'today'
        ? now - 24 * 3600 * 1000
        : range === '7d'
          ? now - 7 * 24 * 3600 * 1000
          : range === '30d'
            ? now - 30 * 24 * 3600 * 1000
            : 0;

    return liveUsageRecords.filter((rec) => {
      if (selectedDeviceId !== 'all' && rec.deviceId !== selectedDeviceId) return false;
      const updated = Date.parse(rec.lastUpdated);
      if (cutoff > 0 && !Number.isNaN(updated) && updated < cutoff) return false;
      return true;
    });
  }, [liveUsageRecords, range, selectedDeviceId]);

  const totals = useMemo(() => {
    const upload = filteredRecords.reduce((acc, r) => acc + r.uploadBytes, 0);
    const download = filteredRecords.reduce((acc, r) => acc + r.downloadBytes, 0);
    return { upload, download, combined: upload + download };
  }, [filteredRecords]);

  const hostThroughput = networkStatusQuery.data?.throughput;
  const hasAnyData = filteredRecords.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Usage"
        description="Per-device upload and download totals reported by the local daemon and live usage.updated Socket.IO events."
        actions={
          <button
            type="button"
            onClick={() => void networkStatusQuery.refetch()}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-[#191D25] dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        }
      />

      {/* Date Range & Device Filter Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Date range filter"
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-[#15181E]"
        >
          {(['today', '7d', '30d', 'all'] as DateRange[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={range === key}
              onClick={() => setRange(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                range === key
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              {RANGE_LABELS[key]}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter usage by device"
          value={selectedDeviceId}
          onChange={(e) => setSelectedDeviceId(e.target.value)}
          className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-[#15181E] dark:text-zinc-200"
        >
          <option value="all">All Devices</option>
          {liveUsageRecords.map((rec) => (
            <option key={rec.deviceId} value={rec.deviceId}>
              {rec.deviceName}
            </option>
          ))}
        </select>
      </div>

      {/* Summary Strip */}
      <Surface>
        <div className="grid grid-cols-1 divide-y divide-zinc-200 dark:divide-zinc-800/90 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>Total Download ({RANGE_LABELS[range]})</span>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {hasAnyData
                ? formatBytes(totals.download)
                : hostThroughput?.totalRxBytes != null
                  ? formatBytes(hostThroughput.totalRxBytes)
                  : 'Unavailable'}
            </p>
          </div>
          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>Total Upload ({RANGE_LABELS[range]})</span>
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {hasAnyData
                ? formatBytes(totals.upload)
                : hostThroughput?.totalTxBytes != null
                  ? formatBytes(hostThroughput.totalTxBytes)
                  : 'Unavailable'}
            </p>
          </div>
          <div className="p-5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>Combined Transfer</span>
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-xl font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {hasAnyData
                ? formatBytes(totals.combined)
                : hostThroughput?.totalRxBytes != null && hostThroughput?.totalTxBytes != null
                  ? formatBytes(hostThroughput.totalRxBytes + hostThroughput.totalTxBytes)
                  : 'Unavailable'}
            </p>
          </div>
        </div>
      </Surface>

      {/* Per-Device Table */}
      <Surface>
        <SurfaceHeader
          title="Per-Device Transfer Breakdown"
          subtitle="Populated strictly from backend telemetry and Socket.IO usage.updated events"
        />
        {!hasAnyData ? (
          <EmptyState
            icon={BarChart3}
            title="No data usage measurements available"
            description="The backend has not reported per-device upload or download measurements for the selected window yet. Once network metering endpoints or usage.updated socket events emit real counters, usage history will populate here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-xs font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
                  <th className="px-5 py-2.5 font-medium">Device</th>
                  <th className="px-5 py-2.5 text-right font-medium">Download</th>
                  <th className="px-5 py-2.5 text-right font-medium">Upload</th>
                  <th className="px-5 py-2.5 text-right font-medium">Total</th>
                  <th className="px-5 py-2.5 text-right font-medium">Last Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
                {filteredRecords.map((rec) => {
                  const total = rec.downloadBytes + rec.uploadBytes;
                  const share = totals.combined > 0 ? Math.round((total / totals.combined) * 100) : 0;
                  return (
                    <tr
                      key={rec.deviceId}
                      className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/35"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {rec.deviceName}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                            <div
                              className="h-full bg-blue-600 dark:bg-blue-500"
                              style={{ width: `${share}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                            {share}%
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-zinc-700 dark:text-zinc-300 tabular-nums">
                        {formatBytes(rec.downloadBytes)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-zinc-700 dark:text-zinc-300 tabular-nums">
                        {formatBytes(rec.uploadBytes)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                        {formatBytes(total)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatDateTime(rec.lastUpdated)}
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
