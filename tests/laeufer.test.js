'use strict';
// Instanzen mit eigenem Konto: der Laeufer als eigener Prozess, mit Administratorrechten auch wirklich unter anderen Benutzern.
const test = require('node:test');
const assert = require('node:assert/strict');
const liesStatus = require('./status.js');
const fs = require('node:fs');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { WebSocket, WebSocketServer } = require('ws');
const { zipTeile } = require('../server/zip.js');
const { liesZugang } = require('../server/zugang.js');
const { neuerFern } = require('../server/fern.js');
const { verbinde, PFAD } = require('../server/leitung.js');
const sicherung = require('../server/sicherung.js');

const APP = path.join(__dirname, '..');
const [PORT, A, B] = [18180, 18181, 18182];
const ROOT = process.getuid?.() === 0;
const warte = async (f, was, mal = 200) => { for (let i = 0; i < mal; i++) { try { const r = await f(); if (r) return r; } catch { /* noch nicht */ } await new Promise((ok) => setTimeout(ok, 100)); } assert.fail(`Zeit abgelaufen: ${was}`); };
const PAKET = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
async function schreibeZip(datei, dateien) {
  const liste = Object.entries(dateien).map(([name, x]) => ({ name, groesse: Buffer.byteLength(x), zeit: Date.now(), lies: async () => Buffer.from(x) }));
  const teile = [];
  for await (const x of zipTeile(liste)) teile.push(x);
  fs.writeFileSync(datei, Buffer.concat(teile));
}
const uidVon = {};
const alsBenutzer = (id) => (ROOT ? { uid: uidVon[id], gid: uidVon[id] } : {});

test('Eigenes Konto: einrichten, steuern, Neustart der Verwaltung, Update, Rueckweg, Trennung, zurueck', { timeout: 240000 }, async (t) => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'laeufer-'));
  const ordner = path.join(basis, 'instanzen');
  fs.mkdirSync(ordner);
  if (ROOT) for (const o of [basis, ordner]) fs.chmodSync(o, 0o711);
  fs.writeFileSync(path.join(ordner, 'verwaltung.json'), JSON.stringify({ port: PORT, instanzen: [] }));
  // Wie im App-Ordner: Was darin liegt, darf das Konto nicht lesen, nur den Ordner werkzeuge.
  const starter = path.join(basis, 'werkzeuge', 'laeufer-start.js');
  fs.mkdirSync(path.join(basis, 'werkzeuge'));
  for (const n of ['laeufer-start.js', 'package.json']) fs.copyFileSync(path.join(APP, 'werkzeuge', n), path.join(basis, 'werkzeuge', n));
  fs.writeFileSync(path.join(basis, 'package.json'), '{}', { mode: 0o600 });
  const env = { ...process.env, FAMILY_HOME: basis, FAMILY_INSTANZEN: ordner, FERIEN_URL: '', WETTER_URL: '', UPDATE_URL: '' };
  let dienst = null;
  const laeufer = {};
  const hoch = async () => { let text = ''; dienst = spawn(process.execPath, [path.join(APP, 'server/start.js'), '--verwaltung'], { env }); for (const s of [dienst.stdout, dienst.stderr]) s.on('data', (d) => { text += d; }); await warte(() => text.includes('Strg+C'), 'Verwaltung startet'); };
  const zu = async (p, signal = 'SIGTERM') => { if (!p || p.exitCode !== null || p.signalCode) return; const ende = new Promise((ok) => p.on('close', ok)); p.kill(signal); await ende; };
  const starteLaeufer = (id) => { laeufer[id] = spawn(process.execPath, [starter, path.join(ordner, id)], { cwd: basis, env: { ...process.env, FERIEN_URL: '', WETTER_URL: '', UPDATE_URL: '' }, stdio: 'ignore', ...alsBenutzer(id) }); };
  t.after(async () => { for (const p of Object.values(laeufer)) await zu(p); await zu(dienst); fs.rmSync(basis, { recursive: true, force: true }); });
  const ruf = async (m, p, d) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/${p}`, { method: m, headers: { origin: `http://127.0.0.1:${PORT}`, 'x-zugang': liesZugang(ordner), ...(m !== 'GET' && { 'content-type': 'application/json' }) }, body: m === 'GET' ? undefined : JSON.stringify(d || {}) }); return { status: r.status, ...(await r.json()) }; };
  const stand = async (id) => (await ruf('GET', 'instanzen')).instances.find((i) => i.id === id);
  const bis = (id, zustand) => warte(async () => { const i = await stand(id); return i.state === zustand && i; }, `${id} ${zustand}`);
  const cookies = {};
  const app = async (port, m, p, d) => { const r = await fetch(`http://127.0.0.1:${port}/api/${p}`, { method: m, headers: { cookie: cookies[port] || '', origin: `http://127.0.0.1:${port}`, ...(d && { 'content-type': 'application/json' }) }, body: d && JSON.stringify(d) }); if (r.headers.get('set-cookie')) cookies[port] = r.headers.get('set-cookie').split(';')[0]; return { status: r.status, ...(await r.json()) }; };
  const titel = async (port) => (await app(port, 'GET', 'todos')).todos?.map((z) => z.title);
  const pidVon = (id) => liesStatus(path.join(ordner, id, 'steuerung', 'status.json')).pid;
  // Was das Einrichtungsskript spaeter tut: Konto verlangen, Ordner uebergeben, Aufgabe starten
  const mitKonto = async (id, uid) => {
    uidVon[id] = uid;
    assert.equal((await ruf('POST', `instanzen/${id}/konto`, { on: true })).status, 200);
    assert.equal((await stand(id)).state, 'getrennt');
    if (ROOT) spawnSync('chown', ['-R', `${uid}:${uid}`, path.join(ordner, id)]);
    starteLaeufer(id);
  };
  await hoch();
  const ids = {};
  for (const [name, port] of [['Alpha', A], ['Beta', B]]) {
    const { instance } = await ruf('POST', 'instanzen', { name, url: `${name.toLowerCase()}.example.de`, port });
    ids[name] = instance.id;
    await bis(instance.id, 'laeuft');
    if (name === 'Alpha') await app(port, 'POST', 'setup', { name: 'Anna', color: 'himmel', username: 'anna', password: 'annas-geheimwort', code: instance.code });
  }
  const [a, b] = [ids.Alpha, ids.Beta];
  await app(A, 'POST', 'todos', { title: 'Quitten' });
  assert.equal((await stand(a)).account, false);
  const push = crypto.createECDH('prime256v1'); push.generateKeys();
  assert.equal((await app(A, 'POST', 'push/subscribe', { endpoint: 'https://gibt-es-nicht.notify.windows.com/x', keys: { p256dh: push.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } })).status, 200);

  // Umstellen: Danach ist die Instanz einmal gesperrt, das angemeldete Geraet oeffnet sie
  await mitKonto(a, 61001);
  await bis(a, 'gesperrt');
  assert.deepEqual(await titel(A), ['Quitten']);
  await bis(a, 'laeuft');
  // Mit offener Einladung: Der Code gilt auch nach dem Umstellen
  await mitKonto(b, 61002);
  const beta = await bis(b, 'laeuft');
  assert.equal((await app(B, 'POST', 'setup', { name: 'Bert', color: 'minze', username: 'bert', password: 'berts-geheimwort', code: beta.code })).status, 200);
  await warte(async () => (await stand(b)).code === null, 'Einladung verbraucht');
  assert.equal((await stand(b)).account, true);
  // Weder Geheimnis noch Schluessel verlassen Verzeichnis und Laeufer
  const geheim = JSON.parse(fs.readFileSync(path.join(ordner, 'verwaltung.json'), 'utf8')).instanzen[0].konto.geheim;
  assert.ok(!JSON.stringify(await ruf('GET', 'instanzen')).includes(geheim));
  assert.equal((await ruf('POST', `instanzen/${a}/konto`, { on: true })).status, 409);

  await t.test('Trennung der Benutzer', { skip: !ROOT && 'braucht root' }, () => {
    const versuch = (code) => spawnSync(process.execPath, ['-e', code], { cwd: basis, uid: 61002, gid: 61002, encoding: 'utf8' }).stdout.trim();
    const probe = (code) => versuch(`try{${code};console.log('erlaubt')}catch(e){console.log(e.code)}`);
    for (const p of [path.join(ordner, a), path.join(ordner, a, 'data', 'stand.bin'), path.join(ordner, 'verwaltung.json'), path.join(ordner, 'zugang.txt')]) assert.equal(probe(`require('fs').${p.endsWith(a) ? 'readdirSync' : 'readFileSync'}(${JSON.stringify(p)})`), 'EACCES', p);
    assert.equal(probe(`require('fs').writeFileSync(${JSON.stringify(path.join(ordner, 'programme', PAKET.version, 'server', 'x.js'))}, 'x')`), 'EACCES');
    assert.equal(probe(`process.kill(${pidVon(a)}, 'SIGKILL')`), 'EPERM');
    assert.equal(probe(`process.kill(${laeufer[a].pid}, 'SIGKILL')`), 'EPERM');
    assert.equal(probe(`process.kill(${dienst.pid}, 'SIGKILL')`), 'EPERM');
    assert.equal(fs.statSync(`/proc/${pidVon(a)}`).uid, 61001);
  });

  // Die Verwaltung faellt aus und kommt wieder: Die Instanzen merken davon nichts und bleiben offen
  const vorher = pidVon(a);
  await zu(dienst, 'SIGKILL');
  assert.deepEqual(await titel(A), ['Quitten']);
  await new Promise((ok) => setTimeout(ok, 1500));
  await hoch();
  await bis(a, 'laeuft'); await bis(b, 'laeuft');
  assert.equal(pidVon(a), vorher);

  // Steuern, Port, Proxy, Sperren
  assert.equal((await ruf('POST', `instanzen/${a}/stopp`)).status, 200);
  await bis(a, 'gestoppt');
  await assert.rejects(fetch(`http://127.0.0.1:${A}/`));
  await ruf('POST', `instanzen/${a}/start`);
  await bis(a, 'laeuft');
  assert.deepEqual(await titel(A), ['Quitten']); // nicht gesperrt
  assert.equal((await ruf('PUT', `instanzen/${b}`, { name: 'Beta', url: 'beta.example.de', port: B + 1 })).status, 200);
  await warte(() => fetch(`http://127.0.0.1:${B + 1}/api/state`).then((r) => r.ok), 'neuer Port');
  assert.equal((await ruf('PUT', 'proxy', { proxy: '10.0.0.9', only: true, force: true })).proxyOnly, true);
  const config = (id) => JSON.parse(fs.readFileSync(path.join(ordner, id, 'config.json'), 'utf8'));
  assert.deepEqual([config(a).proxy, config(a).proxyOnly, config(a).encrypted, config(b).port], ['10.0.0.9', true, true, B + 1]);
  assert.equal((await ruf('POST', `instanzen/${a}/entsperren`)).status, 200);
  await ruf('PUT', 'proxy', { proxy: '' });

  // Update und Rueckweg. Die Sicherung legt der Laeufer an.
  const gut = '9.0.1';
  await schreibeZip(path.join(ordner, 'updates', `u-${gut}.zip`), { 'package.json': JSON.stringify({ ...PAKET, version: gut }), 'server/start.js': fs.readFileSync(path.join(APP, 'server/start.js'), 'utf8') });
  assert.equal((await ruf('POST', 'updates', { file: `u-${gut}.zip` })).version, gut);
  assert.equal((await ruf('POST', `instanzen/${a}/update`)).status, 200);
  let i = await bis(a, 'laeuft');
  assert.deepEqual([i.version, i.back.version, await titel(A)], [gut, PAKET.version, ['Quitten']]);
  await app(A, 'POST', 'todos', { title: 'Danach' });
  assert.equal((await ruf('POST', `instanzen/${a}/zurueck`)).status, 200);
  i = await bis(a, 'laeuft');
  assert.deepEqual([i.version, i.back, await titel(A)], [PAKET.version, null, ['Quitten']]);

  // Startet die neue Version nur mit den Daten der Familie nicht, kommt der alte Stand von selbst zurueck
  await schreibeZip(path.join(ordner, 'updates', 'u-9.0.2.zip'), { 'package.json': JSON.stringify({ ...PAKET, version: '9.0.2' }), 'server/start.js': `if (process.argv[2] === '--direkt' && /alpha-/.test(process.env.FAMILY_HOME)) { console.error('kaputt'); process.exit(1); }\n${fs.readFileSync(path.join(APP, 'server/start.js'), 'utf8')}` });
  assert.equal((await ruf('POST', 'updates', { file: 'u-9.0.2.zip' })).version, '9.0.2');
  const schief = await ruf('POST', `instanzen/${a}/update`);
  assert.deepEqual([schief.status, /startet bei „Alpha“ nicht.*läuft wieder/.test(schief.error)], [409, true]);
  i = await bis(a, 'laeuft');
  assert.deepEqual([i.version, await titel(A)], [PAKET.version, ['Quitten']]);

  // Neustart des Rechners: Der Laeufer kommt vor der Verwaltung, Gestoppte bleiben aus
  await ruf('POST', `instanzen/${b}/stopp`);
  await bis(b, 'gestoppt');
  await zu(dienst); for (const id of [a, b]) await zu(laeufer[id]);
  await assert.rejects(fetch(`http://127.0.0.1:${A}/`));
  for (const id of [a, b]) starteLaeufer(id);
  await warte(() => fetch(`http://127.0.0.1:${A}/api/state`).then((r) => r.ok), 'App ohne Verwaltung');
  await assert.rejects(fetch(`http://127.0.0.1:${B + 1}/`));
  await hoch();
  await bis(b, 'gestoppt');
  // Gesperrt: Die Verwaltung sieht seit wann und wie viele Geraete, die Bitte geht bis zum Laeufer und zurueck
  const { lock } = await bis(a, 'gesperrt');
  assert.deepEqual([lock.devices, lock.askedAt, Math.abs(Date.now() - lock.since) < 60000], [1, null, true]);
  assert.match((await ruf('POST', `instanzen/${a}/wecken`)).error, /ließ sich nicht verschicken/);
  assert.match((await ruf('POST', `instanzen/${b}/wecken`)).error, /nicht gesperrt/);
  assert.deepEqual(await titel(A), ['Quitten']);

  // Laeufer weg: Die Seite sagt es, nichts bleibt halb getan
  await zu(laeufer[b]);
  await bis(b, 'getrennt');
  assert.equal((await ruf('POST', `instanzen/${b}/start`)).status, 409);
  assert.equal((await ruf('PUT', `instanzen/${b}`, { name: 'Beta', url: 'beta.example.de', port: B })).status, 409);
  assert.equal((await stand(b)).port, B + 1);
  starteLaeufer(b);
  await bis(b, 'gestoppt');

  // Loeschen und zurueckholen, derselbe Laeufer uebernimmt wieder
  assert.equal((await ruf('POST', `instanzen/${a}/loeschen`, { name: 'Alpha' })).status, 200);
  await assert.rejects(fetch(`http://127.0.0.1:${A}/`));
  assert.equal((await ruf('POST', `instanzen/${a}/zurueckholen`)).status, 200);
  await warte(async () => ['laeuft', 'gesperrt'].includes((await stand(a)).state), 'wieder da');

  assert.deepEqual(await titel(A), ['Quitten']);

  // Umzug vorbereiten haelt auch Laeufer an, Abbrechen startet wieder
  assert.equal((await ruf('POST', 'umzug')).status, 200);
  await assert.rejects(fetch(`http://127.0.0.1:${A}/`));
  assert.equal((await ruf('POST', 'umzug/abbrechen')).status, 200);
  await warte(() => fetch(`http://127.0.0.1:${A}/api/state`).then((r) => r.ok), 'nach dem Abbrechen');

  // Die Verwaltung hat im Ordner nichts angelegt, was dem Konto nicht gehoert
  if (ROOT) assert.equal(spawnSync('find', [path.join(ordner, a), '!', '-uid', '61001'], { encoding: 'utf8' }).stdout, '');

  // Zurueck zum gemeinsamen Betrieb
  assert.equal((await ruf('POST', `instanzen/${a}/konto`, { on: false })).status, 200);
  await zu(laeufer[a]);
  await warte(async () => ['laeuft', 'gesperrt'].includes((await stand(a)).state), 'ohne Konto');
  assert.deepEqual([await titel(A), (await stand(a)).account, fs.existsSync(path.join(ordner, a, 'laeufer.json'))], [['Quitten'], false, false]);

  // Auf einem neuen Rechner gibt es die Konten nicht. Dort laeuft alles zunaechst ohne.
  assert.equal((await ruf('POST', 'umzug')).status, 200);
  await zu(dienst); await zu(laeufer[b]);
  const verzeichnis = path.join(ordner, 'verwaltung.json');
  const v = JSON.parse(fs.readFileSync(verzeichnis, 'utf8'));
  v.umzug.rechner = 'alter-server';
  fs.writeFileSync(verzeichnis, JSON.stringify(v));
  await hoch();
  const da = await ruf('POST', 'umzug/abschliessen');
  assert.equal(da.ok, true, JSON.stringify(da));
  assert.deepEqual((await ruf('GET', 'instanzen')).instances.map((x) => x.account), [false, false]);
  await ruf('POST', `instanzen/${b}/start`);
  await warte(async () => ['laeuft', 'gesperrt'].includes((await stand(b)).state), 'Beta ohne Konto');
});

test('Leitung: ohne Geheimnis kein Zutritt, eine falsche Verwaltung bekommt nichts', async (t) => {
  const { neueLeitung } = require('../server/leitung.js');
  const http = require('node:http');
  const da = [];
  const leitung = neueLeitung({ geheimVon: (id) => (id === 'alpha' ? 'g'.repeat(43) : null), beiVerbunden: (id, k) => { da.push(id); k.bei(() => {}); } });
  const server = http.createServer().listen(0, '127.0.0.1');
  await new Promise((ok) => server.on('listening', ok));
  server.on('upgrade', leitung.hoch);
  const { port } = server.address();
  const offen = [];
  t.after(() => { for (const o of offen) o.schliesse(); leitung.schliesse(); server.close(); server.closeAllConnections(); });
  offen.push(verbinde({ port, id: 'alpha', geheim: 'g'.repeat(43), bei() {} }));
  await warte(() => da.length === 1, 'verbunden');
  offen.push(verbinde({ port, id: 'alpha', geheim: 'x'.repeat(43), bei() {} }), verbinde({ port, id: 'beta', geheim: 'g'.repeat(43), bei() {} }));
  const endet = (kopf, erste) => new Promise((ok) => { const w = new WebSocket(`ws://127.0.0.1:${port}${PFAD}`, { headers: kopf }); w.on('open', () => { for (const m of erste) w.send(m); }); w.on('error', () => {}); w.on('close', ok); });
  await endet({ origin: `http://127.0.0.1:${port}` }, []); // aus einem Browser
  await endet({}, ['kaputt', '[]']);
  await endet({}, [JSON.stringify({ id: 'alpha', zufall: 'a'.repeat(32) }), JSON.stringify({ siegel: 'a'.repeat(43) })]);
  assert.deepEqual(da, ['alpha']);

  // Jemand anderes besetzt den Port: Der Laeufer nimmt keine Befehle an und verraet nichts
  const empfangen = []; const befehle = [];
  const falsch = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((ok) => falsch.on('listening', ok));
  t.after(() => { for (const w of falsch.clients) w.terminate(); falsch.close(); });
  falsch.on('connection', (w) => w.on('message', (m) => { empfangen.push(String(m)); w.send(JSON.stringify({ zufall: 'b'.repeat(32), siegel: 'c'.repeat(43) })); w.send(JSON.stringify({ tu: 'befehl', daten: { was: 'stopp' } })); }));
  offen.push(verbinde({ port: falsch.address().port, id: 'alpha', geheim: 'g'.repeat(43), bei: (m) => befehle.push(m) }));
  await warte(() => empfangen.length > 0, 'Versuch');
  await new Promise((ok) => setTimeout(ok, 500));
  assert.deepEqual(befehle, []);
  assert.doesNotMatch(empfangen.join(), /g{20}|siegel/);
});

test('Verwaltung uebernimmt vom Laeufer nur Geprueftes', async () => {
  const gemeldet = [];
  const f = neuerFern({ standFuer: () => ({ soll: 'laeuft' }), beiStatus: (s) => gemeldet.push(s) });
  await assert.rejects(f.befehl('start'), { status: 409 });
  assert.equal(f.status().zustand, 'getrennt');
  let hoere; const gesendet = [];
  const k = { sende: (m) => gesendet.push(m), schliesse() {}, bei(x) { hoere = x; } };
  f.verbinde(k);
  assert.equal(gesendet[0].tu, 'stand');
  hoere({ status: { zustand: 'laeuft', version: '1.2.3<b>', beschraenkt: 'ja', eingerichtet: true, geheim: 1, benutzer: '<b>', sperre: { seit: 1 } } });
  assert.deepEqual(gemeldet, [{ zustand: 'laeuft', eingerichtet: true }]);
  hoere({ status: { zustand: 'erfunden' } }); hoere({}); hoere({ nr: 99 }); hoere({ app: { probe: 'x', von: 'y' } });
  assert.equal(gemeldet.length, 1);
  const w = f.warteAuf((m) => m.probe, 200);
  hoere({ app: { probe: 'a'.repeat(24), von: '<script>' } });
  assert.equal(await w, null);
  // Sperre und Antwort auf die Bitte: nur Zahlen und bekannte Gruende
  hoere({ status: { zustand: 'laeuft', gesperrt: true, sperre: { seit: 5, um: 'x', erreicht: -1, geraete: 2, namen: ['A'] } } });
  assert.deepEqual(f.status().sperre, { seit: 5, um: null, erreicht: 0, geraete: 2 });
  const ruf = f.warteAuf((m) => m.geweckt, 500);
  hoere({ app: { geweckt: 'a'.repeat(12), erreicht: '3', grund: '<b>' } });
  assert.deepEqual(await ruf, { geweckt: 'a'.repeat(12) });
  const ruf2 = f.warteAuf((m) => m.geweckt, 500);
  hoere({ app: { geweckt: 'b'.repeat(12), erreicht: 3 } });
  assert.deepEqual(await ruf2, { geweckt: 'b'.repeat(12), erreicht: 3 });
  const haengt = f.sichere('1.0.0');
  k.beiEnde();
  await assert.rejects(haengt, /unterbrochen/);
  assert.equal(f.status().zustand, 'getrennt');
});

test('Sicherung: nimmt nur echte Versionen an', (t) => {
  const o = fs.mkdtempSync(path.join(os.tmpdir(), 'sicherung-'));
  t.after(() => fs.rmSync(o, { recursive: true, force: true }));
  fs.mkdirSync(path.join(o, 'data', 'anhaenge'), { recursive: true });
  fs.writeFileSync(path.join(o, 'data', 'a'), '1'); fs.writeFileSync(path.join(o, 'data', 'anhaenge', 'x'), 'bild');
  sicherung.lege(o, '1.2.3');
  fs.writeFileSync(path.join(o, 'data', 'a'), '2');
  let v; assert.equal(sicherung.stelleZurueck(o, (x) => { v = x; }), '1.2.3');
  assert.deepEqual([v, fs.readFileSync(path.join(o, 'data', 'a'), 'utf8'), sicherung.rueckweg(o)], ['1.2.3', '1', null]);
  fs.mkdirSync(path.join(o, 'vor-update'));
  fs.writeFileSync(path.join(o, 'vor-update', 'info.json'), JSON.stringify({ version: '../../x', zeit: 1 }));
  assert.equal(sicherung.rueckweg(o), null);
  assert.throws(() => sicherung.stelleZurueck(o, () => {}));
});
