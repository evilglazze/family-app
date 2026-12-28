'use strict';
// Wiederherstellen und Passwort-Notfall gelten fuer die eigene App im App-Ordner. Ist sie in die Verwaltung umgezogen
// oder gibt es nur dort Instanzen, waehlt man hier eine aus. FAMILY_HOME muss stehen, bevor config.js geladen wird.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');

async function mitInstanz(argumente) {
  const wurzel = path.join(__dirname, '..');
  const ordner = process.env.FAMILY_INSTANZEN || path.join(wurzel, 'instanzen');
  let v = null;
  try { v = JSON.parse(fs.readFileSync(path.join(ordner, 'verwaltung.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { /* keine Verwaltung */ }
  if (!process.env.FAMILY_HOME && v?.instanzen?.length && (v.uebernommen || !fs.existsSync(path.join(wurzel, 'config.json')))) {
    console.log('\nWelche Instanz?\n');
    v.instanzen.forEach((i, n) => console.log(`  ${n + 1}  ${i.name} (${i.url})`));
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const wahl = v.instanzen[Number(await rl.question('\nNummer (leer = abbrechen): ')) - 1];
    rl.close();
    if (!wahl) return console.log('Abgebrochen, es wurde nichts geaendert.');
    process.env.FAMILY_HOME = path.join(ordner, wahl.id);
  }
  return argumente[0] === '--passwort' ? require('./main.js').main(argumente) : require('./wiederherstellen.js').wiederherstellen(argumente);
}

module.exports = { mitInstanz };
