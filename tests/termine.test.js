'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { termine } = require('../server/termine.js');
const { aufbau, MAMA, PAPA, OPA, LENA, BEN } = require('./hilfe.js');

const wer = (a) => [MAMA, PAPA, OPA, LENA].filter((p) => a.liste(p).length);
const DATEN = { title: 'T', start: '2027-01-05', startTime: '10:00', members: [] };

test('Privat: nur Betroffene, auch nicht Verwalter oder Anlegende', (t) => {
  const a = aufbau(t);
  const id = a.neu(MAMA, { members: [PAPA] });
  assert.deepEqual(wer(a), [PAPA]);
  for (const p of [MAMA, OPA, LENA]) {
    assert.throws(() => a.aendere(p, id, { ...DATEN, members: [p] }), { status: 404 });
    assert.throws(() => a.loesche(p, id), { status: 404 });
  }
  assert.deepEqual(a.live, [['events', [PAPA]]]);
  a.aendere(PAPA, id, { ...DATEN, members: [PAPA, OPA] });
  assert.deepEqual(wer(a), [PAPA, OPA]);
  // Wer herausfaellt, erfaehrt noch, dass er neu laden soll
  a.live.length = 0;
  a.aendere(OPA, id, { ...DATEN, members: [PAPA] });
  assert.deepEqual([wer(a), a.live], [[PAPA], [['events', [PAPA, OPA]]]]);
});

test('Nicht privat: Verwaltende sehen und aendern alles, andere nur als Betroffene', (t) => {
  const a = aufbau(t);
  const id = a.neu(MAMA, { members: [BEN], private: false }); // Ben hat kein Konto
  assert.deepEqual(wer(a), [MAMA, PAPA]);
  assert.deepEqual(a.live.at(-1), ['events', [MAMA, PAPA, BEN]]);
  for (const p of [OPA, LENA]) assert.throws(() => a.aendere(p, id, { ...DATEN, members: [p], private: false }), { status: 404 });
  const [e] = a.liste(PAPA);
  assert.deepEqual([e.canEdit, e.readAlong, e.private], [true, true, false]);
  // Nicht Eingetragene koennen ihn nicht fuer sich und andere verstecken
  assert.throws(() => a.aendere(PAPA, id, { ...DATEN, members: [BEN, OPA], private: true }), { status: 403 });
  a.leere();
  a.aendere(PAPA, id, { ...DATEN, start: '2027-01-06', members: [OPA], private: false });
  assert.deepEqual(a.leere().map(([p]) => p), [OPA]); // Nachricht nur an Eingetragene, nicht an Mama
  a.aendere(OPA, id, { ...DATEN, members: [OPA], private: true });
  assert.deepEqual([wer(a), a.live.at(-1)], [[OPA], ['events', [MAMA, PAPA, OPA]]]); // Mama und Papa sollen neu laden
  assert.throws(() => a.loesche(MAMA, id), { status: 404 });
  // Aeltere Apps ohne das Feld lassen es, wie es ist
  a.aendere(OPA, id, { ...DATEN, members: [OPA] });
  assert.deepEqual(wer(a), [OPA]);
  a.aendere(OPA, id, { ...DATEN, members: [OPA], private: false });
  assert.deepEqual(wer(a), [MAMA, PAPA, OPA]);
  assert.throws(() => a.aendere(OPA, id, { ...DATEN, members: [OPA], private: 1 }), { status: 400 });
});

test('Privat gilt auch fuer Erinnerungen, Serien und Anhaenge', async (t) => {
  const a = aufbau(t);
  const s = { ...DATEN, members: [PAPA], private: true, remind: 'm60', repeat: { unit: 'week', every: 1, days: [2] } };
  const id = a.neu(PAPA, s);
  a.aendere(PAPA, id, { ...s, repeat: null, scope: 'one', occurrence: '2027-01-12', start: '2027-01-13' });
  assert.deepEqual(wer(a), [PAPA]);
  a.leere();
  assert.deepEqual((await a.um('2027-01-05', '09:00')).map(([p]) => p), [PAPA]);
  a.neu(MAMA, { ...DATEN, title: 'Offen', start: '2027-01-07', members: [LENA], private: false, remind: 'm60' });
  a.leere();
  assert.deepEqual((await a.um('2027-01-07', '09:00')).map(([p]) => p), [LENA]); // Eltern sehen ihn, werden aber nicht erinnert
});

test('Entfernte Person bei offenen Terminen: bleibt, solange noch jemand eingetragen ist', (t) => {
  const a = aufbau(t);
  const nurOpa = a.neu(MAMA, { members: [OPA], private: false });
  a.neu(MAMA, { members: [OPA, BEN], private: false });
  assert.deepEqual(termine({ db: a.db }).nurVon(OPA), [nurOpa]);
});

test('Umstellung: Was ein Verwaltender bisher nicht sah, wird privat', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { MIGRATIONEN } = require('../server/db.js');
  const schritt = MIGRATIONEN.findIndex((m) => m.includes('ALTER TABLE events ADD COLUMN private'));
  const db = new DatabaseSync(':memory:');
  for (const m of MIGRATIONEN.slice(0, schritt)) db.exec(m);
  for (const [id, rolle, kind, pw] of [[1, 'admin', 0, 'x'], [2, 'admin', 0, 'x'], [3, 'member', 0, 'x'], [4, 'member', 1, 'x'], [5, 'admin', 0, null]]) {
    db.prepare("INSERT INTO members (id, name, color, role, is_child, username, password, created_at) VALUES (?, 'x', 'sand', ?, ?, ?, ?, 1)").run(id, rolle, kind, pw && `u${id}`, pw);
  }
  const neu = (id, von, wer, abholer = null) => {
    db.prepare("INSERT INTO events (id, title, start_date, end_date, place, note, pickup_text, pickup_member, created_by) VALUES (?, 'T', '2027-01-01', '2027-01-01', '', '', '', ?, ?)").run(id, abholer, von);
    for (const w of wer) db.prepare('INSERT INTO event_members VALUES (?, ?)').run(id, w);
  };
  neu(1, 1, [1, 2]); neu(2, 1, [1]); neu(3, 1, [1], 2); neu(4, 4, [4]); neu(5, null, [2, 3]); neu(6, 3, [3]);
  db.exec(MIGRATIONEN[schritt]);
  assert.deepEqual(db.prepare('SELECT id FROM events WHERE private = 1 ORDER BY id').all().map((z) => z.id), [2, 5, 6]);
  db.close();
});

test('Wer abholt, sieht den Termin und wird benachrichtigt', (t) => {
  const a = aufbau(t);
  a.neu(MAMA, { members: [BEN, MAMA], pickupMember: OPA });
  assert.deepEqual(wer(a), [MAMA, OPA]);
  assert.deepEqual(a.leere(), [[BEN, 'Neuer Termin: T', 'Morgen, 10:00 · von Mama'], [OPA, 'Neuer Termin: T', 'Morgen, 10:00 · Du holst ab · von Mama']]);
});

test('Kinder: eigene Termine aendern, zugeteilte nur lesen, Eltern sehen und aendern sie', (t) => {
  const a = aufbau(t);
  const eigen = a.neu(LENA, {});
  assert.deepEqual(wer(a), [MAMA, PAPA, LENA]);
  const [beiMama] = a.liste(MAMA);
  assert.deepEqual([beiMama.canEdit, beiMama.readAlong, beiMama.fromChild, beiMama.private], [true, true, true, false]);
  // Auch wenn das Geraet es anders schickt: Termine von Kindern werden nie privat
  a.aendere(LENA, eigen, { ...DATEN, members: [LENA], private: true });
  a.aendere(PAPA, eigen, { ...DATEN, members: [LENA, PAPA], private: true });
  assert.equal(a.liste(MAMA)[0].private, false);
  assert.throws(() => a.loesche(OPA, eigen), { status: 404 });
  a.aendere(LENA, eigen, { ...DATEN, title: 'Neu', members: [LENA] });
  assert.deepEqual(a.live.at(-1), ['events', [MAMA, PAPA, LENA]]);
  const zugeteilt = a.neu(MAMA, { members: [MAMA, LENA] });
  assert.equal(a.liste(LENA).find((e) => e.id === zugeteilt).canEdit, false);
  assert.throws(() => a.aendere(LENA, zugeteilt, { ...DATEN, members: [LENA] }), { status: 403 });
  assert.throws(() => a.loesche(LENA, zugeteilt), { status: 403 });
  // Erwachsen: Neue Termine kann sie jetzt privat stellen
  a.db.prepare('UPDATE members SET is_child = 0 WHERE id = ?').run(LENA);
  a.aendere(LENA, eigen, { ...DATEN, members: [LENA], private: true });
  assert.deepEqual(a.liste(PAPA), []);
  assert.equal(a.liste(LENA).every((e) => e.canEdit), true);
  a.loesche(LENA, eigen);
  assert.equal(a.liste(LENA).length, 1);
});

test('Entfernte Person: nur unsichtbar gewordene Termine verschwinden', (t) => {
  const a = aufbau(t);
  const nurOpa = a.neu(MAMA, { members: [OPA] });
  const mitBen = a.neu(MAMA, { members: [OPA, BEN] });
  a.neu(MAMA, { members: [OPA, MAMA] });
  a.neu(MAMA, { members: [BEN], pickupMember: MAMA });
  assert.deepEqual(termine({ db: a.db }).nurVon(OPA), [nurOpa, mitBen]);
});

test('Serie: nur dieser Termin oder alle', (t) => {
  const a = aufbau(t);
  const s = { ...DATEN, members: [MAMA, PAPA], endTime: '11:00', repeat: { unit: 'week', every: 1, days: [2] } };
  const id = a.neu(MAMA, s);
  const tage = (p = PAPA) => a.liste(p, '2027-01-01', '2027-02-05').map((e) => e.start);
  assert.deepEqual(tage(), ['2027-01-05', '2027-01-12', '2027-01-19', '2027-01-26', '2027-02-02']);
  a.leere();
  // Einen verschieben, und zwar nur noch fuer Mama
  a.aendere(MAMA, id, { ...s, scope: 'one', occurrence: '2027-01-12', start: '2027-01-13', members: [MAMA] });
  assert.deepEqual(tage(), ['2027-01-05', '2027-01-19', '2027-01-26', '2027-02-02']);
  assert.deepEqual(tage(MAMA), ['2027-01-05', '2027-01-13', '2027-01-19', '2027-01-26', '2027-02-02']);
  assert.throws(() => a.loesche(MAMA, id, { scope: 'one', occurrence: '2027-01-12' }), { status: 409 });
  a.loesche(PAPA, id, { scope: 'one', occurrence: '2027-01-26' });
  // Alle um zwei Tage verschieben: aus Dienstag wird Donnerstag, der Anfang bleibt der Anfang
  a.aendere(MAMA, id, { ...s, scope: 'all', occurrence: '2027-01-19', start: '2027-01-21' });
  assert.deepEqual(tage(), ['2027-01-07', '2027-01-21', '2027-02-04']);
  assert.deepEqual(a.leere(), [[PAPA, 'Termin geändert: T', 'Donnerstag, 21. Januar, 10:00 · von Mama']]);
  // Nur der Titel: niemand wird gestoert
  a.aendere(MAMA, id, { ...s, title: 'Anders', repeat: { unit: 'week', every: 1, days: [4] }, scope: 'all', occurrence: '2027-01-21', start: '2027-01-21' });
  assert.deepEqual(a.leere(), []);
  assert.deepEqual(tage(), ['2027-01-07', '2027-01-21', '2027-02-04']);
  assert.throws(() => a.loesche(MAMA, id), { status: 400 });
  a.loesche(MAMA, id, { scope: 'all', occurrence: '2027-01-21' });
  assert.deepEqual([tage(), tage(MAMA)], [[], ['2027-01-13']]);
});

test('Serie: diesen und alle folgenden aendern', (t) => {
  const a = aufbau(t);
  const s = { ...DATEN, members: [MAMA, PAPA], endTime: '11:00', repeat: { unit: 'week', every: 1, days: [2] } };
  const id = a.neu(MAMA, s);
  const sicht = () => a.liste(MAMA, '2027-01-01', '2027-02-12').map((e) => `${e.start.slice(5)} ${e.startTime}${e.repeat ? '' : ' einzeln'}`);
  a.loesche(MAMA, id, { scope: 'one', occurrence: '2027-02-02' });
  a.aendere(MAMA, id, { ...s, repeat: null, scope: 'one', occurrence: '2027-01-26', start: '2027-01-26', startTime: '08:00' });
  a.leere();
  // Ab dem 19. eine andere Uhrzeit und ein anderer Wochentag. Geloeschtes und einzeln Geaendertes taucht nicht doppelt auf.
  const { id: neu } = a.aendere(MAMA, id, { ...s, scope: 'following', occurrence: '2027-01-19', start: '2027-01-20', end: '2027-01-20', startTime: '12:00', endTime: '13:00' });
  assert.notEqual(neu, id);
  assert.deepEqual(sicht(), ['01-05 10:00', '01-12 10:00', '01-20 12:00', '01-26 08:00 einzeln', '02-10 12:00']);
  assert.deepEqual(a.leere(), [[PAPA, 'Termin geändert: T', 'Mittwoch, 20. Januar, 12:00 · von Mama']]);
  assert.deepEqual(a.liste(MAMA, '2027-01-01', '2027-01-06')[0].repeat.until, '2027-01-12');
  // Ohne frueheren Termin ist es die ganze Serie, es entsteht keine zweite
  assert.equal(a.aendere(MAMA, neu, { ...s, title: 'Neu', repeat: { unit: 'week', every: 1, days: [3] }, scope: 'following', occurrence: '2027-01-20', start: '2027-01-20' }).id, neu);
  // Loeschen ab einem Tag laesst Frueheres stehen, am ersten Termin verschwindet alles
  a.loesche(PAPA, neu, { scope: 'following', occurrence: '2027-02-10' });
  assert.deepEqual(sicht(), ['01-05 10:00', '01-12 10:00', '01-20 10:00', '01-26 08:00 einzeln']);
  a.loesche(PAPA, id, { scope: 'following', occurrence: '2027-01-05' });
  assert.deepEqual(sicht(), ['01-20 10:00', '01-26 08:00 einzeln']);
  assert.throws(() => a.loesche(OPA, neu, { scope: 'following', occurrence: '2027-01-20' }), { status: 404 });
});

test('Serie teilen: alle zwei Wochen bleibt im Takt, der 31. wandert nicht auf den 28.', (t) => {
  const a = aufbau(t);
  const z = { ...DATEN, members: [MAMA], repeat: { unit: 'week', every: 2, days: [2, 4] } };
  const id = a.neu(MAMA, z);
  const tage = (von, bis) => a.liste(MAMA, von, bis).map((e) => e.start.slice(5));
  const vorher = tage('2027-01-01', '2027-03-01');
  a.aendere(MAMA, id, { ...z, title: 'Anders', scope: 'following', occurrence: '2027-01-21', start: '2027-01-21' });
  assert.deepEqual(tage('2027-01-01', '2027-03-01'), vorher);
  const m = { ...DATEN, start: '2027-07-31', members: [MAMA], repeat: { unit: 'month', every: 1 } };
  const monat = a.neu(MAMA, m);
  assert.throws(() => a.aendere(MAMA, monat, { ...m, scope: 'following', occurrence: '2027-09-30', start: '2027-09-30' }), { status: 400, message: /keinen 31\./ });
  a.aendere(MAMA, monat, { ...m, scope: 'following', occurrence: '2027-08-31', start: '2027-08-31' });
  assert.deepEqual(a.liste(MAMA, '2027-07-31', '2027-12-31').filter((e) => e.repeat.unit === 'month').map((e) => e.start.slice(5)), ['07-31', '08-31', '09-30', '10-31', '11-30', '12-31']);
});

test('Mehrtaegige Termine erscheinen auch, wenn sie vorher begonnen haben', (t) => {
  const a = aufbau(t);
  a.neu(MAMA, { start: '2027-01-30', startTime: '', end: '2027-02-02' });
  a.neu(MAMA, { start: '2026-12-31', startTime: '22:00', end: '2027-01-01', endTime: '02:00', repeat: { unit: 'month', every: 1 } });
  assert.deepEqual(a.liste(MAMA, '2027-02-01', '2027-02-10').map((e) => [e.start, e.end]), [['2027-01-30', '2027-02-02'], ['2027-01-31', '2027-02-01']]);
});

test('Erinnerung an Termine: alle Betroffenen, einmal, nicht fuer Ausgefallenes', async (t) => {
  const a = aufbau(t);
  const id = a.neu(MAMA, { title: 'Turnen', place: 'Halle', members: [LENA], pickupMember: PAPA, remind: 'm60', repeat: { unit: 'week', every: 1, days: [2] } });
  a.leere();
  assert.deepEqual((await a.um('2027-01-05', '09:00')).sort((x, y) => y[0] - x[0]), [[LENA, 'Turnen', 'Heute, 10:00 · Halle'], [PAPA, 'Turnen', 'Heute, 10:00 · Halle · Du holst ab']]);
  assert.deepEqual(await a.um('2027-01-05', '09:01'), []);
  a.loesche(PAPA, id, { scope: 'one', occurrence: '2027-01-12' });
  assert.deepEqual(await a.um('2027-01-12', '09:00'), []);
  a.neu(OPA, { title: 'Ausflug', start: '2027-01-16', startTime: '', remind: 'd1-18:00' });
  assert.deepEqual(await a.um('2027-01-15', '18:00'), [[OPA, 'Ausflug', 'Morgen']]);
});

test('Ungueltige Termine', (t) => {
  const a = aufbau(t);
  const faelle = [
    [{ members: [] }, /für wen/], [{ members: [BEN] }, /Anmeldung/], [{ members: [99] }, /nicht mehr/], [{ start: '' }, /Datum/],
    [{ end: '2027-01-04' }, /Ende/], [{ endTime: '09:00' }, /Ende/], [{ startTime: '25:00' }, /Uhrzeit/], [{ title: ' ' }, /Titel/],
    [{ startTime: '', remind: 'm60' }, /fehlt/], [{ repeat: { unit: 'day', every: 1, until: '2027-01-01' } }, /Wiederholung/],
  ];
  for (const [d, muster] of faelle) assert.throws(() => a.neu(MAMA, d), muster);
  assert.equal(a.db.prepare('SELECT count(*) AS n FROM events').get().n, 0);
});

test('Kategorie am Termin: Standard, Wechsel, geloeschte wird Standard', (t) => {
  const a = aufbau(t);
  const nr = (name) => a.db.prepare('SELECT id FROM event_categories WHERE name = ?').get(name).id;
  const arzt = nr('Arzttermin');
  const id = a.neu(MAMA, {});
  assert.equal(a.liste(MAMA)[0].category, 0);
  a.aendere(MAMA, id, { ...DATEN, members: [MAMA], category: arzt });
  a.aendere(MAMA, id, { ...DATEN, members: [MAMA] }); // aeltere App ohne Kategorie
  assert.equal(a.liste(MAMA)[0].category, arzt);
  assert.deepEqual(a.liste(PAPA), []); // Kategorie aendert nichts an der Sichtbarkeit
  a.db.prepare('DELETE FROM event_categories WHERE id = ?').run(arzt);
  assert.equal(a.liste(MAMA)[0].category, 0);
  assert.throws(() => a.neu(MAMA, { category: arzt }), { status: 409 });
  assert.throws(() => a.neu(MAMA, { category: nr('Geburtstag') }), { status: 400 });
  assert.throws(() => a.neu(MAMA, { category: 'x' }), { status: 400 });
  a.aendere(MAMA, id, { ...DATEN, members: [MAMA], category: 0 });
  assert.equal(a.liste(MAMA, '2027-01-01', '2027-12-31').length, 1);
});

test('Farbe am Termin: automatisch, keine oder eine aus der Liste', (t) => {
  const fs = require('node:fs');
  const { TERMINFARBEN } = require('../server/termine.js');
  const oberflaeche = fs.readFileSync(require('node:path').join(__dirname, '..', 'public', 'kalender.js'), 'utf8');
  const css = fs.readFileSync(require('node:path').join(__dirname, '..', 'public', 'app.css'), 'utf8');
  const block = oberflaeche.slice(oberflaeche.indexOf('const KRAEFTIG'), oberflaeche.indexOf('const TERMINFARBEN'));
  assert.deepEqual([...block.matchAll(/\['([a-z]+)', /g)].map((m) => m[1]), TERMINFARBEN);
  for (const f of TERMINFARBEN) assert.ok(css.includes(`[data-farbe=${f}]`), f);

  const a = aufbau(t);
  const d = { ...DATEN, members: [MAMA], private: false };
  const farbe = (id) => a.liste(MAMA).find((e) => e.id === id).color;
  const id = a.neu(MAMA, { members: [MAMA], private: false });
  assert.equal(farbe(id), null);
  a.aendere(MAMA, id, { ...d, color: 'ozean' });
  a.aendere(MAMA, id, d); // aeltere App ohne das Feld
  assert.equal(farbe(id), 'ozean');
  a.aendere(MAMA, id, { ...d, color: 'none' });
  assert.equal(farbe(id), 'none');
  a.aendere(MAMA, id, { ...d, color: null });
  assert.equal(farbe(id), null);
  for (const color of ['bunt', '', 5]) assert.throws(() => a.aendere(MAMA, id, { ...d, color }), { status: 400 });
  // Nur ein Termin einer Serie
  const serie = a.neu(MAMA, { members: [MAMA], private: false, color: 'tanne', repeat: { unit: 'week', every: 1, days: [2], until: '' } });
  a.aendere(MAMA, serie, { ...d, start: '2027-01-12', color: 'beere', scope: 'one', occurrence: '2027-01-12' });
  const alle = a.liste(MAMA, '2027-01-01', '2027-01-20').filter((e) => e.id >= serie);
  assert.deepEqual(alle.map((e) => [e.start, e.color]), [['2027-01-05', 'tanne'], ['2027-01-12', 'beere'], ['2027-01-19', 'tanne']]);
});

test('Teilen: nur wer den Termin sieht, ohne Namen und Abholer, Notiz auf Wunsch', (t) => {
  const a = aufbau(t);
  const { leseIcal } = require('../server/ical.js');
  const teile = (wer, id, d = {}) => a.ruf('POST /api/events/:id/share', wer, d, id);
  const privat = a.neu(PAPA, { ...DATEN, title: 'Arzt; Dr. Ä, "links"', place: 'Weg 1, Lindenau', note: 'Karte mitnehmen', members: [PAPA], pickupMember: OPA, private: true, endTime: '11:00' });
  for (const p of [MAMA, LENA]) assert.throws(() => teile(p, privat), { status: 404 });
  const { name, ical } = teile(PAPA, privat);
  assert.equal(name, 'Arzt Dr Ä links.ics');
  assert.match(ical, /DTSTART;TZID=Europe\/Berlin:20270105T100000\r\n/);
  assert.match(ical, /DTEND;TZID=Europe\/Berlin:20270105T110000\r\n/);
  assert.match(ical, /LOCATION:Weg 1\\, Lindenau\r\n/);
  assert.doesNotMatch(ical, /Papa|Opa|Karte|CATEGORIES|ATTENDEE/);
  assert.match(teile(PAPA, privat, { note: true }).ical, /DESCRIPTION:Karte mitnehmen/);
  assert.throws(() => teile(PAPA, privat, { note: 1 }), { status: 400 });
  const uid = (x) => /^UID:(.*)$/m.exec(x)[1];
  assert.equal(uid(teile(PAPA, privat).ical), uid(ical));
  // Nur ansehen reicht zum Teilen. Lena darf den Termin nicht aendern.
  const offen = a.neu(MAMA, { ...DATEN, startTime: null, endTime: null, end: '2027-01-06', members: [LENA], private: false });
  const g = teile(LENA, offen).ical;
  assert.match(g, /DTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270107\r\n/);
  assert.ok(leseIcal(g));
  assert.throws(() => teile(OPA, offen), { status: 404 });
});

test('Teilen: einzelner Termin einer Serie oder die ganze, ohne ausgefallene', (t) => {
  const a = aufbau(t);
  const teile = (id, d) => a.ruf('POST /api/events/:id/share', PAPA, d, id).ical;
  const id = a.neu(PAPA, { ...DATEN, members: [PAPA], private: true, repeat: { unit: 'week', every: 1, days: [2] } });
  a.loesche(PAPA, id, { scope: 'one', occurrence: '2027-01-12' });
  const eins = teile(id, { scope: 'one', occurrence: '2027-01-19' });
  assert.match(eins, /DTSTART;TZID=Europe\/Berlin:20270119T100000/);
  assert.doesNotMatch(eins, /RRULE:FREQ=WEEKLY|EXDATE/);
  const alle = teile(id, { scope: 'all', occurrence: '2027-01-19' });
  assert.match(alle, /DTSTART;TZID=Europe\/Berlin:20270105T100000[\s\S]*RRULE:FREQ=WEEKLY;WKST=MO;BYDAY=TU\r\nEXDATE;TZID=Europe\/Berlin:20270112T100000/);
  assert.notEqual(/^UID:.*$/m.exec(eins)[0], /^UID:.*$/m.exec(alle)[0]);
  assert.throws(() => teile(id, { scope: 'one', occurrence: '2027-01-12' }), { status: 409 });
});
