# Einrichten und betreiben

Installation, Autostart, NGINX, mehrere Instanzen, Backup, Updates und Notfälle. Wer die App nur benutzt, findet alles Nötige in der App unter „?“.

## Starten

Voraussetzung ist Node.js ab 22.13 (LTS von https://nodejs.org). Im Paket aus den [Releases](../../../releases) liegen alle Module bei, ein `npm install` ist nicht nötig. Wer das Repository klont, führt einmal `npm ci --omit=dev` aus.

| System | Datei |
|---|---|
| Windows | `start-windows.cmd` |
| Linux | `./start-linux.sh` |
| macOS | `start-macos.command` |

Beim ersten Start fragt das Fenster nach Port und Subdomain. Danach zeigt es einen achtstelligen Einrichtungscode, mit dem du im Browser das erste Konto anlegst.

**Verschlüsselte Instanz:** Vor dem ersten Start eine `config.json` mit `"encrypted": true` anlegen, zum Beispiel `{ "port": 8101, "publicUrl": "https://familie.example.de", "encrypted": true }`. Daten, Anhänge und Backups liegen dann verschlüsselt auf dem Server. Umstellen geht später nicht. Beim Einrichten zeigt die App einmal einen Notfallcode: ausdrucken und sicher aufbewahren.

## Automatisch mit Windows starten

1. Die App einmal mit `start-windows.cmd` eingerichtet haben und das Startfenster mit Strg+C beenden.
2. `autostart-einrichten-windows.cmd` doppelklicken und die Frage nach Administratorrechten bestätigen.

Danach läuft die App ohne Fenster im Hintergrund. Meldungen stehen in `protokoll/app.log`. `start-windows.cmd` wird dann nicht mehr gebraucht. Rückgängig macht es `autostart-entfernen-windows.cmd`.

Neu starten lässt sich die App im Hintergrund, indem man eine Datei `steuerung/befehl.txt` mit dem Wort `neustart` anlegt.

Unter Linux genügt eine systemd-Unit, Benutzer und Pfade bitte anpassen:

```ini
[Unit]
Description=Family App
After=network-online.target

[Service]
User=family
WorkingDirectory=/opt/family-app
ExecStart=/usr/bin/node server/start.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

## Instanzen für Freunde und Familie

`verwaltung-windows.cmd` (Linux `./verwaltung-linux.sh`, macOS `verwaltung-macos.command`) startet die Verwaltung und öffnet ihre Seite. Sie ist nur an diesem Rechner erreichbar und darf nicht über IIS oder NGINX veröffentlicht werden. Der Browser braucht einmal Zugang: Den bekommt er, wenn du die Seite über das Startskript öffnest, auch während die Verwaltung schon läuft. Sonst fragt sie nach dem Schlüssel aus `instanzen/zugang.txt`. Diese Datei nicht weitergeben.

**Hilfe:** Der Knopf „Hilfe“ auf der Seite erklärt alle Funktionen, jedes Skript und was bei Fehlern zu tun ist.

**Helfer (Windows):** `helfer-einrichten-windows.cmd` einmal starten und die Administratorrechte bestätigen. Danach gibst du auf der Seite der Verwaltung jeder Instanz ihr eigenes Windows-Konto, damit sie auch bei einem Einbruch nicht an die Daten der anderen kommt. Neue Instanzen bekommen es von selbst. Die Firewall passt sich an, und unter „Kopie auf dem NAS“ richtest du die nächtliche Kopie ein. Entfernen geht mit `helfer-entfernen-windows.cmd`, Eingerichtetes läuft dann weiter.

Unter „Adresse des Proxys und Zugriff“ legst du fest, dass alle Instanzen nur noch über den Nginx Proxy Manager erreichbar sind.

1. „Neue Instanz“: Name, Subdomain und Port eingeben.
2. Die angezeigten Werte im Nginx Proxy Manager eintragen, den Port in der Firewall für den Proxy erlauben.
3. Die Einladung kopieren und verschicken. Das erste Konto legt die Familie selbst an.

Schließt du das Fenster, enden alle Instanzen. Damit sie mit Windows starten, auf der Seite „Autostart einrichten“ wählen oder `verwaltung-autostart-einrichten-windows.cmd` ausführen. Einmal genügt, auch für spätere Instanzen. Unter Linux genügt eine zweite systemd-Unit wie oben mit `ExecStart=/usr/bin/node server/start.js --verwaltung`. Alles liegt im Ordner `instanzen`, bei einem Update bleibt er erhalten.

**Update:** Die Verwaltung sucht einmal am Tag bei GitHub nach einer neuen Version, auf Wunsch sofort mit „Jetzt nach Updates suchen“. „Herunterladen und prüfen“ lädt sie, vergleicht die Prüfsumme und startet sie zur Probe. Danach erst eine Instanz, dann die übrigen und zuletzt die Verwaltung aktualisieren. Von selbst wird nichts eingespielt. Von Hand geht es auch: `update-VERSION.zip` von GitHub in `instanzen/updates` legen und „Version prüfen“ wählen. Versionen vor 0.58.0 können noch nicht selbst suchen, dort die ZIP-Datei einmal so ablegen.

**Umzug, Löschen, Wiederherstellen vom NAS** und die Übernahme deiner eigenen App erklärt die Seite Schritt für Schritt. Nach dem Einrichten der ersten Instanz und nach der Übernahme einmal „Kopie auf dem NAS“ öffnen und die Angaben neu speichern, damit alle Instanzen aufs NAS kommen.

## Schulferien

Der Server lädt die Ferien von `openholidaysapi.org` und braucht dafür ausgehend HTTPS (443). Das Bundesland steht unter „Verwaltung“, „Feiertage und Ferien“, ohne Auswahl gelten nur die bundesweiten Feiertage. Daten: [OpenHolidays API](https://www.openholidaysapi.org), Lizenz [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## Port oder Subdomain ändern

`config.json` bearbeiten und die App neu starten:

```json
{ "port": 8090, "host": "0.0.0.0", "publicUrl": "https://familie.example.de" }
```

`publicUrl` muss genau die Adresse sein, unter der ihr die App öffnet. Ohne https-Adresse gibt es keine Benachrichtigungen.

## Nginx Proxy Manager

1. Die Subdomain im DNS auf euren Anschluss zeigen lassen.
2. **Proxy Host** anlegen: Domain = Subdomain, Scheme `http`, Forward Hostname/IP = IP des App-Servers, Forward Port = Port der App.
3. „Websockets Support“ einschalten (für den Live-Abgleich), „Cache Assets“ ausgeschaltet lassen.
4. Unter **SSL** ein Let's-Encrypt-Zertifikat anfordern und „Force SSL“ einschalten.

Läuft NGINX auf einem anderen Rechner, muss die Firewall des App-Servers den Port für dessen IP erlauben. Den App-Port nicht im Router freigeben, nach außen gehören nur 80 und 443 zu NGINX.

Bei NGINX ohne Oberfläche. `client_max_body_size` ist für Anhänge nötig, sonst lässt NGINX höchstens 1 MB durch. Meldet die App im Nginx Proxy Manager zu große Dateien, dieselbe Zeile dort unter „Advanced“ eintragen:

```nginx
location / {
    client_max_body_size 20m;
    proxy_pass http://192.168.0.10:8090;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Trage danach die IP-Adresse des NGINX ein, in der Verwaltung der Instanzen unter „Adresse des Proxys“, sonst in `config.json` als `"proxy": "192.168.0.10"`. Ändert sie sich, muss sie auch dort geändert werden.

## iPhone

Mit Bildern: [familyapp.pro/anleitung.html](https://familyapp.pro/anleitung.html)

1. Subdomain in Safari öffnen, „Teilen“ (je nach iPhone erst über das Symbol links neben der Adresse oder „⋯“), „Mehr anzeigen“, „Zum Home-Bildschirm“, „Hinzufügen“.
2. App über das neue Symbol öffnen und anmelden.
3. Unten auf „Mehr“, dann „Ich“, „Benachrichtigungen einschalten“, danach testen.

## Android

1. Subdomain in Chrome öffnen, „⋮“, „Installieren und Verknüpfung erstellen“, „Installieren“, bestätigen. Auf manchen Handys heißt der Eintrag „App installieren“ oder „Zum Startbildschirm hinzufügen“.
2. App öffnen, anmelden und unter „Mehr“, „Ich“ die Benachrichtigungen einschalten.

Der Server braucht für iPhones ausgehend Zugriff auf `*.push.apple.com` und für Chrome unter Android auf `fcm.googleapis.com`, jeweils Port 443.

## Ohne Verbindung

Die App startet auch offline und zeigt den zuletzt geladenen Stand, nur zum Ansehen. Oben steht dann ein Hinweis mit der Uhrzeit. Einkaufsartikel lassen sich abhaken, die Haken überträgt die App später. Voraussetzung ist die https-Adresse und dass die App auf dem Gerät vorher einmal mit Verbindung offen war. Beim Abmelden löscht die App den Stand vom Gerät.

## Dokumentensafe

Am Handy unter „Mehr“, „Safe“, am Computer links in der Leiste. Einrichten kann ihn, wer die Familie verwaltet. Verschlüsselt wird auf dem Gerät, dafür muss die App über HTTPS geöffnet sein. **Den Notfallcode ausdrucken und sicher aufbewahren:** Sind alle Safe-Passwörter und der Code weg, lassen sich die Dokumente nicht mehr öffnen, auch nicht auf dem Server.

## Daten, Backup, Update

Alles liegt im Ordner `data`. Jede Nacht kurz nach 3 Uhr legt die App im laufenden Betrieb ein Backup in `backup` an, samt `config.json` und Anhängen. Aufgehoben werden die letzten drei Nächte, das letzte von Sonntag auf Montag und das letzte von Hand erstellte, dazu sieben Tage lang das vor dem letzten Aufräumen. Den Stand zeigt „Verwaltung“, „Backup“.

**Neue App aus einem Backup:** Auf der Einrichtungsseite „Aus einem Backup einrichten“ wählen, statt ein Konto anzulegen. Nötig sind der Einrichtungscode, die ZIP-Datei und ein Verwalterkonto oder der Notfallcode aus der Zeit des Backups.

**Lesbare Fassung:** Beim Herunterladen „Zum Lesen“ wählen. Jede Person bekommt unter „Ich“ ihre eigenen Daten.

**Herunterladen und zurückspielen in der App:** „Verwaltung“, „Backup“, ein Backup antippen. Zurückspielen geht auch aus einer ZIP-Datei oder einem Ordner auf dem Gerät, etwa vom NAS. Beides verlangt das eigene Passwort. Der Stand direkt vorher bleibt sieben Tage gesichert und lässt sich in der App zurückholen.

**Zurückspielen auf dem Server,** wenn die App nicht mehr startet oder sich niemand anmelden kann: `wiederherstellen-windows.cmd`, `./wiederherstellen-linux.sh` oder `wiederherstellen-macos.command` starten und ein Backup auswählen. Die App wird dafür angehalten und danach wieder gestartet. Der bisherige Stand wird vorher nach `sicherung` kopiert. `config.json` bleibt unverändert, eine Kopie liegt im Backup.

**Wichtig:** `backup` liegt auf derselben Festplatte. Gegen einen Defekt hilft nur eine zusätzliche Kopie an einem anderen Ort.

**Kopie auf ein NAS (Windows):**

1. Auf dem NAS einen eigenen Benutzer ohne Administratorrechte und einen freigegebenen Ordner anlegen, in dem nur dieser Benutzer lesen und schreiben darf.
2. In der Verwaltung „Kopie auf dem NAS“ öffnen oder, ohne Verwaltung, auf dem Server `nas-einrichten-windows.cmd` doppelklicken und Ordner (`\\ADRESSE\ORDNER`), Benutzer und Passwort eingeben. Eine Probekopie zeigt sofort, ob es klappt.

Danach kopiert die Windows-Aufgabe „Family App NAS“ jede Nacht um 3:30 Uhr und hebt dort 14 Nächte und je ein Backup aus sechs Monaten auf. Hat sich das Passwort geändert, das Skript noch einmal starten. `nas-entfernen-windows.cmd` schaltet die Kopie ab, die Backups auf dem NAS bleiben liegen. Unter Linux und macOS den Ordner `backup` mit eigenen Mitteln kopieren, etwa mit `rsync`.

**Vom NAS zurückspielen ohne die App:** Auf dem NAS liegt alles im Unterordner `family-app`. Den Ordner der gewünschten Nacht, zum Beispiel `2027-01-15`, in den Ordner `backup` der App kopieren und den Inhalt von `anhaenge` nach `backup\anhaenge`. Dann gleich das Wiederherstellen starten und diese Nacht auswählen. Auf einem neuen Server vorher die App einrichten und einmal starten.

**Meldet die App fehlende Schreibrechte,** einmal `autostart-einrichten-windows.cmd` ausführen.

**Update:** Die App beenden und die neuen Dateien darüberkopieren. Mit Autostart beendet und startet man sie über `steuerung/befehl.txt` mit `stopp` und `start`. `data` und `config.json` sind im ZIP nicht enthalten und bleiben erhalten.

## Passwort vergessen

Wer die Familie verwaltet, kann neue Passwörter vergeben. Hat sich diese Person selbst ausgesperrt, im App-Ordner ausführen:

```
node server/start.js --passwort BENUTZERNAME
```

Vergibt jemand so ein neues Passwort, richtet die Person ihre Passkeys unter „Ich“ neu ein. Dasselbe gilt für alle, wenn die App eine andere Subdomain bekommt.

Nach 20 falschen Passwörtern in 24 Stunden ist ein Konto gesperrt, bis die Versuche verfallen. In der Verwaltung der Instanzen hebt „Anmeldesperren aufheben“ das auf, ohne Verwaltung ein Neustart der App.

Bei einer verschlüsselten Instanz geht der Befehl nicht. Dort hilft auf der Anmeldeseite „Mit Notfallcode anmelden“.

## Technik

Abläufe und Bedingungen stehen in [TECHNIK.md](TECHNIK.md).
