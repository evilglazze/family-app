'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { feiertage, LAENDER } = require('../server/feiertage.js');
const { geburtstageZwischen } = require('../server/geburtstage.js');
const { neueFerien } = require('../server/ferien.js');
const { zeitpunkt } = require('../server/zeit.js');
const { aufbau, MAMA, PAPA, OPA, LENA, BEN } = require('./hilfe.js');

const kategorie = (a) => a.db.prepare("SELECT id FROM event_categories WHERE fixed = 'birthday'").get().id;
const oma = (a, d) => ({ title: 'Oma', category: kategorie(a), birthDate: '1952-01-10', members: [MAMA, PAPA, LENA], ...d });

test('Feiertage: Nordrhein-Westfalen wie in der amtlichen Liste, Unterschiede je Land', () => {
  assert.deepEqual(feiertage('2027-01-01', '2028-12-31', 'DE-NW').map((f) => f.date), [
    '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-17', '2027-05-27', '2027-10-03', '2027-11-01', '2027-12-25', '2027-12-26',
    '2028-01-01', '2028-04-14', '2028-04-17', '2028-05-01', '2028-05-25', '2028-06-05', '2028-06-15', '2028-10-03', '2028-11-01', '2028-12-25', '2028-12-26']);
  const hat = (land, name) => feiertage('2027-01-01', '2027-12-31', land).find((f) => f.name === name)?.date;
  assert.equal(hat('DE-SN', 'Buß- und Bettag'), '2027-11-17');
  assert.equal(hat('DE-NI', 'Reformationstag'), '2027-10-31');
  assert.equal(hat('DE-NI', 'Fronleichnam'), undefined);
  assert.equal(Object.keys(LAENDER).length, 16);
  assert.deepEqual(feiertage('2026-12-26', '2027-01-01', 'DE-NW').map((f) => f.date), ['2026-12-26', '2027-01-01']);
});

test('Geburtstage: jaehrlich, 29. Februar, nicht vor der Geburt', () => {
  assert.deepEqual(geburtstageZwischen('2000-02-29', '2027-01-01', '2028-12-31'), ['2027-02-28', '2028-02-29']);
  assert.deepEqual(geburtstageZwischen('2026-06-01', '2025-01-01', '2027-12-31'), ['2026-06-01', '2027-06-01']);
  assert.deepEqual(geburtstageZwischen('1952-03-10', '2027-03-11', '2028-03-09'), []);
});

test('Geburtstag ohne Konto: Alter, Jahr unbekannt, Rechte, keine Sofort-Nachricht', (t) => {
  const a = aufbau(t);
  const id = a.neu(MAMA, oma(a));
  assert.deepEqual(a.leere(), []);
  const titel = (wer, bis = '2028-01-31') => a.liste(wer, '2027-02-01', bis).map((e) => [e.start, e.title]);
  assert.equal(a.liste(PAPA)[0].title, 'Oma wird 75');
  assert.deepEqual(titel(LENA), [['2028-01-10', 'Oma wird 76']]);
  assert.deepEqual(a.liste(OPA), []);
  assert.equal(a.liste(LENA)[0].canEdit, false);
  assert.throws(() => a.aendere(LENA, id, oma(a)), { status: 403 });
  assert.throws(() => a.aendere(OPA, id, oma(a)), { status: 404 });
  a.aendere(PAPA, id, oma(a, { title: 'Oma Inge', yearUnknown: true, birthDate: '1952-02-29' }));
  assert.deepEqual(a.liste(MAMA).map((e) => [e.start, e.title, e.birthday]), [['2027-02-28', 'Geburtstag von Oma Inge', { name: 'Oma Inge', date: '2000-02-29', yearKnown: false }]]);
  for (const [d, muster] of [[{ title: '' }, /Namen/], [{ birthDate: '' }, /Geburtsdatum/], [{ birthDate: '2027-01-05' }, /Zukunft/], [{ members: [] }, /für wen/], [{ members: [BEN] }, /Anmeldung/]]) {
    assert.throws(() => a.neu(MAMA, oma(a, d)), muster);
  }
  const termin = a.neu(MAMA, {});
  assert.throws(() => a.aendere(MAMA, termin, { title: 'T', start: '2027-01-05', members: [MAMA], category: kategorie(a) }), { status: 400 });
  // Auch "nur diesen" loescht den ganzen Geburtstag
  a.loesche(PAPA, id, { scope: 'one', occurrence: '2027-02-28' });
  assert.equal(a.liste(MAMA).length, 1);
});

test('Erinnerung an Geburtstage: Vorabend und Morgen, abschaltbar, nicht ans Geburtstagskind', async (t) => {
  const a = aufbau(t);
  a.neu(MAMA, oma(a));
  a.db.prepare("UPDATE members SET birth_date = '2016-01-20' WHERE id = ?").run(LENA);
  a.db.prepare('UPDATE members SET birthday_reminders = 0 WHERE id = ?').run(PAPA);
  const nach = (l) => l.sort((x, y) => x[0] - y[0]);
  assert.deepEqual(await a.um('2027-01-09', '17:59'), []);
  assert.deepEqual(nach(await a.um('2027-01-09', '18:00')), [[MAMA, 'Oma wird 75', 'Morgen'], [LENA, 'Oma wird 75', 'Morgen']]);
  assert.deepEqual(await a.um('2027-01-09', '18:01'), []);
  assert.deepEqual(nach(await a.um('2027-01-10', '08:00')), [[MAMA, 'Oma wird 75', 'Heute'], [LENA, 'Oma wird 75', 'Heute']]);
  assert.deepEqual(nach(await a.um('2027-01-19', '18:00')), [[MAMA, 'Lena wird 11', 'Morgen'], [OPA, 'Lena wird 11', 'Morgen'], [BEN, 'Lena wird 11', 'Morgen']]);
  assert.equal((await a.um('2027-01-20', '08:00')).length, 3);
  assert.deepEqual(await a.um('2027-01-20', '08:01'), []);
});

test('Ohne Bundesland: bundesweite Feiertage, keine Ferien. Bisher Geladenes gilt weiter', async (t) => {
  const a = aufbau(t);
  const f = neueFerien({ db: a.db, live: { melde() {} }, hole: async () => assert.fail('ohne Bundesland nichts abrufen') });
  assert.deepEqual([f.land(), f.istFaellig()], [null, false]);
  await f.laden();
  assert.deepEqual(feiertage('2027-01-01', '2027-12-31', null).map((x) => x.name), ['Neujahr', 'Karfreitag', 'Ostermontag', 'Tag der Arbeit', 'Christi Himmelfahrt', 'Pfingstmontag', 'Tag der Deutschen Einheit', '1. Weihnachtstag', '2. Weihnachtstag']);
  a.db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('ferien_land', 'DE-HE')").run();
  assert.equal(f.land(), 'DE-HE');
});

test('Ferien: laden, behalten bei Ausfall, unerwartete Antworten, Wechsel des Landes', async (t) => {
  const a = aufbau(t);
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const eintrag = (start, ende, text = 'Osterferien') => ({ startDate: start, endDate: ende, name: [{ language: 'EN', text: 'x' }, { language: 'DE', text }] });
  let antwort = () => [eintrag('2027-03-22', '2027-04-02')];
  const aufrufe = [];
  const live = [];
  a.db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('land', 'DE-NW')").run();
  const f = neueFerien({ db: a.db, live: { melde: (b) => live.push(b) }, hole: async (...x) => { aufrufe.push(x); return antwort(); } });
  const da = () => f.zwischen('2027-01-01', '2027-12-31').map((v) => v.start);
  assert.equal(f.istFaellig(), true);
  await f.laden();
  assert.deepEqual(aufrufe, [['DE-NW', '2027-01-01', '2029-12-30']]);
  assert.deepEqual([da(), f.istFaellig(), live], [['2027-03-22'], false, ['events', 'timetable', 'settings']]);
  for (const schlecht of [() => { throw new Error('weg'); }, () => [], () => ({}), () => [eintrag('2027-03-22', '2027-03-01')], () => [{ ...eintrag('2027-03-22', '2027-04-02'), name: 'x' }]]) {
    antwort = schlecht;
    await f.laden();
    assert.deepEqual(da(), ['2027-03-22']);
  }
  const jetzt = Date.now();
  const TAG = 24 * 3600 * 1000;
  assert.equal(f.istFaellig(jetzt + 3600 * 1000), false); // erst nach sechs Stunden wieder
  assert.equal(f.istFaellig(jetzt + 31 * TAG), true);
  // Verschobene Ferien ersetzen die alten
  antwort = () => [eintrag('2027-03-29', '2027-04-09')];
  await f.laden();
  assert.deepEqual(da(), ['2027-03-29']);
  antwort = () => [eintrag('2027-03-30', '2027-04-10', 'Ferien')];
  await f.routen['PUT /api/settings'].lauf({ daten: { region: 'DE-BY' } });
  await f.laden();
  assert.deepEqual(da(), ['2027-03-30']);
  assert.equal(aufrufe.at(-1)[0], 'DE-BY');
  assert.equal(zeitpunkt('2027-01-04', '12:00') <= jetzt, true);
});
