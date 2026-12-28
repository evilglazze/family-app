'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { neueAnhaenge } = require('../server/anhaenge.js');
const { safeRouten } = require('../server/safe.js');
const { neuesBackup } = require('../server/backup.js');
const { einspielRouten } = require('../server/einspielen.js');
const { aufraeumRouten } = require('../server/aufraeumen.js');
const { ApiFehler } = require('../server/pruefe.js');
const { aufbau, MAMA, PAPA, OPA, LENA, BEN } = require('./hilfe.js');

const status = (n) => (f) => f.status === n;
const b64 = (n) => crypto.randomBytes(n).toString('base64');
const paket = () => ({ salt: b64(16), rounds: 600000, data: b64(60) });
const uid = () => crypto.randomBytes(16).toString('hex');

function tresor(t) {
  const a = aufbau(t);
  t.mock.method(console, 'log', () => {});
  const home = path.dirname(path.dirname(a.ordner));
  const live = [];
  const x = { db: a.db, home, live: { melde: (b, wer) => live.push([b, wer && [...wer].sort()]) }, push: { anPerson() {} }, async bestaetige(ctx, p) { if (p !== 'pw') throw new ApiFehler(403, 'Passwort'); } };
  const anhaenge = neueAnhaenge({ db: a.db, home });
  const backup = neuesBackup(x);
  const r = { ...anhaenge.routen, ...safeRouten({ ...x, anhaenge }), ...einspielRouten({ ...x, backup }), ...aufraeumRouten({ ...x, anhaenge, backup }) };
  let proof = b64(32);
  const ruf = async (name, wer, daten = {}, { id = null, query = '', nachweis = proof, req } = {}) => {
    if (r[name].admin && a.person(wer).role !== 'admin') throw new ApiFehler(403, 'nur Verwalter');
    return r[name].lauf({ daten, id, req, nachweis, query: new URLSearchParams(query), sitzung: { sessionId: 1, member: a.person(wer) } });
  };
  const datei = async (wer, inhalt = 'geheim', typ = 'application/octet-stream', name = 'POST /api/safe/files') => (await ruf(name, wer, {}, { req: Object.assign(Readable.from([Buffer.from(inhalt)]), { headers: { 'content-type': typ } }) })).id;
  return {
    ...a, home, live, ruf, datei, backup, anhaenge,
    neuerNachweis: () => { proof = b64(32); return proof; },
    richteEin: (wer = MAMA) => ruf('POST /api/safe', wer, { proof, key: paket(), recovery: paket() }),
    dok: async (wer, files = [], x2 = {}) => (await ruf('POST /api/safe/docs', wer, { uid: uid(), data: b64(80), files, ...x2 })).id,
    da: () => fs.readdirSync(a.ordner).length,
  };
}

test('Safe: nur Erwachsene mit Zugang, und nur mit Nachweis', async (t) => {
  const a = tresor(t);
  const sieht = async (wer) => (await a.ruf('GET /api/safe', wer)).safe;
  assert.deepEqual([await sieht(MAMA), await sieht(OPA), await sieht(LENA)], [{ exists: false, access: false, invited: false, passkey: false }, null, null]);
  await assert.rejects(a.richteEin(OPA), status(403));
  await a.richteEin();
  await assert.rejects(a.richteEin(PAPA), status(409));
  assert.deepEqual([await sieht(MAMA), await sieht(PAPA), await sieht(OPA), await sieht(LENA), await sieht(BEN)],
    [{ exists: true, access: true, invited: false, passkey: false }, { exists: true, access: false, invited: false, passkey: false }, null, null, null]);
  const f = await a.datei(MAMA);
  const id = await a.dok(MAMA, [f]);
  const alle = [['GET /api/safe/docs'], ['POST /api/safe/docs', { uid: uid(), data: b64(80), files: [] }], ['PUT /api/safe/docs/:id', { data: b64(80), files: [], version: 1 }, id], ['DELETE /api/safe/docs/:id', {}, id],
    ['GET /api/safe/files/:id', {}, f], ['GET /api/safe/access'], ['POST /api/safe/access', { memberId: OPA, key: paket() }], ['DELETE /api/safe/access/:id', {}, MAMA], ['PUT /api/safe/recovery', { key: paket() }]];
  for (const [name, d, nr] of alle) {
    for (const wer of [PAPA, OPA, LENA]) await assert.rejects(a.ruf(name, wer, d, { id: nr }), status(404), `${name} ${wer}`);
    // Angemeldet, aber ohne Safe-Passwort
    for (const nachweis of [null, '', b64(32), 'x'.repeat(500)]) await assert.rejects(a.ruf(name, MAMA, d, { id: nr, nachweis }), status(409), name);
  }
  for (const wer of [OPA, LENA]) for (const kind of ['member', 'invite', 'recovery']) await assert.rejects(a.ruf('GET /api/safe/key', wer, {}, { query: `kind=${kind}` }), status(404));
  await assert.rejects(a.ruf('PUT /api/safe/key', OPA, { key: paket() }), status(404));
  await assert.rejects(a.datei(PAPA), status(404));
  // Auch nicht ueber die Wege fuer gewoehnliche Anhaenge
  for (const wer of [MAMA, PAPA, LENA]) await assert.rejects(a.ruf('GET /api/files/:id', wer, {}, { id: f }), status(404));
  const lose = await a.datei(MAMA);
  assert.throws(() => a.neu(MAMA, { title: 'X', start: '2027-02-01', members: [MAMA, LENA], files: [lose] }), status(409));
  assert.equal((await a.ruf('GET /api/safe/docs', MAMA)).docs.length, 1);
  assert.equal((await a.ruf('GET /api/safe/files/:id', MAMA, {}, { id: f })).datei.inhalt.toString(), 'geheim');
});

test('Safe: einladen, beitreten, entziehen, Notfallcode', async (t) => {
  const a = tresor(t);
  await a.richteEin();
  const lade = (memberId, wer = MAMA) => a.ruf('POST /api/safe/access', wer, { memberId, key: paket() });
  for (const wer of [LENA, BEN, 99, null]) await assert.rejects(lade(wer), status(400));
  await assert.rejects(lade(MAMA), status(409));
  await lade(OPA);
  const hole = (wer, kind) => a.ruf('GET /api/safe/key', wer, {}, { query: `kind=${kind}` });
  assert.ok((await hole(OPA, 'invite')).key.salt);
  await assert.rejects(hole(OPA, 'recovery'), status(404));
  t.mock.timers.setTime(Date.now() + 25 * 3600 * 1000);
  await assert.rejects(hole(OPA, 'invite'), status(404));
  await assert.rejects(a.ruf('PUT /api/safe/key', OPA, { key: paket() }), status(404));
  await lade(OPA);
  await assert.rejects(a.ruf('PUT /api/safe/key', OPA, { key: paket() }, { nachweis: b64(32) }), status(409));
  for (const key of [null, { ...paket(), rounds: 1000 }, { ...paket(), salt: 'x' }, { ...paket(), data: b64(61) }]) await assert.rejects(a.ruf('PUT /api/safe/key', OPA, { key }), status(400));
  await a.ruf('PUT /api/safe/key', OPA, { key: paket() });
  await assert.rejects(hole(OPA, 'invite'), status(404)); // gilt einmal
  assert.deepEqual((await a.ruf('GET /api/safe/access', OPA)).access.map((x) => [x.id, x.state]), [[MAMA, 'member'], [PAPA, 'none'], [OPA, 'member']]);
  assert.ok(a.live.every(([, wer]) => !wer.includes(LENA)));
  await assert.rejects(a.ruf('DELETE /api/safe/access/:id', MAMA, {}, { id: MAMA }), status(409));
  await a.ruf('DELETE /api/safe/access/:id', MAMA, {}, { id: OPA });
  assert.deepEqual(a.live.at(-1), ['safe', [MAMA, PAPA, OPA]]);
  await assert.rejects(a.ruf('GET /api/safe/docs', OPA), status(404));
  // Wer verwaltet, kommt mit dem Notfallcode hinein
  assert.ok((await hole(PAPA, 'recovery')).key);
  await a.ruf('PUT /api/safe/key', PAPA, { key: paket() });
  assert.equal((await a.ruf('GET /api/safe', PAPA)).safe.access, true);
  // Wird jemand zum Kind, ist der Zugang weg
  await lade(OPA);
  await a.ruf('PUT /api/safe/key', OPA, { key: paket() });
  a.db.prepare('UPDATE members SET is_child = 1 WHERE id = ?').run(OPA);
  await assert.rejects(a.ruf('GET /api/safe/docs', OPA), status(404));
});

test('Safe: Dokumente aendern, fremde Dateien, Aufraeumen und Loeschen', async (t) => {
  const a = tresor(t);
  await a.richteEin();
  a.db.prepare("INSERT INTO safe_keys (kind, member_id, salt, rounds, data, created_at) VALUES ('member', ?, 's', 1, 'd', 1)").run(PAPA);
  const [f, g, vonPapa] = [await a.datei(MAMA), await a.datei(MAMA), await a.datei(PAPA)];
  const id = await a.dok(MAMA, [f, g]);
  for (const files of [[vonPapa], [f], [999], ['1'], null]) await assert.rejects(a.dok(MAMA, files), (e) => [400, 409].includes(e.status));
  const jpeg = await a.datei(MAMA, Buffer.from([0xff, 0xd8, 0xff, 0]), 'image/jpeg', 'POST /api/files');
  await assert.rejects(a.dok(MAMA, [jpeg]), status(409));
  await assert.rejects(a.datei(MAMA, 'x', 'application/pdf'), status(415));
  await assert.rejects(a.datei(MAMA, 'x', 'application/octet-stream', 'POST /api/files'), status(415));
  await assert.rejects(a.dok(MAMA, [], { data: b64(24001) }), status(400));
  await assert.rejects(a.dok(MAMA, [], { uid: '../x' }), status(400));
  await a.ruf('PUT /api/safe/docs/:id', PAPA, { data: b64(90), files: [f, vonPapa], version: 1 }, { id });
  await assert.rejects(a.ruf('PUT /api/safe/docs/:id', MAMA, { data: b64(90), files: [], version: 1 }, { id }), status(409));
  assert.equal(a.da(), 3); // g ist weg
  // Weder das stuendliche Aufraeumen noch "Aufraeumen" ruehren den Safe an, lose Dateien verfallen
  t.mock.timers.setTime(Date.now() + 26 * 3600 * 1000);
  a.anhaenge.raeumeAuf();
  assert.equal(a.da(), 2);
  assert.deepEqual((await a.ruf('GET /api/cleanup', MAMA, {}, { query: 'until=2027-01-04' })).cleanup, { events: 0, files: 0, bytes: 0 });
  await a.ruf('DELETE /api/safe/docs/:id', MAMA, {}, { id });
  assert.equal(a.da(), 0);
  await a.dok(MAMA, [await a.datei(MAMA)]);
  await assert.rejects(a.ruf('POST /api/safe/reset', MAMA, { password: 'falsch' }), status(403));
  await a.ruf('POST /api/safe/reset', PAPA, { password: 'pw' });
  assert.deepEqual([a.da(), (await a.ruf('GET /api/safe', MAMA)).safe.exists], [0, false]);
});

test('Safe im Backup: kommt mit Dateien und Zugaengen zurueck', async (t) => {
  const a = tresor(t);
  await a.richteEin();
  const f = await a.datei(MAMA, 'chiffrat');
  const id = await a.dok(MAMA, [f]);
  await a.backup.sichere('manuell');
  const spiele = async (name) => { const { preview } = await a.ruf('POST /api/backup/check', MAMA, { name }); await a.ruf('POST /api/backup/restore', MAMA, { token: preview.token, password: 'pw' }); return preview; };
  await a.ruf('POST /api/safe/reset', MAMA, { password: 'pw' });
  assert.equal(a.da(), 0);
  const v = await spiele('manuell');
  assert.deepEqual([v.safe, v.back.safe_docs, v.missing], [true, 1, []]);
  assert.equal((await a.ruf('GET /api/safe/docs', MAMA)).docs[0].id, id);
  assert.equal((await a.ruf('GET /api/safe/files/:id', MAMA, {}, { id: f })).datei.inhalt.toString(), 'chiffrat');
  assert.equal((await spiele('vor-wiederherstellung')).lost.safe_docs, 1);
  assert.equal((await a.ruf('GET /api/safe', MAMA)).safe.exists, false);
});

test('Ablaufdatum: Erinnerung um 8 Uhr an alle mit Zugang, ohne das Dokument zu nennen', async (t) => {
  const { monateVorher } = require('../server/safe.js');
  const { neueErinnerungen } = require('../server/erinnerung.js');
  const { zeitpunkt } = require('../server/zeit.js');
  assert.deepEqual([['2027-05-31', 3], ['2027-03-15', 3], ['2028-03-31', 1], ['2027-01-31', 1]].map((x) => monateVorher(...x)), ['2027-02-28', '2026-12-15', '2028-02-29', '2026-12-31']);
  const a = tresor(t); // heute ist der 4. Januar 2027
  await a.richteEin();
  a.db.prepare("INSERT INTO safe_keys (kind, member_id, salt, rounds, data, created_at) VALUES ('member', ?, 's', 1, 'd', 1), ('member', ?, 's', 1, 'd', 1), ('invite', ?, 's', 1, 'd', 1)").run(PAPA, LENA, OPA);
  const post = [];
  const erinnerungen = neueErinnerungen({ db: a.db, push: { bereit: true, abosVon: (p) => [p], async senden([p], i) { post.push([p, i.title, i.body, i.pfad]); return { erfolgreich: 1 }; } } });
  const um = async (tag, zeit) => { t.mock.timers.setTime(zeitpunkt(tag, zeit)); await erinnerungen.takt(Date.now()); return post.splice(0).sort((x, y) => x[0] - y[0]); };
  const eins = ['Dokumentensafe', 'Ein Dokument im Safe läuft bald ab.', '/?ansicht=infos&safe=1'];
  const id = await a.dok(MAMA, [], { expires: '2027-05-10', remind: '3,1' });
  await a.dok(MAMA, [], { expires: '2027-05-10', remind: null });
  assert.deepEqual(await um('2027-02-10', '07:59'), []);
  assert.deepEqual(await um('2027-02-10', '08:00'), [[MAMA, ...eins], [PAPA, ...eins]]);
  assert.deepEqual(await um('2027-02-10', '08:01'), []);
  // Zwei am selben Tag kommen als eine Nachricht
  await a.dok(MAMA, [], { expires: '2027-05-10', remind: '1' });
  assert.deepEqual((await um('2027-04-10', '08:00')).map((p) => [p[0], p[2]]), [[MAMA, '2 Dokumente im Safe laufen bald ab.'], [PAPA, '2 Dokumente im Safe laufen bald ab.']]);
  // Verlaengert beginnt es von vorn, eine Aenderung ohne neues Datum laesst es dabei. Alte Apps schicken kein Datum mit.
  const aendere = (version, x = {}) => a.ruf('PUT /api/safe/docs/:id', MAMA, { data: b64(80), files: [], version, ...x }, { id });
  await aendere(1, { expires: '2028-05-10', remind: '3,1' });
  await aendere(2);
  const { expires, remind, remind_since: seit } = a.db.prepare('SELECT * FROM safe_docs WHERE id = ?').get(id);
  assert.deepEqual([expires, remind, seit], ['2028-05-10', '3,1', zeitpunkt('2027-04-10', '08:00')]);
  assert.equal((await um('2028-02-10', '08:00')).length, 2);
  await aendere(3, { expires: null, remind: '1' });
  assert.deepEqual(await um('2028-04-10', '08:00'), []);
  for (const x of [{ expires: '2027-02-30' }, { expires: 'x' }, { expires: '2029-01-01', remind: '2' }, { expires: '2029-01-01', remind: 5 }]) await assert.rejects(aendere(4, x), status(400), JSON.stringify(x));
  // Der Server gibt das Datum nur mit dem Chiffrat zusammen verschluesselt weiter, nicht einzeln
  assert.deepEqual(Object.keys((await a.ruf('GET /api/safe/docs', MAMA)).docs[0]), ['id', 'uid', 'data', 'version']);
});

test('Safe: Oeffnen mit Passkey nur fuer eigene und nur aus dem offenen Safe', async (t) => {
  const a = tresor(t);
  await a.richteEin();
  const neu = (person, id) => a.db.prepare("INSERT INTO passkeys (member_id, credential_id, public_key, algorithm, sign_count, name, created_at) VALUES (?, ?, 'k', -7, 0, 'iPhone', 1)").run(person, id);
  neu(MAMA, 'mama1'); neu(MAMA, 'mama2'); neu(PAPA, 'papa1');
  const key = () => ({ salt: b64(16), data: b64(60) });
  const setze = (wer, id, x) => a.ruf('POST /api/safe/passkeys', wer, { id, key: key() }, x);
  const liste = async (wer) => (await a.ruf('GET /api/safe/passkeys', wer)).passkeys.map((p) => [p.id, Boolean(p.key)]);
  await assert.rejects(setze(MAMA, 'mama1', { nachweis: b64(32) }), status(409));
  await assert.rejects(setze(PAPA, 'papa1'), status(404)); // kein Zugang
  await assert.rejects(liste(PAPA), status(404));
  await assert.rejects(setze(MAMA, 'papa1'), status(409));
  for (const kaputt of [null, { salt: 'x', data: b64(60) }, { salt: b64(16), data: b64(61) }]) await assert.rejects(a.ruf('POST /api/safe/passkeys', MAMA, { id: 'mama1', key: kaputt }), status(400));
  await setze(MAMA, 'mama1'); await setze(MAMA, 'mama1');
  assert.deepEqual(await liste(MAMA), [['mama1', true], ['mama2', false]]);
  assert.equal((await a.ruf('GET /api/safe', MAMA)).safe.passkey, true);
  // Mit dem Passkey verschwindet das Paket
  a.db.prepare("DELETE FROM passkeys WHERE credential_id = 'mama1'").run();
  const anzahl = () => a.db.prepare('SELECT count(*) AS n FROM safe_passkeys').get().n;
  assert.equal(anzahl(), 0);
  await setze(MAMA, 'mama2');
  await assert.rejects(a.ruf('DELETE /api/safe/passkeys', MAMA, {}, { nachweis: null }), status(409));
  await a.ruf('DELETE /api/safe/passkeys', MAMA);
  assert.equal(anzahl(), 0);
  // Entzogener Zugang und geloeschter Safe nehmen alles mit
  a.db.prepare("INSERT INTO safe_keys (kind, member_id, salt, rounds, data, created_at) VALUES ('member', ?, 's', 1, 'd', 1)").run(PAPA);
  await setze(PAPA, 'papa1'); await setze(MAMA, 'mama2');
  await a.ruf('DELETE /api/safe/access/:id', MAMA, {}, { id: PAPA });
  assert.deepEqual([anzahl(), (await a.ruf('GET /api/safe', PAPA)).safe.passkey], [1, false]);
  await a.ruf('POST /api/safe/reset', MAMA, { password: 'pw' });
  assert.equal(anzahl(), 0);
});
