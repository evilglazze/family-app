'use strict';
// Eine neue Instanz aus einem Backup einrichten, mit echten Servern.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { oeffneSqlite } = require('../server/sqlitelesen.js');
const { MIGRATIONEN, migriere } = require('../server/db.js');
const { schutzArgumente } = require('../server/schutz.js');
const { standVon, imSpeicher } = require('../server/tresor.js');

const APP = path.join(__dirname, '..');
const P0 = process.env.TRESOR ? 18152 : 18148; // vier Ports je Lauf
const PW = 'mamas-geheimwort'; const PWL = 'lenas-geheimwort';
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1500 * 1024, 7)]); // groesser als ein Stueck
const ordner = (t) => { const o = fs.mkdtempSync(path.join(os.tmpdir(), 'einrichten-')); t.after(() => fs.rmSync(o, { recursive: true, force: true })); return o; };
const alleDateien = (o) => fs.readdirSync(o, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name));

test('SQLite lesen: jede Version, grosse Werte, viele Zeilen, alle Zahlen, Kaputtes', (t) => {
  const o = ordner(t);
  const datei = (n, f, vorher = '') => { const p = path.join(o, n); const d = new DatabaseSync(p); d.exec(vorher); f(d); d.exec(`VACUUM INTO '${p}.neu'`); d.close(); return `${p}.neu`; };
  const gleich = (p) => { const [a, b] = [new DatabaseSync(p), oeffneSqlite(fs.readFileSync(p))]; try { assert.deepEqual(standVon(b), standVon(a)); return b; } finally { a.close(); } };
  for (const [i, groesse] of [512, 1024, 4096, 65536].entries()) {
    gleich(datei(`g${i}`, (d) => {
      d.exec('CREATE TABLE a (id INTEGER PRIMARY KEY AUTOINCREMENT, t TEXT, n, r REAL); CREATE TABLE "b c" (k TEXT PRIMARY KEY, x BLOB); CREATE UNIQUE INDEX i ON a (t) WHERE t IS NOT NULL; CREATE TABLE leer (y)'.replace('"b c"', 'bc'));
      const s = d.prepare('INSERT INTO a (t, n, r) VALUES (?, ?, ?)');
      const zahlen = [0, 1, -1, 127, -128, 32767, -32768, 8388607, -8388608, 2147483647, -2147483648, 140737488355327, -140737488355328, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 1.5, -0.1, null];
      d.exec('BEGIN');
      for (let n = 0; n < 1200; n++) s.run(`Zeile ${n} äöü 🎉 ${'x'.repeat(n % 50 === 0 ? n * 20 : n % 90)}`, zahlen[n % zahlen.length], n / 3);
      d.exec('DELETE FROM a WHERE id % 7 = 0; COMMIT');
      d.prepare('INSERT INTO bc VALUES (?, ?)').run('blob', new Uint8Array(100000).fill(3));
    }, `PRAGMA page_size = ${groesse};`)).close();
  }
  // Staende aller bisherigen Versionen, mit Spalten, die spaeter dazukamen
  for (let v = 1; v <= MIGRATIONEN.length; v++) {
    const b = gleich(datei(`v${v}`, (d) => {
      for (let i = 0; i < v; i++) { d.exec(MIGRATIONEN[i]); if (i === 0) d.exec("INSERT INTO members (name, color, role, username, password, created_at) VALUES ('Mama', 'sand', 'admin', 'mama', 'x', 1)"); }
      d.exec(`PRAGMA user_version = ${v}`);
    }));
    migriere(b);
    assert.equal(b.prepare('SELECT name FROM members').get().name, 'Mama', v);
    b.close();
  }
  const gut = fs.readFileSync(path.join(o, 'v3.neu'));
  assert.throws(() => oeffneSqlite(Buffer.from('nichts')), { art: 'form' });
  assert.throws(() => oeffneSqlite(gut.subarray(0, gut.length - 100)), { art: 'form' });
  // Zufaellig beschaedigt: lesbar oder Fehler, aber nie haengen oder abstuerzen
  for (let i = 0; i < 300; i++) { const k = Buffer.from(gut); for (let j = 0; j < 4; j++) k[100 + (i * 7919 + j * 104729) % (k.length - 100)] ^= 1 + (i % 255); try { oeffneSqlite(k).close(); } catch (fehler) { assert.equal(fehler.art, 'form'); } }
  assert.throws(() => gleich(datei('ansicht', (d) => d.exec('CREATE TABLE a (x); CREATE VIEW v AS SELECT * FROM a'))), { art: 'form' });
  // Fremde Anweisungen im Aufbau laufen nicht mit
  for (const sql of ["ATTACH 'x' AS y", 'CREATE TRIGGER a AFTER INSERT ON b BEGIN SELECT 1; END']) assert.throws(() => imSpeicher({ version: 1, objekte: [sql], daten: {}, folge: [] }), /Fremder Aufbau/);
  assert.throws(() => imSpeicher({ version: 1, objekte: ['CREATE TABLE a (x)'], daten: { a: [['x") SELECT 1 --'], [[1]]] }, folge: [] }), /Fremder Aufbau/);
  const weg = path.join(o, 'angehaengt.db');
  try { imSpeicher({ version: 1, objekte: [`CREATE TABLE a (x); ATTACH '${weg}' AS y; CREATE TABLE y.z (x)`], daten: {}, folge: [] }); } catch { /* auch recht */ }
  assert.equal(fs.existsSync(weg), false);
});

// Startet eine Instanz so beschraenkt wie die Verwaltung
async function instanz(t, nr, encrypted, home = ordner(t)) {
  const port = P0 + nr;
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port, host: '127.0.0.1', publicUrl: 'familie.example.de', encrypted }));
  const U = `http://127.0.0.1:${port}`;
  let kind; let text = ''; const post = [];
  const hoch = async () => {
    kind = spawn(process.execPath, [...schutzArgumente(APP, home), path.join(APP, 'server/start.js'), '--direkt'], { env: { ...process.env, FAMILY_HOME: home, FAMILY_CODE: '12345678', FERIEN_URL: '', WETTER_URL: '' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    kind.on('message', (m) => post.push(m));
    text = '';
    await new Promise((ok, nein) => { for (const s of [kind.stdout, kind.stderr]) s.on('data', (d) => { text += d; if (text.includes('Strg+C')) ok(); }); kind.on('exit', () => nein(new Error(text))); });
  };
  const runter = async () => { if (!kind || kind.exitCode !== null) return; const zu = new Promise((ok) => kind.on('close', ok)); kind.kill('SIGTERM'); await zu; };
  t.after(runter);
  await hoch();
  const geraet = () => {
    let cookie = '';
    return Object.assign(async (m, p, d, kopf = {}) => {
      const roh = Buffer.isBuffer(d);
      const r = await fetch(`${U}/api/${p}`, { method: m, headers: { origin: U, cookie, ...(d && { 'content-type': roh ? 'application/octet-stream' : 'application/json' }), ...kopf }, body: d && (roh ? d : JSON.stringify(d)) });
      const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
      return kopf.roh ? { status: r.status, inhalt: Buffer.from(await r.arrayBuffer()) } : { status: r.status, ...(await r.json()) };
    });
  };
  return { home, geraet, hoch, runter, post, text: () => text };
}
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r)); return r; };

async function fuelle(i) {
  const mama = i.geraet(); const lena = i.geraet();
  const { recoveryCode } = ok(await mama('POST', 'setup', { name: 'Kunigunde', color: 'koralle', username: 'kunigunde', password: PW, code: '12345678' }));
  ok(await mama('POST', 'members', { name: 'Lena', color: 'himmel', role: 'child', username: 'lena', password: PWL }));
  ok(await lena('POST', 'login', { username: 'lena', password: PWL }));
  const { id } = ok(await mama('POST', 'files', JPG, { 'content-type': 'image/jpeg', 'x-dateiname': 'Elternbrief.jpg' }));
  ok(await mama('POST', 'events', { title: 'Quittenfest', start: '2027-06-10', startTime: '19:00', members: [1, 2], files: [id], private: true }));
  ok(await mama('POST', 'todos', { title: 'Quittenmarmelade' }));
  ok(await mama('POST', 'boards', { name: 'Flur' }));
  ok(await mama('POST', 'backup', {}));
  return { mama, recoveryCode };
}
// Schickt ein Backup aus dem Ordner einer Instanz, so wie es die App macht.
async function schicke(g, home, { ohneAnhang = false } = {}) {
  const b = path.join(home, 'backup');
  const { token } = ok(await g('POST', 'setup/backup', { code: '12345678', createdAt: 1.7e12 }));
  const teil = async (name, inhalt) => { let r; for (let ab = 0; ab < inhalt.length; ab += 900 * 1024) { r = await g('POST', 'setup/backup/part', inhalt.subarray(ab, ab + 900 * 1024), { 'x-token': token, 'x-datei': name, 'x-position': String(ab) }); if (r.status !== 200) return r; } return r; };
  for (const n of ['family.db', 'stand.bin', 'schluessel.json']) if (fs.existsSync(path.join(b, 'manuell', n))) ok(await teil(n, fs.readFileSync(path.join(b, 'manuell', n))));
  return { token, teil, oeffne: (d) => g('POST', 'setup/backup/open', { token, ...d }), fertig: () => g('POST', 'setup/backup/finish', { token }),
    anhaenge: async (p) => { if (!ohneAnhang) for (const n of p.missing) ok(await teil(n, fs.readFileSync(path.join(b, 'anhaenge', n)))); } };
}
async function pruefeInhalt(g) {
  const [e] = ok(await g('GET', 'events?from=2027-06-01&to=2027-06-30')).events;
  assert.deepEqual([e.title, e.files.length], ['Quittenfest', 1]);
  assert.deepEqual((await g('GET', `files/${e.files[0].id}`, undefined, { roh: true })).inhalt, JPG);
  assert.deepEqual(ok(await g('GET', 'todos')).todos.map((x) => x.title), ['Quittenmarmelade']);
}

// Von beiden Arten in die Art dieses Laufs
for (const von of [false, true]) {
  test(`Aus einem ${von ? 'verschluesselten' : 'unverschluesselten'} Backup einrichten`, async (t) => {
    const ziel = Boolean(process.env.TRESOR);
    const quelle = await instanz(t, 0, von);
    const { recoveryCode: alterCode } = await fuelle(quelle);
    await quelle.runter();
    const neu = await instanz(t, 1, ziel);
    const g = neu.geraet();

    // Nur mit Einrichtungscode, nur mit der richtigen Kennung, nichts Fremdes
    assert.equal((await g('POST', 'setup/backup', { code: '87654321' })).status, 403);
    assert.equal((await g('POST', 'setup/backup/part', Buffer.from('x'), { 'x-token': 'falsch', 'x-datei': 'family.db', 'x-position': '0' })).status, 409);
    const a = await schicke(g, quelle.home);
    assert.equal((await a.teil('../boese', Buffer.from('x'))).status, 400);
    assert.equal((await a.teil('abc', Buffer.from('x'))).status, 400); // Anhang vor dem Anmelden
    assert.equal((await a.fertig()).status, 409);
    // Falsches Passwort und Kinderkonto: Die Instanz bleibt leer und verraet nichts
    for (const [d, status] of [[{ username: 'kunigunde', password: 'falsch-falsch' }, 403], [{ username: 'niemand', password: PW }, 403], [{ username: 'lena', password: PWL }, 403]]) {
      const r = await a.oeffne(d);
      assert.deepEqual([r.status, r.preview], [status, undefined], JSON.stringify(d));
    }
    assert.equal((await g('GET', 'state')).setup, true);
    const { preview } = ok(await a.oeffne({ username: ' Kunigunde ', password: PW }));
    assert.deepEqual([preview.counts.events, preview.counts.todos, preview.members, preview.encrypted, preview.missing.length], [1, 1, ['Kunigunde', 'Lena'], von, 1]);
    await a.anhaenge(preview);
    if (ziel) for (const f of alleDateien(neu.home)) assert.ok(!fs.readFileSync(f).includes(JPG.subarray(0, 2000)), f); // auch zwischendurch kein Klartext
    const f = ok(await a.fertig());
    assert.deepEqual([f.me.name, f.missing, Boolean(f.recoveryCode)], ['Kunigunde', 0, ziel]);
    if (ziel && von) assert.notEqual(f.recoveryCode, alterCode);
    await pruefeInhalt(g);
    assert.equal((await g('GET', 'state')).setup, false);
    assert.equal((await g('POST', 'setup/backup', { code: '12345678' })).status, 409);
    assert.deepEqual(ok(await g('GET', 'boards')).boards, []);
    assert.equal(fs.existsSync(path.join(neu.home, 'data', 'einrichten')), false);
    // Andere melden sich mit ihrem bisherigen Passwort an
    ok(await neu.geraet()('POST', 'login', { username: 'lena', password: PWL }));

    // Nach einem Neustart ist alles da. Verschluesselt schliessen Passwoerter und der neue Notfallcode auf
    await neu.runter();
    if (ziel) {
      assert.ok(neu.post.some((m) => m.eingerichtet && m.schluessel === undefined));
      for (const d of alleDateien(neu.home)) for (const wort of ['Quittenfest', 'Quittenmarmelade', 'Kunigunde', 'kunigunde', 'SQLite format', PW]) assert.ok(!fs.readFileSync(d).includes(wort), `${path.basename(d)}: ${wort}`);
    }
    await neu.hoch();
    const h = neu.geraet();
    if (ziel) {
      assert.equal((await h('GET', 'state')).locked, true);
      if (von) assert.equal((await h('POST', 'emergency', { code: alterCode })).status, 403);
      assert.equal(ok(await h('POST', 'emergency', { code: f.recoveryCode })).members[0].username, 'kunigunde');
    }
    ok(await h('POST', 'login', { username: 'kunigunde', password: PW }));
    await pruefeInhalt(h);
    ok(await h('POST', 'backup', {}));

    // Lesbar herunterladen: Backup nur fuer die Verwaltung, eigene Daten fuer jede Person. Eine Kennung gilt einmal und nur fuer sie
    const lena = neu.geraet();
    ok(await lena('POST', 'login', { username: 'lena', password: PWL }));
    assert.equal((await lena('POST', 'backup/download', { name: 'manuell', readable: true, password: PWL })).status, 403);
    assert.equal((await h('POST', 'backup/download', { name: 'manuell', readable: true, password: 'falsch-falsch' })).status, 403);
    assert.equal((await lena('POST', 'me/export', { password: 'falsch-falsch' })).status, 403);
    const { token, file } = ok(await h('POST', 'backup/download', { name: 'manuell', readable: true, password: PW }));
    assert.match(file, /^family-app-lesbar-[\d-]+\.zip$/);
    assert.equal((await h('GET', `me/export/file?token=${token}`)).status, 409); // falsche Art
    const zip = (await h('GET', `backup/file?token=${token}`, undefined, { roh: true })).inhalt;
    for (const wort of ['uebersicht.html', 'Quittenfest', 'Quittenmarmelade', 'termine.ics']) assert.ok(zip.includes(wort), wort);
    assert.ok(zip.includes(JPG));
    assert.equal((await h('GET', `backup/file?token=${token}`)).status, 409);
    const eigene = ok(await lena('POST', 'me/export', { password: PWL }));
    assert.equal((await h('GET', `me/export/file?token=${eigene.token}`)).status, 409);
    const l = (await lena('GET', `me/export/file?token=${eigene.token}`, undefined, { roh: true })).inhalt;
    assert.deepEqual([l.includes('Quittenfest'), l.includes(JPG), l.includes('Quittenmarmelade')], [true, true, false]);
    if (ziel) for (const d of alleDateien(neu.home)) assert.ok(!fs.readFileSync(d).includes('Quittenfest'), d); // nichts Lesbares bleibt liegen
    assert.doesNotMatch(neu.text(), /Fehler|DENIED/);
  });
}

test('Verschluesseltes Backup mit dem Notfallcode, fehlender Anhang, Abbrechen', async (t) => {
  const quelle = await instanz(t, 2, true);
  const { recoveryCode } = await fuelle(quelle);
  await quelle.runter();
  const neu = await instanz(t, 3, Boolean(process.env.TRESOR));
  const g = neu.geraet();
  const eins = await schicke(g, quelle.home);
  ok(await g('POST', 'setup/backup/cancel', { token: eins.token }));
  assert.equal((await eins.oeffne({ username: 'kunigunde', password: PW })).status, 409);
  const a = await schicke(g, quelle.home, { ohneAnhang: true });
  assert.equal((await a.oeffne({ recoveryCode: 'A'.repeat(32) })).status, 403);
  const { members } = ok(await a.oeffne({ recoveryCode }));
  assert.deepEqual(members.map((m) => m.username), ['kunigunde']);
  assert.equal((await a.oeffne({ recoveryCode, id: 2, password: 'neues-geheimwort' })).status, 404);
  assert.equal((await a.oeffne({ recoveryCode, id: 1, password: 'kurz' })).status, 400);
  const { preview } = ok(await a.oeffne({ recoveryCode, id: 1, password: 'neues-geheimwort' }));
  await a.anhaenge(preview);
  assert.equal(ok(await a.fertig()).missing, 1);
  assert.equal(ok(await g('GET', 'events?from=2027-06-01&to=2027-06-30')).events[0].title, 'Quittenfest');
  assert.equal((await neu.geraet()('POST', 'login', { username: 'kunigunde', password: PW })).status, 401);
  ok(await neu.geraet()('POST', 'login', { username: 'kunigunde', password: 'neues-geheimwort' }));
});
