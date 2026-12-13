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
