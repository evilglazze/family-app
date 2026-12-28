'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { infoRouten, weiter } = require('../server/infos.js');
const { aufbau, MAMA, PAPA, OPA, LENA, BEN } = require('./hilfe.js');

function infos(t) {
  const a = aufbau(t); // heute ist der 4. Januar 2027
  const r = infoRouten({ db: a.db, live: { melde() {} } });
  const ruf = (name, wer, daten = {}, id = null) => r[name].lauf({ daten, id, sitzung: { member: a.person(wer) } });
  const neu = (pfad, tabelle) => (wer, d) => { ruf(`POST /api/${pfad}`, wer, { adultsOnly: false, ...d }); return a.db.prepare(`SELECT max(id) AS id FROM ${tabelle}`).get().id; };
  return { ...a, ruf, kontakt: neu('contacts', 'contacts'), groesse: neu('sizes', 'clothing_sizes'), wartung: neu('upkeep', 'upkeep'), alle: (wer) => ruf('GET /api/infos', wer).infos };
}
const status = (n) => (f) => f.status === n;
const HEIZUNG = { title: 'Heizung', unit: 'year', every: 1, due: '2027-01-20', memberId: PAPA };

test('Erwachsene pflegen, Kinder lesen, „Nur Erwachsene“ bleibt Kindern verborgen', (t) => {
  const a = infos(t);
  const oma = a.kontakt(OPA, { name: 'Oma', phone: '0123 1234', email: 'oma@example.de' });
  const bank = a.kontakt(MAMA, { name: 'Bank', adultsOnly: true });
  a.groesse(MAMA, { memberId: LENA, label: 'Schuhe', value: '34' });
  a.groesse(MAMA, { memberId: MAMA, label: 'Geschenk', value: 'M', adultsOnly: true });
  a.wartung(MAMA, { ...HEIZUNG, adultsOnly: true });
  assert.deepEqual(a.alle(PAPA).contacts.map((k) => k.name), ['Bank', 'Oma']);
  const l = a.alle(LENA);
  assert.deepEqual([l.contacts.map((k) => k.name), l.sizes.map((g) => g.value), l.upkeep], [['Oma'], ['34'], []]);
  assert.throws(() => a.kontakt(LENA, { name: 'X' }), status(403));
  assert.throws(() => a.ruf('PUT /api/contacts/:id', LENA, { name: 'X', adultsOnly: false }, oma), status(403));
  assert.throws(() => a.ruf('DELETE /api/contacts/:id', LENA, {}, bank), status(403));
  a.ruf('PUT /api/contacts/:id', MAMA, { name: 'Oma Inge', address: 'Weg 1', adultsOnly: false }, oma);
  assert.equal(a.alle(LENA).contacts[0].address, 'Weg 1');
  a.ruf('DELETE /api/contacts/:id', OPA, {}, oma);
  assert.throws(() => a.ruf('DELETE /api/contacts/:id', OPA, {}, oma), status(404));
  assert.throws(() => a.kontakt(MAMA, { name: 'X', email: 'keine' }), status(400));
  assert.throws(() => a.groesse(MAMA, { memberId: 99, label: 'S', value: '1' }), status(400));
  a.db.prepare('DELETE FROM members WHERE id = ?').run(LENA);
  assert.equal(a.alle(MAMA).sizes.length, 1);
});

test('Groesse: Datum aendert sich nur mit dem Wert', (t) => {
  const a = infos(t);
  const id = a.groesse(MAMA, { memberId: BEN, label: 'Hose', value: '98' });
  a.db.prepare('UPDATE clothing_sizes SET changed_at = 5').run();
  a.ruf('PUT /api/sizes/:id', MAMA, { memberId: BEN, label: 'Hosen', value: '98', adultsOnly: false }, id);
  assert.equal(a.alle(MAMA).sizes[0].changedAt, 5);
  a.ruf('PUT /api/sizes/:id', MAMA, { memberId: BEN, label: 'Hosen', value: '104', adultsOnly: false }, id);
  assert.equal(a.alle(MAMA).sizes[0].changedAt, Date.now());
});

test('Wartung: naechster Termin ab dem Tag der Erledigung', (t) => {
  assert.deepEqual([weiter('2027-01-31', 'month', 1), weiter('2028-02-29', 'year', 1), weiter('2027-01-04', 'week', 2), weiter('2027-11-15', 'month', 6)], ['2027-02-28', '2029-02-28', '2027-01-18', '2028-05-15']);
  const a = infos(t);
  const id = a.wartung(MAMA, HEIZUNG);
  const fertig = (wer, date, due = '2027-01-20') => a.ruf('POST /api/upkeep/:id/done', wer, { date, due }, id);
  assert.throws(() => fertig(LENA, '2027-01-04'), status(403));
  assert.throws(() => fertig(MAMA, '2027-01-05'), status(400)); // Zukunft
  assert.equal(fertig(OPA, '2027-01-02').due, '2028-01-02');
  assert.throws(() => fertig(PAPA, '2027-01-04'), status(409)); // zweites Geraet mit altem Stand
  assert.equal(a.alle(MAMA).upkeep[0].lastDone, '2027-01-02');
  // Ein zustaendiges Kind darf abhaken, aber nicht aendern
  const hase = a.wartung(MAMA, { title: 'Hasenstall', unit: 'week', every: 1, due: '2027-01-04', memberId: LENA });
  assert.equal(a.alle(LENA).upkeep.find((w) => w.id === hase).canDone, true);
  assert.equal(a.ruf('POST /api/upkeep/:id/done', LENA, { date: '2027-01-04', due: '2027-01-04' }, hase).due, '2027-01-11');
  assert.throws(() => a.wartung(MAMA, { ...HEIZUNG, memberId: LENA, adultsOnly: true }), status(400));
  for (const d of [{ unit: 'day' }, { every: 0 }, { due: '' }]) assert.throws(() => a.wartung(MAMA, { ...HEIZUNG, ...d }), status(400));
});

test('Wartung erinnert eine Woche vorher und am Tag, nur die zustaendige Person', async (t) => {
  const a = infos(t);
  const id = a.wartung(MAMA, HEIZUNG);
  a.wartung(MAMA, { ...HEIZUNG, title: 'Ohne Person', memberId: null });
  assert.deepEqual(await a.um('2027-01-13', '07:59'), []);
  assert.deepEqual(await a.um('2027-01-13', '08:00'), [[PAPA, 'Heizung', 'Wartung: Am 20.01.2027 fällig']]);
  assert.deepEqual(await a.um('2027-01-13', '08:05'), []);
  assert.deepEqual(await a.um('2027-01-20', '08:00'), [[PAPA, 'Heizung', 'Wartung: Heute fällig']]);
  a.ruf('POST /api/upkeep/:id/done', PAPA, { date: '2027-01-20', due: '2027-01-20' }, id);
  assert.deepEqual(await a.um('2027-01-21', '08:00'), []);
  assert.equal((await a.um('2028-01-13', '08:00')).length, 1);
  // Nur fuer Erwachsene, und die Person wurde zum Kind
  a.db.prepare('UPDATE upkeep SET adults_only = 1').run();
  a.db.prepare('UPDATE members SET is_child = 1 WHERE id = ?').run(PAPA);
  assert.deepEqual(await a.um('2028-01-20', '08:00'), []);
});

// ---------- Telefonbuch ----------
// Der Leser laeuft im Browser, die Datei beruehrt beim Laden nichts davon.
const leseVcards = require('node:vm').runInNewContext(`${require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/telefonbuch.js'), 'utf8')}\nleseVcards`, { TextDecoder, TextEncoder, Uint8Array });
const karten = (...z) => JSON.parse(JSON.stringify(leseVcards(z.join('\r\n'))));

test('Kontaktdatei vom iPhone: Gruppen, Reihenfolge, Umbruch, ohne Foto und Fax', () => {
  assert.deepEqual(karten('BEGIN:VCARD', 'VERSION:3.0', 'N:Müller;Anna;;Dr.;', 'FN:Dr. Anna Müller', 'ORG:Praxis\\, Nord;', 'item1.EMAIL;type=INTERNET;type=pref:anna@example.de', 'item1.X-ABLabel:_$!<Other>!$_',
    'TEL;type=HOME;type=FAX:0123 99', 'TEL;type=HOME;type=VOICE:0123 1', 'TEL;type=CELL;type=VOICE;type=pref:+49 171 23', ' 45', 'TEL;type=WORK:+491712345', 'TEL;type=WORK:0123 3', 'NOTE:geheim', 'BDAY:1980-01-01',
    'item2.ADR;type=HOME;type=pref:;;Marktstraße 5\\nHinterhaus;Musterstadt;;12345;Deutschland', 'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQ', ' TEL:123', 'END:VCARD'),
  [{ name: 'Dr. Anna Müller', phone: '+49 171 2345', phone2: '0123 1', mehr: 1, email: 'anna@example.de', address: 'Marktstraße 5, Hinterhaus, 12345 Musterstadt' }]);
});

test('Kontaktdatei: mehrere, alte und neue Fassung, Luecken, Unbrauchbares', () => {
  const v = karten('BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;J=C3=', '=B6rg;;;', 'TEL;CELL;PREF:0171', 'ADR;HOME;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;;Weg=201;K=C3=B6ln;;50667;', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:4.0', 'FN:Bob', 'TEL;VALUE=uri;TYPE="voice,home":tel:+33-1;ext=5', 'EMAIL:kaputt', 'ADR:;;Rue 1;Paris;;75001;France', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'N:;;;;', 'FN:', 'ORG:Stadtwerke;Kundendienst', 'END:VCARD', 'BEGIN:VCARD', 'VERSION:3.0', 'NOTE:nur Notiz', 'END:VCARD', 'BEGIN:VCARD', 'FN:abgeschnitten');
  assert.deepEqual(v.map((k) => [k.name, k.phone, k.email, k.address]), [['Jörg Müller', '0171', '', 'Weg 1, 50667 Köln'], ['Bob', '+33-1', '', 'Rue 1, 75001 Paris, France'], ['Stadtwerke, Kundendienst', '', '', '']]);
  assert.deepEqual([karten('%PDF'), karten('')], [[], []]);
});

test('Mehrere Kontakte uebernehmen: alle oder keiner, nur Erwachsene', (t) => {
  const a = infos(t);
  const rein = (wer, d) => a.ruf('POST /api/contacts/import', wer, { adultsOnly: false, ...d });
  assert.throws(() => rein(LENA, { contacts: [{ name: 'X' }] }), status(403));
  for (const contacts of [undefined, [], [null], ['x'], Array(101).fill({ name: 'X' }), [{ name: 'Gut' }, { name: '' }], [{ name: 'Gut' }, { name: 'B', email: 'x' }]]) assert.throws(() => rein(OPA, { contacts }), status(400));
  assert.equal(a.alle(MAMA).contacts.length, 0);
  assert.deepEqual(rein(OPA, { contacts: [{ name: 'Zoe', phone: '1' }, { name: 'Bank' }], adultsOnly: true }), { contacts: 2 });
  assert.deepEqual([a.alle(MAMA).contacts.map((k) => [k.name, k.phone, k.adultsOnly]), a.alle(LENA).contacts], [[['Bank', '', true], ['Zoe', '1', true]], []]);
});
