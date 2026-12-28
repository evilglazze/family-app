'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { neuePasskeys, GUELTIG_MS } = require('../server/passkeys.js');
const { ApiFehler } = require('../server/pruefe.js');
const { geraet } = require('./schluesselgeraet.js');
const { aufbau, MAMA, PAPA } = require('./hilfe.js');

const O = 'https://familie.example.de';
const status = (n) => (f) => f.status === n;
function bau(t) {
  const a = aufbau(t); let zeit = Date.now();
  const p = neuePasskeys({ db: a.db, uhr: () => zeit });
  const r = p.routen({ gebremst() {}, melde() {}, anmelden: (ctx, id) => ({ id }), async bestaetige(ctx, pw) { if (ctx.daten.passkey) return p.bestaetige(ctx, ctx.daten.passkey); if (pw !== 'pw') throw new ApiFehler(403, 'Passwort'); } });
  const ctx = (wer, daten = {}, x = {}) => ({ daten, herkunft: O, id: null, sitzung: wer ? { sessionId: wer, member: a.person(wer) } : null, ...x });
  const ruf = async (name, wer, daten, x) => r[name].lauf(ctx(wer, daten, x));
  const aufgabe = async (zweck, wer, mehr = {}) => (await ruf('POST /api/passkeys/options', wer, { purpose: zweck, ...mehr })).challenge;
  const richteEin = async (wer, art) => { const g = geraet(O, art); await ruf('POST /api/passkeys', wer, { name: 'iPhone', credential: g.neu(await aufgabe('register', wer, { password: 'pw' })) }); return g; };
  const melde = async (g, x, c) => ruf('POST /api/passkeys/login', null, { credential: g.nutze(c ?? await aufgabe('login'), x) });
  return { ...a, p, ruf, ctx, aufgabe, richteEin, melde, weiter: (ms) => { zeit += ms; } };
}

test('Passkey: einrichten nur mit Passwort, anmelden mit allen Verfahren', async (t) => {
  const a = bau(t);
  await assert.rejects(a.aufgabe('register', MAMA, { password: 'x' }), status(403));
  await assert.rejects(a.aufgabe('register', null), status(401));
  await assert.rejects(a.aufgabe('confirm', null), status(401));
  assert.equal(a.p.gibtEs(), false);
  for (const art of ['ec', 'rsa', 'ed']) assert.deepEqual(await a.melde(await a.richteEin(MAMA, art)), { id: MAMA });
  assert.deepEqual([a.p.gibtEs(), a.p.hat(MAMA), a.p.hat(PAPA)], [true, true, false]);
  const { passkeys } = await a.ruf('GET /api/passkeys', MAMA);
  assert.deepEqual(Object.keys(passkeys[0]), ['id', 'name', 'createdAt', 'lastUsed']);
  assert.equal((await a.ruf('GET /api/passkeys', PAPA)).passkeys.length, 0);
});

test('Passkey: der Schluessel kommt aus der Antwort des Geraets, Kaputtes wird abgelehnt', async (t) => {
  const a = bau(t);
  const neu = async (g, x, mehr = {}) => a.ruf('POST /api/passkeys', MAMA, { name: 'iPhone', credential: { ...g.neu(await a.aufgabe('register', MAMA, { password: 'pw' }), x), ...mehr } });
  const soll403 = async (g, x, mehr) => assert.rejects(neu(g, x, mehr), status(403));
  for (const art of ['ec', 'rsa', 'ed']) {
    const g = geraet(O, art);
    await soll403(g, { cose: g.cose(undefined, -9) }); // anderes Verfahren
    const echt = g.cose();
    for (const n of [0, 1, 5, echt.length - 1]) await soll403(g, { cose: echt.subarray(0, n) });
  }
  const g = geraet(O);
  const krumm = Buffer.from(g.cose()); krumm[krumm.length - 1] ^= 1; // Punkt liegt nicht auf der Kurve
  await soll403(g, { cose: krumm });
  for (const cose of ['bf', 'ff', 'a1a1', 'a201020102', 'bb7fffffffffffffff', 'ba7fffffff', '9a7fffffff', 'a1035affffffff', '8181818181818100']) { await soll403(g, { cose: Buffer.from(cose, 'hex') }); await soll403(g, { roh: Buffer.from(cose, 'hex') }); }
  await soll403(g, {}, { attestation: undefined });
  await soll403(g, { roh: Buffer.from('a0', 'hex') });
  assert.equal(a.p.gibtEs(), false);
  await neu(g, { danach: Buffer.from('a16370726600', 'hex') }); // Erweiterungen hinter dem Schluessel stoeren nicht
  assert.deepEqual(await a.melde(g), { id: MAMA });
});

test('Passkey: Faelschungen und Wiederholungen werden abgelehnt', async (t) => {
  const a = bau(t); const g = await a.richteEin(MAMA);
  const c = await a.aufgabe('login'); const einmal = g.nutze(c);
  await a.ruf('POST /api/passkeys/login', null, { credential: einmal });
  await assert.rejects(a.ruf('POST /api/passkeys/login', null, { credential: einmal }), status(403));
  for (const x of [{ client: { origin: 'https://boese.example.de' } }, { client: { type: 'webauthn.create' } }, { client: { crossOrigin: true } }, { rp: 'boese.example.de' }, { flags: 0x01 }, { flags: 0x04 }]) await assert.rejects(a.melde(g, x), status(403), JSON.stringify(x));
  // Unterschrift eines anderen Geraets unter derselben Kennung
  const fremd = geraet(O).nutze(await a.aufgabe('login'));
  await assert.rejects(a.ruf('POST /api/passkeys/login', null, { credential: { ...fremd, id: g.id } }), status(403));
  await assert.rejects(a.melde(geraet(O)), status(404));
  await assert.rejects(a.melde(g, {}, 'ausgedacht'), status(403));
  const alt = await a.aufgabe('login'); a.weiter(GUELTIG_MS + 1);
  await assert.rejects(a.melde(g, {}, alt), status(403));
  for (const kaputt of [undefined, null, {}, { id: '', clientData: 'x', authData: 'x' }, { id: g.id, clientData: '!!', authData: 'AA' }]) await assert.rejects(a.ruf('POST /api/passkeys/login', null, { credential: kaputt }), status(403));
  // Zaehlt ein Geraet mit, darf der Stand nicht zurueckgehen.
  await a.melde(g, { stand: 5 });
  await assert.rejects(a.melde(g, { stand: 5 }), status(403));
  await a.melde(g, { stand: 6 });
});

test('Passkey: Bestaetigung gilt nur fuer Person, Sitzung und Zweck', async (t) => {
  const a = bau(t); const g = await a.richteEin(MAMA); const papa = await a.richteEin(PAPA);
  const pruefe = async (wer, zeichen, x) => a.p.bestaetige(a.ctx(wer, {}, x), zeichen);
  await pruefe(MAMA, g.nutze(await a.aufgabe('confirm', MAMA)));
  await assert.rejects(pruefe(MAMA, g.nutze(await a.aufgabe('login'))), status(403));
  await assert.rejects(pruefe(PAPA, g.nutze(await a.aufgabe('confirm', MAMA))), status(403));
  await assert.rejects(pruefe(MAMA, papa.nutze(await a.aufgabe('confirm', MAMA))), status(404));
  await assert.rejects(pruefe(MAMA, g.nutze(await a.aufgabe('confirm', MAMA)), { sitzung: { sessionId: 99, member: a.person(MAMA) } }), status(403));
  await assert.rejects(a.ruf('POST /api/passkeys/login', null, { credential: g.nutze(await a.aufgabe('confirm', MAMA)) }), status(403));
  // Ein vorhandener Passkey ersetzt beim Einrichten des naechsten das Passwort.
  assert.ok(await a.aufgabe('register', MAMA, { passkey: g.nutze(await a.aufgabe('confirm', MAMA)) }));
});

test('Passkey: Einrichten prueft Kennung und Schluessel, Loeschen nur eigene', async (t) => {
  const a = bau(t); const neu = async (x, mehr) => { const g = geraet(O); return a.ruf('POST /api/passkeys', MAMA, { name: 'iPhone', credential: { ...g.neu(await a.aufgabe('register', MAMA, { password: 'pw' }), x), ...mehr } }); };
  await assert.rejects(neu({ flags: 0x05 }), status(403));
  await assert.rejects(neu({ flags: 0x41 }), status(403));
  for (const mehr of [{ id: 'AAAA' }, { attestation: 'AAAA' }, { attestation: null }, { attestation: {} }]) await assert.rejects(neu({}, mehr), status(403), JSON.stringify(mehr));
  const g = await a.richteEin(MAMA);
  const [{ id }] = (await a.ruf('GET /api/passkeys', MAMA)).passkeys;
  await assert.rejects(a.ruf('DELETE /api/passkeys/:id', PAPA, {}, { id }), status(404));
  assert.equal((await a.ruf('DELETE /api/passkeys/:id', MAMA, {}, { id })).credentialId, g.id);
  await assert.rejects(a.melde(g), status(404));
  for (let i = 0; i < 10; i++) await a.richteEin(MAMA);
  await assert.rejects(a.aufgabe('register', MAMA, { password: 'pw' }), status(409));
});
