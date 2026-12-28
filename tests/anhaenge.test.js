'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Readable } = require('node:stream');
const { aufbau, MAMA, PAPA, OPA, LENA } = require('./hilfe.js');

function mitDateien(t) {
  const a = aufbau(t);
  const ctx = (wer, mehr) => ({ sitzung: { member: a.person(wer) }, ...mehr });
  return {
    ...a,
    async hoch(wer) {
      const req = Object.assign(Readable.from([Buffer.from('%PDF-1.4')]), { headers: { 'content-type': 'application/pdf', 'x-dateiname': 'Brief.pdf' } });
      return (await a.anhaenge.routen['POST /api/files'].lauf(ctx(wer, { req }))).id;
    },
    darf: (wer, id) => a.anhaenge.routen['GET /api/files/:id'].lauf(ctx(wer, { id })).then(() => true, (f) => { assert.equal(f.status, 404); return false; }),
    platte: () => fs.readdirSync(a.ordner).length,
  };
}
const DATEN = { title: 'T', start: '2027-01-05', startTime: '10:00', members: [MAMA, LENA] };

test('Anhaenge sieht, wer den Termin sieht, auch nach Aenderung der Betroffenen', async (t) => {
  const a = mitDateien(t);
  const f = await a.hoch(MAMA);
  const id = a.neu(MAMA, { ...DATEN, members: [PAPA], files: [f] }); // Mama selbst ist nicht dabei
  const sehen = async () => { const l = []; for (const p of [MAMA, PAPA, OPA, LENA]) if (await a.darf(p, f)) l.push(p); return l; };
  assert.deepEqual(await sehen(), [PAPA]);
  a.aendere(PAPA, id, { ...DATEN, members: [PAPA, OPA] }); // aeltere App ohne Angabe behaelt den Anhang
  assert.deepEqual(await sehen(), [PAPA, OPA]);
  a.aendere(OPA, id, { ...DATEN, members: [PAPA], files: [f] });
  assert.deepEqual(await sehen(), [PAPA]);
  // Kindertermin: Eltern lesen mit, auch den Anhang
  const g = await a.hoch(LENA);
  a.neu(LENA, { files: [g] });
  assert.deepEqual([await a.darf(MAMA, g), await a.darf(PAPA, g), await a.darf(OPA, g)], [true, true, false]);
});

test('Fremde Dateien lassen sich nicht an eigene Termine haengen', async (t) => {
  const a = mitDateien(t);
  const f = await a.hoch(MAMA);
  assert.throws(() => a.neu(PAPA, { files: [f] }), { status: 409 });
  const id = a.neu(MAMA, { files: [f] });
  assert.throws(() => a.neu(PAPA, { files: [f] }), { status: 409 });
  assert.throws(() => a.neu(MAMA, { files: [f] }), { status: 409 }); // haengt schon woanders
  const eigen = a.neu(PAPA, {});
  assert.throws(() => a.aendere(PAPA, eigen, { ...DATEN, members: [PAPA], files: [f] }), { status: 409 });
  for (const files of ['x', [1.5], Array.from({ length: 11 }, (_, i) => i + 1)]) assert.throws(() => a.aendere(MAMA, id, { ...DATEN, files }), { status: 400 });
  assert.equal(a.liste(MAMA)[0].files.length, 1);
  // Kind darf an einem zugeteilten Termin nichts anhaengen
  const zugeteilt = a.neu(MAMA, DATEN);
  const vomKind = await a.hoch(LENA);
  assert.throws(() => a.aendere(LENA, zugeteilt, { ...DATEN, files: [vomKind] }), { status: 403 });
});

test('Serie: eine Datei fuer alle, geloest wird nur verwiesen, geloescht erst am Ende', async (t) => {
  const a = mitDateien(t);
  const f = await a.hoch(MAMA);
  const s = { ...DATEN, repeat: { unit: 'week', every: 1, days: [2] } };
  const id = a.neu(MAMA, { ...s, files: [f] });
  assert.equal(a.liste(MAMA).every((e) => e.files[0].id === f), true);
  a.aendere(MAMA, id, { ...s, scope: 'one', occurrence: '2027-01-12', start: '2027-01-13', files: [f] });
  assert.equal(a.platte(), 1);
  const einzeln = a.liste(MAMA).find((e) => e.start === '2027-01-13').id;
  a.loesche(MAMA, id, { scope: 'one', occurrence: '2027-01-19' });
  a.loesche(MAMA, id, { scope: 'all', occurrence: '2027-01-05' });
  assert.deepEqual([a.platte(), await a.darf(LENA, f)], [1, true]);
  a.aendere(MAMA, einzeln, { ...DATEN, start: '2027-01-13', files: [] });
  assert.deepEqual([a.platte(), a.db.prepare('SELECT count(*) AS n FROM files').get().n], [0, 0]);
});

test('Nie gespeicherte Uploads verschwinden nach einem Tag, andere bleiben', async (t) => {
  const a = mitDateien(t);
  await a.hoch(MAMA);
  a.neu(MAMA, { files: [await a.hoch(MAMA)] });
  a.anhaenge.raeumeAuf(Date.now() + 23 * 3600 * 1000);
  assert.equal(a.platte(), 2);
  a.anhaenge.raeumeAuf(Date.now() + 25 * 3600 * 1000);
  assert.equal(a.platte(), 1);
  for (let i = 0; i < 30; i++) await a.hoch(PAPA);
  await assert.rejects(a.hoch(PAPA), { status: 429 });
});
