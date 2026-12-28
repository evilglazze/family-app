# Mitmachen

Fehlerberichte und Vorschläge sind willkommen. Bitte vorher bedenken: Das ist ein Hobbyprojekt, Antworten können dauern.

**Keine persönlichen Daten in Issues und Pull Requests.** Protokolle, Bildschirmfotos und Beispiele vorher prüfen: keine Namen, Adressen, Subdomains, Kalender-Links, Codes, Schlüssel oder Backups. Für Bilder eignet sich die [Demo](https://familyapp.pro).

## Loslegen

```
npm ci
npm test
FAMILY_HOME=/tmp/probe PORT=8123 node server/start.js
```

Die Tests laufen zweimal, gewöhnlich und verschlüsselt, mit eigenen Servern auf 127.0.0.1 und Wegwerf-Ordnern.

## Aufbau

- `server/`: Node.js ohne Framework, SQLite aus Node.js. `public/`: Oberfläche ohne Framework und ohne Build. `verwaltung/`: Seite zum Betreiben mehrerer Instanzen. `werkzeuge/`: Skripte für Windows.
- Abläufe und Bedingungen: `docs/TECHNIK.md`. Gestaltung: `docs/DESIGN.md`.

## Regeln

- Bezeichner und Meldungen auf Deutsch, API-Pfade und Datenbankfelder auf Englisch. Konsolenausgaben und Skripte ohne Umlaute.
- Keine neuen Abhängigkeiten ohne Absprache, nichts, was kompiliert werden muss.
- Rechte immer auf dem Server prüfen. Jede API-Route braucht Anmeldung, außer sie ist bewusst mit `offen: true` markiert.
- Texte in der Oberfläche nur über `h()`, nie über `innerHTML`. Keine Inline-Skripte und keine fremden Server.
- `MIGRATIONEN` in `server/db.js` nur am Ende ergänzen, bestehende nie ändern. Neue Tabellen brauchen einen Primärschlüssel.
- Inhalte und Namen nie an der Datenbank vorbei speichern oder protokollieren, sonst lecken verschlüsselte Instanzen.
- Mobile first: zuerst 390 px, lauffähig ab 320 px. Neue Seiten bekommen ein „?“ mit Hilfetext in `public/hilfe.js`.
- Neue Funktionen bekommen Tests, `docs/TECHNIK.md` wird mitgeführt.
- Beispiele in Code und Tests sind erfunden.
- Beiträge stehen unter derselben Lizenz wie die App ([PolyForm Noncommercial 1.0.0](LICENSE)).
