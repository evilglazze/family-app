'use strict';
// Konten, Firewall und NAS ueber den Helfer. Den echten Helfer gibt es nur unter Windows, hier spielt ihn helferersatz.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { liesZugang } = require('../server/zugang.js');
const { FASSUNG } = require('../server/helfer.js');

const APP = path.join(__dirname, '..');
const [PORT, A, B] = [18280, 18281, 18282];
const warte = async (f, was, mal = 300) => { for (let i = 0; i < mal; i++) { try { const r = await f(); if (r) return r; } catch { /* noch nicht */ } await new Promise((ok) => setTimeout(ok, 100)); } assert.fail(`Zeit abgelaufen: ${was}`); };

test('Fassung des Helfers und der Verwaltung stimmen ueberein, jeder Auftrag ist auf beiden Seiten bekannt', () => {
  const ps = fs.readFileSync(path.join(APP, 'werkzeuge/helfer.ps1'), 'utf8');
  assert.equal(Number(/^\$Fassung = (\d+)/m.exec(ps)[1]), FASSUNG);
  const kennt = [...ps.matchAll(/^ {4}'([a-z-]+)' \{/gm)].map((m) => m[1]);
  const ruft = ['helfer', 'konten', 'nas', 'verwaltung'].flatMap((n) => [...fs.readFileSync(path.join(APP, 'server', `${n}.js`), 'utf8').matchAll(/\.ruf\('([a-z-]+)'/g)].map((m) => m[1]));
  assert.deepEqual([...new Set(ruft)].sort(), kennt.sort());
});

test('Rueckweg wartet, bis eine App beendet ist, aber nicht ewig', async () => {
  const { wirdFrei } = require('../server/instanzen.js');
  const s = require('node:http').createServer((_, r) => r.end());
  await new Promise((ok) => s.listen(A, '127.0.0.1', ok));
  assert.equal(await wirdFrei(A, 600), false);
  setTimeout(() => { s.close(); s.closeAllConnections(); }, 700);
  assert.equal(await wirdFrei(A, 10000), true);
  assert.equal(await wirdFrei(A, 0), true);
});

test('Helfer: Konten, Rueckweg bei Fehlern, Firewall, NAS', { timeout: 240000 }, async (t) => {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'helfer-'));
  const ordner = path.join(basis, 'instanzen');
  const ablage = path.join(basis, 'pd', 'FamilyAppHelfer');
  fs.mkdirSync(ordner);
  fs.writeFileSync(path.join(ordner, 'verwaltung.json'), JSON.stringify({ port: PORT, instanzen: [] }));
  const welt = () => JSON.parse(fs.readFileSync(path.join(ablage, 'welt.json'), 'utf8'));
  const stoere = (x) => fs.writeFileSync(path.join(ablage, 'stoerung'), x);
  const env = { ...process.env, FAMILY_HOME: basis, FAMILY_INSTANZEN: ordner, FERIEN_URL: '', WETTER_URL: '', UPDATE_URL: '', ProgramData: path.join(basis, 'pd'), FAMILY_HELFER_ERSATZ: path.join(__dirname, 'helferersatz.js') };
  const dienst = spawn(process.execPath, [path.join(APP, 'server/start.js'), '--verwaltung'], { env });
  let text = '';
  for (const s of [dienst.stdout, dienst.stderr]) s.on('data', (d) => { text += d; });
  t.after(async () => {
    try { for (const k of Object.values(welt().konten)) if (k.pid) process.kill(k.pid); } catch { /* keine */ }
    const ende = new Promise((ok) => dienst.on('close', ok));
    dienst.kill();
    await ende;
    await new Promise((ok) => setTimeout(ok, 1500));
    fs.rmSync(basis, { recursive: true, force: true });
  });
  await warte(() => text.includes('Strg+C'), 'Verwaltung startet');
  const ruf = async (m, p, d) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/${p}`, { method: m, headers: { origin: `http://127.0.0.1:${PORT}`, 'x-zugang': liesZugang(ordner), ...(m !== 'GET' && { 'content-type': 'application/json' }) }, body: m === 'GET' ? undefined : JSON.stringify(d || {}) }); return { status: r.status, ...(await r.json()) }; };
  const stand = async (id) => (await ruf('GET', 'instanzen')).instances.find((i) => i.id === id);
  const bis = (id, f, was) => warte(async () => { const i = await stand(id); return f(i) && i; }, was);

  // Ohne Helfer: Hinweis, sonst nichts
  const { instance: { id: a } } = await ruf('POST', 'instanzen', { name: 'Alpha', url: 'alpha.example.de', port: A });
  await bis(a, (i) => i.state === 'laeuft', 'Alpha laeuft');
  let s = await ruf('GET', 'instanzen');
  assert.deepEqual([s.helper.ready, s.helper.outdated, s.helper.script, s.nas.target], [false, false, true, null]);
  assert.equal((await ruf('POST', `instanzen/${a}/konto`, { on: true })).status, 409);
  assert.equal((await ruf('POST', 'helfer/probe')).status, 409);
  assert.equal((await stand(a)).account, false);

  // Eingerichtet. Mit einer anderen Fassung geht nichts, bis er erneuert ist.
  for (const o of ['eingang', 'ausgang']) fs.mkdirSync(path.join(ablage, o), { recursive: true });
  fs.writeFileSync(path.join(ablage, 'ausgang', 'stand.json'), JSON.stringify({ fassung: 0 }));
  s = await ruf('GET', 'instanzen');
  assert.deepEqual([s.helper.ready, s.helper.outdated], [false, true]);
  assert.equal((await ruf('POST', 'helfer/probe')).ok, true);
  assert.equal((await ruf('GET', 'instanzen')).helper.ready, true);
  assert.equal((await stand(a)).account, false); // bestehende stellt niemand ungefragt um

  // Klappt etwas nicht, laeuft die Instanz wie vorher und das Konto ist wieder weg
  for (const [x, muster] of [['start', /startet nicht/], ['name', /statt unter ihrem Konto/]]) {
    stoere(x);
    const r = await ruf('POST', `instanzen/${a}/konto`, { on: true });
    assert.equal(r.status, 409);
    assert.match(r.error, muster);
    const i = await bis(a, (z) => z.state === 'laeuft', 'Alpha laeuft wieder').catch(async (f) => { f.message += ` (${x}, ${JSON.stringify(await stand(a))})\n${text.slice(-1500)}`; throw f; });
    assert.deepEqual([i.account, muster.test(i.accountError), welt().konten], [false, true, {}]);
    assert.deepEqual(welt().log.filter((z) => z[0] === 'rechte').slice(-2).map((z) => z[2]), ['an', 'aus']);
  }

  // Einrichten, neue Instanz bekommt es von selbst
  stoere('');
  assert.equal((await ruf('POST', `instanzen/${a}/konto`, { on: true })).status, 200);
  let i = await stand(a);
  assert.deepEqual([i.account, i.state, i.accountError], [true, 'laeuft', null]);
  assert.equal((await ruf('POST', `instanzen/${a}/konto`, { on: true })).status, 409);
  assert.equal((await stand(a)).accountError, null);
  const { instance: { id: b } } = await ruf('POST', 'instanzen', { name: 'Beta', url: 'beta.example.de', port: B });
  assert.equal((await ruf('POST', `instanzen/${b}/konto`, { on: true })).status, 409); // laeuft schon
  await bis(b, (z) => z.account && z.state === 'laeuft', 'Beta hat ihr Konto');

  // Firewall folgt dem Proxy und den Ports
  await ruf('PUT', 'proxy', { proxy: '192.168.7.6', only: true, force: true });
  await warte(() => welt().firewall?.ports.length === 2, 'Firewall gesetzt');
  assert.deepEqual(welt().firewall, { proxy: '192.168.7.6', ports: [A, B] });
  await ruf('DELETE', `instanzen/${b}`);
  await warte(() => welt().firewall.ports.length === 1, 'Port weg');
  await warte(() => !welt().konten[b] && welt().konten[a], 'Konto von Beta weg');
  await ruf('PUT', 'proxy', { proxy: '192.168.7.6', only: false, force: true });
  await warte(() => welt().firewall === null, 'Regel weg');

  // Zurueck unter das gemeinsame Konto
  assert.equal((await ruf('POST', `instanzen/${a}/konto`, { on: false })).status, 200);
  i = await bis(a, (z) => z.state === 'laeuft', 'Alpha laeuft gemeinsam');
  assert.equal(i.account, false);
  assert.equal(welt().konten[a], undefined);

  // NAS: Angaben, Probekopie, Rueckweg
  const NAS = { folder: '\\\\nas\\backup', user: 'app', secret: 'QUJD' };
  assert.match((await ruf('POST', 'nas', NAS)).error, /noch kein nächtliches Backup/);
  const nacht = path.join(ordner, a, 'backup', '2026-01-01');
  fs.mkdirSync(nacht, { recursive: true });
  fs.writeFileSync(path.join(nacht, 'inhalt.json'), JSON.stringify({ erstellt: 1, groesse: 1, anhaenge: [] }));
  for (const folder of ['C:\\Windows', '\\\\nas', '\\\\nas\\a\\b', '\\\\nas\\a"b', '']) assert.equal((await ruf('POST', 'nas', { ...NAS, folder })).status, 400, folder);
  for (const d of [{ ...NAS, user: '' }, { ...NAS, secret: undefined }]) assert.equal((await ruf('POST', 'nas', d)).status, 400);
  const nas = () => ruf('GET', 'instanzen').then((x) => x.nas);
  const fertig = () => warte(async () => { const n = await nas(); return !n.busy && n; }, 'Kopie fertig');
  stoere('nas');
  assert.equal((await ruf('POST', 'nas', NAS)).status, 200);
  let n = await fertig();
  assert.deepEqual([n.target, /Passwort abgelehnt.*nichts eingerichtet/.test(n.error)], [null, true]);
  stoere('');
  await ruf('POST', 'nas', { ...NAS, folder: '//nas/backup/' });
  n = await fertig();
  assert.deepEqual([n.target, n.error, n.last.count, n.last.error], [{ folder: NAS.folder, user: 'app' }, null, 3, null]);
  stoere('nas');
  await ruf('POST', 'nas', { ...NAS, user: 'anders' });
  n = await fertig();
  assert.deepEqual([n.target.user, /gilt wieder die bisherige/.test(n.error), n.last.error], ['app', true, null]);
  assert.equal((await ruf('POST', 'nas/jetzt')).status, 200);
  assert.equal((await fertig()).error, null);
  await ruf('POST', 'nas/entfernen');
  n = await fertig();
  assert.deepEqual([n.target, n.last], [null, null]);
  assert.doesNotMatch(text, /QUJD/); // das Passwort steht in keinem Protokoll
});
