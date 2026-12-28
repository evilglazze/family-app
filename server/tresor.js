'use strict';
// Verschluesselte Instanz ("encrypted": true in config.json). Die Datenbank lebt nur im Arbeitsspeicher.
// Auf der Platte liegen data/stand.bin (ganzer Stand) und data/aenderungen-N.bin (alles seitdem), beides mit
// AES-256-GCM verschluesselt. Den Schluessel gibt es auf der Platte nur verpackt, in data/schluessel.json.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const scrypt = promisify(crypto.scrypt);

const MARKE = 'FAMILYAPP-TRESOR';
const MEHR = 28; // Zufallswert und Pruefsumme je verschluesselter Datei
const SCRYPT = { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const AENDERUNGEN_MAX = 2000;
const CODE_ZEICHEN = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // ohne 0, 1, I, L, O und U
const CODE_LAENGE = 32;

// ---------- Verschluesseln ----------
// "zweck" ist mit abgesichert: Ein Teil laesst sich nicht unbemerkt an die Stelle eines anderen setzen.
function verschluessle(schluessel, inhalt, zweck) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', schluessel, iv);
  c.setAAD(Buffer.from(zweck));
  return Buffer.concat([iv, c.update(inhalt), c.final(), c.getAuthTag()]);
}
function entschluessle(schluessel, daten, zweck) {
  if (daten.length < MEHR) throw new Error('unvollstaendig');
  const d = crypto.createDecipheriv('aes-256-gcm', schluessel, daten.subarray(0, 12), { authTagLength: 16 });
  d.setAAD(Buffer.from(zweck));
  d.setAuthTag(daten.subarray(daten.length - 16));
  return Buffer.concat([d.update(daten.subarray(12, daten.length - 16)), d.final()]);
}

// ---------- Verpackte Schluessel ----------
const ausZufall = (geheim, art) => Buffer.from(crypto.hkdfSync('sha256', geheim, Buffer.alloc(0), `family-app:${art}`, 32));
const ausPasswort = (passwort, salz) => scrypt(passwort.normalize('NFKC'), salz, 32, SCRYPT);
// Kennung eines Geraets. Aus ihr laesst sich weder die Anmeldung noch der Schluessel berechnen.
const kennung = (token) => crypto.createHash('sha256').update(`family-app:kennung:${token}`).digest('hex');
const packe = (kek, schluessel, art) => verschluessle(kek, schluessel, `schluessel:${art}`).toString('base64');
function packeAus(kek, daten, art) { try { return entschluessle(kek, Buffer.from(daten, 'base64'), `schluessel:${art}`); } catch { return null; } }

const mitGeraet = (paket, token) => { const e = paket.geraete.find((x) => x.id === kennung(token)); return e ? packeAus(ausZufall(token, 'geraet'), e.data, 'geraet') : null; };
async function mitPasswort(paket, passwort) {
  for (const e of paket.passwoerter) { const s = packeAus(await ausPasswort(passwort, Buffer.from(e.salt, 'base64')), e.data, 'passwort'); if (s) return s; }
  return null;
}
const leseCode = (text) => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 100);
const mitNotfallcode = (paket, code) => (paket.notfall ? packeAus(ausZufall(leseCode(code), 'notfall'), paket.notfall, 'notfall') : null);
function neuerCode() {
  let code = '';
  while (code.length < CODE_LAENGE) code += CODE_ZEICHEN[crypto.randomInt(CODE_ZEICHEN.length)];
  return code;
}

// ---------- Dateien ----------
const orte = (home) => { const data = path.join(home, 'data'); return { data, stand: path.join(data, 'stand.bin'), schluessel: path.join(data, 'schluessel.json'), aenderungen: (n) => path.join(data, `aenderungen-${n}.bin`) }; };
// Unter der Beschraenkung auf den eigenen Ordner (schutz.js) sperrt Node.js "fsync". Dann wartet stattdessen jedes Schreiben,
// bis die Daten auf der Platte sind. Unter Windows nennt Node.js den Schalter nicht, libuv kennt ihn (UV_FS_O_DSYNC).
const DURCH = process.platform === 'win32' ? 0x04000000 : fs.constants.O_DSYNC ?? fs.constants.O_SYNC;
const { O_WRONLY, O_CREAT, O_TRUNC } = fs.constants;
const oeffneSicher = (datei) => fs.openSync(datei, process.permission ? O_WRONLY | O_CREAT | O_TRUNC | DURCH : 'w', 0o600);
const aufPlatte = (f) => { if (!process.permission) fs.fsyncSync(f); };
// Entweder die alte oder die neue Fassung, nie eine halbe.
function schreibeSicher(datei, inhalt) {
  const neu = `${datei}.neu`;
  const f = oeffneSicher(neu);
  try { fs.writeSync(f, inhalt); aufPlatte(f); } finally { fs.closeSync(f); }
  fs.renameSync(neu, datei);
}
const lesePaket = (home) => { try { return JSON.parse(fs.readFileSync(orte(home).schluessel, 'utf8')); } catch (fehler) { if (fehler.code === 'ENOENT') return null; throw fehler; } };

// Ganzer Stand: eine Kopfzeile zum Lesen, dahinter alles verschluesselt.
// Alles aus einer Datenbank als einfache Werte.
function standVon(db) {
  const objekte = db.prepare("SELECT type, name, sql FROM main.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY type DESC, rowid").all();
  const daten = {};
  for (const { name } of objekte.filter((o) => o.type === 'table')) {
    const zeilen = db.prepare(`SELECT * FROM main."${name}"`).all();
    if (zeilen.length) { const spalten = Object.keys(zeilen[0]); daten[name] = [spalten, zeilen.map((z) => spalten.map((s) => z[s]))]; }
  }
  return { version: db.prepare('PRAGMA main.user_version').get().user_version, objekte: objekte.map((o) => o.sql), daten, folge: leseFolge(db) };
}
function packeStand(db, schluessel, kopf) {
  const inhalt = standVon(db);
  const zeile = `${MARKE} ${JSON.stringify({ ...kopf, db: inhalt.version })}\n`;
  return Buffer.concat([Buffer.from(zeile), verschluessle(schluessel, zlib.deflateSync(JSON.stringify(inhalt), { level: 1 }), zeile)]);
}
function liesKopf(datei) {
  const ende = datei.indexOf(10);
  if (ende < 0 || ende > 1000 || datei.subarray(0, MARKE.length).toString('latin1') !== MARKE) return null;
  const zeile = datei.subarray(0, ende + 1).toString('utf8');
  try { return { zeile, ...JSON.parse(zeile.slice(MARKE.length)) }; } catch { return null; }
}
// Aus einem Backup, das von irgendwo kommt, wird hoechstens so viel entpackt. Der eigene Stand hat keine Grenze, sonst sperrte sie die Familie aus.
const ENTPACKT_MAX = 500 * 1024 * 1024;
function oeffneStand(datei, schluessel, maximum = ENTPACKT_MAX) {
  const kopf = liesKopf(datei);
  if (!kopf) throw Object.assign(new Error('kein verschluesselter Stand'), { art: 'form' });
  let roh;
  try { roh = entschluessle(schluessel, datei.subarray(Buffer.byteLength(kopf.zeile)), kopf.zeile); } catch { throw Object.assign(new Error('Stand laesst sich nicht entschluesseln'), { art: 'schluessel' }); }
  try { roh = zlib.inflateSync(roh, maximum ? { maxOutputLength: maximum } : {}); } catch { throw Object.assign(new Error('Stand laesst sich nicht entpacken'), { art: 'schluessel' }); }
  return { kopf, ...JSON.parse(roh) };
}
const leseFolge = (db) => db.prepare('SELECT name, seq FROM main.sqlite_sequence ORDER BY name').all().map((z) => [z.name, z.seq]);
function setzeFolge(db, folge, wo = 'main') {
  db.exec(`DELETE FROM ${wo}.sqlite_sequence`);
  const neu = db.prepare(`INSERT INTO ${wo}.sqlite_sequence (name, seq) VALUES (?, ?)`);
  for (const [name, seq] of folge) neu.run(name, seq);
}
// "wo" ist main oder eine angehaengte, leere Datenbank.
function fuelle(db, stand, wo = 'main') {
  if (wo === 'main') db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    // Ein Backup kann von irgendwo kommen: nur Tabellen und Indizes, und "prepare" fuehrt nie mehr als eine Anweisung aus.
    if (!stand.objekte.every((sql) => /^CREATE (?:TABLE|INDEX|UNIQUE INDEX) /i.test(sql)) || !Object.entries(stand.daten).every(([name, [spalten]]) => [name, ...spalten].every((n) => /^\w+$/.test(n)))) throw new Error('Fremder Aufbau');
    for (const sql of stand.objekte) db.prepare(sql.replace(/^(CREATE (?:UNIQUE )?(?:TABLE|INDEX)) /i, `$1 ${wo}.`)).run();
    for (const [name, [spalten, zeilen]] of Object.entries(stand.daten)) {
      const s = db.prepare(`INSERT INTO ${wo}."${name}" (${spalten.map((x) => `"${x}"`).join(', ')}) VALUES (${spalten.map(() => '?').join(', ')})`);
      for (const z of zeilen) s.run(...z);
    }
    setzeFolge(db, stand.folge, wo);
    db.exec(`PRAGMA ${wo}.user_version = ${Number(stand.version)}`);
    db.exec('COMMIT');
  } catch (fehler) { db.exec('ROLLBACK'); throw fehler; }
}
function imSpeicher(stand) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA trusted_schema = OFF; PRAGMA temp_store = MEMORY'); // sonst legt SQLite grosse Zwischenergebnisse im Klartext auf die Platte
  if (stand) fuelle(db, stand);
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

// Haengt einen gelesenen Stand als "quelle" an, nur im Speicher.
function haengeStandAn(db, stand) {
  if (db.tresor) return db.tresor.haengeAn(stand);
  db.exec("ATTACH DATABASE ':memory:' AS quelle");
  try { fuelle(db, stand, 'quelle'); } catch (fehler) { db.exec('DETACH DATABASE quelle'); throw fehler; }
}

// Verhaelt sich wie DatabaseSync, schreibt aber nach jeder abgeschlossenen Aenderung ein verschluesseltes Protokoll.
class TresorDb {
  #db; #schluessel; #ort; #instanz; #nummer = 0; #n = 0; #protokoll = null; #laenge = 0; #sitzung = null; #inArbeit = false; #folge = ''; #paket = ''; #aktiv = false; #hoerer = [];

  constructor(home, schluessel, instanz) {
    this.#schluessel = schluessel;
    this.#ort = orte(home);
    this.#instanz = instanz;
    fs.mkdirSync(path.join(this.#ort.data, 'anhaenge'), { recursive: true, mode: 0o700 });
    if (fs.existsSync(this.#ort.stand)) this.#lade();
    else this.#db = imSpeicher(null);
  }

  #lade() {
    const stand = oeffneStand(fs.readFileSync(this.#ort.stand), this.#schluessel, 0);
    this.#instanz = stand.kopf.instanz;
    this.#nummer = stand.kopf.nummer;
    const db = imSpeicher(stand);
    db.exec('PRAGMA foreign_keys = OFF');
    let datei = Buffer.alloc(0);
    try { datei = fs.readFileSync(this.#ort.aenderungen(this.#nummer)); } catch (fehler) { if (fehler.code !== 'ENOENT') throw fehler; }
    let p = 0;
    for (let n = 0; p < datei.length; n++) {
      const l = p + 4 <= datei.length ? datei.readUInt32BE(p) : Infinity;
      const ende = p + 4 + l;
      let teil = null;
      if (ende <= datei.length) try { teil = entschluessle(this.#schluessel, datei.subarray(p + 4, ende), `aenderung:${this.#nummer}:${n}`); } catch { /* unten */ }
      if (!teil) {
        // Beim Schreiben ist der Strom ausgefallen: Der letzte, nie bestaetigte Eintrag entfaellt. Mittendrin waere es ein Schaden.
        if (ende < datei.length) throw new Error('Das Aenderungsprotokoll ist beschaedigt. Bitte ein Backup zurueckspielen.');
        console.log('[Tresor] Letzte, unvollstaendige Aenderung verworfen');
        break;
      }
      const c = teil.readUInt32BE(0);
      if (c && !db.applyChangeset(teil.subarray(4, 4 + c))) throw new Error('Das Aenderungsprotokoll passt nicht zum Stand.');
      if (teil.length > 4 + c) setzeFolge(db, JSON.parse(teil.subarray(4 + c).toString('utf8')));
      p = ende;
    }
    db.exec('PRAGMA foreign_keys = ON');
    this.#db = db;
  }

  // Nach den Migrationen: ab jetzt wird mitgeschrieben.
  beginne() {
    const ohne = this.#db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND NOT EXISTS (SELECT 1 FROM pragma_table_info(sqlite_master.name) WHERE pk > 0)").all();
    if (ohne.length) throw new Error(`Tabelle ohne Primaerschluessel: ${ohne.map((t) => t.name).join(', ')}`); // Aenderungen daran wuerden fehlen
    this.#neueSitzung();
    this.#folge = JSON.stringify(leseFolge(this.#db));
    if (fs.existsSync(this.#ort.stand)) { this.#aktiv = true; this.#schreibeStand(); this.#schreibePaket(); }
  }
  #neueSitzung() { this.#sitzung?.close(); this.#sitzung = this.#db.createSession(); }

  #schreibeStand() {
    const nummer = this.#nummer + 1;
    schreibeSicher(this.#ort.stand, this.stand(nummer));
    if (this.#protokoll !== null) fs.closeSync(this.#protokoll);
    this.#protokoll = null;
    for (const d of fs.readdirSync(this.#ort.data)) if (/^aenderungen-\d+\.bin$/.test(d)) fs.rmSync(path.join(this.#ort.data, d), { force: true });
    this.#nummer = nummer;
    this.#n = this.#laenge = 0;
    this.#neueSitzung();
  }
  stand(nummer = 0) { return packeStand(this.#db, this.#schluessel, { instanz: this.#instanz, nummer, zeit: Date.now() }); }

  // Wer aufschliessen kann, steht in der Datenbank. Die Datei daneben ist nur ein Abzug davon ohne Namen.
  #schreibePaket() {
    const alle = (sql) => this.#db.prepare(sql).all().map((z) => JSON.parse(z.key_wrap));
    const paket = JSON.stringify({ version: 1, instanz: this.#instanz, passwoerter: alle('SELECT key_wrap FROM members WHERE key_wrap IS NOT NULL AND password IS NOT NULL'),
      geraete: alle('SELECT key_wrap FROM sessions WHERE key_wrap IS NOT NULL UNION ALL SELECT key_wrap FROM boards WHERE key_wrap IS NOT NULL AND token_hash IS NOT NULL'),
      notfall: this.#db.prepare("SELECT wert FROM meta WHERE schluessel = 'schluessel_notfall'").get()?.wert ?? null });
    if (paket === this.#paket) return;
    schreibeSicher(this.#ort.schluessel, paket);
    this.#paket = paket;
  }

  #gespeichert() {
    if (!this.#sitzung) return;
    if (!this.#aktiv) {
      // Vor der Einrichtung gibt es noch niemanden, der aufschliessen koennte. Bis dahin bleibt alles im Speicher.
      if (!this.#db.prepare("SELECT 1 FROM meta WHERE schluessel = 'schluessel_notfall'").get()) return;
      this.#schreibeStand();
      this.#aktiv = true;
      this.#schreibePaket();
    } else {
      const c = Buffer.from(this.#sitzung.changeset());
      const folge = JSON.stringify(leseFolge(this.#db));
      if (!c.length && folge === this.#folge) return;
      const l = Buffer.alloc(4);
      l.writeUInt32BE(c.length);
      const teil = verschluessle(this.#schluessel, Buffer.concat([l, c, Buffer.from(folge === this.#folge ? '' : folge)]), `aenderung:${this.#nummer}:${this.#n}`);
      const vorn = Buffer.alloc(4);
      vorn.writeUInt32BE(teil.length);
      this.#protokoll ??= oeffneSicher(this.#ort.aenderungen(this.#nummer));
      try {
        fs.writeSync(this.#protokoll, Buffer.concat([vorn, teil]), 0, teil.length + 4, this.#laenge);
        aufPlatte(this.#protokoll);
      } catch (fehler) {
        // Die Aenderung bleibt in der Sitzung und geht mit der naechsten auf die Platte.
        try { fs.ftruncateSync(this.#protokoll, this.#laenge); } catch { /* Platte weg */ }
        throw fehler;
      }
      this.#laenge += teil.length + 4;
      this.#n++;
      this.#folge = folge;
      this.#neueSitzung();
      this.#schreibePaket();
      if (this.#n >= AENDERUNGEN_MAX) this.#schreibeStand();
    }
    for (const h of this.#hoerer) h();
  }
  beiAenderung(h) { this.#hoerer.push(h); }
  get aktiv() { return this.#aktiv; }
  get schluessel() { return this.#schluessel; }
  get instanz() { return this.#instanz; }

  exec(sql) {
    this.#db.exec(sql);
    if (/^\s*BEGIN\b/i.test(sql)) this.#inArbeit = true;
    else if (/^\s*(COMMIT|ROLLBACK)\b/i.test(sql)) { this.#inArbeit = false; if (/^\s*COMMIT/i.test(sql)) this.#nachAbschluss(); } else if (!this.#inArbeit) this.#gespeichert();
  }
  // Die Transaktion ist hier schon abgeschlossen. Ein Schreibfehler darf kein ROLLBACK mehr ausloesen.
  #nachAbschluss() { try { this.#gespeichert(); } catch (fehler) { fehler.abgeschlossen = true; throw fehler; } }
  prepare(sql) {
    const s = this.#db.prepare(sql);
    return { get: (...w) => s.get(...w), all: (...w) => s.all(...w), run: (...w) => { const r = s.run(...w); if (!this.#inArbeit) this.#gespeichert(); return r; } };
  }
  // Haengt einen entschluesselten Stand als "quelle" an, nur im Speicher.
  haengeAn(stand) { this.#db.exec("ATTACH DATABASE ':memory:' AS quelle"); fuelle(this.#db, stand, 'quelle'); }
  close() {
    if (this.#aktiv) { this.#schreibeStand(); this.#schreibePaket(); }
    this.#sitzung?.close();
    this.#sitzung = null;
    this.#db.close();
  }

  // ---------- Verpacken fuer Personen und Geraete, als Text fuer die Spalte key_wrap ----------
  async fuerPasswort(passwort) { const salz = crypto.randomBytes(16); return JSON.stringify({ salt: salz.toString('base64'), data: packe(await ausPasswort(passwort, salz), this.#schluessel, 'passwort') }); }
  fuerGeraet(token) { return JSON.stringify({ id: kennung(token), data: packe(ausZufall(token, 'geraet'), this.#schluessel, 'geraet') }); }
  // Setzt einen neuen Notfallcode, der bisherige gilt nicht mehr.
  neuerNotfallcode() {
    const code = neuerCode();
    this.prepare("INSERT INTO meta (schluessel, wert) VALUES ('schluessel_notfall', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(packe(ausZufall(code, 'notfall'), this.#schluessel, 'notfall'));
    return code;
  }
  pruefeNotfallcode(code) { return mitNotfallcode({ notfall: this.#db.prepare("SELECT wert FROM meta WHERE schluessel = 'schluessel_notfall'").get()?.wert }, code)?.equals(this.#schluessel) ?? false; }

  verschluessle(inhalt, zweck) { return verschluessle(this.#schluessel, inhalt, zweck); }
  entschluessle(daten, zweck) { return entschluessle(this.#schluessel, daten, zweck); }
}

function oeffneTresor(home, schluessel, instanz, migriere) {
  const db = new TresorDb(home, schluessel, instanz);
  db.tresor = db;
  migriere(db);
  db.beginne();
  return db;
}

module.exports = { standVon, haengeStandAn, oeffneTresor, lesePaket, mitGeraet, mitPasswort, mitNotfallcode, packeStand, oeffneStand, liesKopf, imSpeicher, orte, schreibeSicher, verschluessle, entschluessle, MEHR };
