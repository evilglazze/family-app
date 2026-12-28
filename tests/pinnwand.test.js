'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Readable } = require('node:stream');
const { zeitpunkt } = require('../server/zeit.js');
const { neuePinnwand } = require('../server/pinnwand.js');
const { aufbau, MAMA, PAPA, OPA, LENA } = require('./hilfe.js');

function wand(t) {
  const a = aufbau(t);
  const live = []; const post = [];
  const p = neuePinnwand({ db: a.db, live: { melde: (b, wer) => live.push([b, wer]) }, push: { anPerson: (w, i) => post.push([w, i]) }, anhaenge: a.anhaenge });
  const ctx = (wer, mehr) => ({ sitzung: { member: a.person(wer) }, ...mehr });
  const ruf = (name, wer, daten = {}, id = null) => p.routen[name].lauf(ctx(wer, { daten, id }));
  return {
    ...a, p, wandLive: live, wandPost: post,
    neu: (wer, d = {}) => ruf('POST /api/notes', wer, { text: 'Hallo', pinned: false, expires: '', notify: false, files: [], ...d }).id,
    aendere: (wer, id, d = {}) => ruf('PUT /api/notes/:id', wer, { text: 'Neu', pinned: false, expires: '', files: [], ...d }, id),
    loesche: (wer, id) => ruf('DELETE /api/notes/:id', wer, {}, id),
    stimme: (wer, id, options) => ruf('PUT /api/notes/:id/vote', wer, { options }, id),
    alle: (wer) => ruf('GET /api/notes', wer).notes,
    hoch: async (wer) => (await a.anhaenge.routen['POST /api/files'].lauf(ctx(wer, { req: Object.assign(Readable.from([Buffer.from('%PDF-1.4')]), { headers: { 'content-type': 'application/pdf', 'x-dateiname': 'B.pdf' } }) }))).id,
    datei: (wer, id) => a.anhaenge.routen['GET /api/files/:id'].lauf(ctx(wer, { id })).then(() => true, (f) => { assert.equal(f.status, 404); return false; }),
    platte: () => fs.readdirSync(a.ordner).length,
  };
}
const status = (n) => (f) => f.status === n;
const POLL = { poll: { multiple: false, options: [{ text: 'Pizza' }, { text: 'Nudeln' }] } };

test('Alle sehen Zettel, aendern darf nur der Autor, loeschen auch Verwaltende', (t) => {
  const a = wand(t);
  const id = a.neu(LENA, { text: ' Hund war draussen ' });
  for (const p of [MAMA, PAPA, OPA, LENA]) {
    const [z] = a.alle(p);
    assert.equal(z.text, 'Hund war draussen');
    assert.deepEqual([z.canEdit, z.canDelete], [p === LENA, p === LENA || p === MAMA || p === PAPA]);
  }
  for (const p of [MAMA, OPA]) assert.throws(() => a.aendere(p, id), status(403));
  assert.throws(() => a.loesche(OPA, id), status(403));
  a.aendere(LENA, id, { text: 'Anders' });
  assert.equal(a.alle(OPA)[0].text, 'Anders');
  a.loesche(MAMA, id);
  assert.deepEqual(a.alle(LENA), []);
  assert.throws(() => a.aendere(LENA, id), status(404));
  assert.throws(() => a.neu(MAMA, { text: '  ' }), status(400));
  assert.deepEqual(a.wandLive[0], ['notes', undefined]);
});

test('Angeheftetes steht oben, Abgelaufenes verschwindet samt Datei', async (t) => {
  const a = wand(t);
  const f = await a.hoch(MAMA);
  const g = await a.hoch(MAMA);
  const wichtig = a.neu(MAMA, { text: 'Wichtig', pinned: true });
  const kurz = a.neu(MAMA, { text: 'Kurz', expires: '2027-01-05', files: [f] });
  const bleibt = a.neu(OPA, { text: 'Bleibt' });
  assert.deepEqual(a.alle(PAPA).map((z) => z.id), [wichtig, bleibt, kurz]);
  assert.throws(() => a.neu(MAMA, { expires: '2027-01-03' }), status(400));
  assert.equal(await a.datei(LENA, f), true);
  assert.equal(await a.datei(PAPA, g), false); // hochgeladen, aber an keinem Zettel
  t.mock.timers.setTime(zeitpunkt('2027-01-05', '23:59'));
  assert.equal(a.alle(PAPA).length, 3);
  t.mock.timers.setTime(zeitpunkt('2027-01-06', '00:01'));
  assert.equal(a.alle(PAPA).length, 2);
  assert.equal(await a.datei(LENA, f), false);
  assert.throws(() => a.stimme(PAPA, kurz, []), status(404));
  a.p.raeumeAuf();
  assert.equal(a.platte(), 1);
  assert.equal(a.db.prepare('SELECT count(*) AS n FROM notes').get().n, 2);
});

test('Dateien: fremde und schon benutzte lassen sich nicht anhaengen, Entferntes wird geloescht', async (t) => {
  const a = wand(t);
  const f = await a.hoch(MAMA);
  assert.throws(() => a.neu(OPA, { files: [f] }), status(409));
  const id = a.neu(MAMA, { files: [f] });
  assert.throws(() => a.neu(MAMA, { files: [f] }), status(409));
  a.anhaenge.raeumeAuf(Date.now() + 48 * 3600e3); // Dateien an Zetteln gelten als benutzt
  assert.equal(a.platte(), 1);
  a.aendere(MAMA, id, { files: [f] });
  assert.equal(a.alle(OPA)[0].files.length, 1);
  a.aendere(MAMA, id, { files: [] });
  assert.equal(a.platte(), 0);
  // Ein privater Anhang an einem Termin wird durch die Pinnwand nicht sichtbar.
  const privat = await a.hoch(PAPA);
  a.db.prepare("INSERT INTO events (title, start_date, end_date, place, note, pickup_text, private) VALUES ('P', '2027-01-05', '2027-01-05', '', '', '', 1)").run();
  const ev = a.db.prepare('SELECT max(id) AS id FROM events').get().id;
  a.db.prepare('INSERT INTO event_members VALUES (?, ?)').run(ev, PAPA);
  a.anhaenge.setze(ev, [privat]);
  assert.throws(() => a.neu(PAPA, { files: [privat] }), status(409));
  assert.equal(await a.datei(MAMA, privat), false);
});

test('Abstimmung: eine oder mehrere Antworten, Stimme aendern und zuruecknehmen', (t) => {
  const a = wand(t);
  const id = a.neu(MAMA, { text: 'Was essen wir?', ...POLL });
  const wahl = () => a.alle(OPA)[0].poll.options.map((o) => o.votes);
  const [pizza, nudeln] = a.alle(OPA)[0].poll.options.map((o) => o.id);
  a.stimme(LENA, id, [pizza]); a.stimme(OPA, id, [pizza]); a.stimme(OPA, id, [nudeln]);
  assert.deepEqual(wahl(), [[LENA], [OPA]]);
  assert.throws(() => a.stimme(LENA, id, [pizza, nudeln]), status(400));
  assert.throws(() => a.stimme(LENA, id, [999]), status(409));
  assert.deepEqual(wahl(), [[LENA], [OPA]]);
  // Nach der ersten Stimme nur noch ergaenzen
  const o = (...texte) => ({ text: 'Was essen wir?', poll: { multiple: false, options: texte } });
  assert.throws(() => a.aendere(MAMA, id, o({ id: pizza, text: 'Salat' }, { id: nudeln, text: 'Nudeln' })), status(409));
  assert.throws(() => a.aendere(MAMA, id, o({ id: pizza, text: 'Pizza' }, { text: 'Suppe' })), status(409));
  a.aendere(MAMA, id, o({ id: pizza, text: 'Pizza' }, { id: nudeln, text: 'Nudeln' }, { text: 'Suppe' }));
  assert.deepEqual(wahl(), [[LENA], [OPA], []]);
  a.stimme(LENA, id, []); a.stimme(OPA, id, []);
  a.aendere(MAMA, id, { text: 'F', poll: { multiple: true, options: [{ id: pizza, text: 'Pizza' }, { id: nudeln, text: 'Reis' }] } });
  a.stimme(LENA, id, [pizza, nudeln]);
  assert.deepEqual(wahl(), [[LENA], [LENA]]);
  a.db.prepare('DELETE FROM members WHERE id = ?').run(LENA);
  assert.deepEqual(wahl(), [[], []]);
  assert.throws(() => a.neu(MAMA, { poll: { multiple: false, options: [{ text: 'Eins' }] } }), status(400));
  assert.throws(() => a.neu(MAMA, { poll: { multiple: false, options: [{ text: 'Ja' }, { text: 'ja' }] } }), status(400));
  assert.throws(() => a.stimme(MAMA, a.neu(MAMA), [pizza]), status(400));
});

test('Nachricht nur auf Wunsch, an alle mit Konto ausser dem Autor', (t) => {
  const a = wand(t);
  a.neu(MAMA);
  assert.deepEqual(a.wandPost, []);
  a.neu(LENA, { text: 'x'.repeat(400), notify: true });
  assert.deepEqual(a.wandPost.map(([w]) => w), [MAMA, PAPA, OPA]);
  assert.equal(a.wandPost[0][1].title, 'Neuer Zettel von Lena');
  assert.ok(a.wandPost[0][1].body.length <= 150);
  assert.equal(a.wandPost[0][1].pfad, '/?ansicht=pinnwand');
});
