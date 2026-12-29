'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { aufbau, MAMA, PAPA, LENA, OPA } = require('./hilfe.js');
const { einkaufRouten } = require('../server/listen.js');
const { packRouten } = require('../server/packlisten.js');
const { terminlistenRouten } = require('../server/terminlisten.js');
const { neueErinnerungen } = require('../server/erinnerung.js');
const { neueVorgaenge } = require('../server/vorgang.js');
const { zeitpunkt } = require('../server/zeit.js');

const status = (n) => (f) => f.status === n;
function einkaufen(t) {
  const a = aufbau(t); // heute ist Montag, der 4. Januar 2027
  const live = { melde() {} };
  const r = { ...einkaufRouten({ db: a.db, live }), ...packRouten({ db: a.db, live }), ...terminlistenRouten({ db: a.db, live }) };
  const ruf = (name, wer, daten = {}, id = null) => r[name].lauf({ daten, id, sitzung: { member: a.person(wer) } });
  const post = [];
  const push = { bereit: true, abosVon: (p) => ([MAMA, PAPA, LENA].includes(p) ? [p] : []), async senden([p], i) { post.push([p, i.title, i.body, i.pfad]); return { erfolgreich: 1 }; } };
  const erinnerungen = neueErinnerungen({ db: a.db, push });
  return { ...a, ruf,
    termin: (wer, d) => a.neu(wer, { private: false, remind: null, ...d }),
    liste: (name) => ruf('POST /api/shopping/lists', MAMA, { name }).id,
    artikel: (id, text) => ruf('POST /api/shopping/lists/:id/items', MAMA, { text, amount: '' }, id),
    haenge: (wer, termin, add, remove = []) => ruf('PUT /api/events/:id/lists', wer, { add, remove }, termin),
    an: (wer, id) => ruf('GET /api/shopping', wer).lists.find((l) => l.id === id).events.map((x) => [x.id, x.date, x.remind]),
    async um(tag, zeit) { t.mock.timers.setTime(zeitpunkt(tag, zeit)); await erinnerungen.takt(Date.now()); return post.splice(0).sort((x, y) => x[0] - y[0]); } };
}

test('Einkaufslisten am Termin: mehrere je Termin, eine Liste an mehreren Terminen, Loeschen laesst die Liste stehen', (t) => {
  const a = einkaufen(t);
  const [e1, e2] = [a.termin(MAMA, { title: 'Grillen', start: '2027-01-09', end: '2027-01-09', members: [MAMA] }), a.termin(MAMA, { title: 'Feier', start: '2027-01-11', end: '2027-01-11', members: [MAMA] })];
  const [l1, l2] = [a.liste('Getraenke'), a.liste('Fleisch')];
  a.haenge(MAMA, e1, [{ id: l1, remind: true }, { id: l2, remind: false }]);
  a.haenge(PAPA, e2, [{ id: l1 }]);
  a.haenge(MAMA, e1, [{ id: l1 }]); // ohne Angabe bleibt die Erinnerung, doppelt haengt nichts
  assert.deepEqual([a.an(MAMA, l1), a.an(MAMA, l2)], [[[e1, '2027-01-09', true], [e2, '2027-01-11', false]], [[e1, '2027-01-09', false]]]);
  a.haenge(MAMA, e1, [], [l2]);
  assert.deepEqual(a.an(MAMA, l2), []);
  a.db.prepare('DELETE FROM events WHERE id = ?').run(e1);
  assert.deepEqual(a.an(MAMA, l1), [[e2, '2027-01-11', false]]);
  a.ruf('DELETE /api/shopping/lists/:id', MAMA, {}, l1);
  assert.equal(a.db.prepare('SELECT count(*) AS n FROM event_lists').get().n, 0);
  assert.throws(() => a.haenge(MAMA, e2, [{ id: l1 }]), status(404));
  assert.throws(() => a.haenge(MAMA, 9999, [{ id: l2 }]), status(404));
  assert.throws(() => a.haenge(MAMA, e2, 'x'), status(400));
});

test('Einkaufslisten am Termin: Wer ihn nicht sehen darf, erfaehrt nichts und ordnet nichts zu', (t) => {
  const a = einkaufen(t);
  const e = a.termin(MAMA, { title: 'Ueberraschung', start: '2027-01-09', end: '2027-01-09', members: [MAMA], private: true });
  const l = a.liste('Geschenke');
  a.haenge(MAMA, e, [{ id: l, remind: true }]);
  for (const wer of [PAPA, LENA, OPA]) {
    assert.deepEqual(a.an(wer, l), []);
    assert.throws(() => a.haenge(wer, e, [], [l]), status(404));
  }
  assert.deepEqual(a.an(MAMA, l).length, 1);
});

test('Einkaufslisten am Termin: Erinnerung am Vorabend, nur an Eingetragene, nur wenn etwas offen ist', async (t) => {
  const a = einkaufen(t);
  const e = a.termin(MAMA, { title: 'Wocheneinkauf', start: '2027-01-09', end: '2027-01-09', members: [PAPA], repeat: { unit: 'week', every: 1, days: [6], until: '' } });
  const l = a.liste('Supermarkt');
  a.haenge(MAMA, e, [{ id: l, remind: true }]);
  assert.deepEqual(await a.um('2027-01-08', '18:00'), []); // leer
  for (const x of ['Milch', 'Brot', 'Eier', 'Mehl', 'Salz']) a.artikel(l, x);
  assert.deepEqual(await a.um('2027-01-15', '18:00'), [[PAPA, 'Einkaufsliste „Supermarkt“ für morgen', 'Noch offen: Milch, Brot, Eier, Mehl und 1 weitere', `/?ansicht=einkauf&liste=${l}`]]);
  assert.deepEqual(await a.um('2027-01-15', '18:01'), []);
  a.haenge(MAMA, e, [{ id: l, remind: false }]);
  assert.deepEqual(await a.um('2027-01-22', '18:00'), []);
});

test('Einkaufslisten am Termin: Ein einzelner Termin einer Serie behaelt die Listen und bekommt gewaehlte Packlisten', (t) => {
  const a = einkaufen(t);
  const e = a.termin(MAMA, { title: 'Training', start: '2027-01-09', end: '2027-01-09', members: [MAMA], repeat: { unit: 'week', every: 1, days: [6], until: '' } });
  const l = a.liste('Snacks');
  a.haenge(MAMA, e, [{ id: l, remind: true }]);
  const pack = (name) => a.ruf('POST /api/packs', MAMA, { name, template: false, from: null, event: { id: e }, remind: true }).id;
  const [p1] = [pack('Tasche'), pack('Baelle')];
  const { id: neu } = a.aendere(MAMA, e, { title: 'Turnier', start: '2027-01-16', end: '2027-01-16', members: [MAMA], private: false, remind: null, scope: 'one', occurrence: '2027-01-16', copyPacks: [{ id: p1, remind: false }] });
  assert.deepEqual(a.an(MAMA, l).map((x) => [x[0], x[2]]), [[e, true], [neu, true]]);
  assert.deepEqual(a.db.prepare('SELECT name, remind FROM pack_lists WHERE event_id = ?').all(neu).map((x) => ({ ...x })), [{ name: 'Tasche', remind: 0 }]);
});

test('Vorgaenge: gleiche Kennung wirkt einmal, Abgelehntes darf wiederkommen, ohne Kennung bleibt alles wie bisher', async () => {
  let uhr = 0; let n = 0;
  const v = neueVorgaenge({ jetzt: () => uhr });
  const K = 'a'.repeat(32);
  const los = (wer, k, inhalt) => v(wer, k, inhalt, async () => ({ n: ++n }));
  const [a, b] = await Promise.all([los(1, K, 'x'), los(1, K, 'x')]);
  assert.deepEqual([a, b, n], [{ n: 1 }, { n: 1 }, 1]);
  await los(2, K, 'x'); await los(1, K, 'y'); await los(1, 'kurz', 'x'); await los(1, undefined, 'x');
  assert.equal(n, 5);
  uhr = 11 * 60000;
  await los(1, K, 'x');
  assert.equal(n, 6);
  let erst = true;
  const heikel = () => v(1, 'b'.repeat(32), 'z', async () => { if (erst) { erst = false; throw new Error('nein'); } return 'ja'; });
  await assert.rejects(heikel);
  assert.equal(await heikel(), 'ja');
});
