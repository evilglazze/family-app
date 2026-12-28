# Fremde Bausteine und Daten

Die Lizenz der Family App steht in `LICENSE`. Für die folgenden Teile gelten ihre eigenen Lizenzen.

**Module (npm, liegen im Paket unter `node_modules` samt ihren Lizenztexten):** Liste mit Versionen und Lizenzen in [sbom.cyclonedx.json](sbom.cyclonedx.json). Direkt benutzt werden `web-push` (MPL-2.0) und `ws` (MIT).

**In `public`:**

- PDF.js, Apache-2.0, mit Schriften und Bildformaten, Lizenztexte in `public/pdfjs`
- Schrift Inter, SIL Open Font License 1.1, Lizenztext in `public/schrift`

**In der Demo zusätzlich:** Bricolage Grotesque (SIL Open Font License 1.1), sql.js (MIT), buffer und base64-js (MIT), ieee754 (BSD-3-Clause), siehe `demo/seite/lizenzen.txt`.

**Daten, die der Server abruft:**

- Schulferien: [OpenHolidays API](https://www.openholidaysapi.org), ODbL 1.0
- Wetter: [Open-Meteo](https://open-meteo.com), CC BY 4.0, Ortsnamen von GeoNames. Der kostenlose Zugang ist für nicht kommerzielle Nutzung gedacht.
