'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const { neuesBackup } = require('../server/backup.js');
const { einspielRouten } = require('../server/einspielen.js');
const { ApiFehler } = require('../server/pruefe.js');
const { MIGRATIONEN } = require('../server/db.js');
const { aufbau, legeAb, liesAb, MAMA, PAPA, LENA } = require('./hilfe.js');

const status = (n) => (f) => f.status === n;
const DATEI = 'a'.repeat(32);
function lade(t) {
  const a = aufbau(t);
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const home = path.dirname(path.dirname(a.ordner));
  const live = []; const post = [];
  const x = { db: a.db, home, live: { melde: (b) => live.push(b) }, push: { anPerson: (p, i) => post.push([p, i.title]) } };
  const backup = neuesBackup(x);
  const r = einspielRouten({ ...x, backup, async bestaetige(ctx, p) { if (p !== 'pw') throw new ApiFehler(403, 'Passwort'); } });
  const sitzung = (wer) => a.db.prepare('SELECT id FROM sessions WHERE member_id = ?').get(wer)?.id ?? null;
  for (const wer of [MAMA, PAPA, LENA]) a.db.prepare('INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, 9e15)').run(`t${wer}`, wer);
  const ruf = async (name, daten = {}, { wer = MAMA, req, query = '' } = {}) => r[name].lauf({ daten, req, query: new URLSearchParams(query), sitzung: { sessionId: sitzung(wer), member: a.person(wer) } });
  const teil = (token, datei, inhalt, ab = 0) => ruf('POST /api/backup/upload/part', null, { req: Object.assign(Readable.from([Buffer.from(inhalt)]), { headers: { 'content-type': 'application/octet-stream', 'x-token': token, 'x-datei': datei, 'x-position': String(ab) } }) });
  return {
    ...a, home, backup, ruf, teil, live, post, r,
    sichere: () => backup.sichere('manuell'),
    titel: () => a.db.prepare('SELECT title FROM events ORDER BY id').all().map((e) => e.title),
    termin: (title, d = {}) => a.neu(MAMA, { title, start: '2027-02-01', members: [MAMA], private: false, ...d }),
    haenge(event, inhalt = 'x') {
      legeAb(a, DATEI, inhalt);
      const f = a.db.prepare("INSERT INTO files (stored, name, type, size, uploaded_by, created_at) VALUES (?, 'n', 'application/pdf', ?, 1, ?)").run(DATEI, inhalt.length, Date.now()).lastInsertRowid;
      a.db.prepare('INSERT INTO event_files (event_id, file_id) VALUES (?, ?)').run(event, f);
    },
    spiele: async (name) => { const { preview } = await ruf('POST /api/backup/check', { name }); await ruf('POST /api/backup/restore', { token: preview.token, password: 'pw' }); return preview; },
    kopie: (name = 'manuell') => path.join(home, 'backup', name, a.db.tresor ? 'stand.bin' : 'family.db'),
    n: (t2) => a.db.prepare(`SELECT count(*) AS n FROM ${t2}`).get().n,
  };
}

test('Zurueckspielen: Vergleich, alter Stand, Rueckweg, Anhaenge kommen zurueck', async (t) => {
  const a = lade(t);
  const bleibt = a.termin('Bleibt');
  const weg = a.termin('Wird geloescht');
  a.haenge(weg, 'wichtig');
  await a.sichere();
  a.loesche(MAMA, weg);
  assert.ok(!fs.existsSync(path.join(a.ordner, DATEI)));
  a.aendere(MAMA, bleibt, { title: 'Geaendert', start: '2027-02-01', members: [MAMA], private: false });
  const neu = [a.termin('Neu'), a.termin('Geheim', { private: true })];
  const v = await a.spiele('manuell');
  assert.deepEqual([v.lost.events, v.back.events, v.changed, v.back.files, v.missing, v.account], [2, 1, 1, 1, [], 'ok']);
  assert.ok(!JSON.stringify(v).includes('Geheim'));
  assert.deepEqual(a.titel(), ['Bleibt', 'Wird geloescht']);
  assert.equal(liesAb(a, DATEI), 'wichtig');
  assert.deepEqual(a.post, [[PAPA, 'Backup zurückgespielt']]);
  assert.ok(a.live.includes('events') && a.live.includes('members'));
  assert.ok(!fs.existsSync(path.join(a.home, 'data', 'einspielen')));
  // Neue Eintraege bekommen keine schon vergebene Nummer
  assert.ok(a.termin('Danach') > Math.max(...neu));
  // Rueckgaengig, auch wenn dabei derselbe Platz neu belegt wird
  await a.spiele('vor-wiederherstellung');
  assert.deepEqual(a.titel(), ['Geaendert', 'Neu', 'Geheim']);
  await a.spiele('vor-wiederherstellung');
  assert.deepEqual(a.titel(), ['Bleibt', 'Wird geloescht', 'Danach']);
  assert.equal(liesAb(a, DATEI), 'wichtig');
  assert.equal(a.db.prepare('PRAGMA foreign_key_check').all().length, 0);
});

test('Geraete bleiben, wie sie sind: Anmeldungen, Benachrichtigungen, Tafeln, verschickte Erinnerungen', async (t) => {
  const a = lade(t);
  const e = a.termin('A');
  a.db.prepare("INSERT INTO meta VALUES ('vapid', 'alt'), ('wetter_ort', 'Backup')").run();
  a.db.prepare("INSERT INTO sessions (token_hash, member_id, expires_at) VALUES ('gestohlen', 1, 9e15)").run();
  a.db.prepare("INSERT INTO boards (id, name, token_hash, created_at) VALUES (1, 'Alt', 'getrennt', 1)").run();
  await a.sichere();
  a.db.exec(`UPDATE meta SET wert = 'neu'; DELETE FROM sessions WHERE token_hash = 'gestohlen'; DELETE FROM boards;
    INSERT INTO boards (id, name, token_hash, created_at) VALUES (2, 'Kueche', 'k', 1);
    INSERT INTO push_subscriptions SELECT 'p' || member_id, id, 'x', 'y', 1 FROM sessions;
    INSERT INTO event_reminders_sent (event_id, occurrence, remind_at, member_id) VALUES (${e}, '2027-02-01', 5, 1);
    UPDATE members SET username = 'neuername' WHERE id = ${PAPA}`);
  const spaeter = a.termin('B');
  a.db.exec(`INSERT INTO event_reminders_sent (event_id, occurrence, remind_at, member_id) VALUES (${spaeter}, '2027-02-01', 5, 1)`);
  await a.spiele('manuell');
  // Papa heisst im Backup anders, er muss sich neu anmelden
  assert.deepEqual(a.db.prepare('SELECT token_hash AS t FROM sessions ORDER BY id').all().map((x) => x.t), ['t1', 't4']);
  assert.deepEqual(a.db.prepare('SELECT endpoint AS e FROM push_subscriptions ORDER BY e').all().map((x) => x.e), ['p1', 'p4']);
  assert.deepEqual(a.db.prepare('SELECT name FROM boards').all().map((x) => x.name), ['Kueche']);
  assert.deepEqual(a.db.prepare("SELECT wert FROM meta WHERE schluessel IN ('vapid', 'wetter_ort') ORDER BY schluessel").all().map((x) => x.wert), ['neu', 'Backup']);
  assert.equal(a.n('event_reminders_sent'), 1);
});

test('Ohne Passwort, mit fremder oder abgelaufener Auswahl passiert nichts', async (t) => {
  const a = lade(t);
  await a.sichere();
  a.termin('Neu');
  const { preview: { token } } = await a.ruf('POST /api/backup/check', { name: 'manuell' });
  await assert.rejects(a.ruf('POST /api/backup/restore', { token, password: 'falsch' }), status(403));
  await assert.rejects(a.ruf('POST /api/backup/restore', { token, password: 'pw' }, { wer: PAPA }), status(409));
  await assert.rejects(a.ruf('POST /api/backup/restore', { token: 'x', password: 'pw' }), status(409));
  t.mock.timers.setTime(Date.now() + 61 * 60 * 1000);
  await assert.rejects(a.ruf('POST /api/backup/restore', { token, password: 'pw' }), status(409));
  for (const name of ['../data', 'gibtsnicht', '', null, 'anhaenge']) await assert.rejects(a.ruf('POST /api/backup/check', { name }), status(404), String(name));
  assert.deepEqual(a.titel(), ['Neu']);
  // Nur die eigenen Daten bekommt jede Person, alles andere ist der Verwaltung vorbehalten.
  assert.deepEqual(Object.keys(a.r).filter((n) => !a.r[n].admin), ['POST /api/me/export', 'GET /api/me/export/file']);
  // Klappt die Sicherung vorher nicht, bleibt alles
  const { preview: { token: zwei } } = await a.ruf('POST /api/backup/check', { name: 'manuell' });
  t.mock.method(a.backup, 'sichere', async () => { throw new Error('voll'); });
  await assert.rejects(a.ruf('POST /api/backup/restore', { token: zwei, password: 'pw' }), status(500));
  assert.deepEqual(a.titel(), ['Neu']);
});

test('Vom Geraet: in Stuecken, fehlende Anhaenge, aeltere Version, Fremdes abgelehnt', { skip: process.env.TRESOR ? 'eigener Test in tresor.test.js' : false }, async (t) => {
  const a = lade(t);
  const e = a.termin('Vom Geraet');
  a.haenge(e, 'pdf');
  await a.sichere();
  const db = fs.readFileSync(a.kopie());
  // Wie auf einem neuen Server: nichts davon ist da
  a.db.exec('DELETE FROM events; DELETE FROM files');
  fs.rmSync(path.join(a.home, 'backup'), { recursive: true });
  fs.rmSync(path.join(a.ordner, DATEI));
  const hoch = async (inhalt, createdAt = 5) => {
    const { token } = await a.ruf('POST /api/backup/upload', { createdAt });
    const h = Math.floor(inhalt.length / 2);
    await a.teil(token, 'family.db', inhalt.subarray(0, h));
    await assert.rejects(a.teil(token, 'family.db', 'x', 7), status(409));
    await a.teil(token, 'family.db', inhalt.subarray(h), h);
    return token;
  };
  const token = await hoch(db);
  const pruefe = async () => (await a.ruf('POST /api/backup/check', { token })).preview;
  assert.deepEqual((await pruefe()).missing, [DATEI]);
  for (const n of ['../x', 'a/b', '', 'family.db']) await assert.rejects(a.teil(token, n, 'x'), status(400), n);
  await assert.rejects(a.teil(token, DATEI, Buffer.alloc(1024 * 1024 + 1)), status(413));
  await a.teil(token, DATEI, 'pdf');
  assert.deepEqual([(await pruefe()).missing, (await pruefe()).createdAt], [[], 5]);
  await a.ruf('POST /api/backup/restore', { token, password: 'pw' });
  assert.deepEqual([a.titel(), liesAb(a, DATEI)], [['Vom Geraet'], 'pdf']);

  // Ein Stand von Version 0.1.0 bekommt den heutigen Aufbau
  const baue = (sql) => { const p = path.join(a.home, 'fremd.db'); fs.rmSync(p, { force: true }); const d = new DatabaseSync(p); d.exec(sql); d.close(); return fs.readFileSync(p); };
  const alt = `${MIGRATIONEN[0]}; PRAGMA user_version = 1; INSERT INTO members VALUES (1, 'Mama', '#c8374a', 'admin', 'Mama', 'x', 1);`;
  assert.equal((await a.ruf('POST /api/backup/check', { token: await hoch(baue(alt)) })).preview.account, 'ok');
  for (const [name, inhalt, text] of [
    ['kein SQLite', Buffer.from('muell'.repeat(1000)), /nicht lesen/],
    ['leer', baue('CREATE TABLE x (a)'), /kein Backup/],
    ['neuer', baue(`${alt} PRAGMA user_version = ${MIGRATIONEN.length + 1}`), /neueren Version/],
    ['mit Trigger', baue(`${alt} CREATE TRIGGER b AFTER INSERT ON members BEGIN DELETE FROM meta; END`), /kein Backup/],
    ['Zusatztabelle', baue(`${alt} CREATE TABLE fremd (a)`), /kein Backup/],
    ['niemand verwaltet', baue(alt.replace("'admin', 'Mama'", "'member', 'Mama'")), /niemand/],
    ['abgeschnitten', db.subarray(0, db.length - 8192), /beschädigt|nicht lesen/],
  ]) await assert.rejects(a.ruf('POST /api/backup/check', { token: await hoch(inhalt) }), (f) => f.status === 422 && text.test(f.message), name);
  assert.deepEqual(a.titel(), ['Vom Geraet']);
});

test('Herunterladen: nur mit Passwort, einmal, fuer dieselbe Person, gueltiges ZIP', async (t) => {
  const a = lade(t);
  a.haenge(a.termin('A'), 'inhalt');
  await a.sichere();
  await assert.rejects(a.ruf('POST /api/backup/download', { name: 'manuell', password: 'x' }), status(403));
  await assert.rejects(a.ruf('POST /api/backup/download', { name: '..', password: 'pw' }), status(404));
  const { token, file } = await a.ruf('POST /api/backup/download', { name: 'manuell', password: 'pw' });
  assert.equal(file, 'family-app-backup-2027-01-04-1200.zip');
  const query = `token=${token}`;
  await assert.rejects(a.ruf('GET /api/backup/file', {}, { wer: PAPA, query }), status(409));
  const { strom } = await a.ruf('GET /api/backup/file', {}, { query });
  await assert.rejects(a.ruf('GET /api/backup/file', {}, { query }), status(409));
  const teile = [];
  for await (const x of strom.teile) teile.push(x);
  const zip = Buffer.concat(teile);
  assert.deepEqual([zip.length, strom.name, zip.readUInt16LE(zip.length - 14)], [strom.laenge, file, a.db.tresor ? 4 : 3]);
  for (const n of [`manuell/${path.basename(a.kopie())}`, 'manuell/inhalt.json', `anhaenge/${DATEI}`]) assert.ok(zip.includes(`family-app-backup-2027-01-04-1200/${n}`));
  assert.ok(zip.includes(fs.readFileSync(a.kopie())));
  const spaet = await a.ruf('POST /api/backup/download', { name: 'manuell', password: 'pw' });
  t.mock.timers.setTime(Date.now() + 6 * 60 * 1000);
  await assert.rejects(a.ruf('GET /api/backup/file', {}, { query: `token=${spaet.token}` }), status(409));
});
