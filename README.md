# Family App

Termine, Einkauf, Aufgaben und Stundenpläne für die ganze Familie. Selbst gehostet, ohne Anbieter, Abo oder Werbung.

**Demo:** [familyapp.pro](https://familyapp.pro) – die richtige App mit einer erfundenen Familie. Sie läuft nur im Browser und speichert nichts.

*A self-hosted family organiser (calendar, shopping and packing lists, tasks, school timetables, pinboard, encrypted document safe). The interface and documentation are in German.*

| Heute | Kalender | Einkauf |
|---|---|---|
| ![Startseite mit Stundenplan und Terminen](demo/seite/bilder/lena-780.webp) | ![Monat mit farbigen Terminen](demo/seite/bilder/kalender-780.webp) | ![Einkaufsliste](demo/seite/bilder/einkauf-780.webp) |

![Familientafel auf einem Tablet](demo/seite/bilder/tafel-2360.webp)

Alle Bilder zeigen die erfundene Familie Sommer aus der Demo.

## Was sie kann

- **Kalender** mit Serien, Erinnerungen, Anhängen, „Wer holt ab?“, Geburtstagen, Feiertagen und Schulferien. Private Termine sehen nur die Eingetragenen. Einzelne Termine lassen sich als Kalenderdatei an Menschen ohne die App schicken.
- **Listen:** Einkauf (abhaken geht auch ohne Empfang) und Packlisten mit Vorlagen, auch direkt am Termin, Einkaufslisten auch an Aufgaben
- **Aufgaben**, die sich wiederholen und reihum wechseln
- **Stundenpläne** mit Vertretung, Ausfall und „Mitbringen“
- **Pinnwand**, Kontakte mit Website und Dokumenten, Kleidergrößen, Wartung, Wetter mit Vorhersage und amtlichen Warnungen, Suche
- **Familientafel:** Tagesübersicht für ein Tablet an der Wand, ohne Anmeldung, mit Monat, Woche, Aufgaben nach Personen und auf Wunsch Kontakten
- **Safe** für Ausweise und Verträge, auf dem Gerät verschlüsselt
- **Anmelden mit Passkey**, eigene Daten herunterladen, nächtliche Backups, auf Wunsch auch auf ein NAS
- **Mehrere Familien** auf einem Server, jede für sich und auf Wunsch verschlüsselt gespeichert

Gedacht ist sie als Web-App auf dem Home-Bildschirm von iPhone, iPad und Android, dazu gibt es eine breite Ansicht für den Computer. Erprobt ist sie auf iPhone, iPad, Computer und mit Chrome auf Android 17 (Galaxy S23 Ultra, Pixel 7 Pro).

## Schnellstart

1. [Node.js](https://nodejs.org) ab 22.13 installieren.
2. Das neueste Paket aus den [Releases](../../releases) laden und entpacken.
3. Starten: `start-windows.cmd`, `./start-linux.sh` oder `start-macos.command`.
4. Port und Adresse eingeben und mit dem angezeigten Code im Browser das erste Konto anlegen.

Benachrichtigungen und die Installation auf dem Handy brauchen eine Adresse mit HTTPS, zum Beispiel eine Subdomain hinter NGINX. Wie das geht, dazu Autostart, Backup, Updates und der Betrieb für mehrere Familien: [docs/BETRIEB.md](docs/BETRIEB.md).

Aus dem Quelltext: Repository klonen, `npm ci --omit=dev`, dann `node server/start.js`.

## Sicherheit und Daten

- Alles liegt auf deinem Server. Von sich aus ruft die App nur Schulferien (OpenHolidays API) Wetter (Open-Meteo) und Wetterwarnungen (Bright Sky) ab und schickt Benachrichtigungen über die Push-Dienste der Browser. Die Verwaltung fragt einmal am Tag bei GitHub nach Updates, das lässt sich abschalten. Dorthin gehen keine Namen und keine Inhalte im Klartext, für das Wetter an Terminen nur der Ortsname.
- Die Verwaltung mehrerer Instanzen darf nie aus dem Internet erreichbar sein.
- Dies ist ein privates Hobbyprojekt ohne Gewähr. Betreibe es nur, wenn du Backups machst und Updates einspielst.
- Update-Pakete sind nicht signiert. Die Verwaltung lädt sie ab 0.58.0 nur aus diesem Repository und vergleicht die Prüfsumme. Lade Pakete auch von Hand nur aus den Releases dieses Repositorys.
- Eine Lücke gefunden? Bitte nicht öffentlich melden, siehe [SECURITY.md](SECURITY.md).

## Mitmachen

[CONTRIBUTING.md](CONTRIBUTING.md) beschreibt Aufbau, Regeln und Tests. Einzelheiten stehen in [docs/TECHNIK.md](docs/TECHNIK.md), die Gestaltung in [docs/DESIGN.md](docs/DESIGN.md), Änderungen je Version in Abschnitt 12 von `TECHNIK.md`. Die Demo liegt unter [demo](demo).

## Lizenz

[PolyForm Noncommercial 1.0.0](LICENSE): Du darfst die App privat nutzen, verändern und weitergeben. Kommerzielle Nutzung ist nicht erlaubt. Vereine, Schulen und andere gemeinnützige oder öffentliche Einrichtungen dürfen sie ebenfalls einsetzen. Maßgeblich ist der englische Lizenztext. Der Quelltext ist offen einsehbar, wegen des Verbots kommerzieller Nutzung aber keine „Open Source“ im strengen Sinn.

Mitgelieferte fremde Bausteine stehen in [docs/DRITTE.md](docs/DRITTE.md).
