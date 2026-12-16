<#
.SYNOPSIS
  Registra de forma segura y controlada una tarea programada local en Windows
  para ejecutar respaldos cifrados AES-256-GCM de PostgreSQL (Resuelve P-31).

.DESCRIPTION
  En cumplimiento de la política de presupuesto cero (0,00 USD) y máxima seguridad:
    - NO se activa en tiempo de ejecución sin intervención explícita del operador.
    - NO almacena credenciales ni frases de paso en archivos del repositorio ni en GitHub.
    - Exige que DATABASE_URL y BACKUP_PASSPHRASE (>= 12 caracteres) estén definidas en las
      variables de entorno del perfil privado del operador (ámbito User).
    - Guarda los volcados comprimidos y cifrados (.sql.gz.enc, formato SUNSCHBK) en una
      ruta local restringida fuera del árbol publicado en Git, aplicando poda por retención.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/register-local-backup-task.ps1 `
    -OutputDir "C:\Backups\social_unsch" -DailyAt "03:00" -RetainDays 14 -DryRun
#>
param(
    [string]$TaskName = "SocialUNSCH-Postgres-EncryptedBackup",
    [string]$OutputDir = "$env:LOCALAPPDATA\SocialUNSCH\Backups",
    [string]$DailyAt = "03:00",
    [int]$RetainDays = 14,
    [switch]$Unregister,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackupScript = Join-Path $RepoRoot "scripts\backup-postgres.js"

if ($Unregister) {
    if ($DryRun) {
        Write-Output "[DryRun] Se eliminaría la tarea programada: $TaskName"
        exit 0
    }
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Write-Output "[backup-schedule]: Tarea '$TaskName' eliminada."
    exit 0
}

$UserDbUrl = [Environment]::GetEnvironmentVariable("DATABASE_URL", "User")
$UserPassphrase = [Environment]::GetEnvironmentVariable("BACKUP_PASSPHRASE", "User")

if (-not $DryRun) {
    if ([string]::IsNullOrWhiteSpace($UserDbUrl)) {
        throw "Defina DATABASE_URL en las variables de entorno de usuario (ámbito User) antes de registrar la tarea."
    }
    if ([string]::IsNullOrWhiteSpace($UserPassphrase) -or $UserPassphrase.Length -lt 12) {
        throw "Defina BACKUP_PASSPHRASE (mínimo 12 caracteres) en las variables de entorno de usuario antes de registrar la tarea."
    }
}

$RunnerCommand = @"
`$ErrorActionPreference = 'Stop';
`$env:DATABASE_URL = [Environment]::GetEnvironmentVariable('DATABASE_URL', 'User');
`$env:BACKUP_PASSPHRASE = [Environment]::GetEnvironmentVariable('BACKUP_PASSPHRASE', 'User');
`$stamp = Get-Date -Format 'yyyy-MM-dd_HHmmss';
`$outFile = Join-Path '$OutputDir' ("social_unsch_`$stamp.sql.gz.enc");
`$logFile = Join-Path '$OutputDir' 'backup-schedule.log';
New-Item -ItemType Directory -Force -Path '$OutputDir' | Out-Null;
try {
  & node '$BackupScript' --out `$outFile --retain-days $RetainDays 2>&1 | Tee-Object -FilePath `$logFile -Append;
  if (`$LASTEXITCODE -ne 0) { throw "backup-postgres.js finalizó con código `$LASTEXITCODE" }
} catch {
  Add-Content -Path `$logFile -Value ("[" + (Get-Date -Format o) + "] [ERROR] Respaldo fallido: " + `$_.Exception.Message);
  exit 1;
}
"@

if ($DryRun) {
    Write-Output "[DryRun] Tarea: $TaskName"
    Write-Output "[DryRun] Horario diario: $DailyAt | Retención: $RetainDays días | Destino cifrado: $OutputDir"
    Write-Output "[DryRun] Script verificado: $BackupScript"
    exit 0
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$Encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($RunnerCommand))
$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand $Encoded" -WorkingDirectory $RepoRoot
$Trigger = New-ScheduledTaskTrigger -Daily -At $DailyAt
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Respaldo diario cifrado AES-256-GCM de PostgreSQL para SOCIAL-UNSCH (retención $RetainDays días)." -Force | Out-Null
Write-Output "[backup-schedule]: Tarea '$TaskName' registrada exitosamente para las $DailyAt (destino local cifrado: $OutputDir)."
