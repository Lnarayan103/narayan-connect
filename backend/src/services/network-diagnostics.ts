import os from 'node:os';
import https from 'node:https';
import { execFile } from 'node:child_process';

export interface HostNetworkInterface {
  name: string;
  kind: 'usb' | 'wifi' | 'ethernet' | 'virtual' | 'other';
  address?: string;
  ipv4?: string;
  ipv6?: string;
  family?: string;
  internal?: boolean;
  state: 'up' | 'down' | 'unknown';
  status: 'up' | 'down' | 'unknown';
  mac?: string | null;
  speedMbps?: number | null;
  rxBytes?: number | null;
  txBytes?: number | null;
  isDefaultGateway?: boolean;
  description?: string;
}

export function classifyNetworkInterface(name: string, description = ''): HostNetworkInterface['kind'] {
  const value = `${name} ${description}`.toLowerCase();
  // A USB-connected Wi-Fi dongle remains a Wi-Fi interface, not a USB tether uplink.
  if (/(wi-?fi|wlan|wireless|802\\.11)/.test(value)) return 'wifi';
  if (/(usb|rndis|ncm|tether)/.test(value)) return 'usb';
  if (/(wi-?fi|wlan|wireless|802\.11)/.test(value)) return 'wifi';
  if (/(vmware|virtualbox|hyper-v|virtual|loopback|tun|tap)/.test(value)) return 'virtual';
  if (/(ethernet|\beth[0-9]*\b|\ben[0-9]+\b)/.test(value)) return 'ethernet';
  return 'other';
}

function getPortableInterfaces(): HostNetworkInterface[] {
  const all = os.networkInterfaces();
  const rows: HostNetworkInterface[] = [];
  for (const [name, items] of Object.entries(all)) {
    if (!items) continue;
    for (const item of items) {
      if (item.internal) continue;
      const state = 'unknown' as const;
      rows.push({
        name,
        kind: classifyNetworkInterface(name),
        address: item.family === 'IPv4' ? item.address : undefined,
        ipv4: item.family === 'IPv4' ? item.address : undefined,
        ipv6: item.family === 'IPv6' ? item.address : undefined,
        family: String(item.family),
        internal: item.internal,
        state,
        status: state,
        mac: item.mac,
        isDefaultGateway: false
      });
    }
  }
  return rows;
}

const windowsPowerShellScript = String.raw`
$ErrorActionPreference = 'Stop'
$adapters = @(Get-NetAdapter -IncludeHidden | Where-Object { $_.Status -ne 'Not Present' })
$configs = @(Get-NetIPConfiguration -ErrorAction SilentlyContinue)
$stats = @(Get-NetAdapterStatistics -ErrorAction SilentlyContinue)
$configMap = @{}
foreach ($config in $configs) { $configMap[[string]$config.InterfaceIndex] = $config }
$statsMap = @{}
foreach ($stat in $stats) { $statsMap[[string]$stat.Name] = $stat }
$items = @(
  foreach ($adapter in $adapters) {
    $config = $configMap[[string]$adapter.ifIndex]
    $stat = $statsMap[[string]$adapter.Name]
    $ipv4 = $null
    $ipv6 = $null
    if ($config -and $config.IPv4Address) { $ipv4 = [string](($config.IPv4Address | Select-Object -First 1).IPv4Address) }
    if ($config -and $config.IPv6Address) { $ipv6 = [string](($config.IPv6Address | Select-Object -First 1).IPv6Address) }
    $speedMbps = $null
    $speedText = [string]$adapter.LinkSpeed
    if ($speedText -match '([0-9]+(?:\.[0-9]+)?)\s*(Gbps|Mbps|Kbps)') {
      $value = [double]$Matches[1]
      switch ($Matches[2]) {
        'Gbps' { $speedMbps = [math]::Round($value * 1000, 2) }
        'Mbps' { $speedMbps = $value }
        'Kbps' { $speedMbps = [math]::Round($value / 1000, 3) }
      }
    }
    [pscustomobject]@{
      name = [string]$adapter.Name
      description = [string]$adapter.InterfaceDescription
      status = if ($adapter.Status -eq 'Up') { 'up' } else { 'down' }
      ipv4 = $ipv4
      ipv6 = $ipv6
      mac = [string]$adapter.MacAddress
      speedMbps = $speedMbps
      rxBytes = if ($stat) { [int64]$stat.ReceivedBytes } else { $null }
      txBytes = if ($stat) { [int64]$stat.SentBytes } else { $null }
      isDefaultGateway = [bool]($config -and ($config.IPv4DefaultGateway -or $config.IPv6DefaultGateway))
    }
  }
)
ConvertTo-Json -InputObject $items -Depth 4 -Compress
`;

let windowsCache: HostNetworkInterface[] | null = null;
let windowsRefreshStartedAt = 0;
let windowsRefreshInProgress = false;

function normalizeWindowsOutput(stdout: string): HostNetworkInterface[] {
  const raw = stdout.trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw) as Array<Record<string, unknown>> | Record<string, unknown>;
  const items = Array.isArray(parsed) ? parsed : [parsed];
  return items.map((item) => {
    const name = String(item.name ?? 'Unknown');
    const description = String(item.description ?? '');
    const status = item.status === 'up' ? 'up' : 'down';
    const ipv4 = typeof item.ipv4 === 'string' && item.ipv4 ? item.ipv4 : undefined;
    const ipv6 = typeof item.ipv6 === 'string' && item.ipv6 ? item.ipv6 : undefined;
    return {
      name,
      description,
      kind: classifyNetworkInterface(name, description),
      address: ipv4,
      ipv4,
      ipv6,
      status,
      state: status,
      mac: typeof item.mac === 'string' ? item.mac : null,
      speedMbps: typeof item.speedMbps === 'number' ? item.speedMbps : null,
      rxBytes: typeof item.rxBytes === 'number' ? item.rxBytes : null,
      txBytes: typeof item.txBytes === 'number' ? item.txBytes : null,
      isDefaultGateway: item.isDefaultGateway === true
    };
  });
}

function refreshWindowsInterfaces(): void {
  if (windowsRefreshInProgress || Date.now() - windowsRefreshStartedAt < 10_000) return;
  windowsRefreshInProgress = true;
  windowsRefreshStartedAt = Date.now();
  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', windowsPowerShellScript],
    { encoding: 'utf8', timeout: 15_000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
    (error, stdout) => {
      windowsRefreshInProgress = false;
      if (error) return;
      try {
        windowsCache = normalizeWindowsOutput(stdout);
      } catch {
        // Keep the last known good snapshot; the next refresh will retry.
      }
    }
  );
}

export function getHostInterfaces(): HostNetworkInterface[] {
  if (process.platform !== 'win32') return getPortableInterfaces();
  refreshWindowsInterfaces();
  return windowsCache ?? getPortableInterfaces();
}

export interface InternetProbeResult {
  connected: boolean;
  status: 'online' | 'offline' | 'unknown';
  latencyMs: number | null;
  checkedAt: string;
}

let internetCache: InternetProbeResult | null = null;
let internetProbe: Promise<InternetProbeResult> | null = null;

export function getInternetConnectivity(): Promise<InternetProbeResult> {
  if (internetCache && Date.now() - Date.parse(internetCache.checkedAt) < 15_000) {
    return Promise.resolve(internetCache);
  }
  if (internetProbe) return internetProbe;

  internetProbe = new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const finish = (connected: boolean, latencyMs: number | null) => {
      if (settled) return;
      settled = true;
      const result: InternetProbeResult = {
        connected,
        status: connected ? 'online' : 'offline',
        latencyMs,
        checkedAt: new Date().toISOString()
      };
      internetCache = result;
      internetProbe = null;
      resolve(result);
    };

    const request = https.request('https://example.com/', { method: 'HEAD', timeout: 3000 }, (response) => {
      const reachable = Boolean(response.statusCode && response.statusCode >= 200 && response.statusCode < 500);
      response.resume();
      finish(reachable, Date.now() - startedAt);
    });
    request.on('timeout', () => request.destroy(new Error('INTERNET_PROBE_TIMEOUT')));
    request.on('error', () => finish(false, null));
    request.end();
  });

  return internetProbe;
}
