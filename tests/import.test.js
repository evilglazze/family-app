'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { leseIcal, abTag } = require('../server/ical.js');
const { importRouten, pruefeLink } = require('../server/import.js');
const { aufbau, MAMA, PAPA, OPA, LENA } = require('./hilfe.js');

const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Fam. Test', 'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin', 'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'END:STANDARD', 'END:VTIMEZONE',
  ...events.map((e, i) => `BEGIN:VEVENT\r\nUID:${/^UID:/m.test(e) ? '' : `event/${i}`}\r\n${e}\r\nEND:VEVENT`.replace('UID:\r\n', '')), 'END:VCALENDAR'].join('\r\n');
const eins = (...z) => { const k = leseIcal(ics(z.join('\r\n'))); return k.termine[0] || k.uebersprungen[0]; };
const B = ';TZID=Europe/Berlin:';

test('iCal lesen: Zeiten, ganztaegig, Mitternacht, Zeitzonen', () => {
  const zeit = (...z) => { const t = eins('SUMMARY:T', ...z); return [t.start, t.startZeit, t.ende, t.endZeit]; };
  assert.deepEqual(zeit(`DTSTART${B}20270105T101500`, `DTEND${B}20270105T110000`), ['2027-01-05', '10:15', '2027-01-05', '11:00']);
  assert.deepEqual(zeit('DTSTART;TZID=Europe/Brussels:20270705T101500', 'DTEND;TZID=Europe/Brussels:20270705T101500'), ['2027-07-05', '10:15', '2027-07-05', null]);
  assert.deepEqual(zeit('DTSTART:20270705T220000Z', 'DTEND:20270705T230000Z'), ['2027-07-06', '00:00', '2027-07-06', '01:00']);
  assert.deepEqual(zeit('DTSTART;TZID=America/New_York:20270105T200000'), ['2027-01-06', '02:00', '2027-01-06', null]);
  assert.deepEqual(zeit('DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270102'), ['2027-01-01', null, '2027-01-01', null]);
  assert.deepEqual(zeit('DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270104'), ['2027-01-01', null, '2027-01-03', null]);
  assert.deepEqual(zeit(`DTSTART${B}20270105T200000`, `DTEND${B}20270106T000000`), ['2027-01-05', '20:00', '2027-01-05', '23:59']);
  assert.equal(eins('SUMMARY:T', 'DTSTART;TZID=Mond/Krater:20270105T200000').reason, 'Zeitzone oder Datum unbekannt');
  assert.equal(eins('SUMMARY:T', 'DTSTART;VALUE=DATE:20270230').reason, 'Datum nicht lesbar');
  assert.equal(leseIcal('<html>Fehler</html>'), null);
});

test('iCal lesen: Texte, Personen, umbrochene Zeilen', () => {
  const t = eins('SUMMARY:Reitstunde\\, Tom ko', ' mmt mit\\; \u{1F434}', `DTSTART${B}20270105T100000`, 'LOCATION:Weg 1\\nMusterstadt', 'DESCRIPTION:Zeile 1\\nZeile 2: C:\\\\neu',
    'ORGANIZER;CN=Papa:mailto:p@x.de', 'ATTENDEE;ROLE=REQ-PARTICIPANT;CN="Mama: privat":mailto:m@x.de', 'ATTENDEE;CN=Papa:mailto:p@x.de', 'BEGIN:VALARM', 'DESCRIPTION:Alarm', 'END:VALARM');
  assert.deepEqual([t.titel, t.ort, t.notiz, t.personen], ['Reitstunde, Tom kommt mit; \u{1F434}', 'Weg 1, Musterstadt', 'Zeile 1\nZeile 2: C:\\neu', ['Mama: privat', 'Papa']]);
  const lang = eins(`SUMMARY:${'x'.repeat(200)}`, 'DTSTART;VALUE=DATE:20270101');
  assert.equal(lang.titel.length, 120);
  assert.ok(lang.notiz.startsWith('x'.repeat(200)));
});

test('iCal lesen: Wiederholungen, Ausnahmen, verschobene Einzeltermine', () => {
  const wdh = (r, start = '20270104T100000') => { const t = eins('SUMMARY:T', `DTSTART${B}${start}`, `RRULE:${r}`); return t.wdh ? [t.start, t.wdh.unit, t.wdh.every, t.wdh.days.join(), t.wdh.until] : t.reason; };
  assert.deepEqual(wdh('FREQ=WEEKLY;UNTIL=20270831T215959Z;INTERVAL=1;BYDAY=MO'), ['2027-01-04', 'week', 1, '1', '2027-08-31']);
  assert.deepEqual(wdh('FREQ=WEEKLY;INTERVAL=3;BYDAY=WE,FR'), ['2027-01-06', 'week', 3, '3,5', null]);
  assert.deepEqual(wdh('FREQ=DAILY;COUNT=5'), ['2027-01-04', 'day', 1, '', '2027-01-08']);
  assert.deepEqual(wdh('FREQ=YEARLY;INTERVAL=1;BYMONTH=1;BYMONTHDAY=4'), ['2027-01-04', 'year', 1, '', null]);
  for (const r of ['FREQ=MONTHLY;BYDAY=2TU', 'FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=4', 'FREQ=HOURLY', 'FREQ=WEEKLY;BYSETPOS=1', 'FREQ=MONTHLY;BYMONTHDAY=-1']) assert.equal(wdh(r), 'Diese Wiederholung kennt die App nicht', r);
  const k = leseIcal(ics(['UID:s', 'SUMMARY:S', `DTSTART${B}20270104T171500`, 'RRULE:FREQ=WEEKLY;BYDAY=MO', `EXDATE${B}20270111T171500,20270118T171500`].join('\r\n'), ['UID:s', 'SUMMARY:S neu', `RECURRENCE-ID${B}20270125T171500`, `DTSTART${B}20270126T180000`].join('\r\n')));
  assert.deepEqual(k.termine[0].ausnahmen, ['2027-01-11', '2027-01-18', '2027-01-25']);
  assert.deepEqual([k.termine[1].start, k.termine[1].wdh, k.termine[1].uid], ['2027-01-26', null, 's#2027-01-25']);
  // Nur ab heute: naechster Termin, der nicht ausfaellt
  assert.deepEqual([abTag(k.termine[0], '2027-01-05').start, abTag(k.termine[0], '2027-01-05').ausnahmen], ['2027-02-01', []]);
  const ende = eins('SUMMARY:T', 'DTSTART;VALUE=DATE:20260101', 'DTEND;VALUE=DATE:20260103', 'RRULE:FREQ=WEEKLY;UNTIL=20260201');
  assert.equal(abTag(ende, '2027-01-04'), null);
  assert.equal(abTag({ start: '2027-01-02', ende: '2027-01-04', ausnahmen: [] }, '2027-01-04').start, '2027-01-02');
});

test('Link: nur FamilyWall ueber https', () => {
  assert.equal(pruefeLink(' webcal://api.familywall.com/ical/1?key=a%2Fb ').href, 'https://api.familywall.com/ical/1?key=a%2Fb');
  for (const l of ['', 'http://api.familywall.com/x', 'https://familywall.com.boese.de/x', 'https://192.168.7.1/x', 'https://api.familywall.com:8443/x', 'https://boesefamilywall.com/', 'file:///etc/passwd']) assert.throws(() => pruefeLink(l), { status: 400 }, l);
});

const DATEI = ics(
  `SUMMARY:Alt\r\nDTSTART${B}20260105T100000\r\nATTENDEE;CN=Papa:x`,
  `SUMMARY:Neu\r\nDTSTART${B}20270110T100000\r\nATTENDEE;CN=Papa Muster:x\r\nATTENDEE;CN=Fremd:x`,
  `SUMMARY:Serie\r\nDTSTART${B}20260105T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO\r\nEXDATE${B}20270104T100000,20270118T100000`,
  'SUMMARY:🎁  Tante Inge\r\nDTSTART;VALUE=DATE:20260224\r\nDTEND;VALUE=DATE:20260225\r\nRRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=24\r\nATTENDEE;CN=Mama:x',
  'SUMMARY:🎁 Lena\r\nDTSTART;VALUE=DATE:20260520\r\nRRULE:FREQ=YEARLY',
  'SUMMARY:Hochzeitstag\r\nDTSTART;VALUE=DATE:20200606\r\nRRULE:FREQ=YEARLY',
  `SUMMARY:Unmoeglich\r\nDTSTART${B}20270105T100000\r\nRRULE:FREQ=MONTHLY;BYDAY=1MO`,
);
function import_(t) {
  const a = aufbau(t); // heute: Montag, 4. Januar 2027
  a.db.prepare("UPDATE members SET birth_date = '2016-05-20' WHERE id = ?").run(LENA);
  let text = DATEI;
  const r = importRouten({ db: a.db, live: { melde() {} }, anhaenge: a.anhaenge, lade: async () => text });
  const ruf = (name, wer, daten = {}, id = null) => r[name].lauf({ daten, id, sitzung: { member: a.person(wer) } });
  return { ...a, ruf, setze: (x) => { text = x; }, lade: (wer = MAMA) => ruf('POST /api/import/preview', wer, { url: 'https://api.familywall.com/ical/1' }) };
}
const JAHR = { 'event/3': 'birthday', 'event/4': 'skip', 'event/5': 'event' };

test('Import: Vorschau, Personen, Geburtstage, nichts doppelt, zuruecknehmen', async (t) => {
  const a = import_(t);
  const { token, preview: v } = await a.lade();
  assert.deepEqual([v.calendar, v.known, v.nobody], ['Fam. Test', 0, 3]);
  assert.deepEqual([v.all.events, v.all.series, v.all.first, v.future.events, v.future.first], [3, 1, '2026-01-05', 2, '2027-01-10']);
  assert.deepEqual(v.yearly.map((y) => [y.name, y.date, y.exists, y.birthday]), [['Tante Inge', '02-24', false, true], ['Lena', '05-20', true, true], ['Hochzeitstag', '06-06', false, false]]);
  assert.deepEqual(v.people, [{ name: 'Papa', memberId: PAPA, events: 1 }, { name: 'Papa Muster', memberId: PAPA, events: 1 }, { name: 'Fremd', memberId: null, events: 1 }, { name: 'Mama', memberId: MAMA, events: 1 }]);
  assert.deepEqual(v.skipped.map((s) => [s.title, s.date]), [['Unmoeglich', '2027-01-05']]);
  assert.throws(() => a.ruf('POST /api/import', PAPA, { token, range: 'all', yearly: JAHR }), { status: 409 }); // Vorschau eines anderen
  a.leere();
  assert.equal(a.ruf('POST /api/import', MAMA, { token, range: 'all', yearly: JAHR }).events, 5);
  assert.deepEqual(a.leere(), []); // keine Nachrichten
  const l = a.liste(OPA, '2026-01-01', '2026-12-31').filter((e) => !e.birthday?.member).length + a.liste(LENA, '2027-02-01', '2027-03-01').length;
  assert.equal(l, 0); // nur Eingetragene und Verwaltende
  const jan = a.liste(MAMA, '2027-01-01', '2027-01-31');
  assert.deepEqual(jan.map((e) => [e.title, e.start, e.members]), [['Neu', '2027-01-10', [PAPA]], ['Serie', '2027-01-11', [MAMA, PAPA]], ['Serie', '2027-01-25', [MAMA, PAPA]]]);
  const [inge] = a.liste(MAMA, '2027-02-24', '2027-02-24');
  assert.deepEqual([inge.title, inge.birthday, inge.members, inge.private], ['Geburtstag von Tante Inge', { name: 'Tante Inge', date: '2000-02-24', yearKnown: false }, [MAMA], false]);
  assert.equal(a.liste(MAMA, '2027-06-06', '2027-06-06')[0].title, 'Hochzeitstag');
  assert.throws(() => a.ruf('POST /api/import', MAMA, { token, range: 'all', yearly: {} }), { status: 409 }); // Vorschau verbraucht
  // Zweiter Import
  const zwei = await a.lade();
  assert.deepEqual([zwei.preview.known, zwei.preview.all.events, zwei.preview.yearly.map((y) => y.name)], [5, 0, ['Lena']]);
  assert.throws(() => a.ruf('POST /api/import', MAMA, { token: zwei.token, range: 'all', yearly: {} }), { status: 409 });
  assert.equal(a.ruf('GET /api/import', MAMA).imports.length, 1);
  // Zuruecknehmen trifft auch einzeln Verschobenes, aber nichts Eigenes
  const eigen = a.neu(MAMA, { private: false });
  const serie = jan.find((e) => e.title === 'Serie');
  a.aendere(MAMA, serie.id, { title: 'Verschoben', start: '2027-01-12', startTime: '09:00', members: [MAMA], private: false, scope: 'one', occurrence: '2027-01-11' });
  const { id } = a.ruf('GET /api/import', MAMA).imports[0];
  assert.equal(a.ruf('DELETE /api/import/:id', PAPA, {}, id).events, 6);
  assert.deepEqual(a.db.prepare('SELECT id FROM events').all().map((z) => z.id), [eigen]);
});

test('Import: Erinnerung nur fuer kommende Termine mit Uhrzeit', async (t) => {
  const a = import_(t);
  const { token } = await a.lade();
  for (const remind of ['m31', 'd1-18:00', 5]) assert.throws(() => a.ruf('POST /api/import', MAMA, { token, range: 'all', yearly: JAHR, remind }), { status: 400 });
  a.ruf('POST /api/import', MAMA, { token, range: 'all', yearly: JAHR, remind: 'm30' });
  assert.deepEqual(a.db.prepare('SELECT title, remind FROM events ORDER BY id').all().map((z) => [z.title, z.remind]),
    [['Alt', null], ['Neu', 'm30'], ['Serie', 'm30'], ['Tante Inge', 'birthday'], ['Hochzeitstag', null]]);
  assert.deepEqual(a.db.prepare('SELECT color FROM events ORDER BY id').all().map((z) => z.color), [null, null, null, null, null]);
});

test('Import: nur ab heute', async (t) => {
  const a = import_(t);
  const { token } = await a.lade();
  assert.equal(a.ruf('POST /api/import', MAMA, { token, range: 'future', yearly: JAHR }).events, 4);
  assert.deepEqual(a.liste(MAMA, '2026-01-01', '2026-12-31').map((e) => e.title).filter((x) => x !== 'Lena wird 10' && !/Inge/.test(x)), []);
  assert.deepEqual(a.db.prepare("SELECT start_date FROM events WHERE title = 'Serie'").get().start_date, '2027-01-11');
  a.setze('kaputt');
  await assert.rejects(a.lade(), { status: 422 });
});

// ---------- Kalenderdatei ----------
const tag = (titel, start, uid, mehr = '') => `UID:${uid}\r\nSUMMARY:${titel}\r\nDTSTART;VALUE=DATE:${start}\r\nLOCATION:Musterstadt${mehr}`;
const MUELL = ics(tag('Papier', '20270102', 'a1'), tag('Papier', '20270120', 'a2'), tag('Bioabfall', '20270113', 'b1'), tag('Restabfall', '20270113', 'r1'), tag('Schadstoffmobil', '20270106', 's1', '\r\nDESCRIPTION:08:00 bis 10:30 Uhr\\, Hof'));
function datei_(t) {
  const a = import_(t);
  const { Readable } = require('node:stream');
  const r = importRouten({ db: a.db, live: { melde() {} }, anhaenge: a.anhaenge });
  const lies = (inhalt, wer = MAMA) => r['POST /api/import/file'].lauf({ req: Readable.from([Buffer.from(inhalt)]), sitzung: { member: a.person(wer) } });
  const nimm = (d, wer = MAMA) => r['POST /api/import/calendar'].lauf({ daten: { range: 'future', replace: false, place: false, members: [MAMA, PAPA], category: null, newCategory: null, remind: null, remindDay: null, ...d }, sitzung: { member: a.person(wer) } });
  return { ...a, lies, nimm, alle: () => a.db.prepare('SELECT title, start_date AS tag, color, remind, place, category_id AS k FROM events ORDER BY start_date, title').all().map((z) => ({ ...z })) };
}
const farben = (v, ohne = []) => v.kinds.filter((k) => !ohne.includes(k.title)).map((k) => ({ id: k.id, color: k.color }));

test('Kalenderdatei: Vorschau je Titel, Vorschlaege fuer Muell, uebernehmen', async (t) => {
  const a = datei_(t);
  const { token, preview: v } = await a.lies(MUELL);
  assert.deepEqual([v.calendar, v.waste, v.known, v.past, v.timed, v.allDay, v.place, v.replaceable], ['Fam. Test', true, 0, 1, false, true, 'Musterstadt', 0]);
  assert.deepEqual(v.kinds.map((k) => [k.title, k.color, k.selected, k.fresh]), [['Bioabfall', 'kakao', true, { all: 1, future: 1 }], ['Papier', 'ozean', true, { all: 2, future: 1 }],
    ['Restabfall', 'grafit', true, { all: 1, future: 1 }], ['Schadstoffmobil', 'kirsche', false, { all: 1, future: 1 }]]);
  const kinds = farben(v, ['Schadstoffmobil']);
  for (const d of [{ kinds: [] }, { kinds: [{ id: 9, color: null }] }, { kinds: [{ id: 0, color: 'bunt' }] }, { kinds, members: [] }, { kinds, members: [99] }, { kinds, remindDay: 'm30' }, { kinds, remind: 'd1-18:00' }, { kinds, range: 'x' }, { kinds, replace: 1 }, { kinds, category: 999 }, { kinds, category: 1 }, { kinds, newCategory: ' ' }]) assert.throws(() => a.nimm({ token, ...d }), { status: 400 }, JSON.stringify(d));
  assert.throws(() => a.nimm({ token, kinds, newCategory: 'schule' }), { status: 409 });
  assert.throws(() => a.nimm({ token, kinds }, PAPA), { status: 409 }); // Vorschau eines anderen
  assert.deepEqual(a.nimm({ token, kinds, newCategory: 'Müllabfuhr', remindDay: 'd1-18:00' }), { events: 3, replaced: 0 });
  assert.deepEqual(a.leere(), []);
  const k = a.db.prepare("SELECT id FROM event_categories WHERE name = 'Müllabfuhr'").get().id;
  assert.deepEqual(a.alle(), [['Bioabfall', '2027-01-13', 'kakao'], ['Restabfall', '2027-01-13', 'grafit'], ['Papier', '2027-01-20', 'ozean']].map(([title, start, color]) => ({ title, tag: start, color, remind: 'd1-18:00', place: '', k })));
  assert.deepEqual([a.liste(PAPA).filter((e) => e.color).length, a.liste(OPA).filter((e) => e.color).length], [3, 0]);
  // Zwei Tonnen am selben Tag: je Person eine Nachricht. Eine einzelne bleibt wie bisher.
  assert.deepEqual((await a.um('2027-01-12', '18:00')).sort(), [[MAMA, 'Morgen: Bioabfall, Restabfall', 'Fam. Test'], [PAPA, 'Morgen: Bioabfall, Restabfall', 'Fam. Test']]);
  assert.deepEqual(await a.um('2027-01-12', '18:01'), []);
  assert.deepEqual((await a.um('2027-01-19', '18:00')).sort(), [[MAMA, 'Papier', 'Morgen'], [PAPA, 'Papier', 'Morgen']]);
});

test('Kalenderdatei: nichts doppelt, auch mit neuen Kennungen, und ersetzen nur im Zeitraum der Datei', async (t) => {
  const a = datei_(t);
  const eins_ = await a.lies(MUELL);
  a.nimm({ token: eins_.token, kinds: farben(eins_.preview), range: 'all', place: true });
  assert.equal(a.alle().length, 5);
  assert.equal(a.alle()[0].remind, null);
  assert.equal(a.alle()[0].place, 'Musterstadt');
  const eigen = a.neu(MAMA, { title: 'Papier', start: '2027-01-20', startTime: '' });
  // Neue Kennungen, Papier verschoben, Restabfall entfaellt. Die Datei beginnt am 13.
  const neu = ics(tag('Papier', '20270121', 'x2'), tag('Bioabfall', '20270113', 'x1'));
  const zwei = await a.lies(neu);
  assert.deepEqual([zwei.preview.known, zwei.preview.replaceable, zwei.preview.kinds.map((k) => [k.title, k.fresh.future, k.replacing.future])], [1, 3, [['Bioabfall', 0, 1], ['Papier', 1, 1]]]);
  assert.deepEqual(a.nimm({ token: zwei.token, kinds: farben(zwei.preview), replace: true }), { events: 2, replaced: 3 });
  assert.deepEqual(a.alle().map((e) => [e.title, e.tag]), [['Papier', '2027-01-02'], ['Schadstoffmobil', '2027-01-06'], ['Bioabfall', '2027-01-13'], ['Papier', '2027-01-20'], ['Papier', '2027-01-21']]);
  assert.ok(a.db.prepare('SELECT 1 FROM events WHERE id = ?').get(eigen)); // Eigenes bleibt
  // Alles schon da: nichts zu tun, auch das Ersetzen wird dann nicht halb ausgefuehrt
  const drei = await a.lies(neu);
  assert.equal(drei.preview.known, 2);
  assert.throws(() => a.nimm({ token: drei.token, kinds: farben(drei.preview) }), { status: 409 });
  assert.equal(a.alle().length, 5);
});

test('Kalenderdatei: andere Kalender, viele Titel, alte Umlaute, falsche Dateien', async (t) => {
  const a = datei_(t);
  const viele = await a.lies(ics(...Array.from({ length: 31 }, (_, i) => `SUMMARY:Spiel ${i}\r\nDTSTART${B}202702${String(i % 28 + 1).padStart(2, '0')}T100000`), `SUMMARY:Training\r\nDTSTART${B}20260105T170000\r\nRRULE:FREQ=WEEKLY`));
  assert.deepEqual([viele.preview.waste, viele.preview.timed, viele.preview.allDay, viele.preview.kinds.map((k) => [k.title, k.color, k.selected, k.fresh.future])], [false, true, false, [[null, null, true, 32]]]);
  assert.equal(a.nimm({ token: viele.token, kinds: [{ id: 0, color: null }], members: [LENA], remind: 'm30' }).events, 32);
  assert.deepEqual({ ...a.db.prepare("SELECT start_date, remind FROM events WHERE title = 'Training'").get() }, { start_date: '2027-01-04', remind: 'm30' });
  const latin = await a.lies(Buffer.from(ics(tag('Grüne Tonne', '20270301', 'g')), 'latin1'));
  assert.deepEqual([latin.preview.kinds[0].title, latin.preview.kinds[0].color], ['Grüne Tonne', 'tanne']);
  await assert.rejects(a.lies('%PDF-1.7'), { status: 422 });
  await assert.rejects(a.lies(ics()), { status: 422 });
  await assert.rejects(a.lies(Buffer.alloc(10 * 1024 * 1024 + 1)), { status: 413 });
});
