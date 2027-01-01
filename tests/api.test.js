'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const liesStatus = require('./status.js');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const PORT = process.env.TRESOR ? 18094 : 18090;
const URL_ = `http://127.0.0.1:${PORT}`;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'family-'));
const start = path.join(__dirname, '..', 'server', 'start.js');
// Mit BOM, wie es der Windows-Editor speichern kann.
fs.writeFileSync(path.join(home, 'config.json'), '\uFEFF' + JSON.stringify({ port: PORT, publicUrl: 'familie.example.de', ...(process.env.TRESOR && { encrypted: true }) }));
const env = { ...process.env, FAMILY_HOME: home, FERIEN_URL: '', WETTER_URL: '' };
let server; let code;

async function hochfahren() {
  server = spawn(process.execPath, [start], { env });
  let text = '';
  server.stderr.on('data', (d) => { text += d; });
  await new Promise((ok, nein) => {
    server.stdout.on('data', (d) => { text += d; if (text.includes('Strg+C')) ok(); });
    server.on('exit', () => nein(new Error(text)));
  });
  code = /erste Konto: (\d{8})/.exec(text)?.[1];
  assert.doesNotMatch(text, /Experimental|Deprecat/);
}
const stoppen = () => new Promise((ok) => { server.removeAllListeners('exit'); server.on('exit', ok); server.kill('SIGTERM'); });

function client(ip) {
  let cookie = '';
  const rufe = async (method, pfad, daten, kopf = {}) => {
    const r = await fetch(URL_ + pfad, {
      method,
      headers: { cookie, origin: URL_, 'x-forwarded-for': ip, ...(daten ? { 'content-type': 'application/json' } : {}), ...kopf },
      body: daten && JSON.stringify(daten),
    });
    const c = r.headers.get('set-cookie');
    if (c) cookie = c.split(';')[0];
    return { status: r.status, c, ...(await r.json()) };
  };
  rufe.cookie = () => cookie;
  return rufe;
}
const { geraet } = require('./schluesselgeraet.js');
const PW = 'ein-langes-passwort';
const mama = client('1.1.1.1'); const kind = client('1.1.1.2'); const fremd = client('1.1.1.3');
const A = { name: 'Mama', color: 'koralle', role: 'admin', username: 'mama' };

test.before(hochfahren);
test.after(async () => { await stoppen(); fs.rmSync(home, { recursive: true, force: true }); });

test('Einrichtung nur mit Code und nur einmal', async () => {
  assert.equal((await fremd('GET', '/api/state')).setup, true);
  assert.equal((await fremd('POST', '/api/setup', { ...A, password: PW, code: '1' })).status, 403);
  const r = await mama('POST', '/api/setup', { ...A, password: PW, code }, { 'x-forwarded-proto': 'https' });
  assert.equal(r.status, 200);
  assert.match(r.c, /HttpOnly; SameSite=Lax; .*Secure/);
  assert.equal((await fremd('POST', '/api/setup', { ...A, username: 'x1', password: PW, code })).status, 409);
});

test('Ohne Anmeldung, mit fremder Herkunft und ohne Rolle gesperrt', async () => {
  assert.equal((await fremd('GET', '/api/members')).status, 401);
  assert.equal((await mama('POST', '/api/members', { name: 'X' }, { origin: 'https://boese.example' })).status, 403);
  const neu = { name: 'Lena', color: 'himmel', role: 'member', username: 'lena', password: PW };
  assert.equal((await mama('POST', '/api/members', neu)).status, 200);
  assert.equal((await mama('POST', '/api/members', neu)).status, 409);
  assert.equal((await kind('POST', '/api/login', { username: 'LENA ', password: PW })).status, 200);
  assert.equal((await kind('POST', '/api/members', neu)).status, 403);
  assert.equal((await kind('PUT', '/api/members/2', { ...neu, role: 'admin' })).status, 403);
  assert.equal((await kind('DELETE', '/api/members/1', {})).status, 403);
  const { members } = await kind('GET', '/api/members');
  assert.equal(members.length, 2);
  assert.ok(!JSON.stringify(members).includes('password'));
});

test('Kind ohne Anmeldung, letzter Verwalter bleibt', async () => {
  const r = await mama('POST', '/api/members', { name: 'Ben', color: 'minze', role: 'member' });
  assert.equal(r.member.username, null);
  for (const color of ['#3a8a4d', 'lila', '', null]) assert.equal((await mama('POST', '/api/members', { name: 'X', color, role: 'member' })).status, 400);
  assert.equal((await mama('PUT', '/api/members/1', { ...A, role: 'member' })).status, 409);
  assert.equal((await mama('PUT', '/api/members/1', { ...A, username: '' })).status, 409);
  assert.equal((await mama('GET', '/api/state')).me.role, 'admin');
  assert.equal((await mama('DELETE', '/api/members/1', {})).status, 409);
  assert.equal((await mama('DELETE', '/api/members/3', {})).status, 200);
});

test('Push: Adressen geprueft, ohne Abo kein Test', async () => {
  const keys = { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16).toString('base64url') };
  assert.equal((await kind('POST', '/api/push/test', {})).status, 409);
  for (const e of ['http://web.push.apple.com/x', 'https://192.168.7.1/x', 'https://push.apple.com.boese.de/x', 'https://boesepush.apple.com/x']) {
    assert.equal((await kind('POST', '/api/push/subscribe', { endpoint: e, keys })).status, 400, e);
  }
  assert.equal((await kind('POST', '/api/push/subscribe', { endpoint: 'https://web.push.apple.com/abc', keys })).status, 200);
});

test('Push: Nachricht wird verschluesselt und signiert', () => {
  const webpush = require('web-push');
  const { nachricht } = require('../server/push.js');
  const ecdh = require('node:crypto').createECDH('prime256v1');
  const d = webpush.generateRequestDetails(
    { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: ecdh.generateKeys('base64url'), auth: Buffer.alloc(16).toString('base64url') } },
    nachricht({ title: 'a', body: 'b', url: 'https://familie.example.de/' }),
    { vapidDetails: { subject: 'https://familie.example.de', ...webpush.generateVAPIDKeys() }, TTL: 60 },
  );
  assert.match(d.headers.Authorization, /^vapid t=/);
  assert.equal(d.headers['Content-Encoding'], 'aes128gcm');
});

test('Neues Passwort beendet alte Anmeldungen; Neustart behaelt Daten', async () => {
  assert.equal((await mama('PUT', '/api/members/2', { name: 'Lena', color: 'himmel', role: 'member', username: 'lena', password: 'neues-passwort' })).status, 200);
  assert.equal((await kind('GET', '/api/members')).status, 401);
  await stoppen(); await hochfahren();
  assert.equal(code, undefined);
  assert.equal((await mama('GET', '/api/state')).me.name, 'Mama');
  assert.equal((await kind('POST', '/api/login', { username: 'lena', password: 'neues-passwort' })).status, 200);
});

test('Einkaufsliste: anlegen, abhaken, aufraeumen, Rechte', async () => {
  let { lists } = await kind('GET', '/api/shopping');
  assert.deepEqual(lists.map((l) => l.name), ['Supermarkt']);
  const l = lists[0].id;
  assert.equal((await fremd('GET', '/api/shopping')).status, 401);
  assert.equal((await kind('POST', `/api/shopping/lists/${l}/items`, { text: '  ' })).status, 400);
  assert.equal((await kind('POST', '/api/shopping/lists/999/items', { text: 'X' })).status, 404);
  for (const text of ['Milch', 'Brot']) assert.equal((await kind('POST', `/api/shopping/lists/${l}/items`, { text, amount: '2' })).status, 200);
  const [milch, brot] = (await mama('GET', '/api/shopping')).lists[0].items;
  assert.equal((await mama('PUT', `/api/shopping/items/${milch.id}/done`, { done: true })).status, 200);
  assert.equal((await kind('PUT', `/api/shopping/items/${milch.id}/done`, { done: true })).status, 200);
  assert.equal((await kind('PUT', `/api/shopping/items/${brot.id}`, { text: 'Toast', amount: '' })).status, 200);
  assert.deepEqual((await mama('GET', '/api/shopping')).lists[0].items.map((i) => [i.text, i.done]), [['Toast', false], ['Milch', true]]);
  await kind('POST', `/api/shopping/lists/${l}/clear`, {});
  assert.deepEqual((await mama('GET', '/api/shopping')).lists[0].items.map((i) => i.text), ['Toast']);
  assert.equal((await kind('PUT', `/api/shopping/items/${milch.id}/done`, { done: false })).status, 404);
  const neu = await kind('POST', '/api/shopping/lists', { name: 'Drogerie' });
  assert.equal((await kind('DELETE', `/api/shopping/lists/${neu.id}`, {})).status, 403);
  assert.equal((await mama('DELETE', `/api/shopping/lists/${neu.id}`, {})).status, 200);
});

test('ToDos: Zustaendige, Faelligkeit, Reihenfolge, geloeschte Person', async () => {
  const ben = (await mama('POST', '/api/members', { name: 'Ben', color: 'minze', role: 'member' })).member.id;
  for (const due of ['2027-02-30', 'morgen', '2027-1-1']) assert.equal((await kind('POST', '/api/todos', { title: 'X', due })).status, 400);
  assert.equal((await kind('POST', '/api/todos', { title: 'X', assignees: [999] })).status, 409);
  assert.equal((await kind('GET', '/api/todos')).todos.length, 0);
  for (const dueTime of ['24:00', '9:00', '12:60', 5]) assert.equal((await kind('POST', '/api/todos', { title: 'X', due: '2027-01-01', dueTime })).status, 400);
  assert.equal((await kind('POST', '/api/todos', { title: 'X', dueTime: '09:00' })).status, 400);
  for (const [title, dueTime] of [['Ganztags', ''], ['Abends', '18:30'], ['Morgens', '07:05']]) await kind('POST', '/api/todos', { title, due: '2027-01-01', dueTime });
  const mitZeit = (await mama('GET', '/api/todos')).todos;
  assert.deepEqual(mitZeit.map((t) => [t.title, t.dueTime]), [['Morgens', '07:05'], ['Abends', '18:30'], ['Ganztags', null]]);
  assert.equal((await kind('PUT', `/api/todos/${mitZeit[0].id}`, { title: 'Morgens', due: '2027-01-01', dueTime: '' })).status, 200);
  assert.equal((await mama('GET', '/api/todos')).todos.find((t) => t.title === 'Morgens').dueTime, null);
  for (const t of mitZeit) await kind('DELETE', `/api/todos/${t.id}`, {});
  await kind('POST', '/api/todos', { title: 'Ohne Datum' });
  await kind('POST', '/api/todos', { title: 'Spaet', due: '2027-03-01' });
  await kind('POST', '/api/todos', { title: 'Frueh', due: '2027-01-01', note: 'Notiz', assignees: [1, ben, ben] });
  let { todos } = await mama('GET', '/api/todos');
  assert.deepEqual(todos.map((t) => t.title), ['Frueh', 'Spaet', 'Ohne Datum']);
  assert.deepEqual(todos[0].assignees, [1, ben]);
  await kind('PUT', `/api/todos/${todos[0].id}/done`, { done: true });
  assert.equal((await mama('DELETE', `/api/members/${ben}`, {})).status, 200);
  ({ todos } = await mama('GET', '/api/todos'));
  assert.deepEqual([todos[2].title, todos[2].done, todos[2].doneBy, todos[2].assignees], ['Frueh', true, 2, [1]]);
  assert.equal((await kind('PUT', `/api/todos/${todos[0].id}`, { title: 'Neu', assignees: [2] })).status, 200);
  assert.equal((await kind('DELETE', `/api/todos/${todos[1].id}`, {})).status, 200);
  assert.equal((await mama('GET', '/api/todos')).todos.length, 2);
});

test('Live-Abgleich: meldet Bereiche, nur mit Anmeldung und eigener Herkunft', async () => {
  const WebSocket = require('ws');
  const oeffne = (cookie, origin = URL_) => new Promise((ok) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, { headers: { cookie }, origin });
    ws.on('open', () => ok(ws)); ws.on('error', () => ok(null));
  });
  assert.equal(await oeffne(''), null);
  assert.equal(await oeffne(kind.cookie(), 'https://boese.example'), null);
  const ws = await oeffne(kind.cookie());
  const post = new Promise((ok) => ws.once('message', (d) => ok(String(d))));
  await mama('POST', '/api/todos', { title: 'Live' });
  assert.equal(await post, '{"changed":"todos"}');
  const zu = new Promise((ok) => ws.once('close', ok));
  await kind('POST', '/api/logout', {});
  await mama('POST', '/api/todos', { title: 'Danach' });
  await zu;
});

test('Datenbank aus Version 0.1.0 wird ohne Verlust erweitert', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { oeffneDb, MIGRATIONEN } = require('../server/db.js');
  const alt = fs.mkdtempSync(path.join(os.tmpdir(), 'family-alt-'));
  fs.mkdirSync(path.join(alt, 'data'));
  const v1 = new DatabaseSync(path.join(alt, 'data', 'family.db'));
  v1.exec(MIGRATIONEN[0]);
  v1.exec("PRAGMA user_version = 1; INSERT INTO members (name, color, role, created_at) VALUES ('Alt', '#000000', 'member', 1); INSERT INTO meta VALUES ('vapid', 'x')");
  v1.close();
  const db = oeffneDb(alt);
  assert.equal(db.prepare('SELECT name FROM members').get().name, 'Alt');
  assert.equal(db.prepare('SELECT wert FROM meta').get().wert, 'x');
  assert.equal(db.prepare('SELECT count(*) AS n FROM shopping_lists').get().n, 1);
  db.close();
  fs.rmSync(alt, { recursive: true });
});

test('Farben werden auf Schluessel umgestellt', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { oeffneDb, MIGRATIONEN } = require('../server/db.js');
  const erwartet = {
    '#c8374a': 'koralle', '#d9731a': 'pfirsich', '#e0b020': 'sonne', '#3a8a4d': 'minze', '#159a9c': 'petrol',
    '#2f7fc1': 'himmel', '#4b4fb8': 'lavendel', '#8E4BB0': 'flieder', '#d35a95': 'rose', '#7a5a45': 'sand', '#123456': 'sand',
  };
  const ort = fs.mkdtempSync(path.join(os.tmpdir(), 'family-farbe-'));
  fs.mkdirSync(path.join(ort, 'data'));
  const v4 = new DatabaseSync(path.join(ort, 'data', 'family.db'));
  for (const m of MIGRATIONEN.slice(0, 4)) v4.exec(m);
  v4.exec('PRAGMA user_version = 4');
  for (const f of Object.keys(erwartet)) v4.prepare("INSERT INTO members (name, color, role, created_at) VALUES (?, ?, 'member', 1)").run(f, f);
  v4.close();
  const db = oeffneDb(ort);
  for (const z of db.prepare('SELECT name, color FROM members').all()) assert.equal(z.color, erwartet[z.name], z.name);
  db.close();
  fs.rmSync(ort, { recursive: true });
});

test('Schrift wird mit richtigem Typ ausgeliefert', async () => {
  const r = await fetch(`${URL_}/schrift/inter-latin.woff2`);
  assert.deepEqual([r.status, r.headers.get('content-type')], [200, 'font/woff2']);
});

test('Kalender ueber die API: Rollen und gezielte Live-Meldung', async () => {
  const WebSocket = require('ws');
  assert.equal((await fremd('GET', '/api/events?from=2027-01-01&to=2027-01-31')).status, 401);
  assert.equal((await kind('POST', '/api/login', { username: 'lena', password: 'neues-passwort' })).status, 200);
  assert.equal((await mama('PUT', '/api/members/2', { name: 'Lena', color: 'himmel', role: 'child', username: 'lena' })).member.role, 'child');
  assert.equal((await kind('GET', '/api/state')).me.role, 'child');
  assert.equal((await kind('POST', '/api/members', { name: 'X', color: 'sand', role: 'admin' })).status, 403);
  const post = [];
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, { headers: { cookie: kind.cookie() }, origin: URL_ });
  await new Promise((ok) => ws.on('open', ok));
  ws.on('message', (d) => post.push(String(d)));
  const termin = { title: 'Geheim', start: '2027-01-10', startTime: '10:00', members: [1] };
  assert.equal((await mama('POST', '/api/events', termin)).status, 200);
  assert.equal((await mama('GET', '/api/events?from=2027-01-01&to=2027-01-31')).events.length, 1);
  assert.deepEqual((await kind('GET', '/api/events?from=2027-01-01&to=2027-01-31')).events, []);
  assert.equal((await mama('POST', '/api/events', { ...termin, members: [1, 2] })).status, 200);
  await new Promise((ok) => setTimeout(ok, 100));
  assert.deepEqual(post, ['{"changed":"events"}']);
  ws.close();
  for (const q of ['', '?from=2027-01-01', '?from=2027-01-01&to=2029-01-01', '?from=x&to=y']) assert.equal((await mama('GET', `/api/events${q}`)).status, 400, q);
});

test('Terminkategorien: verwalten nur Verwalter, feste bleiben', async () => {
  const liste = async () => (await kind('GET', '/api/categories')).categories;
  assert.equal((await fremd('GET', '/api/categories')).status, 401);
  assert.deepEqual((await liste()).map((k) => k.name), ['Standard', 'Geburtstag', 'Arzttermin', 'Bürotag', 'Schule']);
  assert.equal((await kind('POST', '/api/categories', { name: 'X' })).status, 403);
  assert.equal((await mama('POST', '/api/categories', { name: 'Übung' })).status, 200);
  for (const name of ['übung', 'STANDARD', 'geburtstag']) assert.equal((await mama('POST', '/api/categories', { name })).status, 409, name);
  assert.equal((await mama('POST', '/api/categories', { name: ' ' })).status, 400);
  const { id } = (await liste()).find((k) => k.name === 'Übung');
  assert.equal((await kind('PUT', `/api/categories/${id}`, { name: 'Y' })).status, 403);
  assert.equal((await kind('DELETE', `/api/categories/${id}`)).status, 403);
  assert.equal((await mama('PUT', `/api/categories/${id}`, { name: 'ÜBUNG' })).status, 200);
  const fest = (await liste()).find((k) => k.name === 'Geburtstag').id;
  assert.equal((await mama('DELETE', `/api/categories/${fest}`, {})).status, 403);
  assert.equal((await mama('PUT', `/api/categories/${fest}`, { name: 'Z' })).status, 403);
  assert.equal((await mama('DELETE', `/api/categories/${id}`, {})).status, 200);
  assert.equal((await mama('DELETE', `/api/categories/${id}`, {})).status, 404);
});

test('Verwaltung und eigene Einstellungen: Bundesland, Geburtsdatum, Ausblenden', async () => {
  const tage = async (wer) => wer('GET', '/api/events?from=2027-05-01&to=2027-05-31');
  assert.equal((await kind('GET', '/api/settings')).status, 403);
  assert.equal((await kind('PUT', '/api/settings', { region: 'DE-BE' })).status, 403);
  assert.equal((await kind('POST', '/api/settings/vacations', {})).status, 403);
  assert.equal((await mama('GET', '/api/settings')).settings.region, null);
  assert.deepEqual((await tage(kind)).holidays.map((f) => f.name), ['Tag der Arbeit', 'Christi Himmelfahrt', 'Pfingstmontag']);
  assert.equal((await mama('PUT', '/api/settings', { region: 'DE-HE' })).status, 200);
  assert.deepEqual((await tage(kind)).holidays.map((f) => f.name), ['Tag der Arbeit', 'Christi Himmelfahrt', 'Pfingstmontag', 'Fronleichnam']);
  for (const region of ['DE-XX', 'toString', null]) assert.equal((await mama('PUT', '/api/settings', { region })).status, 400);
  assert.equal((await mama('PUT', '/api/settings', { region: 'DE-BE' })).status, 200);
  assert.equal((await tage(kind)).holidays.length, 3);

  const lena = { name: 'Lena', color: 'himmel', role: 'child', username: 'lena' };
  assert.equal((await mama('PUT', '/api/members/2', { ...lena, birthDate: '2016-05-20' })).status, 200);
  assert.equal((await mama('PUT', '/api/members/2', lena)).status, 200); // aeltere App laesst das Datum stehen
  assert.deepEqual((await tage(mama)).events.map((e) => [e.title, e.start, e.canEdit]), [['Lena wird 11', '2027-05-20', false]]);
  assert.equal((await mama('GET', '/api/members')).members[1].birthDate, '2016-05-20');
  assert.equal('birthDate' in (await kind('GET', '/api/members')).members[1], false);
  for (const birthDate of ['2016-02-30', '1850-01-01', '2999-01-01', 'x']) assert.equal((await mama('PUT', '/api/members/2', { ...lena, birthDate })).status, 400, birthDate);

  assert.equal((await kind('PUT', '/api/me/settings', { birthdays: false, holidays: false, vacations: true })).status, 200);
  assert.deepEqual((await kind('GET', '/api/state')).me.settings, { birthdays: false, holidays: false, vacations: true, weeks: false, tour: true });
  assert.equal((await tage(kind)).holidays.length, 0);
  assert.equal((await tage(mama)).holidays.length, 3);
  assert.equal((await kind('PUT', '/api/me/settings', { birthdays: 'x' })).status, 400);
  assert.equal((await mama('PUT', '/api/members/2', { ...lena, birthDate: '' })).status, 200);
  assert.deepEqual((await tage(mama)).events, []);
});

test('Anhaenge ueber die API: Typ, Groesse, Sichtbarkeit', async () => {
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000)]);
  const PDF = Buffer.from('%PDF-1.4 Test');
  const roh = (wer, methode, pfad, body, typ, mehr = {}) => fetch(URL_ + pfad, { method: methode, body, headers: { origin: URL_, ...(wer && { cookie: wer.cookie() }), ...(typ && { 'content-type': typ }), ...mehr } });
  const hoch = (wer, body, typ, mehr) => roh(wer, 'POST', '/api/files', body, typ, mehr);
  assert.equal((await hoch(null, JPG, 'image/jpeg')).status, 401);
  assert.equal((await hoch(mama, JPG, 'image/jpeg', { origin: 'https://boese.example' })).status, 403);
  for (const [b, typ, status] of [[JPG, 'application/pdf', 400], [Buffer.from('<html>'), 'image/jpeg', 400], [JPG, 'text/html', 415], [JPG, 'image/svg+xml', 415], [Buffer.alloc(0), 'image/jpeg', 400], [Buffer.alloc(15 * 1024 * 1024 + 1), 'image/jpeg', 413]]) {
    assert.equal((await hoch(mama, b, typ).catch(() => ({ status: 413 }))).status, status, typ);
  }
  const bild = (await (await hoch(mama, JPG, 'image/jpeg', { 'x-dateiname': encodeURIComponent('../Brief "Schule" ä.jpg') })).json()).id;
  const pdf = (await (await hoch(mama, PDF, 'application/pdf', { 'x-dateiname': '%E0%A4%A' })).json()).id;
  const hole = (wer, id) => roh(wer, 'GET', `/api/files/${id}`);
  assert.equal((await hole(mama, bild)).status, 404); // noch an keinem Termin
  const termin = { title: 'Elternabend', start: '2027-06-10', startTime: '19:00', members: [1], files: [bild, pdf] };
  assert.equal((await kind('POST', '/api/events', { ...termin, members: [2] })).status, 409); // fremder Upload
  assert.equal((await mama('POST', '/api/events', termin)).status, 200);
  const antwort = await hole(mama, bild);
  assert.deepEqual([antwort.status, antwort.headers.get('content-type'), antwort.headers.get('cache-control')], [200, 'image/jpeg', 'private, no-store']);
  assert.equal(antwort.headers.get('x-content-type-options'), 'nosniff');
  assert.match(antwort.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''[\w%.-]+$/);
  assert.equal(antwort.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'; sandbox");
  assert.deepEqual(Buffer.from(await antwort.arrayBuffer()), JPG);
  assert.equal((await hole(kind, bild)).status, 404);
  assert.equal((await hole(null, bild)).status, 401);
  const [e] = (await mama('GET', '/api/events?from=2027-06-01&to=2027-06-30')).events;
  assert.deepEqual(e.files.map((f) => [f.name, f.type, f.size]), [['.. Brief "Schule" ä.jpg', 'image/jpeg', JPG.length], ['Datei', 'application/pdf', PDF.length]]);
  assert.equal(fs.readdirSync(path.join(home, 'data', 'anhaenge')).length, 2);
  assert.equal((await mama('DELETE', `/api/events/${e.id}`, {})).status, 200);
  assert.equal((await hole(mama, bild)).status, 404);
  assert.deepEqual(fs.readdirSync(path.join(home, 'data', 'anhaenge')), []);
});

test('Stundenplan ueber die API: nur Verwalter bearbeiten, alle sehen', async () => {
  const plan = { memberId: 2, validFrom: '2027-01-01', periods: [{ start: '08:00', end: '08:45' }], lessons: [{ day: 1, period: 1, subject: 'Mathe' }] };
  for (const [m, p] of [['GET', '/api/packs'], ['POST', '/api/packs'], ['PUT', '/api/packs/1'], ['DELETE', '/api/packs/1'], ['POST', '/api/packs/1/items'], ['PUT', '/api/packs/items/1'], ['PUT', '/api/packs/items/1/done'], ['POST', '/api/packs/items/1/template'], ['DELETE', '/api/packs/items/1'], ['POST', '/api/events/search'], ['GET', '/api/notes'], ['POST', '/api/notes'], ['PUT', '/api/notes/1'], ['DELETE', '/api/notes/1'], ['PUT', '/api/notes/1/vote'], ['GET', '/api/infos'], ['POST', '/api/contacts'], ['POST', '/api/contacts/import'], ['PUT', '/api/sizes/1'], ['DELETE', '/api/upkeep/1'], ['POST', '/api/upkeep/1/done'], ['GET', '/api/import'], ['POST', '/api/import/preview'], ['POST', '/api/import'], ['POST', '/api/import/file'], ['POST', '/api/import/calendar'], ['DELETE', '/api/import/1'], ['GET', '/api/boards'], ['POST', '/api/boards'], ['PUT', '/api/boards/1'], ['POST', '/api/boards/1/code'], ['DELETE', '/api/boards/1'], ['GET', '/api/weather'], ['GET', '/api/weather/events'], ['POST', '/api/weather'], ['POST', '/api/weather/search'], ['PUT', '/api/weather/place']]) assert.equal((await fremd(m, p, m === 'GET' ? undefined : {})).status, 401);
  assert.equal((await fremd('GET', '/api/timetable?from=2027-01-11&to=2027-01-11')).status, 401);
  assert.equal((await kind('POST', '/api/timetables', plan)).status, 403);
  assert.equal((await kind('GET', '/api/timetables')).status, 403);
  for (const weg of ['POST', 'PUT', 'DELETE']) assert.equal((await kind(weg, '/api/subjects', { from: 'Mathe', name: 'X' })).status, 403);
  for (const p of ['/api/import/file', '/api/import/calendar']) assert.equal((await kind('POST', p, {})).status, 403);
  const { id } = await mama('POST', '/api/timetables', plan);
  assert.equal((await kind('PUT', `/api/timetables/${id}`, plan)).status, 403);
  assert.equal((await kind('DELETE', `/api/timetables/${id}`, {})).status, 403);
  assert.equal((await kind('GET', '/api/timetable?from=2027-01-11&to=2027-01-11')).school.days[0].lessons[0].subject, 'Mathe');
  assert.equal((await kind('PUT', '/api/timetable/change', { memberId: 2, date: '2027-01-11', period: 1, kind: 'cancelled' })).status, 200);
  assert.equal((await mama('DELETE', `/api/timetables/${id}`, {})).status, 200);
  assert.deepEqual((await mama('GET', '/api/timetable?from=2027-01-11&to=2027-01-11')).school.members, []);
  assert.equal((await mama('GET', '/api/timetable?from=2027-01-01&to=2027-06-01')).status, 400);
});

test('Farbe fuer gemeinsame Termine: alle sehen sie, aendern darf nur, wer verwaltet', async () => {
  const farbe = async (wer) => (await wer('GET', '/api/state')).sharedColor;
  assert.deepEqual([await farbe(mama), await farbe(kind), await farbe(client('9.9.9.6'))], ['hellblau', 'hellblau', null]);
  assert.equal((await kind('PUT', '/api/shared-color', { color: 'tanne' })).status, 403);
  assert.equal((await client('9.9.9.6')('PUT', '/api/shared-color', { color: 'tanne' })).status, 401);
  for (const color of ['bunt', null, '']) assert.equal((await mama('PUT', '/api/shared-color', { color })).status, 400);
  assert.equal((await mama('PUT', '/api/shared-color', { color: 'none' })).status, 200);
  assert.equal(await farbe(kind), 'none');
  assert.equal((await mama('PUT', '/api/shared-color', { color: 'hellblau' })).status, 200);
});

test('Familienname: aendern darf nur, wer verwaltet, die Tafel bekommt ihn', async () => {
  const name = async (wer) => (await wer('GET', '/api/state')).familyName;
  assert.deepEqual([await name(mama), await name(client('9.9.9.5'))], ['', null]);
  const setze = (wer, x) => wer('PUT', '/api/family-name', { name: x });
  assert.equal((await setze(kind, 'Quatsch')).status, 403);
  assert.equal((await setze(client('9.9.9.5'), 'Quatsch')).status, 401);
  for (const x of [undefined, 5, null, ['A'], 'x'.repeat(41)]) assert.equal((await setze(mama, x)).status, 400);
  for (const [ein, aus] of [['  Familie   Sommer ', 'Sommer'], ['Sommer und  Meyer', 'Sommer und Meyer'], ['Familienbande', 'Familienbande'], ['Familie', ''], ['<b>Sommer</b>', '<b>Sommer</b>']]) assert.equal((await setze(mama, ein)).familyName, aus);
  assert.equal(await name(kind), '<b>Sommer</b>');
  await setze(mama, 'Sommer');
  const { id, code } = await mama('POST', '/api/boards', { name: 'Flur' });
  const tafel = client('9.9.9.5');
  await tafel('POST', '/api/board/connect', { code });
  assert.equal((await tafel('GET', '/api/board')).familyName, 'Sommer');
  assert.equal((await setze(tafel, 'Anders')).status, 401);
  assert.equal((await mama('DELETE', `/api/boards/${id}`, {})).status, 200);
  assert.equal((await setze(mama, '')).familyName, '');
});

test('Nur die Kartenseite darf Fremdes laden, einbetten darf sie nur die App', async () => {
  const csp = async (p) => (await fetch(`${URL_}${p}`)).headers.get('content-security-policy');
  assert.match(await csp('/karte.html?x=1'), /^default-src 'none'; script-src 'self'; style-src 'self'; frame-src https:\/\/www\.google\.com https:\/\/maps\.google\.com; frame-ancestors 'self'; /);
  for (const p of ['/', '/index.html', '/app.js', '/karte.js', '/api/state', '/karte.html/']) {
    const c = await csp(p);
    assert.doesNotMatch(c, /google/, p);
    assert.match(c, /default-src 'self'; frame-ancestors 'none'/, p);
  }
});

test('Startadresse: setzen darf nur, wer verwaltet, sehen nur Verwaltung und Tafel', async () => {
  const setze = (wer, address) => wer('PUT', '/api/route-start', { address });
  const fremd = client('9.9.9.41');
  assert.equal((await setze(kind, 'Weg 1')).status, 403);
  assert.equal((await setze(fremd, 'Weg 1')).status, 401);
  for (const x of [undefined, 5, null, ['A'], 'x'.repeat(201)]) assert.equal((await setze(mama, x)).status, 400);
  assert.equal((await setze(mama, '  STARTWEG 1,\n 12345   Ort ')).routeStart, 'STARTWEG 1, 12345 Ort');
  assert.equal((await mama('GET', '/api/boards')).routeStart, 'STARTWEG 1, 12345 Ort');
  const { id, code } = await mama('POST', '/api/boards', { name: 'Flur' });
  await fremd('POST', '/api/board/connect', { code });
  assert.equal((await fremd('GET', '/api/board')).routeStart, 'STARTWEG 1, 12345 Ort');
  assert.equal((await setze(fremd, 'Anders')).status, 401);
  for (const p of ['state', 'settings', 'members', 'infos']) assert.doesNotMatch(JSON.stringify(await kind('GET', `/api/${p}`)), /STARTWEG/, p);
  assert.equal((await mama('DELETE', `/api/boards/${id}`, {})).status, 200);
  assert.equal((await setze(mama, ' ')).routeStart, '');
  assert.equal((await mama('GET', '/api/boards')).routeStart, '');
});

test('Familientafel: nur freigegebene Listen aendern, nur Dateien der Pinnwand', async () => {
  const tafel = client('9.9.9.7');
  const { id, code } = await mama('POST', '/api/boards', { name: 'Kueche' });
  assert.equal((await tafel('POST', '/api/board/connect', { code })).status, 200);
  const liste = async (n) => (await mama('GET', '/api/shopping')).lists.find((l) => l.id === n);
  const a = (await mama('POST', '/api/shopping/lists', { name: 'Offen' })).id;
  const zu = (await mama('POST', '/api/shopping/lists', { name: 'NICHT-ZEIGEN' })).id;
  await mama('POST', `/api/shopping/lists/${zu}/items`, { text: 'Geschenk', amount: '' });
  const geschenk = (await liste(zu)).items[0].id;
  assert.equal((await liste(a)).onBoard, false);
  assert.deepEqual((await tafel('GET', '/api/board')).lists, []);
  assert.equal((await mama('PUT', `/api/shopping/lists/${a}`, { name: 'Offen', onBoard: 'ja' })).status, 400);
  assert.equal((await mama('PUT', `/api/shopping/lists/${a}`, { name: 'Offen', onBoard: true })).status, 200);
  // Aeltere Apps schicken nur den Namen, die Freigabe bleibt.
  await mama('PUT', `/api/shopping/lists/${a}`, { name: 'Supermarkt 2' });
  assert.equal((await liste(a)).onBoard, true);

  assert.equal((await tafel('POST', `/api/board/lists/${a}/items`, { text: 'Milch', amount: '2' })).status, 200);
  assert.equal((await tafel('POST', `/api/board/lists/${a}/items`, { text: ' ' })).status, 400);
  const [milch] = (await tafel('GET', '/api/board')).lists[0].items;
  assert.equal((await tafel('PUT', `/api/board/items/${milch.id}`, { text: 'Hafermilch', amount: '' })).status, 200);
  assert.equal((await tafel('PUT', `/api/board/items/${milch.id}/done`, { done: true })).status, 200);
  assert.deepEqual((await liste(a)).items, [{ id: milch.id, text: 'Hafermilch', amount: '', done: true }]);
  assert.equal((await tafel('POST', `/api/board/lists/${a}/clear`, {})).status, 200);
  await tafel('POST', `/api/board/lists/${a}/items`, { text: 'Brot' });
  assert.equal((await tafel('DELETE', `/api/board/items/${(await liste(a)).items[0].id}`, {})).status, 200);
  assert.deepEqual((await liste(a)).items, []);

  // An einer Aufgabe nennt die Tafel nur freigegebene Listen, auch das Zuordnen geht dort nicht.
  const aufgabe = (await mama('POST', '/api/todos', { title: 'Einkaufen fuer die Tafel', due: '2020-01-01', lists: { add: [a, zu] } })).id;
  assert.deepEqual((await tafel('GET', '/api/board')).todos.find((x) => x.id === aufgabe).lists, [{ id: a, name: 'Supermarkt 2' }]);
  assert.equal((await tafel('PUT', `/api/todos/${aufgabe}/lists`, { remove: [a] })).status, 401);

  // Nicht freigegeben: weder sehen noch aendern. Listen selbst aendert die Tafel nie.
  assert.doesNotMatch(JSON.stringify(await tafel('GET', '/api/board')), /NICHT-ZEIGEN|Geschenk/);
  for (const [m, p, d] of [['POST', `lists/${zu}/items`, { text: 'X' }], ['POST', `lists/${zu}/clear`, {}], ['PUT', `items/${geschenk}`, { text: 'X' }], ['PUT', `items/${geschenk}/done`, { done: true }], ['DELETE', `items/${geschenk}`, {}], ['PUT', `lists/${a}`, { name: 'X' }], ['DELETE', `lists/${a}`, {}]]) {
    assert.equal((await tafel(m, `/api/board/${p}`, d)).status, 404, `${m} ${p}`);
    assert.equal((await client('9.9.9.8')(m, `/api/board/${p}`, d)).status < 400, false);
  }
  assert.deepEqual((await liste(zu)).items, [{ id: geschenk, text: 'Geschenk', amount: '', done: false }]);
  await mama('PUT', `/api/shopping/lists/${a}`, { name: 'Offen', onBoard: false });
  assert.equal((await tafel('POST', `/api/board/lists/${a}/items`, { text: 'X' })).status, 404);

  // Dateien: am Zettel ja, am Termin nein.
  const ladeHoch = async (name) => (await (await fetch(`${URL_}/api/files`, { method: 'POST', headers: { cookie: mama.cookie(), origin: URL_, 'Content-Type': 'application/pdf', 'X-Dateiname': name }, body: '%PDF-1.4 Test' })).json()).id;
  const [amZettel, amTermin] = [await ladeHoch('Zettel.pdf'), await ladeHoch('ELTERNBRIEF.pdf')];
  const { ortszeit } = require('../server/zeit.js');
  const zettel = (await mama('POST', '/api/notes', { text: 'Mit Datei', files: [amZettel], pinned: false, notify: false })).id;
  await mama('POST', '/api/events', { title: 'Mit Brief', start: ortszeit(Date.now()).tag, members: [1], private: false, files: [amTermin] });
  const b = await tafel('GET', '/api/board');
  assert.equal(b.events.find((e) => e.title === 'Mit Brief').files, 1);
  assert.equal(b.notes.find((n) => n.id === zettel).files[0].name, 'Zettel.pdf');
  assert.doesNotMatch(JSON.stringify(b), /ELTERNBRIEF/);
  const datei = await fetch(`${URL_}/api/board/files/${amZettel}`, { headers: { cookie: tafel.cookie() } });
  assert.deepEqual([datei.status, await datei.text()], [200, '%PDF-1.4 Test']);
  assert.equal((await tafel('GET', `/api/board/files/${amTermin}`)).status, 404);
  await mama('DELETE', `/api/notes/${zettel}`, {});
  assert.equal((await tafel('GET', `/api/board/files/${amZettel}`)).status, 404);
  for (const l of [a, zu]) await mama('DELETE', `/api/shopping/lists/${l}`, {});
  assert.equal((await mama('DELETE', `/api/boards/${id}`, {})).status, 200);
});

test('Familientafel: Kontakte nur auf der Tafel, die sie zeigen soll, nie die fuer Erwachsene', async () => {
  const mit = client('9.9.9.31'); const ohne = client('9.9.9.32');
  const flur = await mama('POST', '/api/boards', { name: 'Flur', contacts: true });
  const bad = await mama('POST', '/api/boards', { name: 'Bad' });
  assert.equal((await mit('POST', '/api/board/connect', { code: flur.code })).status, 200);
  assert.equal((await ohne('POST', '/api/board/connect', { code: bad.code })).status, 200);
  const ladeHoch = async (name) => (await (await fetch(`${URL_}/api/files`, { method: 'POST', headers: { cookie: mama.cookie(), origin: URL_, 'Content-Type': 'application/pdf', 'X-Dateiname': name }, body: '%PDF-1.4 Test' })).json()).id;
  const [karte, vertrag] = [await ladeHoch('Karte.pdf'), await ladeHoch('VERTRAG.pdf')];
  await mama('POST', '/api/contacts', { name: 'Pizza', phone: '1', website: 'pizza.example', files: [karte], adultsOnly: false });
  await mama('POST', '/api/contacts', { name: 'ANWALT', phone: '2', files: [vertrag], adultsOnly: true });
  const ids = async () => (await mama('GET', '/api/infos')).infos.contacts.filter((k) => ['Pizza', 'ANWALT'].includes(k.name)).map((k) => k.id);
  const datei = async (wer, id) => (await wer('GET', `/api/board/files/${id}`)).status;
  const b = await mit('GET', '/api/board');
  const pizza = b.contacts.find((k) => k.name === 'Pizza');
  assert.deepEqual([pizza.website, pizza.files.map((f) => f.name), 'adultsOnly' in pizza], ['https://pizza.example', ['Karte.pdf'], false]);
  assert.doesNotMatch(JSON.stringify(b), /ANWALT|VERTRAG/);
  const gelesen = await fetch(`${URL_}/api/board/files/${karte}`, { headers: { cookie: mit.cookie() } });
  assert.deepEqual([gelesen.status, await gelesen.text()], [200, '%PDF-1.4 Test']);
  assert.equal(await datei(mit, vertrag), 404);
  // Die andere Tafel hat den Schalter nicht.
  const c = await ohne('GET', '/api/board');
  assert.equal(c.contacts, null);
  assert.doesNotMatch(JSON.stringify(c), /Pizza|pizza/);
  assert.equal(await datei(ohne, karte), 404);
  assert.equal(await datei(client('9.9.9.33'), karte), 401);
  // Aendern kann die Tafel nichts.
  assert.equal((await mit('POST', '/api/contacts', { name: 'X', adultsOnly: false })).status, 401);

  const stand = async () => Object.fromEntries((await mama('GET', '/api/boards')).boards.map((x) => [x.name, x.contacts]));
  assert.deepEqual(await stand(), { Flur: true, Bad: false });
  await mama('PUT', `/api/boards/${flur.id}`, { name: 'Flur' }); // aeltere App
  assert.equal((await stand()).Flur, true);
  assert.equal((await mama('PUT', `/api/boards/${flur.id}`, { name: 'Flur', contacts: 'ja' })).status, 400);
  await mama('PUT', `/api/boards/${flur.id}`, { name: 'Flur', contacts: false });
  assert.equal((await mit('GET', '/api/board')).contacts, null);
  assert.equal(await datei(mit, karte), 404);
  for (const id of await ids()) await mama('DELETE', `/api/contacts/${id}`, {});
  for (const x of [flur, bad]) assert.equal((await mama('DELETE', `/api/boards/${x.id}`, {})).status, 200);
});

test('Familientafel: Code, nur die Uebersicht, nichts Privates, trennen', async () => {
  const WebSocket = require('ws');
  const { plusTage, ortszeit } = require('../server/zeit.js');
  const heute = ortszeit(Date.now()).tag;
  const tafel = client('9.9.9.1');
  const verbinde = (wer, code) => wer('POST', '/api/board/connect', { code });
  assert.equal((await kind('GET', '/api/boards')).status, 403);
  assert.equal((await mama('GET', '/api/state')).hasBoards, false);
  const { id, code } = await mama('POST', '/api/boards', { name: 'Flur' });
  assert.match(code, /^\d{8}$/);
  assert.equal((await mama('GET', '/api/state')).hasBoards, true);
  assert.equal(JSON.stringify(await mama('GET', '/api/boards')).includes(code), false);
  assert.equal((await tafel('GET', '/api/board')).status, 401);
  assert.equal((await verbinde(tafel, '00000000')).status, 403);
  const r = await tafel('POST', '/api/board/connect', { code: `${code.slice(0, 4)} ${code.slice(4)}` }, { 'x-forwarded-proto': 'https' });
  assert.equal(r.status, 200);
  assert.match(r.c, /^__Host-family_board=[\w-]{43}; .*HttpOnly; SameSite=Lax; .*Secure/);
  assert.equal((await verbinde(client('9.9.9.2'), code)).status, 403); // gilt nur einmal
  const state = await tafel('GET', '/api/state');
  assert.deepEqual([state.me, state.board, state.hasBoards], [null, { name: 'Flur' }, false]);

  // Mit der Anmeldung der Tafel ist keine andere Route erreichbar.
  const quellen = fs.readdirSync(path.join(__dirname, '..', 'server')).filter((f) => f !== 'verwaltung.js').map((f) => fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8')).join('\n');
  const routen = [...new Set([...quellen.matchAll(/'((?:GET|POST|PUT|DELETE) \/api\/[^']+)':/g)].map((m) => m[1]))];
  assert.ok(routen.length > 50);
  const erlaubt = ['GET /api/state', 'POST /api/setup', 'POST /api/setup/backup', 'POST /api/setup/backup/part', 'POST /api/setup/backup/open', 'POST /api/setup/backup/finish', 'POST /api/setup/backup/cancel', 'POST /api/login', 'POST /api/emergency', 'POST /api/passkeys/options', 'POST /api/passkeys/login', 'POST /api/board/connect', 'GET /api/board', 'GET /api/board/weather', 'GET /api/board/weather/forecast', 'GET /api/board/calendar', 'GET /api/board/timetable', 'GET /api/board/files/:id', 'POST /api/board/lists/:id/items', 'POST /api/board/lists/:id/clear', 'PUT /api/board/items/:id', 'PUT /api/board/items/:id/done', 'DELETE /api/board/items/:id'];
  for (const name of routen.filter((x) => !erlaubt.includes(x))) {
    const [m, pfad] = name.split(' ');
    assert.equal((await tafel(m, pfad.replace(':id', '1'), m === 'GET' ? undefined : {})).status, 401, name);
  }

  // Inhalt
  const termin = { title: 'Offen', start: heute, startTime: '10:00', members: [1], private: false, note: 'Notiz am Termin', place: 'Köln' };
  for (const d of [termin, { ...termin, title: 'PRIVAT', note: 'GEHEIM', private: true }, { ...termin, title: 'VERSTECKT', hideOnBoard: true }, { ...termin, title: 'Morgen', start: plusTage(heute, 1) }, { ...termin, title: 'InSieben', start: plusTage(heute, 7) }, { ...termin, title: 'SPAETER', start: plusTage(heute, 8) }]) assert.equal((await mama('POST', '/api/events', d)).status, 200);
  await mama('POST', '/api/todos', { title: 'Muell', note: 'Notiz an der Aufgabe', due: heute, assignees: [1] });
  await mama('POST', '/api/todos', { title: 'Ohne Datum', assignees: [] });
  await mama('POST', '/api/todos', { title: 'In drei Wochen', due: plusTage(heute, 21), assignees: [1] });
  const { id: verborgen } = await mama('POST', '/api/todos', { title: 'VERBORGEN', due: heute, assignees: [1], hideOnBoard: true });
  const { id: taeglich } = await mama('POST', '/api/todos', { title: 'Taeglich', due: heute, assignees: [1], repeat: { unit: 'day', every: 1 } });
  await mama('PUT', `/api/todos/${taeglich}/done`, { done: true, date: heute });
  const { id: einmal } = await mama('POST', '/api/todos', { title: 'Einmal', assignees: [] });
  await mama('PUT', `/api/todos/${einmal}/done`, { done: true });
  const b = await tafel('GET', '/api/board');
  assert.deepEqual(b.events.map((e) => e.title).filter((x) => ['Offen', 'Morgen', 'InSieben'].includes(x)), ['Offen', 'Morgen', 'InSieben']);
  assert.equal(b.events.find((e) => e.title === 'Offen').note, 'Notiz am Termin');
  assert.equal(b.todos.find((x) => x.title === 'Muell').note, 'Notiz an der Aufgabe');
  assert.doesNotMatch(JSON.stringify(b), /PRIVAT|VERSTECKT|VERBORGEN|SPAETER|GEHEIM|username|birthDate|mama|remind|createdBy|doneBy|hideOnBoard/);
  assert.deepEqual(Object.keys(b.members[0]), ['id', 'name', 'color']);
  assert.equal(b.sharedColor, 'hellblau');
  // Aufgaben auch im Voraus und ohne Datum. Heute Abgehaktes steht getrennt, die naechste Wiederholung erscheint erst morgen.
  assert.ok(['Ohne Datum', 'In drei Wochen'].every((x) => b.todos.some((t) => t.title === x)));
  assert.ok(b.todos.every((t) => !['Taeglich', 'Einmal'].includes(t.title)));
  assert.deepEqual(b.todosDone.map((t) => t.title).filter((x) => ['Einmal', 'Taeglich', 'VERBORGEN'].includes(x)).sort(), ['Einmal', 'Taeglich']);
  // Aeltere Apps schicken das Feld nicht mit, dann bleibt die Aufgabe ausgeblendet. Abhaken kann die Tafel nicht.
  await mama('PUT', `/api/todos/${verborgen}`, { title: 'VERBORGEN', due: heute, assignees: [1] });
  assert.equal((await mama('GET', '/api/todos')).todos.find((t) => t.id === verborgen).hideOnBoard, true);
  assert.doesNotMatch(JSON.stringify(await tafel('GET', '/api/board')), /VERBORGEN/);
  assert.equal((await tafel('PUT', `/api/todos/${einmal}/done`, { done: false })).status, 401);
  // Kalender: der ganze Monat, aber dieselben Grenzen
  const monat = heute.slice(0, 7);
  const kal = await tafel('GET', `/api/board/calendar?month=${monat}`);
  assert.ok(['Offen', 'Morgen'].every((x) => kal.events.some((e) => e.title === x)));
  assert.doesNotMatch(JSON.stringify(kal), /PRIVAT|VERSTECKT|GEHEIM|username|birthDate|mama|remind|createdBy/);
  const versetzt = (n) => { const d = new Date(Date.UTC(Number(monat.slice(0, 4)), Number(monat.slice(5)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  for (const [m, status] of [[versetzt(-12), 200], [versetzt(24), 200], [versetzt(-13), 400], [versetzt(25), 400], ['2027-13', 400], ['', 400]]) assert.equal((await tafel('GET', `/api/board/calendar?month=${m}`)).status, status, m);
  // Stundenplan: eine Schulwoche ab Montag, nur lesen
  const montag = plusTage(heute, -((new Date(`${heute}T12:00:00Z`).getUTCDay() + 6) % 7));
  const { id: schulplan } = await mama('POST', '/api/timetables', { memberId: 1, validFrom: montag, periods: [{ start: '08:00', end: '08:45' }], lessons: [1, 2, 3, 4, 5].map((day) => ({ day, period: 1, subject: 'GU' })) });
  const woche = (await tafel('GET', `/api/board/timetable?from=${montag}`)).school;
  assert.deepEqual([woche.from, woche.to, woche.days.length], [montag, plusTage(montag, 4), 5]);
  assert.ok(woche.days.every((d) => d.free || d.lessons[0].subject === 'GU'));
  for (const von of [plusTage(montag, 1), plusTage(montag, 7 * 120), plusTage(montag, -7 * 60), 'x', '']) assert.equal((await tafel('GET', `/api/board/timetable?from=${von}`)).status, 400, von);
  await mama('DELETE', `/api/timetables/${schulplan}`, {});
  assert.equal(b.todos.find((x) => x.title === 'Muell').due, heute);
  assert.deepEqual((await tafel('GET', '/api/board/weather')).weather, null);
  // Aeltere Apps schicken das Feld nicht mit, dann bleibt der Termin ausgeblendet.
  const alle = (await mama('GET', `/api/events?from=${heute}&to=${heute}`)).events;
  const versteckt = alle.find((e) => e.title === 'VERSTECKT');
  assert.equal(versteckt.hideOnBoard, true);
  await mama('PUT', `/api/events/${versteckt.id}`, { ...termin, title: 'VERSTECKT', repeat: null });
  assert.doesNotMatch(JSON.stringify(await tafel('GET', '/api/board')), /VERSTECKT/);

  // Live: erfaehrt nur, dass sich etwas geaendert hat, und fliegt beim Trennen heraus.
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, { headers: { cookie: tafel.cookie() }, origin: URL_ });
  await new Promise((ok, nein) => { ws.on('open', ok); ws.on('error', nein); });
  const post = []; ws.on('message', (d) => post.push(String(d)));
  assert.equal((await mama('GET', '/api/boards')).boards[0].online, true);
  await mama('POST', '/api/events', { ...termin, title: 'Live' });
  await new Promise((ok) => setTimeout(ok, 100));
  assert.deepEqual([...new Set(post)], ['{"changed":"board"}']);
  assert.equal(post.length, 1);

  // Anderes Geraet: Das bisherige bleibt verbunden, bis der neue Code benutzt ist.
  const zwei = client('9.9.9.3');
  const neu = await mama('POST', `/api/boards/${id}/code`, {});
  assert.equal((await tafel('GET', '/api/board')).status, 200);
  assert.equal((await verbinde(zwei, neu.code)).status, 200);
  assert.equal((await tafel('GET', '/api/board')).status, 401);
  assert.equal((await zwei('GET', '/api/board')).status, 200);
  const ws2 = new WebSocket(`ws://127.0.0.1:${PORT}/api/live`, { headers: { cookie: zwei.cookie() }, origin: URL_ });
  await new Promise((ok) => ws2.on('open', ok));
  const zu = new Promise((ok) => ws2.on('close', ok));
  assert.equal((await mama('DELETE', `/api/boards/${id}`, {})).status, 200);
  assert.equal(await zu, 4001);
  assert.equal((await zwei('GET', '/api/board')).status, 401);
  assert.equal((await zwei('GET', '/api/state')).board, null);

  // Codes raten wird gebremst
  const rater = client('9.9.9.4');
  let status = 0;
  for (let i = 0; i < 9; i++) ({ status } = await verbinde(rater, String(i).repeat(8)));
  assert.equal(status, 429);
});

test('Passwortraten wird je Adresse gebremst', async () => {
  let r;
  for (let i = 0; i < 9; i++) r = await fremd('POST', '/api/login', { username: 'mama', password: 'falsch' });
  assert.equal(r.status, 429);
  assert.equal((await client('9.9.9.9')('POST', '/api/login', { username: 'mama', password: PW })).status, 200);
});

test('Dateien: kein Zugriff ausserhalb von public', async () => {
  assert.equal((await fetch(URL_ + '/')).status, 200);
  // PDF.js braucht passende Typen, sonst verweigert der Browser das Skript.
  assert.match((await fetch(URL_ + '/pdfjs/pdf.worker.min.mjs')).headers.get('content-type'), /^text\/javascript/);
  assert.equal((await fetch(URL_ + '/pdfjs/wasm/jbig2.wasm')).headers.get('content-type'), 'application/wasm');
  for (const p of ['/../config.json', '/%2e%2e/config.json', '/data/family.db']) assert.equal((await fetch(URL_ + p)).status, 404);
});

test('Service Worker kennt alle Dateien der App und nichts Privates', async () => {
  const antwort = await fetch(URL_ + '/sw.js');
  const text = await antwort.text();
  assert.equal(antwort.headers.get('cache-control'), 'no-cache');
  assert.doesNotMatch(text, /__VERSION__|__DATEIEN__/);
  const dateien = JSON.parse(/DATEIEN = (\[.*\]);/.exec(text)[1]);
  const seite = await (await fetch(URL_ + '/')).text();
  for (const [, p] of seite.matchAll(/(?:src|href)="(\/[^"]*)"/g)) assert.ok(dateien.includes(p), p);
  for (const p of dateien) assert.equal((await fetch(URL_ + p)).status, 200, p);
  assert.ok(!dateien.some((p) => /api|pdfjs|sw\.js/.test(p)));
});

test('Passkeys ueber die echte API: anmelden, bestaetigen, durch neues Passwort ungueltig', async () => {
  const mama = client('5.5.5.1'); const ich = client('5.5.5.2'); const neu = client('5.5.5.3');
  await mama('POST', '/api/login', { username: 'mama', password: PW });
  const id = (await mama('POST', '/api/members', { name: 'Tante', color: 'sand', role: 'admin', username: 'tante', password: PW })).member.id;
  await ich('POST', '/api/login', { username: 'tante', password: PW });
  assert.equal((await ich('GET', '/api/state')).me.hasPasskey, false);
  const g = geraet(URL_);
  assert.equal((await ich('POST', '/api/passkeys/options', { purpose: 'register', password: 'falsch' })).status, 403);
  const { challenge, user } = await ich('POST', '/api/passkeys/options', { purpose: 'register', password: PW });
  assert.equal(user.name, 'tante');
  assert.equal((await ich('POST', '/api/passkeys', { name: 'iPhone', credential: g.neu(challenge) })).status, 200);
  assert.deepEqual([(await ich('GET', '/api/state')).me.hasPasskey, (await neu('GET', '/api/state')).passkeys], [true, true]);
  const anmelden = async () => neu('POST', '/api/passkeys/login', { credential: g.nutze((await neu('POST', '/api/passkeys/options', { purpose: 'login' })).challenge) });
  const r = await anmelden();
  assert.equal(r.me.name, 'Tante');
  assert.match(r.c, /^family_session=.*HttpOnly/);
  assert.equal((await neu('GET', '/api/state')).me.id, id);
  const passkey = async () => g.nutze((await neu('POST', '/api/passkeys/options', { purpose: 'confirm' })).challenge);
  // Bestaetigt, danach scheitert es nur noch daran, dass es das Backup nicht gibt.
  assert.equal((await neu('POST', '/api/backup/download', { name: 'gibt-es-nicht', passkey: await passkey() })).status, 404);
  assert.equal((await neu('POST', '/api/backup/download', { name: 'gibt-es-nicht', passkey: {} })).status, 403);
  assert.equal((await neu('POST', '/api/passkeys/options', { purpose: 'login' }, { origin: 'https://boese.example.de' })).status, 403);
  await mama('PUT', `/api/members/${id}`, { name: 'Tante', color: 'sand', role: 'admin', username: 'tante', password: 'ganz-neues-passwort' });
  assert.equal((await anmelden()).status, 404);
  assert.equal((await mama('DELETE', `/api/members/${id}`, {})).status, 200);
});

test('Kalenderwochen: jeder fuer sich, aeltere Apps aendern nichts daran', async () => {
  const ich = client('7.7.7.7');
  await ich('POST', '/api/login', { username: 'mama', password: PW });
  const stand = async () => (await ich('GET', '/api/state')).me.settings;
  assert.equal((await stand()).weeks, false);
  await ich('PUT', '/api/me/settings', { birthdays: true, holidays: true, vacations: true, weeks: true });
  await ich('PUT', '/api/me/settings', { birthdays: true, holidays: true, vacations: false });
  assert.deepEqual(await stand(), { birthdays: true, holidays: true, vacations: false, weeks: true, tour: true });
  // Einfuehrung: abgeschaltet bleibt abgeschaltet, auch wenn eine aeltere App das Feld weglaesst.
  await ich('PUT', '/api/me/settings', { birthdays: true, holidays: true, vacations: false, tour: false });
  await ich('PUT', '/api/me/settings', { birthdays: true, holidays: true, vacations: false });
  assert.equal((await stand()).tour, false);
  assert.equal((await ich('PUT', '/api/me/settings', { birthdays: true, holidays: true, vacations: true, weeks: 1 })).status, 400);
});

test('Belegter Port und Passwort-Notfall', () => {
  const belegt = spawnSync(process.execPath, [start], { env, encoding: 'utf8' });
  assert.equal(belegt.status, 1);
  assert.match(belegt.stderr, /schon belegt/);
  const pw = spawnSync(process.execPath, [start, '--passwort', 'mama'], { env, encoding: 'utf8' });
  if (process.env.TRESOR) return assert.match(pw.stderr, /Notfallcode/);
  assert.match(pw.stdout, /Neues Passwort fuer Mama/);
});

test('Waechter: stopp, start, Neustart nach Absturz', async () => {
  const wo = (n) => path.join(home, 'steuerung', n);
  const status = () => liesStatus(wo('status.json'));
  const warte = async (bedingung) => {
    for (let i = 0; i < 100; i++) {
      try { if (await bedingung()) return; } catch { /* noch nicht so weit */ }
      await new Promise((ok) => setTimeout(ok, 100));
    }
    assert.fail(`Zeit abgelaufen: ${fs.readFileSync(wo('status.json'), 'utf8')}`);
  };
  const erreichbar = () => fetch(`${URL_}/api/state`).then((r) => r.ok, () => false);
  assert.equal(status().zustand, 'laeuft');

  fs.writeFileSync(wo('befehl.txt'), 'stopp\r\n');
  await warte(() => status().zustand === 'gestoppt');
  assert.equal(await erreichbar(), false);
  assert.equal(fs.existsSync(path.join(home, 'data', 'family.db-wal')), false);
  assert.equal(fs.existsSync(wo('befehl.txt')), false);

  fs.writeFileSync(wo('befehl.txt'), 'start');
  await warte(() => status().zustand === 'laeuft' && erreichbar());
  const { pid } = status();
  process.kill(pid, 'SIGKILL');
  await warte(async () => status().zustand === 'laeuft' && status().pid !== pid && await erreichbar());

  const vorher = status().pid;
  fs.writeFileSync(wo('befehl.txt'), 'neustart');
  await warte(async () => status().pid && status().pid !== vorher && await erreichbar());
  assert.match(fs.readFileSync(path.join(home, 'protokoll', 'app.log'), 'utf8'), /Befehl: neustart/);
});
