'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { aufraeumRouten } = require('../server/aufraeumen.js');
const { neuesBackup } = require('../server/backup.js');
const { zeitpunkt } = require('../server/zeit.js');
const { aufbau, MAMA, PAPA } = require('./hilfe.js');

function mitTerminen(t) {
  const a = aufbau(t);
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const home = path.dirname(path.dirname(a.ordner));
  const live = { melde() {} };
  const backup = neuesBackup({ db: a.db, home, live, push: { anPerson() {} } });
  const routen = aufraeumRouten({ db: a.db, live, anhaenge: a.anhaenge, backup });
  const datei = (name, eigner) => {
    const stored = name.repeat(32);
    fs.writeFileSync(path.join(a.ordner, stored), name.repeat(100));
    return Number(a.db.prepare("INSERT INTO files (stored, name, type, size, uploaded_by, created_at) VALUES (?, ?, 'application/pdf', 100, ?, ?)").run(stored, name, eigner, Date.now()).lastInsertRowid);
  };
  const neu = (wer, d) => a.neu(wer, { startTime: '', ...d });
  const w = (until, mehr) => ({ repeat: { unit: 'week', every: 1, days: [2], until }, ...mehr });
  return {
    ...a, home, backup, datei, neu, w,
    zahl: (until) => routen['GET /api/cleanup'].lauf({ query: new URLSearchParams({ until }) }).cleanup,
    los: (until, mode, z) => routen['POST /api/cleanup'].lauf({ daten: { until, mode, ...z } }),
    titel: () => a.db.prepare('SELECT title FROM events ORDER BY id').all().map((z) => z.title),
    dateien: () => fs.readdirSync(a.ordner).map((n) => n[0]).sort(),
  };
}
// "heute" ist der 4. Januar 2027
function fuelle(a) {
  const kat = a.db.prepare("SELECT id FROM event_categories WHERE fixed = 'birthday'").get().id;
  const [alt, privat, serie] = [a.datei('a', MAMA), a.datei('b', PAPA), a.datei('c', MAMA)];
  a.neu(MAMA, { title: 'Alt', start: '2026-11-01', files: [alt] });
  a.neu(PAPA, { title: 'Privat', start: '2026-11-02', files: [privat] });
  a.neu(MAMA, { title: 'Ragt hinein', start: '2026-11-28', end: '2026-12-01' });
  a.neu(MAMA, { title: 'Beendet', start: '2026-10-06', ...a.w('2026-11-30') }); // letzter Dienstag: 24.11.
  const s = a.neu(MAMA, { title: 'Laeuft', start: '2026-10-06', files: [serie], ...a.w('') });
  a.aendere(MAMA, s, { title: 'Geloest', start: '2026-10-13', startTime: '', members: [MAMA], files: [serie], scope: 'one', occurrence: '2026-10-13' });
  a.neu(MAMA, { title: 'Oma', category: kat, birthDate: '1950-01-01' });
  a.neu(MAMA, { title: 'Neu', start: '2027-02-01' });
}

test('Aufraeumen: genau die beendeten, geteilte Datei bleibt', async (t) => {
  const a = mitTerminen(t);
  fuelle(a);
  assert.deepEqual(a.zahl('2026-11-30'), { events: 4, files: 2, bytes: 200 });
  assert.equal(a.zahl('2026-11-23').events, 3);
  assert.equal(a.zahl('2026-12-01').events, 5);
  assert.throws(() => a.zahl('2027-01-04'), { status: 400 });
  assert.throws(() => a.zahl(''), { status: 400 });
  await assert.rejects(a.los('2026-11-30', 'events', { events: 3, files: 2 }), { status: 409 });
  await assert.rejects(a.los('2026-11-30', 'alles', { events: 4, files: 2 }), { status: 400 });
  assert.equal(fs.existsSync(path.join(a.home, 'backup')), false);
  await a.los('2026-11-30', 'events', { events: 4, files: 2 });
  assert.deepEqual(a.titel(), ['Ragt hinein', 'Laeuft', 'Oma', 'Neu']);
  assert.deepEqual(a.dateien(), ['c']);
  assert.equal(a.liste(MAMA, '2026-10-01', '2026-10-31').filter((e) => e.title === 'Laeuft').every((e) => e.files.length === 1), true);
  assert.deepEqual(fs.readdirSync(path.join(a.home, 'backup')), ['anhaenge', 'vor-aufraeumen']);
});

test('Nur Anhaenge entfernen laesst alle Termine stehen', async (t) => {
  const a = mitTerminen(t);
  fuelle(a);
  const vorher = a.titel();
  await a.los('2026-11-30', 'files', { events: 4, files: 2 });
  assert.deepEqual([a.titel(), a.dateien()], [vorher, ['c']]);
  assert.deepEqual(a.zahl('2026-11-30'), { events: 4, files: 0, bytes: 0 });
});

test('Ohne Backup wird nichts geloescht, das Backup davor verfaellt nach sieben Tagen', async (t) => {
  const a = mitTerminen(t);
  fuelle(a);
  const echt = fs.mkdirSync;
  const kaputt = t.mock.method(fs, 'mkdirSync', (p, o) => { if (String(p).endsWith('.neu')) throw Object.assign(new Error('x'), { code: 'EPERM' }); return echt(p, o); });
  await assert.rejects(a.los('2026-11-30', 'events', { events: 4, files: 2 }), { status: 500 });
  assert.equal(a.titel().length, 8);
  kaputt.mock.restore();
  await a.los('2026-11-30', 'events', { events: 4, files: 2 });
  const da = () => fs.readdirSync(path.join(a.home, 'backup'));
  const dort = () => fs.readdirSync(path.join(a.home, 'backup', 'anhaenge')).map((n) => n[0]).sort();
  t.mock.timers.setTime(zeitpunkt('2027-01-10', '04:00'));
  await a.backup.takt(Date.now());
  assert.equal(da().includes('vor-aufraeumen'), true);
  assert.deepEqual(dort(), ['a', 'b', 'c']);
  t.mock.timers.setTime(zeitpunkt('2027-01-12', '04:00'));
  await a.backup.takt(Date.now());
  assert.equal(da().includes('vor-aufraeumen'), false);
  assert.deepEqual(dort(), ['c']);
});
