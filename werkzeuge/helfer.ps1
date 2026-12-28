# Der Helfer der Verwaltung: laeuft als geplante Aufgabe "Family App Helfer" mit Systemrechten und erledigt, was die Verwaltung
# selbst nicht darf: Benutzerkonten, geplante Aufgaben, Firewall und die Kopie auf das NAS.
# Er kennt nur die festen Auftraege weiter unten. Jede Angabe kann von einer uebernommenen Verwaltung stammen und wird geprueft.
# In Ordnern, die die Verwaltung aendern darf, setzt er keine Rechte und schreibt nichts, sonst liesse er sich umleiten.
# Eingerichtet wird er mit helfer-einrichten-windows.cmd. Er liegt unter ProgramData, nur Administratoren koennen ihn aendern.
$ErrorActionPreference = 'Stop'
$Fassung = 1 # bei jeder Aenderung hier und in server/helfer.js erhoehen
$Hier = $PSScriptRoot
$Eingang = Join-Path $Hier 'eingang'
$Ausgang = Join-Path $Hier 'ausgang'
$Einstellung = Get-Content -LiteralPath (Join-Path $Hier 'einstellung.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$App = $Einstellung.app
$Node = $Einstellung.node
$Instanzen = Join-Path $App 'instanzen'
$Werkzeuge = Join-Path $App 'werkzeuge'
$Starter = Join-Path $Werkzeuge 'laeufer-start.js'
$Gruppe = 'Family App Instanzen'
$Kennzeichen = 'Family App: '
$FwErlaubt = 'Family App - Proxy zu den Instanzen'
$FwGesperrt = 'Family App - Instanzen nur ueber den Proxy'
$NasAufgabe = 'Family App NAS'
$NasAblage = Join-Path $env:ProgramData 'FamilyAppNAS'
$NasAlt = Join-Path $env:ProgramData 'FamilyAppNAS.alt'
$KontenMax = 50

function Schreibe($Text) {
  $Log = Join-Path $Hier 'helfer.log'
  if ((Test-Path -LiteralPath $Log) -and (Get-Item -LiteralPath $Log).Length -gt 500000) { Move-Item -LiteralPath $Log -Destination "$Log.alt" -Force }
  Add-Content -LiteralPath $Log -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Text" -Encoding UTF8
}
function Schreibe-Json($Pfad, $Daten) {
  [IO.File]::WriteAllText("$Pfad.neu", ($Daten | ConvertTo-Json -Depth 5 -Compress), (New-Object Text.UTF8Encoding $false))
  Move-Item -LiteralPath "$Pfad.neu" -Destination $Pfad -Force
}
function Ablehnen($Text) { throw [System.ArgumentException]::new($Text) }
# Windows gibt Dateien eines beendeten Programms manchmal erst nach einem Moment frei.
function Mehrfach([scriptblock]$Tun) {
  for ($i = 1; ; $i++) { try { & $Tun | Out-Null; return } catch { if ($i -ge 6) { throw }; Start-Sleep -Seconds 2 } }
}

# Rechte wie "Anmelden als Stapelverarbeitungsauftrag" lassen sich nur ueber diese Windows-Funktionen setzen.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
public static class KontenRecht {
  [StructLayout(LayoutKind.Sequential)] struct Text { public ushort Laenge; public ushort Maximum; public IntPtr Zeiger; }
  [StructLayout(LayoutKind.Sequential)] struct Angaben { public int Groesse; public IntPtr Wurzel; public IntPtr Name; public int Art; public IntPtr Schutz; public IntPtr Dienst; }
  [DllImport("advapi32.dll")] static extern uint LsaOpenPolicy(IntPtr system, ref Angaben angaben, uint zugriff, out IntPtr griff);
  [DllImport("advapi32.dll")] static extern uint LsaAddAccountRights(IntPtr griff, byte[] sid, Text[] rechte, uint anzahl);
  [DllImport("advapi32.dll")] static extern uint LsaRemoveAccountRights(IntPtr griff, byte[] sid, [MarshalAs(UnmanagedType.U1)] bool alle, Text[] rechte, uint anzahl);
  [DllImport("advapi32.dll")] static extern uint LsaEnumerateAccountRights(IntPtr griff, byte[] sid, out IntPtr rechte, out uint anzahl);
  [DllImport("advapi32.dll")] static extern uint LsaFreeMemory(IntPtr zeiger);
  [DllImport("advapi32.dll")] static extern uint LsaClose(IntPtr griff);
  [DllImport("advapi32.dll")] static extern int LsaNtStatusToWinError(uint status);
  static void Pruefe(uint status) { if (status != 0) throw new Win32Exception(LsaNtStatusToWinError(status)); }
  static byte[] Bytes(string sid) { SecurityIdentifier s = new SecurityIdentifier(sid); byte[] b = new byte[s.BinaryLength]; s.GetBinaryForm(b, 0); return b; }
  static IntPtr Oeffne() { Angaben a = new Angaben(); a.Groesse = Marshal.SizeOf(typeof(Angaben)); IntPtr g; Pruefe(LsaOpenPolicy(IntPtr.Zero, ref a, 0x811, out g)); return g; }
  public static bool Hat(string sid, string recht) {
    IntPtr g = Oeffne(); IntPtr liste = IntPtr.Zero;
    try {
      uint n; uint status = LsaEnumerateAccountRights(g, Bytes(sid), out liste, out n);
      if (LsaNtStatusToWinError(status) == 2) return false;
      Pruefe(status);
      for (int i = 0; i < n; i++) {
        Text t = (Text)Marshal.PtrToStructure(new IntPtr(liste.ToInt64() + i * Marshal.SizeOf(typeof(Text))), typeof(Text));
        if (Marshal.PtrToStringUni(t.Zeiger, t.Laenge / 2) == recht) return true;
      }
      return false;
    } finally { if (liste != IntPtr.Zero) LsaFreeMemory(liste); LsaClose(g); }
  }
  public static void Gib(string sid, string recht) {
    IntPtr g = Oeffne(); IntPtr z = Marshal.StringToHGlobalUni(recht);
    try {
      Text t = new Text(); t.Zeiger = z; t.Laenge = (ushort)(recht.Length * 2); t.Maximum = (ushort)(recht.Length * 2 + 2);
      Pruefe(LsaAddAccountRights(g, Bytes(sid), new Text[] { t }, 1));
    } finally { Marshal.FreeHGlobal(z); LsaClose(g); }
  }
  public static void NimmAlle(string sid) {
    IntPtr g = Oeffne();
    try { uint status = LsaRemoveAccountRights(g, Bytes(sid), true, null, 0); if (LsaNtStatusToWinError(status) != 2) Pruefe(status); } finally { LsaClose(g); }
  }
}
'@

# ---------- Angaben pruefen ----------
function Pruefe-Kennung($Id) { if ($Id -isnot [string] -or $Id -cnotmatch '\A[a-z0-9][a-z0-9-]{0,34}-[0-9a-f]{4}\z') { Ablehnen 'Kennung ungueltig' }; return $Id }

# ---------- Konto und Aufgabe ----------
# Benutzernamen duerfen hoechstens 20 Zeichen haben. Die letzten vier der Kennung machen ihn eindeutig.
function Kontoname($Id) { $Vorn = $Id.Substring(0, $Id.Length - 5); if ($Vorn.Length -gt 10) { $Vorn = $Vorn.Substring(0, 10).TrimEnd('-') }; "fam-$Vorn$($Id.Substring($Id.Length - 5))" }
function Aufgabe($Id) { "Family App Instanz $Id" }
function Eigene-Konten { @(Get-LocalUser | Where-Object { $_.Description -like "$Kennzeichen*" }) }
function Neues-Passwort {
  $Bytes = New-Object byte[] 32
  $Zufall = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $Zufall.GetBytes($Bytes)
  $Zufall.Dispose()
  return [Convert]::ToBase64String($Bytes) + 'aA1!' # der Anhang erfuellt nur die Regeln fuer Zeichenarten
}
function Lege-Konto($Id, $Passwort) {
  $Name = Kontoname $Id
  $Sicher = ConvertTo-SecureString $Passwort -AsPlainText -Force
  $Konto = Get-LocalUser -Name $Name -ErrorAction SilentlyContinue
  if ($Konto) {
    if ($Konto.Description -ne "$Kennzeichen$Id") { throw "Das Konto $Name gibt es schon, es stammt aber nicht von der Family App." }
    Set-LocalUser -Name $Name -Password $Sicher
  } else {
    $Konto = New-LocalUser -Name $Name -Password $Sicher -Description "$Kennzeichen$Id" -PasswordNeverExpires -UserMayNotChangePassword
  }
  $Sid = $Konto.SID.Value
  if (-not (Get-LocalGroupMember -Group $Gruppe | Where-Object { $_.SID.Value -eq $Sid })) { Add-LocalGroupMember -Group $Gruppe -Member $Konto }
  # Nur fuer die Aufgabe, nie zum Anmelden am Bildschirm.
  foreach ($R in 'SeBatchLogonRight', 'SeDenyInteractiveLogonRight', 'SeDenyRemoteInteractiveLogonRight') { if (-not [KontenRecht]::Hat($Sid, $R)) { [KontenRecht]::Gib($Sid, $R) } }
  return $Sid
}
# Windows will beim Anlegen einmal das Passwort sehen. Mit S4U (2) wird es nicht aufbewahrt, danach kennt es niemand mehr.
function Lege-Aufgabe($Id, $Passwort) {
  $Benutzer = "$env:COMPUTERNAME\$(Kontoname $Id)"
  $Dienst = New-Object -ComObject 'Schedule.Service'
  $Dienst.Connect()
  $Neu = $Dienst.NewTask(0)
  $Neu.RegistrationInfo.Description = "Betreibt die Instanz $Id der Family App unter ihrem eigenen Konto."
  $Neu.Principal.UserId = $Benutzer
  $Neu.Principal.LogonType = 2
  $Neu.Principal.RunLevel = 0
  $Neu.Settings.ExecutionTimeLimit = 'PT0S' # sonst beendet Windows die App nach drei Tagen
  $Neu.Settings.MultipleInstances = 2
  $Neu.Settings.StartWhenAvailable = $true
  $Neu.Settings.RestartCount = 10
  $Neu.Settings.RestartInterval = 'PT1M'
  $Neu.Settings.DisallowStartIfOnBatteries = $false
  $Neu.Settings.StopIfGoingOnBatteries = $false
  [void]$Neu.Triggers.Create(8) # beim Start von Windows
  $Tun = $Neu.Actions.Create(0)
  $Tun.Path = $Node
  $Tun.Arguments = "`"$Starter`" `"$(Join-Path $Instanzen $Id)`""
  $Tun.WorkingDirectory = $Werkzeuge
  [void]$Dienst.GetFolder('\').RegisterTaskDefinition((Aufgabe $Id), $Neu, 6, $Benutzer, $Passwort, 2)
}
function Entferne-Aufgabe($Id) {
  if (Get-ScheduledTask -TaskName (Aufgabe $Id) -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName (Aufgabe $Id); Unregister-ScheduledTask -TaskName (Aufgabe $Id) -Confirm:$false }
}
function Entferne-Konto($Id) {
  $Name = Kontoname $Id
  $Konto = Get-LocalUser -Name $Name -ErrorAction SilentlyContinue
  if (-not $Konto -or $Konto.Description -ne "$Kennzeichen$Id") { return }
  $Sid = $Konto.SID.Value
  [KontenRecht]::NimmAlle($Sid)
  try { Mehrfach { Get-CimInstance Win32_UserProfile -Filter "SID='$Sid'" | Remove-CimInstance } } catch { Schreibe "Benutzerordner von $Name noch in Benutzung" }
  Remove-LocalUser -Name $Name
  return $Sid
}
function Entferne-Alles($Id) { Entferne-Aufgabe $Id; Entferne-Konto $Id }

# ---------- Firewall ----------
function Entferne-Regeln { Get-NetFirewallRule -DisplayName $FwErlaubt, $FwGesperrt -ErrorAction SilentlyContinue | Remove-NetFirewallRule }
# Sperrt die Ports fuer alle ausser dem Proxy. Verbindungen innerhalb des Rechners betrifft das nicht.
function Setze-Regeln([int[]]$Ports, [Net.IPAddress]$Ip) {
  $B = $Ip.GetAddressBytes()
  $Zahl = ([uint64]$B[0] * 16777216) + ([uint64]$B[1] * 65536) + ([uint64]$B[2] * 256) + [uint64]$B[3]
  $AlsText = { param($Z) '{0}.{1}.{2}.{3}' -f [Math]::Floor($Z / 16777216), ([Math]::Floor($Z / 65536) % 256), ([Math]::Floor($Z / 256) % 256), ($Z % 256) }
  $Andere = @("1.0.0.0-$(& $AlsText ($Zahl - 1))", "$(& $AlsText ($Zahl + 1))-255.255.255.254", '2000::/3', 'fc00::/7', 'fe80::/10')
  $Texte = @($Ports | ForEach-Object { [string]$_ })
  Entferne-Regeln
  New-NetFirewallRule -DisplayName $FwErlaubt -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Texte -RemoteAddress $Ip.ToString() -Profile Any | Out-Null
  New-NetFirewallRule -DisplayName $FwGesperrt -Direction Inbound -Action Block -Protocol TCP -LocalPort $Texte -RemoteAddress $Andere -Profile Any | Out-Null
}

# ---------- NAS ----------
function Nas-Status {
  $V = Join-Path $Instanzen 'verwaltung.json'
  $Uebernommen = (Test-Path -LiteralPath $V) -and [bool](Get-Content -LiteralPath $V -Raw -Encoding UTF8 | ConvertFrom-Json).uebernommen
  if ($Uebernommen -or -not (Test-Path -LiteralPath (Join-Path $App 'backup'))) { Join-Path $Instanzen 'nas.json' } else { Join-Path (Join-Path $App 'steuerung') 'nas.json' }
}
function Nas-Zugang($Ort) { $P = Join-Path $Ort 'zugang.json'; if (Test-Path -LiteralPath $P) { Get-Content -LiteralPath $P -Raw | ConvertFrom-Json } }
function Entferne-Nas-Aufgabe {
  if (Get-ScheduledTask -TaskName $NasAufgabe -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $NasAufgabe; Unregister-ScheduledTask -TaskName $NasAufgabe -Confirm:$false }
}
function Lege-Nas-Aufgabe {
  Entferne-Nas-Aufgabe
  $PowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $Aktion = New-ScheduledTaskAction -Execute $PowerShell -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$(Join-Path $NasAblage 'nas-aufgabe.ps1')`"" -WorkingDirectory $NasAblage
  $Konto = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount
  $Optionen = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $NasAufgabe -Action $Aktion -Trigger (New-ScheduledTaskTrigger -Daily -At '03:30') -Principal $Konto -Settings $Optionen -Description 'Kopiert die Backups der Family App jede Nacht auf das NAS.' | Out-Null
}
# Nur Administratoren und das System kommen hinein. Erst absperren, dann fuellen.
function Neue-Ablage($Ort) {
  New-Item -ItemType Directory -Path $Ort | Out-Null
  & icacls.exe $Ort /setowner '*S-1-5-32-544' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Der Ordner fuer die Zugangsdaten liess sich nicht absichern.' }
  & icacls.exe $Ort /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Der Ordner fuer die Zugangsdaten liess sich nicht absichern.' }
}
# Der Browser hat das Passwort mit dem oeffentlichen Schluessel dieses Helfers verschluesselt. Lesen kann es nur er.
function Entschluessele-Passwort($Text) {
  if ($Text -isnot [string] -or $Text.Length -gt 1000 -or $Text -notmatch '\A[A-Za-z0-9+/=]+\z') { Ablehnen 'Passwort ungueltig' }
  $Rsa = New-Object Security.Cryptography.RSACryptoServiceProvider
  try {
    $Rsa.PersistKeyInCsp = $false
    $Rsa.FromXmlString((Get-Content -LiteralPath (Join-Path $Hier 'schluessel.xml') -Raw))
    try { return , $Rsa.Decrypt([Convert]::FromBase64String($Text), $true) } catch { Ablehnen 'Passwort nicht lesbar' }
  } finally { $Rsa.Dispose() }
}
function Nas-Einrichten($D) {
  if ($D.folder -isnot [string] -or $D.folder.Length -gt 200 -or $D.folder -notmatch '\A\\\\[^\\:*?"<>|\x00-\x1f]+\\[^\\:*?"<>|\x00-\x1f]+\z') { Ablehnen 'Ordner ungueltig' }
  if ($D.user -isnot [string] -or $D.user.Length -gt 100 -or $D.user -notmatch '\A[^"\x00-\x1f]+\z') { Ablehnen 'Benutzer ungueltig' }
  $Bisher = Nas-Zugang $NasAblage
  if ($D.keep -eq $true) {
    if (-not $Bisher) { Ablehnen 'Es gibt noch kein gespeichertes Passwort' }
    # Sonst liesse sich das gespeicherte Passwort an einen fremden Rechner schicken.
    if ($Bisher.ordner.Split('\')[2] -ne $D.folder.Split('\')[2] -or $Bisher.benutzer -ne $D.user) { Ablehnen 'Fuer ein anderes NAS oder einen anderen Benutzer bitte das Passwort eingeben' }
    $Kennwort = $Bisher.kennwort
  } else {
    Add-Type -AssemblyName System.Security
    $Klar = Entschluessele-Passwort $D.secret
    if (-not $Klar.Length) { Ablehnen 'Passwort fehlt' }
    $Kennwort = [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($Klar, $null, 'LocalMachine'))
    [Array]::Clear($Klar, 0, $Klar.Length)
  }
  Entferne-Nas-Aufgabe
  # Die bisherige Einrichtung bleibt beiseite, bis die Probekopie geklappt hat.
  if (Test-Path -LiteralPath $NasAblage) {
    if (Test-Path -LiteralPath $NasAlt) { Mehrfach { Remove-Item -LiteralPath $NasAlt -Recurse -Force } }
    Mehrfach { Move-Item -LiteralPath $NasAblage -Destination $NasAlt }
  }
  try {
    Neue-Ablage $NasAblage
    Copy-Item -LiteralPath (Join-Path $Hier 'nas-kopie.js'), (Join-Path $Hier 'nas-aufgabe.ps1') -Destination $NasAblage
    $Json = [ordered]@{ ordner = $D.folder; benutzer = $D.user; kennwort = $Kennwort; quelle = (Join-Path $App 'backup'); status = (Nas-Status); instanzen = $Instanzen; node = $Node } | ConvertTo-Json
    Set-Content -LiteralPath (Join-Path $NasAblage 'zugang.json') -Value $Json -Encoding Unicode
    New-Item -ItemType File -Path (Join-Path $NasAblage 'probe') | Out-Null
    Lege-Nas-Aufgabe
    Start-ScheduledTask -TaskName $NasAufgabe
  } catch { Nas-Zuruecknehmen; throw }
}
function Nas-Zuruecknehmen {
  Entferne-Nas-Aufgabe
  if (Test-Path -LiteralPath $NasAblage) { Mehrfach { Remove-Item -LiteralPath $NasAblage -Recurse -Force } }
  if (Test-Path -LiteralPath $NasAlt) { Mehrfach { Move-Item -LiteralPath $NasAlt -Destination $NasAblage }; Lege-Nas-Aufgabe }
}

# ---------- Auftraege ----------
function Erledige($Auftrag, $D) {
  switch -CaseSensitive -Exact ($Auftrag) {
    'probe' { return @{ konto = [Security.Principal.WindowsIdentity]::GetCurrent().Name } }
    'konto-an' {
      $Id = Pruefe-Kennung $D.id
      if ((Eigene-Konten).Count -ge $KontenMax) { Ablehnen 'Zu viele Konten' }
      if (-not (Test-Path -LiteralPath (Join-Path $Instanzen $Id) -PathType Container)) { Ablehnen 'Diese Instanz gibt es nicht' }
      $Passwort = Neues-Passwort
      $Sid = Lege-Konto $Id $Passwort
      Entferne-Aufgabe $Id
      Lege-Aufgabe $Id $Passwort
      return @{ sid = $Sid; name = (Kontoname $Id) }
    }
    'konto-start' { $Id = Pruefe-Kennung $D.id; Start-ScheduledTask -TaskName (Aufgabe $Id); return @{} }
    'konto-stopp' { $Id = Pruefe-Kennung $D.id; if (Get-ScheduledTask -TaskName (Aufgabe $Id) -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName (Aufgabe $Id) }; return @{} }
    'konto-weg' { return @{ sid = (Entferne-Alles (Pruefe-Kennung $D.id)) } }
    # Entfernt Konten von Instanzen, die nicht mehr genannt werden, und uebrig gebliebene Benutzerordner frueherer Konten.
    'aufraeumen' {
      $Bekannt = @($D.ids | ForEach-Object { Pruefe-Kennung $_ })
      $Weg = @()
      foreach ($K in Eigene-Konten) {
        $Id = $K.Description.Substring($Kennzeichen.Length)
        if ($Bekannt -ccontains $Id -or $Id -cnotmatch '\A[a-z0-9][a-z0-9-]{0,34}-[0-9a-f]{4}\z') { continue }
        [void](Entferne-Alles $Id)
        $Weg += $Id
      }
      $Muster = '\A' + [regex]::Escape((Join-Path (Split-Path -Parent $env:PUBLIC) 'fam-')) + '([a-z0-9-]+-[0-9a-f]{4}|probe-[ab])(\.[A-Za-z0-9.-]+)?\z'
      $Sids = @(Get-LocalUser | ForEach-Object { $_.SID.Value })
      foreach ($P in @(Get-CimInstance Win32_UserProfile | Where-Object { $_.LocalPath -match $Muster -and $Sids -notcontains $_.SID -and -not $_.Loaded })) { try { $P | Remove-CimInstance } catch { Schreibe "Benutzerordner $($P.LocalPath) noch in Benutzung" } }
      return @{ weg = $Weg }
    }
    'firewall' {
      $Ports = @($D.ports)
      if (-not $Ports.Count) { Entferne-Regeln; Remove-Item -LiteralPath (Join-Path $Hier 'firewall.json') -Force -ErrorAction SilentlyContinue; return @{} }
      # Fernwartung laesst sich so nicht aussperren.
      foreach ($P in $Ports) { if ($P -isnot [int] -and $P -isnot [long] -or $P -lt 1024 -or $P -gt 65535 -or $P -in 3389, 5985, 5986) { Ablehnen 'Port ungueltig' } }
      if ($Ports.Count -gt 200 -or $D.proxy -isnot [string] -or $D.proxy -notmatch '\A\d{1,3}(\.\d{1,3}){3}\z') { Ablehnen 'Adresse ungueltig' }
      $Ip = $null
      if (-not [Net.IPAddress]::TryParse($D.proxy, [ref]$Ip) -or $Ip.ToString() -ne $D.proxy -or $Ip.GetAddressBytes()[0] -in 0, 127 -or $Ip.GetAddressBytes()[0] -ge 224) { Ablehnen 'Adresse ungueltig' }
      Setze-Regeln $Ports $Ip
      Schreibe-Json (Join-Path $Hier 'firewall.json') @{ proxy = $D.proxy; ports = [int[]]$Ports }
      return @{}
    }
    'nas-einrichten' { Nas-Einrichten $D; return @{} }
    'nas-bestaetigen' { if (Test-Path -LiteralPath $NasAlt) { Mehrfach { Remove-Item -LiteralPath $NasAlt -Recurse -Force } }; return @{} }
    'nas-verwerfen' { Nas-Zuruecknehmen; return @{} }
    'nas-start' { if (-not (Get-ScheduledTask -TaskName $NasAufgabe -ErrorAction SilentlyContinue)) { Ablehnen 'Die Kopie ist nicht eingerichtet' }; New-Item -ItemType File -Path (Join-Path $NasAblage 'probe') -Force | Out-Null; Start-ScheduledTask -TaskName $NasAufgabe; return @{} }
    'nas-entfernen' { Entferne-Nas-Aufgabe; foreach ($O in $NasAblage, $NasAlt) { if (Test-Path -LiteralPath $O) { Mehrfach { Remove-Item -LiteralPath $O -Recurse -Force } } }; return @{} }
    default { Ablehnen 'Unbekannter Auftrag' }
  }
}
# Was die Verwaltung wissen darf. Kein Passwort, auch nicht verschluesselt.
function Melde-Stand {
  $Nas = Nas-Zugang $NasAblage
  $Fw = Join-Path $Hier 'firewall.json'
  Schreibe-Json (Join-Path $Ausgang 'stand.json') @{
    fassung = $Fassung; schluessel = $Einstellung.schluessel
    nas = $(if ($Nas) { @{ folder = $Nas.ordner; user = $Nas.benutzer } } else { $null })
    firewall = $(if (Test-Path -LiteralPath $Fw) { Get-Content -LiteralPath $Fw -Raw | ConvertFrom-Json } else { $null })
  }
}

function Bearbeite($Datei) {
  $Nr = $Datei.BaseName
  $Antwort = $null
  $Name = '?'
  try {
    if ($Datei.Length -gt 20000 -or ($Datei.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Ablehnen 'Auftrag ungueltig' }
    $Roh = [IO.File]::ReadAllText($Datei.FullName)
    Remove-Item -LiteralPath $Datei.FullName -Force
    if ($Datei.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddMinutes(-5)) { Ablehnen 'Auftrag veraltet' }
    try { $A = $Roh | ConvertFrom-Json } catch { Ablehnen 'Auftrag nicht lesbar' }
    if ($A.auftrag -isnot [string] -or $A.auftrag -cnotmatch '\A[a-z-]{1,30}\z') { Ablehnen 'Auftrag ungueltig' }
    $Name = $A.auftrag
    $Antwort = @{ ok = $true; wert = (Erledige $Name $A.daten) }
    Schreibe "$Name erledigt"
  } catch {
    $Antwort = @{ ok = $false; fehler = [string]$_.Exception.GetBaseException().Message.Trim() }
    Schreibe "$Name fehlgeschlagen: $($Antwort.fehler) (Zeile $($_.InvocationInfo.ScriptLineNumber))"
    if (Test-Path -LiteralPath $Datei.FullName) { Remove-Item -LiteralPath $Datei.FullName -Force -ErrorAction SilentlyContinue }
  }
  Melde-Stand
  Schreibe-Json (Join-Path $Ausgang "$Nr.json") $Antwort
}

# Bleibt nach dem letzten Auftrag kurz da, weil meist gleich der naechste kommt.
$Bis = (Get-Date).AddSeconds($(if ($env:FAMILY_HELFER_KURZ) { 1 } else { 15 }))
Get-ChildItem -LiteralPath $Ausgang -File | Where-Object { $_.Name -ne 'stand.json' -and $_.LastWriteTime -lt (Get-Date).AddHours(-1) } | Remove-Item -Force
while ((Get-Date) -lt $Bis) {
  $Dran = @(Get-ChildItem -LiteralPath $Eingang -File -Force | Where-Object { $_.Name -cmatch '\A[0-9a-f]{24}\.json\z' } | Sort-Object LastWriteTime | Select-Object -First 1)
  if (-not $Dran.Count) { Start-Sleep -Milliseconds 300; continue }
  Bearbeite $Dran[0]
  $Bis = (Get-Date).AddSeconds($(if ($env:FAMILY_HELFER_KURZ) { 1 } else { 15 }))
}
