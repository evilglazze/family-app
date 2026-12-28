'use strict';
// Liest eine SQLite-Datei aus dem Arbeitsspeicher und baut daraus eine Datenbank im Arbeitsspeicher. node:sqlite kann nur
// Dateien oeffnen, ein unverschluesseltes Backup soll beim Einrichten einer verschluesselten Instanz aber nie auf die Platte.
// Aufbau nach https://www.sqlite.org/fileformat2.html. Gelesen wird nur, was "VACUUM INTO" schreibt: UTF-8, ohne WAL.
const { DatabaseSync } = require('node:sqlite');

const MARKE = 'SQLite format 3\0';
const istSqlite = (b) => b.length >= 512 && b.subarray(0, 16).toString('latin1') === MARKE;
const kaputt = () => Object.assign(new Error('SQLite-Datei nicht lesbar'), { art: 'form' });

function varint(b, p) {
  let n = 0n;
  for (let i = 0; i < 8; i++) {
    n = (n << 7n) | BigInt(b[p + i] & 0x7f);
    if (!(b[p + i] & 0x80)) return [Number(n), p + i + 1];
  }
  return [Number(BigInt.asIntN(64, (n << 8n) | BigInt(b[p + 8]))), p + 9];
}
function wert(art, b, p) {
  if (art === 0) return [null, 0];
  if (art <= 4) { const l = art; return [b.readIntBE(p, l), l]; }
  if (art === 5) return [b.readIntBE(p, 6), 6];
  if (art === 6) { const n = b.readBigInt64BE(p); return [Number.isSafeInteger(Number(n)) ? Number(n) : n, 8]; }
  if (art === 7) return [b.readDoubleBE(p), 8];
  if (art === 8 || art === 9) return [art - 8, 0];
  if (art < 12) throw kaputt();
  const l = Math.floor((art - 12) / 2);
  if (p + l > b.length) throw kaputt();
  const teil = b.subarray(p, p + l);
  return [art % 2 ? teil.toString('utf8') : new Uint8Array(teil), l];
}
function satz(b) {
  let [kopf, p] = varint(b, 0);
  if (kopf > b.length) throw kaputt();
  const werte = [];
  let ab = kopf;
  while (p < kopf) {
    let art;
    [art, p] = varint(b, p);
    const [w, l] = wert(art, b, ab);
    werte.push(w);
    ab += l;
  }
  return werte;
}

function oeffneSqlite(datei) {
  if (!istSqlite(datei)) throw kaputt();
  try { return baue(datei); } catch (fehler) { throw fehler.art ? fehler : Object.assign(kaputt(), { cause: fehler }); }
}

function baue(datei) {
  const seite = datei.readUInt16BE(16) === 1 ? 65536 : datei.readUInt16BE(16);
  const nutzbar = seite - datei[20];
  if (seite < 512 || nutzbar < 480 || datei.length % seite || datei.readUInt32BE(56) !== 1) throw kaputt();
  const gesehen = new Set();
  // Jede Seite gehoert nur an eine Stelle. So endet das Lesen auch bei einer Datei, die im Kreis verweist.
  function hole(n) {
    if (n < 1 || n * seite > datei.length || gesehen.has(n)) throw kaputt();
    gesehen.add(n);
    return datei.subarray((n - 1) * seite, n * seite);
  }
  function inhalt(b, p, laenge) {
    const x = nutzbar - 35;
    if (laenge > datei.length) throw kaputt();
    if (laenge <= x) return b.subarray(p, p + laenge);
    const m = Math.floor((nutzbar - 12) * 32 / 255) - 23;
    const k = m + ((laenge - m) % (nutzbar - 4));
    const hier = k <= x ? k : m;
    const teile = [b.subarray(p, p + hier)];
    let rest = laenge - hier;
    for (let n = b.readUInt32BE(p + hier); rest > 0;) {
      const o = hole(n);
      const l = Math.min(rest, nutzbar - 4);
      teile.push(o.subarray(4, 4 + l));
      rest -= l;
      n = o.readUInt32BE(0);
    }
    return Buffer.concat(teile);
  }
  function* zeilen(n) {
    const b = hole(n);
    const a = n === 1 ? 100 : 0;
    const [art, zahl] = [b[a], b.readUInt16BE(a + 3)];
    if (art !== 0x0d && art !== 0x05) throw kaputt();
    const zeiger = a + (art === 0x05 ? 12 : 8);
    for (let i = 0; i < zahl; i++) {
      const p = b.readUInt16BE(zeiger + 2 * i);
      if (art === 0x05) { yield* zeilen(b.readUInt32BE(p)); continue; }
      const [laenge, q] = varint(b, p);
      const [nummer, r] = varint(b, q);
      yield [nummer, satz(inhalt(b, r, laenge))];
    }
    if (art === 0x05) yield* zeilen(b.readUInt32BE(a + 8));
  }

  const objekte = [...zeilen(1)].map(([, [typ, name, , wurzel, sql]]) => ({ typ, name, wurzel, sql }));
  if (objekte.some((o) => !['table', 'index'].includes(o.typ))) throw kaputt();
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = OFF; BEGIN');
  // "prepare" nimmt nur die erste Anweisung, angehaengtes laeuft nie mit.
  const lege = (o) => { if (!/^CREATE (TABLE|INDEX|UNIQUE INDEX) /i.test(o.sql) || /\bWITHOUT\s+ROWID\b/i.test(o.sql)) throw kaputt(); db.prepare(o.sql).run(); };
  const tabellen = objekte.filter((o) => o.typ === 'table');
  for (const o of tabellen) if (!o.name.startsWith('sqlite_')) lege(o);
  for (const o of tabellen) {
    if (o.name.startsWith('sqlite_') && o.name !== 'sqlite_sequence') throw kaputt();
    if (o.name === 'sqlite_sequence') db.exec('DELETE FROM sqlite_sequence');
    const spalten = db.prepare('SELECT name, type, pk FROM pragma_table_info(?)').all(o.name);
    // Eine Spalte "INTEGER PRIMARY KEY" steht nicht im Satz, sondern ist dessen Nummer.
    const eins = spalten.filter((s) => s.pk);
    const nummer = eins.length === 1 && eins[0].type.toUpperCase() === 'INTEGER' ? spalten.indexOf(eins[0]) : -1;
    const befehle = new Map();
    for (const [id, werte] of zeilen(o.wurzel)) {
      if (werte.length > spalten.length) throw kaputt();
      if (nummer >= 0) werte[nummer] = id;
      // Saetze aus der Zeit vor einer neuen Spalte sind kuerzer, dort gilt deren Standardwert.
      if (!befehle.has(werte.length)) befehle.set(werte.length, db.prepare(`INSERT INTO "${o.name.replaceAll('"', '""')}" (${spalten.slice(0, werte.length).map((s) => `"${s.name.replaceAll('"', '""')}"`).join(', ')}) VALUES (${werte.map(() => '?').join(', ')})`));
      befehle.get(werte.length).run(...werte);
    }
  }
  // Das Fuellen hat die Zaehler veraendert, es gelten die aus der Datei.
  const folge = tabellen.find((o) => o.name === 'sqlite_sequence');
  if (folge) {
    db.exec('DELETE FROM sqlite_sequence');
    gesehen.clear();
    const neu = db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)');
    for (const [, [name, seq]] of zeilen(folge.wurzel)) neu.run(name, seq);
  }
  for (const o of objekte) if (o.typ === 'index' && o.sql) lege(o);
  db.exec(`COMMIT; PRAGMA user_version = ${datei.readUInt32BE(60)}; PRAGMA foreign_keys = ON`);
  return db;
}

module.exports = { oeffneSqlite, istSqlite };
