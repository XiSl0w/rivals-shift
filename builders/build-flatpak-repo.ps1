[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  $path = Join-Path $env:LOCALAPPDATA 'RivalShiftPublisher\flatpak.dpapi'
  if (!(Test-Path -LiteralPath $path)) { throw "Missing Flatpak signing key at $path. Restore the original publisher key." }
  $version = (Get-Content -Raw -LiteralPath package.json | ConvertFrom-Json).version
  if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Flatpak publishing requires a stable version.' }
  $output = (New-Item -ItemType Directory -Force -Path "release\flatpak\$version").FullName
  $image = "rival-shift-publisher:$version"
  docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
  if ($LASTEXITCODE) {
    docker desktop start
    if ($LASTEXITCODE) { throw 'Start Docker Desktop with Linux containers enabled.' }
  }
  docker build -f builders/flatpak.Dockerfile -t $image .
  if ($LASTEXITCODE) { throw 'Flatpak build failed.' }
  $secret = Get-Content -Raw -LiteralPath $path | ForEach-Object { ConvertTo-SecureString $_.Trim() }
  $credential = [PSCredential]::new('flatpak', $secret)
  $credential.GetNetworkCredential().Password | docker run --rm -i --network none --tmpfs /root/.gnupg:mode=0700 --mount "type=bind,source=$output,target=/out" $image $version
  if ($LASTEXITCODE) { throw 'Flatpak signing failed.' }
} finally {
  Pop-Location
}
