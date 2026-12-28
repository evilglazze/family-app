'use strict';
// Wie ein Stand der Datenbank als Datei aussieht: gewoehnlich als SQLite-Datei, bei verschluesselten Instanzen als Chiffrat.
// Backup und Zurueckspielen benutzen nur diese Schnittstelle. Bei verschluesselten Instanzen beruehrt kein Klartext die Platte.
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { ApiFehler } = require('./pruefe.js');
const { oeffneStand, packeStand, liesKopf, imSpeicher, MEHR } = require('./tresor.js');

function formVon(db) {
  if (db.tresor) {
    const lies = (datei) => {
      try { return oeffneStand(fs.readFileSync(datei), db.tresor.schluessel); } catch (fehler) {
        if (fehler.art === 'form') throw new ApiFehler(422, 'Dieses Backup ist nicht verschlüsselt und passt nicht zu dieser App.');
        if (fehler.art === 'schluessel') throw new ApiFehler(422, 'Dieses Backup ist beschädigt oder gehört zu einer anderen Familie.');
        throw fehler;
      }
    };
    return {
      name: 'stand.bin', weitere: ['schluessel.json'], mehr: MEHR,
      schreibe: (ziel) => fs.writeFileSync(ziel, db.tresor.stand(), { mode: 0o600 }),
      oeffne: (datei) => imSpeicher(lies(datei)),
      sichere: (q, datei) => fs.writeFileSync(datei, packeStand(q, db.tresor.schluessel, { instanz: db.tresor.instanz, nummer: 0, zeit: Date.now() }), { mode: 0o600 }),
      haengeAn: (datei) => db.tresor.haengeAn(lies(datei)),
    };
  }
  return {
    name: 'family.db', weitere: [], mehr: 0,
    schreibe: (ziel) => db.prepare('VACUUM INTO ?').run(ziel),
    oeffne(datei, x = {}) {
      const f = fs.openSync(datei, 'r');
      const anfang = Buffer.alloc(1100);
      let n;
      try { n = fs.readSync(f, anfang, 0, 1100, 0); } finally { fs.closeSync(f); }
      if (liesKopf(anfang.subarray(0, n))) throw new ApiFehler(422, 'Dieses Backup stammt aus einer verschlüsselten Instanz und lässt sich hier nicht einspielen.');
      const q = new DatabaseSync(datei, x);
      q.exec('PRAGMA trusted_schema = OFF');
      return q;
    },
    sichere() {},
    haengeAn: (datei) => db.prepare('ATTACH DATABASE ? AS quelle').run(datei),
  };
}
module.exports = { formVon };
