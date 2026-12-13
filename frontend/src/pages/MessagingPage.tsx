import { useState } from 'react';
import { MessageSquare, Search, Send } from 'lucide-react';
import {
  EmptyState,
  InlineBanner,
  PageHeader,
  Surface,
  SurfaceHeader,
} from '../components/ui';

type MessageCategory = 'all' | 'sms' | 'alerts';

export function MessagingPage() {
  const [category, setCategory] = useState<MessageCategory>('all');
  const [search, setSearch] = useState('');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messaging"
        description="SMS inbox and local device message relay routed through your linked Android SIM gateway."
      />

      <InlineBanner
        tone="info"
        title="Planned module — messaging endpoints not implemented yet"
        detail="This workspace provides the navigable Messaging layout without fabricating SMS threads or outgoing message delivery."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Thread List Shell */}
        <Surface className="lg:col-span-4">
          <SurfaceHeader
            title="Conversations"
            subtitle="SMS & gateway messages"
          />
          <div className="space-y-3 border-b border-zinc-200 p-4 dark:border-zinc-800/80">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search threads…"
                aria-label="Search message threads"
                className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100"
              />
            </div>
            <div
              role="tablist"
              aria-label="Filter message type"
              className="grid grid-cols-3 gap-1 rounded-md border border-zinc-200 p-0.5 dark:border-zinc-800"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'sms', label: 'SMS' },
                  { id: 'alerts', label: 'Gateway' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={category === tab.id}
                  onClick={() => setCategory(tab.id)}
                  className={`rounded py-1 text-xs font-medium transition-colors ${
                    category === tab.id
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                      : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <EmptyState
            icon={MessageSquare}
            title="No conversations available"
            description="SMS threads synced from your Android gateway will list here once messaging relay APIs are implemented."
          />
        </Surface>

        {/* Message Viewer & Disabled Composer Shell */}
        <Surface className="flex flex-col justify-between lg:col-span-8">
          <SurfaceHeader
            title="Thread Viewer"
            subtitle="Select a conversation to view messages"
          />
          <div className="flex-1 py-8">
            <EmptyState
              icon={MessageSquare}
              title="Messaging relay not configured"
              description="Sending and receiving SMS through the Android companion app requires backend messaging endpoints that are not yet implemented."
            />
          </div>
          <div className="border-t border-zinc-200 p-4 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <input
                type="text"
                disabled
                placeholder="Messaging API not implemented yet…"
                aria-label="Message composer disabled"
                className="flex-1 cursor-not-allowed rounded-md border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs text-zinc-500 opacity-70 dark:border-zinc-800 dark:bg-[#0F1115]"
              />
              <button
                type="button"
                disabled
                className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white opacity-40 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send
              </button>
            </div>
          </div>
        </Surface>
      </div>
    </div>
  );
}
