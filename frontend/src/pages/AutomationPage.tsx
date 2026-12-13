import { useState } from 'react';
import { Plus, Workflow, X } from 'lucide-react';
import {
  InlineBanner,
  PageHeader,
  StatusText,
  Surface,
  SurfaceHeader,
} from '../components/ui';

interface PlannedRuleTemplate {
  id: string;
  name: string;
  trigger: string;
  action: string;
  enabled: boolean;
}

const PLANNED_RULE_TEMPLATES: PlannedRuleTemplate[] = [
  {
    id: 'tpl-usb-hotspot',
    name: 'Auto-start PC hotspot on USB tethering attach',
    trigger: 'network.connected (USB RNDIS)',
    action: 'POST /network/hotspot/start',
    enabled: false,
  },
  {
    id: 'tpl-gateway-alert',
    name: 'Desktop alert on Master Gateway disconnect',
    trigger: 'device.offline (master_gateway)',
    action: 'Emit high-priority local notification',
    enabled: false,
  },
  {
    id: 'tpl-security-lock',
    name: 'Pause hotspot on security.alert event',
    trigger: 'security.alert (critical)',
    action: 'POST /network/hotspot/stop',
    enabled: false,
  },
];

export function AutomationPage() {
  const [rules, setRules] = useState<PlannedRuleTemplate[]>(PLANNED_RULE_TEMPLATES);
  const [createOpen, setCreateOpen] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState('device.online');
  const [ruleAction, setRuleAction] = useState('notify.desktop');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automation"
        description="Event-driven local rules reacting to device, network, calling, and security Socket.IO events."
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Create Rule (Planned)
          </button>
        }
      />

      <InlineBanner
        tone="info"
        title="Planned feature — automation engine endpoints do not exist yet"
        detail="The rules list and rule builder below illustrate planned workflows. Toggling or saving rules will not execute backend automation until /automation endpoints are implemented."
      />

      <Surface>
        <SurfaceHeader
          title="Planned Automation Rules"
          subtitle="Templates awaiting backend rule engine persistence and execution"
        />
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {rule.name}
                  </p>
                  <StatusText tone="muted" label="Planned" />
                </div>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  <span>When </span>
                  <span className="font-mono text-zinc-700 dark:text-zinc-300">{rule.trigger}</span>
                  <span className="mx-1.5" aria-hidden="true">
                    →
                  </span>
                  <span className="font-mono text-zinc-700 dark:text-zinc-300">{rule.action}</span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {rule.enabled ? 'Draft enabled' : 'Disabled'}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={rule.enabled}
                  disabled
                  title="Disabled until backend automation endpoints are implemented"
                  onClick={() =>
                    setRules((prev) =>
                      prev.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r)),
                    )
                  }
                  className="relative inline-flex h-5 w-9 shrink-0 cursor-not-allowed items-center rounded-full bg-zinc-300 opacity-50 dark:bg-zinc-700"
                >
                  <span className="sr-only">Toggle {rule.name}</span>
                  <span className="inline-block h-3.5 w-3.5 translate-x-1 rounded-full bg-white" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Surface>

      {/* Create Rule UI Shell Modal */}
      {createOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-rule-title"
        >
          <div className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-800 dark:bg-[#15181E]">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-3 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Workflow className="h-4 w-4 text-blue-500" aria-hidden="true" />
                <h2
                  id="create-rule-title"
                  className="text-base font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Create Automation Rule (Planned)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close rule builder"
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="rule-name"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Rule name
                </label>
                <input
                  id="rule-name"
                  type="text"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g., Pause hotspot when USB disconnects"
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor="rule-trigger"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Trigger event
                </label>
                <select
                  id="rule-trigger"
                  value={ruleTrigger}
                  onChange={(e) => setRuleTrigger(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100"
                >
                  <option value="device.online">device.online</option>
                  <option value="device.offline">device.offline</option>
                  <option value="network.connected">network.connected</option>
                  <option value="network.disconnected">network.disconnected</option>
                  <option value="call.incoming">call.incoming</option>
                  <option value="security.alert">security.alert</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="rule-action"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Planned action
                </label>
                <select
                  id="rule-action"
                  value={ruleAction}
                  onChange={(e) => setRuleAction(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-[#0F1115] dark:text-zinc-100"
                >
                  <option value="notify.desktop">notify.desktop</option>
                  <option value="network.hotspot.start">network.hotspot.start</option>
                  <option value="network.hotspot.stop">network.hotspot.stop</option>
                  <option value="audit.record">audit.record</option>
                </select>
              </div>

              <InlineBanner
                tone="info"
                title="Not yet persisted"
                detail="Saving automation rules will be enabled once the backend exposes /api/v1/automation endpoints."
              />

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-md border border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled
                  className="cursor-not-allowed rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white opacity-45"
                >
                  Save Rule (Planned)
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
