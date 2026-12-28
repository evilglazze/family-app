'use strict';
// Spielt ein Backup zurueck. Der bisherige Stand wird vorher nach sicherung/ kopiert.
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline/promises');
const { DatabaseSync } = require('node:sqlite');
const { ladeConfig, anzeigeFehler } = require('./config.js');
const { lies, ordnerVon } = require('./backup.js');
const { MIGRATIONEN } = require('./db.js');
const { liesKopf } = require('./tresor.js');

const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const zeit = (ms) => new Date(ms).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const lauscht = (port) => new Promise((ok) => {
  const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); });
  s.on('error', () => ok(false));
});

// Haelt die App ueber den Waechter an. Liefert true, wenn sie danach wieder starten soll.
async function halteAn({ home, port }) {
  if (!await lauscht(port)) return false;
  const befehl = path.join(home, 'steuerung', 'befehl.txt');
  console.log('Die App wird angehalten ...');
  try { fs.writeFileSync(befehl, 'stopp'); } catch { /* unten gemeldet */ }
  for (let i = 0; i < 30; i++) {
    await warte(1000);
    if (!await lauscht(port)) { await warte(500); return true; }
  }
  fs.rmSync(befehl, { force: true });
  throw anzeigeFehler('Die App laesst sich nicht anhalten. Bitte zuerst von Hand beenden.');
}

async function wiederherstellen(argumente) {
  const config = await ladeConfig();
  const { home } = config;
  const alle = lies(home);
  if (!alle.length) throw anzeigeFehler(`Kein Backup gefunden in ${ordnerVon(home)}`);
  let wahl = alle.find((b) => b.name === argumente[1]);
  if (argumente[1] && !wahl) throw anzeigeFehler(`Dieses Backup gibt es nicht: ${argumente[1]}`);
  if (!wahl || argumente[2] !== '--ja') {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (!wahl) {
        console.log('\nVorhandene Backups:\n');
        alle.forEach((b, i) => console.log(`  ${i + 1}  ${zeit(b.erstellt)}  ${{ manuell: '(von Hand erstellt)', 'vor-aufraeumen': '(vor dem Aufraeumen)', 'vor-wiederherstellung': '(vor dem letzten Zurueckspielen)' }[b.name] || ''}`));
        wahl = alle[Number(await rl.question('\nNummer (leer = abbrechen): ')) - 1];
        if (!wahl) return console.log('Abgebrochen, es wurde nichts geaendert.');
      }
      console.log(`\nZurueck auf den Stand vom ${zeit(wahl.erstellt)}. Alles, was danach eingetragen wurde, geht verloren.`);
      if ((await rl.question('Zum Bestaetigen JA eingeben: ')).trim().toUpperCase() !== 'JA') return console.log('Abgebrochen, es wurde nichts geaendert.');
    } finally { rl.close(); }
  }

  // Alles pruefen, bevor irgendetwas veraendert wird.
  // Ein verschluesseltes Backup laesst sich hier nur aeusserlich pruefen, den Inhalt prueft die App beim Aufschliessen.
  const zu = fs.existsSync(path.join(ordnerVon(home), wahl.name, 'stand.bin'));
  const ZU = ['stand.bin', 'schluessel.json'];
  const quelle = path.join(ordnerVon(home), wahl.name, zu ? 'stand.bin' : 'family.db');
  if (zu !== config.encrypted) throw anzeigeFehler(zu ? 'Dieses Backup ist verschluesselt. Dafuer muss in config.json "encrypted": true stehen.' : 'Dieses Backup ist nicht verschluesselt und passt nicht zu dieser Instanz.');
  if (zu) {
    const kopf = liesKopf(fs.readFileSync(quelle));
    if (!kopf || !fs.existsSync(path.join(ordnerVon(home), wahl.name, 'schluessel.json'))) throw anzeigeFehler('Dieses Backup ist beschaedigt. Bitte ein anderes waehlen.');
    if (kopf.db > MIGRATIONEN.length) throw anzeigeFehler('Dieses Backup stammt aus einer neueren Version der App.');
  }
  const probe = zu ? null : new DatabaseSync(quelle, { readOnly: true });
  if (probe) try {
    probe.exec('PRAGMA trusted_schema = OFF');
    if (probe.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw anzeigeFehler('Dieses Backup ist beschaedigt. Bitte ein anderes waehlen.');
    if (probe.prepare('PRAGMA user_version').get().user_version > MIGRATIONEN.length) throw anzeigeFehler('Dieses Backup stammt aus einer neueren Version der App.');
  } finally { probe.close(); }

  const liefVorher = await halteAn(config);
  const data = path.join(home, 'data');
  const stempel = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const bisher = path.join(home, 'sicherung', `${stempel}-vor-wiederherstellung`);
  if (fs.existsSync(data)) fs.cpSync(data, path.join(bisher, 'data'), { recursive: true });
  // Der Ordner data bleibt bestehen, damit seine Zugriffsrechte erhalten bleiben.
  fs.mkdirSync(path.join(data, 'anhaenge'), { recursive: true, mode: 0o700 });
  if (zu) {
    for (const d of fs.readdirSync(data)) if (/^aenderungen-\d+\.bin$|^vorrat\.json$/.test(d)) fs.rmSync(path.join(data, d));
    for (const d of ZU) fs.copyFileSync(path.join(ordnerVon(home), wahl.name, d), path.join(data, d));
  } else {
    for (const endung of ['-wal', '-shm']) fs.rmSync(path.join(data, `family.db${endung}`), { force: true });
    fs.copyFileSync(quelle, path.join(data, 'family.db'));
  }
  let fehlend = 0;
  for (const f of wahl.anhaenge) {
    const ziel = path.join(data, 'anhaenge', f);
    if (fs.existsSync(ziel)) continue;
    try { fs.copyFileSync(path.join(ordnerVon(home), 'anhaenge', f), ziel); } catch { fehlend++; }
  }
  console.log('\nFertig. Das Backup ist zurueckgespielt.');
  if (fehlend) console.log(`Achtung: ${fehlend} Anhaenge fehlen im Backup.`);
  console.log(`Der bisherige Stand liegt in ${bisher}`);
  if (zu) console.log('Danach gelten die Passwoerter und der Notfallcode aus dem Backup.');
  if (liefVorher) { fs.writeFileSync(path.join(home, 'steuerung', 'befehl.txt'), 'start'); console.log('Die App startet wieder.'); }
  else console.log('Die App lief nicht und muss noch gestartet werden.');
}

module.exports = { wiederherstellen };
