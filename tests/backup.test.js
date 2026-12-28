'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { neuesBackup, ueberzaehlig, faelligeNacht, lies } = require('../server/backup.js');
const { zeitpunkt, plusTage } = require('../server/zeit.js');
const { aufbau, legeAb, MAMA, PAPA } = require('./hilfe.js');

function mitBackup(t) {
  const a = aufbau(t);
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const home = path.dirname(path.dirname(a.ordner));
  const warnungen = [];
  const b = neuesBackup({ db: a.db, home, live: { melde() {} }, push: { anPerson: (p, i) => warnungen.push([p, i.title]) } });
  const ordner = path.join(home, 'backup');
  return {
    ...a, b, home, warnungen,
    da: () => fs.readdirSync(ordner).filter((n) => n !== 'anhaenge').sort(),
    async nacht(tag, uhr = '03:05') { t.mock.timers.setTime(zeitpunkt(tag, uhr)); await b.takt(Date.now()); },
    haenge(stored, inhalt = 'x') {
      legeAb(a, stored, inhalt);
      return a.db.prepare("INSERT INTO files (stored, name, type, size, uploaded_by, created_at) VALUES (?, 'n', 'application/pdf', ?, 1, ?)").run(stored, inhalt.length, Date.now()).lastInsertRowid;
    },
  };
}

test('Aufbewahrung: drei Naechte und die letzte von Sonntag auf Montag', () => {
  let da = [];
  const nach = {};
  for (let i = 0; i < 21; i++) { // ab Montag, 4. Januar 2027
    const tag = plusTage('2027-01-04', i);
    da.push(tag);
    const weg = ueberzaehlig(da);
    da = da.filter((x) => !weg.includes(x));
    nach[tag] = da.map((x) => x.slice(8)).join(' ');
  }
  assert.equal(nach['2027-01-09'], '04 07 08 09'); // Samstag
  assert.equal(nach['2027-01-10'], '04 08 09 10'); // Sonntag
  assert.equal(nach['2027-01-11'], '09 10 11'); // Montag loest den vorigen Montag ab
  assert.equal(nach['2027-01-14'], '11 12 13 14');
  assert.equal(nach['2027-01-24'], '18 22 23 24');
  assert.equal(faelligeNacht(zeitpunkt('2027-01-05', '02:59')), '2027-01-04');
  assert.equal(faelligeNacht(zeitpunkt('2027-01-05', '03:00')), '2027-01-05');
});

test('Jede Nacht eins, verpasste werden nachgeholt, von Hand zaehlt extra', async (t) => {
  const a = mitBackup(t);
  await a.nacht('2027-01-05');
  await a.nacht('2027-01-05', '09:00');
  assert.deepEqual(a.da(), ['2027-01-05']);
  await a.nacht('2027-01-07', '19:00'); // Server war aus
  assert.deepEqual(a.da(), ['2027-01-05', '2027-01-07']);
  await a.b.routen['POST /api/backup'].lauf();
  for (let i = 8; i <= 12; i++) await a.nacht(`2027-01-${String(i).padStart(2, '0')}`);
  assert.deepEqual(a.da(), ['2027-01-10', '2027-01-11', '2027-01-12', 'manuell']);
  const { backup } = a.b.routen['GET /api/backup'].lauf();
  assert.deepEqual([backup.list[0].name, backup.list.at(-1).manual, backup.problem], ['2027-01-12', true, null]);
  assert.equal(a.db.prepare('SELECT count(*) AS n FROM members').get().n, 5); // laufende Datenbank unberuehrt
});

test('Anhaenge liegen einmal, verschwinden mit dem letzten Backup, fehlende stoeren nicht', async (t) => {
  const a = mitBackup(t);
  const eins = a.haenge('a'.repeat(32));
  a.haenge('b'.repeat(32));
  a.haenge('c'.repeat(32));
  fs.rmSync(path.join(a.ordner, 'c'.repeat(32)));
  const dort = () => fs.readdirSync(path.join(a.ordner.replace(/data.anhaenge$/, 'backup'), 'anhaenge')).map((n) => n[0]);
  await a.nacht('2027-01-05');
  assert.deepEqual(dort(), ['a', 'b']);
  a.db.prepare('DELETE FROM files WHERE id = ?').run(eins);
  await a.nacht('2027-01-06');
  assert.deepEqual(dort(), ['a', 'b']);
  await a.nacht('2027-01-07');
  await a.nacht('2027-01-08');
  assert.deepEqual(dort(), ['b']);
});

test('Fehlschlag laesst alte Backups stehen, wird stuendlich wiederholt und gemeldet', async (t) => {
  const a = mitBackup(t);
  await a.nacht('2027-01-05');
  const echt = fs.mkdirSync;
  const kaputt = t.mock.method(fs, 'mkdirSync', (p, o) => { if (String(p).endsWith('.neu')) throw Object.assign(new Error('gesperrt'), { code: 'EPERM' }); return echt(p, o); });
  await a.nacht('2027-01-06');
  assert.deepEqual(a.da(), ['2027-01-05']);
  assert.match(a.b.routen['GET /api/backup'].lauf().backup.problem, /autostart-einrichten/);
  await assert.rejects(a.b.routen['POST /api/backup'].lauf(), { status: 500 });
  await a.nacht('2027-01-07');
  assert.deepEqual(a.warnungen, []);
  await a.nacht('2027-01-08');
  await a.nacht('2027-01-08', '05:00');
  assert.deepEqual(a.warnungen, [[MAMA, 'Backup klappt nicht'], [PAPA, 'Backup klappt nicht']]);
  kaputt.mock.restore();
  await a.nacht('2027-01-08', '05:30'); // noch keine Stunde her
  assert.deepEqual(a.da(), ['2027-01-05']);
  await a.nacht('2027-01-08', '06:10');
  assert.deepEqual(a.da(), ['2027-01-05', '2027-01-08']);
  assert.equal(a.b.routen['GET /api/backup'].lauf().backup.problem, null);
});

test('Wiederherstellen: alter Stand samt Anhang zurueck, bisheriger wird aufgehoben', { skip: process.env.TRESOR ? 'eigener Test in tresor.test.js' : false }, async (t) => {
  const a = mitBackup(t);
  fs.writeFileSync(path.join(a.home, 'config.json'), '{"port":18091}');
  a.neu(MAMA, { title: 'Vorher' });
  const f = a.haenge('d'.repeat(32), 'wichtig');
  a.db.prepare('INSERT INTO event_files (event_id, file_id) VALUES (1, ?)').run(f);
  await a.nacht('2027-01-05');
  a.db.exec('DELETE FROM events; DELETE FROM files');
  fs.rmSync(path.join(a.ordner, 'd'.repeat(32)));
  a.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const lauf = (...x) => spawnSync(process.execPath, [path.join(__dirname, '../server/start.js'), '--wiederherstellen', ...x], { env: { ...process.env, FAMILY_HOME: a.home }, encoding: 'utf8', input: '\n' });
  assert.match(lauf('2027-09-09', '--ja').stderr, /gibt es nicht/);
  assert.match(lauf().stdout, /Abgebrochen/);
  const r = lauf('2027-01-05', '--ja');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /zurueckgespielt/);
  const { DatabaseSync } = require('node:sqlite');
  const titel = (p) => { const d = new DatabaseSync(p, { readOnly: true }); try { return d.prepare('SELECT title FROM events').all().map((z) => z.title); } finally { d.close(); } };
  assert.deepEqual(titel(path.join(a.home, 'data', 'family.db')), ['Vorher']);
  assert.equal(fs.readFileSync(path.join(a.ordner, 'd'.repeat(32)), 'utf8'), 'wichtig');
  const [alt] = fs.readdirSync(path.join(a.home, 'sicherung'));
  assert.match(alt, /-vor-wiederherstellung$/);
  assert.deepEqual(titel(path.join(a.home, 'sicherung', alt, 'data', 'family.db')), []);
  // Beschaedigtes Backup: nichts wird angefasst
  fs.writeFileSync(path.join(a.ordner.replace(/data.anhaenge$/, 'backup'), '2027-01-05', 'family.db'), 'muell'.repeat(2000));
  assert.notEqual(lauf('2027-01-05', '--ja').status, 0);
  assert.deepEqual(titel(path.join(a.home, 'data', 'family.db')), ['Vorher']);
  assert.equal(lies(a.home).length, 1);
});
