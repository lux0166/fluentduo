param(
  [string]$SshConfigPath = "$env:USERPROFILE\Downloads\linux-web.ssh-config",
  [string]$SshHost = "linux-web",
  [string]$RemoteRoot = "/opt/fluentduo-ai"
)

$ErrorActionPreference = "Stop"

$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("fluentduo-vps-ai-" + [guid]::NewGuid().ToString("N"))
$BundlePath = Join-Path $TempDir "fluentduo-vps-ai.tar.gz"

try {
  $StageRoot = Join-Path $TempDir "stage"
  New-Item -ItemType Directory -Path (Join-Path $StageRoot "infra") -Force | Out-Null

  Get-ChildItem -Path $PSScriptRoot -File | Where-Object {
    $_.Name -notin @(".env", "deploy-to-vps.ps1")
  } | ForEach-Object {
    $Dest = Join-Path $StageRoot ("infra\" + $_.Name)
    if ($_.Extension -in @(".sh", ".example")) {
      $Text = [System.IO.File]::ReadAllText($_.FullName).Replace("`r`n", "`n")
      [System.IO.File]::WriteAllText($Dest, $Text, (New-Object System.Text.UTF8Encoding($false)))
    } else {
      Copy-Item -Path $_.FullName -Destination $Dest -Force
    }
  }

  Write-Host "Packing VPS setup scripts..."
  & tar -czf $BundlePath -C $StageRoot infra
  if ($LASTEXITCODE -ne 0) { throw "tar failed with exit code $LASTEXITCODE" }

  Write-Host "Uploading bundle to ${SshHost} (enter VPS password when prompted)..."
  & scp -F $SshConfigPath $BundlePath "${SshHost}:/tmp/fluentduo-vps-ai.tar.gz"
  if ($LASTEXITCODE -ne 0) { throw "scp failed with exit code $LASTEXITCODE" }

  Write-Host ""
  Write-Host "Upload complete. Run this command inside the VPS terminal:"
  Write-Host "  mkdir -p ${RemoteRoot} && tar -xzf /tmp/fluentduo-vps-ai.tar.gz -C ${RemoteRoot} && chmod +x ${RemoteRoot}/infra/*.sh && bash ${RemoteRoot}/infra/setup-vps.sh"
} finally {
  if (Test-Path $TempDir) {
    Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
