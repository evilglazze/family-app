# Demo und Website

Die Seite hinter [familyapp.pro](https://familyapp.pro): eine Vorstellungsseite und die richtige App mit einer erfundenen Familie. Server und Datenbank laufen dabei im Browser (sql.js), nichts wird gespeichert oder verschickt.

```
cd demo
npm ci
node bau.mjs ..
```

Danach liegt die fertige Website in `demo/bau` und braucht nur einen einfachen Webserver. Für IIS mit Nginx Proxy Manager siehe `ANLEITUNG.txt`.

- `quelle/`: Start der App im Browser und die erfundene Familie (`familie.js`)
- `ersatz/`: Ersatz für die Teile von Node.js, die es im Browser nicht gibt
- `seite/`: Vorstellungsseite und Bilder
- `bau.mjs`: baut alles zusammen und bricht ab, wenn eine angepasste Stelle der App sich geändert hat
- `pruef.py`, `bilder.py`: Prüfung und Bilder mit Playwright

Wer die Website öffentlich betreibt, legt ein eigenes `impressum.html` und `datenschutz.html` nach `demo/recht`, Gestaltung in `seite/recht.css`. Der Ordner wird nicht eingecheckt, der Bau warnt, wenn die Dateien fehlen.

Private Suchmuster können in `demo/privat.txt` stehen, eines je Zeile. Der Bau meldet dann Funde. Die Datei wird nicht eingecheckt.
