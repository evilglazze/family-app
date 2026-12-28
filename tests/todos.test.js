'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { oeffneDb } = require('../server/db.js');
const { zeitpunkt, ortszeit } = require('../server/zeit.js');
const w = require('../server/wiederholung.js');
const { todoRouten } = require('../server/todos.js');
const { neueErinnerungen } = require('../server/erinnerung.js');

const folge = (regel, n) => Array.from({ length: n }, (_, i) => w.tagNummer(regel, i));
const JETZT = zeitpunkt('2027-01-04', '12:00'); // ein Montag

function aufbau(t, start = JETZT) {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const ort = fs.mkdtempSync(path.join(os.tmpdir(), 'family-todo-'));
  const db = oeffneDb(ort);
  t.after(() => { db.close(); fs.rmSync(ort, { recursive: true, force: true }); });
  for (const n of ['Mama', 'Papa', 'Lena']) {
    const { lastInsertRowid: id } = db.prepare("INSERT INTO members (name, color, role, created_at) VALUES (?, '#000000', 'member', 1)").run(n);
    if (n === 'Lena') continue; // ohne Benachrichtigungen
    const s = db.prepare('INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)').run(n, id, start * 2).lastInsertRowid;
    db.prepare("INSERT INTO push_subscriptions VALUES (?, ?, 'x', 'x', 1)").run(n, s);
  }
  const routen = todoRouten({ db, live: { melde() {} } });
  const ruf = (name, daten = {}, id = null) => routen[name].lauf({ daten, id, sitzung: { member: { id: 1 } } });
  const post = [];
  const push = { bereit: true, antwort: { erfolgreich: 1 }, abosVon: (p) => db.prepare('SELECT p.* FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id WHERE s.member_id = ?').all(p), async senden(abos, i) { post.push(`${abos.map((a) => a.endpoint).join('+')}: ${i.title} (${i.body})`); return this.antwort; } };
  const erinnerungen = neueErinnerungen({ db, push });
  return {
    db, push, ruf, post,
    neu: (d) => ruf('POST /api/todos', d),
    liste: () => ruf('GET /api/todos').todos,
    offen: () => ruf('GET /api/todos').todos.filter((x) => !x.done),
    fertig: (id, date, done = true) => ruf('PUT /api/todos/:id/done', { done, date }, id),
    async um(tag, zeit) { t.mock.timers.setTime(zeitpunkt(tag, zeit)); await erinnerungen.takt(Date.now()); return post.splice(0); },
  };
}

test('Ortszeit samt Zeitumstellung', () => {
  assert.equal(new Date(zeitpunkt('2027-01-15', '08:00')).toISOString(), '2027-01-15T07:00:00.000Z');
  assert.equal(new Date(zeitpunkt('2027-07-15', '08:00')).toISOString(), '2027-07-15T06:00:00.000Z');
  for (const tag of ['2027-03-27', '2027-03-28', '2027-03-29', '2027-10-30', '2027-10-31', '2027-11-01']) {
    for (const uhrzeit of ['00:00', '01:59', '03:00', '08:00', '23:59']) assert.deepEqual(ortszeit(zeitpunkt(tag, uhrzeit)), { tag, uhrzeit });
  }
  assert.equal(ortszeit(zeitpunkt('2027-03-28', '02:30')).uhrzeit, '03:30');
});

test('Wiederholungen', () => {
  assert.deepEqual(folge({ start: '2027-02-27', unit: 'day', every: 2, days: [] }, 3), ['2027-02-27', '2027-03-01', '2027-03-03']);
  assert.deepEqual(folge({ start: '2027-01-06', unit: 'week', every: 2, days: [1, 3] }, 4), ['2027-01-06', '2027-01-18', '2027-01-20', '2027-02-01']);
  assert.deepEqual(folge({ start: '2027-01-31', unit: 'month', every: 1, days: [] }, 4), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(folge({ start: '2028-02-29', unit: 'year', every: 1, days: [] }, 5), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  assert.deepEqual(folge({ start: '2027-01-01', unit: 'day', every: 1, days: [], until: '2027-01-02' }, 3), ['2027-01-01', '2027-01-02', null]);
  assert.equal(w.ausrichten('week', [5], '2027-01-04'), '2027-01-08');
  const regel = { start: '2027-01-06', unit: 'week', every: 3, days: [1, 3, 7] };
  for (let n = 0; n < 200; n++) assert.equal(w.nummerVon(regel, w.tagNummer(regel, n)), n);
  assert.equal(w.nummerVon(regel, '2027-01-07'), -1);
});

test('Serie: verpasst bleibt stehen, abhaken gilt je Datum, Ende', (t) => {
  const a = aufbau(t);
  a.neu({ title: 'Müll', due: '2027-01-04', repeat: { unit: 'week', every: 1, days: [1], until: '2027-01-18' } });
  const [{ id }] = a.liste();
  t.mock.timers.setTime(zeitpunkt('2027-01-10', '23:00'));
  assert.equal(a.offen()[0].due, '2027-01-04');
  t.mock.timers.setTime(zeitpunkt('2027-01-11', '00:01'));
  assert.equal(a.offen()[0].due, '2027-01-11');
  a.fertig(id, '2027-01-11'); a.fertig(id, '2027-01-11');
  assert.deepEqual(a.liste().map((x) => [x.due, x.done]), [['2027-01-18', false], ['2027-01-11', true]]);
  assert.throws(() => a.fertig(id, '2027-01-12'), /inzwischen/);
  a.fertig(id, '2027-01-11', false);
  assert.equal(a.offen()[0].due, '2027-01-11');
  a.fertig(id, '2027-01-11'); a.fertig(id, '2027-01-18');
  assert.deepEqual(a.offen(), []);
});

test('Wechsel: Reihenfolge laeuft weiter, Aendern beginnt neu', (t) => {
  const a = aufbau(t);
  const daten = { title: 'Spülen', due: '2027-01-04', assignees: [2, 3, 1], rotate: true, repeat: { unit: 'day', every: 1, days: [] } };
  a.neu(daten);
  const { id } = a.liste()[0];
  const dran = () => a.offen()[0].assignees;
  assert.deepEqual(dran(), [2]);
  t.mock.timers.setTime(zeitpunkt('2027-01-05', '09:00'));
  assert.deepEqual(dran(), [3]);
  // Nur der Titel aendert sich: gleiche Person bleibt dran
  let x = a.offen()[0];
  assert.deepEqual(x.group, [3, 1, 2]);
  a.ruf('PUT /api/todos/:id', { ...daten, title: 'Spülmaschine', due: x.seriesDue, assignees: x.group }, id);
  assert.deepEqual([dran(), a.offen()[0].title], [[3], 'Spülmaschine']);
  t.mock.timers.setTime(zeitpunkt('2027-01-06', '09:00'));
  assert.deepEqual(dran(), [1]);
  // Neue Reihenfolge beginnt vorn
  x = a.offen()[0];
  a.ruf('PUT /api/todos/:id', { ...daten, due: x.seriesDue, assignees: [2, 1] }, id);
  assert.deepEqual(dran(), [2]);
  // Naechsten Termin verschieben
  a.ruf('PUT /api/todos/:id', { ...daten, due: '2027-01-09', assignees: [2, 1] }, id);
  assert.deepEqual([a.offen()[0].due, dran()], ['2027-01-09', [2]]);
});

test('Erinnerung: Vorgaben, nur einmal, nur Zustaendige, nicht wenn erledigt', async (t) => {
  const a = aufbau(t);
  a.neu({ title: 'Arzt', due: '2027-01-05', dueTime: '14:00', assignees: [1, 2, 3], remind: 'm60' });
  a.neu({ title: 'Paket', due: '2027-01-05', assignees: [2], remind: 'd1-18:00' });
  a.neu({ title: 'Fertig', due: '2027-01-05', dueTime: '14:00', assignees: [1], remind: 'm60' });
  a.fertig(3);
  assert.deepEqual(await a.um('2027-01-04', '17:59'), []);
  assert.deepEqual(await a.um('2027-01-04', '18:00'), ['Papa: Paket (Morgen fällig)']);
  assert.deepEqual(await a.um('2027-01-04', '18:01'), []);
  assert.deepEqual(await a.um('2027-01-05', '13:00'), ['Mama: Arzt (Heute fällig, 14:00 Uhr)', 'Papa: Arzt (Heute fällig, 14:00 Uhr)']);
  assert.deepEqual(await a.um('2027-01-05', '13:01'), []);
});

test('Erinnerung: nachholen, erneut versuchen, nichts Vergangenes', async (t) => {
  const a = aufbau(t);
  a.neu({ title: 'Spaet', due: '2027-01-04', dueTime: '13:00', assignees: [1], remind: 'm1440' }); // liegt schon zurueck
  a.neu({ title: 'Eins', due: '2027-01-04', dueTime: '13:00', assignees: [1], remind: 'm0' });
  a.push.antwort = { erfolgreich: 0, voruebergehend: true };
  assert.equal((await a.um('2027-01-04', '15:00')).length, 1);
  a.push.antwort = { erfolgreich: 0, voruebergehend: false };
  assert.equal((await a.um('2027-01-04', '15:01')).length, 1);
  assert.deepEqual(await a.um('2027-01-04', '15:02'), []);
  a.neu({ title: 'Zwei', due: '2027-01-05', dueTime: '01:00', assignees: [1], remind: 'm0' });
  assert.deepEqual(await a.um('2027-01-05', '13:01'), []); // aelter als 12 Stunden
});

test('Erinnerung: Serie im Wechsel und eigener Zeitpunkt', async (t) => {
  const a = aufbau(t);
  a.neu({ title: 'Müll', due: '2027-01-08', assignees: [1, 2], rotate: true, repeat: { unit: 'week', every: 1, days: [5] }, remind: 'custom', remindDate: '2027-01-06', remindTime: '17:30' });
  assert.equal(a.liste()[0].remind, 'd2-17:30');
  assert.deepEqual(await a.um('2027-01-06', '17:30'), ['Mama: Müll (Am 08.01.2027 fällig)']);
  assert.deepEqual(await a.um('2027-01-13', '17:30'), ['Papa: Müll (Am 15.01.2027 fällig)']);
  // Titel aendern verschickt nichts erneut
  const x = a.offen()[0];
  a.ruf('PUT /api/todos/:id', { title: 'Müll!', due: x.seriesDue, assignees: x.group, rotate: true, repeat: x.repeat, remind: 'custom', remindDate: '2027-01-06', remindTime: '17:30' }, x.id);
  assert.equal(a.offen()[0].remind, 'd2-17:30');
  assert.deepEqual(await a.um('2027-01-13', '17:31'), []);
  a.neu({ title: 'Ohne Datum', assignees: [2], remind: 'custom', remindDate: '2027-01-14', remindTime: '07:00' });
  assert.deepEqual(await a.um('2027-01-14', '07:00'), ['Papa: Ohne Datum (Erinnerung)']);
});

test('Ungueltige Eingaben', (t) => {
  const a = aufbau(t);
  const X = { title: 'X', due: '2027-01-05', assignees: [1] };
  const faelle = [
    [{ title: 'X', repeat: { unit: 'day', every: 1 } }, /Datum/],
    [{ ...X, repeat: { unit: 'week', every: 1, days: [] } }, /Wochentag/],
    [{ ...X, repeat: { unit: 'day', every: 0 } }, /ungültig/],
    [{ ...X, repeat: { unit: 'day', every: 1, until: '2027-01-04' } }, /Ende/],
    [{ ...X, remind: 'm15' }, /fehlt/],
    [{ ...X, remind: 'quatsch' }, /ungültig/],
    [{ ...X, assignees: [], remind: 'd0-08:00' }, /zuständige/],
    [{ ...X, remind: 'custom', remindDate: '2027-01-05' }, /Uhrzeit/],
    [{ ...X, remind: 'custom', remindDate: '2027-01-03', remindTime: '10:00' }, /vorbei/],
    [{ ...X, repeat: { unit: 'day', every: 1 }, remind: 'custom', remindDate: '2027-01-06', remindTime: '10:00' }, /davor/],
  ];
  for (const [d, muster] of faelle) assert.throws(() => a.neu(d), muster);
  assert.equal(a.liste().length, 0);
});
