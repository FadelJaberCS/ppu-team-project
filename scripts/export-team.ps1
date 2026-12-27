$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$manifest = Get-Content -Raw -LiteralPath (Join-Path $root 'docs/team/ownership.json') | ConvertFrom-Json
$owners = @('mahmoud','lujain','dalia','fadel')
$stamp = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0,8)
$destination = Join-Path $root ('output/team-exports/' + $stamp)
New-Item -ItemType Directory -Path $destination -Force | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$seen = @{}
foreach ($item in $manifest) {
  if ($item.owner -notin $owners) { throw "Unknown owner: $($item.owner)" }
  if ($seen.ContainsKey($item.path)) { throw "Duplicate path: $($item.path)" }
  $seen[$item.path] = $true
  $absolute = [IO.Path]::GetFullPath((Join-Path $root $item.path))
  if (!$absolute.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Path outside project' }
  if (!(Test-Path -LiteralPath $absolute -PathType Leaf)) { throw "Missing file: $($item.path)" }
}
foreach ($owner in $owners) {
  $archivePath = Join-Path $destination ($owner + '.zip')
  $archive = [IO.Compression.ZipFile]::Open($archivePath, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($item in $manifest | Where-Object { $_.owner -eq $owner }) {
      $absolute = [IO.Path]::GetFullPath((Join-Path $root $item.path))
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $absolute, $item.path.Replace('\','/'), [IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  } finally { $archive.Dispose() }
}
Write-Output "Created four archives in $destination"
