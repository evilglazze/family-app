'use strict';
// Der Waechter der eigenen App. Mehrere Instanzen betreut stattdessen verwaltung.js.
const fs = require('node:fs');
const path = require('node:path');
const { ladeConfig } = require('./config.js');
const { neuerBetreuer, PORT_BELEGT } = require('./betreuer.js');

// Ist die eigene App in die Verwaltung umgezogen, darf der alte Autostart sie nicht ein zweites Mal starten.
function umgezogen() {
  if (process.env.FAMILY_HOME) return false;
  try { return Boolean(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'instanzen', 'verwaltung.json'), 'utf8').replace(/^\uFEFF/, '')).uebernommen); } catch { return false; }
}

async function waechter() {
  if (umgezogen()) return console.log('\nDiese App laeuft jetzt in der Verwaltung der Instanzen. Zum Oeffnen verwaltung-windows.cmd starten.');
  const { home } = await ladeConfig();
  // Laeuft schon eine andere Instanz, ist ein zweiter Waechter ueberfluessig.
  const b = neuerBetreuer({ home, laut: true, beiBelegt: () => process.exit(1) });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => b.beende().then(() => process.exit(0)));
  b.starte();
}

module.exports = { waechter, PORT_BELEGT };
