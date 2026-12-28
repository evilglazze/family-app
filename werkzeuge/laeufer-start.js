'use strict';
// Startet den Laeufer einer Instanz mit eigenem Konto: node laeufer-start.js ORDNER_DER_INSTANZ
// Daneben muss package.json liegen: Node.js ab 24 sucht sonst weiter oben danach und bricht ab, weil das Konto dort nicht lesen darf.
// Liegt ausserhalb der Versionsordner, damit die geplante Aufgabe ueber alle Updates hinweg dieselbe bleibt.
const fs = require('node:fs');
const path = require('node:path');

const AB = [0, 47, 0]; // aeltere Versionen kennen den Laeufer nicht
const home = path.resolve(process.argv[2] || '');
const programme = path.join(path.dirname(home), 'programme');
const teile = (v) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : null);
const vergleiche = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const taugt = (v) => { const t = teile(v); return Boolean(t && vergleiche(t, AB) >= 0 && fs.existsSync(path.join(programme, v, 'server', 'laeufer.js'))); };

// Unter einer geplanten Aufgabe sieht niemand die Meldungen. Sie stehen deshalb im Protokoll der Instanz.
const protokoll = path.join(home, 'protokoll', 'laeufer.log');
const schreibe = (text) => { try { if (fs.existsSync(protokoll) && fs.statSync(protokoll).size > 200000) fs.renameSync(protokoll, `${protokoll}.alt`); fs.appendFileSync(protokoll, `${new Date().toISOString()} ${text}\n`); } catch { /* ohne Protokoll weiter */ } };
const laut = console.error;
console.error = (...x) => { schreibe(x.join(' ').trim()); laut(...x); };
process.on('uncaughtException', (fehler) => { console.error(fehler.stack || fehler); process.exit(1); });

function los() {
  let stand;
  // Nach dem Loeschen einer Instanz fehlt ihr Ordner. Holt sie jemand zurueck, geht es hier weiter.
  try { stand = JSON.parse(fs.readFileSync(path.join(home, 'laeufer.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return void setTimeout(los, 10000); }
  const v = taugt(stand.programm) ? stand.programm : fs.readdirSync(programme).filter(taugt).sort((a, b) => vergleiche(teile(a), teile(b))).at(-1);
  if (!v) { console.error('Keine passende Version der Family App gefunden.'); process.exit(1); }
  process.argv = [process.argv[0], path.join(programme, v, 'server', 'start.js'), '--laeufer', home];
  require(process.argv[1]);
}
los();
