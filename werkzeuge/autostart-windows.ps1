# Richtet die Family App als geplante Aufgabe ein, die mit Windows startet.
# Aufruf ueber autostart-einrichten-windows.cmd bzw. autostart-entfernen-windows.cmd.
# Mit -Verwaltung dasselbe fuer die Verwaltung der Instanzen, siehe verwaltung-autostart-*.cmd.
param([switch]$Entfernen, [switch]$Verwaltung)
$ErrorActionPreference = 'Stop'
$Aufgabe = if ($Verwaltung) { 'Family App Verwaltung' } else { 'Family App' }
$Was = if ($Verwaltung) { 'Verwaltung' } else { 'App' }
$StartSkript = if ($Verwaltung) { 'verwaltung-windows.cmd' } else { 'start-windows.cmd' }
$Ordner = Split-Path -Parent $PSScriptRoot

function Abbruch($Text) {
  Write-Host ''
  Write-Host "[FEHLER] $Text" -ForegroundColor Red
  exit 1
}

try {
  $Alt = Get-ScheduledTask -TaskName $Aufgabe -ErrorAction SilentlyContinue
  if ($Alt) {
    Stop-ScheduledTask -TaskName $Aufgabe
    # Die Verwaltung beendet zuerst alle Instanzen.
    Start-Sleep -Seconds $(if ($Verwaltung) { 10 } else { 4 })
    Unregister-ScheduledTask -TaskName $Aufgabe -Confirm:$false
  }
  if ($Entfernen) {
    Write-Host "Der automatische Start ist entfernt, die $Was ist beendet."
    Write-Host "Von Hand startest du sie weiter mit $StartSkript."
    exit 0
  }

  $ConfigDatei = if ($Verwaltung) { Join-Path $Ordner 'instanzen\verwaltung.json' } else { Join-Path $Ordner 'config.json' }
  if (-not (Test-Path $ConfigDatei)) { Abbruch "$ConfigDatei fehlt. Bitte einmal $StartSkript starten." }
  $Port = [int](Get-Content $ConfigDatei -Raw | ConvertFrom-Json).port

  $Node = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $Node) { Abbruch 'Node.js wurde nicht gefunden.' }
  if ($Node.Source -like "$env:SystemDrive\Users\*") {
    Abbruch "Node.js liegt in einem Benutzerordner ($($Node.Source)). Bitte Node.js fuer alle Benutzer installieren."
  }
  if ($Verwaltung) {
    # Laeuft die Verwaltung noch in einem Fenster, beendet sie sich jetzt selbst. Vorher aendert sich nichts.
    $Adresse = "http://127.0.0.1:$Port"
    $ZugangDatei = Join-Path $Ordner 'instanzen\zugang.txt'
    $Zugang = if (Test-Path $ZugangDatei) { (Get-Content $ZugangDatei -Raw).Trim() } else { '-' }
    try {
      Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Method Post -Uri "$Adresse/api/dienst/beenden" -Headers @{ Origin = $Adresse; 'X-Zugang' = $Zugang } -ContentType 'application/json' -Body '{}' | Out-Null
      Write-Host 'Die laufende Verwaltung wird beendet ...'
      for ($i = 0; $i -lt 30 -and (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Seconds 1 }
      Start-Sleep -Seconds 3
    } catch { }
  } elseif ((Test-Path (Join-Path $Ordner 'instanzen\verwaltung.json')) -and (Get-Content (Join-Path $Ordner 'instanzen\verwaltung.json') -Raw -Encoding UTF8 | ConvertFrom-Json).uebernommen) {
    Abbruch 'Deine App laeuft jetzt in der Verwaltung. Bitte verwaltung-autostart-einrichten-windows.cmd benutzen.'
  }
  if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    Abbruch "Port $Port ist belegt. Bitte zuerst das offene Fenster von $StartSkript mit Strg+C beenden."
  }

  # Die App laeuft als "Lokaler Dienst" (S-1-5-19), ein Konto mit wenigen Rechten.
  # Schreiben darf es nur in diese Ordner, den Rest nur lesen.
  & icacls $Ordner /grant '*S-1-5-19:(OI)(CI)RX' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { Abbruch 'Leserechte konnten nicht gesetzt werden.' }
  foreach ($Name in $(if ($Verwaltung) { 'instanzen' } else { 'data', 'steuerung', 'protokoll', 'backup' })) {
    $Pfad = Join-Path $Ordner $Name
    New-Item -ItemType Directory -Force -Path $Pfad | Out-Null
    & icacls $Pfad /grant '*S-1-5-19:(OI)(CI)M' /T /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { Abbruch "Schreibrechte fuer $Name konnten nicht gesetzt werden." }
  }

  $Aktion = New-ScheduledTaskAction -Execute $Node.Source -Argument $(if ($Verwaltung) { 'server\start.js --verwaltung --autostart' } else { 'server\start.js' }) -WorkingDirectory $Ordner
  $Ausloeser = New-ScheduledTaskTrigger -AtStartup
  $Konto = New-ScheduledTaskPrincipal -UserId 'LOCALSERVICE' -LogonType ServiceAccount
  # Ohne ExecutionTimeLimit 0 wuerde Windows die App nach drei Tagen beenden.
  $Optionen = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
    -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $Aufgabe -Action $Aktion -Trigger $Ausloeser -Principal $Konto -Settings $Optionen `
    -Description "Startet die Family App ($Was) mit Windows." | Out-Null
  # Der alte Autostart der eigenen App ist nach der Uebernahme ueberfluessig.
  if ($Verwaltung -and (Get-Content $ConfigDatei -Raw -Encoding UTF8 | ConvertFrom-Json).uebernommen -and (Get-ScheduledTask -TaskName 'Family App' -ErrorAction SilentlyContinue)) {
    Stop-ScheduledTask -TaskName 'Family App'
    Unregister-ScheduledTask -TaskName 'Family App' -Confirm:$false
  }
  Start-ScheduledTask -TaskName $Aufgabe

  Write-Host 'Aufgabe eingerichtet, warte auf die Antwort ...'
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    try {
      Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri $(if ($Verwaltung) { "http://127.0.0.1:$Port/" } else { "http://localhost:$Port/api/state" }) | Out-Null
      Write-Host ''
      Write-Host "Fertig. Die $Was laeuft und startet ab jetzt mit Windows." -ForegroundColor Green
      Write-Host 'Dieses Fenster kann geschlossen werden.'
      exit 0
    } catch { }
  }
  if ($Verwaltung) { Abbruch "Die Verwaltung antwortet nicht. Die Aufgabe entfernen und $StartSkript starten, dort steht der Grund." }
  Abbruch "Die App antwortet nicht. Meldungen stehen in $Ordner\protokoll\app.log"
} catch {
  Abbruch $_.Exception.Message
}
