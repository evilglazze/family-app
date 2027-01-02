# Technische Dokumentation

Beschreibt Abläufe und Bedingungen der Family App. Wird mit jedem Paket fortgeschrieben und liegt jedem ZIP bei. Installation und Betrieb stehen in `BETRIEB.md`.

**Stand:** Version 0.77.0

## 1. Überblick

```
iPhone / Browser --https--> NGINX (Subdomain, Let's Encrypt) --http--> Node.js (Port aus config.json)
                                                                        |-- data/family.db (SQLite), data/anhaenge
                                                                        |-- https --> Push-Dienst (Apple, Google, ...)
                                                                        '-- https --> openholidaysapi.org (Schulferien), open-meteo.com (Wetter), brightsky.dev (Warnungen)
```

- Ein Node.js-Prozess liefert Oberfläche und API aus. Ein zweiter, der Wächter, startet und überwacht ihn.
- Direkte Abhängigkeiten sind `web-push` (Benachrichtigungen) und `ws` (Live-Abgleich). Sie liegen samt Untermodulen in `node_modules` bei, nichts muss kompiliert werden. Alle fremden Bausteine mit Version stehen in `docs/sbom.cyclonedx.json`, ein Test vergleicht die Liste mit dem, was beiliegt.
- SQLite ist in Node.js eingebaut (`node:sqlite`). Daher die Mindestversion 22.13.

| Datei | Aufgabe |
|---|---|
| `start-windows.cmd`, `start-linux.sh`, `start-macos.command` | Prüfen, ob Node.js da ist, und rufen `server/start.js` auf |
| `autostart-*-windows.cmd`, `werkzeuge/autostart-windows.ps1` | Automatischen Start unter Windows einrichten oder entfernen |
| `server/start.js` | Prüft die Node-Version, startet den Wächter oder mit `--direkt` die App |
| `server/waechter.js` | Überwacht die App, nimmt Befehle an, schreibt das Protokoll |
| `server/main.js` | Serverstart, Einrichtungscode, Passwort-Notfall, sauberes Beenden |
| `server/config.js` | Liest und prüft `config.json`, fragt beim ersten Start |
| `server/db.js` | Öffnet die Datenbank, führt Migrationen aus |
| `server/auth.js` | Passwörter, Sitzungen, Bremse gegen Passwortraten |
| `server/push.js` | Schlüssel, erlaubte Push-Dienste, Versand |
| `server/app.js` | API, Rechteprüfung, Auslieferung der Dateien aus `public` |
| `server/listen.js` | API für Einkaufslisten |
| `server/packlisten.js` | Packlisten, Vorlagen und ihre Erinnerung |
| `verwaltung-windows.cmd`, `verwaltung-linux.sh`, `verwaltung-macos.command` | Starten die Verwaltung der Instanzen und öffnen ihre Seite |
| `verwaltung-autostart-einrichten-windows.cmd`, `verwaltung-autostart-entfernen-windows.cmd` | Verwaltung mit Windows starten, Aufgabe „Family App Verwaltung“ |
| `server/betreuer.js` | Startet und überwacht eine App als Unterprozess, benutzt vom Wächter und von der Verwaltung |
| `server/schutz.js` | Beschränkung einer Instanz auf ihren Ordner, Selbsttest beim Start |
| `server/einrichten.js`, `public/einrichten.js` | Neue Instanz aus einem Backup einrichten |
| `server/sqlitelesen.js` | Liest eine SQLite-Datei aus dem Arbeitsspeicher |
| `server/export.js` | Lesbarer Export als ZIP |
| `server/instanzen.js` | Verzeichnis der Instanzen: anlegen, Ports prüfen, steuern |
| `server/traeger.js` | Startet die Verwaltung, behält die Schlüssel, startet sie nach Updates und Abstürzen neu |
| `server/programme.js` | Versionen des Programms unter `instanzen/programme`, Updates prüfen |
| `server/updatesuche.js` | Neue Versionen auf GitHub suchen und laden |
| `server/umzug.js` | Prüfsummen für Umzug und Übernahme |
| `server/auswahl.js` | Fragt bei Wiederherstellen und Passwort-Notfall, um welche Instanz es geht |
| `server/verwaltung.js`, `verwaltung/` | Dienst und Seite der Verwaltung |
| `server/tresor.js` | Verschlüsselte Instanz: Datenbank im Arbeitsspeicher, verschlüsselter Stand und Protokoll, verpackte Schlüssel |
| `server/schloss.js` | Verschlüsselte Instanz nach einem Neustart: Sperre und Aufschließen |
| `server/vorrat.js` | Fertig verschlüsselte Erinnerungen für die Zeit der Sperre |
| `server/sicherform.js` | Wie ein Backup als Datei aussieht, gewöhnlich oder verschlüsselt |
| `public/schutz.js` | Hinweis auf die Sperre, Notfallcode der App, Bereich „Verschlüsselung“ |
| `server/passkeys.js` | Passkeys: Aufgaben ausstellen, Antworten der Geräte prüfen, verwalten |
| `public/passkeys.js` | Passkeys: Anmeldung, Bestätigung statt Passwort, Liste unter „Ich“ |
| `server/safe.js` | Dokumentensafe: Zugänge, verschlüsselte Dokumente und Dateien |
| `public/safe.js` | Dokumentensafe: Verschlüsselung auf dem Gerät und Oberfläche |
| `server/packtag.js` | Für welchen Tag einer Serie gerade gepackt wird, Kopie für gelöste Einzeltermine |
| `server/todos.js` | API für ToDos, Wechsel der Zuständigen |
| `server/termine.js` | API für Termine, zentrale Regel für ihre Sichtbarkeit |
| `server/termindatei.js` | Termine als Kalenderdatei (RFC 5545), für Export und Teilen |
| `server/suche.js` | Vergleich der Suche, Tag einer gefundenen Serie |
| `server/kategorien.js` | API für Terminkategorien |
| `server/anhaenge.js` | Nimmt Anhänge an, speichert sie und gibt sie aus |
| `server/geburtstage.js` | Berechnet Geburtstage und Alter |
| `server/pinnwand.js` | Zettel und Abstimmungen, löscht abgelaufene |
| `server/infos.js` | Kontakte, Kleidergrößen, Wartung |
| `server/import.js`, `server/ical.js` | Import aus FamilyWall, liest das iCal-Format |
| `server/kalenderdatei.js` | Import einer Kalenderdatei (.ics), etwa Müllkalender |
| `server/feiertage.js` | Berechnet die Feiertage je Bundesland |
| `server/ferien.js` | Lädt und speichert Schulferien, Einstellung des Bundeslands |
| `server/tafel.js` | Familientafel: Verbinden per Code, Tagesübersicht ohne Benutzer |
| `server/warnungen.js` | Amtliche Wetterwarnungen über Bright Sky, Prüfung, Zwischenspeicher |
| `server/wetter.js` | Wetter von Open-Meteo, Zwischenspeicher, Heimatort, Vorhersage an Terminen |
| `server/stundenplan.js` | API für Stundenpläne, berechnet, was an einem Tag gilt |
| `server/backup.js` | Nächtliches Backup, Aufbewahrung, Warnung |
| `helfer-*-windows.cmd`, `werkzeuge/helfer-einrichten.ps1`, `werkzeuge/helfer.ps1` | Helfer der Verwaltung mit Systemrechten einrichten und entfernen, der Helfer selbst |
| `server/helfer.js`, `server/konten.js`, `server/nas.js` | Aufträge an den Helfer, Ablauf für Konten und Firewall, Ablauf für die NAS-Kopie |
| `nas-*-windows.cmd`, `werkzeuge/nas-windows.ps1`, `werkzeuge/nas-aufgabe.ps1`, `werkzeuge/nas-kopie.js` | Kopie der Backups auf ein NAS einrichten, ausführen, entfernen |
| `server/aufraeumen.js` | Löscht alte Termine oder ihre Anhänge |
| `server/wiederherstellen.js`, `wiederherstellen-*` | Spielt ein Backup auf dem Server zurück |
| `server/einspielen.js`, `server/zip.js` | Backups über die App herunterladen und zurückspielen, ZIP schreiben |
| `public/einspielen.js` | Oberfläche dazu, liest Ordner und ZIP-Dateien auf dem Gerät |
| `server/regeln.js` | Gemeinsam für ToDos und Termine: Eingaben für Wiederholung und Erinnerung, Erinnerungszeiten |
| `server/wiederholung.js` | Berechnet Wiederholungen |
| `server/zeit.js` | Kalendertage und Ortszeit Europe/Berlin |
| `server/erinnerung.js` | Zeitgeber, verschickt fällige Erinnerungen |
| `server/live.js` | WebSocket für den Live-Abgleich |
| `server/laeufer.js`, `server/fern.js`, `server/leitung.js` | Instanz mit eigenem Konto: Läufer, seine Sicht in der Verwaltung, Verbindung dazwischen |
| `server/sicherung.js` | Stand vor einem Update |
| `server/zugang.js` | Zugangsschlüssel der Verwaltung |
| `server/herkunft.js`, `server/pruefe.js` | Herkunftsprüfung, Angaben des Proxys, Prüfung von Eingaben |
| `public/app.js` | Oberfläche: Grundfunktionen, Konto, Datenabruf |
| `public/offline.js` | Oberfläche: gespeicherter Stand, Hinweis ohne Verbindung, Haken nachreichen |
| `public/listen.js` | Oberfläche: Einkauf |
| `public/todos.js` | Oberfläche: Aufgaben |
| `public/pinnwand.js` | Oberfläche: Pinnwand |
| `public/infos.js` | Oberfläche: Familien-Infos, Knopf für die Route |
| `public/karte.html`, `karte.js`, `karte.css` | Hülle um die Google-Karte der Familientafel, einzige Seite mit fremdem Inhalt |
| `public/gruss.js` | Begrüßung und Sprüche |
| `public/wetterfenster.js` | Oberfläche: ausführliche Vorhersage |
| `public/telefonbuch.js` | Oberfläche: Kontakte aus Telefonbuch oder Kontaktdatei lesen und auswählen |
| `public/teilen.js` | Oberfläche: Termin an Außenstehende teilen |
| `public/suche.js` | Oberfläche: Suche |
| `public/packen.js` | Oberfläche: Packlisten und Vorlagen |
| `public/icons` | App-Symbol. Vorlage `symbol.svg`, `icon-maskable-512.png` mit mehr Rand für Android. Installierte iPhones übernehmen ein neues Symbol in der Regel erst, wenn die App vom Home-Bildschirm gelöscht und neu hinzugefügt wird |
| `public/warnungen.js` | Oberfläche: Ausrufezeichen und Warntexte |
| `public/wetter.js` | Oberfläche: Wetter auf „Heute“, Standortschalter, Heimatort |
| `public/heute.js` | Oberfläche: Startseite „Heute“ |
| `public/stundenplan.js` | Oberfläche: Stundenplan ansehen und bearbeiten |
| `public/kalender.js` | Oberfläche: Kalender |
| `public/woche.js` | Wochenansicht Montag bis Sonntag, für App und Familientafel |
| `public/anhaenge.js` | Oberfläche: Anhänge auswählen, verkleinern, ansehen |
| `public/verwaltung.js` | Oberfläche: Verwaltung, Bereiche in den Gruppen Familie, Kalender und App |
| `public/tafel.js` | Oberfläche: Familientafel, Verbinden, Pflege in der Verwaltung |
| `public/zurueck.js` | Zurück-Taste, Rückfrage vor dem Verwerfen von Eingaben |
| `public/hilfe.js` | Text der Hilfe und ihre Anzeige |
| `public/einfuehrung.js` | Einführung: Schritte, Hervorhebung, Angebot nach dem Anmelden |
| `public/modus.js` | Hell, dunkel oder automatisch. Läuft als einziges Skript vor dem Stylesheet |
| `public/regeln.js` | Oberfläche: gemeinsame Felder für Personen, Wiederholung und Erinnerung |
| `public/app.css` | Gestaltung, alle Farben als Variablen für hell und dunkel |
| `public/pdfjs/` | PDF.js 6.5.438 von Mozilla (Apache-Lizenz 2.0), zeigt PDF an |
| `public/schrift/` | Schrift Inter samt Lizenz (SIL Open Font License) |
| `public/sw.js` | Service Worker: hält die Dateien der App vor, zeigt Benachrichtigungen |
| `tests/*.test.js` | Automatische Tests, Aufruf mit `npm test` |
| `docs/DESIGN.md` | Verbindliche Gestaltungsregeln |

## 2. Start und Konfiguration

1. Das Startskript wechselt in den App-Ordner und startet Node.js.
2. Fehlt `config.json`, fragt das Fenster nach Port und Subdomain. Ohne Eingabemöglichkeit (z. B. als Dienst) gelten die Standardwerte.
3. Der Wächter startet die eigentliche App als Unterprozess.
4. Die Datenbank wird geöffnet und bei Bedarf aktualisiert.
5. Gibt es noch kein Mitglied, erzeugt der Server einen achtstelligen Einrichtungscode. Er gilt nur bis zum nächsten Neustart.

| Einstellung | Bedeutung | Standard |
|---|---|---|
| `port` | Port der App, 1 bis 65535 | 8090 |
| `host` | Netzwerkadresse, an der die App lauscht | `0.0.0.0` (alle) |
| `publicUrl` | Adresse, unter der die App geöffnet wird | leer |
| `proxy` | IP-Adresse des NGINX, mehrere mit Komma. Nur ihr glaubt die App `X-Forwarded-For`. Mit der Verwaltung dort eintragen | leer |
| `proxyOnly` | `true`: Die App nimmt nur Anfragen von `proxy` und vom selben Rechner an. Ohne `proxy` wirkungslos. Mit der Verwaltung dort einschalten | aus |
| `encrypted` | `true`: verschlüsselte Instanz, siehe Abschnitt 9. Gilt ab dem ersten Start und lässt sich später nicht umstellen | aus |

Bedingungen:

- Änderungen gelten erst nach einem Neustart.
- Die Umgebungsvariable `PORT` hat Vorrang vor `config.json`.
- `FAMILY_HOME` legt fest, wo `config.json` und `data` liegen. Ohne Angabe ist das der App-Ordner.
- Ist der Port belegt, bricht der Start mit einer Meldung ab.

### Wächter

- Stürzt die App ab, startet der Wächter sie neu, mit Pausen von 1 bis 60 Sekunden.
- Verschwindet der Wächter, beendet sich auch die App.
- Ausgaben landen zusätzlich mit Zeitstempel (UTC) in `protokoll/app.log`. Ab 1 MB beginnt eine neue Datei, die vorige bleibt als `app.log.alt`. Der Einrichtungscode steht dort auch, ist nach der Einrichtung aber wertlos.
- Befehle kommen über die Datei `steuerung/befehl.txt` mit genau einem Wort. Der Wächter löscht sie und führt den Befehl aus.
- `steuerung/status.json` zeigt den Zustand: `laeuft`, `gestoppt`, `fehler` oder `beendet`. Bei verschlüsselten Instanzen steht dabei, ob sie `gesperrt` ist. Wird der Wächter hart beendet, bleibt der letzte Stand stehen.

| Befehl | Wirkung |
|---|---|
| `stopp` | App sauber beenden, Wächter wartet weiter |
| `start` | App wieder starten |
| `neustart` | Beenden und neu starten |

- Änderungen an `server/waechter.js` und `server/betreuer.js` selbst gelten erst, wenn der Wächter neu startet, also nach einem Neustart der Aufgabe oder des Servers.
- Wer in den App-Ordner schreiben darf, kann die App steuern. Das ist keine zusätzliche Lücke, denn dieselbe Person könnte auch den Programmcode ändern.

### Verwaltung der Instanzen (seit 0.40.0)

`node server/start.js --verwaltung` startet einen Dienst, der alle Instanzen für Freunde und Familie betreut, und eine Seite dazu. Die eigene App läuft getrennt davon mit ihrem eigenen Wächter.

- **Aufbau:** `instanzen/verwaltung.json` ist das Verzeichnis (Port der Verwaltung, je Instanz Kennung, Name, Adresse, Port, gewünschter Zustand, offener Einrichtungscode). Jede Instanz liegt in `instanzen/KENNUNG` mit eigener `config.json`, `data`, `backup`, `protokoll` und `steuerung`. Den Programmcode teilen sich alle. `FAMILY_INSTANZEN` legt einen anderen Ordner fest.
- **Zugang:** Die Seite lauscht nur auf `127.0.0.1`, voreingestellt Port 8099, änderbar in `verwaltung.json`. Abgelehnt werden fremde Hostnamen, Anfragen anderer Websites und alles, was ein Webserver weiterleitet. **Nie über IIS oder NGINX veröffentlichen.**
- **Zugangsschlüssel (seit 0.46.0, `server/zugang.js`):** Jede Anfrage an `/api/` braucht die Kopfzeile `X-Zugang` mit dem Schlüssel aus `instanzen/zugang.txt`. Die Datei entsteht beim ersten Start. Eine übernommene Instanz erreicht zwar den Port der Verwaltung, darf die Datei aber nicht lesen. Wer die Datei auf dem Rechner lesen darf, kommt weiter in die Verwaltung.
  - Das Startskript holt mit dem Schlüssel einen Code, der einmal und zwei Minuten gilt, und öffnet `/#zugang=CODE`. Die Seite tauscht ihn gegen den Schlüssel, entfernt ihn aus der Adresse und merkt sich den Schlüssel in `localStorage`, das nur für genau diese Adresse samt Port gilt.
  - Ohne Schlüssel zeigt die Seite, wie man hineinkommt, und nimmt ihn auch von Hand an (nötig beim SSH-Tunnel).
  - Zugang neu vergeben: `zugang.txt` löschen und die Verwaltung neu starten. Sie wird beim Umzug mitkopiert, aber nicht verglichen, und kommt nicht auf das NAS.
- **Nur über den Proxy erreichbar (seit 0.46.0):** Schalter bei der Adresse des Proxys, gilt für alle Instanzen, auch für neue und geänderte Ports, sofort und ohne Neustart. Alles andere bekommt 403, auch die Live-Verbindung. Offen bleibt nur `/api/kennung` mit einer Zufallskennung, damit sich eine neue Adresse des Proxys ermitteln lässt. Vor dem Einschalten prüft die Verwaltung die Adresse über eine Subdomain und lehnt eine falsche ab. Der Port bleibt im Netz sichtbar, eine Firewall ersetzt das nicht.
- **Anlegen:** Name, Subdomain (nur `https`) und Port. Der Port ist frei wählbar ab 1024. Abgelehnt wird, was einer anderen Instanz gehört (auch einer gestoppten), der Verwaltung, der eigenen App oder gerade einem anderen Programm. Neue Instanzen sind immer verschlüsselt.
- **Einladung:** Der Einrichtungscode bleibt gültig, bis das erste Konto angelegt ist, auch über Neustarts. Er steht im Link hinter `#code=` und geht so nicht an NGINX. Höchstens 10 Versuche je Adresse und 100 insgesamt in 15 Minuten. Der Text verweist seit 0.63.1 auf die öffentliche Anleitung mit Bildern (`ANLEITUNG` in `verwaltung/seite.js`), ohne Link oder Code der Familie dorthin zu geben. Die Schritte zum Installieren stehen in Hilfe, „Ich“, Einladung und `docs/BETRIEB.md` und gehören gemeinsam angepasst.
- **Steuern:** Der Dienst behält die Schlüssel im Arbeitsspeicher. Stoppen, Starten und Abstürze einer Instanz sperren deshalb nicht. Endet der Dienst, enden alle Instanzen und sind danach gesperrt, bis ein Gerät der Familie sie öffnet. Gestoppte bleiben gestoppt.
- **Ändern:** Port oder Subdomain startet die Instanz neu. Eine neue Subdomain verlangt neue Anmeldungen und Passkeys.
- **Entfernen** ohne Rückfrage nach dem Namen geht nur, solange noch niemand ein Konto angelegt hat.
- **Subdomain prüfen:** Die Verwaltung ruft `https://SUBDOMAIN/api/kennung` ab und vergleicht mit der zufälligen Kennung, die sie der Instanz beim Start mitgegeben hat. Lässt der Router den Umweg über die eigene Adresse nicht zu, ist das Ergebnis unklar.
- **Adresse des Proxys:** gilt für alle Instanzen gemeinsam und steht in `verwaltung.json` und in jeder `config.json`. Laufende Instanzen übernehmen sie sofort. „Adresse ermitteln“ ruft eine Subdomain mit einer Zufallszahl auf. Die Instanz meldet nur der Verwaltung, von welcher Adresse die Anfrage kam. „Subdomain prüfen“ warnt, wenn sie von der eingetragenen abweicht.
- **Anmeldesperren aufheben:** setzt in der laufenden Instanz die Zähler der Anmeldung zurück, immer für alle Konten. Namen oder Zahlen erfährt die Verwaltung nicht. Ein Passwort zurücksetzen kann sie bewusst nicht, denn damit käme der Betreiber an die Daten.
- **Beschränkung auf den eigenen Ordner (seit 0.43.0):** Die Verwaltung startet jede Instanz ab dieser Version mit dem Rechtemodell von Node.js (`--permission`). Lesen darf sie ihren Ordner und vom Programm `server`, `public`, `node_modules` und `package.json`, schreiben nur in ihren Ordner. Andere Programme, Threads und Erweiterungen kann sie nicht starten.
  - Nicht verhindert werden Zugriffe übers Netz, das Beenden anderer Prozesse desselben Windows-Kontos und das Öffnen fremder unverschlüsselter SQLite-Dateien, weil `node:sqlite` das Rechtemodell nicht beachtet. Es ist kein Ersatz für getrennte Benutzerkonten.
  - Beim Start probiert die App alle nötigen Dateizugriffe einmal aus. Scheitert der Start an der Beschränkung, startet die Instanz seit 0.46.0 gar nicht. Die Seite nennt den Grund, im Protokoll steht `[Schutz]`. Wahrscheinlichste Ursache ist eine neue Version von Node.js, dann hilft die vorige. Versionen vor 0.43.0 startet die Verwaltung nicht mehr. „Version prüfen“ geht genauso vor.
  - Node.js sperrt dabei `fsync`. Verschlüsselte Dateien werden deshalb mit `O_DSYNC` geöffnet (Windows: `FILE_FLAG_WRITE_THROUGH`), jedes Schreiben wartet dann auf die Platte. Neuer Code darf `fsync`, `fchmod` und `futimes` nicht benutzen.
  - Ab Node.js 25 sperrt das Rechtemodell auch das Netz, dann kommt `--allow-net` dazu.
  - Die eigene App ohne Verwaltung (Wächter) läuft unbeschränkt.

**Prozesse (seit 0.41.0):** `--verwaltung` startet den Träger (`server/traeger.js`), dieser die Verwaltung (`--dienst`), diese je Instanz eine App. Der Träger behält die Schlüssel im Arbeitsspeicher. Aktualisiert sich die Verwaltung oder stürzt sie ab, wird deshalb keine Instanz gesperrt. Erst wenn der Träger endet, sind alle gesperrt.

**Eigenes Benutzerkonto je Instanz (seit 0.47.0, Einrichtung unter Windows seit 0.48.0):** Ohne Einrichtung läuft alles wie oben beschrieben.

- **Aufbau:** Eine geplante Aufgabe startet unter dem Konto der Instanz `laeufer-start.js` (Vorlage in `werkzeuge`), dieser den Läufer (`server/laeufer.js`) aus dem Versionsordner der Instanz, dieser die App. Der Läufer startet mit dem Rechner, unabhängig von der Verwaltung, und behält als Einziger den Schlüssel der Instanz. Ein Neustart, Absturz oder Update der Verwaltung berührt die Instanz nicht.
- **Verbindung (`server/leitung.js`):** Der Läufer verbindet sich über `127.0.0.1` mit dem Port der Verwaltung, Pfad `/laeufer`. Beide weisen sich mit HMAC über Zufallswerte aus, das Geheimnis selbst geht nie über die Leitung. So kann niemand den Port besetzen und Befehle geben. Anfragen mit `Origin`, also aus Browsern, werden abgelehnt.
- **Was gilt, bestimmt die Verwaltung:** Nach jedem Verbinden schickt sie Zustand, Version, Port, Adresse und Proxy. Ohne Verwaltung gilt der letzte Stand aus `laeufer.json` im Ordner der Instanz. Dort steht auch das Geheimnis, die zweite Fassung in `verwaltung.json`. Aufs NAS kommt es nicht.
- **Misstrauen:** Was vom Läufer kommt, prüft `server/fern.js`. In den Ordner einer solchen Instanz schreibt die Verwaltung nichts, Einstellungen und die Sicherung vor einem Update übernimmt der Läufer (`server/sicherung.js`). Ausnahmen: löschen, zurückholen und eine abgelaufene Sicherung entfernen.
- **Nicht verbunden:** Meldet sich der Läufer nicht, zeigt die Seite das und lehnt Befehle ab. Die Instanz kann trotzdem laufen.
- **Umstellen:** `POST /api/instanzen/:id/konto` mit `{ on: true }` oder `{ on: false }`. Unter Windows nur mit Helfer. Verschlüsselte Instanzen sind danach einmal gesperrt. Der Port der Verwaltung steht fest in `laeufer.json`; wer ihn ändert, richtet die Konten neu ein.
- **Umzug:** Konten ziehen nicht mit. Auf dem neuen Rechner und nach dem Einlesen vom NAS läuft alles zunächst ohne.
- **Einrichten unter Windows (seit 0.49.0 auf der Seite der Verwaltung):** Der Helfer legt Konto und Aufgabe „Family App Instanz KENNUNG“ an, die Verwaltung stellt um, vergibt die Rechte am Ordner der Instanz und lässt die Aufgabe starten. Meldet sich der Läufer nicht binnen 90 Sekunden oder nennt er ein anderes Konto, wird alles zurückgenommen. Neue Instanzen bekommen ihr Konto von selbst, bestehende erst auf Knopfdruck.
  - **Konto:** `fam-…`, höchstens 20 Zeichen, Mitglied nur in der Gruppe „Family App Instanzen“, darf sich nicht am Bildschirm anmelden. Das Passwort ist zufällig. Windows sieht es beim Anlegen der Aufgabe einmal und bewahrt es nicht auf (S4U).
  - **Rechte:** Der App-Ordner erbt nichts von `C:\`. Vollzugriff haben System, Administratoren und der Windows-Benutzer, der den Helfer einrichtet. Der Lokale Dienst (Verwaltung) darf lesen und hat in `instanzen` Vollzugriff. Instanzkonten dürfen den eigenen Ordner ändern, `programme` und `werkzeuge` lesen und sonst nur hindurchgehen.
  - **Firewall:** Eine Regel sperrt die Ports aller Instanzen für alles außer dem Proxy, eine zweite erlaubt ihn. Voraussetzung sind die Adresse des Proxys und „Nur über den Proxy erreichbar“, sonst gibt es keine Regel. Sie passt sich nach jeder Änderung an Ports, Proxy oder Instanzen an. Ist danach eine Subdomain nicht mehr erreichbar, die es vorher war, wird sie zurückgenommen.
  - **Aufräumen:** Nach dem endgültigen Löschen und einmal am Tag entfernt der Helfer Konten, die zu keiner Instanz mehr gehören, und übrige Benutzerordner. Im Papierkorb behält eine Instanz ihr Konto.
- Unter Linux müsste die Verwaltung dafür als `root` laufen, weil Dateien der Instanzen nur ihrem Benutzer gehören. Noch nicht vorgesehen.

**Helfer (seit 0.49.0, nur Windows):** Die Verwaltung läuft als „Lokaler Dienst“ und darf weder Konten noch Firewall-Regeln anlegen. Das erledigt die geplante Aufgabe „Family App Helfer“ unter dem Systemkonto.

- **Einrichten:** `helfer-einrichten-windows.cmd`, einmal mit Administratorrechten. Es sichert den App-Ordner ab, legt den Helfer nach `C:\ProgramData\FamilyAppHelfer` und prüft das Zusammenspiel. Nur Administratoren können ihn dort ändern, Updates der Verwaltung ersetzen ihn nicht. Passt seine Fassung (`$Fassung` in `helfer.ps1`, `FASSUNG` in `server/helfer.js`) nicht zur Verwaltung, verlangt die Seite, ihn neu einzurichten. `helfer-entfernen-windows.cmd` entfernt nur ihn, Konten, Regeln und NAS-Kopie bleiben.
- **Weg eines Auftrags:** Datei im Ordner `eingang`, Start mit `schtasks /run`, Antwort in `ausgang`. Die Verwaltung darf in `eingang` schreiben und in `ausgang` nur lesen. Aufträge gelten fünf Minuten und dürfen 20 KB groß sein. Darf die Verwaltung die Aufgabe nicht starten, sieht der Helfer jede Minute selbst nach. Protokoll: `helfer.log` daneben.
- **Feste Aufträge:** `probe`, `konto-an`, `konto-start`, `konto-stopp`, `konto-weg`, `aufraeumen`, `firewall`, `nas-einrichten`, `nas-bestaetigen`, `nas-verwerfen`, `nas-start`, `nas-entfernen`. Jede Angabe prüft der Helfer selbst: Kennung nach Muster, Ports 1024 bis 65535 ohne Fernwartung, genau eine Adresse, höchstens 50 Konten. Er entfernt nur Konten, die er an ihrer Beschreibung erkennt.
- **Bewusst nicht:** In `instanzen` setzt der Helfer keine Rechte und schreibt nichts, sonst könnte eine übernommene Verwaltung ihn mit Verweisen auf fremde Ordner lenken. Diese Rechte vergibt die Verwaltung selbst, deshalb ihr Vollzugriff dort.
- **NAS:** Der Browser verschlüsselt das Passwort mit dem öffentlichen Schlüssel des Helfers (RSA-OAEP). Die Verwaltung reicht es nur weiter. Ohne neue Eingabe gilt das gespeicherte nur für dasselbe NAS und denselben Benutzer. Klappt die Probekopie nicht, gilt wieder die vorige Einrichtung.
- **API:** `POST /api/helfer/probe`, `/api/firewall`, `/api/nas`, `/api/nas/jetzt`, `/api/nas/entfernen`. `GET /api/instanzen` liefert dazu `helper`, `nas` und je Instanz `account`, `user`, `accountError`.
- **Tests:** `tests/helferersatz.js` spielt den Helfer unter Linux nach, eingeschaltet mit `FAMILY_HELFER_ERSATZ`. Unter Windows wirkt die Variable nicht.

**Hilfe (seit 0.50.0):** `verwaltung/hilfe.js` enthält Texte und Anzeige. Neue Funktionen der Verwaltung und jedes neue Skript im App-Ordner gehören dort hinein. Ein Test vergleicht die Liste der Skripte mit dem Ordner und prüft die Ziele der „?“-Knöpfe.

**Versionen und Updates**

1. Beim Start legt die Verwaltung das Programm aus dem App-Ordner als `instanzen/programme/VERSION` ab. Jede Instanz läuft aus einem solchen Ordner und merkt sich ihre Version.
2. Updates kommen von GitHub (siehe „Updatesuche“) oder von Hand. Eine Datei `…VERSION.zip` in `instanzen/updates` erscheint auf der Seite. „Version prüfen“ legt sie über die neueste vorhandene Version und startet sie mit leeren Daten auf einem freien Port. Erst danach steht sie bereit. Aus dem ZIP zählen nur `server`, `public`, `verwaltung`, `werkzeuge`, `node_modules` und `package.json`.
3. Je Instanz: anhalten, `data` nach `vor-update/` sichern (Anhänge als zweiter Verweis auf dieselbe Datei), neue Version starten. Läuft sie nicht binnen 60 Sekunden, kommt die Sicherung von selbst zurück.
4. „Zurück auf …“ geht 14 Tage lang und verwirft alles seit dem Update. Erinnerungen der letzten Stunden können dabei noch einmal kommen.
5. Zuletzt aktualisiert sich die Verwaltung selbst. Kommt die neue nicht hoch, startet der Träger die vorige.

**Updatesuche (seit 0.58.0)**

- `server/updatesuche.js` fragt `api.github.com/repos/evilglazze/family-app/releases/latest`, höchstens einmal in 24 Stunden, nach einem Fehler nach 6 Stunden, auf Knopfdruck sofort. Kein Release (404) ist kein Fehler. Entwürfe und Vorabversionen liefert GitHub dort nicht. Übertragen wird nichts über die Instanzen.
- Verwendet werden aus der Antwort nur die Versionsnummer und die Prüfsumme (`digest`) des Pakets. Die Adresse zum Laden bildet die Verwaltung selbst. Angeboten wird nur, was neuer ist als alles Vorhandene.
- „Herunterladen und prüfen“ fragt noch einmal nach, lädt `update-VERSION.zip` (höchstens 100 MB), vergleicht den SHA-256 im Arbeitsspeicher und legt die Datei erst dann in `instanzen/updates` ab. Danach folgt der gewohnte Probelauf.
- **Grenze:** Die Prüfsumme erkennt beschädigte Downloads. Wer das GitHub-Konto des Projekts übernimmt, könnte aber Paket und Prüfsumme austauschen. Eine Unterschrift mit eigenem Schlüssel lässt sich später mit einem gewöhnlichen Update nachrüsten.
- Stand und Schalter liegen in `instanzen/updates/suche.json`. Schnittstellen: `POST` und `PUT /api/updates/suche`, `POST /api/updates/laden`.
- `UPDATE_URL` leer schaltet die tägliche Suche ab. Nur für Tests zeigt sie auf ein nachgestelltes GitHub unter `http://127.0.0.1:PORT`.

- Ist eine Instanz beim Update gesperrt, wird ihre Datenbank erst beim Aufschließen aktualisiert. Scheitert das, zeigt die Seite „Daten nicht lesbar“, der Rückweg bleibt.
- Skripte im App-Ordner und der Träger ändern sich durch diese Updates nicht. Dafür müssen die Dateien im App-Ordner ersetzt und die Verwaltung ganz neu gestartet werden. Danach sind die Instanzen einmal gesperrt.
- Der Dienst darf in `instanzen` schreiben, also auch in `programme`. Bricht jemand in eine App ein, käme er damit an die Programme aller Instanzen.

**Löschen:** Name eintippen. Der Ordner liegt danach 30 Tage in `instanzen/geloescht` und lässt sich zurückholen, dann wird er entfernt, auf Wunsch sofort. Auf dem NAS verschwinden die Backups mit der nächsten Kopie nach dem endgültigen Löschen. Der Ordner `family-app` der eigenen Familie auf dem NAS wird nie von selbst gelöscht.

**Eigene App übernehmen:** Die Verwaltung hält sie über `steuerung/befehl.txt` an, kopiert `data` und `backup` mit Vergleich jeder Datei nach `instanzen/KENNUNG` und startet sie dort mit demselben Port, unverschlüsselt. Misslingt etwas, startet die App am alten Platz wieder. Unter Windows muss vorher der Autostart der Verwaltung eingerichtet sein. Der alte Ordner bleibt liegen, wird aber nicht mehr benutzt. `verwaltung.json` merkt sich die Übernahme, der alte Autostart startet die App dann nicht mehr doppelt. Danach muss `nas-einrichten-windows.cmd` einmal laufen.

**Umzug**

1. „Alles anhalten und Umzug vorbereiten“ stoppt alles und schreibt Prüfsummen aller Dateien nach `instanzen/umzug.json`. Ab dann startet auf diesem Rechner nichts mehr, auch nicht nach einem Neustart.
2. Den ganzen App-Ordner kopieren und dort die Verwaltung starten.
3. „Prüfen und hier starten“ vergleicht jede Datei und die Ports. Fehlt etwas, startet nichts.
4. IP im Proxy ändern, „Subdomain prüfen“, Firewall, Autostart und NAS-Kopie einrichten.

**Wiederherstellen aus der NAS-Kopie:** Den Ordner vom NAS auf den neuen Rechner kopieren und in der Verwaltung angeben. Jede Instanz bekommt ihr letztes nächtliches Backup, Vorhandenes bleibt unberührt.
- Ein Befehl in `instanzen/KENNUNG/steuerung/befehl.txt` wirkt wie bei der eigenen App.

### Automatischer Start unter Windows

- `autostart-einrichten-windows.cmd` legt die geplante Aufgabe „Family App“ an. Sie startet mit Windows, ohne dass sich jemand anmeldet.
- Die App läuft darin als „Lokaler Dienst“. Das Konto bekommt Leserechte auf den App-Ordner und Schreibrechte auf `data`, `steuerung`, `protokoll` und `backup`. Vorhandene Rechte anderer Konten ändert das Skript nicht.
- Es gibt dann kein Startfenster. Meldungen stehen im Protokoll.
- Node.js muss für alle Benutzer installiert sein, nicht in einem Benutzerordner.

### Ablauf eines Updates

1. `stopp` in `steuerung/befehl.txt` schreiben und auf `gestoppt` in `status.json` warten.
2. Bei Datenbankänderungen `data` und `config.json` nach `sicherung/` kopieren.
3. Dateien austauschen, dann `start` schreiben und auf `laeuft` mit der neuen Version warten.

## 3. Bedingungen an NGINX

- `Host` muss unverändert weitergegeben werden. Damit prüft die App die Herkunft schreibender Anfragen.
- `X-Forwarded-Proto` muss bei HTTPS `https` sein. Nur dann bekommt das Anmelde-Cookie das Merkmal `Secure` und den Namen `__Host-family_session`. Seit 0.45.0 gilt die Angabe nur vom Proxy, nach derselben Regel wie `X-Forwarded-For`, sonst entfernt der Server sie am Eingang. Steht in `proxy` die falsche Adresse, bleiben Angemeldete angemeldet, neue Cookies sind aber weniger geschützt.
- **Herkunft** (`server/herkunft.js`): Schreibende Anfragen und WebSocket brauchen einen passenden `Origin`. Unter der eingetragenen Subdomain muss er samt Protokoll und Port stimmen. Beim direkten Zugriff im Heimnetz genügt, dass er zu `Host` passt.
- `X-Forwarded-For` liefert die echte Adresse für die Bremse gegen Passwortraten. Gewertet wird der letzte Eintrag, und nur wenn die Verbindung von der Adresse kommt, die in `proxy` steht. Ist `proxy` leer, genügt eine Adresse aus einem privaten Netz. Steht dort die falsche Adresse, zählen alle Besucher als einer.
- Anhänge sind bis 15 MB groß. Reines NGINX lässt nur 1 MB durch, dann ist `client_max_body_size 20m;` nötig. Fehlt das, zeigt die App einen Hinweis auf NGINX.
- WebSocket muss durchgereicht werden (Nginx Proxy Manager: „Websockets Support“). Fehlt das, fragt die geöffnete App ersatzweise etwa alle 30 Sekunden nach.
- Der App-Port gehört nicht ins Internet freigegeben.

## 4. Anmeldung und Rechte

**Einrichtung:** Das erste Konto entsteht nur mit dem Einrichtungscode und nur, solange es kein Mitglied gibt.

**Anmeldung:** Passwörter (mindestens 10 Zeichen) werden mit scrypt und eigenem Salz gespeichert, nie im Klartext. Nach der Anmeldung erhält das Gerät ein zufälliges Sitzungskennzeichen als `HttpOnly`-Cookie. In der Datenbank steht davon nur der Hashwert.

- Eine Sitzung gilt 180 Tage und verlängert sich bei Nutzung.
- Ein geändertes Passwort meldet die anderen Geräte der Person ab.
- Fehlversuche je Adresse und 15 Minuten: 8 pro Benutzername. Insgesamt sind 30 Anmeldungen je Adresse erlaubt.
- Fehlversuche je Konto, von allen Adressen zusammen: 20. Jeder verfällt nach 24 Stunden, Versuche während der Sperre zählen nicht mit. Ausgedachte Namen verhalten sich genauso. Angemeldete Geräte und Passkeys sind nicht betroffen. Die richtige Anmeldung, ein neues Passwort durch die Verwaltung, der Notfallcode und „Anmeldesperren aufheben“ setzen den Zähler zurück.
- Gesperrte verschlüsselte Instanz: Dort wird ein Passwort mit allen Konten verglichen, deshalb gelten 50 Fehlversuche in 24 Stunden für die ganze Familie. Angemeldete Geräte und der Notfallcode öffnen weiter.
- Alle Zähler liegen im Speicher und beginnen nach einem Neustart neu.
- Cookies heißen über HTTPS `__Host-family_session` und `__Host-family_board` (seit 0.42.0). Solche nimmt der Browser nur von genau dieser Subdomain an. Der alte Name gilt über HTTPS nur noch für Anmeldungen und Tafeln, die es beim ersten Start mit 0.42.0 schon gab (`meta`, `alte_cookies`), und wird bei der nächsten Benutzung ersetzt. Ohne HTTPS bleibt der einfache Name.

| Rolle | Rechte |
|---|---|
| `admin` („Darf die Familie verwalten“) | Bereich „Verwaltung“: Mitglieder und Terminkategorien anlegen, ändern, entfernen, Passwörter vergeben. Außerdem ganze Einkaufslisten löschen |
| `member` | Mitglieder sehen, Einkaufslisten und ToDos nutzen, eigenes Passwort und eigene Benachrichtigungen verwalten |
| `child` („Ist ein Kind“) | Wie `member`, ändert bei Terminen aber nur selbst angelegte |

In der Datenbank steht `child` als `role = 'member'` mit `is_child = 1`, die API gibt nur `child` aus. Wer welche Termine sieht, steht in Abschnitt 8.

Mitglieder ohne Benutzername können sich nicht anmelden. Ein `admin` kann ihnen später ein Konto geben, die ID des Mitglieds bleibt dabei gleich. Mindestens ein `admin` mit Anmeldung bleibt immer erhalten.

### Passkeys (seit 0.38.0)

- WebAuthn ohne zusätzliches Modul, geprüft wird mit `node:crypto` in `server/passkeys.js`. Möglich nur über HTTPS (oder `localhost`). Kann ein Browser es nicht, fehlt der Knopf und das Passwort gilt wie bisher.
- **Ablauf:** Das Gerät holt einen Zufallswert, unterschreibt ihn nach Face ID, Fingerabdruck oder Gerätecode, der Server prüft. Der Wert gilt einmal, fünf Minuten, nur für seinen Zweck und beim Bestätigen und Einrichten nur für dieselbe Sitzung. Er liegt im Arbeitsspeicher, ein Neustart macht ihn ungültig.
- **Geprüft werden:** Art, Herkunft, Hostname, Anwesenheit und Prüfung der Person, Unterschrift (ES256, EdDSA, RS256) und ein nicht sinkender Zähler, falls das Gerät zählt.
- **Beim Einrichten** schickt die App die unveränderte Antwort des Geräts (`attestationObject`). Schlüssel und Verfahren liest der Server selbst daraus (CBOR, COSE). `getPublicKey()` im Browser benutzt die App nicht, es liefert auf manchen iPhones nichts. Die Bescheinigung selbst wird nicht ausgewertet.
- **Nur auf diesem Gerät (seit 0.62.1, nur Android):** Schalter beim Einrichten für Handys ohne Google- oder Samsung-Konto, die sonst einen Sicherheitsschlüssel verlangen. Die App fordert dann `residentKey: 'discouraged'` und `authenticatorAttachment: 'platform'`. Solche Passkeys findet das Gerät nicht von selbst, deshalb merkt sich die App ihre Nummern in `localStorage` (`passkeys-hier`, höchstens 10, kein Geheimnis) und nennt sie beim Anmelden. Scheitert das, darf das Gerät beim nächsten Versuch frei suchen. Sind die Websitedaten gelöscht, hilft nur neu einrichten. Ob so ein Passkey `prf` für den Safe kann, hängt vom Gerät ab. Auf zwei echten Android-Geräten bestätigt (29.12.2026).
- **Bindung an die Adresse:** Passkeys gelten für den Hostnamen. Bekommt die App eine andere Subdomain, muss jeder neu einrichten.
- **Einrichten** nur mit Passwort oder vorhandenem Passkey, höchstens 10 je Person. Eine Bescheinigung des Herstellers verlangt die App nicht.
- **Statt Passwort:** `bestaetige()` in `server/app.js` nimmt neben `password` auch `passkey`: Backup herunterladen und zurückspielen, Safe löschen. Das Ändern des Passworts verlangt weiter das bisherige.
- **Ungültig** werden alle Passkeys einer Person, wenn die Verwaltung ein neues Passwort setzt oder die Anmeldung entfernt und beim Passwort-Notfall am Server. Ändert jemand das eigene Passwort, bleiben sie, die App weist darauf hin.
- **Zurückspielen:** Passkeys gelten danach wie im Backup. Später eingerichtete sind weg, inzwischen gelöschte wieder gültig.
- `GET /api/state` sagt auch ohne Anmeldung, ob es überhaupt einen Passkey gibt, aber nicht von wem.

## 5. Benachrichtigungen (Web Push)

### Einschalten, einmal pro Gerät

1. Die Person tippt in der installierten App auf „Benachrichtigungen einschalten“, und iOS fragt nach der Erlaubnis.
2. Die App übergibt dem Betriebssystem den öffentlichen Schlüssel des Servers (VAPID).
3. Das Gerät meldet sich beim Push-Dienst seines Herstellers an. Zurück kommt ein Abo: eine geräteeigene Zustelladresse und zwei Schlüssel.
4. Die App schickt das Abo an den Server. Er speichert es zur aktuellen Sitzung.

### Versand

1. Der Server verschlüsselt Titel, Text und Zieladresse mit den Schlüsseln des Geräts.
2. Er signiert die Anfrage mit seinem privaten VAPID-Schlüssel und schickt sie an die Zustelladresse.
3. Der Push-Dienst stellt sie dem Gerät zu, auch wenn die App geschlossen ist. Den Inhalt kann er nicht lesen.
4. Das Gerät entschlüsselt und zeigt die Nachricht an. Ein Tipp öffnet die App.

Die Nachricht nutzt Apples deklaratives Format (`"web_push": 8030`), das iOS ab 18.4 ohne Service Worker anzeigen kann. Ältere iOS-Versionen und andere Browser nutzen `public/sw.js`.

### Bedingungen

- iPhone: iOS 16.4 oder neuer, App auf dem Home-Bildschirm, Erlaubnis erteilt.
- App über HTTPS mit gültigem Zertifikat geöffnet, `publicUrl` beginnt mit `https://`.
- Der Server erreicht ausgehend per HTTPS (443) den Push-Dienst, bei iPhones `*.push.apple.com`. Eingehend ist dafür nichts freizugeben.
- Die Serveruhr muss stimmen, weil die Signatur zeitlich begrenzt ist.
- Ist das Gerät offline, hebt der Push-Dienst die Nachricht höchstens eine Stunde auf.

### Besonderheiten

- Das Abo hängt an der Sitzung. Abmelden oder ein vom Verwalter neu vergebenes Passwort entfernt es.
- Meldet der Push-Dienst Status 404 oder 410, löscht der Server das Abo.
- Zugelassen sind nur die Dienste von Apple, Google, Mozilla und Microsoft (Liste in `server/push.js`).
- Das VAPID-Schlüsselpaar entsteht beim ersten Start und liegt in der Datenbank. Geht sie verloren, muss jedes Gerät neu einschalten.
- „In 10 Sekunden testen“ wird nur im Speicher vorgemerkt und entfällt bei einem Neustart.

### Fehlersuche

Fehler stehen im Serverfenster und in `protokoll/app.log` in einer Zeile mit `[Push]`.

| Anzeige | Wahrscheinliche Ursache |
|---|---|
| Status 400 oder 403 | Signatur abgelehnt: Serveruhr und `publicUrl` prüfen |
| Status 404 oder 410 | Abo ungültig: auf dem Gerät neu einschalten |
| `ENOTFOUND`, `ETIMEDOUT`, `ECONNREFUSED` | Server erreicht den Push-Dienst nicht: DNS und Firewall prüfen |
| Kein Fehler, aber keine Nachricht | iPhone: Mitteilungen der App und Fokus-Modus prüfen |

## 6. Einkaufslisten, ToDos und Live-Abgleich

**Einkaufslisten und ToDos** sind für alle angemeldeten Mitglieder sichtbar. Alle dürfen Einträge anlegen, ändern, abhaken und löschen. Eine ganze Einkaufsliste löscht nur ein `admin`.

- In der Oberfläche heißen ToDos „Aufgaben“. API-Pfade, Tabellen und Links in Benachrichtigungen heißen weiter `todos`.
- Abhaken setzt einen festen Zustand (`done: true` oder `false`) und schaltet nicht um. Haken zwei Personen gleichzeitig ab, bleibt der Eintrag abgehakt.
- Bearbeiten zwei Personen denselben Eintrag, gilt die zuletzt gespeicherte Fassung.
- Eine Fälligkeit besteht aus einem Kalendertag und optional einer Uhrzeit (`due_date` als `JJJJ-MM-TT`, `due_time` als `HH:MM`, beides Ortszeit). Eine Uhrzeit ohne Datum lehnt der Server ab.
- Ohne Uhrzeit ist ein ToDo erst am Folgetag überfällig, mit Uhrzeit ab der Minute danach. Maßgeblich ist die Uhr des Geräts.
- Sortiert wird nach Tag und Uhrzeit. ToDos ohne Uhrzeit stehen am Ende des Tages, solche ohne Datum ganz unten.
- Erledigte ToDos bleiben 14 Tage sichtbar. Danach stehen sie nur noch in der Datenbank.
- Wird ein Mitglied entfernt, verschwindet es aus den Zuständigkeiten. Die ToDos bleiben.

**Live-Abgleich**

1. Nach der Anmeldung öffnet die App eine WebSocket-Verbindung zu `/api/live`. Der Server prüft Sitzung und Herkunft.
2. Ändert jemand etwas, meldet der Server nur den Bereich, z. B. `{"changed":"todos"}`. Bei Terminen geht die Meldung nur an Personen, die den Termin vorher oder nachher sehen dürfen. Inhalte gehen nie über diese Verbindung.
3. Die Geräte laden den Bereich über die normale API neu. So gelten dort immer die Rechte der jeweiligen Person.

- Alle 30 Sekunden prüft der Server jede Verbindung. Tote und abgemeldete werden getrennt.
- Bricht die Verbindung ab, versucht es die App erneut, mit Abständen von 1 bis 30 Sekunden. Hängt der Aufbau länger als 8 Sekunden (`AUFBAU_FRIST`), gilt er als gescheitert (seit 0.62.2).
- **Nichts doppelt (seit 0.62.2):** Geht nur die Antwort verloren, wiederholt Chrome die Anfrage von selbst, oder jemand speichert noch einmal. Darum schickt die App bei jedem Schreiben außer Dateien `X-Vorgang` mit einer Zufallskennung mit. `server/vorgang.js` merkt sich je Sitzung, Kennung und Inhalt zehn Minuten lang das Ergebnis und führt nichts zweimal aus, auch nicht gleichzeitig. Abgelehntes wird vergessen. Alles steht nur im Arbeitsspeicher, nach einem Neustart des Servers gilt es nicht mehr. Bleibt beim Anlegen die Antwort aus, benutzt die App für genau dieselbe Eingabe neun Minuten lang dieselbe Kennung (`LEGT_AN` in `public/app.js`), bei Änderungen und Haken bewusst nicht. Ohne Anmeldung und auf der Familientafel gilt das nicht.
- **Zeitgrenze beim Schreiben (seit 0.62.2):** 30 Sekunden, außer bei Backup, Importen, Einrichten, Safe und Dateien (`DAUERT`). Formulare zeigen nach 0,7 Sekunden „Wird gespeichert …“ und nach 8 Sekunden einen Hinweis. Die Zeit, in der das Gerät auf Fingerabdruck oder Gerätecode wartet (`amGeraet`), zählt nicht mit (seit 0.62.3).
- Kommt die App aus dem Hintergrund zurück, baut sie die Verbindung neu auf und lädt alles frisch, weil iOS ruhende Verbindungen einfriert.
- Ohne Verbindung zum Server lassen sich keine Änderungen speichern, außer Haken im Einkauf.

### Ohne Verbindung

Voraussetzung: https (oder localhost), und die App war auf dem Gerät vorher einige Sekunden mit Verbindung offen.

**Dateien der App:** `sw.js` hält alle Dateien aus `public` außer PDF.js vor und liefert sie immer aus dem Gerät. Der Server setzt beim Ausliefern von `sw.js` die Dateiliste und eine Prüfsumme ein. Ändert sich eine Datei, lädt das Gerät die neue Version im Hintergrund vollständig.

- Nachgesehen wird beim Öffnen, bei jeder Rückkehr in die App, sobald eine abgerissene Live-Verbindung wieder steht (also nach jedem Neustart des Servers) und stündlich.
- Hat seit dem Öffnen oder der Rückkehr niemand getippt, lädt die Seite von selbst neu. Sonst erscheint oben „Neue Version verfügbar“ mit „Jetzt aktualisieren“. Bei offenem Dialog liegt der Hinweis dahinter. Eine angefangene Eingabe auf der Seite verhindert das Neuladen, beim Antippen des Hinweises fragt die App nach.
- Eine Web-App kann sich nicht selbst schließen. Neu laden genügt, weil danach alle Dateien aus der neuen Version kommen. Anmeldung und Bereich bleiben erhalten.
- Offline erscheint der Hinweis nicht. Anmeldeseite und Familientafel laden ohne Hinweis neu.
- `VERSION` in `public/app.js` ist die Version auf dem Gerät und steht unter „Ich“. Bei jeder Auslieferung zusammen mit `package.json` erhöhen, ein Test vergleicht beide.

**Daten:** Nach jedem Laden speichert die App den Stand im Cache `familie-daten`: Mitglieder, Listen, ToDos, Zettel, Familien-Infos, Kategorien, Termine vom Vormonat bis gut drei Monate voraus, Stundenpläne der laufenden und der nächsten drei Wochen. Es sind nur Daten, die der Server dieser Person ohnehin zeigt.

- Sie liegen unverschlüsselt im Speicher des Browsers, geschützt durch die Gerätesperre.
- Beim Abmelden und sobald der Server die Sitzung ablehnt, werden sie gelöscht. Ein gesperrtes Gerät ohne Netz zeigt den alten Stand, bis es wieder Verbindung hat.
- Anhänge und der Bereich „Verwaltung“ gehen nur mit Verbindung.

**Wann gilt die App als offline?** Meldet das Gerät keine Verbindung, sofort. Sonst nach einer gescheiterten Abfrage und zwei gescheiterten Proben, die erste nach 1,5 Sekunden, die zweite 3 Sekunden nach dem Ende der ersten. In den ersten 5 Sekunden nach dem Öffnen oder Zurückholen zählt auch die Meldung des Geräts nur als Anlass für diese Proben, weil sich das WLAN oft erst dann zurückmeldet. Im Hintergrund urteilt die App nicht (seit 0.62.1). Solange sie offline und zu sehen ist, fragt sie die erste Minute alle 5 Sekunden nach, danach alle 15 (`probiereWeiter()`, seit 0.62.2). Auch 502, 503 und 504 von NGINX zählen dazu, etwa bei einem Neustart der App. Beim Start wartet sie höchstens 4 Sekunden je Abfrage, bevor sie den gespeicherten Stand zeigt. Danach prüft sie in Abständen bis 30 Sekunden von selbst.

**Einkaufshaken:** Jeder Haken wird zuerst auf dem Gerät gemerkt, dann gesendet. Bei Verbindung gehen die Haken vor dem Neuladen raus. Je Artikel zählt der letzte Zustand auf dem Gerät, er überschreibt einen zwischenzeitlich geänderten auf dem Server. Haken für gelöschte Artikel verfallen.

## 7. Wiederholungen und Erinnerungen

### Serien

- Eine Wiederholung ist täglich, wöchentlich (mit Wochentagen), monatlich oder jährlich, jeweils alle 1 bis 99 Einheiten, optional mit Enddatum. Gespeichert werden der erste Termin und die Regel. Die einzelnen Termine berechnet der Server bei jedem Abruf.
- Monatliche Termine rechnen immer vom Starttag aus. Der 31. fällt im Februar auf den 28. und im März wieder auf den 31.
- Angezeigt wird höchstens eine offene Ausführung. Eine verpasste bleibt überfällig stehen, bis die nächste fällig ist, und wird dann ersetzt.
- Abhaken gilt nur für das jeweilige Datum und wird mit Person und Zeit in `todo_completions` gespeichert. In der Liste erscheint davon nur die jüngste.
- Beim Bearbeiten läuft die Serie weiter, wenn Rhythmus, Reihenfolge und nächster Termin gleich bleiben. Sonst beginnt sie am gewählten Tag neu, im Wechsel mit der ersten Person.

### Wechsel

Im Wechsel ist pro Ausführung eine Person zuständig. Maßgeblich ist die Nummer der Ausführung in der Serie, nicht ob die vorige erledigt wurde. Wird ein Mitglied entfernt, rücken die anderen auf, dadurch kann sich verschieben, wer dran ist.

### Erinnerungen

| Wert in `remind` | Bedeutung |
|---|---|
| `m0`, `m15`, `m30`, `m60` | Minuten vor der Fälligkeit |
| `m1440` | Am Vortag zur selben Uhrzeit |
| `d0-08:00`, `d1-18:00` | Am selben Tag um 8 Uhr, am Vorabend um 18 Uhr |
| `d3-17:30` | Individuell bei Serien: drei Tage vorher um 17:30 Uhr |
| `a-2027-01-05T17:00` | Individuell ohne Serie: fester Zeitpunkt, auch ohne Fälligkeit möglich |

Ablauf, alle 20 Sekunden:

1. Der Server sucht offene ToDos, deren Erinnerungszeit erreicht ist.
2. Er bestimmt die Zuständigen dieser Ausführung und vermerkt jede Person in `reminders_sent`.
3. Erst danach verschickt er die Nachricht an alle Geräte der Person.

Bedingungen:

- Durch den Vermerk kommt nach einem Neustart nichts doppelt. Bricht der Server genau zwischen Vermerk und Versand ab, entfällt diese eine Erinnerung.
- Verpasste Erinnerungen holt der Server bis zu 12 Stunden nach. Dasselbe gilt, wenn der Push-Dienst nicht erreichbar war.
- Zeitpunkte, die beim Einstellen schon vorbei waren, werden nicht nachgeholt.
- Erledigte Ausführungen lösen keine Erinnerung aus.
- Ohne zuständige Person lässt sich keine Erinnerung speichern. Personen ohne eingeschaltete Benachrichtigungen bekommen nichts, die App weist darauf hin.
- Alle Zeiten gelten in Europe/Berlin, egal wie der Server eingestellt ist. Fällt eine Zeit in die übersprungene Stunde im März, gilt sie eine Stunde später.
- Ein Tipp auf die Nachricht öffnet die ToDos (`/?ansicht=todos`) oder den Tag im Kalender (`/?ansicht=kalender&tag=JJJJ-MM-TT`).
- Für Termine gilt derselbe Ablauf, vermerkt wird in `event_reminders_sent`. Erinnert werden alle Betroffenen.

## 8. Kalender

### Sichtbarkeit

Die Regel steht nur in `sicht()` in `server/termine.js`. Jede Ausgabe muss sie benutzen, auch künftige wie Anhänge und „Heute“.

| Person | Sehen | Ändern und löschen |
|---|---|---|
| Betroffen, erwachsen | ja | ja |
| Betroffen, Kind | ja | nur selbst angelegte |
| `admin`, nicht betroffen, Termin nicht privat | ja | ja |
| `admin`, nicht betroffen, Termin privat | nein | nein |
| Alle anderen, auch wer ihn angelegt hat | nein | nein |

- Betroffen ist, wer ausgewählt ist oder als Mitglied bei „Wer holt ab?“ steht.
- „Privat“ (`events.private`) stellen Erwachsene am Termin ein, voreingestellt ist aus. Wer nicht betroffen ist, kann einen Termin nicht privat stellen.
- Termine, die ein Kind angelegt hat, sind für `admin` immer sichtbar. Der Server speichert sie nie als privat, solange die Person ein Kind ist.
- Nachrichten, Erinnerungen und die Seite „Heute“ richten sich nur nach den Betroffenen, nicht danach, wer den Termin sehen kann.
- Geräte mit einem älteren Stand der App schicken kein `private`. Neue Termine von dort gelten als privat, weil sie es nach der alten Regel waren.
- Beim Update auf 0.19.0 wurden alle Termine privat, die mindestens ein `admin` mit Anmeldung bis dahin nicht sehen konnte.
- Auf unsichtbare Termine antwortet der Server wie auf gelöschte (404).
- Bei privaten Terminen muss sich mindestens eine betroffene Person anmelden können.
- Wird ein Mitglied entfernt, löscht der Server Termine, an denen sonst niemand steht, und private, die danach niemand mehr sehen könnte.
- Wer Zugriff auf den Server hat, kann die Datenbank lesen. Privat heißt privat innerhalb der App.

### Termine und Serien

- Ohne Uhrzeit ist ein Termin ganztägig. Er dauert höchstens ein Jahr.
- Die App lädt nur die angezeigten Wochen, die Liste höchstens 12 Monate. Der Server erlaubt 371 Tage je Abruf. Serien berechnet der Server dabei.
- „Nur diesen Termin“ ändern: Der Tag kommt als Ausnahme in `event_exceptions`, und ein eigenständiger Termin entsteht. Spätere Änderungen an der Serie wirken darauf nicht mehr.
- „Nur diesen Termin“ löschen: nur die Ausnahme.
- „Diesen und alle folgenden“ ändern (seit 0.76.0): Die alte Serie endet mit dem letzten Termin davor (`repeat_until`), ab dem gewählten Tag entsteht eine neue. Spätere Ausnahmen kommen mit, damit gelöschte und einzeln geänderte Tage nicht doppelt erscheinen. Anhänge und Einkaufslisten gelten für beide. Packlisten ziehen um, wenn von der alten Serie nichts mehr aussteht, sonst bekommt die neue Kopien. Gibt es keinen früheren Termin, wirkt es wie „Alle Termine“. Monatliche Serien am 29. bis 31. lassen sich nicht in einem Monat teilen, der diesen Tag nicht hat.
- „Diesen und alle folgenden“ löschen: Die Serie endet mit dem letzten Termin davor.
- „Alle Termine“ ändern wirkt auf die ganze Serie, auch rückwirkend. Wird der Termin verschoben, wandert die Serie um denselben Abstand mit, bei wöchentlichen auch die Wochentage. Ausgelassene Tage wandern mit. Ändert sich der Rhythmus selbst, bleiben sie am alten Datum.

### Termin ansehen und ändern (seit 0.54.0)

- `terminAnsicht()` öffnet sich für alle Termine und Geburtstage. „Bearbeiten“ steht nur dort, wo der Server `canEdit` meldet. Leere Angaben entfallen, das Wetter steht unter dem Ort.
- Das Formular zeigt Titel, Personen, Ganztägig, Beginn und Ende. Der Rest liegt in `mehrAngaben()`. Die Zeile am Knopf nennt, was dort eingetragen ist, gespeichert wird immer alles.
- Fehlt im zugeklappten Bereich eine Pflichtangabe, klappt er beim Speichern auf. Warnungen zur Erinnerung stehen außerhalb und bleiben sichtbar.
- Packlisten ordnet im Formular zu, wer den Termin ändern darf, alle anderen in der Ansicht.

### Termin teilen (seit 0.56.0)

- `POST /api/events/:id/share` mit `scope`, `occurrence` und `note` liefert `{ name, ical }`. Wer den Termin sehen darf, darf ihn teilen, private also nur die Eingetragenen. Geburtstage lassen sich nicht teilen.
- Die Datei enthält Titel, Zeit, Ort und auf Wunsch die Notiz, nie Namen, Abholer, Kategorie, Anhänge oder Adresse der App. Der Server merkt sich nichts und verschickt nichts.
- Die Kennung entsteht aus dem öffentlichen Schlüssel der Instanz, der Nummer und bei Einzelterminen einer Serie dem Tag. Beim zweiten Teilen ist sie gleich, `SEQUENCE` steigt.
- Kann der Browser keine Kalenderdateien weiterreichen (`navigator.canShare`), lädt er sie herunter. Ohne `navigator.share` wird der Text kopiert.

### Kalenderwochen

Nach ISO 8601: Woche 1 ist die mit dem ersten Donnerstag des Jahres. Jede Person schaltet sie unter „Ich“ für sich ein (`members.show_weeks`), voreingestellt sind sie aus. Sie stehen im Monat vor jedem Montag, in der Liste am Beginn jeder Woche und im Stundenplan unter dem Zeitraum. Das Gerät berechnet sie selbst.

### Kategorien

- Jeder Termin hat genau eine Kategorie. „Standard“ hat in der API die Nummer 0 und steht nicht in der Datenbank, dort ist `category_id` dann leer.
- „Geburtstag“ ist fest eingebaut (`fixed = 'birthday'`) und verlangt ein Geburtsdatum.
- Wird eine Kategorie gelöscht, setzt die Datenbank ihre Termine von selbst auf „Standard“.
- Namen sind ohne Rücksicht auf Groß- und Kleinschreibung eindeutig.
- Kategorien sind für alle sichtbar, ändern nichts an der Sichtbarkeit von Terminen und lösen keine Nachricht aus.
- Gefiltert wird auf dem Gerät. Es hat nur die Termine, die die Person sehen darf.

### Geburtstage

| Art | Gespeichert | Sichtbar für | Ändern |
|---|---|---|---|
| Mitglied | `members.birth_date`, kein Termin | alle | `admin` in der Verwaltung |
| Person ohne Konto | Termin mit `birth_year` | Ausgewählte, wie bei Terminen | wie bei Terminen |

- Ein Geburtstag ist eine jährliche Serie ab dem Tag der Geburt. Das Alter ergibt sich aus dem Jahr und wird nie gespeichert. Der 29. Februar fällt in anderen Jahren auf den 28.
- Ist das Jahr unbekannt, steht `birth_year = 0` und als Jahr 2000. Ein Alter wird dann nicht angezeigt.
- Ein Geburtstag gilt immer als Ganzes, einzelne Jahre lassen sich nicht ändern oder löschen. Umwandeln zwischen Termin und Geburtstag geht nicht.
- Erinnert wird fest am Vorabend um 18 Uhr und am Tag um 8 Uhr, bei Mitgliedern alle anderen. Vermerkt wird in `birthday_reminders_sent` oder `event_reminders_sent`. Jede Person kann das für sich abschalten (`members.birthday_reminders`).
- Das vollständige Geburtsdatum von Mitgliedern gibt `GET /api/members` nur an `admin` aus. Das Alter sehen alle.

### Feiertage und Schulferien

- Feiertage berechnet der Server ohne Internet aus Ostern und festen Tagen. Enthalten sind nur landesweite, rein örtliche und einmalige fehlen.
- Schulferien kommen von der OpenHolidays API (ODbL 1.0, Quellenangabe in der Verwaltung). Übertragen werden nur Bundesland und Zeitraum. Umleitungen auf andere Adressen folgt der Server nicht.
- Abgerufen wird beim Start, wenn die Daten älter als 30 Tage sind oder zu einem anderen Bundesland gehören, danach stündlich dieselbe Prüfung. Nach einem Fehler vergehen sechs Stunden bis zum nächsten Versuch.
- Ein Abruf holt drei Jahre ab dem 1. Januar und ersetzt die gespeicherten Ferien ab diesem Tag. Bei einem Fehler oder einer unerwarteten Antwort bleiben die alten stehen. Meldungen stehen im Protokoll mit `[Ferien]`.
- Ohne gewähltes Bundesland gelten nur die bundesweiten Feiertage, Ferien fehlen. Instanzen aus der Zeit vor 0.57.0 behalten ihr bisheriges über `ferien_land`. Das Bundesland gilt für alle. Ausblenden kann jede Person für sich, der Server lässt die Tage dann weg.
- `FERIEN_URL` ersetzt die Adresse der Quelle für Tests, leer schaltet den Abruf ab.

### Anhänge

Ablauf:

1. Das Handy verkleinert Bilder auf höchstens 2000 Pixel Kantenlänge und speichert sie neu als JPEG. Aufnahmeort und andere Zusatzdaten entfallen dabei. PDF bleiben unverändert.
2. Beim Speichern lädt die App jede neue Datei hoch und bekommt eine Nummer. Danach schickt sie den Termin mit der vollständigen Liste der Nummern.
3. Der Server legt die Datei unter zufälligem Namen in `data/anhaenge` ab. Name, Typ und Größe stehen in `files`, die Zuordnung in `event_files`.

Bedingungen:

- Eine Datei sieht nur, wer mindestens einen Termin sehen darf, an dem sie hängt. Für Zettel und Kontakte gelten deren Regeln. Sonst antwortet der Server mit 404.
- Anhängen lassen sich nur eigene, noch nicht verwendete Uploads oder was schon am Termin hängt.
- Jede Datei gibt es nur einmal. Eine Serie hat einen Eintrag für alle Termine. Wird ein Termin aus der Serie gelöst, verweist er auf dieselbe Datei.
- Hängt eine Datei an keinem Termin mehr, wird sie sofort gelöscht. Uploads, zu denen nie ein Termin gespeichert wurde, verschwinden nach einem Tag.
- Erlaubt sind JPEG und PDF bis 15 MB, höchstens 10 je Termin. Der Server prüft den Anfang der Datei, nicht nur die Angabe des Geräts.
- Die Dateien liegen unverschlüsselt auf dem Server und gehören zum Backup. Dateien im Ordner ohne Eintrag in der Datenbank löscht die App nicht, damit nach dem Einspielen einer älteren Datenbank nichts verloren geht.
- Geräte legen Anhänge nicht im Zwischenspeicher ab (`no-store`).
- Der Server schickt Anhänge als `attachment` und mit einer Content-Security-Policy, die alles verbietet. In der App ändert das nichts, sie holt die Datei und zeigt sie selbst an. Nur wer die Adresse einer Datei direkt aufruft, bekommt sie heruntergeladen statt angezeigt.
- PDF zeigt die App mit PDF.js selbst an, die Datei verlässt das Gerät dafür nicht. Der Baustein (etwa 2 MB) wird erst beim ersten PDF geladen. Gezeichnet werden nur Seiten in der Nähe des sichtbaren Bereichs. In PDF enthaltene Skripte werden nicht ausgeführt.
- Passwortgeschützte PDF lassen sich nur über „Teilen“ in einer anderen App öffnen.
- PDF.js aktualisieren: aus dem npm-Paket `pdfjs-dist` die Dateien `legacy/build/pdf.min.mjs` und `pdf.worker.min.mjs` sowie `cmaps`, `standard_fonts` und `wasm` (ohne `quickjs*`) nach `public/pdfjs` kopieren und die Version hier anpassen.

### Stundenpläne

- Jede Person kann mehrere Pläne haben. An einem Tag gilt der mit dem spätesten Beginn bis zu diesem Tag, frühere bleiben für die Vergangenheit erhalten.
- Ein Plan hat 1 bis 12 Stunden mit Beginn und Ende und je Wochentag (Montag bis Freitag) höchstens ein Fach pro Stunde. Eine Doppelstunde sind zwei Einträge.
- Fächer (seit 0.71.0): Die Liste macht nur Vorschläge, im Plan steht der Name als Text. Sie kommt mit `GET /api/timetables` als `subjects` und liegt nach der ersten Änderung in `meta` unter `faecher` (JSON, höchstens 100), vorher gilt `FAECHER` aus `server/stundenplan.js`. Umbenennen ändert auch alle Pläne, Löschen nur die Liste. Groß- und Kleinschreibung zählt beim Vergleich nicht.
- Beim Bearbeiten schickt die App immer den ganzen Plan. Ändern zwei Personen gleichzeitig, gilt die zuletzt gespeicherte Fassung.
- „Entfällt“ und „Vertretung“ stehen in `lesson_changes` und hängen an Person, Tag und Stunde, nicht am Plan. Sie werden nach 60 Tagen beim nächsten Eintrag gelöscht. Eine Nachricht lösen sie nicht aus. „Ganzer Tag entfällt“ trägt für jede Stunde des Tages einen Ausfall ein, auch für mehrere Personen auf einmal, und ersetzt dabei Vertretungen.
- Feiertage und Ferien leeren den Plan immer, auch wenn jemand sie im Kalender ausgeblendet hat. Fehlen die Ferien, weil die Quelle nicht erreichbar war, erscheint in den Ferien Unterricht. Bewegliche Ferientage kennt der Stundenplan nicht.
- Alle Mitglieder sehen alle Stundenpläne.
- Auf „Heute“ sehen Kinder nur ihren eigenen Tag, Erwachsene den aller mit Stundenplan. Beginn und Ende zählen ohne entfallene Stunden.

### Aufräumen

- Nur `admin`, nur für vergangene Tage, nie von selbst. Zur Wahl stehen „Nur Anhänge“ und „Termine und Anhänge“.
- Es zählt der letzte Tag eines Termins, bei beendeten Serien der ihrer letzten Ausführung. Serien ohne Ende und Geburtstage bleiben samt Anhängen stehen.
- Betroffen sind auch private Termine anderer. Der Server nennt nur Anzahl und Größe, nie Titel.
- Eine Datei wird nur gelöscht, wenn kein bleibender Termin mehr auf sie verweist.
- Die App schickt die angezeigten Zahlen mit. Stimmen sie nicht mehr, löscht der Server nichts.
- Vorher entsteht das Backup `vor-aufraeumen`. Klappt es nicht, wird nichts gelöscht. Gelöschte Termine stehen noch in den Backups, bis diese ablaufen.

### Hilfe

- Ein einziges Dokument in `public/hilfe.js`. Jedes „?“ öffnet es ganz und springt an den passenden Abschnitt, „Inhalt“ führt zum Verzeichnis. Sie liegt über der aktuellen Seite, Eingaben in offenen Dialogen bleiben erhalten.
- Verknüpft sind Anmeldung, alle Hauptseiten, alle Bereiche der Verwaltung und die Dialoge für Termin, Geburtstag, Aufgabe, Zettel, Mitglied und Familientafel. Im Kalender und bei den Familien-Infos richtet sich die Stelle nach der gewählten Ansicht.
- Sie ist für alle gleich, auch vor der Anmeldung und ohne Verbindung. Deshalb gehören keine Angaben zur Familie hinein.
- Kennungen beginnen mit `h-`. `tests/hilfe.test.js` prüft, dass jeder Verweis ein Ziel hat, jede Seite ein „?“ trägt und jede in „…“ genannte Schaltfläche in der App vorkommt.

### Farben an Terminen

- `events.color`: leer heißt „Automatisch“ (Farbe der Person, bei mehreren die gemeinsame Farbe), `none` heißt „Keine Farbe“, sonst der Schlüssel einer der 21 Farben, elf kräftige und zehn sanfte. Seit 0.29.0 stehen alle auch für Mitglieder zur Wahl. Die Farbe gilt für alle, die den Termin sehen, auch auf der Familientafel.
- Die Schlüssel stehen in `server/termine.js` und mit Namen in `public/kalender.js`, die Farbwerte in `app.css`. Ein Test vergleicht alle drei. Weitere Farben brauchen keine Datenbankänderung.
- Bei Serien gilt die Farbe wie andere Änderungen für einen oder alle Termine. Ältere, noch geöffnete Apps schicken das Feld nicht mit, dann bleibt es beim Bisherigen. Geburtstage haben keine eigene Farbe.
- Die gemeinsame Farbe steht in `meta` unter `gemeinsame_farbe`, ohne Eintrag gilt `hellblau`, `none` heißt neutral. Ändern darf sie, wer verwaltet („Verwaltung“, „Gemeinsame Termine“). Alle bekommen sie mit `GET /api/state` als `sharedColor`, die Familientafel mit `GET /api/board`. Eine Änderung meldet der Server als `members`, dadurch laden alle Geräte sofort neu.
- Farbwahl ist überall dieselbe Liste (`farbFeld` in `public/app.js`): am Termin, bei Mitgliedern, bei der Ersteinrichtung und für gemeinsame Termine. Sie nennt überall, welchem Mitglied eine Farbe gehört, am Termin auch die Farbe der gemeinsamen Termine.
- „Automatisch“ speichert keine Farbe, sondern richtet sich bei jeder Anzeige nach der Person. Ändert jemand deren Farbe in der Verwaltung, wechseln ihre Termine sofort mit, auch vergangene und auf der Familientafel. Selbst gewählte Farben bleiben.
- Alle Termine von vor 0.28.0 und importierte stehen auf „Automatisch“.
- Handy-Monat: Termine liegen als Balken im Raster der Tage, mehrtägige laufen je Woche durch. Je Tag passen fünf Zeilen, sonst steht in der letzten die Zahl der übrigen. Jede Woche ist so hoch, wie ihr vollster Tag es braucht (`--zeilen`, mindestens zwei, auf hohen Bildschirmen drei). Angetippt wird immer der Tag, danach rückt die Tagesliste in den sichtbaren Bereich. Ab 700 px Bildschirmhöhe sind alle Wochen gleich hoch (seit 0.64.0), darunter sind Wochen mit weniger Terminen niedriger. Der Monat am Computer ist unverändert, nur mit den neuen Farben.
- Tastatur am Handy (0.58.1): Sie verkleinert die Seite nicht. `messeTastatur()` in `app.js` liest über `visualViewport`, wie viel sie unten verdeckt, und legt es als `--tastatur` ab. Dialoge heben sich darum an und werden entsprechend niedriger. Unter 100 px zählt nichts, ebenso beim Vergrößern mit zwei Fingern.
- Die Kopfzeile des Kalenders (`.kalenderfest`) bleibt von 340 bis 1099 px Breite beim Blättern stehen, außer bei weniger als 600 px Höhe oder wenn oben ein Hinweis steht.
- Hinter der Statusleiste liegt ein fester Streifen in Hintergrundfarbe (`body::before`), so hoch wie `safe-area-inset-top`.

### Einführung

- Nach jedem Anmelden mit Passwort oder Passkey und nach der Ersteinrichtung bietet die App die Einführung an, nicht beim normalen Öffnen. Schon angemeldete Geräte zeigen das Angebot daher erst nach dem nächsten Anmelden.
- „Überspringen“ schließt nur, beim nächsten Anmelden kommt die Frage wieder, auch nach einem vollständigen Durchlauf. „Nicht mehr anbieten“ setzt `members.offer_tour` auf 0 und gilt für die Person auf allen Geräten. Unter „Ich“ lässt sich das Angebot wieder einschalten und die Einführung jederzeit starten.
- Sie wechselt durch die echten Seiten. Ein Dialog über der ganzen App markiert die Stelle und sperrt alles darunter, es wird nichts angelegt oder geändert. Weiter geht es mit „Weiter“ oder einem Tipp auf die markierte Stelle. Danach steht wieder die Seite von vorher da.
- Gerollt wird je Ausrichtung höchstens einmal, an eine vorher ausgerechnete Position (`rolle`). Mehrere Bewegungen hintereinander zeigt das iPhone anders an, als es sie meldet. Passen Stelle und Karte nicht zugleich auf den Bildschirm, steht die Stelle oben und die Karte unten darüber.
- Neun Schritte, ohne „Verwaltung“ acht. Kinder bekommen eigene Texte. Fehlt eine Stelle, steht die Erklärung in der Mitte.
- Neue Schritte kommen in `SCHRITTE` (`public/einfuehrung.js`): Seite, gesuchte Stelle, Titel, Text. Ein Test prüft, dass genannte Schaltflächen in der App vorkommen.

### Wege am Handy (seit 0.55.0)

- Unter 1100 px: Leiste mit „Heute“, „Kalender“, „Aufgaben“, „Listen“, „Mehr“. `ansichtMehr()` führt zu den Seiten in `MEHR_SEITEN` und zur Hilfe. Am Desktop gibt es „Mehr“ nicht, wer dort landet, sieht „Heute“.
- Der Safe ist die Ansicht `safe`. Zeilen und Reiter dorthin tragen die Klasse `nurmitsafe`, `zeigeSafeWege()` blendet sie ein, sobald `GET /api/safe` ihn für diese Person meldet. Benachrichtigungen verweisen weiter auf `?ansicht=infos&safe=1`, das führt zum Safe.
- `neuDialog()` ist das Plus auf „Heute“. Pinnwand und Familien-Infos stehen dort nur, wenn es Zettel oder eine fällige Wartung gibt. Die Wetterkarte entfällt, wenn kein Wetter da ist.
- `mitWischen()` blättert den Monat, seit 0.62.1 auch in der breiten Ansicht auf Tablets: ein Finger, mindestens 50 px, überwiegend waagerecht, höchstens 0,8 s. Die äußeren 30 px bleiben der Zurück-Geste des Geräts.
- **Woche (seit 0.66.0):** `public/woche.js` zeichnet Montag bis Sonntag in zwei Formen. `wochenListe()` zeigt die Tage untereinander, `wochenRaster()` ein Raster mit Uhrzeiten. Am Handy stehen beide im Menü („Woche“, „Woche mit Uhrzeiten“), ab 1100 px nur das Raster. `zustand.alsWoche` ist `tage`, `stunden` oder leer. Geladen wird wie beim Monat, denn ein Monat bringt immer ganze Wochen mit.
  - Das Raster reicht von 7 bis 21 Uhr und wächst, wenn ein Termin früher oder später liegt. Ganztägiges, Mehrtägiges, Termine über Mitternacht und Feiertage stehen darüber. Ohne Ende gilt eine Stunde.
  - Überschneidungen teilen sich die Breite. Am Handy liegen sie versetzt übereinander, wenn sie mindestens 45 Minuten auseinander beginnen.
  - Ein Tipp auf den Termin öffnet ihn, ein Tipp auf den Tag zeigt ihn im Monat (auf der Tafel die Termine des Tages).
- Kopfzeile des Kalenders (seit 0.64.0): Unter 1100 px steht dort der Monat oder die Woche (öffnet die Monatswahl), sonst „Liste“ oder „Stundenplan“, rechts Menü, Filter und Plus. `artMenue()` öffnet die Darstellungen samt Hilfe als Dialog mit der Klasse `menue`, damit Zurück ihn schließt. Pfeile zum Blättern gibt es nur noch ab 1100 px. „Heute“ steht neben dem gewählten Tag, sobald es ein anderer ist.
- Filter im Kalender sind eingeklappt. Ist einer aktiv, steht er mit „Alle zeigen“ über dem Kalender.

### Zurück-Taste und ungespeicherte Eingaben (seit 0.53.0)

- `public/zurueck.js` legt im Verlauf des Browsers je offener Ebene einen Eintrag an, die Adresse bleibt gleich. Ebenen sind jede Seite außer „Heute“, eine geöffnete Liste, ein Bereich der Verwaltung, ein Stundenplan, ein Dokument im Safe, der Kalender der Familientafel und jedes Fenster.
- Zurück schließt immer die oberste Ebene. Schließt jemand sie auf anderem Weg, nimmt die App den Eintrag wieder weg. Neue Unterseiten gehören in `seitenEbenen()`, Fenster zählen von selbst.
- „Verwaltung“, „Ich“ und „Safe“ liegen am Handy immer unter „Mehr“, Pinnwand, Infos und Suche nur, wenn man von dort kam (`zustand.ueberMehr`, `kamUeberMehr()`). Danach richten sich Zurück und `zurueckKnopf()`.
- Der Eintrag muss entstehen, bevor sich die Seite ändert (`merkeWechsel()`): iOS fotografiert die Seite beim Anlegen und zeigt das Bild während der Wischgeste (behoben mit 0.53.1).
- Formulare in Fenstern mit „Abbrechen“ fragen nach, wenn sich etwas geändert hat. Verglichen wird mit dem Stand vor der ersten Berührung. Passwörter, Suche und Dateiauswahl zählen nicht.
- Chrome auf Android schließt ein Fenster nach mehrfachem Zurück ohne Berührung dazwischen auch gegen `cancel`. Hat nicht die App geschlossen (`d.close()`) und steht noch etwas darin, öffnet `bleibtOffen()` es samt Rückfrage wieder (seit 0.62.2).
- `overscroll-behavior-y: contain` am `html` verhindert, dass Ziehen nach unten die App auf Android neu lädt (seit 0.62.2).
- Ein Fenster lehnt das Schließen ab, indem es das Ereignis `cancel` verhindert, zum Beispiel beim Hochladen eines Backups.

### Familientafel

- Ein Gerät im Haus zeigt die Übersicht ohne Benutzer. Ändern lassen sich dort nur Artikel auf freigegebenen Einkaufslisten. Verbunden wird es unter der Anmeldung mit „Als Familientafel verbinden“.
- Verwaltungsberechtigte erzeugen dafür unter „Verwaltung“, „Familientafeln“ einen achtstelligen Code. Er gilt 15 Minuten und einmal. Gespeichert wird nur seine Prüfsumme. Falsche Codes sind auf 8 je Adresse und 60 insgesamt in 15 Minuten begrenzt.
- Danach hält das Cookie `family_board` die Verbindung, höchstens 400 Tage ohne Benutzung. Es gilt ausschließlich für Routen mit `tafel: true`. Jede andere Route antwortet damit „nicht angemeldet“, ein Test prüft das für alle Routen. Ist auf dem Gerät jemand angemeldet, gilt die Person.
- „Anderes Gerät verbinden“ erzeugt einen neuen Code. Das bisherige Gerät fällt erst weg, wenn der Code benutzt ist. Löschen trennt sofort, das Gerät zeigt dann die Anmeldung.
- `GET /api/board` liefert nur Felder, die auf der Tafel stehen, seit 0.26.0 auch Notizen von Terminen und Aufgaben, ganze Zettel samt Stimmen und die freigegebenen Listen. Private Termine und solche mit `hide_on_board` lässt der Server weg, ebenso Erinnerungen und Benutzernamen. Von Anhängen an Terminen nennt er nur die Anzahl. Alles Übrige ist für jeden sichtbar, der vor dem Gerät steht.
- Inhalt: Termine von heute bis in sieben Tagen (alles ab übermorgen unter „Demnächst“), Schule (nach Schulschluss die des nächsten Tages), offene Aufgaben bis heute, Pinnwand, Geburtstage der nächsten 14 Tage, Feiertage und Ferien der nächsten 30 Tage, Wetter am Heimatort und an den gezeigten Terminen.
- Antippen öffnet die Einzelheiten zum Ansehen, „und 3 weitere“ die ganze Liste. Offene Dialoge folgen dem neuesten Stand und schließen, wenn der Eintrag wegfällt oder zwei Minuten lang niemand das Gerät berührt.
- Kalender: `GET /api/board/calendar?month=JJJJ-MM` liefert einen Monat samt aufgefüllten Wochen, mit denselben Feldern und Ausschlüssen wie die Übersicht. Der Server erlaubt 12 Monate zurück und 24 voraus. Nur zum Ansehen. Wie viele Termine je Tag erscheinen, richtet sich nach der Höhe des Bildschirms, mindestens zwei Zeilen. Der gezeigte Monat wird bei jeder Änderung neu geladen, aber nicht auf dem Gerät gespeichert. Nach zwei Minuten ohne Berührung erscheint wieder die Übersicht.
- `GET /api/board/files/:id` gibt nur Dateien heraus, die an einem gültigen Zettel der Pinnwand hängen, bei eingeschalteten Kontakten auch deren Dokumente.
- **Route (seit 0.60.0, Fenster seit 0.61.0):** In den Einzelheiten eines Termins mit Ort steht „Route anzeigen“. Die Startadresse liegt in `meta` (`startadresse`) und gilt für alle Tafeln. `GET /api/boards` und `GET /api/board` liefern sie als `routeStart`, sonst bekommt sie niemand. Bei einer Internetadresse im Feld „Ort“ entfällt der Knopf. Ob Google den Ort findet, prüft die App nicht.
  - Mit Startadresse zeigt ein Fenster `/karte.html`, die einzige Seite, die etwas Fremdes laden darf. Sie hat eine eigene Content-Security-Policy (`frame-src` nur Google Maps, einbetten nur durch die App selbst) und bettet `google.com/maps?…&output=embed` ein, abgeschottet mit `sandbox` und ohne Herkunftsangabe. Start und Ziel stehen hinter dem `#` und damit in keinem Zugriffsprotokoll.
  - Diese Einbettung braucht keinen Schlüssel, Google beschreibt sie aber nicht mehr. Der beschriebene Weg (Maps Embed API) verlangt Schlüssel und Abrechnungskonto. Fällt die Einbettung weg, bleibt „In Google Maps öffnen“ im selben Fenster. `KARTE_IM_FENSTER` in `public/tafel.js` schaltet das Fenster ab. Die normale Seite von Google Maps lässt sich nicht einbetten.
  - Ohne Startadresse öffnet der Knopf Google Maps in einem neuen Tab und Google fragt nach dem Standort.
  - Berührungen auf der Karte bekommt die Tafel nicht mit, das Fenster schließt daher erst nach fünf Minuten.
- **Kontakte (seit 0.59.0):** `boards.show_contacts` gilt je Tafel und ist voreingestellt aus. Der Schalter „Kontakte zeigen“ steht unter „Verwaltung“, „Familientafeln“ an der Tafel. Eingeschaltet liefert `GET /api/board` die Kontakte ohne `adults_only`, sonst `contacts: null`, und im Kopf erscheint „Kontakte“. Nur zum Ansehen, Nummern ohne Anrufknopf. Nach zwei Minuten ohne Berührung erscheint wieder die Übersicht. Schaltet man sie aus, verschwinden sie sofort, auch aus dem gemerkten Stand auf dem Gerät, sobald es Verbindung hat.
- Einkauf: `shopping_lists.on_board` ist voreingestellt aus. Der Schalter „Auf der Familientafel zeigen“ steht unter „Liste bearbeiten“, sobald es eine Tafel gibt, und darf wie der Name von allen geändert werden. Die Tafel kann dort Artikel eintragen, ändern, abhaken, löschen und Abgehakte entfernen. Bei nicht freigegebenen Listen antwortet der Server mit 404. Umbenennen, Löschen und Freigeben von Listen geht von der Tafel aus nicht. Anders als am Handy werden Haken ohne Verbindung nicht nachgereicht.
- Der Schalter „Nicht auf der Familientafel zeigen“ erscheint am Termin, sobald es eine Tafel gibt. Bei privaten Terminen entfällt er. Ältere, noch geöffnete Apps ändern den Wert nicht.
- Live-Abgleich: Die Tafel bekommt nur `board` als Meldung, nie einen Inhalt. Zusätzlich fragt sie alle fünf Minuten nach. Nach zwei Minuten ohne Verbindung erscheint ein Hinweis mit der Zeit des letzten Stands. Dieser liegt auf dem Gerät (`localStorage`, `tafel`) und verschwindet beim Trennen.
- Die Tafel hält den Bildschirm an, soweit der Browser es erlaubt (Wake Lock, nur über HTTPS). Verlässlicher ist die Einstellung am Gerät. Neue Versionen der App lädt sie nach einem Neustart des Servers von selbst.
- **Begrüßung (seit 0.52.0, neue Sprüche seit 0.62.0):** Über der Übersicht steht `begruesse()` aus `public/gruss.js`, siehe „Begrüßung“. Der Familienname steht in `meta` unter `familienname`, `GET /api/state` und `GET /api/board` liefern ihn als `familyName`.
- **Aufgaben (seit 0.65.0):** `GET /api/board` liefert in `todos` alle offenen Aufgaben, auch spätere und ohne Datum, in `todosDone` die heute abgehakten. Aufgaben mit `todos.hide_on_board` lässt der Server weg. Ist eine Wiederholung heute erledigt, erscheint die nächste erst morgen. Die Übersicht zeigt weiter nur Fälliges und Überfälliges, darunter führt „Alle Aufgaben“ zur Ansicht nach Personen (`tafelAufgaben()`): eine Spalte je Mitglied, dazu „Für alle“ ohne Zuständige. Wer zu mehreren zuständig ist, dessen Aufgabe steht in jeder dieser Spalten. „2 von 3“ zählt, was heute fällig, überfällig oder erledigt ist. Abhaken kann die Tafel nicht. Der Schalter erscheint an der Aufgabe, sobald es eine Tafel gibt. Ältere, noch geöffnete Apps ändern ihn nicht.
- **Woche (seit 0.66.0):** „Monat“ und „Woche“ stehen rechts über dem Kalender, die Wahl merkt sich das Gerät (`localStorage`, `tafel-woche`). Die Woche braucht keine eigene Schnittstelle: Sie nutzt den Monat, in dem ihr Montag liegt, dessen Daten bis zum 37. Tag reichen. Es gelten dieselben Grenzen beim Blättern.
- **Umschalter:** Es sind drei Knöpfe, mit „Kontakte“ vier. Sie stehen quer rechts neben der Begrüßung, hoch darüber, und behalten beim Wechseln ihren Platz. Im Kalender blättert auch Wischen, in denselben Grenzen wie die Pfeile.
- **Kalenderwochen (seit 0.52.0):** Der Schalter im Kalender der Tafel gilt je Gerät (`localStorage`, `tafel-kw`), voreingestellt aus.

### Darstellung hell und dunkel

- **Schriftgröße (seit 0.62.2):** `<meta name="text-scale" content="scale">` übernimmt ab Chrome 146 die Schriftgröße des Geräts. Schriftgrößen stehen in `rem`. Seit 0.62.3 gilt am `html` eine Obergrenze von 24 px (150 %), Überschriften und untere Leiste wachsen nur, soweit die Breite reicht. Ab etwa 125 % stehen Personen untereinander. `rem` in Medienabfragen zählt immer in der eingestellten Größe, ohne Obergrenze.
- Unter „Ich“ wählt man „Automatisch“, „Hell“ oder „Dunkel“. „Automatisch“ ist Standard und folgt dem Gerät, auch wenn es während der Benutzung umschaltet.
- Die Wahl liegt auf dem Gerät (`localStorage`, `modus`) und gilt auch vor der Anmeldung.
- `modus.js` setzt `data-modus` am `html`-Element und die Farbe der Statusleiste. Die dunklen Farben stehen in `app.css` unter `:root[data-modus=dunkel]`, nicht mehr in einer Medienabfrage.
- Startbild und Tastatur bestimmt weiter das Gerät.

### Begrüßung

- `public/gruss.js` macht aus der Lage (`lageVon()`) Anrede und Satz (`begruesse()`), für eine Person auf „Heute“ und für die Familie auf der Tafel. Fast jeder Satz steht in beiden Formen da.
- Zuerst besondere Tage, der erste passende gewinnt: Geburtstag, Ostern, Weihnachten, Silvester, Neujahr, Nikolaus, Advent und weitere Anlässe, Zeitumstellung, letzter Schultag, Ende und Beginn der Ferien, Feiertage. Sonst wählt der Tag eines der passenden Themen: Woche, Schule, Wetter, Termine und Aufgaben, Jahreszeit, Allgemeines. Nachts nur Ruhiges.
- Kein Zufall und kein Merken: Gleicher Tag, gleiche Tageszeit und gleiche Lage ergeben denselben Satz, auch wenn die Tafel jede Minute neu zeichnet. Kommt etwas dazu, etwa das Wetter, kann er sich einmal ändern.
- Auf der Tafel zählt nur, was der Server ihr ohnehin gibt. Auf „Heute“ zählen eigene Termine, eigene Aufgaben und der eigene Stundenplan. Schule und Ferien erwähnt der Spruch nur, wenn es einen Stundenplan gibt.

### Wetter

- **Vorhersage im Fenster (seit 0.62.0):** Ein Tipp auf das Wetter öffnet `public/wetterfenster.js`, auf „Heute“ und auf der Tafel. `GET /api/weather/forecast` gilt für den Heimatort, `POST` für den gerundeten Standort, `GET /api/board/weather/forecast` für die Tafel. Geliefert werden acht Tage mit allen Stunden, erst auf Antippen geladen, je Ort 30 Minuten gemerkt und bei einer Störung bis zu 12 Stunden weiter gezeigt. `pruefeAussicht()` übernimmt nur Werte in erwarteter Form. `rain` (Prozent) und `mm` stehen bei der Stunde, in der es fällt: Open-Meteo meldet beides für die Stunde davor, der Server verschiebt es.

- Quelle ist Open-Meteo (`api.open-meteo.com`, Ortssuche über `geocoding-api.open-meteo.com`), kostenlos für nicht kommerzielle Nutzung und ohne Schlüssel. Daten unter CC BY 4.0, die App nennt die Quelle an der Anzeige und in der Verwaltung.
- Nur der Server fragt ab. Nach draußen gehen auf zwei Nachkommastellen (rund ein Kilometer) gerundete Koordinaten oder der gesuchte Ortsname. Ob Open-Meteo Koordinaten protokolliert, liegt dort, laut Bedingungen bis zu 90 Tage.
- Ohne Einstellung gibt es keinen Heimatort: `GET /api/weather` meldet `unset`, wer verwaltet, sieht auf „Heute“ den Hinweis samt Knopf. Der gewählte Ort steht in `meta` unter `wetter_ort`.
- Je Ort gilt ein Ergebnis 15 Minuten. Klappt der Abruf nicht, zeigt die App bis zu zwei Stunden den letzten Stand vom selben Tag, danach „gerade nicht verfügbar“. Neuer Versuch frühestens nach zwei Minuten. Höchstens 50 Orte im Speicher und 2000 Abrufe am Tag.
- Der aktuelle Standort ist ein Schalter unter „Ich“ und gilt je Gerät (`localStorage`, `standort`). Das Gerät rundet ihn selbst, schickt ihn per `POST`, und der Server speichert und protokolliert ihn nicht.
- Die App fragt den Standort höchstens alle 30 Minuten ab. Ohne Erlaubnis oder Antwort gilt der Heimatort mit Hinweis. Ob iOS bei jedem Öffnen neu um Erlaubnis bittet, entscheidet iOS.
- Voraussetzung für den Standort ist HTTPS.
- Die Ortssuche findet Ortsnamen, deutsche Postleitzahlen aber nicht.
- Nach dem Start lädt der Server das Wetter einmal. Im Protokoll steht `[Wetter] Abruf klappt` und `[Wetter] Vorhersage klappt` oder der Fehler.
- `WETTER_URL` und `WETTER_ORTE_URL` ersetzen die Quelle, ein leeres `WETTER_URL` schaltet den Abruf ab (für Tests).

### Wetterwarnungen (seit 0.69.0)

- Quelle sind die amtlichen Warnungen des Deutschen Wetterdienstes, abgerufen über `api.brightsky.dev/alerts`, ohne Schlüssel und nur für Deutschland. Nur der Server fragt, immer für den Heimatort mit gerundeten Koordinaten. Der Standort vom Handy geht nie dorthin.
- `alerts` steht in `GET` und `POST /api/weather` und in `GET /api/board/weather`: `place`, `at`, `failed`, `outside`, `list` mit `level` 1 bis 4, `title`, `from`, `until`, `text`, `advice`. `null` heißt ausgeschaltet oder kein Heimatort.
- Ein Ergebnis gilt 10 Minuten, neuer Versuch nach einem Fehler frühestens nach 2 Minuten. Bis zu einer Stunde gilt der letzte Stand, danach `failed`, und das Fenster sagt „Warnungen sind gerade nicht abrufbar“. Eine langsame Antwort hält das Wetter höchstens 4 Sekunden auf.
- Passt ein Datensatz nicht, gilt der ganze Abruf als gescheitert, damit keine Warnung still fehlt. Status 404 heißt `outside`. Abgelaufene Warnungen filtern Server und Oberfläche.
- Sichtbar ist nur ein Ausrufezeichen in der Farbe der höchsten Stufe, der Text steht im Fenster der Vorhersage. Keine Benachrichtigungen.
- Ausschalten: „Verwaltung“, „Wetter“ (`PUT /api/weather/alerts`, `meta` `wetter_warnungen`). `WARNUNG_URL` ersetzt die Quelle, leer oder mit leerem `WETTER_URL` gibt es keinen Abruf.

### Wetter an Terminen

- Für Termine mit Ort von heute bis in sieben Tagen. `GET /api/weather/events` nimmt die Termine aus derselben Abfrage wie der Kalender, es gilt also dieselbe Sichtbarkeit. Die App lädt es getrennt, der Kalender wartet nicht darauf.
- Aus dem Ortsfeld liest der Server nur den Ortsnamen: den Text nach einer Postleitzahl, sonst den letzten Teil nach einem Komma oder ein allein stehendes Wort, wenn es wie ein Ortsname aussieht. Straße, Hausnummer, Postleitzahl, Titel und Personen gehen nie nach draußen. Steht im Ortsfeld nur ein einzelnes großgeschriebenes Wort, wird es als Ortsname gesucht, übliche Begriffe wie „Halle“ oder „Oma“ ausgenommen.
- Ohne erkennbaren Ort („R. 103“, „Altenzentrum St. Stephan“) gibt es kein Wetter.
- Bei gleichnamigen Orten gewinnt Deutschland, dann die höchste Einwohnerzahl. Der erkannte Ort steht im geöffneten Termin. Eine Postleitzahl hilft beim Unterscheiden nicht, die Quelle liefert sie kaum.
- Mit Uhrzeit zählen die vollen Stunden vom Beginn bis zum Ende, ohne Ende die Stunde des Beginns. Gezeigt werden Tiefst- und Höchstwert, die ungünstigste Wetterlage und das höchste Niederschlagsrisiko. Ganztägige Termine bekommen Tageswerte, mehrtägige für jeden Tag.
- Orte merkt sich der Server bis zum Neustart (längstens 30 Tage), Vorhersagen eine Stunde. Bei einer Störung gilt die letzte Vorhersage bis zu zwölf Stunden. Höchstens 25 Orte je Abfrage.

### Import aus FamilyWall

- Nur `admin`, einmaliger Abruf auf Knopfdruck, kein laufender Abgleich. Der Server ruft nur `https://` bei `familywall.com` ab, ohne Weiterleitungen, höchstens 10 MB, Abbruch nach 45 Sekunden.
- Der Link ist wie ein Passwort. Er wird weder gespeichert noch protokolliert.
- Erst kommt eine Vorschau, sie liegt 30 Minuten im Speicher und gilt nur für die Person, die sie geladen hat. Es gibt immer nur eine.
- „Nur ab heute“ lässt Vergangenes weg. Laufende Serien beginnen mit dem nächsten Termin, der nicht ausfällt.
- Personen ordnet der Server nach Namen oder Vornamen zu. Bleibt niemand übrig, bekommen alle `admin` den Termin.
- Übernommenes ist nicht privat und hat keine Kategorie. Über den Import selbst bekommt niemand eine Nachricht.
- Die gewählte Erinnerung (voreingestellt `m30`) bekommen nur kommende Termine mit Uhrzeit, auch laufende Serien. Ganztägige und vergangene bekommen keine. Geburtstage erinnern wie jeder Geburtstag.
- Beim Update auf 0.20.2 bekamen bereits importierte kommende Termine mit Uhrzeit `m30`, wenn dort keine Erinnerung gesetzt war.
- Jährliche ganztägige Termine ohne Ende stehen einzeln in der Vorschau und werden Geburtstag, normaler Termin oder ausgelassen. Das Geburtsjahr gilt als unbekannt.
- Wiederholungen, die die App nicht abbilden kann (etwa „jeden ersten Montag im Monat“), nennt die Vorschau mit Grund und lässt sie aus. Lange Titel und Orte stehen vollständig in der Notiz, sie endet nach 1000 Zeichen.
- `import_uid` verhindert Doppelte bei einem zweiten Import. Wer einen übernommenen Termin löscht, bekommt ihn beim nächsten Import wieder.
- „Entfernen“ löscht alle Termine eines Imports, auch danach geänderte und einzeln verschobene, samt Anhängen.
- Fehler beim Abruf kommen als 422, weil die Oberfläche 502 bis 504 als „App nicht erreichbar“ deutet.

### Import einer Kalenderdatei (seit 0.31.0)

- Nur `admin`. Die Datei (höchstens 10 MB) geht als Körper an `POST /api/import/file` und wird nicht gespeichert. Gelesen wird sie mit demselben `leseIcal()` wie FamilyWall, als UTF-8, sonst als Windows-1252.
- Die Vorschau liegt 30 Minuten im Speicher und gilt nur für die Person, die sie geladen hat.
- Gleiche Titel bilden eine Zeile mit Schalter und Farbe. Bei mehr als 30 verschiedenen Titeln gibt es nur eine Zeile für alle.
- Personen, Kategorie (auch neu), Erinnerung und „Ort übernehmen“ gelten für den ganzen Import. Teilnehmer und Alarme aus der Datei zählen nicht. Nichts wird privat, niemand bekommt über den Import eine Nachricht.
- Als Müllkalender gilt eine Datei, wenn ihr Name oder mindestens die Hälfte der Termine danach klingt. Dann schlägt die App Farben je Tonne, die Kategorie „Müllabfuhr“, die Erinnerung `d1-18:00` und „ohne Ort“ vor. Titel mit „mobil“ (Schadstoffmobil) sind abgewählt. Alles bleibt änderbar.
- Voreingestellt ist „Nur ab heute“. Die Wahl erscheint nur, wenn die Datei Vergangenes enthält. Vergangene Termine bekommen keine Erinnerung.
- Schon vorhanden ist ein Termin mit gleicher `import_uid` oder, im Kalender gleichen Namens, mit gleichem Titel, Tag und gleicher Uhrzeit. Damit stören neue Kennungen beim nächsten Export nicht.
- „Bisherige Termine ersetzen“ (voreingestellt aus) löscht kommende Termine aus früheren Importen gleichen Kalendernamens, deren Beginn zwischen dem ersten und letzten Beginn der neuen Datei liegt, auch geänderte und auch Zeilen, die jetzt abgewählt sind. Serien, die schon früher begonnen haben, bleiben. Löschen und Anlegen laufen in einer Transaktion.
- Ganztägige Termine desselben Imports am selben Tag mit derselben Erinnerungszeit kommen je Person als eine Nachricht: „Morgen: Bioabfall, Restabfall“. Wer dort abholt, bekommt diesen Termin einzeln.

### Dokumentensafe (seit 0.37.0)

- Eigene Seite, siehe „Wege am Handy“. Sichtbar für alle mit Zugang oder Einladung und für `admin`, nie für Kinder. Ver- und entschlüsselt wird nur im Browser (Web Crypto, daher nur über HTTPS oder `localhost`).
- **Schlüssel:** Ein zufälliger Safe-Schlüssel (AES-GCM, 256 Bit) sichert alle Angaben und Dateien, jeweils mit eigenem Zufallswert (12 Byte, steht vor dem Chiffrat). Mit abgesichert ist der Zweck: `safe-doc:UID`, `safe-file:UID:FID`, `safe-key:ART`. Vertauschte oder veränderte Teile lassen sich nicht öffnen.
- **Pakete (`safe_keys`):** Der Safe-Schlüssel liegt verpackt auf dem Server, je Person mit deren Safe-Passwort (`member`), einmal mit dem Notfallcode (`recovery`) und bei Einladungen mit dem Einladungscode (`invite`, 24 Stunden). Abgeleitet mit PBKDF2-HMAC-SHA-256, 600.000 Runden, 16 Byte Salz. Der Server lehnt weniger Runden ab.
- **Nachweis:** Aus dem Safe-Schlüssel entsteht per HKDF ein Nachweis, den die App bei jeder Anfrage im Kopf `X-Safe` schickt. Der Server kennt nur dessen SHA-256. Ohne Nachweis gibt er weder Chiffrate heraus noch nimmt er Änderungen an. Ein entsperrtes Handy ohne Safe-Passwort genügt also nicht.
- **Codes:** 32 Zeichen (Notfall) und 16 Zeichen (Einladung) aus 30 Zeichen ohne 0, 1, I, L, O, U. Beim Einrichten wird erst gespeichert, wenn der Notfallcode als verwahrt bestätigt ist. Er wird nie im Klartext gesendet.
- **Was der Server sieht:** Zahl der Dokumente, Ablaufdaten samt Erinnerung, Größe der Dateien, Zeitpunkt der letzten Änderung, wer eine Datei hochgeladen hat, wer Zugang hat.
- **Öffnen mit Passkey (seit 0.38.1):** Der Passkey berechnet auf dem Gerät mit der WebAuthn-Erweiterung `prf` ein Geheimnis aus einem festen Text. Daraus entsteht mit HKDF-SHA-256 und eigenem Zufallswert der Schlüssel, mit dem der Safe-Schlüssel zusätzlich verpackt in `safe_passkeys` liegt. Das Geheimnis verlässt das Gerät nicht, der Server prüft hier keine Unterschrift und kann das Paket nicht öffnen. Einrichten geht nur mit Safe-Passwort. Kann ein Gerät `prf` nicht (iPhone vor iOS 18.4), sagt die App das und das Safe-Passwort gilt weiter. Neues Passwort durch die Verwaltung, gelöschter Passkey und entzogener Zugang entfernen das Paket, ein geändertes Safe-Passwort nicht.
- **Ablaufdatum (seit 0.37.1):** steht verschlüsselt im Dokument und zusätzlich lesbar in `safe_docs.expires`, dazu `remind` (`3,1` oder `1`, Monate vorher). Die App zeigt immer das verschlüsselte. Erinnert wird um 8 Uhr an alle Erwachsenen mit Zugang, mehrere Dokumente am selben Tag als eine Nachricht, ohne Titel. Gibt es den Tag im früheren Monat nicht, gilt dessen letzter. Ein neues Datum oder eine andere Erinnerung setzt `remind_since` und beginnt von vorn. In der Liste sind die letzten drei Monate und Abgelaufenes hervorgehoben.
- **Dateien** laufen durch `files` und `data/anhaenge` mit Typ `application/octet-stream` und Name „Safe“, verknüpft über `safe_files`. So kommen sie in Backup, NAS-Kopie und Download. `GET /api/files/:id` liefert sie nie aus, Termine und Zettel können sie nicht verwenden, „Aufräumen“ lässt sie stehen.
- **Schließen:** 3 Minuten ohne Tippen, 1 Minute im Hintergrund (5 Minuten, solange eine Datei oder ein Foto ausgewählt wird), Neuladen, Abmelden, entzogener Zugang. Der Schlüssel liegt nur in `tresor`, nie in `zustand`, und kommt so nicht in den Offline-Vorrat.
- Gleichzeitiges Bearbeiten: `version` je Dokument, die zweite Änderung wird abgelehnt.
- Zugang entziehen löscht das Paket der Person. Der Safe-Schlüssel wechselt dabei nicht, den Zugriff verhindert ab dann der Server.
- Den Notfallcode darf auch benutzen, wer verwaltet und keinen Zugang hat. Sind alle Passwörter und der Code weg, löscht „Code auch verloren?“ den ganzen Safe, mit dem Anmeldepasswort.
- **Backup:** Nach dem Zurückspielen gelten Zugänge, Safe-Passwörter und Notfallcode aus dem Backup.
- **Grenzen:** Wer den Server übernimmt, kann den Programmcode ändern und beim nächsten Öffnen das Passwort abgreifen. Aus einem gestohlenen Backup lassen sich Passwörter durchprobieren, dagegen hilft nur ein langes.

### Packlisten (seit 0.35.0)

- Liegen im Bereich „Listen“ (bis 0.35.0 „Einkauf“, Kennung in Adressen weiter `ansicht=einkauf`) hinter dem Umschalter „Packlisten“. Vorlagen und Listen stehen in derselben Tabelle (`pack_lists.is_template`).
- Alle sehen alle Listen und Vorlagen. Eintragen, ändern, abhaken und Listen anlegen dürfen alle, auch Kinder. Vorlagen ändern nur Erwachsene. Eine Liste löschen Erwachsene oder das Kind, das sie angelegt hat.
- Jeder Eintrag gehört einer Person oder ist gemeinsam (`member_id` leer). „Alle einzeln“ legt je Person einen eigenen an. Höchstens 300 Einträge je Liste. Wird ein Mitglied entfernt, verschwinden seine Einträge.
- „Packen starten“ kopiert die Vorlage ohne Haken, die Vorlage bleibt unverändert. Spätere Änderungen an ihr wirken nicht auf bestehende Listen. „Auch in die Vorlage“ übernimmt einen Eintrag, gleicher Text für dieselbe Person nur einmal.
- Eine Liste kann an einem Termin hängen, nicht an Geburtstagen. Wird der Termin gelöscht, bleibt die Liste ohne Termin.
- **Serien (seit 0.35.1):** Die Liste gilt für jeden Termin. Gespeichert wird nur `event_id`, die Spalte `occurrence` ist unbenutzt. Ein Haken zählt nur, wenn er nach dem vorigen Termin gesetzt wurde: ab Mitternacht nach dessen letztem Tag. Folgen Termine so dicht, dass dazwischen kein Vorabend liegt (täglich), schon ab dem Ende des vorigen, spätestens ab 18 Uhr am Vorabend. Entfallene Tage zählen nicht mit. Es läuft kein Aufräumen, die Regel steht in `packTage()` und gilt bei jeder Ausgabe und Erinnerung. Nach dem Ende der Serie bleibt der letzte Termin stehen.
- Löst sich ein einzelner Termin aus der Serie, bekommt er eigene Kopien der Listen (`packKopie()`). Haken wandern nur mit, wenn gerade für diesen Tag gepackt wird, die Serie beginnt dann offen. `copyPacks` nennt die Listen, die mitkommen (`[{ id, remind }]`). Ältere, noch geöffnete Apps schicken nichts (alle) oder `false` (keine).
- **Im Termin zuordnen (seit 0.35.1, seit 0.62.2 mehrere):** Feld „Listen“ in Anlage und Bearbeitung für Pack- und Einkaufslisten (`listenFeld()` in `public/packen.js`), gespeichert erst nach dem Termin. Schlägt das fehl, bleibt der Termin gespeichert und die App meldet es. Eine Liste hängt an höchstens einem Termin und zieht sonst um. Eine neue heißt wie der Termin, bei privaten wie die Vorlage oder „Packliste“, weil alle die Namen der Listen sehen. Eine zweite neue Packliste heißt wie ihre Vorlage. Wer den Termin nur lesen darf, ordnet mit „Listen speichern“ zu.
- **„Alles gepackt!“** hakt nach Rückfrage alle offenen Einträge für alle ab. Die Antwort nennt genau diese Einträge, „Rückgängig“ öffnet nur sie wieder.
- **Sichtbarkeit:** Wer den Termin nach `sicht()` nicht sehen darf, bekommt weder Titel noch Datum und kann die Verbindung nicht lösen. Die Liste selbst bleibt sichtbar.
- **Erinnerung:** abschaltbar, am Vorabend um 18 Uhr, nur wenn etwas fehlt und nur an die beim Termin Eingetragenen. Jede Person liest ihre eigenen Sachen. Gemeinsames und die Sachen von allen, die nicht eingetragen sind oder keine Benachrichtigungen haben, stehen bei den eingetragenen Erwachsenen. Die Nachricht nennt den Namen der Liste, nicht den des Termins.
- Offline nur zum Ansehen. Nicht auf der Familientafel. Die Suche findet Listen, Einträge und Namen von Vorlagen.

### Einkaufslisten am Termin (seit 0.62.2)

- `event_lists` verknüpft Termin und Einkaufsliste, höchstens 20 je Termin. Die Liste wird nie kopiert und darf an mehreren Terminen hängen. Nicht an Geburtstagen.
- Zuordnen darf, wer den Termin sieht: im Termin unter „Mehr Angaben“, „Listen“ oder in der Liste unter „Bearbeiten“, „An einen Termin hängen“. `PUT /api/events/:id/lists` bekommt nur Änderungen (`add`, `remove`), damit gleichzeitige Zuordnungen anderer erhalten bleiben.
- `GET /api/shopping` nennt je Liste die Termine, die die Person nach `sicht()` sehen darf, bei Serien den, der gerade dran ist.
- Serien: gilt für jeden Termin. Löst sich einer heraus, bekommt er dieselben Verknüpfungen (`verknuepfungKopie()`).
- Wird Termin oder Liste gelöscht, verschwindet nur die Verknüpfung.
- **Erinnerung:** je Verknüpfung einschaltbar, voreingestellt aus. Am Vorabend um 18 Uhr an alle beim Termin Eingetragenen, wenn mindestens ein Artikel offen ist. Nennt die Liste, nicht den Termin. Hängt dieselbe Liste an zwei Terminen am selben Tag, kommt eine Nachricht.
- Familientafel: Am Termin stehen nur Namen von Listen mit `on_board`.

### Einkaufslisten an Aufgaben (seit 0.63.0)

- `todo_lists` verknüpft Aufgabe und Einkaufsliste, höchstens 20 je Aufgabe. Es bleibt dieselbe Liste, sie darf an mehreren Aufgaben und Terminen hängen. Packlisten gehen nicht, gepackt wird für Termine.
- Zuordnen dürfen alle, weil alle alle Aufgaben und Listen sehen: in der Aufgabe unter „Einkaufslisten“ (`aufgabenListen()` in `public/todos.js`) oder in der Liste unter „Bearbeiten“, „An eine Aufgabe hängen“.
- `POST` und `PUT /api/todos` nehmen `lists: { add: [id], remove: [id], create: [Name] }`, alles in einer Transaktion mit der Aufgabe. Es kommen nur Änderungen. Fehlt `lists` (ältere, noch geöffnete Apps), bleiben die Listen, wie sie sind. `create` legt eine Liste an, außer an der Aufgabe hängt schon eine mit diesem Namen, damit wiederholtes Speichern nichts doppelt anlegt.
- `GET /api/todos` nennt je Aufgabe die Nummern der Listen (`lists`). Namen und offene Artikel nimmt die Oberfläche aus `GET /api/shopping`.
- Unter jeder offenen Aufgabe steht je Liste eine eigene Zeile, ein Tipp öffnet die Liste, auch auf „Heute“.
- Aufgabe und Liste sind unabhängig: Eine leere Liste hakt die Aufgabe nicht ab und umgekehrt. Bei Serien hängt immer dieselbe Liste an jeder Ausführung.
- Keine eigene Erinnerung, die Aufgabe erinnert schon.
- Wird Aufgabe oder Liste gelöscht, verschwindet nur die Verknüpfung.
- Familientafel: In den Einzelheiten der Aufgabe stehen nur Namen von Listen mit `on_board`.

### Suche (seit 0.34.0)

- Auf dem Handy über die Lupe auf „Heute“, ab 1100 px als eigener Punkt links.
- Termine sucht der Server (`POST /api/events/search`), weil die App nur den gezeigten Zeitraum lädt. Alles andere durchsucht die App in den Daten, die sie ohnehin hat. Darin fehlt schon, was die Person nicht sehen darf.
- Bei Terminen gilt `sicht()` wie überall. Was jemand nicht sehen darf, erscheint nicht und wird nicht mitgezählt, auch nicht über den Namen eines Anhangs. Die Familientafel hat keinen Zugriff.
- Gesucht wird bei Terminen in Titel, Ort, Notiz, Abholer, Kategorie, Namen der Personen und Namen der Anhänge. Alle Wörter müssen vorkommen. Groß und klein, Umlaute und Akzente sind egal (`falte()`, gleich in `server/suche.js` und `public/suche.js`).
- Mindestens 2, höchstens 100 Zeichen. Der Suchtext geht als POST, damit er nicht in den Protokollen von NGINX steht, und wird nicht gespeichert. Er bleibt in der App bis zum Schließen oder Abmelden im Feld.
- Eine Serie erscheint einmal: mit dem laufenden oder nächsten Tag, sonst mit dem letzten. Entfallene Tage zählen nicht.
- Der Server liefert je 50 kommende und vergangene Termine und die Gesamtzahl. Gezeigt werden je Bereich zuerst fünf.
- Offline durchsucht die App Aufgaben, Einkauf, Pinnwand und Familien-Infos. Termine fehlen dann.
- Nicht durchsucht werden der Inhalt von PDF und Bildern, Stundenpläne, Feiertage, Ferien und Aufgaben, die vor mehr als 14 Tagen erledigt wurden.

### Startseite „Heute“

- Sie nutzt dieselben Abrufe wie Kalender und Aufgaben, es gibt dafür keine eigene API. Solange sie offen ist, lädt die App Termine nur für heute und morgen.
- Gezeigt werden Termine, von denen die Person betroffen ist. Nur mitgelesene Kindertermine lässt das Gerät weg.
- Aufgaben erscheinen, wenn die Person oder niemand zuständig ist. Aufgaben ohne Datum stehen nur unter „Aufgaben“.
- Von einer wiederkehrenden Aufgabe gibt es immer nur eine offene Ausführung. Die für morgen erscheint deshalb erst, wenn die heutige abgehakt ist.
- Tageszeit und Datum kommen von der Uhr des Geräts. Der eigene Geburtstag geht vor Ostern und Weihnachten.

### Pinnwand

- Zettel und Abstimmungen sehen alle Angemeldeten, auch Kinder. Alle dürfen schreiben und abstimmen.
- Ändern darf nur, wer geschrieben hat, löschen zusätzlich ein `admin`. Wird ein Mitglied entfernt, bleiben seine Zettel ohne Namen stehen, seine Stimmen verschwinden.
- Eine Abstimmung hat 2 bis 10 Antworten. Das Gerät schickt immer die ganze eigene Auswahl, eine leere Liste nimmt die Stimme zurück.
- Nach der ersten Stimme lassen sich Antworten nur noch ergänzen, damit keine Stimme ihre Bedeutung wechselt.
- `expires` ist der letzte sichtbare Tag. Ab Mitternacht gibt der Server Zettel und Dateien nicht mehr aus, gelöscht werden sie stündlich und beim Start. In den Backups stehen sie, bis diese ablaufen.
- Mit „Alle benachrichtigen“ geht beim Anlegen eine Nachricht mit den ersten 150 Zeichen an alle mit Konto, außer an den Autor. Änderungen lösen keine aus.
- Dateien nutzen dieselbe Technik wie Anhänge an Terminen. Eine Datei hängt an Terminen, an einem Zettel oder an einem Kontakt, nie an mehrerem davon.
- Die Aufräumfunktion betrifft nur Termine, nicht die Pinnwand.

### Familien-Infos

- Kontakte, Kleidergrößen und Wartung. Eintragen, ändern und löschen dürfen alle außer Kindern (`child`), Kinder lesen.
- Einträge mit `adults_only` gibt der Server an Kinder nicht heraus.
- **Website am Kontakt** (seit 0.59.0): `webseite()` in `server/infos.js` ergänzt fehlendes `https://` und lässt nur `http` und `https` mit vollständigem Namen zu, ohne Zugangsdaten, höchstens 500 Zeichen. Der Link öffnet einen neuen Tab ohne Herkunftsangabe (`noopener noreferrer`). Die App selbst ruft die Seite nie auf.
- **Dokumente am Kontakt** (seit 0.59.0): Bilder und PDF mit der Technik der Anhänge, höchstens 10 je Kontakt, verknüpft über `contact_files`. Sehen darf sie, wer den Kontakt sieht, bei `adults_only` also kein Kind. Die Familientafel bekommt sie nur mit eingeschalteten Kontakten. Weggelassene und die eines gelöschten Kontakts löscht der Server sofort.
- Fehlen `website` oder `files` in einer Änderung, bleibt das Bisherige. So leert eine ältere App-Fassung im Speicher des Handys nichts.
- Das Datum einer Größe ändert sich nur, wenn sich der Wert ändert.
- Eine Wartung hat einen Abstand in Wochen, Monaten oder Jahren und höchstens eine zuständige Person. Sie wird eine Woche vorher und am Tag selbst um 8 Uhr erinnert. Ohne Person mit eingeschalteten Benachrichtigungen kommt keine Erinnerung, die App weist darauf hin.
- „Erledigt“ dürfen Erwachsene und die zuständige Person eintragen, auch ein Kind. Der nächste Termin zählt ab dem eingetragenen Tag, nicht ab der alten Fälligkeit. Das Gerät schickt die gesehene Fälligkeit mit, so wird nichts doppelt erledigt.
- Wird ein Mitglied entfernt, verschwinden seine Größen, seine Wartungen bleiben ohne Zuständigen.

**Kontakte aus dem Telefonbuch (seit 0.32.0):**

- Kann der Browser die Contact Picker API (`navigator.contacts.select`, Chrome auf Android, nur über HTTPS), öffnet „Aus Telefonbuch wählen“ die Kontaktliste des Geräts. Die App bekommt nur Ausgewähltes. Safari bietet das nur hinter einem Testschalter. Die App prüft bei jedem Öffnen, ob es die Funktion gibt.
- Sonst liest `leseVcards()` in `public/telefonbuch.js` eine Kontaktdatei (.vcf, Versionen 2.1, 3.0 und 4.0, höchstens 20 MB). Das geschieht nur auf dem Gerät, der Server bekommt erst, was gespeichert wird.
- Übernommen werden Name (ersatzweise Firma), zwei Nummern, E-Mail, Adresse und aus Kontaktdateien die Website, Bevorzugtes zuerst. Fax, Fotos, Geburtstage und Notizen bleiben draußen. Fehlt ein Feld für weitere Nummern, sagt das Formular es.
- Ein Kontakt füllt das Formular, mehrere öffnen eine Auswahl. Bis 20 Kontakte sind neue vorausgewählt, darüber keiner. Gleicher Name wie ein vorhandener Kontakt: Hinweis, in der Auswahl zuerst abgewählt.
- `POST /api/contacts/import` speichert höchstens 100 auf einmal, alle oder keinen.

**Route:** Unter Android öffnet der Knopf die eingestellte Karten-App (`geo:0,0?q=…`), am Computer Google Maps in einem neuen Tab. Auf iPhone und iPad fragt die App beim ersten Mal nach Apple Karten, Google Maps oder Waze und merkt sich die Antwort im Browser-Speicher des Geräts (`localStorage`, Schlüssel `karten`). Ändern lässt sie sich unter „Ich“, dort gibt es auch „Jedes Mal fragen“. Eine Web-App kann nicht feststellen, welche Apps installiert sind. Google Maps und Waze werden deshalb über normale Web-Links geöffnet: Fehlt die App, erscheint die Webseite. Er steht an der Adresse eines Kontakts und am Ort eines Termins. Erst beim Antippen geht der Ort an den Kartendienst.

### Desktop-Ansicht

- Ab 1100 px Fensterbreite, auch auf einem iPad im Querformat, wenn es so breit ist. Maßgeblich ist `desktop` in `public/app.js`, dieselbe Grenze steht in `app.css`. Wird das Fenster schmaler oder breiter, zeichnet sich die Ansicht neu.
- Daten, Rechte und API sind dieselben. Anders sind nur Anordnung und Darstellung.
- Einkauf und Verwaltung bauen auf jeder Breite Übersicht und geöffneten Teil auf (`zweiTeile` in `public/app.js`). Unter 1100 px blendet CSS einen davon aus. So bleibt eine angefangene Eingabe erhalten, wenn man das iPad dreht.
- Zwei Klicks auf denselben Tag innerhalb von 0,4 Sekunden öffnen einen neuen Termin. Das Ereignis `dblclick` taugt dafür nicht, weil der erste Klick den Kalender neu zeichnet.

### Sofort-Nachrichten

- Wer neu betroffen ist, bekommt „Neuer Termin“. Alle übrigen Betroffenen bekommen „Termin geändert“, wenn sich Datum, Uhrzeit oder Wiederholung ändert.
- Geburtstage lösen keine Sofort-Nachricht aus.
- Keine Nachricht bekommt, wer die Änderung gemacht hat. Auch beim Löschen, bei vergangenen Terminen und an Verwaltende, die nicht eingetragen sind, geht keine.
- Diese Nachrichten werden nicht wiederholt, wenn der Push-Dienst nicht erreichbar ist.

## 9. Datenbank

Datei `data/family.db`. Im Betrieb kommen `family.db-wal` und `family.db-shm` dazu, sie gehören zur Datenbank. Backup daher bei beendeter App und immer den ganzen Ordner `data`, darin liegen auch die Anhänge.

| Tabelle | Inhalt |
|---|---|
| `meta` | VAPID-Schlüsselpaar, Bundesland, Stand der Ferien |
| `members` | Name, Farbe als Schlüssel (z. B. `himmel`), Rolle, Merkmal Kind, Geburtsdatum, eigene Kalendereinstellungen, optional Benutzername und Passwort-Hash |
| `sessions` | Hash des Sitzungskennzeichens, Mitglied, Ablauf |
| `push_subscriptions` | Zustelladresse und Schlüssel je Sitzung |
| `shopping_lists`, `shopping_items` | Einkaufslisten und ihre Artikel |
| `todos`, `todo_assignees` | ToDos mit Wiederholung und Erinnerung, zuständige Mitglieder mit Reihenfolge |
| `todo_lists` | Einkaufslisten an Aufgaben |
| `todo_completions` | Erledigte Ausführungen von Serien |
| `events`, `event_members` | Termine mit Wiederholung und Erinnerung, ausgewählte Mitglieder |
| `event_categories` | Terminkategorien, feste mit Merkmal `fixed` |
| `timetables`, `timetable_periods`, `timetable_lessons` | Stundenpläne, Schulzeiten, Fächer |
| `lesson_changes` | Ausfall und Vertretung an einzelnen Tagen |
| `files`, `event_files` | Anhänge und ihre Zuordnung zu Terminen, die Dateien selbst liegen in `data/anhaenge` |
| `notes`, `note_options`, `note_votes` | Zettel der Pinnwand, Antworten und Stimmen |
| `note_files` | Zuordnung der Dateien zu Zetteln |
| `contact_files` | Zuordnung der Dateien zu Kontakten |
| `event_lists`, `list_reminders_sent` | Einkaufslisten an Terminen mit Schalter für die Erinnerung, verschickte Erinnerungen |
| `contacts`, `clothing_sizes`, `upkeep` | Kontakte, Kleidergrößen, Wartung |
| `passkeys` | Je Passkey Person, Kennung, öffentlicher Schlüssel, Verfahren, Zählerstand, Name, zuletzt benutzt |
| `safe_passkeys` | Safe-Schlüssel, verpackt für einen Passkey. Verschwindet mit dem Passkey |
| `safe`, `safe_keys`, `safe_docs`, `safe_files`, `safe_reminders_sent` | Dokumentensafe: Nachweis, verpackte Schlüssel, verschlüsselte Angaben, Dateien |
| `pack_lists`, `pack_items`, `pack_reminders_sent` | Packlisten und Vorlagen, Einträge, verschickte Erinnerungen |
| `boards` | Familientafeln: Name, Prüfsummen von Code und Verbindung, zuletzt gesehen. Dazu `events.hide_on_board` und `shopping_lists.on_board` |
| `imports` | Importe aus FamilyWall und Kalenderdateien, die Termine verweisen mit `import_id` und `import_uid` darauf |
| `event_exceptions` | Tage, an denen eine Serie ausfällt |
| `school_vacations` | Schulferien je Bundesland |
| `reminders_sent`, `event_reminders_sent`, `birthday_reminders_sent`, `upkeep_reminders_sent` | Bereits verschickte Erinnerungen, werden nach zwei Tagen geleert |

Wird ein Mitglied gelöscht, verschwinden seine Sitzungen und Abos mit.

**Migrationen:** `MIGRATIONEN` in `server/db.js` wird der Reihe nach abgearbeitet, der Stand steht in `PRAGMA user_version`. Neue Schritte kommen ans Ende, bestehende werden nie geändert.

### Backup

Aufbau: `backup/JJJJ-MM-TT/` enthält `family.db`, `config.json` und `inhalt.json` (Zeitpunkt, Größe, Liste der Anhänge). Die Anhänge aller Backups liegen gemeinsam in `backup/anhaenge`, jeder nur einmal.

1. Ab 3 Uhr Ortszeit prüft die App alle zehn Minuten, ob das Backup der Nacht da ist. War der Server aus, holt sie es nach dem Start nach. Es trägt dann den Namen der verpassten Nacht, angezeigt wird der tatsächliche Zeitpunkt.
2. `VACUUM INTO` schreibt einen in sich stimmigen Stand in einen Zwischenordner, ohne die App anzuhalten. Danach wird die Kopie geprüft und neue Anhänge kommen dazu.
3. Erst wenn alles geschrieben ist, wird der Ordner umbenannt und Überzähliges gelöscht. Scheitert etwas, bleiben die alten Backups stehen.

- Aufbewahrt werden die letzten drei Nächte und die jüngste von Sonntag auf Montag. Gezählt werden vorhandene Backups, nicht Kalendertage. Dazu kommen `manuell`, das letzte von Hand erstellte, sowie `vor-aufraeumen` und `vor-wiederherstellung`, die nach sieben Tagen gelöscht werden.
- Ein Anhang verschwindet aus `backup/anhaenge`, wenn ihn kein Backup mehr enthält.
- Nach einem Fehler folgt der nächste Versuch frühestens nach einer Stunde. Nach zwei Tagen ohne Erfolg bekommen alle `admin` eine Nachricht, danach wöchentlich.
- Backups sind unverschlüsselt und enthalten alle Termine, auch private. Die App gibt sie seit 0.36.0 an `admin` heraus, nur mit deren Passwort.
- Sie liegen auf derselben Festplatte wie die App. Ein zweiter Speicherort ist zurückgestellt.

**Kopie auf ein NAS (seit 0.33.0, nur Windows)**

- Einrichten und abschalten auf der Seite der Verwaltung unter „Kopie auf dem NAS“ (mit Helfer) oder, ohne Verwaltung, mit `nas-einrichten-windows.cmd` und `nas-entfernen-windows.cmd`. Beides ergibt dieselbe Einrichtung. Das legt die geplante Aufgabe „Family App NAS“ an: täglich 3:30 Uhr, verpasste Läufe holt Windows nach, höchstens drei Stunden.
- Die Aufgabe läuft unter dem Systemkonto und getrennt von der App. Die App („Lokaler Dienst“) kennt den Zugang nicht und kommt nicht an das NAS.
- `C:\ProgramData\FamilyAppNAS` enthält Kopien von `nas-aufgabe.ps1` und `nas-kopie.js` und `zugang.json`. Lesen dürfen den Ordner nur System und Administratoren. Das Passwort ist mit der Windows-Funktion DPAPI für diesen Rechner verschlüsselt. Es steht weder im App-Ordner noch in Protokollen oder in einer Befehlszeile.
- **Bedingung:** Ändert ein Update `werkzeuge/nas-aufgabe.ps1` oder `werkzeuge/nas-kopie.js`, wirkt das erst, wenn die Einrichtung noch einmal läuft.
- Ablauf: per SMB anmelden (`WNetAddConnection2` wie bei `net use`, weil `New-SmbMapping` unter dem Systemkonto mit Fehler 1312 scheitert, erst nur mit dem Benutzernamen, bei Ablehnung mit dem NAS davor), kopieren, abmelden. Klappt es nicht, folgen Versuche nach 10 und weiteren 50 Minuten. Bei abgelehnter Anmeldung nicht, damit das NAS den Zugang nicht sperrt.
- `nas-kopie.js` überträgt fehlende Nächte nach `FREIGABE\family-app`, gleicher Aufbau wie `backup/`. Jede Datei wird zurückgelesen und per SHA-256 verglichen, erst dann bekommt der Ordner seinen Namen. `pruefsummen.json` liegt dabei. `manuell` und `vor-aufraeumen` bleiben auf dem Server.
- Aufbewahrt werden 14 Nächte und das erste Backup jedes der letzten sechs Monate. Gezählt wird, was auf dem NAS liegt. Verschwinden Backups auf dem Server, löscht das auf dem NAS nichts.
- Das Ergebnis steht ohne Zugangsdaten in `steuerung/nas.json`. Die App liest es für „Verwaltung“, „Backup“. Kam 47 Stunden lang keine Kopie zustande, bekommen alle `admin` eine Nachricht, danach wöchentlich.
- Die Backups sind auf dem NAS unverschlüsselt und enthalten private Termine. Gelöschtes bleibt dort bis zu sechs Monate.

**Verschlüsselte Instanzen** sichern `stand.bin` und `schluessel.json` statt `family.db`, die Anhänge sind verschlüsselt. Auf der Platte, auf dem NAS und im Download steht dann nichts Lesbares. In der App zurückspielen lässt sich so ein Backup nur in derselben Instanz (gleicher Schlüssel). Der Notfallcode bleibt dabei der aktuelle.

**Alle Instanzen auf dem NAS (seit 0.41.0):** Gibt es `instanzen/verwaltung.json`, kopiert dieselbe Aufgabe auch jede Instanz nach `FREIGABE\instanzen\KENNUNG`, dazu das Verzeichnis ohne offene Einladungen und die benutzten Programmversionen. Eine übernommene eigene App bleibt unter `FREIGABE\family-app`. Jede Instanz bekommt ihr eigenes Ergebnis in `steuerung/nas.json`. Dafür muss `nas-einrichten-windows.cmd` nach dem Update einmal neu laufen, der gespeicherte Zugang lässt sich weiter benutzen.

**Herunterladen und zurückspielen in der App (seit 0.36.0, nur `admin`)**

- Herunterladen: Das eigene Passwort ergibt eine Kennung, die einmal, fünf Minuten und nur für diese Person gilt. Das ZIP entsteht beim Senden, ohne Zwischendatei und ohne Komprimierung, höchstens knapp 4 GB. Der Aufbau entspricht `backup/`. „Als Ordner speichern“ nutzt `showDirectoryPicker` und entpackt dasselbe ZIP im Browser.
- Auswählen: ein Backup vom Server oder eines vom Gerät. Ordner und ZIP liest die App auf dem Gerät, erkannt wird ein Backup an `inhalt.json` neben `family.db`. Hochgeladen wird in Stücken von höchstens 900 KB, damit auch reines NGINX sie durchlässt, und nur Anhänge, die der Server nicht schon hat (gleicher Name, gleiche Größe).
- Zwischenablage ist `data/einspielen`, immer nur ein Vorgang, gültig eine Stunde. Beim Start, beim Abbrechen und danach wird sie geleert.
- Prüfung: Unversehrtheit, Version (neuere abgelehnt, ältere bekommen dort alle Migrationen), genau derselbe Aufbau wie die laufende Datenbank, keine Trigger oder Sichten, gültige Verweise, nur JPEG und PDF, mindestens ein `admin` mit Passwort.
- Vergleich: Zahlen über Nummern (`id`), was verloren geht, zurückkommt oder sich ändert. Nie Titel, weil auch private Termine mitzählen.
- Zurückspielen: Passwort prüfen (höchstens acht Versuche je 15 Minuten), fehlende Anhänge nach `data/anhaenge` kopieren, Backup `vor-wiederherstellung` anlegen, dann alle Tabellen in einer Transaktion ersetzen. Scheitert etwas davor oder darin, bleibt alles, wie es war. Die App läuft dabei weiter, ein Neustart ist nicht nötig.
- Es bleiben, wie sie gerade sind: `sessions` (nur wer im Backup dieselbe Nummer und denselben Benutzernamen hat), `push_subscriptions`, `boards`, der Push-Schlüssel, der Stand der Backups und die Vermerke über verschickte Erinnerungen. So leben abgemeldete Geräte und getrennte Tafeln nicht wieder auf, und nichts wird doppelt erinnert. Auf einem neuen Server müssen Familientafeln deshalb neu verbunden werden.
- Nummern werden nie doppelt vergeben, der höhere Zähler gewinnt. Dateien, die nur der überschriebene Stand kannte, bleiben in `data/anhaenge` liegen.
- Rückweg: dasselbe Verfahren mit `vor-wiederherstellung`. Ein weiteres Zurückspielen ersetzt diesen Platz.
- Alle anderen `admin` bekommen eine Nachricht. Herunterladen und Zurückspielen stehen mit der Nummer der Person in `protokoll/app.log`. `config.json` wird nicht zurückgespielt.

**Wiederherstellen auf dem Server** (`node server/start.js --wiederherstellen`): prüft das Backup, hält die App über den Wächter an, kopiert den bisherigen Ordner `data` nach `sicherung/ZEIT-vor-wiederherstellung` und ersetzt Datenbank und fehlende Anhänge. Der Ordner `data` selbst bleibt bestehen, damit seine Zugriffsrechte erhalten bleiben. Ein Backup einer älteren Version wird beim Start aktualisiert, eins einer neueren wird abgelehnt. `config.json` wird nicht zurückgespielt.

### Verschlüsselte Instanz (seit 0.39.0)

Nur mit `"encrypted": true` in `config.json`. Ohne den Schalter ist alles wie bisher. Gedacht für Familien, deren Daten auf einem fremden Server liegen: Wer den Server betreibt, findet auf der Platte, in Backups und Protokollen keine Inhalte und keine Namen.

**Dateien in `data`**

| Datei | Inhalt |
|---|---|
| `stand.bin` | Kopfzeile mit Zeitpunkt, Kennung und Datenbankstand, dahinter der ganze Stand, AES-256-GCM |
| `aenderungen-N.bin` | Jede Änderung seit Stand N als eigener verschlüsselter Eintrag, einzeln auf die Platte geschrieben |
| `schluessel.json` | Der Schlüssel der Instanz, nur verpackt: je Passwort (scrypt), je angemeldetem Gerät und Familientafel (aus dem Cookie) und einmal für den Notfallcode. Ohne Namen |
| `vorrat.json` | Erinnerungen der nächsten 14 Tage, fertig für die Geräte verschlüsselt |
| `anhaenge/` | Jede Datei einzeln verschlüsselt, 28 Byte größer als das Original |

**Speichern:** Die Datenbank lebt im Arbeitsspeicher. Nach jeder abgeschlossenen Änderung schreibt `server/tresor.js` das SQLite-Changeset verschlüsselt ins Protokoll, erst danach kommt die Antwort. Nach 2000 Einträgen, beim Start und beim Beenden entsteht ein neuer Stand. Bricht der Strom mitten im Schreiben ab, entfällt nur der letzte, nie bestätigte Eintrag. Ein Schaden mitten im Protokoll verhindert das Öffnen, dann hilft ein Backup.

**Sperre:** Nach einem Neustart des Servers fehlt der Schlüssel. Es gehen nur die Dateien der Oberfläche, `GET /api/state` mit `locked`, die Anmeldung und der Notfallcode. Aufgeschlossen wird für alle, sobald
- ein angemeldetes Gerät oder eine Familientafel irgendetwas abruft (geschieht beim Öffnen der App von selbst),
- sich jemand mit Passwort anmeldet (ein Passkey genügt in der Sperre nicht),
- jemand den Notfallcode eingibt.

Der Wächter behält den Schlüssel im Arbeitsspeicher. Updates, `stopp`/`start` und Abstürze der App sperren deshalb nicht, nur das Ende des Wächters.

**Notfallcode der App:** 32 Zeichen, beim Einrichten und bei jedem neuen Code genau einmal gezeigt. Bis jemand bestätigt, dass er verwahrt ist, steht auf „Heute“ ein Hinweis (nur `admin`). Mit dem Code bekommt ein Verwalterkonto ein neues Passwort. `--passwort` gibt es hier nicht. Der Notfallcode des Dokumentensafes ist ein anderer.

**Erinnerungen in der Sperre:** Der Vorrat wird zwei Sekunden nach einer Änderung, stündlich und beim Beenden erneuert. Verschickt wird daraus nur in der Sperre. Danach gelten diese Erinnerungen als erledigt. Zettel und andere Sofort-Nachrichten gibt es in der Sperre nicht, weil niemand etwas einträgt. Nach 14 Tagen Sperre ist der Vorrat leer.

**Bitte zum Öffnen (seit 0.51.0, `server/vorrat.js`):** Neben den Erinnerungen liegt in `vorrat.json` unter `wecken` je Gerät eine fertig verschlüsselte Nachricht „Bitte einmal öffnen“, getrennt nach Verwaltenden und allen anderen. Der Server kann sie ohne Schlüssel verschicken, sie öffnet selbst nichts.

- Ablauf: 5 Minuten nach Beginn der Sperre an alle mit `admin`, 24 Stunden später an alle Geräte, danach nicht mehr. Von 21 bis 8 Uhr wartet sie. Stört der Push-Dienst, folgt alle 10 Minuten ein neuer Versuch. Erreicht die erste Runde kein Gerät, geht sie gleich an alle.
- Der Stand (`sperre`: seit, stufe, um, erreicht) steht in derselben Datei und übersteht Neustarts in der Sperre. Nach dem Aufschließen entsteht die Datei neu und ohne ihn.
- Von Hand: `POST /api/instanzen/:id/wecken` an der Verwaltung, sofort an alle, höchstens einmal in der Stunde. Weg: Verwaltung, Läufer, App (`{ wecken: NR }`), zurück `{ geweckt: NR, erreicht | grund }`. `GET /api/instanzen` liefert `lock` mit `since`, `askedAt`, `reached`, `devices`, nur Zahlen, keine Namen.
- `sw.js` ruft beim Eintreffen `/api/state` auf. Ist das Gerät angemeldet, schließt schon das auf. Auf dem iPhone braucht es dafür `mutable: true` im Apple-Format, die Nachricht zeigt dann der Browser selbst an. Ob iOS den Abruf im Hintergrund zulässt, ist noch nicht auf einem echten Gerät geprüft. Der Tipp darauf genügt immer.
- Ein Gerät, das die App seit dem Update auf 0.51.0 nicht geöffnet hat, zeigt womöglich nur „Family App“ ohne Text.
- Läuft die Instanz mit eigenem Konto, gilt das erst mit dem Läufer aus 0.51.0, also nach dem nächsten Neustart ihrer Aufgabe oder des Rechners.

**Bedingungen**

- Der Schalter muss vor dem ersten Start gesetzt sein. Passen Schalter und Daten nicht zusammen, startet die App nicht.
- Vor der Einrichtung des ersten Kontos wird nichts gespeichert.
- Jede Tabelle braucht einen Primärschlüssel, sonst startet die App nicht (sonst gingen Änderungen verloren).
- Nie zwei Wächter mit demselben Ordner und verschiedenen Ports starten.
- Umzug: App beenden und den ganzen Instanzordner kopieren. Angemeldete Geräte schließen ihn unter derselben Adresse wieder auf.
- Wiederherstellen auf dem Server geht auch hier. Geprüft werden kann dabei nur die Kopfzeile. Danach gelten Passwörter und Notfallcode aus dem Backup.

**Was sichtbar bleibt und wogegen es nicht schützt**

- Sichtbar: Adresse der Instanz, wie viele Geräte Benachrichtigungen bekommen und wie viele davon Verwaltenden gehören, Größe, Anzahl und Größe der Anhänge, Zeitpunkte der Erinnerungen, Push-Adressen, IP-Adressen und Zugriffszeiten bei NGINX, Nummern der Personen im Protokoll.
- `vorrat.json` enthält den Absenderschlüssel für Benachrichtigungen. Wer die Datei hat, könnte damit Nachrichten an die Geräte schicken, aber keine lesen.
- Im laufenden Betrieb liegt der Schlüssel im Arbeitsspeicher. Wer den Server betreibt, könnte ihn auslesen oder das Programm verändern. Schnappschüsse einer virtuellen Maschine deshalb nur ohne Arbeitsspeicher anlegen, auch die Auslagerungsdatei kann Reste enthalten.
- Der Schlüssel der Instanz wechselt nie. Wer ein altes Backup und ein damals gültiges Passwort hat, kann dieses Backup lesen.

### Einrichten aus einem Backup (seit 0.44.0)

Auf der Einrichtungsseite einer leeren Instanz, `server/einrichten.js` und `public/einrichten.js`. Nur mit Einrichtungscode und nur, solange es kein Mitglied gibt. Quelle und Ziel dürfen jeweils verschlüsselt sein oder nicht.

- Ablauf: Einrichtungscode prüfen, Datenbank (und `schluessel.json`) hochladen, mit einem Verwalterkonto aus dem Backup anmelden oder mit dem damaligen Notfallcode, erst dann fehlende Anhänge hochladen, Inhalt anzeigen, übernehmen. Vor der Anmeldung verrät die App nichts über den Inhalt.
- Alles liegt im Arbeitsspeicher, höchstens 200 MB für die Datenbank. Ein unverschlüsseltes Backup liest `server/sqlitelesen.js` direkt aus dem Speicher, weil `node:sqlite` nur Dateien öffnet. Er liest, was `VACUUM INTO` schreibt: UTF-8, ohne WAL, nur Tabellen und Indizes, keine Tabellen `WITHOUT ROWID`. Neue Tabellen dürfen deshalb kein `WITHOUT ROWID` benutzen.
- Anhänge legt der Server sofort in der Form ab, die die Instanz benutzt, bei verschlüsselten also neu verschlüsselt.
- Ältere Stände bekommen im Speicher alle Migrationen. Danach gelten dieselben Prüfungen wie beim Zurückspielen.
- Übernommen wird alles außer Anmeldungen, Push-Abos, Familientafeln, Absenderschlüssel und Notfallcode. Verschlüsselte Instanzen bekommen einen neuen Schlüssel und einen neuen Notfallcode. Die übrigen Konten bekommen ihr Schlüsselpaket beim nächsten Anmelden mit Passwort. Passkeys gelten weiter, wenn der Hostname gleich bleibt.
- Bereits verschickte Erinnerungen bleiben vermerkt. Laufen alte und neue Instanz zugleich, erinnern beide.
- SQL aus fremden Backups: `fuelle()` nimmt nur `CREATE TABLE` und `CREATE INDEX`, führt je Text höchstens eine Anweisung aus und prüft die Namen von Tabellen und Spalten. Alle Datenbanken laufen mit `trusted_schema = OFF`.
- Verschlüsselte Stände werden aus Backups höchstens bis 500 MB entpackt. Der eigene Stand hat beim Aufschließen keine solche Grenze.

### Lesbarer Export (seit 0.44.0)

`server/export.js` baut ein ZIP aus `LIESMICH.txt`, `uebersicht.html`, `termine.ics`, `kontakte.vcf`, `daten.json` und `anhaenge/`.

- „Backup“, „Herunterladen“, „Zum Lesen“ (`admin`): alles aus einem Backup, auch private Termine aller. Das Backup wird dafür im Arbeitsspeicher geöffnet.
- „Ich“, „Meine Daten“ (jede Person): Termine, bei denen sie eingetragen ist oder die sie angelegt hat und sehen darf, ihre Aufgaben, Zettel, Stimmen, Größen, Wartungen, Stundenpläne, Packeinträge, Passkey-Namen und Anmeldungen. Von anderen nur der Name.
- Nie enthalten: Passwörter, Schlüssel, Kennungen von Geräten, Push-Adressen, Dokumente aus dem Safe.
- Beides nur mit Passwort oder Passkey. Die Kennung gilt einmal, fünf Minuten und nur für diese Person. Auf dem Server entsteht keine Datei.
- Wiederholungen am 29. bis 31. stehen im Kalender mit `BYSETPOS=-1`, damit kurze Monate wie in der App den letzten Tag nehmen.
- Neue Tabellen mit Inhalten der Familie gehören in `TABELLEN` und, wenn sie eine Person betreffen, in `nurFuer()`.

## 10. API

Alle Antworten sind JSON, Fehler haben die Form `{ "error": "Text" }`. Schreibende Anfragen brauchen `Content-Type: application/json` (nur `POST /api/files` nimmt eine Datei) und müssen von der eigenen Adresse kommen.

| Aufruf | Zugriff | Zweck |
|---|---|---|
| `GET /api/state` | offen | Einrichtungsstand, eigene Person, Push-Daten |
| `POST /api/setup` | Einrichtungscode | Erstes Konto |
| `POST /api/login` | offen | Anmelden |
| `POST /api/emergency` | offen | Nur verschlüsselt: mit dem Notfallcode Konten auflisten oder einem Verwalterkonto ein neues Passwort geben |
| `POST /api/recovery`, `POST /api/recovery/confirm` | `admin` | Nur verschlüsselt: neuer Notfallcode (mit Passwort), Verwahrung bestätigen |
| `POST /api/logout` | angemeldet | Abmelden |
| `POST /api/passkeys/options` | `login` offen, sonst angemeldet | Zufallswert für `login`, `confirm` oder `register`, letzteres nur mit Passwort oder Passkey |
| `POST /api/passkeys/login` | offen | Anmelden mit Passkey |
| `GET`, `POST /api/passkeys`, `DELETE /api/passkeys/:id` | angemeldet | Eigene Passkeys |
| `POST /api/me/password` | angemeldet | Eigenes Passwort ändern |
| `PUT /api/me/settings` | angemeldet | Geburtstagserinnerung, Feiertage und Ferien für sich ein- oder ausschalten |
| `POST`, `PUT` und `DELETE /api/subjects` | `admin` | Fach anlegen (`name`), umbenennen (`from`, `name`), aus der Liste löschen (`name`) |
| `GET` und `PUT /api/settings`, `POST /api/settings/vacations` | `admin` | Bundesland lesen und setzen, Ferien neu laden |
| `GET /api/members` | angemeldet | Mitglieder lesen |
| `POST /api/members`, `PUT` und `DELETE /api/members/:id` | `admin` | Mitglieder verwalten |
| `POST /api/push/subscribe`, `/unsubscribe`, `/test` | angemeldet | Benachrichtigungen dieses Geräts |
| `GET /api/shopping` | angemeldet | Alle Einkaufslisten mit Artikeln und den sichtbaren Terminen |
| `PUT /api/events/:id/lists` | wer den Termin sieht | Einkaufslisten zuordnen und lösen: `add: [{ id, remind }]`, `remove: [id]` |
| `POST /api/shopping/lists`, `PUT /api/shopping/lists/:id` | angemeldet | Liste anlegen, umbenennen |
| `DELETE /api/shopping/lists/:id` | `admin` | Liste samt Artikeln löschen |
| `POST /api/shopping/lists/:id/items`, `/clear` | angemeldet | Artikel anlegen, abgehakte entfernen |
| `PUT` und `DELETE /api/shopping/items/:id`, `PUT .../done` | angemeldet | Artikel ändern, löschen, abhaken |
| `GET` und `POST /api/todos` | angemeldet | ToDos lesen, anlegen |
| `PUT` und `DELETE /api/todos/:id`, `PUT .../done` | angemeldet | ToDo ändern, löschen, abhaken. Bei Serien nennt `date` die Ausführung |
| `PUT /api/todos/:id/lists` | angemeldet | Einkaufslisten zuordnen und lösen: `add: [id]`, `remove: [id]` |
| `GET /api/categories` | angemeldet | Terminkategorien lesen |
| `POST /api/categories`, `PUT` und `DELETE /api/categories/:id` | `admin` | Eigene Kategorien verwalten |
| `GET /api/events?from=…&to=…` | angemeldet, gefiltert | Termine, Geburtstage, Feiertage und Ferien im Zeitraum. `canEdit` und `readAlong` nennen die eigenen Rechte |
| `POST /api/events` | angemeldet | Termin anlegen, liefert `id` |
| `POST /api/events/search` | angemeldet | Termine suchen (`q`), liefert `upcoming`, `past` und die Gesamtzahlen |
| `GET /api/safe`, `GET /api/safe/key?kind=…` | angemeldet, gefiltert | Ob es einen Safe gibt und eigener Zugang, verpackter Schlüssel (`member`, `invite`, `recovery`) |
| `POST /api/safe`, `POST /api/safe/reset` | `admin` | Einrichten, ganz löschen (mit `password`) |
| `GET /api/safe/passkeys` | Zugang | Eigene Passkeys mit verpacktem Schlüssel |
| `POST` und `DELETE /api/safe/passkeys` | Zugang und Nachweis | Öffnen mit Passkey einrichten, für die eigene Person ganz ausschalten |
| `PUT /api/safe/key`, `PUT /api/safe/recovery` | mit Nachweis | Eigenes Safe-Passwort, neuer Notfallcode |
| `GET` und `POST /api/safe/access`, `DELETE /api/safe/access/:id` | Zugang und Nachweis | Zugänge ansehen, einladen, entziehen |
| `GET` und `POST /api/safe/docs`, `PUT` und `DELETE /api/safe/docs/:id` | Zugang und Nachweis | Verschlüsselte Dokumente |
| `POST /api/safe/files`, `GET /api/safe/files/:id` | Zugang und Nachweis | Verschlüsselte Dateien, höchstens 15 MB |
| `GET /api/packs` | angemeldet | Packlisten und Vorlagen mit Einträgen, Termin nur wenn sichtbar |
| `POST /api/packs`, `PUT` und `DELETE /api/packs/:id` | angemeldet, Vorlagen nur Erwachsene | Anlegen (`from` kopiert), umbenennen, Termin und Erinnerung, löschen |
| `POST /api/packs/:id/items`, `PUT` und `DELETE /api/packs/items/:id` | wie oben | Einträge, `members` leer heißt gemeinsam |
| `PUT /api/packs/items/:id/done` | angemeldet | Haken setzen oder entfernen |
| `PUT /api/packs/:id/done` | angemeldet | `done: true` hakt alles Offene ab und liefert `ids`, `done: false` mit `ids` nimmt genau das zurück |
| `POST /api/packs/items/:id/template` | Erwachsene | Eintrag in die Vorlage übernehmen |
| `PUT` und `DELETE /api/events/:id` | laut Abschnitt 8 | Ändern, löschen. Bei Serien mit `scope` (`one`, `following`, `all`) und `occurrence` (Tag). `PUT` liefert die `id`, bei `one` die des gelösten Termins, bei `following` die der neuen Serie |
| `POST /api/files` | angemeldet | Anhang hochladen, Name im Kopf `X-Dateiname`. Antwort ist die Nummer für `files` am Termin |
| `GET /api/files/:id` | wer den Termin oder Kontakt sieht, bei Zetteln alle | Anhang abrufen |
| `GET /api/timetable?from=…&to=…` | angemeldet | Stunden je Person und Tag, fertig berechnet, höchstens 32 Tage |
| `PUT /api/timetable/change` | `admin` oder die Person selbst | Ausfall oder Vertretung an einem Tag, `kind: null` nimmt sie zurück |
| `GET` und `POST /api/timetables`, `PUT` und `DELETE /api/timetables/:id` | `admin` | Stundenpläne verwalten |
| `GET /api/cleanup?until=…`, `POST /api/cleanup` | `admin` | Vorschau in Zahlen, Aufräumen mit `mode` (`files`, `events`) |
| `GET /api/import`, `DELETE /api/import/:id` | `admin` | Bisherige Importe, einen davon entfernen |
| `POST /api/import/preview`, `POST /api/import` | `admin` | Kalender laden (`url`), übernehmen mit `token`, `range` (`all`, `future`), `remind` und `yearly` je Eintrag (`birthday`, `event`, `skip`) |
| `POST /api/import/file` | `admin` | Kalenderdatei als Körper (`datei: true`), liefert `token` und Vorschau |
| `POST /api/import/calendar` | `admin` | Übernehmen mit `token`, `kinds` (`[{id, color}]`), `members`, `category` oder `newCategory`, `remind`, `remindDay`, `place`, `range`, `replace` |
| `GET /api/boards`, `POST /api/boards`, `PUT` und `DELETE /api/boards/:id`, `POST /api/boards/:id/code` | `admin` | Familientafeln verwalten, Code erzeugen |
| `POST /api/board/connect` | offen | Gerät mit Code verbinden |
| `PUT /api/shared-color` | `admin` | Farbe für Termine mit mehreren Personen |
| `PUT /api/route-start` | `admin` | Startadresse für Routen auf der Tafel (`address`), höchstens 200 Zeichen, leer löscht sie |
| `PUT /api/family-name` | `admin` | Familienname, höchstens 40 Zeichen, „Familie“ davor wird entfernt, leer löscht ihn |
| `GET /api/board`, `GET /api/board/weather` | nur Familientafel | Übersicht, Wetter |
| `GET /api/board/calendar` | nur Familientafel | Termine eines Monats |
| `GET /api/board/timetable` | nur Familientafel | Schulwoche ab einem Montag (`from`), Zeitraum wie der Kalender der Tafel. Nur lesen |
| `GET /api/board/files/:id` | nur Familientafel | Datei von der Pinnwand, mit `show_contacts` auch von Kontakten |
| `POST /api/board/lists/:id/items`, `/clear`, `PUT` und `DELETE /api/board/items/:id`, `PUT .../done` | nur Familientafel | Artikel freigegebener Listen anlegen, ändern, löschen, abhaken |
| `GET /api/weather`, `POST /api/weather` | angemeldet | Wetter am Heimatort, an `lat` und `lon`. Ohne Ergebnis `weather: null` |
| `GET /api/weather/forecast`, `POST /api/weather/forecast` | angemeldet | Ausführliche Vorhersage für Heimatort oder Standort: `forecast` mit `days`, `hours`, `at`, sonst `null` |
| `GET /api/board/weather/forecast` | nur Familientafel | dasselbe für den Heimatort |
| `PUT /api/weather/alerts` | `admin` | Amtliche Warnungen mit `on` ein- oder ausschalten |
| `GET /api/weather/events` | angemeldet | Vorhersage für sichtbare Termine mit Ort in den nächsten sieben Tagen, je Tag |
| `POST /api/weather/search`, `PUT /api/weather/place` | `admin` | Ort suchen, Heimatort setzen |
| `PUT /api/timetable/day` | `admin` oder die Person selbst | Ganzen Tag streichen oder zurücknehmen |
| `GET` und `POST /api/notes` | angemeldet | Zettel anzeigen, anlegen. Abstimmung mit `poll` (`multiple`, `options`) |
| `PUT /api/notes/:id` | Autor | Zettel ändern |
| `DELETE /api/notes/:id` | Autor, `admin` | Zettel löschen |
| `PUT /api/notes/:id/vote` | angemeldet | Eigene Stimme setzen, `options` ist die Liste der gewählten Antworten |
| `GET /api/infos` | angemeldet | Kontakte, Größen und Wartung, für Kinder ohne `adults_only` |
| `POST /api/contacts/import` | alle außer Kindern | Bis zu 100 Kontakte auf einmal (`contacts`, `adultsOnly`) |
| `POST`, `PUT` und `DELETE` für `/api/contacts`, `/api/sizes`, `/api/upkeep` | alle außer `child` | Einträge pflegen, `PUT` und `DELETE` mit `/:id`. Kontakte auch mit `website` und `files` |
| `POST /api/upkeep/:id/done` | alle außer `child`, zuständige Person | Wartung erledigt, mit `date` und gesehener Fälligkeit `due` |
| `GET` und `POST /api/backup` | `admin` | Vorhandene Backups anzeigen, jetzt sichern |
| `POST /api/backup/check` | `admin` | Backup prüfen und vergleichen, mit `name` (Server) oder `token` (hochgeladen) |
| `POST /api/backup/upload`, `POST /api/backup/upload/part`, `POST /api/backup/cancel` | `admin` | Vorgang für ein Backup vom Gerät beginnen, Stück anhängen (`X-Token`, `X-Datei`, `X-Position`), abbrechen |
| `POST /api/backup/restore` | `admin`, mit `password` | Geprüftes Backup zurückspielen |
| `POST /api/backup/download`, `GET /api/backup/file?token=…` | `admin`, mit `password` | Kennung holen, damit einmal das ZIP laden |
| `POST /api/me/export`, `GET /api/me/export/file?token=…` | angemeldet, mit `password` | Eigene Daten lesbar als ZIP |
| `POST /api/setup/backup`, `/part`, `/open`, `/finish`, `/cancel` | offen, nur leere Instanz, mit Einrichtungscode, danach mit Kennung | Aus einem Backup einrichten |
| `WebSocket /api/live` | angemeldet | Meldet geänderte Bereiche |

## 11. Bekannte Grenzen

- Der automatische Start ist nur für Windows als Skript dabei, für Linux siehe `BETRIEB.md`.
- Offline lässt sich außer Einkaufshaken nichts ändern. Geprüft in Chrome am Rechner, auf dem iPhone noch nicht.
- Eine einzelne Ausführung einer wiederkehrenden Aufgabe lässt sich nicht getrennt verschieben oder auslassen.
- Praktisch erprobt: Betrieb unter Windows Server mit Autostart, Verwaltung, NAS-Kopie, Updates und verschlüsselten Instanzen, Zustellung auf iPhones.
- Nur in der Testumgebung geprüft: Umzug, Löschen und Zurückholen einer Instanz, Wiederherstellen vom NAS, Einrichten aus einem Backup.
- Helfer unter Windows: Einrichten, eigene Konten, NAS-Kopie und Neustart des Rechners sind erprobt. Rücknahme bei Fehlern und Aufräumen nach dem Löschen nur in der Testumgebung geprüft.
- Android: mit 0.62.1 auf Galaxy S23 Ultra und Pixel 7 Pro (Android 17, Chrome 159) geprüft. Im Ruhezustand hält Android Nachrichten zurück, bis Chrome vom Akkusparen ausgenommen ist. Die Navigationsleiste von Android bleibt im Dunkelmodus hell, Chrome nimmt dafür die feste Farbe aus dem Manifest. Der Passkey „Nur auf diesem Gerät speichern“ ist auf beiden Geräten bestätigt.
- Noch ungeprüft: Start unter macOS.

## 12. Änderungen

| Version | Inhalt |
|---|---|
| 0.77.0 | Monat am Computer und auf der Familientafel mit bis zu fünf Terminen je Tag. Auf der Tafel bekommen volle Wochen mehr Höhe, bei Platzmangel rücken die Zeilen enger (Klasse `dicht`), danach wird gescrollt. Datenbank unverändert |
| 0.76.0 | Serien ändern und löschen mit „Diesen und alle folgenden“ (`scope: following`). Datenbank unverändert |
| 0.75.0 | Monat am Handy: bis zu fünf Termine je Tag statt drei, die Höhe je Woche setzt `--zeilen` in `monatsBalken()`. „Heute“ steht in der Kopfzeile. Monat überall: Der Name der Ferien steht an der Schattierung (`ferienNamen()`), je Monat einmal. Datenbank unverändert |
| 0.74.2 | Hilfe und Einführung an Wischen, Fächer und den Stundenplan der Familientafel angepasst. Datenbank unverändert |
| 0.74.1 | Familientafel: Das Feld mit dem Namen steht über dem Stundenplan auch bei nur einem Kind. Datenbank unverändert |
| 0.74.0 | Stundenplan in der App: Wischen wechselt am Handy den Schultag, über Freitag und Montag hinaus die Woche (`schultagDaneben()`), ab 768 px die Woche. In den Kalenderansichten geht Chrome beim Wischen nicht mehr zur vorigen Seite zurück. Datenbank unverändert |
| 0.73.0 | Familientafel: Das Kind für den Stundenplan wird über ein Feld mit Liste gewählt (`tafelPlanMenue()`), die Namen stehen nicht mehr nebeneinander. Datenbank unverändert |
| 0.72.1 | Familientafel: Im Stundenplan wechselt Wischen die Woche auch dann, wenn kein Unterricht ist, und Chrome geht dabei nicht mehr zur vorigen Seite zurück. Datenbank unverändert |
| 0.72.0 | Familientafel: Stundenplan im Kalender neben „Monat“ und „Woche“, auch über „Schule“ in der Übersicht. Neue Route `GET /api/board/timetable`. Wochenansicht der Tafel: kurze Termine zählen mindestens 40 Minuten und sind nicht mehr abgeschnitten, Personen verdecken keine Uhrzeit. Datenbank unverändert |
| 0.71.0 | Fächer im Stundenplan in der Verwaltung pflegen („Stundenpläne“, „Fächer“), neu dabei „GU (Gesamtunterricht)“. Datenbank unverändert |
| 0.70.0 | Vorhersage: Niederschlagsmenge je Stunde und Tag (`mm`, `sum`). Stündlicher Niederschlag gilt jetzt für die angezeigte Stunde, Open-Meteo meldet ihn für die Stunde davor, auch an Terminen. Warnungen im Fenster sind zugeklappt. Datenbank unverändert |
| 0.69.0 | Amtliche Wetterwarnungen: Ausrufezeichen am Wetter auf „Heute“ und der Familientafel, Warntext im Fenster der Vorhersage. Datenbank unverändert |
| 0.68.0 | Familientafel: Feuerwerk zum Jahreswechsel, 1. Januar 0:00 bis 1:00 Uhr nach der Uhr des Geräts, ohne Ton, antippen beendet es. Bei „Bewegung reduzieren“ nur der Text. Vorschau am 31. Dezember mit fünf Tipps auf die Uhr. Neue Datei `public/feuerwerk.js`. Datenbank unverändert |
| 0.67.1 | Woche mit Uhrzeiten: Ist ein Wortteil breiter als die Spalte, wird die Schrift nur dieses Titels kleiner, statt ihn abzuschneiden (`passeTitelAn()` in `public/woche.js`). Datenbank unverändert |
| 0.67.0 | Neue Passwörter werden überall zweimal eingegeben: Ersteinrichtung, „Passwort ändern“, Mitglieder, Notfallcode, Einrichten aus einem Backup. `neuesPasswort()` liefert beide Felder, `formular()` vergleicht sie vor dem Absenden und schickt die Wiederholung (`password2`) nie mit. Datenbank und API unverändert |
| 0.66.3 | Wochenansichten: Der Name der Ferien steht an der Schattierung, einmal je zusammenhängendem Block (`ferienBloecke()` in `public/woche.js`). Datenbank unverändert |
| 0.66.2 | Beim Blättern springt der Kalender nicht mehr: Der Platz für „Heute“ bleibt in der App und auf der Familientafel immer frei (`.tageskopf`, `.t-haltplatz`). Termine über Mitternacht oder mehrere Tage zeigen überall ihre Endzeit (`endeText()`, `zeitraum()`), auch unter „Morgen“. Datenbank unverändert |
| 0.66.1 | Eigenes Windows-Konto: Der Rückweg nach einer gescheiterten Umstellung wartet bis zu 15 Sekunden, bis die gerade beendete App ihren Port freigibt (`wirdFrei()` in `server/instanzen.js`). Bisher brach er ab, wenn das Beenden etwas länger dauerte, und die Instanz blieb stehen. Datenbank unverändert |
| 0.66.0 | Wochenansicht Montag bis Sonntag in der App (am Handy in zwei Formen) und auf der Familientafel, Wischen wechselt die Woche. Neue Datei `public/woche.js`. Datenbank unverändert |
| 0.65.0 | Familientafel: Ansicht „Aufgaben“ nach Personen mit allen offenen Aufgaben, auch späteren und ohne Datum. Schalter „Nicht auf der Familientafel zeigen“ an der Aufgabe. Neue Spalte `todos.hide_on_board` (Datenbankstand 31). Nur zusammen mit 0.66.0 ausgeliefert |
| 0.64.0 | Handy und Tablet: Der Kalender hat oben nur noch eine Zeile mit Monat, Menü (Monat, Liste, Stundenplan, Hilfe), Filter und Plus. Wochen gleich hoch, „Heute“ neben dem gewählten Tag. Am Computer unverändert. Datenbank unverändert |
| 0.63.1 | Schritte zum Installieren an die heutigen Menüs von iPhone und Android angepasst (Hilfe, „Ich“, Einladung). Einladung mit Link zur Anleitung mit Bildern. Nummern der Schritte auf Android ragen nicht mehr über den Kartenrand. Datenbank unverändert |
| 0.63.0 | Einkaufslisten auch an Aufgaben, mit eigener Zeile zum Öffnen. Datenbankstand 30 |
| 0.62.3 | Große Handyschrift: Überschriften und untere Leiste bleiben lesbar, Obergrenze 150 %. Kein Hinweis auf eine langsame Verbindung mehr, während das Gerät auf den Fingerabdruck wartet. Datenbank unverändert |
| 0.62.2 | Mehrere Pack- und Einkaufslisten je Termin, Erinnerung am Vorabend auch für Einkaufslisten. Nichts wird mehr doppelt gespeichert, wenn die Antwort verloren geht. Rückmeldung bei langsamer Verbindung, Zeitgrenze für Schreiben und Live-Aufbau, schneller wieder online. Android: Eingaben bleiben nach mehrfachem Zurück, Ziehen lädt nicht neu, Datum lässt sich leeren, Schriftgröße des Handys gilt, klarere Meldungen bei Passkeys. Datenbankstand 29 |
| 0.62.1 | Monat wischen auch in der breiten Ansicht. Behoben: Beim Zurückholen der App erschien der Offline-Hinweis zu früh. Android: Passkey „Nur auf diesem Gerät speichern“ ohne Google- oder Samsung-Konto. Datenbank unverändert |
| 0.62.0 | Ausführliche Vorhersage beim Antippen des Wetters. Rund 150 Sprüche passend zu Tag, Wetter, Schule und Terminen. Familientafel: Monate wischen, Umschalter bleiben an ihrem Platz. Datenbank unverändert |
| 0.61.0 | Familientafel: „Route anzeigen“ öffnet ein Fenster mit der Google-Karte, wenn eine Startadresse eingetragen ist. Neue Seite `karte.html` mit eigener Content-Security-Policy. Datenbank unverändert |
| 0.60.0 | Familientafel: „Route anzeigen“ an Terminen mit Ort, Startadresse in der Verwaltung. Datenbank unverändert |
| 0.59.0 | Kontakte mit Website und Dokumenten, zum Beispiel der Speisekarte vom Pizzadienst. Neue Spalte `contacts.website`, neue Tabelle `contact_files`. Familientafel zeigt auf Wunsch Kontakte, je Tafel einschaltbar, neue Spalte `boards.show_contacts` (Datenbankstand 28) |
| 0.58.1 | Handy: Die Knöpfe über dem Kalender bleiben beim Blättern stehen. Dialoge rücken über die Tastatur statt dahinter zu liegen. Beim Blättern scheint nichts mehr hinter Uhrzeit und Kamera durch. Datenbank unverändert |
| 0.58.0 | Verwaltung: Suche nach Updates auf GitHub, täglich oder auf Knopfdruck, Laden mit Vergleich der Prüfsumme. Datenbank unverändert |
| 0.57.0 | Heimatort und Bundesland sind nicht mehr voreingestellt, die App bittet darum. Beispiele in Tests und Doku neutral. Datenbank unverändert |
| 0.56.0 | „Termin teilen“: Kalenderdatei oder Text für Menschen ohne die App. Safe als eigene Seite (Einzelheiten bei 0.55.3, nie einzeln ausgeliefert). Datenbank unverändert |
| 0.55.3 | Der Safe ist eine eigene Seite: am Handy unter „Mehr“, am Desktop in der Leiste. In den Familien-Infos entfällt er. Datenbank unverändert |
| 0.55.2 | Auf „Heute“ öffnen auch die Termine von morgen die Ansicht, mit „Zum Kalender“. Aufgaben führen von dort in die Liste „Meine“ oder „Alle“. Datenbank unverändert |
| 0.55.1 | Hilfe, Einführung, Einladung und README an die neuen Wege angepasst. Datenbank unverändert |
| 0.55.0 | Handy: „Mehr“ statt „Verwaltung“ unten, Plus auf „Heute“, Monat wechseln durch Wischen, Filter hinter einem Knopf, „Heute“ kompakter. Datenbank unverändert |
| 0.54.0 | Ein Tipp auf einen Termin oder Geburtstag zeigt ihn an, geändert wird über „Bearbeiten“. Kurzes Terminformular, alles Weitere unter „Mehr Angaben“. Knopf „Stattdessen Geburtstag eintragen“. Datenbank unverändert |
| 0.53.1 | Behoben: Beim Zurückwischen auf dem iPhone erschien kurz die Seite, von der man kam. Zurück führt an die vorige Stelle der Seite. Datenbank unverändert |
| 0.53.0 | Zurück-Taste und Zurück-Geste schließen erst Fenster und Unterseiten. Rückfrage vor dem Verwerfen von Eingaben. Aufgaben: nur der Kreis hakt ab, der Text öffnet sie. Datenbank unverändert |
| 0.52.0 | Familientafel begrüßt die Familie, mit Familiennamen aus der Verwaltung, und zeigt auf Wunsch Kalenderwochen im Monat. Datenbank unverändert |
| 0.51.0 | Gesperrte Instanzen bitten die Familie nach einem Neustart per Nachricht, die App zu öffnen. Verwaltung zeigt, seit wann gesperrt ist, und kann die Nachricht sofort schicken. Datenbank unverändert |
| 0.50.0 | Verwaltung: Hilfe mit Suche zu Funktionen, Skripten, Aufgaben und Fehlern (`verwaltung/hilfe.js`), Version jeder Instanz in der Übersicht. Datenbank unverändert |
| 0.49.0 | Helfer: Konten, Firewall und NAS-Kopie auf der Seite der Verwaltung statt mit einzelnen Skripten, neue Instanzen bekommen ihr Konto von selbst. `konten-*-windows.cmd` entfallen. Datenbank unverändert |
| 0.48.1 | Behoben: Unter dem eigenen Konto startete der Läufer mit Node.js ab 24 nicht, weil Node.js die `package.json` im gesperrten App-Ordner lesen wollte. Jetzt liegt eine in `werkzeuge`. Meldungen des Läufers stehen in `protokoll/laeufer.log`. Betrifft nur Dateien im App-Ordner |
| 0.48.0 | Skripte zum Einrichten und Entfernen eigener Windows-Konten samt Firewall-Regel, Hinweise dazu in der Verwaltung. Datenbank unverändert |
| 0.47.0 | Umbau für eigene Benutzerkonten je Instanz: Läufer, der unabhängig von der Verwaltung läuft und den Schlüssel allein behält. Ohne Einrichtung ändert sich nichts. Datenbank unverändert |
| 0.46.0 | Aus dem externen Auditbericht (F-01): Die Verwaltung verlangt einen Zugangsschlüssel, den das Startskript mitgibt. Schalter „Nur über den Proxy erreichbar“ für alle Instanzen. Instanzen starten nur noch auf ihren Ordner beschränkt. Datenbank unverändert |
| 0.45.1 | Behoben: Auf dem iPhone ließ sich kein Passkey einrichten, wenn der Browser den Schlüssel nicht gesondert herausgibt. Der Server liest ihn jetzt selbst aus der Antwort des Geräts, damit entfällt auch der Vergleich aus F-05. Fehlermeldungen nennen die Ursache. Datenbank unverändert |
| 0.45.0 | Aus dem externen Auditbericht: Spaltennamen in Backups werden geprüft und das Entpacken ist begrenzt (F-02), HTTPS-Angabe nur vom Proxy und Herkunft samt Protokoll (F-03), Anhänge beim direkten Aufruf nur als Download (F-04), Passkey-Schlüssel wird mit der Antwort des Geräts verglichen (F-05), Ferienabruf ohne Umleitungen (F-08). Dazu `docs/sbom.cyclonedx.json`. Datenbank unverändert |
| 0.44.2 | Behoben: In der Einführung sprang die Karte auf dem iPhone nach zwei Sekunden und verdeckte die markierte Stelle. Nur Oberfläche, Datenbank unverändert |
| 0.44.1 | Hilfe und Einführung an die Versionen seit 0.38.0 angepasst: Sperre je Konto, Passkeys, Nachrichten, Safe, Suche, eigene Texte am Computer. Nur Oberfläche, Datenbank unverändert |
| 0.44.0 | Neue Instanz aus einem unverschlüsselten oder verschlüsselten Backup einrichten. Lesbarer Export: ganzes Backup für `admin`, „Meine Daten“ für jede Person. Datenbank unverändert |
| 0.43.0 | Die Verwaltung startet jede Instanz beschränkt auf ihren eigenen Ordner. Behoben: Anhänge ließen sich mit Node.js 22.13.0 nicht speichern. Datenbank unverändert |
| 0.42.0 | Bremse je Konto über 24 Stunden, Adresse des Proxys eintragbar, Cookies fest an die Subdomain gebunden, Hinweis auf Passkeys nach einem Passwortwechsel. Verwaltung: Anmeldesperren aufheben, Hilfe bei vergessenem Passwort. Test aller Schnittstellen je Rolle. Datenbank unverändert |
| 0.41.1 | Verständliche Meldung, wenn Windows den Port der Verwaltung sperrt (`EACCES`). Datenbank unverändert |
| 0.41.0 | Instanzen: gemeinsame Updates mit Rückweg, NAS-Kopie, Umzug, Löschen, Subdomain prüfen, eigene App übernehmen, Autostart aus der Verwaltung einrichten. Datenbank unverändert |
| 0.40.0 | Verwaltung der Instanzen: anlegen, einladen, starten, stoppen. Einladungslink füllt den Einrichtungscode aus. Datenbank unverändert |
| 0.39.0 | Verschlüsselte Instanzen (`encrypted`), Notfallcode der App, Erinnerungen trotz Sperre. Protokolle nennen Nummern statt Benutzernamen. Datenbankstand 26 |
| 0.38.1 | Safe mit Passkey öffnen, je Person einschaltbar. Datenbankstand 25 |
| 0.38.0 | Passkeys: anmelden und bestätigen mit Face ID, Fingerabdruck oder Gerätecode. Datenbankstand 24 |
| 0.37.2 | Sanfte Personenfarben sind im Dunkelmodus dieselben wie im hellen, nur gedämpft. Datenbank unverändert |
| 0.37.1 | Safe: „Gültig bis“ mit Erinnerung. Datenbankstand 23 |
| 0.37.0 | Dokumentensafe mit Verschlüsselung auf dem Gerät, eigenem Safe-Passwort, Einladung und Notfallcode. Datenbankstand 22 |
| 0.36.1 | Hinweis „Neue Version verfügbar“, Suche danach auch während der Benutzung, Version unter „Ich“. „Teilen oder sichern“ beim Backup erscheint erst, wenn die Datei geladen ist. Datenbank unverändert |
| 0.36.0 | Backups in der App herunterladen und zurückspielen, vom Server, aus einem Ordner oder ZIP, mit Vergleich, Passwort und Rückweg. Datenbank unverändert |
| 0.35.1 | Packliste direkt im Termin zuordnen, gilt bei Serien für jeden Termin, „Alles gepackt!“, Bereich „Einkauf“ heißt „Listen“. Datenbank unverändert |
| 0.35.0 | Packlisten mit Vorlagen, am Termin, mit Erinnerung am Vorabend. Datenbankstand 21 |
| 0.34.0 | Suche über Termine, Aufgaben, Einkauf, Pinnwand und Familien-Infos. Datenbank unverändert |
| 0.33.1 | Anmeldung am NAS ohne `New-SmbMapping` (Fehler 1312 unter dem Systemkonto). Datenbank unverändert |
| 0.33.0 | Nächtliche Kopie der Backups auf ein NAS als eigene Windows-Aufgabe, Anzeige und Warnung in der App. Datenbank unverändert |
| 0.32.0 | Kontakte aus dem Telefonbuch (Android) oder einer Kontaktdatei übernehmen, einzeln oder mehrere. Datenbank unverändert |
| 0.31.0 | Import von Kalenderdateien mit Wahl und Farbe je Titel, gemeinsame Nachricht für ganztägige Termine eines Imports. Datenbank unverändert |
| 0.30.0 | Familientafel: Kalender mit Monatsansicht, Terminfarben auch unter „Morgen“ und „Demnächst“. Datenbank unverändert |
| 0.29.1 | Farbwahl am Termin zeigt, wem eine Farbe gehört |
| 0.29.0 | Farbe für gemeinsame Termine, voreingestellt Hellblau. Mitglieder wählen ihre Farbe aus derselben Liste. Datenbank unverändert |
| 0.28.0 | Farbe je Termin aus 20 Farben, „Automatisch“ oder „Keine Farbe“. Handy-Monat mit Balken statt Punkten. Neue Spalte `events.color` (Datenbankstand 20) |
| 0.27.1 | Schalter der Einführung heißt „Einführung nach jeder Anmeldung anbieten“ |
| 0.27.0 | Einführung nach dem Anmelden, überspringbar und je Person abschaltbar. Neue Spalte `members.offer_tour` (Datenbankstand 19) |
| 0.26.0 | Familientafel: Termine der nächsten sieben Tage, Einzelheiten durch Antippen, Einkauf auf freigegebenen Listen. Fehler behoben: Holte ein Familienmitglied ab, blieb die Tafel stehen. Neue Spalte `shopping_lists.on_board` (Datenbankstand 18) |
| 0.25.0 | Hilfe mit Sprung an die passende Stelle. Datenbank unverändert |
| 0.24.0 | Familientafel für ein Tablet im Haus, Schalter am Termin. Datenbankstand 17 |
| 0.23.0 | Monat und Jahr im Kalender direkt wählbar, Hell und Dunkel einstellbar, Verwaltung gruppiert, Geburtstagserinnerung bei den Benachrichtigungen. Datenbank unverändert |
| 0.22.1 | Wetter an Terminen heißt „Vorhersage“ und nennt den Zeitraum. „Wiederholen“ als Auswahlfeld, Formulare neu geordnet, „Speichern“ bleibt in Dialogen sichtbar. Datenbank unverändert |
| 0.22.0 | Wettervorhersage an Terminen mit Ort. Datenbank unverändert |
| 0.21.0 | Wetter auf „Heute“, Heimatort, Standort je Gerät. Datenbank unverändert |
| 0.20.2 | Erinnerung „30 Minuten vorher“, Erinnerung beim Import wählbar. Datenbankstand 16 |
| 0.20.1 | Neues App-Symbol, eigene Fassung für Android. Datenbank unverändert |
| 0.20.0 | Paket 7c: Import der Termine aus FamilyWall. Datenbankstand 15 |
| 0.19.0 | Wer verwaltet, sieht und ändert alle Termine außer privaten. Schalter „Privat“. Datenbankstand 14 |
| 0.18.0 | Kalenderwochen im Kalender, je Person einschaltbar. Datenbankstand 13 |
| 0.17.1 | Auf iPhone und iPad wählbar, welche Karten-App Routen öffnet. Nur Oberfläche, Datenbank unverändert |
| 0.17.0 | Paket 6b-2: Familien-Infos mit Kontakten, Kleidergrößen und Wartung, Route aus Kontakten und Terminen. Datenbankstand 12 |
| 0.16.0 | Paket 6b-1: Pinnwand mit Zetteln, Fotos und Abstimmungen. Datenbankstand 11 |
| 0.15.0 | Paket 6a-2: Desktop-Ansicht für Einkauf, Aufgaben und Verwaltung. Nur Oberfläche, Datenbank unverändert |
| 0.14.0 | Paket 6a-1: Desktop-Ansicht für Navigation, Heute und Kalender. Nur Oberfläche, Datenbank unverändert |
| 0.13.0 | Paket 5c: Offline-Ansicht mit Hinweis, Einkauf offline abhaken. Datenbank unverändert |
| 0.12.0 | Paket 5b: Aufräumen, „Ganzer Tag entfällt“. Datenbank unverändert |
| 0.11.0 | Paket 5a: nächtliches Backup, Wiederherstellen per Skript. Datenbank unverändert |
| 0.10.0 | Paket 4: Stundenpläne mit Ausfall, Vertretung und „Mitbringen“. Datenbankstand 10 |
| 0.9.0 | Paket 3d: Startseite „Heute“ mit Begrüßung, eigenen Terminen, Aufgaben und Vorschau. Nur Oberfläche, Datenbank unverändert |
| 0.8.1 | PDF-Anzeige in der App mit PDF.js, weil die des Systems auf dem iPad keinen Weg zurück hatte. Datenbank unverändert |
| 0.8.0 | Paket 3c: Bilder und PDF an Terminen. Vorschlag für neue Termine nach 23 Uhr korrigiert. Datenbankstand 9 |
| 0.7.0 | Paket 3b-2: Geburtstage mit Alter, Feiertage, Schulferien, eigene Kalendereinstellungen. Datenbankstand 8 |
| 0.6.1 | Fehler behoben: Filter im Kalender klappten auf dem iPhone von selbst wieder auf. Nur Oberfläche |
| 0.6.0 | Paket 3b-1: Bereich „Verwaltung“, Terminkategorien, Terminliste mit Filtern, beide Löschknöpfe bei Serien. Datenbankstand 7 |
| 0.5.1 | Einkauf mit Übersicht und eigener Seite je Liste, kräftige Punktfarben im Kalender, Datumsfelder auf dem iPhone mittig. Nur Oberfläche |
| 0.5.0 | Paket 3a: Kalender, Serien mit Ausnahmen, Sichtbarkeit nach Betroffenen, Rolle Kind, Sofort-Nachrichten. Datenbankstand 6 |
| 0.1.0 | Paket 1: Anmeldung, Mitglieder, Rollen, installierbare App, Test-Push |
| 0.4.1 | Dialoge aufgeräumt: Farbwahl, Schalter, Löschknopf. Nur Oberfläche |
| 0.4.0 | Neues Design nach `DESIGN.md`, Schrift Inter, Personenfarben als Schlüssel statt Farbwert, „Rückgängig“ beim Abhaken. Datenbankstand 5 |
| 0.3.0 | Paket 2b: Wiederholungen, Wechsel, Erinnerungen. Datenbankstand 4 |
| 0.2.2 | Uhrzeit zur Fälligkeit bei ToDos. Datenbankstand 3 |
| 0.2.1 | Wächter mit Protokoll und Befehlen, automatischer Start unter Windows. Datenbank unverändert |
| 0.2.0 | Paket 2a: Einkaufslisten, ToDos, Live-Abgleich, Hinweise für Android. Datenbankstand 2 |
