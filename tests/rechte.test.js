'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { spawn } = require('node:child_process');
// Jede Schnittstelle braucht eine Anmeldung, ausser sie steht hier als bewusst offen. Neue Routen prueft der Test von selbst.
const APP = path.join(__dirname, '..'); const PORT = process.env.TRESOR ? 18143 : 18142; const U = `http://127.0.0.1:${PORT}`;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'soll-'));
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: PORT, publicUrl: 'familie.example.de', ...(process.env.TRESOR && { encrypted: true }) }));
let server, code;
function client() { let cookie = ''; return async (m, p, d) => {
  const r = await fetch(U + p, { method: m, headers: { cookie, origin: U, ...(d ? { 'content-type': 'application/json' } : {}) }, body: d && JSON.stringify(d) });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return { status: r.status, kopf: r.headers, ...(await r.json().catch(() => ({}))) }; }; }
const PW = 'ein-langes-passwort';
const mama = client(), opa = client(), kind = client(), fremd = client();
test.before(async () => {
  server = spawn(process.execPath, [APP + '/server/start.js'], { env: { ...process.env, FAMILY_HOME: home, FERIEN_URL: '', WETTER_URL: '' } });
  let t = ''; server.stderr.on('data', (d) => { t += d; });
  await new Promise((ok, no) => { server.stdout.on('data', (d) => { t += d; if (t.includes('Strg+C')) ok(); }); server.on('exit', () => no(new Error(t))); });
  code = /erste Konto: (\d{8})/.exec(t)[1];
  assert.equal((await mama('POST', '/api/setup', { name: 'Mama', color: 'koralle', username: 'mama', password: PW, code })).status, 200);
  for (const [n, role, c] of [['Opa', 'member', opa], ['Lena', 'child', kind]]) {
    assert.equal((await mama('POST', '/api/members', { name: n, color: 'himmel', role, username: n.toLowerCase(), password: PW })).status, 200);
    assert.equal((await c('POST', '/api/login', { username: n.toLowerCase(), password: PW })).status, 200);
  }
});
test.after(async () => { server.removeAllListeners('exit'); const zu = new Promise((ok) => server.on('exit', ok)); server.kill('SIGTERM'); await zu; fs.rmSync(home, { recursive: true, force: true }); });
const zeilen = fs.readdirSync(APP + '/server').filter((f) => f !== 'verwaltung.js').flatMap((f) => fs.readFileSync(`${APP}/server/${f}`, 'utf8').split('\n'));
const routen = new Map();
for (const z of zeilen) { const m = /^\s*'((?:GET|POST|PUT|DELETE) \/api\/[^']+)': \{(.*)/.exec(z); if (m) routen.set(m[1], /^[^{]*admin: true/.test(m[2]) ? 'admin' : /^[^{]*offen: true/.test(m[2]) ? 'offen' : /^[^{]*tafel: true/.test(m[2]) ? 'tafel' : 'konto'); }
for (const p of ['contacts', 'sizes', 'upkeep']) for (const r of [`POST /api/${p}`, `PUT /api/${p}/:id`, `DELETE /api/${p}/:id`]) routen.set(r, 'konto');
const von = (a) => [...routen].filter(([, x]) => x === a).map(([n]) => n);
const ruf = (c, n) => { const [m, p] = n.split(' '); return c(m, p.replace(':id', '1'), m === 'GET' ? undefined : {}); };
test('Offen sind nur die vorgesehenen', () => {
  assert.ok(routen.size > 130 && von('admin').length > 40);
  assert.deepEqual(von('offen').sort(), ['GET /api/state', 'POST /api/board/connect', 'POST /api/emergency', 'POST /api/login', 'POST /api/passkeys/login', 'POST /api/passkeys/options', 'POST /api/setup', 'POST /api/setup/backup', 'POST /api/setup/backup/cancel', 'POST /api/setup/backup/finish', 'POST /api/setup/backup/open', 'POST /api/setup/backup/part']);
});
test('Ohne Anmeldung ueberall 401', async () => { for (const n of [...von('konto'), ...von('admin'), ...von('tafel')]) assert.equal((await ruf(fremd, n)).status, 401, n); });
test('Verwalterrouten fuer Erwachsene ohne Verwaltung und Kinder 403', async () => { for (const n of von('admin')) for (const [w, c] of [['opa', opa], ['kind', kind]]) assert.equal((await ruf(c, n)).status, 403, `${w} ${n}`); });
test('Kinder pflegen keine Familien-Infos', async () => { for (const p of ['contacts', 'sizes', 'upkeep']) for (const r of [`POST /api/${p}`, `PUT /api/${p}/:id`, `DELETE /api/${p}/:id`]) assert.equal((await ruf(kind, r)).status, 403, r); });
test('Schutz-Kopfzeilen', async () => { const r = await fetch(U + '/'); for (const k of ['content-security-policy', 'x-content-type-options', 'referrer-policy']) assert.ok(r.headers.get(k), k); assert.ok(!/unsafe-/.test(r.headers.get('content-security-policy'))); });
