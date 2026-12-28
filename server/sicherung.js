'use strict';
// Der Stand vor einem Update, im Ordner der Instanz unter vor-update. Mit eigenem Konto erledigt das der Laeufer selbst,
// damit die Verwaltung keinem Verweis folgt, den eine uebernommene Instanz dort hingelegt hat.
const fs = require('node:fs');
const path = require('node:path');

const VERSION = /^\d+\.\d+\.\d+$/;
const ordner = (home) => path.join(home, 'vor-update');
const weg = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 5 });
const entferne = (home) => weg(ordner(home));
function rueckweg(home) {
  try {
    const { version, zeit } = JSON.parse(fs.readFileSync(path.join(ordner(home), 'info.json'), 'utf8'));
    return VERSION.test(version) && Number.isFinite(zeit) ? { version, zeit } : null;
  } catch { return null; }
}
// Anhaenge aendern sich nie. Ein zweiter Verweis auf dieselbe Datei spart Platz und Zeit.
function kopiereDaten(von, nach) {
  fs.mkdirSync(nach, { recursive: true, mode: 0o700 });
  for (const e of fs.readdirSync(von, { withFileTypes: true })) {
    const [a, b] = [path.join(von, e.name), path.join(nach, e.name)];
    if (e.isDirectory()) { kopiereDaten(a, b); continue; }
    if (path.basename(von) === 'anhaenge') try { fs.linkSync(a, b); continue; } catch { /* anderes Dateisystem */ }
    fs.copyFileSync(a, b);
  }
}
function lege(home, version) {
  try {
    entferne(home);
    if (fs.existsSync(path.join(home, 'data'))) kopiereDaten(path.join(home, 'data'), path.join(ordner(home), 'data'));
    else fs.mkdirSync(path.join(ordner(home), 'data'), { recursive: true });
    // Erst mit dieser Datei gilt die Sicherung.
    fs.writeFileSync(path.join(ordner(home), 'info.json'), JSON.stringify({ version, zeit: Date.now() }));
  } catch (fehler) { entferne(home); throw fehler; }
}
// Tauscht die Daten zurueck. "merke" haelt die alte Version fest, bevor die Sicherung verschwindet.
function stelleZurueck(home, merke) {
  const alt = rueckweg(home);
  if (!alt) throw new Error('Es gibt keine Sicherung.');
  const data = path.join(home, 'data');
  const beiseite = path.join(home, 'data-verworfen');
  weg(beiseite);
  fs.renameSync(data, beiseite);
  fs.renameSync(path.join(ordner(home), 'data'), data);
  merke(alt.version);
  weg(beiseite);
  entferne(home);
  return alt.version;
}

module.exports = { rueckweg, lege, stelleZurueck, entferne };
