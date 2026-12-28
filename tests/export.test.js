'use strict';
// Lesbarer Export: vollstaendig fuer die Verwaltung, "Meine Daten" ohne Privates anderer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { aufbau, legeAb, MAMA, PAPA, LENA } = require('./hilfe.js');
const { baueExport } = require('../server/export.js');
const { leseIcal } = require('../server/ical.js');
const { tagNummer } = require('../server/wiederholung.js');
const { liesZip } = require('../server/programme.js');
const { zipTeile, laengeVon } = require('../server/zip.js');

async function exportiere(a, person = null) {
  const teile = baueExport({ db: a.db, person: person && a.person(person), wurzel: 'w', erstellt: Date.now(), stand: Date.now(), da: (f) => f.name !== 'weg.pdf', hole: async (f) => Buffer.alloc(f.size, 65) });
  const o = Object.fromEntries(await Promise.all(teile.map(async (d) => [d.name.slice(2), await d.lies()])));
  for (const d of teile) assert.equal(o[d.name.slice(2)].length, d.groesse, d.name);
  return { teile, namen: Object.keys(o), text: (n) => o[n].toString(), json: JSON.parse(o['daten.json']), alles: Object.entries(o).map(([n, b]) => n + b).join('\n') };
}
function anhang(a, wer, event, name) {
  const stored = `datei${name.replace(/\W/g, '')}`;
  legeAb(a, stored, 'A');
  const id = Number(a.db.prepare("INSERT INTO files (stored, name, type, size, uploaded_by, created_at) VALUES (?, ?, 'application/pdf', 1, ?, 1)").run(stored, name, wer).lastInsertRowid);
  if (event) a.db.prepare('INSERT INTO event_files (event_id, file_id) VALUES (?, ?)').run(event, id);
  return id;
}

test('Export: Person bekommt nur, was sie betrifft, die Verwaltung alles, Geheimes nie', async (t) => {
  const a = aufbau(t);
  a.db.prepare("UPDATE members SET password = 'HASHGEHEIM', key_wrap = ?, birth_date = '2000-05-06' WHERE id = 1").run('{"salt":"WRAPGEHEIM"}');
  const elternabend = a.neu(MAMA, { title: 'Elternabend', members: [MAMA, LENA], private: false, note: 'Zeile <b>eins</b>\nzwei, drei; vier' });
  const geheim = a.neu(PAPA, { title: 'Ueberraschung', members: [PAPA], private: true });
  a.neu(LENA, { title: 'Schwimmen', members: [LENA] });
  anhang(a, MAMA, elternabend, 'Brief: "Schule" ä?.pdf'); anhang(a, PAPA, geheim, 'Rechnung.pdf'); anhang(a, MAMA, elternabend, 'weg.pdf');
  const x = (sql, ...w) => a.db.prepare(sql).run(...w);
  x("INSERT INTO todos (title, note, done_by, done_at) VALUES ('Muell', '', 4, 5), ('Steuer', '', NULL, NULL)");
  x('INSERT INTO todo_assignees (todo_id, member_id, position) VALUES (1, 4, 0), (2, 2, 0)');
  x("INSERT INTO shopping_lists (name) VALUES ('Wocheneinkauf')"); x("INSERT INTO shopping_items (list_id, text, amount) VALUES (1, 'Quark', '')");
  x("INSERT INTO contacts (name, phone, phone2, email, address, website, note, adults_only) VALUES ('Dr. Zahn; Praxis', '123', '', '', '', 'https://zahn.example', '', 1)");
  x('INSERT INTO contact_files (contact_id, file_id) VALUES (1, 2)');
  x("INSERT INTO clothing_sizes (member_id, label, value, changed_at, adults_only) VALUES (4, 'Schuhe', '36', 1, 0), (4, 'Geschenk', 'M', 1, 1), (2, 'Hemd', 'L', 1, 0)");
  x("INSERT INTO notes (text, author, created_at, pinned, is_poll, multiple) VALUES ('Zettel von Lena', 4, 1, 0, 0, 0), ('Zettel von Papa', 2, 1, 0, 0, 0)");
  x("INSERT INTO pack_lists (name, is_template, event_id, remind, created_by, created_at) VALUES ('Urlaub', 0, ?, 0, 2, 1)", geheim);
  x("INSERT INTO pack_items (list_id, text, member_id) VALUES (1, 'Badehose', 4), (1, 'Pass', 2)");
  x("INSERT INTO sessions (token_hash, member_id, expires_at) VALUES ('TOKENGEHEIM', 4, 4000000000000)");
  x("INSERT INTO push_subscriptions (endpoint, session_id, p256dh, auth, created_at) VALUES ('https://push.example/PUSHGEHEIM', 1, 'P', 'A', 1)");

  const alle = await exportiere(a);
  for (const w of ['Elternabend', 'Ueberraschung', 'Schwimmen', 'Steuer', 'Quark', 'Dr. Zahn', 'Geschenk', 'Zettel von Papa', 'Badehose', 'Pass']) assert.ok(alle.text('uebersicht.html').includes(w), w);
  assert.deepEqual(alle.namen.filter((n) => n.startsWith('anhaenge/')), ['anhaenge/1 Brief   Schule  ä.pdf', 'anhaenge/2 Rechnung.pdf']);
  assert.match(alle.text('LIESMICH.txt'), /Ein Anhang war nicht mehr vorhanden/);
  assert.match(alle.text('kontakte.vcf'), /FN:Dr\. Zahn\\; Praxis\r\n/);
  assert.match(alle.text('kontakte.vcf'), /\r\nURL:https:\/\/zahn\.example\r\n/);
  assert.ok(alle.text('uebersicht.html').includes('https://zahn.example') && alle.text('uebersicht.html').split('2%20Rechnung.pdf').length === 3, 'Rechnung am Termin und am Kontakt');
  // Eingaben werden nie zu HTML
  assert.ok(!alle.text('uebersicht.html').includes('<b>eins') && alle.text('uebersicht.html').includes('&#60;b&#62;eins'));

  const lena = await exportiere(a, LENA);
  for (const w of ['Elternabend', 'Schwimmen', 'Muell', '36', 'Zettel von Lena', 'Badehose', 'Urlaub']) assert.ok(lena.text('uebersicht.html').includes(w), w);
  for (const w of ['Ueberraschung', 'Rechnung', 'Steuer', 'Quark', 'Zahn', 'Geschenk', 'Hemd', 'Zettel von Papa', 'Pass"', '2000-05-06']) assert.ok(!lena.alles.includes(w), w);
  assert.deepEqual([lena.json.pack_lists[0].event_id, lena.json.devices.length, lena.json.members.find((m) => m.id === MAMA)], [null, 1, { id: MAMA, name: 'Mama' }]);
  assert.ok(!lena.namen.includes('kontakte.vcf') && !lena.json.contacts && !lena.json.contact_files);
  // Papa ist Verwalter und sieht den Termin der anderen, er betrifft ihn aber nicht
  assert.deepEqual((await exportiere(a, PAPA)).json.events.map((e) => e.title), ['Ueberraschung']);
  // Mama hat fuer Papa etwas Privates angelegt und ist selbst nicht dabei
  x("UPDATE events SET created_by = 1 WHERE id = ?", geheim);
  assert.ok(!(await exportiere(a, MAMA)).alles.includes('Ueberraschung'));
  for (const e of [alle, lena]) for (const w of ['HASHGEHEIM', 'WRAPGEHEIM', 'TOKENGEHEIM', 'PUSHGEHEIM', 'dateiBrief']) assert.ok(!e.alles.includes(w), w);

  // Als ZIP, mit Umlaut im Namen
  const teile = [];
  for await (const s of zipTeile(alle.teile)) teile.push(s);
  const zip = Buffer.concat(teile);
  assert.equal(zip.length, laengeVon(alle.teile));
  const ort = `${a.ordner}.zip`;
  fs.writeFileSync(ort, zip);
  assert.deepEqual(liesZip(ort).map(([n]) => n), alle.teile.map((d) => d.name));
});

test('Kalender: Rueckweg ueber die eigene Leseseite, Serien, Ausnahmen, kurze Monate, lange Zeilen', async (t) => {
  const a = aufbau(t);
  const neu = (d) => a.neu(MAMA, { members: [MAMA], private: false, ...d });
  neu({ title: 'Urlaub', start: '2027-07-01', startTime: null, end: '2027-07-10', place: 'Nordsee, Büsum' });
  neu({ title: 'Kurs', start: '2027-01-05', startTime: '18:00', endTime: '19:30', repeat: { unit: 'week', every: 2, days: [2, 4], until: '2027-06-30' }, note: `Lang ${'äöü🎉 '.repeat(60)}\nEnde` });
  a.db.prepare("INSERT INTO event_exceptions (event_id, occurrence) VALUES (2, '2027-01-07')").run();
  a.db.prepare("UPDATE members SET birth_date = '2016-02-29' WHERE id = 4").run();
  const e = await exportiere(a);
  const ics = e.text('termine.ics');
  for (const z of ics.split('\r\n')) assert.ok(Buffer.byteLength(z) <= 75, z);
  const k = leseIcal(ics);
  assert.deepEqual(k.uebersprungen.map((u) => u.title), ['Geburtstag von Lena']); // Schalttag: diese Regel liest die App selbst nicht ein
  const [urlaub, kurs] = k.termine;
  assert.deepEqual([urlaub.start, urlaub.startZeit, urlaub.ende, urlaub.ort], ['2027-07-01', null, '2027-07-10', 'Nordsee, Büsum']);
  assert.deepEqual([kurs.start, kurs.startZeit, kurs.endZeit, kurs.wdh, kurs.ausnahmen], ['2027-01-05', '18:00', '19:30', { start: '2027-01-05', unit: 'week', every: 2, days: [2, 4], until: '2027-06-30' }, ['2027-01-07']]);
  assert.match(kurs.notiz, /🎉 \nEnde/);
  assert.match(ics, /UNTIL=20270630T160000Z/); // Sommerzeit
  // Monatlich am 31.: letzter Tag des Monats, wie in der App
  neu({ title: 'Miete', start: '2027-01-31', startTime: null, repeat: { unit: 'month', every: 1, days: [], until: null } });
  assert.match((await exportiere(a)).text('termine.ics').replace(/\r\n /g, ''), /RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1\r\n/);
  assert.equal(tagNummer({ start: '2027-01-31', unit: 'month', every: 1, days: [], until: null }, 1), '2027-02-28');
});
