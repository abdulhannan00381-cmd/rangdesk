# Daily backup of the RangDesk database. Schedule with Windows Task Scheduler.
# Restore:  Get-Content backups\rangdesk-YYYYMMDD-HHMM.sql | docker compose exec -T db psql -U rangdesk -d rangdesk
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$cfg = @{}
Get-Content .env | Where-Object { $_ -match '^\s*([A-Z_]+)=(.*)$' } | ForEach-Object { $cfg[$Matches[1]] = $Matches[2] }
New-Item -ItemType Directory -Force backups | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmm"
$out = "backups/rangdesk-$stamp.sql"
docker compose exec -T db pg_dump -U $cfg.POSTGRES_USER -d $cfg.POSTGRES_DB --clean --if-exists | Out-File -Encoding utf8 $out
docker compose cp backend:/data/media "backups/media-$stamp" 2>$null
# Keep the newest 30 dumps
Get-ChildItem backups/rangdesk-*.sql | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item
Write-Output "Backup written: $out (copy the backups folder to a USB drive or another PC regularly)"
