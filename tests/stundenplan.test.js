'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { stundenplanRouten } = require('../server/stundenplan.js');
const { aufbau, MAMA, OPA, LENA, BEN } = require('./hilfe.js');

const ZEITEN = [{ start: '08:00', end: '08:45' }, { start: '08:45', end: '09:30' }, { start: '09:50', end: '10:35' }];
const f = (day, period, subject, mehr) => ({ day, period, subject, ...mehr });

function plaene(t) {
  const a = aufbau(t);
  const ferien = { land: () => 'DE-NW', zwischen: (von, bis) => [{ start: '2027-03-22', end: '2027-04-02', name: 'Osterferien' }].filter((x) => x.start <= bis && x.end >= von) };
  const routen = stundenplanRouten({ db: a.db, live: { melde() {} }, ferien });
  const ruf = (name, wer, daten = {}, id = null, query = '') => routen[name].lauf({ daten, id, query: new URLSearchParams(query), sitzung: { member: a.person(wer) } });
  return {
    ...a, ruf,
    lege: (d) => ruf('POST /api/timetables', MAMA, { memberId: LENA, validFrom: '2026-08-01', periods: ZEITEN, lessons: [], ...d }).id,
    tag: (datum, wer = LENA) => ruf('GET /api/timetable', OPA, {}, null, `from=${datum}&to=${datum}`).school.days.find((x) => x.memberId === wer),
    aendere: (wer, d) => ruf('PUT /api/timetable/change', wer, { memberId: LENA, date: '2027-01-11', period: 1, text: '', ...d }),
  };
}

test('Es gilt der Plan mit dem spaetesten Beginn, Ferien und Feiertage sind leer', (t) => {
  const a = plaene(t);
  a.lege({ lessons: [f(1, 1, 'Mathe', { room: '12', bring: 'Zirkel' }), f(1, 3, 'Sport')] });
  a.lege({ validFrom: '2027-02-01', lessons: [f(1, 2, 'Deutsch')] });
  assert.deepEqual(a.tag('2027-01-11').lessons, [
    { period: 1, subject: 'Mathe', room: '12', teacher: '', bring: 'Zirkel', start: '08:00', end: '08:45', change: null },
    { period: 3, subject: 'Sport', room: '', teacher: '', bring: '', start: '09:50', end: '10:35', change: null }]);
  assert.deepEqual(a.tag('2027-01-12').lessons, []);
  assert.deepEqual(a.tag('2027-02-01').lessons.map((s) => s.subject), ['Deutsch']);
  assert.deepEqual(a.tag('2026-07-27').lessons, []); // vor dem ersten Plan
  assert.equal(a.tag('2027-03-22').free, 'Osterferien');
  assert.deepEqual(a.tag('2027-03-22').lessons, []);
  assert.equal(a.tag('2027-03-29').free, 'Ostermontag'); // Feiertag geht vor
  assert.equal(a.tag('2027-05-17').free, 'Pfingstmontag');
});

test('Aenderung gilt fuer einen Tag, eintragen duerfen Verwalter und das Kind selbst', (t) => {
  const a = plaene(t);
  a.lege({ lessons: [f(1, 1, 'Mathe'), f(1, 2, 'Deutsch')] });
  a.lege({ memberId: BEN, lessons: [f(1, 1, 'Musik')] });
  a.aendere(LENA, { kind: 'cancelled' });
  a.aendere(MAMA, { period: 2, kind: 'changed', text: 'Frau Klein, Raum 5' });
  assert.deepEqual(a.tag('2027-01-11').lessons.map((s) => s.change), [{ kind: 'cancelled', text: '' }, { kind: 'changed', text: 'Frau Klein, Raum 5' }]);
  assert.deepEqual(a.tag('2027-01-18').lessons.map((s) => s.change), [null, null]);
  assert.equal(a.tag('2027-01-11', BEN).lessons[0].change, null);
  a.aendere(LENA, { kind: null });
  assert.equal(a.tag('2027-01-11').lessons[0].change, null);
  assert.throws(() => a.aendere(OPA, { kind: 'cancelled' }), { status: 403 });
  assert.throws(() => a.aendere(LENA, { memberId: BEN, kind: 'cancelled' }), { status: 403 });
  for (const [d, status] of [[{ kind: 'x' }, 400], [{ kind: 'changed' }, 400], [{ kind: 'cancelled', period: 3 }, 409], [{ kind: 'cancelled', date: '2027-03-22' }, 409], [{ kind: 'cancelled', date: '2027-01-12' }, 409]]) {
    assert.throws(() => a.aendere(MAMA, d), { status }, JSON.stringify(d));
  }
});

test('Ganzer Tag entfaellt: fuer mehrere, mit Grund, wieder zuruecknehmbar', (t) => {
  const a = plaene(t);
  a.lege({ lessons: [f(1, 1, 'Mathe'), f(1, 2, 'Deutsch')] });
  a.lege({ memberId: BEN, lessons: [f(1, 1, 'Musik')] });
  const tag = (wer, d) => a.ruf('PUT /api/timetable/day', wer, { memberIds: [LENA], date: '2027-01-11', cancelled: true, text: 'Ferientag', ...d });
  const arten = (wer) => a.tag('2027-01-11', wer).lessons.map((s) => s.change && `${s.change.kind} ${s.change.text}`);
  tag(MAMA, { memberIds: [LENA, BEN, OPA] }); // Opa hat keinen Plan
  assert.deepEqual([arten(LENA), arten(BEN)], [['cancelled Ferientag', 'cancelled Ferientag'], ['cancelled Ferientag']]);
  tag(LENA, { cancelled: false });
  assert.deepEqual([arten(LENA), arten(BEN)], [[null, null], ['cancelled Ferientag']]);
  a.aendere(LENA, { kind: 'changed', text: 'Raum 5' });
  tag(LENA, { cancelled: false });
  assert.deepEqual(arten(LENA), ['changed Raum 5', null]);
  assert.throws(() => tag(LENA, { memberIds: [LENA, BEN] }), { status: 403 });
  assert.throws(() => tag(OPA), { status: 403 });
  assert.throws(() => tag(MAMA, { date: '2027-03-22' }), { status: 409 });
  assert.throws(() => tag(MAMA, { date: '2027-01-12' }), { status: 409 });
  assert.throws(() => tag(MAMA, { cancelled: 'x' }), { status: 400 });
});

test('Plan speichern: Pruefungen, Ersetzen, Mitglied entfernen', (t) => {
  const a = plaene(t);
  const id = a.lege({ lessons: [f(1, 1, 'Mathe')] });
  for (const [d, muster] of [[{}, /schon/], [{ validFrom: '' }, /ab wann/], [{ memberId: 99 }, /für wen/], [{ periods: [] }, /1 bis 12/],
    [{ periods: [{ start: '08:00', end: '07:00' }] }, /endet vor/], [{ periods: [ZEITEN[1], ZEITEN[0]] }, /bevor/], [{ periods: [{ start: '08:00' }] }, /Beginn und Ende/],
    [{ lessons: [f(6, 1, 'X')] }, /Ungültig/], [{ lessons: [f(1, 4, 'X')] }, /Ungültig/], [{ lessons: [f(1, 1, 'X'), f(1, 1, 'Y')] }, /Ungültig/], [{ lessons: [f(1, 1, ' ')] }, /Fach/]]) {
    assert.throws(() => a.lege({ ...(Object.keys(d).length && { validFrom: '2027-05-01' }), ...d }), muster);
  }
  a.ruf('PUT /api/timetables/:id', MAMA, { validFrom: '2026-08-01', periods: ZEITEN.slice(0, 2), lessons: [f(2, 2, 'Kunst')] }, id);
  const [p] = a.ruf('GET /api/timetables', MAMA).timetables;
  assert.deepEqual([p.periods.length, p.lessons.map((l) => l.subject), p.memberId], [2, ['Kunst'], LENA]);
  a.db.prepare('DELETE FROM members WHERE id = ?').run(LENA);
  assert.deepEqual(['timetables', 'timetable_periods', 'timetable_lessons'].map((x) => a.db.prepare(`SELECT count(*) AS n FROM ${x}`).get().n), [0, 0, 0]);
});

test('Faecherliste: anlegen, umbenennen samt Plaenen, loeschen ohne Plaene', (t) => {
  const a = plaene(t);
  const faecher = () => a.ruf('GET /api/timetables', MAMA).subjects;
  const imPlan = () => a.ruf('GET /api/timetables', MAMA).timetables.flatMap((p) => p.lessons.map((l) => l.subject));
  assert.ok(faecher().includes('GU (Gesamtunterricht)'));
  const anzahl = faecher().length;
  a.lege({ lessons: [f(1, 1, 'Mathe'), f(2, 1, 'mathe'), f(3, 1, 'Sport')] });
  a.lege({ memberId: BEN, lessons: [f(1, 1, 'Mathe')] });
  a.ruf('POST /api/subjects', MAMA, { name: '  Töpfern ' });
  assert.ok(faecher().includes('Töpfern'));
  assert.equal(faecher().length, anzahl + 1);
  assert.deepEqual(faecher(), [...faecher()].sort((x, y) => x.localeCompare(y, 'de')));
  for (const name of ['töpfern', 'MATHE']) assert.throws(() => a.ruf('POST /api/subjects', MAMA, { name }), { status: 409 });
  for (const name of ['', '  ', 5, 'x'.repeat(41)]) assert.throws(() => a.ruf('POST /api/subjects', MAMA, { name }), { status: 400 });
  a.ruf('PUT /api/subjects', MAMA, { from: 'Mathe', name: 'Mathematik' });
  assert.deepEqual(imPlan().sort(), ['Mathematik', 'Mathematik', 'Mathematik', 'Sport']);
  a.ruf('PUT /api/subjects', MAMA, { from: 'Mathematik', name: 'MATHEMATIK' }); // nur andere Schreibweise
  assert.throws(() => a.ruf('PUT /api/subjects', MAMA, { from: 'Sport', name: 'Mathematik' }), { status: 409 });
  assert.throws(() => a.ruf('PUT /api/subjects', MAMA, { from: 'Mathe', name: 'X' }), { status: 404 });
  a.ruf('DELETE /api/subjects', MAMA, { name: 'Sport' });
  assert.equal(faecher().includes('Sport'), false);
  assert.ok(imPlan().includes('Sport'));
  assert.throws(() => a.ruf('DELETE /api/subjects', MAMA, { name: 'Sport' }), { status: 404 });
});
