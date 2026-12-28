# Laeuft jede Nacht als geplante Aufgabe "Family App NAS" unter dem Systemkonto.
# Meldet sich am NAS an, laesst nas-kopie.js kopieren und meldet sich wieder ab.
# Die Zugangsdaten liegen verschluesselt daneben, lesen duerfen sie nur System und Administratoren.
$ErrorActionPreference = 'Stop'
$Hier = $PSScriptRoot
$Zugang = Get-Content (Join-Path $Hier 'zugang.json') -Raw | ConvertFrom-Json
$Kopie = Join-Path $Hier 'nas-kopie.js'

function Entschluessele([string]$Text) {
  Add-Type -AssemblyName System.Security
  $Roh = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($Text), $null, 'LocalMachine')
  [Text.Encoding]::UTF8.GetString($Roh)
}

# New-SmbMapping scheitert unter dem Systemkonto mit Fehler 1312. Diese Windows-Funktion macht dasselbe wie "net use"
# ohne Laufwerk, das Passwort steht dabei in keiner Befehlszeile.
Add-Type -TypeDefinition @'
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class FamilyNas {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Quelle { public int Scope, Type, DisplayType, Usage; public string LocalName, RemoteName, Comment, Provider; }
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetAddConnection2W(ref Quelle q, string kennwort, string benutzer, int flags);
  [DllImport("mpr.dll", CharSet = CharSet.Unicode)] static extern int WNetCancelConnection2W(string name, int flags, bool force);
  public static int Verbinde(string ordner, string benutzer, string kennwort) {
    Quelle q = new Quelle();
    q.Type = 1;
    q.RemoteName = ordner;
    return WNetAddConnection2W(ref q, kennwort, benutzer, 4);
  }
  public static int Trenne(string ordner) { return WNetCancelConnection2W(ordner, 0, true); }
  public static string Text(int nummer) { return new Win32Exception(nummer).Message; }
}
'@

# 5 Zugriff verweigert, 86 falsches Kennwort, 1326 Anmeldung abgelehnt, 1327 bis 1331, 1907 und 1909 Konto gesperrt oder abgelaufen
$Abgelehnt = 5, 86, 1326, 1327, 1328, 1329, 1330, 1331, 1907, 1909
$KeinNetz = 51, 53, 59, 64, 121, 1203, 1231, 1232, 1236

# Liefert 0 oder die Fehlernummer von Windows.
function Verbinde([string]$Kennwort) {
  $Name = $Zugang.benutzer
  $Versuche = @($Name)
  if ($Name -notmatch '[\\@]') { $Versuche += ($Zugang.ordner.Split('\')[2] + '\' + $Name) }
  foreach ($Benutzer in $Versuche) {
    $Nummer = [FamilyNas]::Verbinde($Zugang.ordner, $Benutzer, $Kennwort)
    # Nur bei abgelehnter Anmeldung lohnt der zweite Versuch mit dem Namen des NAS davor.
    if ($Nummer -notin $Abgelehnt) { break }
  }
  $Nummer
}

# Liefert '' oder den Grund des Fehlschlags.
function Lauf {
  $Nummer = Verbinde (Entschluessele $Zugang.kennwort)
  if ($Nummer -ne 0) {
    $Grund = if ($Nummer -in $Abgelehnt) { 'anmeldung' } elseif ($Nummer -eq 67) { 'ordner' } elseif ($Nummer -in $KeinNetz) { 'verbindung' } else { 'windows' }
    $Text = "Windows-Fehler ${Nummer}: $([FamilyNas]::Text($Nummer))" -replace '"', "'"
    & $Zugang.node $Kopie --fehler $Grund $Zugang.status $Text | Out-Null
    return $Grund
  }
  try {
    $Mehr = @(); if ($Zugang.instanzen -and (Test-Path (Join-Path $Zugang.instanzen 'verwaltung.json'))) { $Mehr = @($Zugang.instanzen) }
    & $Zugang.node $Kopie $Zugang.quelle $Zugang.ordner $Zugang.status @Mehr | Out-Null
    if ($LASTEXITCODE -eq 0) { return '' }
    return 'kopie'
  } finally { [void][FamilyNas]::Trenne($Zugang.ordner) }
}

# Bei der Einrichtung nur ein Versuch, damit das Ergebnis gleich da ist.
$ProbeDatei = Join-Path $Hier 'probe'
$Probe = Test-Path $ProbeDatei
if ($Probe) { Remove-Item $ProbeDatei }
$Pausen = @(600, 3000)
for ($i = 0; ; $i++) {
  $Ergebnis = Lauf
  # Ein falsches Kennwort wird nicht wiederholt, sonst sperrt das NAS den Zugang.
  if (-not $Ergebnis) { exit 0 }
  if ($Probe -or $Ergebnis -eq 'anmeldung' -or $i -ge $Pausen.Count) { exit 1 }
  Start-Sleep -Seconds $Pausen[$i]
}
