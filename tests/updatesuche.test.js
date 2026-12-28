'use strict';
// Updatesuche gegen ein nachgestelltes GitHub.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { zipTeile } = require('../server/zip.js');
const { neueUpdatesuche } = require('../server/updatesuche.js');
const { neueProgramme } = require('../server/programme.js');

const WURZEL = path.join(__dirname, '..');
async function packe(dateien) {
  const teile = [];
  for await (const t of zipTeile(Object.entries(dateien).map(([name, x]) => ({ name, groesse: Buffer.byteLength(x), zeit: Date.now(), lies: async () => Buffer.from(x) })))) teile.push(t);
  return Buffer.concat(teile);
}

test('Updatesuche: finden, laden, Pruefsumme vergleichen, ablehnen', async (t) => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'updatesuche-'));
  const da = {}; const anfragen = []; let api = { tag_name: 'v0.0.1' }; let status = 200;
  const server = http.createServer((req, res) => {
    anfragen.push([req.url, req.headers['user-agent'], req.headers.cookie]);
    if (req.url === '/api') { res.writeHead(status, { location: '/woanders' }); return res.end(typeof api === 'string' ? api : JSON.stringify(api)); }
    const [, pfad] = /^\/download\/(.+)$/.exec(req.url) || [];
    if (pfad && da[pfad]) { res.writeHead(302, { location: `/lager/${pfad}` }); return res.end(); } // GitHub leitet Downloads weiter
    const lager = da[req.url.replace('/lager/', '')];
    res.writeHead(lager ? 200 : 404); res.end(lager);
  }).listen(0, '127.0.0.1');
  await new Promise((ok) => server.on('listening', ok));
  process.env.UPDATE_URL = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { delete process.env.UPDATE_URL; server.close(); server.closeAllConnections(); fs.rmSync(ordner, { recursive: true, force: true }); });

  const programme = neueProgramme({ ordner, wurzel: WURZEL });
  const eigene = programme.eigene;
  const neu = () => neueUpdatesuche({ ordner, neueste: programme.neueste, vergleiche: programme.vergleiche, bereite: async (d) => ({ version: await programme.bereite(d) }) });
  let s = neu();
  const liste = () => fs.readdirSync(path.join(ordner, 'updates')).filter((n) => n !== 'suche.json');
  assert.deepEqual([s.stand().available, s.stand().at, s.faellig()], [null, null, true]);

  // Aeltere und gleiche Versionen sind keine Updates
  await s.suche();
  assert.equal(s.stand().available, null);
  api = { tag_name: `v${eigene}` }; await s.suche();
  assert.equal(s.stand().available, null);
  assert.equal(s.faellig(), false);
  assert.equal(s.faellig(Date.now() + 25 * 3600 * 1000), true);
  await assert.rejects(s.lade(), /keine neuere Version/);
  assert.deepEqual(anfragen[0], ['/api', 'family-app', undefined]);

  // Noch nichts veroeffentlicht ist kein Fehler, alles andere schon
  status = 404; await s.suche(); assert.equal(s.stand().error, null);
  for (const [st, a, muster] of [[403, '', /in einer Stunde/], [500, '', /nicht wie erwartet \(500\)/], [200, 'kein json', /nicht wie erwartet/], [200, { tag_name: 'v9.9.9/../x' }, /nicht wie erwartet/], [200, {}, /nicht wie erwartet/], [302, '', /nicht erreichbar/]]) {
    status = st; api = a;
    await assert.rejects(s.suche(), muster, String(st));
    assert.match(s.stand().error, muster);
  }
  assert.equal(s.faellig(Date.now() + 25 * 3600 * 1000), true);
  assert.equal(s.faellig(), false);

  // Eine neue Version, erst ohne Paket, dann mit falscher und zuletzt mit richtiger Pruefsumme
  const V = '90.0.0'; const name = `update-${V}.zip`; const pfad = `v${V}/${name}`;
  const zip = await packe({ 'package.json': JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(WURZEL, 'package.json'), 'utf8')), version: V }), 'server/start.js': fs.readFileSync(path.join(WURZEL, 'server/start.js'), 'utf8') });
  const summe = `sha256:${crypto.createHash('sha256').update(zip).digest('hex')}`;
  const mit = (...assets) => { api = { tag_name: `v${V}`, assets }; };
  status = 200; mit();
  await s.suche();
  assert.equal(s.stand().available, V);
  assert.match(s.stand().notes, /\/tag\/v90\.0\.0$/);
  assert.equal(neu().stand().available, V, 'bleibt nach einem Neustart bekannt');
  for (const a of [[], [{ name: 'anderes.zip', digest: summe }], [{ name }], [{ name, digest: 'md5:1' }], [null]]) { mit(...a); await assert.rejects(s.lade(), /kein vollständiges Paket/); }
  mit({ name, digest: summe });
  await assert.rejects(s.lade(), /\(404\)/);
  da[pfad] = Buffer.concat([zip, Buffer.from('x')]);
  await assert.rejects(s.lade(), /passt nicht zur Prüfsumme/);
  assert.deepEqual(liste(), []);
  da[pfad] = zip;
  const [a, b] = await Promise.all([s.lade(), s.lade()]); // doppelt getippt
  assert.deepEqual([a, b], [{ version: V }, { version: V }]);
  assert.equal(programme.neueste(), V);
  assert.equal(s.stand().available, null);

  // Abschalten gilt auch nach einem Neustart
  s.setzeAuto(false); s = neu();
  assert.equal(s.faellig(Date.now() + 99 * 24 * 3600 * 1000), false);
});
