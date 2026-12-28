'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { terminRouten } = require('../server/termine.js');
const { falte } = require('../server/suche.js');
const { aufbau, MAMA, PAPA, OPA, LENA, BEN } = require('./hilfe.js');

function suche(t) {
  const a = aufbau(t); // heute ist Montag, der 4. Januar 2027
  const r = terminRouten({ db: a.db, live: { melde() {} }, push: {}, ferien: { land: () => 'DE-NW', zwischen: () => [] }, anhaenge: a.anhaenge });
  const roh = (wer, q) => r['POST /api/events/search'].lauf({ daten: { q }, sitzung: { member: a.person(wer) } });
  const kurz = (l) => l.map((e) => `${e.title} ${e.start}`);
  return { ...a, neu: (wer, d) => a.neu(wer, { private: false, ...d }), roh, finde: (wer, q) => { const e = roh(wer, q); return [kurz(e.upcoming), kurz(e.past)]; } };
}

test('Suche: alle Felder, mehrere Worte, Umlaute, kommende vor vergangenen', (t) => {
  const a = suche(t);
  a.neu(MAMA, { title: 'Zahnarzt', start: '2027-02-10', members: [LENA], place: 'Bahnhofstraße 3, Köln', note: 'Röntgenbild mitnehmen' });
  a.neu(MAMA, { title: 'Zahnarzt', start: '2027-01-20', members: [BEN] });
  a.neu(MAMA, { title: 'ZAHNARZT alt', start: '2026-03-01', members: [MAMA] });
  a.neu(MAMA, { title: 'zahnarzt neuer', start: '2026-12-01', members: [MAMA] });
  a.neu(MAMA, { title: 'Turnen', start: '2027-01-04', startTime: '08:00', members: [LENA], pickupText: 'Oma Inge' });
  assert.deepEqual(a.finde(MAMA, 'zahnarzt'), [['Zahnarzt 2027-01-20', 'Zahnarzt 2027-02-10'], ['zahnarzt neuer 2026-12-01', 'ZAHNARZT alt 2026-03-01']]);
  assert.deepEqual(a.finde(MAMA, '  lena   Zahn ')[0], ['Zahnarzt 2027-02-10']);
  for (const q of ['koln', 'KÖLN', 'bahnhofstrasse', 'rontgen', 'Röntgen']) assert.deepEqual(a.finde(MAMA, q)[0], ['Zahnarzt 2027-02-10'], q);
  assert.deepEqual(a.finde(MAMA, 'inge')[0], ['Turnen 2027-01-04']); // heute zaehlt als kommend
  assert.deepEqual(a.finde(MAMA, 'gibtesnicht'), [[], []]);
  for (const q of ['', ' a ', 'x'.repeat(101), null, 5, {}]) assert.throws(() => a.roh(MAMA, q), { status: 400 });
  assert.deepEqual(a.finde(MAMA, '% _'), [[], []]);
  // Dieselbe Form wie im Kalender, damit die Dialoge damit arbeiten koennen
  const [treffer] = a.roh(MAMA, 'rontgen').upcoming;
  assert.deepEqual(treffer, a.liste(MAMA).find((e) => e.id === treffer.id));
});

test('Suche: Fremdes Privates erscheint nicht und wird nicht gezaehlt', (t) => {
  const a = suche(t);
  a.neu(MAMA, { title: 'Geheim Geschenk', members: [MAMA], private: true });
  a.neu(MAMA, { title: 'Geheim offen', members: [MAMA], private: false });
  a.neu(LENA, { title: 'Geheim Kind', members: [LENA] });
  const zahl = (wer) => { const e = a.roh(wer, 'geheim'); return [e.upcoming.length, e.upcomingTotal]; };
  assert.deepEqual([zahl(MAMA), zahl(PAPA), zahl(OPA), zahl(LENA)], [[3, 3], [2, 2], [0, 0], [1, 1]]);
  assert.deepEqual(a.finde(PAPA, 'geschenk'), [[], []]);
  // Auch der Name eines Anhangs verraet nichts
  const id = a.neu(MAMA, { title: 'Privat', members: [MAMA], private: true });
  const f = a.db.prepare("INSERT INTO files (stored, name, type, size, uploaded_by, created_at) VALUES ('x', 'Vertrag.pdf', 'application/pdf', 1, 1, 1)").run().lastInsertRowid;
  a.db.prepare('INSERT INTO event_files (event_id, file_id) VALUES (?, ?)').run(id, f);
  assert.deepEqual([a.roh(MAMA, 'vertrag').upcomingTotal, a.roh(PAPA, 'vertrag').upcomingTotal], [1, 0]);
});

test('Suche: Serien einmal, Geburtstage, Obergrenze', (t) => {
  const a = suche(t);
  const serie = a.neu(MAMA, { title: 'Chor', start: '2026-11-02', members: [MAMA], repeat: { unit: 'week', every: 1, days: [1], until: null } });
  assert.deepEqual(a.finde(MAMA, 'chor'), [['Chor 2027-01-04'], []]);
  a.db.prepare("INSERT INTO event_exceptions (event_id, occurrence) VALUES (?, '2027-01-04')").run(serie);
  assert.deepEqual(a.finde(MAMA, 'chor')[0], ['Chor 2027-01-11']);
  a.db.prepare("UPDATE events SET repeat_until = '2027-01-05' WHERE id = ?").run(serie);
  assert.deepEqual(a.finde(MAMA, 'chor'), [[], ['Chor 2026-12-28']]);
  a.neu(MAMA, { title: 'Lager', start: '2027-01-02', end: '2027-01-06', startTime: '', members: [MAMA] });
  assert.deepEqual(a.finde(MAMA, 'lager')[0], ['Lager 2027-01-02']); // laeuft noch
  a.db.prepare("UPDATE members SET birth_date = '2017-03-05' WHERE id = ?").run(LENA);
  assert.deepEqual(a.roh(OPA, 'lena geburtstag').upcoming.map((e) => [e.id, e.start]), [[`m${LENA}`, '2027-03-05']]);
  for (let i = 0; i < 55; i++) a.neu(MAMA, { title: 'Viel', members: [MAMA] });
  const e = a.roh(MAMA, 'viel');
  assert.deepEqual([e.upcoming.length, e.upcomingTotal], [50, 55]);
});

test('Suche: Server und App vergleichen gleich', () => {
  const quelle = fs.readFileSync(path.join(__dirname, '../public/suche.js'), 'utf8').match(/^const falte = (.*);$/m)[1];
  assert.equal(quelle, falte.toString());
});
