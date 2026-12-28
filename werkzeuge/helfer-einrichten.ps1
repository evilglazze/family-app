# Richtet den Helfer der Verwaltung ein oder entfernt ihn. Aufruf ueber helfer-einrichten-windows.cmd bzw. helfer-entfernen-windows.cmd,
# braucht einmal Administratorrechte. Was der Helfer darf, steht in helfer.ps1 und in docs/TECHNIK.md.
param([switch]$Entfernen)
$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent $PSScriptRoot
$Instanzen = Join-Path $App 'instanzen'
$Ablage = Join-Path $env:ProgramData 'FamilyAppHelfer'
$Aufgabe = 'Family App Helfer'
$Gruppe = 'Family App Instanzen'

function Schritt($Text) { $script:Gerade = $Text; Write-Host "  $Text ..." }
function Setze-Rechte($Pfad, [string[]]$Mehr) {
  & icacls.exe $Pfad $Mehr /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Rechte fuer $Pfad lassen sich nicht setzen (Code $LASTEXITCODE)." }
}
function Ruf($Methode, $Pfad, $Daten) {
  $Kopf = @{ Origin = $Adresse; 'X-Zugang' = $Zugang }
  if ($Methode -eq 'GET') { return Invoke-RestMethod -UseBasicParsing -TimeoutSec 20 -Uri "$Adresse/api/$Pfad" -Headers $Kopf }
  Invoke-RestMethod -UseBasicParsing -TimeoutSec 150 -Method $Methode -Uri "$Adresse/api/$Pfad" -Headers $Kopf -ContentType 'application/json' -Body ($Daten | ConvertTo-Json -Compress)
}
function Entferne-Helfer {
  if (Get-ScheduledTask -TaskName $Aufgabe -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $Aufgabe; Unregister-ScheduledTask -TaskName $Aufgabe -Confirm:$false; Start-Sleep -Seconds 1 }
  if (Test-Path -LiteralPath $Ablage) {
    if ((Get-Item -LiteralPath $Ablage -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "$Ablage ist ein Verweis und kein Ordner. Bitte von Hand entfernen." }
    # Diese Funktion folgt keinen Verweisen, falls jemand im Eingang einen angelegt hat.
    [IO.Directory]::Delete($Ablage, $true)
  }
}
# S-1-5-18 System, S-1-5-32-544 Administratoren, S-1-5-19 Lokaler Dienst (die Verwaltung)
# Bisher erbt der App-Ordner von C:\, dort darf je nach Windows jedes Konto lesen oder sogar schreiben.
function Sichere-Ordner {
  $Ich = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  Setze-Rechte $App @('/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', "*${Ich}:(OI)(CI)F", '*S-1-5-19:(OI)(CI)RX')
  # Vollzugriff, damit die Verwaltung die Rechte am Ordner einer Instanz selbst vergeben kann. Der Helfer tut das bewusst nicht.
  Setze-Rechte $Instanzen @('/grant', '*S-1-5-19:(OI)(CI)F')
  if (-not (Get-LocalGroup -Name $Gruppe -ErrorAction SilentlyContinue)) { New-LocalGroup -Name $Gruppe -Description 'Eigene Konten der Family App, je Instanz eins' | Out-Null }
  $G = (Get-LocalGroup -Name $Gruppe).SID.Value
  # Nur hindurch, ohne aufzulisten. RA braucht Node.js, um den Weg zu seinem Programm zu pruefen.
  foreach ($P in $App, $Instanzen) { Setze-Rechte $P @('/grant', "*${G}:(S,X,RA)") }
  foreach ($P in $PSScriptRoot, (Join-Path $Instanzen 'programme')) { Setze-Rechte $P @('/grant', "*${G}:(OI)(CI)RX") }
}
function Lege-Ablage {
  New-Item -ItemType Directory -Path $Ablage | Out-Null
  Setze-Rechte $Ablage @('/setowner', '*S-1-5-32-544')
  Setze-Rechte $Ablage @('/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-19:(S,X,RA)')
  foreach ($O in 'eingang', 'ausgang') { New-Item -ItemType Directory -Path (Join-Path $Ablage $O) | Out-Null }
  Setze-Rechte (Join-Path $Ablage 'eingang') @('/grant', '*S-1-5-19:(OI)(CI)M')
  Setze-Rechte (Join-Path $Ablage 'ausgang') @('/grant', '*S-1-5-19:(OI)(CI)RX')
  foreach ($D in 'helfer.ps1', 'nas-kopie.js', 'nas-aufgabe.ps1') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $D) -Destination $Ablage }
  # Damit verschluesselt der Browser das Passwort fuer das NAS.
  $Rsa = New-Object Security.Cryptography.RSACryptoServiceProvider 3072
  $Rsa.PersistKeyInCsp = $false
  $P = $Rsa.ExportParameters($false)
  $Url = { param($B) [Convert]::ToBase64String($B).TrimEnd('=').Replace('+', '-').Replace('/', '_') }
  $Oeffentlich = @{ n = (& $Url $P.Modulus); e = (& $Url $P.Exponent) }
  Set-Content -LiteralPath (Join-Path $Ablage 'schluessel.xml') -Value $Rsa.ToXmlString($true) -Encoding ASCII
  $Rsa.Dispose()
  $Json = @{ app = $App; node = $Node; schluessel = $Oeffentlich } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText((Join-Path $Ablage 'einstellung.json'), $Json, (New-Object Text.UTF8Encoding $false))
}
# Die Verwaltung darf die Aufgabe nur ansehen und starten. Klappt das hier nicht, sieht der Helfer jede Minute selbst nach.
function Lege-Aufgabe($JedeMinute) {
  $Dienst = New-Object -ComObject 'Schedule.Service'
  $Dienst.Connect()
  $Neu = $Dienst.NewTask(0)
  $Neu.RegistrationInfo.Description = 'Erledigt fuer die Verwaltung der Family App feste Auftraege: Konten, Firewall, Kopie auf das NAS.'
  $Neu.Principal.UserId = 'S-1-5-18'
  $Neu.Principal.LogonType = 5
  $Neu.Principal.RunLevel = 1
  $Neu.Settings.ExecutionTimeLimit = 'PT1H'
  $Neu.Settings.MultipleInstances = 2 # keine zweite daneben, die Verwaltung startet notfalls noch einmal
  $Neu.Settings.DisallowStartIfOnBatteries = $false
  $Neu.Settings.StopIfGoingOnBatteries = $false
  $Neu.Settings.Priority = 5
  if ($JedeMinute) {
    $T = $Neu.Triggers.Create(1)
    $T.StartBoundary = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
    $T.Repetition.Interval = 'PT1M'
  }
  $Tun = $Neu.Actions.Create(0)
  $Tun.Path = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $Tun.Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$(Join-Path $Ablage 'helfer.ps1')`""
  $Tun.WorkingDirectory = $Ablage
  [void]$Dienst.GetFolder('\').RegisterTaskDefinition($Aufgabe, $Neu, 6, 'S-1-5-18', $null, 5, 'D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;LS)')
}
function Probe { try { [bool](Ruf 'POST' 'helfer/probe' @{}).ok } catch { $false } }

$Gerade = ''
try {
  $Ich = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $Ich.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Bitte ueber die .cmd-Datei starten und die Administratorrechte bestaetigen.' }
  if ($Entfernen) {
    Schritt 'Helfer entfernen'
    Entferne-Helfer
    Write-Host ''
    Write-Host 'Der Helfer ist entfernt. Eigene Konten, Firewall-Regeln und die Kopie auf das NAS bleiben, wie sie sind.' -ForegroundColor Green
    exit 0
  }
  $NodeBefehl = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $NodeBefehl) { throw 'Node.js wurde nicht gefunden.' }
  $Node = $NodeBefehl.Source
  if ($Node -like "$env:SystemDrive\Users\*") { throw 'Node.js liegt in einem Benutzerordner. Bitte Node.js fuer alle Benutzer installieren.' }
  foreach ($D in 'helfer.ps1', 'laeufer-start.js', 'package.json', 'nas-kopie.js', 'nas-aufgabe.ps1') { if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $D))) { throw "werkzeuge\$D fehlt." } }
  $ZugangDatei = Join-Path $Instanzen 'zugang.txt'
  if (-not (Test-Path -LiteralPath $ZugangDatei)) { throw 'Bitte zuerst die Verwaltung auf 0.49.0 aktualisieren und starten.' }
  $Zugang = (Get-Content -LiteralPath $ZugangDatei -Raw).Trim()
  $Adresse = "http://127.0.0.1:$([int](Get-Content -LiteralPath (Join-Path $Instanzen 'verwaltung.json') -Raw -Encoding UTF8 | ConvertFrom-Json).port)"
  try { $V = (Ruf 'GET' 'instanzen').version } catch { throw "Die Verwaltung antwortet nicht unter $Adresse. Laeuft sie?" }
  if ([version]$V -lt [version]'0.49.0') { throw "Die Verwaltung hat Version $V. Bitte zuerst auf 0.49.0 aktualisieren." }

  Write-Host 'Helfer der Verwaltung einrichten'
  Write-Host ''
  Schritt 'App-Ordner absichern'
  Sichere-Ordner
  Schritt 'Helfer ablegen'
  Entferne-Helfer
  Lege-Ablage
  Schritt 'Aufgabe anlegen'
  Lege-Aufgabe $false
  Schritt 'Zusammenspiel mit der Verwaltung pruefen'
  if (-not (Probe)) {
    Write-Host '  Die Verwaltung kann ihn nicht selbst starten. Er sieht deshalb jede Minute nach.' -ForegroundColor Yellow
    Lege-Aufgabe $true
    if (-not (Probe)) { throw 'Der Helfer antwortet nicht.' }
  }
  Write-Host ''
  Write-Host 'Fertig. Alles Weitere geht jetzt auf der Seite der Verwaltung.' -ForegroundColor Green
  exit 0
} catch {
  Write-Host ''
  Write-Host "[FEHLER] $Gerade`: $($_.Exception.GetBaseException().Message)" -ForegroundColor Red
  $Log = Join-Path $Ablage 'helfer.log'
  if (Test-Path -LiteralPath $Log) { Get-Content -LiteralPath $Log -Tail 5 | ForEach-Object { Write-Host "    $_" } }
  exit 1
}
