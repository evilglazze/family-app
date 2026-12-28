'use strict';
// Verwaltung der Instanzen mit echten Unterprozessen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { zipTeile } = require('../server/zip.js');
const { liesZugang, neuerZugang, CODE_MS } = require('../server/zugang.js');
const { neueInstanzen } = require('../server/instanzen.js');
const { start: nasStart } = require('../werkzeuge/nas-kopie.js');

const PORT = 18096; const A = 18097; const B = 18098; const EIGEN = 18099;
const START = path.join(__dirname, '../server/start.js');
const warte = async (bedingung, was) => { for (let i = 0; i < 150; i++) { try { const r = await bedingung(); if (r) return r; } catch { /* noch nicht */ } await new Promise((ok) => setTimeout(ok, 100)); } assert.fail(`Zeit abgelaufen: ${was}`); };
// fetch laesst keinen eigenen Host-Kopf zu
const roh = (pfad, headers, methode = 'GET') => new Promise((ok, nein) => { http.request({ host: '127.0.0.1', port: PORT, path: pfad, method: methode, headers }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }).on('error', nein).end(methode === 'GET' ? undefined : '{}'); });

test('Verwaltung: anlegen, einladen, steuern, sperren, aendern, entfernen', async (t) => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'verwaltung-'));
  const ordner = path.join(basis, 'instanzen');
  fs.mkdirSync(ordner);
  fs.writeFileSync(path.join(ordner, 'verwaltung.json'), JSON.stringify({ port: PORT, instanzen: [] }));
  fs.writeFileSync(path.join(basis, 'config.json'), JSON.stringify({ port: EIGEN, publicUrl: 'https://eigen.example.de' }));
  const env = { ...process.env, FAMILY_HOME: basis, FAMILY_INSTANZEN: ordner, PORT: '1', FERIEN_URL: '', WETTER_URL: '', UPDATE_URL: '' };
  let dienst; let text = '';
  const hoch = async () => { text = ''; dienst = spawn(process.execPath, [START, '--verwaltung'], { env }); for (const s of [dienst.stdout, dienst.stderr]) s.on('data', (x) => { text += x; }); await warte(() => text.includes('Strg+C'), text); };
  const runter = async (signal = 'SIGTERM') => { if (!dienst) return; const zu = new Promise((ok) => dienst.on('close', ok)); dienst.kill(signal); await zu; dienst = null; };
  t.after(async () => { await runter(); fs.rmSync(basis, { recursive: true, force: true }); });
  const ruf = async (m, p, d) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/${p}`, { method: m, headers: { origin: `http://127.0.0.1:${PORT}`, 'x-zugang': liesZugang(ordner), ...(m !== 'GET' && { 'content-type': 'application/json' }) }, body: m === 'GET' ? undefined : JSON.stringify(d || {}) }); return { status: r.status, ...(await r.json()) }; };
  const stand = async (id) => (await ruf('GET', 'instanzen')).instances.find((i) => i.id === id);
  const bis = (id, zustand) => warte(async () => (await stand(id)).state === zustand && stand(id), `${id} ${zustand}`);
  let cookie = '';
  const app = async (port, m, p, d) => { const r = await fetch(`http://127.0.0.1:${port}/api/${p}`, { method: m, headers: { cookie, origin: `http://127.0.0.1:${port}`, ...(d && { 'content-type': 'application/json' }) }, body: d && JSON.stringify(d) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { status: r.status, ...(await r.json()) }; };
  await hoch();

  // Ohne Schluessel geht nichts, ein Code gilt einmal
  const key = liesZugang(ordner);
  assert.match(key, /^[\w-]{43}$/);
  assert.deepEqual([await roh('/api/instanzen', { host: `127.0.0.1:${PORT}` }), await roh('/api/instanzen', { host: `127.0.0.1:${PORT}`, 'x-zugang': `${key.slice(1)}x` }), await roh('/api/instanzen', { host: `127.0.0.1:${PORT}`, 'x-zugang': key })], [401, 401, 200]);
  for (const p of ['dienst/beenden', 'zugang/code', 'umzug', 'gibtesnicht']) assert.equal(await roh(`/api/${p}`, { host: `127.0.0.1:${PORT}`, origin: `http://127.0.0.1:${PORT}`, 'content-type': 'application/json' }, 'POST'), 401, p);
  const { code: einmal } = await ruf('POST', 'zugang/code');
  assert.equal((await ruf('POST', 'zugang', { code: einmal })).key, key);
  assert.deepEqual([(await ruf('POST', 'zugang', { code: einmal })).status, (await ruf('POST', 'zugang', {})).status], [401, 401]);
  assert.doesNotMatch(text, new RegExp(key));

  // Nur direkt an diesem Rechner, keine fremde Website, kein weiterleitender Webserver
  const host = `127.0.0.1:${PORT}`;
  assert.deepEqual([await roh('/', { host }), await roh('/', { host: `localhost:${PORT}` }), await roh('/', { host: 'boese.example' }), await roh('/api/instanzen', { host: 'boese.example' }), await roh('/api/instanzen', { host, 'x-forwarded-for': '1.2.3.4' })], [200, 200, 403, 403, 403]);
  assert.deepEqual([await roh('/api/instanzen', { host, 'content-type': 'application/json' }, 'POST'), await roh('/api/instanzen', { host, origin: 'https://boese.example', 'content-type': 'application/json' }, 'POST'), await roh('/api/instanzen', { host, origin: `http://${host}`, 'x-zugang': key, 'content-type': 'text/plain' }, 'POST')], [403, 403, 415]);
  for (const p of ['/verwaltung.json', '/../config.json', '/app.js', '/api/instanzen/..%2f', '/zugang.txt']) assert.equal(await roh(p, { host, 'x-zugang': key }), 404, p);
  const lan = Object.values(os.networkInterfaces()).flat().find((n) => n.family === 'IPv4' && !n.internal)?.address;
  if (lan) assert.equal(await new Promise((ok) => { const s = net.connect(PORT, lan, () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); }), false);

  // Eingaben und Ports
  const gut = { name: 'Familie Müller', url: 'mueller.example.de', port: A };
  const besetzt = net.createServer().listen(B, '127.0.0.1');
  await new Promise((ok) => besetzt.on('listening', ok));
  for (const [d, muster] of [[{ ...gut, port: 'x' }, /Port/], [{ ...gut, port: 80 }, /ab 1024/], [{ ...gut, port: PORT }, /diese Verwaltung/], [{ ...gut, port: EIGEN }, /eigene Family App/], [{ ...gut, port: B }, /anderes Programm/],
    [{ ...gut, name: ' ' }, /Namen/], [{ ...gut, url: 'http://mueller.example.de' }, /Subdomain/], [{ ...gut, url: 'mueller' }, /Subdomain/], [{ ...gut, url: 'eigen.example.de' }, /eigene/], [{ ...gut, url: 'mueller.example.de:81' }, /ohne Port/]]) {
    const r = await ruf('POST', 'instanzen', d);
    assert.ok(r.status >= 400 && r.status < 500 && muster.test(r.error), JSON.stringify([d, r]));
  }
  besetzt.close();
  assert.deepEqual(fs.readdirSync(ordner), ['programme', 'updates', 'verwaltung.json', 'zugang.txt']);
  assert.ok((await ruf('GET', 'port')).suggestion >= 8101);

  // Zwei gleichzeitig mit demselben Port: nur eine gewinnt
  const paar = await Promise.all([ruf('POST', 'instanzen', gut), ruf('POST', 'instanzen', { ...gut, name: 'Andere', url: 'andere.example.de' })]);
  assert.deepEqual(paar.map((r) => r.status), [200, 409]);
  const { id, code } = paar[0].instance;
  assert.match(id, /^familie-mueller-[0-9a-f]{4}$/);
  assert.match(code, /^\d{8}$/);
  await bis(id, 'laeuft');
  assert.equal(JSON.parse(fs.readFileSync(path.join(ordner, id, 'config.json'), 'utf8')).encrypted, true);
  const zwei = (await ruf('POST', 'instanzen', { name: 'Zweite', url: 'https://zwei.example.de/', port: B })).instance;
  await bis(zwei.id, 'laeuft');

  // Die Einladung uebersteht einen Neustart, danach ist sie verbraucht
  await runter(); await hoch();
  await bis(id, 'laeuft');
  assert.equal((await stand(id)).code, code);
  assert.equal((await app(A, 'POST', 'setup', { name: 'Kunigunde', color: 'himmel', username: 'kunigunde', password: 'mamas-geheimwort', code: '00000000' === code ? '1' : '00000000' })).status, 403);
  assert.equal((await app(A, 'POST', 'setup', { name: 'Kunigunde', color: 'himmel', username: 'kunigunde', password: 'mamas-geheimwort', code })).status, 200);
  await app(A, 'POST', 'todos', { title: 'Quittenmarmelade', members: [] });
  await warte(async () => (await stand(id)).code === null, 'Einladung verbraucht');
  assert.equal((await ruf('DELETE', `instanzen/${id}`)).status, 409);

  // Steuern: Der Dienst behaelt den Schluessel, solange er laeuft
  assert.equal((await ruf('POST', `instanzen/${id}/stopp`)).status, 200);
  await bis(id, 'gestoppt');
  await assert.rejects(fetch(`http://127.0.0.1:${A}/`));
  assert.equal((await ruf('POST', 'instanzen', { ...gut, name: 'Dritte', url: 'drei.example.de' })).status, 409); // Port gehoert auch gestoppt noch dazu
  await ruf('POST', `instanzen/${id}/start`);
  await bis(id, 'laeuft');
  // Absturz einer App: kommt von selbst wieder, die andere merkt nichts
  const { pid } = JSON.parse(fs.readFileSync(path.join(ordner, id, 'steuerung', 'status.json'), 'utf8'));
  process.kill(pid, 'SIGKILL');
  await warte(async () => JSON.parse(fs.readFileSync(path.join(ordner, id, 'steuerung', 'status.json'), 'utf8')).pid !== pid && (await stand(id)).state === 'laeuft', 'nach Absturz');
  assert.equal((await stand(zwei.id)).state, 'laeuft');

  // Dienst weg, auch hart: Die Apps enden mit, danach gesperrt, bis ein Geraet kommt
  await ruf('POST', `instanzen/${zwei.id}/stopp`);
  await bis(zwei.id, 'gestoppt');
  await runter('SIGKILL');
  await warte(() => fetch(`http://127.0.0.1:${A}/`).then(() => false, () => true), 'App endet mit dem Dienst');
  await hoch();
  await bis(id, 'gesperrt');
  assert.equal((await stand(id)).lock.devices, 0);
  assert.match((await ruf('POST', `instanzen/${id}/wecken`)).error, /Kein Gerät/);
  assert.equal((await stand(zwei.id)).state, 'gestoppt'); // bleibt gestoppt
  assert.deepEqual((await app(A, 'GET', 'todos')).todos.map((x) => x.title), ['Quittenmarmelade']);
  await bis(id, 'laeuft');
  assert.equal((await stand(id)).lock, null);

  // Port aendern: zieht um und bleibt offen
  assert.equal((await ruf('PUT', `instanzen/${id}`, { ...gut, port: B })).status, 409);
  assert.equal((await ruf('DELETE', `instanzen/${zwei.id}`)).status, 200);
  assert.ok(!fs.existsSync(path.join(ordner, zwei.id)));
  assert.equal((await ruf('PUT', `instanzen/${id}`, { ...gut, name: 'Müllers', port: B })).status, 200);
  await warte(async () => (await app(B, 'GET', 'todos')).todos?.length === 1, 'neuer Port');
  await assert.rejects(fetch(`http://127.0.0.1:${A}/`));

  // Die Verwaltung und ihre Dateien verraten nichts aus der Familie
  const { lines } = await ruf('GET', `instanzen/${id}/protokoll`);
  assert.ok(lines.length > 5);
  const alles = JSON.stringify([await ruf('GET', 'instanzen'), lines, text, fs.readFileSync(path.join(ordner, 'verwaltung.json'), 'utf8')]);
  for (const wort of ['Kunigunde', 'kunigunde', 'Quitten', 'geheimwort', code]) assert.ok(!alles.includes(wort), wort);
  assert.equal((await ruf('GET', 'instanzen/gibtsnicht/protokoll')).status, 404);

  // Ein zweiter Start erkennt den ersten
  const nochmal = spawnSync(process.execPath, [START, '--verwaltung'], { env, encoding: 'utf8' });
  assert.deepEqual([nochmal.status, /laeuft schon/.test(nochmal.stdout)], [0, true]);
});

// ---------- Aktualisieren, loeschen, uebernehmen, umziehen ----------
async function schreibeZip(datei, dateien) {
  const liste = Object.entries(dateien).map(([name, x]) => ({ name, groesse: Buffer.byteLength(x), zeit: Date.now(), lies: async () => Buffer.from(x) }));
  const teile = [];
  for await (const x of zipTeile(liste)) teile.push(x);
  fs.writeFileSync(datei, Buffer.concat(teile));
}
function buehne(t, PORT2) {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'verwaltung-'));
  const ordner = path.join(basis, 'instanzen');
  fs.mkdirSync(ordner);
  fs.writeFileSync(path.join(ordner, 'verwaltung.json'), JSON.stringify({ port: PORT2, instanzen: [] }));
  const env = { ...process.env, FAMILY_HOME: basis, FAMILY_INSTANZEN: ordner, FERIEN_URL: '', WETTER_URL: '', UPDATE_URL: '' };
  const x = { basis, ordner, text: '', dienst: null };
  x.hoch = async () => { x.text = ''; x.dienst = spawn(process.execPath, [START, '--verwaltung'], { env }); for (const s of [x.dienst.stdout, x.dienst.stderr]) s.on('data', (d) => { x.text += d; }); await warte(() => x.text.includes('Strg+C'), 'Verwaltung startet'); };
  x.runter = async () => { if (!x.dienst) return; const zu = new Promise((ok) => x.dienst.on('close', ok)); x.dienst.kill('SIGTERM'); await zu; x.dienst = null; };
  x.ruf = async (m, p, d) => { const r = await fetch(`http://127.0.0.1:${PORT2}/api/${p}`, { method: m, headers: { origin: `http://127.0.0.1:${PORT2}`, 'x-zugang': liesZugang(ordner), ...(m !== 'GET' && { 'content-type': 'application/json' }) }, body: m === 'GET' ? undefined : JSON.stringify(d || {}) }); return { status: r.status, ...(await r.json()) }; };
  x.stand = async (id) => (await x.ruf('GET', 'instanzen')).instances.find((i) => i.id === id);
  x.bis = (id, zustand) => warte(async () => (await x.stand(id))?.state === zustand && x.stand(id), `${id} ${zustand}`);
  x.verzeichnis = () => JSON.parse(fs.readFileSync(path.join(ordner, 'verwaltung.json'), 'utf8'));
  t.after(async () => { await x.runter(); fs.rmSync(basis, { recursive: true, force: true }); });
  return x;
}
function handy() {
  let cookie = '';
  return async (port, m, p, d) => { const r = await fetch(`http://127.0.0.1:${port}/api/${p}`, { method: m, headers: { cookie, origin: `http://127.0.0.1:${port}`, ...(d && { 'content-type': 'application/json' }) }, body: d && JSON.stringify(d) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { status: r.status, ...(await r.json()) }; };
}
const PAKET = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
const quelle = (n) => fs.readFileSync(path.join(__dirname, '..', n), 'utf8');
const paket = (version) => ({ 'package.json': JSON.stringify({ ...PAKET, version }), 'server/start.js': quelle('server/start.js') });
const richteEin = async (x, name, port, app) => {
  const { instance } = await x.ruf('POST', 'instanzen', { name, url: `${name.toLowerCase()}.example.de`, port });
  await x.bis(instance.id, 'laeuft');
  assert.equal((await app(port, 'POST', 'setup', { name: 'Kunigunde', color: 'himmel', username: 'kunigunde', password: 'mamas-geheimwort', code: instance.code })).status, 200);
  assert.equal((await app(port, 'POST', 'todos', { title: `Quitten ${name}`, members: [] })).status, 200);
  await warte(async () => (await x.stand(instance.id)).code === null, 'eingerichtet');
  return instance.id;
};
const titel = async (app, port) => (await app(port, 'GET', 'todos')).todos?.map((z) => z.title);

test('Updates: pruefen, einzeln, Rueckweg, kaputte Versionen, Verwaltung selbst, ohne Sperre', async (t) => {
  const x = buehne(t, 18100);
  await x.hoch();
  const eins = handy(); const zwei = handy();
  const a = await richteEin(x, 'Alpha', 18101, eins); const b = await richteEin(x, 'Beta', 18102, zwei);
  const lege = (n, d) => schreibeZip(path.join(x.ordner, 'updates', n), d);
  const da = async () => (await x.ruf('GET', 'instanzen')).updates.map((u) => u.version);
  // Fremdes, Kaputtes und Aelteres
  await lege('update-0.1.0.zip', paket('0.1.0'));
  await lege('update-7.0.0.zip', { ...paket('7.0.0'), '../boese.js': 'x' });
  await lege('update-7.0.1.zip', paket('7.0.2'));
  await lege('update-7.0.3.zip', { ...paket('7.0.3'), 'server/main.js': 'throw new Error("kaputt")' });
  assert.deepEqual(await da(), ['7.0.0', '7.0.1', '7.0.3']);
  for (const n of ['update-0.1.0.zip', 'gibtsnicht.zip', '../verwaltung.json']) assert.equal((await x.ruf('POST', 'updates', { file: n })).status, 404, n);
  for (const n of ['7.0.0', '7.0.1', '7.0.3']) assert.equal((await x.ruf('POST', 'updates', { file: `update-${n}.zip` })).status, 422, n);
  assert.deepEqual(fs.readdirSync(path.join(x.ordner, 'programme')), [PAKET.version]);
  assert.ok(!fs.existsSync(path.join(x.ordner, 'boese.js')) && !fs.existsSync(path.join(x.ordner, 'programme', 'boese.js')));
  for (const n of fs.readdirSync(path.join(x.ordner, 'updates'))) fs.rmSync(path.join(x.ordner, 'updates', n));

  await lege('update-7.1.0.zip', paket('7.1.0'));
  const suche = (await x.ruf('GET', 'instanzen')).search;
  assert.deepEqual([suche.auto, suche.at, suche.available], [true, null, null]);
  assert.equal((await x.ruf('PUT', 'updates/suche', { auto: false })).auto, false);
  assert.equal((await x.ruf('PUT', 'updates/suche', {})).status, 400);
  assert.equal((await x.ruf('POST', `instanzen/${a}/update`)).status, 409); // noch nicht geprueft
  assert.equal((await x.ruf('POST', 'updates', { file: 'update-7.1.0.zip' })).version, '7.1.0');
  assert.equal((await x.ruf('POST', `instanzen/${a}/update`)).instance.version, '7.1.0');
  assert.deepEqual([(await x.stand(a)).confined, (await x.stand(b)).confined], [true, true]);
  assert.deepEqual([(await x.stand(a)).state, (await x.stand(b)).version, (await x.stand(b)).updateTo], ['laeuft', PAKET.version, '7.1.0']);
  assert.deepEqual([await titel(eins, 18101), await titel(zwei, 18102)], [['Quitten Alpha'], ['Quitten Beta']]);
  // Rueckweg: Der Stand von vor dem Update, Spaeteres ist weg
  await eins(18101, 'POST', 'todos', { title: 'Danach', members: [] });
  assert.equal((await x.ruf('POST', `instanzen/${a}/zurueck`)).instance.version, PAKET.version);
  assert.deepEqual(await titel(eins, 18101), ['Quitten Alpha']);
  assert.equal((await x.ruf('POST', `instanzen/${a}/zurueck`)).status, 409);
  await x.ruf('POST', `instanzen/${a}/update`);

  // Besteht die Pruefung mit leeren Daten, scheitert aber mit echten: von selbst zurueck
  await lege('update-7.2.0.zip', { ...paket('7.2.0'), 'server/tresor.js': quelle('server/tresor.js').replace('#lade() {', '#lade() { throw new Error("Migration kaputt");') });
  assert.equal((await x.ruf('POST', 'updates', { file: 'update-7.2.0.zip' })).status, 200);
  const r = await x.ruf('POST', `instanzen/${a}/update`);
  assert.deepEqual([r.status, /läuft wieder mit 7\.1\.0/.test(r.error)], [409, true], r.error);
  assert.deepEqual([(await x.bis(a, 'laeuft')).version, await titel(eins, 18101)], ['7.1.0', ['Quitten Alpha']]);

  // Die Verwaltung selbst: Neustart ohne Sperre. Eine Version, die nicht hochkommt, faellt zurueck
  await lege('update-7.3.0.zip', paket('7.3.0'));
  assert.equal((await x.ruf('POST', 'updates', { file: 'update-7.3.0.zip' })).status, 200);
  assert.equal((await x.ruf('POST', 'dienst/update')).status, 200);
  await warte(async () => (await x.ruf('GET', 'instanzen')).version === '7.3.0', 'neue Verwaltung');
  await x.bis(a, 'laeuft'); await x.bis(b, 'laeuft');
  assert.equal(x.verzeichnis().dienstVorher, undefined);
  await lege('update-7.4.0.zip', { ...paket('7.4.0'), 'server/verwaltung.js': 'throw new Error("nein")' });
  await x.ruf('POST', 'updates', { file: 'update-7.4.0.zip' });
  await x.ruf('POST', 'dienst/update');
  await warte(async () => { const s = await x.ruf('GET', 'instanzen'); return s.version === '7.3.0' && s.serviceError === '7.4.0'; }, 'Rueckfall');
  await x.bis(a, 'laeuft'); await x.bis(b, 'laeuft');
  assert.deepEqual(await titel(zwei, 18102), ['Quitten Beta']);
  // Nicht mehr Gebrauchtes verschwindet beim naechsten Start
  await x.runter(); await x.hoch();
  assert.ok(!fs.existsSync(path.join(x.ordner, 'programme', '7.2.0')));
});

test('Loeschen: Name noetig, zurueckholen, endgueltig', async (t) => {
  const x = buehne(t, 18110);
  await x.hoch();
  const app = handy();
  const a = await richteEin(x, 'Alpha', 18111, app);
  assert.equal((await x.ruf('POST', `instanzen/${a}/loeschen`, { name: 'Beta' })).status, 400);
  assert.equal((await x.ruf('POST', `instanzen/${a}/loeschen`, { name: 'Alpha' })).status, 200);
  await assert.rejects(fetch('http://127.0.0.1:18111/'));
  assert.ok(!fs.existsSync(path.join(x.ordner, a)) && fs.existsSync(path.join(x.ordner, 'geloescht', a, 'data', 'stand.bin')));
  // Port inzwischen vergeben: kommt mit einem anderen zurueck, gesperrt, und das Geraet oeffnet sie
  const neu = (await x.ruf('POST', 'instanzen', { name: 'Gamma', url: 'gamma.example.de', port: 18111 })).instance;
  const z = await x.ruf('POST', `instanzen/${a}/zurueckholen`);
  assert.ok(z.newPort && z.newPort !== 18111);
  await x.bis(a, 'gesperrt');
  assert.deepEqual(await titel(app, z.newPort), ['Quitten Alpha']);
  await x.ruf('POST', `instanzen/${a}/loeschen`, { name: 'Alpha' });
  assert.equal((await x.ruf('POST', `instanzen/${neu.id}/endgueltig`)).status, 404); // nur Geloeschtes
  assert.equal((await x.ruf('POST', `instanzen/${a}/endgueltig`)).status, 200);
  assert.ok(!fs.existsSync(path.join(x.ordner, 'geloescht', a)));
  assert.deepEqual(Object.keys(x.verzeichnis().geloescht[0]).sort(), ['endgueltig', 'id']);
  assert.equal((await x.ruf('POST', `instanzen/${a}/zurueckholen`)).status, 404);
});

test('Eigene App uebernehmen, NAS-Kopie, wiederherstellen und Umzug', async (t) => {
  const x = buehne(t, 18120);
  const EIGEN2 = 18121;
  fs.writeFileSync(path.join(x.basis, 'config.json'), JSON.stringify({ port: EIGEN2, publicUrl: 'https://eigen.example.de' }));
  // Die eigene App laeuft mit ihrem eigenen Waechter
  let log = '';
  const eigen = spawn(process.execPath, [START], { env: { ...process.env, FAMILY_HOME: x.basis, FERIEN_URL: '', WETTER_URL: '', UPDATE_URL: '' } });
  eigen.stdout.on('data', (d) => { log += d; });
  t.after(() => eigen.kill('SIGKILL'));
  await warte(() => log.includes('Strg+C'), 'eigene App');
  const papa = handy(); const mama = handy();
  const code = /erste Konto: (\d{8})/.exec(log)[1];
  await papa(EIGEN2, 'POST', 'setup', { name: 'Papa', color: 'himmel', username: 'papa', password: 'papas-geheimwort', code });
  await papa(EIGEN2, 'POST', 'todos', { title: 'Reifen', members: [] });
  await papa(EIGEN2, 'POST', 'backup', {});
  await x.hoch();
  const u = await x.ruf('POST', 'uebernahme', { name: 'Meine Familie' });
  assert.equal(u.status, 200, u.error);
  const m = u.instance.id;
  assert.deepEqual([u.instance.port, u.instance.encrypted, u.instance.own, u.instance.state], [EIGEN2, false, true, 'laeuft']);
  assert.deepEqual(await titel(papa, EIGEN2), ['Reifen']); // dasselbe Geraet, noch angemeldet
  assert.ok(fs.existsSync(path.join(x.basis, 'data', 'family.db')) && fs.existsSync(path.join(x.ordner, m, 'backup', 'manuell', 'family.db')));
  assert.equal((await x.ruf('POST', 'uebernahme', { name: 'Nochmal' })).status, 409);
  assert.equal((await x.ruf('GET', 'instanzen')).ownPort, null);

  // NAS: alle Instanzen, Verzeichnis ohne Einladungen, Programm
  const f = await richteEin(x, 'Freunde', 18122, mama);
  const offen = (await x.ruf('POST', 'instanzen', { name: 'Offen', url: 'offen.example.de', port: 18123 })).instance;
  await mama(18122, 'POST', 'backup', {});
  const nacht = (id) => fs.cpSync(path.join(x.ordner, id, 'backup', 'manuell'), path.join(x.ordner, id, 'backup', '2027-01-05'), { recursive: true });
  nacht(m); nacht(f);
  const nas = path.join(x.basis, 'nas'); fs.mkdirSync(nas);
  t.mock.method(console, 'log', () => {}); t.mock.method(console, 'error', () => {});
  const kopie = () => nasStart([path.join(x.basis, 'backup'), nas, path.join(x.ordner, 'nas.json'), x.ordner]);
  assert.equal(await kopie(), 0);
  assert.deepEqual(fs.readdirSync(path.join(nas, 'instanzen')).sort(), [f, 'programme', 'verwaltung.json'].sort());
  assert.ok(fs.existsSync(path.join(nas, 'family-app', '2027-01-05', 'family.db')) && fs.existsSync(path.join(nas, 'instanzen', f, '2027-01-05', 'stand.bin')));
  assert.ok(!fs.readFileSync(path.join(nas, 'instanzen', 'verwaltung.json'), 'utf8').includes(offen.code));
  assert.equal(JSON.parse(fs.readFileSync(path.join(x.ordner, f, 'steuerung', 'nas.json'), 'utf8')).anzahl, 1);
  assert.equal(await kopie(), 0);

  // Umzug: angehalten, geprueft, erst danach laeuft alles, und nur auf einem Rechner
  await x.ruf('DELETE', `instanzen/${offen.id}`);
  await x.ruf('POST', 'umzug');
  await assert.rejects(fetch(`http://127.0.0.1:${EIGEN2}/`));
  assert.equal((await x.ruf('POST', `instanzen/${f}/start`)).status, 409);
  assert.equal((await x.ruf('POST', 'instanzen', { name: 'Neu', url: 'neu.example.de', port: 18124 })).status, 409);
  await x.runter(); // auch ein Neustart des alten Rechners startet nichts
  const y = buehne(t, 18120);
  fs.rmSync(y.ordner, { recursive: true });
  fs.cpSync(x.ordner, y.ordner, { recursive: true });
  const opfer = path.join(y.ordner, f, 'data', 'stand.bin');
  const gut = fs.readFileSync(opfer);
  fs.writeFileSync(opfer, gut.subarray(0, 100));
  await y.hoch();
  await new Promise((ok) => setTimeout(ok, 800));
  await assert.rejects(fetch(`http://127.0.0.1:${EIGEN2}/`));
  const p = await y.ruf('POST', 'umzug/abschliessen');
  assert.deepEqual([p.ok, p.wrong, p.examples], [false, 1, [`${f}/data/stand.bin`]]);
  fs.writeFileSync(opfer, gut);
  const fertig = await y.ruf('POST', 'umzug/abschliessen');
  assert.deepEqual([fertig.ok, fertig.instances], [true, 2]);
  await y.bis(m, 'laeuft'); await y.bis(f, 'gesperrt');
  assert.deepEqual([await titel(papa, EIGEN2), await titel(mama, 18122)], [['Reifen'], ['Quitten Freunde']]);
  await y.runter();
  // Abbrechen: Der alte macht weiter
  await x.hoch();
  assert.ok((await x.ruf('GET', 'instanzen')).move.ready);
  assert.equal((await x.ruf('POST', 'umzug/abbrechen')).status, 200);
  await x.bis(m, 'laeuft');
  await x.runter();

  // Totalausfall: leerer Rechner und die Kopie vom NAS
  const n = buehne(t, 18120);
  await n.hoch();
  assert.equal((await n.ruf('POST', 'einlesen', { path: path.join(nas, 'instanzen') })).status, 400);
  const { report } = await n.ruf('POST', 'einlesen', { path: nas });
  assert.deepEqual(report.map((z) => [z.name, z.ok]), [['Meine Familie', true], ['Freunde', true], ['Offen', false]]);
  await n.bis(m, 'laeuft'); await n.bis(f, 'gesperrt');
  assert.deepEqual([await titel(papa, EIGEN2), await titel(mama, 18122)], [['Reifen'], ['Quitten Freunde']]);
  assert.ok((await n.ruf('POST', 'einlesen', { path: nas })).report.every((z) => !z.ok));
  // Endgueltig geloescht: verschwindet auch auf dem NAS, die eigene Familie nie
  await n.ruf('POST', `instanzen/${f}/loeschen`, { name: 'Freunde' });
  const kopie2 = () => nasStart([path.join(n.basis, 'backup'), nas, path.join(n.ordner, 'nas.json'), n.ordner]);
  await kopie2();
  assert.ok(fs.existsSync(path.join(nas, 'instanzen', f)));
  await n.ruf('POST', `instanzen/${f}/endgueltig`);
  assert.equal(await kopie2(), 0);
  assert.ok(!fs.existsSync(path.join(nas, 'instanzen', f)) && fs.existsSync(path.join(nas, 'family-app', '2027-01-05')));
});

test('Uebernahme misslingt: Die eigene App laeuft weiter wie bisher', async (t) => {
  const x = buehne(t, 18130);
  fs.writeFileSync(path.join(x.basis, 'config.json'), JSON.stringify({ port: 18131, publicUrl: 'https://eigen.example.de' }));
  fs.mkdirSync(path.join(x.basis, 'data')); fs.mkdirSync(path.join(x.basis, 'steuerung'));
  fs.writeFileSync(path.join(x.basis, 'data', 'family.db'), 'kaputt'.repeat(500));
  await x.hoch();
  const r = await x.ruf('POST', 'uebernahme', { name: 'Meine' });
  assert.deepEqual([r.status, /wie bisher/.test(r.error)], [500, true]);
  assert.deepEqual([x.verzeichnis().uebernommen, x.verzeichnis().instanzen, (await x.ruf('GET', 'instanzen')).ownPort], [undefined, [], 18131]);
  assert.deepEqual(fs.readdirSync(x.ordner).sort(), ['programme', 'updates', 'verwaltung.json', 'zugang.txt']);
});

test('Subdomain pruefen: richtige Instanz, fremde, Proxy ohne Ziel, kein DNS', async (t) => {
  const x = buehne(t, 18140);
  t.mock.method(console, 'log', () => {});
  const v = neueInstanzen({ ordner: x.ordner, eigenes: x.basis });
  t.after(() => v.beendeAlle());
  const { id } = await v.anlegen({ name: 'Alpha', url: 'alpha.example.de', port: 18141 });
  await warte(() => v.liste()[0].state === 'laeuft', 'laeuft');
  const echt = await (await fetch('http://127.0.0.1:18141/api/kennung')).json();
  assert.match(echt.id, /^[0-9a-f]{24}$/);

  // Adresse des Proxys finden, eintragen und bei einer Aenderung melden
  const holen = globalThis.fetch;
  const alsProxy = t.mock.method(globalThis, 'fetch', (u) => holen(u.replace('https://alpha.example.de', 'http://127.0.0.1:18141'), { headers: { 'x-forwarded-for': '5.5.5.5' } }));
  assert.deepEqual(await v.pruefeSubdomain(id), { ok: true, proxy: '127.0.0.1' });
  assert.deepEqual(await v.findeProxy(), { proxy: '127.0.0.1' });
  const config = () => JSON.parse(fs.readFileSync(path.join(x.ordner, id, 'config.json'), 'utf8'));
  assert.equal('proxy' in config(), false);
  await assert.rejects(v.setzeProxy('proxy.lan'), { status: 400 });
  assert.deepEqual(await v.setzeProxy('127.0.0.1'), { proxy: '127.0.0.1', proxyOnly: false });
  assert.deepEqual([config().proxy, config().encrypted, v.stand().proxy], ['127.0.0.1', true, '127.0.0.1']);
  assert.equal((await v.pruefeSubdomain(id)).ok, true);
  // Nur noch der Proxy: vorher wird geprueft, ob die Adresse stimmt
  await assert.rejects(v.setzeProxy('10.0.0.7', true), { status: 409 });
  assert.equal(config().proxyOnly, false);
  assert.deepEqual(await v.setzeProxy('127.0.0.1', true), { proxy: '127.0.0.1', proxyOnly: true });
  assert.deepEqual([config().proxyOnly, v.stand().proxyOnly], [true, true]);
  const lan = Object.values(os.networkInterfaces()).flat().find((n) => n.family === 'IPv4' && !n.internal)?.address;
  if (lan) assert.equal((await holen(`http://${lan}:18141/api/state`)).status, 200); // vom selben Rechner
  await v.setzeProxy('127.0.0.1', false);
  await v.setzeProxy('10.0.0.7');
  assert.match((await v.pruefeSubdomain(id)).reason, /127\.0\.0\.1\. Eingetragen ist 10\.0\.0\.7/);
  await v.setzeProxy('', true);
  assert.equal(config().proxyOnly, false);
  assert.deepEqual([config().proxy, v.stand().proxy], ['', null]);
  alsProxy.mock.restore();

  // Anmeldesperren aufheben
  assert.deepEqual(await v.entsperre(id), {});
  v.steuere(id, 'stopp');
  await warte(() => v.liste()[0].state === 'gestoppt', 'gestoppt');
  await assert.rejects(v.entsperre(id), { status: 409 });
  v.steuere(id, 'start');
  await warte(() => v.liste()[0].state === 'laeuft', 'laeuft');

  let antwort;
  t.mock.method(globalThis, 'fetch', async () => antwort());
  const pruefe = async (a) => { antwort = a; return v.pruefeSubdomain(id); };
  assert.equal((await pruefe(() => Response.json(echt))).ok, true);
  assert.match((await pruefe(() => Response.json({ id: 'x' }))).reason, /etwas anderes/);
  assert.match((await pruefe(() => new Response('', { status: 502 }))).reason, /Port 18141/);
  assert.match((await pruefe(() => { throw Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }); })).reason, /DNS/);
  assert.match((await pruefe(() => { throw Object.assign(new Error('x'), { cause: { code: 'ERR_TLS_CERT_ALTNAME_INVALID' } }); })).reason, /Zertifikat/);
  assert.equal((await pruefe(() => { throw new Error('x'); })).unsure, true);
  assert.deepEqual(await v.setzeProxy('10.0.0.8', true), { unsure: true });
  assert.equal(v.stand().proxy, null);
  assert.deepEqual(await v.setzeProxy('10.0.0.8', true, true), { proxy: '10.0.0.8', proxyOnly: true });
  // Neue Instanzen bekommen beides mit
  const beta = await v.anlegen({ name: 'Beta', url: 'beta.example.de', port: 18139 });
  const c = JSON.parse(fs.readFileSync(path.join(x.ordner, beta.id, 'config.json'), 'utf8'));
  assert.deepEqual([c.proxy, c.proxyOnly], ['10.0.0.8', true]);
});

test('Port der Verwaltung gesperrt oder belegt: verstaendliche Meldung und Datei zum Aendern', async (t) => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'verwaltung-'));
  t.after(() => fs.rmSync(basis, { recursive: true, force: true }));
  const vorab = path.join(basis, 'sperre.js');
  fs.writeFileSync(vorab, "const { Server } = require('node:net'); Server.prototype.listen = function () { process.nextTick(() => this.emit('error', Object.assign(new Error('x'), { code: 'EACCES' }))); return this; };");
  const ordner = path.join(basis, 'instanzen');
  const r = spawnSync(process.execPath, ['--require', vorab, START, '--dienst'], { env: { ...process.env, FAMILY_HOME: basis, FAMILY_INSTANZEN: ordner }, encoding: 'utf8' });
  assert.match(r.stderr, /von Windows gesperrt oder vergeben.*verwaltung\.json/);
  assert.doesNotMatch(r.stderr, / at /);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ordner, 'verwaltung.json'), 'utf8')), { port: 8099, instanzen: [] });
});

test('Zugang: Code verfaellt, Schluessel bleibt ueber Neustarts, geloescht entsteht ein neuer', (t) => {
  const o = fs.mkdtempSync(path.join(os.tmpdir(), 'zugang-'));
  t.after(() => fs.rmSync(o, { recursive: true, force: true }));
  let zeit = 1000;
  const z = neuerZugang({ ordner: o, uhr: () => zeit });
  const key = liesZugang(o);
  const [a, b] = [z.neuerCode(), z.neuerCode()];
  assert.equal(z.loeseEin(a), key);
  zeit += CODE_MS + 1;
  assert.deepEqual([z.loeseEin(b), z.loeseEin(a), z.loeseEin(''), z.gilt(key), z.gilt(''), z.gilt(undefined)], [null, null, null, true, false, false]);
  assert.equal(neuerZugang({ ordner: o }).gilt(key), true);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(o, 'zugang.txt')).mode & 0o077, 0);
  fs.rmSync(path.join(o, 'zugang.txt'));
  assert.equal(neuerZugang({ ordner: o }).gilt(key), false);
});
