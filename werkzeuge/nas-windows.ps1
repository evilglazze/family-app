# Richtet die naechtliche Kopie der Backups auf ein NAS ein oder entfernt sie.
# Aufruf ueber nas-einrichten-windows.cmd bzw. nas-entfernen-windows.cmd.
param([switch]$Entfernen)
$ErrorActionPreference = 'Stop'
$Aufgabe = 'Family App NAS'
$App = Split-Path -Parent $PSScriptRoot
$Ablage = Join-Path $env:ProgramData 'FamilyAppNAS'
$Quelle = Join-Path $App 'backup'
# Gibt es die Verwaltung, kommen alle Instanzen mit. Eine uebernommene eigene App gehoert dann dazu.
$Instanzen = Join-Path $App 'instanzen'
$Verzeichnis = Join-Path $Instanzen 'verwaltung.json'
$Uebernommen = (Test-Path $Verzeichnis) -and [bool](Get-Content $Verzeichnis -Raw -Encoding UTF8 | ConvertFrom-Json).uebernommen
$Status = if ($Uebernommen) { Join-Path $Instanzen 'nas.json' } else { Join-Path $App 'steuerung\nas.json' }

function Abbruch($Text) {
  Write-Host ''
  Write-Host "[FEHLER] $Text" -ForegroundColor Red
  exit 1
}
function Entferne {
  if (Get-ScheduledTask -TaskName $Aufgabe -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $Aufgabe
    Unregister-ScheduledTask -TaskName $Aufgabe -Confirm:$false
  }
  if (Test-Path $Ablage) { Remove-Item $Ablage -Recurse -Force }
  if (Test-Path $Status) { Remove-Item $Status -Force }
}

try {
  if ($Entfernen) {
    Entferne
    Write-Host 'Die Kopie auf das NAS ist abgeschaltet, die Zugangsdaten sind geloescht.'
    Write-Host 'Backups, die schon auf dem NAS liegen, bleiben dort.'
    exit 0
  }

  $Node = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $Node) { Abbruch 'Node.js wurde nicht gefunden.' }
  if ($Node.Source -like "$env:SystemDrive\Users\*") { Abbruch 'Node.js liegt in einem Benutzerordner. Bitte Node.js fuer alle Benutzer installieren.' }
  $Quellen = @($Quelle); if ($Uebernommen) { $Quellen = @(Get-ChildItem $Instanzen -Directory | ForEach-Object { Join-Path $_.FullName 'backup' } | Where-Object { Test-Path $_ }) }
  if (-not (Get-ChildItem $Quellen -Directory -ErrorAction SilentlyContinue | Where-Object Name -Match '^\d{4}-\d\d-\d\d$')) {
    Abbruch 'Es gibt noch kein naechtliches Backup. Bitte morgen noch einmal versuchen.'
  }

  Write-Host 'Kopie der Backups auf ein NAS einrichten'
  Write-Host ''
  Add-Type -AssemblyName System.Security
  $Alt = Join-Path $Ablage 'zugang.json'
  $Behalten = $false
  if (Test-Path $Alt) {
    $AltZugang = Get-Content $Alt -Raw | ConvertFrom-Json
    Write-Host 'Es gibt schon eine Einrichtung. Sie wird ersetzt, auch wenn die neue nicht klappt.'
    $Behalten = (Read-Host "Zugang fuer $($AltZugang.ordner) weiter benutzen? (J/N)").Trim() -match '^[jJ]'
    Write-Host ''
  }
  if ($Behalten) {
    $Ordner = $AltZugang.ordner; $Benutzer = $AltZugang.benutzer; $Kennwort = $AltZugang.kennwort
  } else {
  $Ordner = (Read-Host 'Ordner auf dem NAS, z. B. \\192.168.0.10\family-app-backup').Trim().Trim('"').Replace('/', '\').TrimEnd('\')
  if ($Ordner -notmatch '^\\\\[^\\:*?"<>|]+\\[^\\:*?"<>|]+$') { Abbruch 'Bitte genau so angeben: \\ADRESSE\ORDNER, ohne Unterordner.' }
  $Benutzer = (Read-Host 'Benutzer auf dem NAS').Trim()
  if (-not $Benutzer) { Abbruch 'Der Benutzer fehlt.' }
  $Geheim = Read-Host 'Passwort (wird nicht angezeigt)' -AsSecureString
  if ($Geheim.Length -eq 0) { Abbruch 'Das Passwort fehlt.' }
  $Klar = [Text.Encoding]::UTF8.GetBytes((New-Object Net.NetworkCredential('', $Geheim)).Password)
  $Kennwort = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($Klar, $null, 'LocalMachine'))
  [Array]::Clear($Klar, 0, $Klar.Length)
  }

  Entferne
  # Erst den Ordner absperren, dann die Zugangsdaten hineinschreiben.
  # S-1-5-18 ist das Systemkonto, S-1-5-32-544 die Gruppe der Administratoren.
  New-Item -ItemType Directory -Path $Ablage | Out-Null
  & icacls $Ablage /setowner '*S-1-5-32-544' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { Entferne; Abbruch 'Der Ordner fuer die Zugangsdaten liess sich nicht absichern.' }
  & icacls $Ablage /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { Entferne; Abbruch 'Der Ordner fuer die Zugangsdaten liess sich nicht absichern.' }
  Copy-Item (Join-Path $PSScriptRoot 'nas-kopie.js'), (Join-Path $PSScriptRoot 'nas-aufgabe.ps1') $Ablage

  $Json = [ordered]@{ ordner = $Ordner; benutzer = $Benutzer; kennwort = $Kennwort; quelle = $Quelle; status = $Status; instanzen = $Instanzen; node = $Node.Source } | ConvertTo-Json
  # Unicode, damit auch Umlaute in Ordner oder Benutzer stimmen.
  Set-Content (Join-Path $Ablage 'zugang.json') $Json -Encoding Unicode
  New-Item -ItemType File -Path (Join-Path $Ablage 'probe') | Out-Null

  $Skript = Join-Path $Ablage 'nas-aufgabe.ps1'
  $PowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $Aktion = New-ScheduledTaskAction -Execute $PowerShell -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$Skript`"" -WorkingDirectory $Ablage
  $Ausloeser = New-ScheduledTaskTrigger -Daily -At '03:30'
  $Konto = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount
  $Optionen = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $Aufgabe -Action $Aktion -Trigger $Ausloeser -Principal $Konto -Settings $Optionen `
    -Description 'Kopiert die Backups der Family App jede Nacht auf das NAS.' | Out-Null
  Start-ScheduledTask -TaskName $Aufgabe

  Write-Host ''
  Write-Host 'Probekopie laeuft, das kann einige Minuten dauern ...'
  $Stand = $null
  for ($i = 0; $i -lt 600 -and -not $Stand; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $Status) { try { $Stand = Get-Content $Status -Raw | ConvertFrom-Json } catch { } }
    elseif ($i -gt 5 -and (Get-ScheduledTask -TaskName $Aufgabe).State -ne 'Running') { break }
  }
  if ($Stand -and -not $Stand.fehler) {
    Write-Host ''
    Write-Host "Fertig. Auf dem NAS liegen jetzt gepruefte Backups: $($Stand.anzahl)" -ForegroundColor Green
    Write-Host 'Ab jetzt laeuft die Kopie jede Nacht um 3:30 Uhr. Dieses Fenster kann geschlossen werden.'
    exit 0
  }
  $Ergebnis = (Get-ScheduledTaskInfo -TaskName $Aufgabe).LastTaskResult
  Entferne
  $Texte = @{
    anmeldung = 'Das NAS hat Benutzer oder Passwort abgelehnt, oder der Benutzer darf nicht in diesen Ordner.'
    ordner = 'Diesen Ordner gibt es auf dem NAS nicht.'
    rechte = 'Der Benutzer darf in diesen Ordner nicht schreiben.'
    platz = 'Auf dem NAS ist kein Platz mehr frei.'
    pruefung = 'Eine Kopie auf dem NAS wich vom Original ab.'
    quelle = 'Das Backup auf dem Server ist unvollstaendig.'
    verbindung = 'Das NAS ist unter dieser Adresse nicht erreichbar, oder SMB ist dort ausgeschaltet.'
    windows = 'Windows konnte sich nicht am NAS anmelden. An deinen Angaben liegt das vermutlich nicht.'
  }
  if ($Stand) {
    Write-Host ''
    Write-Host "Einzelheiten: $($Stand.text)"
    Abbruch "$($Texte[$Stand.fehler]) Es wurde nichts eingerichtet."
  }
  Abbruch "Die Probekopie kam zu keinem Ergebnis (Code $Ergebnis). Es wurde nichts eingerichtet."
} catch {
  Abbruch $_.Exception.Message
}
