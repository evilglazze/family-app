# DESIGN.md – Family App

Verbindliche Gestaltungsregeln für alle Oberflächen der Family App. Wer eine Ansicht baut oder ändert, liest zuerst diese Datei.

**Status:** verbindlich, in die App eingebaut mit Version 0.4.0, Einzelheiten in Abschnitt 11.
**Herkunft:** Farben, Karten und Formulare lehnen sich an Notion an, der warme Hintergrund an Todoist, der Dunkelmodus an Basecamp (Analysen aus `awesome-design-md`). Werte sind für eine Handy-App angepasst. Logos, Illustrationen und Hausschriften dieser Marken werden nicht verwendet.

## 1. Grundsätze

1. **Ruhiger Grund, farbige Menschen.** Flächen sind warmweiß. Kräftige Pastellflächen gehören den Familienmitgliedern.
2. **Höchstens eine Hauptaktion je Ansicht.** Nur sie ist lila gefüllt.
3. **Farbe steht nie allein.** Dazu kommt immer Name, Anfangsbuchstabe oder Text.
4. **Mit einem Daumen bedienbar.** Häufiges liegt unten, Tippflächen sind mindestens 44 × 44 px groß.
5. **Mobile first.** Entworfen wird für 390 px Breite, lauffähig ab 320 px.

## 2. Farben

Farben werden im CSS nur über diese Variablen verwendet, nie als fester Wert in einer Regel.

```css
:root {
  color-scheme: light;

  /* Flächen */
  --bg: #fefdfc;            /* Seitenhintergrund */
  --surface: #ffffff;       /* Karten, Felder, Navigation */
  --surface-soft: #f6f5f4;  /* nicht gewählte Auswahlknöpfe */
  --line: #e5e3df;          /* Kartenrand, Trennlinie */
  --line-strong: #8f8b84;   /* Rand von Feldern und Kästchen */

  /* Text */
  --text: #25221e;
  --text-muted: #6b6861;    /* Zusatzangaben, Platzhalter */

  /* Aktion */
  --primary: #5645d4;
  --primary-pressed: #4534b3;
  --primary-soft: #eeebfb;  /* gewählter Auswahlknopf, Hinweis */
  --on-primary: #ffffff;

  /* Status */
  --ok: #12722a;            --ok-soft: #d9f3e1;
  --warn: #8a3d00;          --warn-soft: #ffe8d4;
  --error: #b01e1e;         --error-soft: #fde8e8;
  --danger: #c22525;        --on-danger: #ffffff;

  /* Kalender */
  --ferien: #f8f0d2;        --ferien-line: #cdbf8a;
}
```

| Farbe | Verwenden für | Nicht verwenden für |
|---|---|---|
| `--primary` | Hauptaktion, aktiver Navigationspunkt, gewählter Tag, Textlinks | Fließtext, große Flächen |
| `--error` | Überfällig, Fehlermeldung, Textknopf zum Löschen | gefüllte Flächen |
| `--danger` | gefüllter Knopf in einer eigenen Löschrückfrage | Dialoge mit „Speichern“, dort ist Löschen ein Textknopf |
| `--warn` | Hinweis mit Folgen, z. B. „bekommt keine Erinnerung“ | Fehler |
| `--ok` | erledigt, gespeichert | Hauptaktion |

### Farbe pro Person

Zehn Paare, passend zu den zehn bisherigen Farben. Gespeichert wird der **Schlüssel**, nicht der Farbwert. So funktioniert die Farbe auch im Dunkelmodus.

| Schlüssel | Name | Fläche | Schrift | Fläche dunkel | Schrift dunkel |
|---|---|---|---|---|---|
| `lavendel` | Lavendel | `#e6e0f5` | `#4b3494` | `#cec5e1` | `#4b3494` |
| `himmel` | Himmel | `#dcecfa` | `#0b5394` | `#b8cee0` | `#0b5394` |
| `pfirsich` | Pfirsich | `#ffe8d4` | `#8a3d00` | `#e2c4aa` | `#853b02` |
| `minze` | Minze | `#d9f3e1` | `#1a6235` | `#b2d5bd` | `#165f32` |
| `rose` | Rosé | `#fde0ec` | `#9c2760` | `#e4bece` | `#941e59` |
| `sonne` | Sonne | `#f9e79f` | `#6b5000` | `#e3ca64` | `#674d02` |
| `petrol` | Petrol | `#cfeeeb` | `#0f5f5c` | `#abd4d0` | `#095c59` |
| `sand` | Sand | `#ece3d8` | `#5c4326` | `#d4c8ba` | `#5c4326` |
| `koralle` | Koralle | `#fbd5d0` | `#8f1d14` | `#efbdb6` | `#8f1d14` |
| `flieder` | Flieder | `#f3d9f5` | `#7a2482` | `#e0bde2` | `#7a2482` |

- Fläche und Schrift werden immer als Paar benutzt.
- Seit 0.37.2 bleiben die sanften Farben auch im Dunkelmodus hell mit dunkler Schrift, nur gedämpft, damit jede als dieselbe erkennbar bleibt. Titel darauf haben `--sanft-titel` (hell `--text`, dunkel `#16191c`), nie `--text` direkt.
- Dazu elf kräftige Farben für Termine und Mitglieder: `kirsche` `#c62828`, `mandarine` `#f5821f`, `zitrone` `#f5cf1b`, `limette` `#c3da4a`, `tanne` `#1f6b3a`, `hellblau` `#a6d8f7`, `ozean` `#1565c0`, `traube` `#6a2c91`, `beere` `#b0226b`, `kakao` `#6d4c3a`, `grafit` `#4a4f55`. Sie gelten hell und dunkel, die Schrift ist weiß oder bei hellen Tönen fast schwarz.
- Bei mehreren Betroffenen: gemeinsame Farbe aus der Verwaltung (seit 0.29.0, voreingestellt `hellblau`) und die Anfangsbuchstaben aller Personen. Keine Verläufe.
- Neue Mitglieder erhalten die nächste freie Farbe. Eine Farbe doppelt zu vergeben ist erlaubt, die App weist darauf hin.

## 3. Schrift

**Inter** in den Schnitten 400, 500, 600 und 700. Die Schrift ist frei (SIL Open Font License) und wird als WOFF2 aus `public` geladen, nicht von einem fremden Server.

```css
font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
```

| Rolle | Größe / Zeile | Gewicht | Verwendung |
|---|---|---|---|
| Seitentitel | 28 / 34 px | 700 | einmal je Ansicht, `letter-spacing: -0.4px` |
| Dialogtitel | 22 / 28 px | 700 | „Neue Aufgabe“ |
| Abschnitt | 17 / 24 px | 600 | „Heute“, „Überfällig“ |
| Eintrag, Eingabe, Knopf | 16 / 22 px | 500, Knopf 600, Eingabe 400 | Listen, Felder |
| Zusatzangabe, Feldname | 14 / 20 px | 400, Feldname 600 | Zeit, Ort, Zuständige |
| Navigation | 12 px | 500, aktiv 600 | nur untere Leiste |

- Eingabefelder nie unter 16 px, sonst zoomt Safari auf dem iPhone beim Antippen hinein.
- Größen in `rem` umsetzen (16 px = 1 rem), damit größere Systemschrift wirkt.
- Keine Texte nur in Großbuchstaben. Lange deutsche Wörter umbrechen (`hyphens: auto`), nicht abschneiden.

## 4. Abstände und Formen

- **Abstände:** 4, 8, 12, 16, 20, 24, 32, 48 px. Seitenrand 16 px, zwischen Abschnitten 16 bis 20 px, zwischen Karten 8 px.
- **Rundungen:** Etikett 6 px, Knopf und Feld 10 px, Karte 12 px, Dialog 16 px (oben), Personenkreis und Abhakkreis rund.
- **Tiefe:** Karten haben einen Rand und keinen Schatten. Nur Dialoge und Menüs schweben: `0 16px 48px -8px rgba(15, 15, 15, .16)`.

## 5. Bausteine

### Knöpfe

Höhe 48 px, im Seitenkopf 44 px, über die volle Breite 52 px. Beschriftung ist ein Verb: „Speichern“, „Liste löschen“.

| Art | Aussehen | Einsatz |
|---|---|---|
| Haupt | `--primary`, Schrift `--on-primary` | höchstens einmal je Ansicht |
| Neben | `--surface`, Rand `--line-strong` | Bearbeiten |
| Text | ohne Fläche, Schrift `--primary` | Abbrechen |
| Gefahr | ohne Fläche, Schrift `--error`, unter dem Hauptknopf | Löschen, immer mit Rückfrage |

- Gedrückt: Hauptknopf `--primary-pressed`, andere `--surface-soft`.
- Gesperrt: `--line` mit Schrift `--text-muted`. Der Grund steht daneben.
- Lädt: Beschriftung bleibt stehen, der Knopf ist gesperrt.

### Abhakzeile (Aufgaben, Einkauf)

- Einkauf und Packlisten: Ganze Zeile ist antippbar (`<label>`). Aufgaben (seit 0.53.0): Nur der Kreis hakt ab, mindestens 44 × 44 px, der Text öffnet die Aufgabe. Höhe 60 px mit und 52 px ohne Zusatzangabe.
- Links Kreis 26 px, Rand 2 px `--line-strong`. Erledigt: `--ok` mit weißem Haken, Text durchgestrichen in `--text-muted`.
- Mitte: Eintrag, darunter Zusatzangabe. Überfälliges nennt den Grund in `--error`, z. B. „Überfällig seit gestern“.
- Rechts: Personenkreis der zuständigen Person, daneben „⋯“ zum Bearbeiten.
- Mehrere Zeilen liegen in einer Karte, getrennt durch `--line`.

### Terminkarte

- Fläche und Schrift in der Farbe der Person, Titel in `--person-titel`.
- Links die Uhrzeit, rechts Titel und darunter Person, Ort oder „Oma holt ab“.
- Private Termine zeigen „Nur für dich“, bei mehreren Personen deren Namen und „Privat“.

### Monatskalender

- Woche beginnt am Montag. Tageszelle mindestens 48 px hoch.
- Gewählter Tag: Kreis in `--primary`. Heute, wenn nicht gewählt: Ring in `--primary`.
- Termine als Balken mit Titel (16 px hoch, Schrift 11 px), höchstens fünf Zeilen (Handy seit 0.75.0, Computer und Familientafel seit 0.77.0). Darüber hinaus „+3“ in der letzten. Jede Woche ist so hoch, wie ihr vollster Tag es braucht, ruhige bleiben bei zwei oder drei Zeilen. Mehrtägige laufen durch.
- Ferien hinterlegt mit `--ferien`, ihr Name steht je Monat einmal am unteren Rand der Schattierung (seit 0.75.0). Auf der Familientafel rückt er neben die Tageszahl, wenn er sonst einen Termin verdrängen würde. Feiertage in `--error` und in der Tagesliste mit Namen.
- Unter dem Raster steht immer die Liste des gewählten Tages.

### Stundenplan

- Zeilen sind Stunden, Spalten sind Tage. Auf dem Handy ein Tag je Ansicht, die Woche ab 768 px.
- Fächer neutral auf `--surface`. Vertretung mit `--warn-soft` und dem Wort „Vertretung“, Ausfall durchgestrichen mit „Entfällt“.

### Felder

- Höhe 48 px, Rand 1 px `--line-strong`. Fokus: Rand 2 px `--primary`.
- Feldname steht immer sichtbar darüber. Ein Platzhalter ersetzt ihn nicht.
- Fehler: Rand `--error`, darunter ein Satz, was zu tun ist.
- Datum und Uhrzeit mit den Auswahlfeldern des Geräts (`type="date"`, `type="time"`).

### Auswahlknöpfe

Für wenige feste Möglichkeiten wie Wiederholung, Filter oder Personen. Höhe 44 px. Gewählt: `--primary-soft`, Rand 2 px `--primary`, Schrift `--primary-pressed`. Ab sechs Möglichkeiten ein Auswahlfeld verwenden.

Stehen sie in zwei Spalten, beginnt der Inhalt links, damit Kreise untereinander liegen.

### Farbwahl

Feld wie ein Auswahlfeld mit Farbklecks (24 px), Name und Pfeil. Antippen öffnet eine Liste mit den Gruppen „Kräftig“ und „Sanft“, die gewählte Zeile trägt einen Haken in `--primary`. Überall dieselbe: am Termin, bei Mitgliedern und für gemeinsame Termine.

### Schalter

Für Einstellungen, die an oder aus sind. Zeile von 60 px Höhe, links Text mit kurzer Erklärung, rechts der Schalter (52 × 32 px, an: `--primary`). Zusammengehörige Schalter und ihre Felder liegen in einer Karte.

### Navigation

- Untere Leiste, höchstens fünf Punkte, jeweils Symbol und Wort. Reihenfolge: Heute, Kalender, Aufgaben, Listen (bis 0.35.0 Einkauf), dann Verwaltung oder Ich.
- Es erscheinen nur Punkte, deren Funktion schon gebaut ist. „Verwaltung“ sehen nur Verwaltungsberechtigte. Bei ihnen sitzt „Ich“ als Personenkreis oben rechts auf der „Heute“-Seite.
- Unten `env(safe-area-inset-bottom)` freihalten, oben `env(safe-area-inset-top)`.

### Meldungen und leere Ansichten

- Hinweis: weiche Statusfläche, Rundung 10 px, ganzer Satz.
- Kurze Bestätigung über der Navigation, vier Sekunden, bei Löschen und Abhaken mit „Rückgängig“.
- Ohne Verbindung: Streifen in Warnfarbe ganz oben, bleibt beim Blättern stehen, mit Symbol, Zeit des letzten Stands und dem, was noch geht.
- Leere Liste: ein Satz und die passende Aktion, z. B. „Noch keine Artikel. Trage den ersten ein.“

### Symbole

Linien-SVG, 24 px, Strichstärke 2, Farbe `currentColor`, ins HTML eingebettet. Keine Emojis als Bedienelemente. Ohne sichtbare Beschriftung ist `aria-label` Pflicht.

## 6. Texte

- Du-Form, kurze Sätze, keine Technikbegriffe. „Aufgabe“, nicht „Task“.
- Fehlermeldungen sagen, was passiert ist und was hilft: „Keine Verbindung. Deine Änderung wurde nicht gespeichert.“
- Datum: „Donnerstag, 14. Januar“, sonst „Heute“, „Morgen“, „Gestern“. Uhrzeit: „18:30“.

## 7. Bewegung

150 bis 200 ms, `ease-out`, nur für Abhaken, Dialoge und Meldungen. Bei `prefers-reduced-motion: reduce` entfällt sie.

## 8. Breiten

| Breite | Anordnung |
|---|---|
| bis 767 px | eine Spalte, Navigation unten |
| 768 bis 1099 px | Inhalt höchstens 720 px breit, Navigation unten |
| 1100 bis 1279 px | Navigation links, schmal (88 px) mit Symbol über dem Wort. Heute und Kalender zweispaltig, im Monat nur der Titel ohne Uhrzeit |
| ab 1280 px | wie zuvor, Seitenleiste 240 px mit Symbol neben dem Wort |

## 9. Dunkelmodus

Die App folgt der Einstellung des Geräts, solange unter „Ich“ nicht „Hell“ oder „Dunkel“ gewählt ist. `modus.js` setzt dafür `data-modus`.

```css
/* seit 0.23.0 */
:root[data-modus=dunkel] {
    color-scheme: dark;
    --bg: #0b151b;            --surface: #1b2930;
    --surface-soft: #131f25;  --line: #33424b;
    --line-strong: #75838b;
    --text: #e1e5e8;          --text-muted: #a3adb3;
    --primary: #a99df5;       --primary-pressed: #c3baf9;
    --primary-soft: #2d2a4d;  --on-primary: #1a1040;
    --ok: #7fd99a;            --ok-soft: #1b5231;
    --warn: #ffe8d4;          --warn-soft: #6b3208;
    --error: #ff9d94;         --error-soft: #4a1f1f;
    --danger: #ff9d94;        --on-danger: #2b0a0a;
    --ferien: #3a3420;        --ferien-line: #6f6538;
}
```

Der Haken im Abhakkreis ist im Dunkelmodus `--bg` statt weiß.

## 10. Prüfliste vor jeder Auslieferung

- [ ] Nur Variablen aus Abschnitt 2, keine festen Farbwerte
- [ ] Text mindestens 4,5:1 Kontrast, Feldränder mindestens 3:1
- [ ] Alle Tippflächen mindestens 44 × 44 px
- [ ] Höchstens eine gefüllte Hauptaktion je Ansicht
- [ ] Jede Farbangabe hat zusätzlich Text oder Buchstaben
- [ ] Mit Tastatur bedienbar, Fokus sichtbar (3 px `--primary`, 2 px Abstand)
- [ ] Geprüft bei 320 und 390 px sowie mit langen Namen und leeren Listen
- [ ] Geprüft auf iPhone (als installierte App) und Android

## 11. Umsetzung in die bestehende App

**Eingebaut mit Version 0.4.0.** Umgestellt sind Anmeldung und Ersteinrichtung, Einkauf, Aufgaben samt Dialog, Familie, Ich, Dialoge, Meldungen und leere Ansichten. Der Kalender kam mit 0.5.0 dazu, „Heute“ mit 0.9.0. Die Prüfung auf iPhone und Android steht noch aus.

Beim Einbau festgelegt:

- Rechts in jeder Abhakzeile steht „⋯“ (44 px) zum Bearbeiten. Im Entwurf fehlte ein Weg dorthin.
- Ab vier Zuständigen erscheinen zwei Personenkreise und die Zahl der weiteren, z. B. „+2“. Sonst bleibt bei 320 px kein Platz für den Titel.
- Das Feld „Menge“ im Einkauf bleibt erhalten. Angezeigt wird „Milch, 2 Liter“.
- „Rückgängig“ gibt es bisher nur beim Abhaken. Beim Löschen steht eine Rückfrage davor, Wiederherstellen wäre eine neue Funktion.
- Aufgaben sind gruppiert: Überfällig, Heute, Diese Woche, Später, Ohne Datum. Heute Abgehaktes bleibt unter „Heute“, alles Erledigte der letzten 14 Tage steht im Filter „Erledigt“.
- Familienmitglieder erscheinen als Kacheln in ihrer Farbe.
- Wochentage stehen unter 380 px Breite in zwei Reihen, damit jede Fläche 44 px behält.
- Seit 0.4.1: Farbwahl als Kreise statt zehn Knöpfen, Schalter statt Kästchen, Löschen als ruhiger Textknopf, Dialoge mit feiner Kante oben.
- Einkauf (0.5.1): Übersicht aller Listen mit Zahl der offenen Artikel, ein Tipp öffnet die Liste als eigene Seite. Oben links führt „Alle Listen“ zurück, ebenso ein Tipp auf „Einkauf“ in der Leiste.
- Kalender (0.5.0): Ein Punkt steht für eine betroffene Person, nicht für einen Termin. Termine mit mehreren Personen haben eine neutrale Karte mit Personenkreisen. Unter 360 px reicht der Monat bis an den Rand, damit jeder Tag 44 px breit bleibt.
- Verwaltung (0.6.0): Übersicht der Bereiche wie beim Einkauf, jeder Bereich ist eine eigene Seite mit Rückweg oben links.
- Kalenderfilter (0.6.0): „Monat“ und „Liste“ als Auswahlknöpfe, Person und Kategorie als zwei Auswahlfelder nebeneinander, auch bei wenigen Möglichkeiten. Kategorien haben keine Farbe, sie stehen als Text am Termin. Farben gehören den Personen.
- Geburtstage und freie Tage (0.7.0): Geburtstage von Mitgliedern haben Karte und Punkt in der Farbe der Person, alle anderen sind neutral. Feiertag und Ferien stehen als eigene Zeilen über den Terminen des Tages, in der Liste nur ohne Filter.
- Anhänge (0.8.0): Zeilen mit Vorschaubild oder Dokumentsymbol, Name und Größe, rechts „×“ zum Entfernen. Termine mit Anhang tragen eine Büroklammer. PDF öffnen sich bildschirmfüllend in der App, „Schließen“ bleibt immer sichtbar. Nie auf eine Seite ohne eigenen Rückweg wechseln, in der installierten App gibt es keine Zurück-Taste (0.8.1).
- Heute (0.9.0): Begrüßung als Seitentitel, darunter Datum und ein Satz. Leere Abschnitte erscheinen nicht. „Morgen“ ist eine schlichte Liste ohne Personenfarben, damit der heutige Tag im Vordergrund steht. Überschriften werden nicht getrennt.
- Stundenplan (0.10.0): Stunden neutral, ohne Personenfarbe. Vertretung mit `--warn-soft` und dem Wort „Vertretung“, Ausfall durchgestrichen mit „Entfällt“ in `--warn`.
- Desktop (0.14.0): Inhalt beginnt immer links neben der Navigation. Im Monat stehen Termine einzeilig in Personenfarbe, höchstens fünf je Tag, sonst vier und „+2 weitere“ (bis 0.76.0 drei). Zu lange Titel enden mit „…“, vollständig stehen sie rechts beim gewählten Tag. Die Maus hebt Zeilen mit `--surface-soft` hervor, farbige Karten mit einem Rand. „Ich“ steht als Personenkreis mit Namen unten in der Leiste.
- Desktop (0.15.0): Einkauf und Verwaltung zeigen links die Übersicht und rechts den geöffneten Teil, die Auswahl ist mit `--primary-soft` hinterlegt. Der erste Eintrag ist gleich geöffnet, der Rückweg oben entfällt. Neue Artikel trägt man über der Liste ein statt am unteren Rand. Aufgaben stehen in zwei Spalten: Überfällig und Heute links, alles Spätere rechts.
- Pinnwand (0.16.0): Zettel sind Karten in der Farbe der Person, Antworten einer Abstimmung liegen als Abhakzeilen auf `--surface` darin. Angeheftetes trägt Nadel und Wort. Am Desktop stehen die Zettel in Spalten von mindestens 320 px. „Heute“ zeigt höchstens drei, je zwei Zeilen Text.
- Familien-Infos (0.17.0): drei Auswahlknöpfe für Kontakte, Größen und Wartung. Anrufen steht als Symbol rechts in der Zeile. Anruf, E-Mail und Route sind Links im Aussehen des Nebenknopfs mit Symbol davor.
- Kalenderwochen (0.18.0): schmale Spalte vor dem Montag, 12 px in `--text-muted`. Unter 400 px reicht der Monat dann bis an den Rand. Bei 320 px sind die Tage dadurch 43 statt 44 px breit.
- Import (0.20.0): Vorschau mit Zahlen in der Hinweisfläche, der Knopf nennt die genaue Anzahl. Auswahlfelder der jährlichen Termine stehen unter 480 px unter dem Namen, sonst rechts.
- App-Symbol (0.20.1): Familie im weißen Haus auf Lila-Verlauf, Personen in den Punktfarben. Vorlage `public/icons/symbol.svg`.
- Wetter (0.21.0): Karte unter der Begrüßung mit Liniensymbol in `--primary`, Temperatur 28 px und zwei Zeilen Zusatz. Sie behält beim Laden ihre Höhe. Lage steht immer auch als Text.
- Wetter an Terminen (0.22.0): eigene Zeile auf der Karte mit kleinem Symbol (18 px) in der Schriftfarbe der Karte. Im geöffneten Termin unter „Route anzeigen“ mit erkanntem Ort. Im Desktop-Monat steht es nur beim gewählten Tag.
- Formulare (0.22.1): Reihenfolge Was, Wann, Wo, Wer, Erinnerung, Notiz, Anhänge, bei Aufgaben ebenso ohne Ort. „Wiederholen“ ist ein Auswahlfeld, seine Einzelheiten stehen direkt darunter. In Dialogen bleibt der Hauptknopf samt Fehlermeldung unten stehen, Löschen folgt erst danach. Prognosen heißen immer „Vorhersage“.
- Monatswahl (0.23.0): Der Monatsname ist ein Knopf mit Pfeil nach unten in `--primary`. Er öffnet einen Dialog mit Jahr und zwölf Monaten, der aktuelle Monat trägt einen Rand.
- Verwaltung (0.23.0): Bereiche stehen in den Gruppen Familie, Kalender und App. „Ich“ ist geordnet nach Benachrichtigungen, Darstellung, Kalender, Wetter, Routen, Konto.
- Familientafel (0.24.0): Alle Größen hängen an `--t` und wachsen mit dem Bildschirm. Quer drei Spalten, hoch „Heute“ über die ganze Breite und zwei Spalten darunter. Der nächste Termin trägt einen Rahmen in `--primary`, Vergangenes verliert seine Fläche. Keine Bedienelemente.
- Hilfe (0.25.0): „?“ im Kreis (20 px, Tippfläche 44 px) in `--text-muted` direkt hinter der Überschrift, auf „Heute“ hinter der Datumszeile. Bildschirmfüllend wie die PDF-Anzeige, die angesprungene Stelle trägt links einen Strich in `--primary`.
- Familientafel (0.26.0): Zeilen und Karten sind antippbar, mindestens 44 px hoch. Einzelheiten stehen in gewöhnlichen Dialogen mit „Schließen“. Links steht bei „Demnächst“ der Tag, darunter die Uhrzeit. An schulfreien Tagen rückt die Pinnwand in die mittlere Spalte.
- Einführung (0.27.0): Die markierte Stelle trägt einen Rahmen von 3 px in `--primary`, alles andere liegt unter `--schleier`. Die Karte (höchstens 384 px breit) steht direkt darunter oder darüber und verdeckt die Stelle nicht. „Beenden“ oben, „Zurück“ und „Weiter“ unten.
- Terminfarben (0.28.0): Hat ein Termin eine eigene Farbe oder keine, steht der Personenkreis auch bei nur einer Person auf der Karte. Der Handy-Monat reicht bis an den Rand. Die Balken sind mit 11 px die einzige Schrift unter 12 px, der volle Titel steht in der Tagesliste.
- Familientafel (0.30.0): Umschalter „Übersicht“ und „Kalender“ im Kopf. Der Monat füllt den Bildschirm, Balken 20 px hoch mit 13 px Schrift und Uhrzeit. Terminzeilen unter „Morgen“ und „Demnächst“ tragen die Farbe des Termins.
- Familientafel (0.59.0): Dritter Umschalter „Kontakte“, nur wenn für die Tafel eingeschaltet. Karten in so vielen Spalten, wie passen, Name fett, Nummer darunter. Im Dialog steht die Nummer groß (1.5rem) zum Ablesen. Die drei Umschalter stehen dann rechts in der Zeile der Begrüßung, im Hochformat darunter, bei zweien weiter neben dem Wetter.
- Familientafel (0.60.0): „Route anzeigen“ als breiter Nebenknopf direkt unter dem Ort. In der Verwaltung steht die Startadresse unter „Für alle Tafeln“.
- Familientafel (0.61.0): Die Route füllt den Bildschirm wie ein PDF, oben Ziel und „Schließen“, unten ein Hinweis und der Nebenknopf „In Google Maps öffnen“.
- Niederschlagsmenge (0.70.0): unter der Wahrscheinlichkeit eine Säule in `--primary` (20 px breit, höchstens 2rem) und die Menge. Skala mindestens bis 2 mm. Fällt an dem Tag nichts, entfällt beides. In der Tagesliste steht die Menge unter den Prozenten.
- Woche auf der Familientafel (0.72.0): Eine Stunde ist mindestens 30 px hoch, kurze Termine zählen mindestens 40 Minuten, also eine Textzeile. Die Uhrzeit entfällt, wenn sie nicht neben den Titel passt. Personen stehen nur, wo sie nichts verdecken, in halber Breite erst ab 2,5 Stunden.
- Stundenplan auf der Familientafel (0.72.0): dritte Darstellung im Kalender, kein fünfter Umschalter oben, dafür fehlt im Querformat der Platz. Raster wie in der App ab 768 px, Ein Feld mit Personenkreis, Name und Pfeil öffnet eine Liste (seit 0.73.0, vorher Auswahlknöpfe). Es steht auch bei nur einem Kind da, sonst fehlt der Name (0.74.1). Nur zum Ansehen.
- Wetterwarnung (0.69.0): runder Punkt mit „!“ (24 px) vor dem Pfeil der Wetterkarte, Farbe nach Stufe: Zitrone, Mandarine, Kirsche, Traube. Kein Streifen, kein Text auf der Karte. Im Fenster oben, alle zugeklappt, Stufe immer auch als Text.
- Vorhersage (0.62.0): Fenster bis 60rem. Oben Symbol (56 px) und Temperatur (48 px), darunter Kacheln für Gefühlt, Wind, Niederschlag, Sonne. Stunden 3.5rem breit mit Temperaturkurve, Niederschlag ab 50 % in `--primary`. Tage mit Spannenbalken, der gewählte in `--primary-soft`. Ab 700 px zwei Spalten. Die Wetterkarte auf „Heute“ trägt rechts einen Pfeil.
- Familientafel (0.62.0): Knöpfe im Umschalter immer 600, damit die Breite gleich bleibt.
- Einkaufslisten an Aufgaben (0.63.0): Eigene Zeile (44 px) unter der Aufgabe, eingerückt bis unter den Titel, ohne Trennlinie dazwischen. Symbol in `--primary`, darunter der Stand („Noch 3 Artikel“). Nur bei offenen Aufgaben.
- Kalenderkopf am Handy (0.64.0): Eine Zeile. Links der Monat (22 px, unter 380 px Breite 19 px) mit Pfeil nach unten, rechts drei runde Knöpfe (44 px): Darstellung, Filter, Plus in `--primary`. Davor „Heute“ in `--primary-soft`, sobald ein anderer Tag gewählt ist (0.75.0, vorher unter dem Monat). Unter 480 px steht der Monat kurz („Jan. 2027“). Aktiver Filter in `--primary-soft`. Das Menü darunter hat Zeilen von 48 px mit Symbol und Wort, die gewählte in `--primary-soft`. Das „?“ der Seite steht als „Hilfe“ im Menü.
- Familientafel (0.65.0): Aufgaben in Spalten von mindestens 12.5 × `--t`. Kopf in der Personenfarbe mit Name und „1 von 2“. Zwischentitel in `--text-muted`, „Überfällig“ in `--error`, heute Erledigtes durchgestrichen mit Haken in `--ok`. Keine Kreise zum Abhaken, weil das dort nicht geht.
- Knöpfe, die nur zeitweise erscheinen („Heute“), behalten ihren Platz. Beim Blättern darf sich darunter nichts verschieben.
- Eine Schattierung steht nie ohne Erklärung: In der Woche trägt der erste Ferientag den Namen der Ferien.
- Woche (0.66.0): Handy als Liste mit Zeilen von 44 px oder als Raster mit 40 px je Stunde und 11 px Schrift, Computer 48 px je Stunde und 14 px. Auf der Tafel füllt das Raster die Höhe, mindestens 28 px je Stunde. Heute ist in `--primary-soft` hinterlegt, die aktuelle Uhrzeit eine Linie in `--error`.
- Kalenderdatei (0.31.0): Vorschau als Liste, je Titel eine Zeile mit Anzahl, Schalter und Farbfeld. Das Farbfeld steht ab 700 px rechts, sonst darunter, und fehlt bei abgewählten Zeilen. Der Hauptknopf nennt Anzahl und Folge („109 Termine übernehmen“, „Durch 109 Termine ersetzen“).
- Kontakte übernehmen (0.32.0): Nebenknopf über dem leeren Formular, darunter ein Satz zum Weg. Das Ergebnis steht in der Hinweisfläche, bei vorhandenem Namen in Warnfarbe. Mehrere Kontakte als Liste mit Schaltern wie bei der Kalenderdatei. Nur am Desktop liegt der Fokus gleich im Namensfeld, damit die Handytastatur den Knopf nicht verdrängt.
- Kopie auf dem NAS (0.33.0): eigener Abschnitt unter „Vorhandene Backups“ mit letztem Zeitpunkt und Anzahl, Fehler in der Warnfläche direkt darüber. In der Übersicht der Verwaltung steht dann „Kopie aufs NAS klappt nicht“.
- Suche (0.34.0): Lupe (44 px) neben dem Personenkreis auf „Heute“, am Desktop über „Verwaltung“. Suchfeld mit Lupe links, darunter die Zahl der Treffer. Je Bereich zuerst fünf, dann „Alle 9 anzeigen“. Termine als gewohnte Karten mit Datum darüber. Steht das Wort nur in Notiz oder Anhang, folgt die Stelle in `--text-muted`.
- Packlisten (0.35.0): Umschalter „Einkaufslisten“ und „Packlisten“ unter dem Seitentitel. Einträge nach Person gruppiert, „Für dich“ zuerst, dann „Gemeinsam“, rechts „2 von 5“. Eingabeleiste wie im Einkauf, statt der Menge die Person. Am Termin steht der Stand als eigene Zeile auf der Karte.
- Packlisten (0.35.1): Feld „Packliste“ im Termin als Auswahl mit den Gruppen „Neu anlegen“ und „Vorhandene“, darunter ein Satz, was die Wahl bewirkt. „Alles gepackt!“ als neutrale breite Schaltfläche unter den Einträgen, nur solange etwas offen ist. Der Bereich heißt „Listen“, Symbol drei Zeilen mit Punkten.
- Backup zurückspielen (0.36.0): Backups sind antippbare Zeilen. Der Dialog zeigt oben die Warnfläche, darunter „Das geht verloren“ und „Das kommt zurück“ als Punkte. „Alles überschreiben“ ist mit `--danger` gefüllt und bleibt gesperrt, bis das Passwort eingegeben ist.
- Neue Version (0.36.1): Streifen oben wie bei „offline“, aber mit `--primary-soft`, links „Neue Version verfügbar“, rechts der Nebenknopf „Jetzt aktualisieren“ (44 px). Nie zusammen mit dem Streifen „offline“.
- Dokumentensafe (0.37.0): Vier Auswahlknöpfe nebeneinander, unter 23 rem und am Desktop zwei je Zeile. Geschlossen: Schloss (56 px, `--primary`), Titel und Passwortfeld. Offen: Streifen in `--ok-soft` mit „Safe schließen“, eigenes Suchfeld, Gruppen nach Kategorie. Codes in Vierergruppen, zwei Spalten, 22 px. Am Desktop links die Liste, rechts das Dokument. Seit 0.37.1 steht das Ablaufdatum in der zweiten Zeile, ab drei Monaten vorher in `--error`.
- Passkeys (0.38.0): „Mit Passkey anmelden“ ist ein Nebenknopf mit Schloss unter „Anmelden“ und erscheint erst, wenn es einen gibt. In Dialogen steht „Statt Passwort: Passkey benutzen“ unter dem Passwortfeld. Nach der Bestätigung ersetzt eine Meldung das Feld, ausgeführt wird erst mit dem Hauptknopf. Im geschlossenen Safe (0.38.1) ist „Mit Passkey öffnen“ der Hauptknopf, „Mit Safe-Passwort öffnen“ steht als Nebenknopf darunter.
- Drei zusätzliche Variablen: `--on-ok` (Haken), `--schleier` (hinter Dialogen), `--schatten`. Mit 0.8.1 dazu `--papier` (PDF-Seiten, immer weiß).

Technik für neue Ansichten:

- **Personenfarben:** `data-farbe` mit dem Schlüssel aus `members.color` setzt `--person` und `--person-text`.
- **Auswahlfelder** (`select`) beim Neuzeichnen nie neu bauen und nie per Programm fokussieren, sonst klappt das iPhone sie von selbst auf.
- **Symbole:** über `symbol()` in `public/app.js`, weil SVG `createElementNS` braucht.
- **Sicherheitsregel:** Die CSP sperrt `style="…"` im HTML und fremde Schriftserver. Markup aus Entwürfen deshalb nicht kopieren, sondern in Klassen übertragen.
- **Bezeichnung:** In der Oberfläche „Aufgaben“, in API, Tabellen und Links aus Benachrichtigungen weiter `todos`.

Alte Personenfarben wurden so umgestellt, unbekannte Werte zu `sand`:

| Alt | Neu | Alt | Neu |
|---|---|---|---|
| `#c8374a` Rot | `koralle` | `#2f7fc1` Blau | `himmel` |
| `#d9731a` Orange | `pfirsich` | `#4b4fb8` Indigo | `lavendel` |
| `#e0b020` Gelb | `sonne` | `#8e4bb0` Violett | `flieder` |
| `#3a8a4d` Grün | `minze` | `#d35a95` Rosa | `rose` |
| `#159a9c` Türkis | `petrol` | `#7a5a45` Braun | `sand` |
