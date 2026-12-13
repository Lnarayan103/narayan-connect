import { useState } from 'react';
import { Cloud, FolderOpen, HardDrive, RefreshCw } from 'lucide-react';
import {
  EmptyState,
  InlineBanner,
  PageHeader,
  Surface,
  SurfaceHeader,
} from '../components/ui';

type CloudTab = 'folders' | 'sync' | 'volumes';

export function PrivateCloudPage() {
  const [activeTab, setActiveTab] = useState<CloudTab>('folders');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Private Cloud"
        description="Local-first file sharing and LAN sync workspace between your Windows workstation and paired Android devices."
      />

      <InlineBanner
        tone="info"
        title="Planned module — backend storage APIs not implemented yet"
        detail="Private Cloud navigation and workspace views are prepared in the UI, but file upload, directory indexing, and device sync endpoints are not yet exposed by the local daemon."
      />

      <div
        role="tablist"
        aria-label="Private Cloud views"
        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-[#15181E]"
      >
        {(
          [
            { id: 'folders', label: 'Shared Folders' },
            { id: 'sync', label: 'Sync Queue' },
            { id: 'volumes', label: 'Local Storage' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <Surface>
        {activeTab === 'folders' ? (
          <>
            <SurfaceHeader
              title="Shared Folders"
              subtitle="LAN-only folders accessible to trusted devices"
              action={
                <button
                  type="button"
                  disabled
                  className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-500 opacity-50 cursor-not-allowed dark:border-zinc-700"
                >
                  Upload Files (Not implemented)
                </button>
              }
            />
            <EmptyState
              icon={FolderOpen}
              title="No shared folders configured"
              description="Once the local daemon implements Private Cloud storage endpoints, shared Windows folders and Android transfer targets will appear here."
            />
          </>
        ) : activeTab === 'sync' ? (
          <>
            <SurfaceHeader
              title="Sync Queue"
              subtitle="Pending transfers over USB or local Wi-Fi"
            />
            <EmptyState
              icon={RefreshCw}
              title="Sync service unavailable"
              description="Active file transfers and background sync jobs will appear here when local sync endpoints are enabled."
            />
          </>
        ) : (
          <>
            <SurfaceHeader
              title="Local Storage Volumes"
              subtitle="Disk allocation reserved for Narayan Connect Private Cloud"
            />
            <EmptyState
              icon={HardDrive}
              title="Storage telemetry unavailable"
              description="Local volume quota and mount status will appear here once storage inspection is supported by the backend."
            />
          </>
        )}
      </Surface>

      <Surface>
        <div className="flex items-start gap-3 p-5 text-xs text-zinc-600 dark:text-zinc-400">
          <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
          <p>
            All Private Cloud transfers are designed to stay strictly inside your local USB and LAN perimeter without third-party cloud relays.
          </p>
        </div>
      </Surface>
    </div>
  );
}
