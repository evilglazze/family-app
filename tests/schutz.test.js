'use strict';
// Die App mit der Beschraenkung auf ihren eigenen Ordner, so wie die Verwaltung sie startet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { schutzArgumente, abVersion, istGesperrt } = require('../server/schutz.js');
const { neuerBetreuer } = require('../server/betreuer.js');

const APP = path.join(__dirname, '..');
const PORT = process.env.TRESOR ? 18147 : 18146;
const PW = 'ein-langes-passwort';
const ordner = (t) => { const o = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'schutz '))); t.after(() => fs.rmSync(o, { recursive: true, force: true })); return o; };
const warte = async (f, was) => { for (let i = 0; i < 200; i++) { const r = await f(); if (r) return r; await new Promise((ok) => setTimeout(ok, 50)); } assert.fail(`Zeit abgelaufen: ${was}`); };

test('Ab welcher Version', () => {
  assert.deepEqual(['0.42.0', '0.43.0', '0.43.1', '1.0.0', '0.5.0'].map(abVersion), [false, true, true, true, false]);
  assert.equal(istGesperrt('Error: Access to this API has been restricted. code: ERR_ACCESS_DENIED'), true);
});

test('Gesperrt: fremde Ordner, das eigene Programm aendern, andere Programme starten', (t) => {
  const basis = ordner(t);
  const [programm, eigen, fremd] = ['programme', 'eigen', 'eigen-fremd'].map((n) => path.join(basis, n));
  for (const o of [path.join(programm, 'server'), path.join(eigen, 'data'), fremd]) fs.mkdirSync(o, { recursive: true });
  fs.writeFileSync(path.join(fremd, 'stand.bin'), 'fremd');
  fs.writeFileSync(path.join(basis, 'verwaltung.json'), '{}');
  fs.writeFileSync(path.join(programm, 'server', 'probe.js'), `
    const fs = require('node:fs'); const [,, eigen, fremd, basis, programm] = process.argv;
    const v = (f) => { try { f(); return 'geht'; } catch (e) { return e.code; } };
    console.log(JSON.stringify({
      eigenSchreiben: v(() => fs.writeFileSync(eigen + '/data/x', '1')), eigenLesen: v(() => fs.readFileSync(eigen + '/data/x')), programmLesen: v(() => fs.readFileSync(__filename)),
      fremdLesen: v(() => fs.readFileSync(fremd + '/stand.bin')), fremdListe: v(() => fs.readdirSync(fremd)), fremdSchreiben: v(() => fs.writeFileSync(fremd + '/y', '1')), umweg: v(() => fs.readFileSync(eigen + '/../eigen-fremd/stand.bin')),
      verzeichnis: v(() => fs.readFileSync(basis + '/verwaltung.json')), programmSchreiben: v(() => fs.writeFileSync(__filename, '')), verweis: v(() => fs.symlinkSync(fremd, eigen + '/v')), hart: v(() => fs.linkSync(fremd + '/stand.bin', eigen + '/h')),
      programmStarten: v(() => require('node:child_process').execFileSync(process.execPath, ['-v'])), faden: v(() => new (require('node:worker_threads').Worker)('1', { eval: true })) }));`);
  const r = spawnSync(process.execPath, [...schutzArgumente(programm, eigen), path.join(programm, 'server', 'probe.js'), eigen, fremd, basis, programm], { encoding: 'utf8' });
  const z = JSON.parse(r.stdout);
  for (const [n, wert] of Object.entries(z)) assert.equal(wert, ['eigenSchreiben', 'eigenLesen', 'programmLesen'].includes(n) ? 'geht' : 'ERR_ACCESS_DENIED', n);
  assert.equal(fs.readFileSync(path.join(fremd, 'stand.bin'), 'utf8'), 'fremd');
});

test('Alles, was Dateien braucht, geht auch beschraenkt', async (t) => {
  const home = ordner(t);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: PORT, publicUrl: 'familie.example.de', ...(process.env.TRESOR && { encrypted: true }) }));
  const b = neuerBetreuer({ home, env: { ...process.env, FAMILY_HOME: home, FAMILY_CODE: '12345678', FERIEN_URL: '', WETTER_URL: '' }, schutz: () => true });
  t.after(() => b.beende());
  b.starte();
  const laeuft = () => warte(() => b.status().zustand === 'laeuft' && b.status(), JSON.stringify(b.status()));
  assert.equal((await laeuft()).beschraenkt, true);
  const U = `http://127.0.0.1:${PORT}`;
  let cookie = '';
  const roh = (m, p, body, kopf = {}) => fetch(U + p, { method: m, body, headers: { origin: U, cookie, ...kopf } });
  const ruf = async (m, p, d) => {
    const r = await roh(m, p, d && JSON.stringify(d), d && { 'content-type': 'application/json' });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    const j = await r.json(); assert.equal(r.status, 200, `${m} ${p}: ${JSON.stringify(j)}`); return j;
  };
  await ruf('POST', '/api/setup', { name: 'Mama', color: 'koralle', username: 'mama', password: PW, code: '12345678' });
  assert.equal((await roh('GET', '/')).status, 200);
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
  const { id: bild } = await (await roh('POST', '/api/files', JPG, { 'content-type': 'image/jpeg', 'x-dateiname': 'Brief.jpg' })).json();
  const { id: termin } = await ruf('POST', '/api/events', { title: 'Elternabend', start: '2027-06-10', startTime: '19:00', members: [1], files: [bild] });
  const liste = async () => (await ruf('GET', '/api/events?from=2027-06-01&to=2027-06-30')).events;
  const hole = async () => Buffer.from(await (await roh('GET', `/api/files/${bild}`)).arrayBuffer());
  assert.deepEqual(await hole(), JPG);
  await ruf('POST', '/api/backup', {});
  const [e] = await liste();
  await ruf('DELETE', `/api/events/${termin ?? e.id}`, {});
  assert.equal((await liste()).length, 0);
  // Zurueckspielen, samt Anhang
  const { preview } = await ruf('POST', '/api/backup/check', { name: 'manuell' });
  await ruf('POST', '/api/backup/restore', { token: preview.token, password: PW });
  assert.equal((await liste())[0].title, 'Elternabend');
  assert.deepEqual(await hole(), JPG);
  // Herunterladen
  const { token } = await ruf('POST', '/api/backup/download', { name: 'manuell', password: PW });
  const zip = Buffer.from(await (await roh('GET', `/api/backup/file?token=${token}`)).arrayBuffer());
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
  assert.ok(zip.length > JPG.length);
  // Neustart mit vorhandenen Daten
  const { pid } = b.status();
  b.befehl('neustart');
  await warte(() => b.status().zustand === 'laeuft' && b.status().pid !== pid, 'startet neu');
  await warte(() => fetch(`${U}/api/state`).then((r) => r.ok, () => false), 'wieder da');
  assert.equal((await liste())[0].title, 'Elternabend');
  assert.equal(b.status().beschraenkt, true);
  assert.equal(fs.existsSync(path.join(home, '.schutztest')), false);
  const text = fs.readFileSync(path.join(home, 'protokoll', 'app.log'), 'utf8');
  assert.doesNotMatch(text, /ERR_ACCESS_DENIED|restricted|Warning/);
});

test('Klappt die Beschraenkung auf einem Rechner nicht, startet die App nicht und sagt warum', async (t) => {
  const basis = ordner(t);
  const home = path.join(basis, 'home'); const programm = path.join(basis, 'programm');
  fs.mkdirSync(path.join(programm, 'server'), { recursive: true }); fs.mkdirSync(home);
  fs.writeFileSync(path.join(programm, 'server', 'start.js'), "if (process.permission) require('node:fs').readFileSync('/gibt/es/nicht'); process.send({ laeuft: '9.9.9', beschraenkt: Boolean(process.permission) }); process.on('message', () => process.exit(0));");
  const b = neuerBetreuer({ home, programm: () => programm, schutz: () => true });
  t.after(() => b.beende());
  b.starte();
  await warte(() => b.status().zustand === 'fehler', 'startet nicht');
  assert.match(b.status().fehler, /Beschränkung auf den eigenen Ordner.*Node\.js/);
  await new Promise((ok) => setTimeout(ok, 2500)); // auch der naechste Versuch nicht
  assert.notEqual(b.status().zustand, 'laeuft');
  assert.match(fs.readFileSync(path.join(home, 'protokoll', 'app.log'), 'utf8'), /\[Schutz\] Die Beschraenkung/);
  const alt = neuerBetreuer({ home: path.join(basis, 'alt'), programm: () => programm, schutz: () => 'Zu alt.' });
  t.after(() => alt.beende());
  alt.starte();
  assert.deepEqual(alt.status(), { zustand: 'fehler', fehler: 'Zu alt.' });
});
