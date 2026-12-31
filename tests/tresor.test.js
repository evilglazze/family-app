'use strict';
// Verschluesselte Instanz: Speichern, Sperre, Notfallcode, Backup und Erinnerungsvorrat.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const webpush = require('web-push');
const { oeffneTresor, lesePaket, mitGeraet, mitPasswort, mitNotfallcode, orte } = require('../server/tresor.js');
const { migriere } = require('../server/db.js');
const { neuerVorrat, neuerNotversand, sendeFertig } = require('../server/vorrat.js');
const { neueErinnerungen } = require('../server/erinnerung.js');
const { zeitpunkt } = require('../server/zeit.js');

const PORT = 18095;
const START = path.join(__dirname, '../server/start.js');
const ordner = (t) => { const o = fs.mkdtempSync(path.join(os.tmpdir(), 'tresor-')); t.after(() => fs.rmSync(o, { recursive: true, force: true })); return o; };
const auf = (home, s) => oeffneTresor(home, s, 'i', migriere);
const zettel = (db, wort) => db.prepare("INSERT INTO meta (schluessel, wert) VALUES (?, 'x')").run(wort);
const da = (db) => db.prepare("SELECT schluessel AS s FROM meta WHERE schluessel LIKE 'w%' ORDER BY s").all().map((z) => z.s);
const alleDateien = (o) => fs.readdirSync(o, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));

test('Speichern: vor der Einrichtung nichts, Stromausfall, halber Eintrag, Schaden, falscher Schluessel', (t) => {
  t.mock.method(console, 'log', () => {});
  const home = ordner(t);
  const s = crypto.randomBytes(32);
  const db = auf(home, s);
  zettel(db, 'w0');
  assert.deepEqual(alleDateien(home), []);
  db.neuerNotfallcode();
  for (const w of ['w1', 'w2', 'w3']) zettel(db, w);
  assert.throws(() => db.transaktion(() => { zettel(db, 'wweg'); throw new Error('zurueck'); }), /zurueck/);
  const { data } = orte(home);
  const protokoll = path.join(data, fs.readdirSync(data).find((d) => d.startsWith('aenderungen-')));
  const roh = fs.readFileSync(protokoll);
  const probe = (inhalt) => { const o = ordner(t); fs.cpSync(home, o, { recursive: true }); fs.writeFileSync(path.join(o, 'data', path.basename(protokoll)), inhalt); return auf(o, s); };
  assert.deepEqual(da(probe(roh)), ['w0', 'w1', 'w2', 'w3']);
  for (const weg of [1, 5, 40]) assert.deepEqual(da(probe(roh.subarray(0, roh.length - weg))), ['w0', 'w1', 'w2'], `${weg} Byte fehlen`);
  const erster = 4 + roh.readUInt32BE(0);
  const kaputt = Buffer.from(roh); kaputt[20] ^= 1;
  assert.throws(() => probe(kaputt), /beschaedigt/);
  assert.throws(() => probe(roh.subarray(erster)), /beschaedigt/); // ein Eintrag fehlt
  assert.throws(() => probe(Buffer.concat([roh.subarray(erster, 2 * erster), roh])), /beschaedigt/);
  assert.throws(() => auf(home, crypto.randomBytes(32)), /entschluesseln/);
  assert.equal(da(auf(home, s)).length, 4);
});

test('Schreibfehler: Die Aenderung geht mit der naechsten auf die Platte', (t) => {
  const home = ordner(t);
  const s = crypto.randomBytes(32);
  const db = auf(home, s);
  db.neuerNotfallcode();
  zettel(db, 'w1');
  const kaputt = t.mock.method(fs, 'fsyncSync', () => { throw new Error('voll'); });
  assert.throws(() => zettel(db, 'w2'), /voll/);
  assert.throws(() => db.transaktion(() => zettel(db, 'w3')), /voll/);
  kaputt.mock.restore();
  zettel(db, 'w4');
  const o = ordner(t); fs.cpSync(home, o, { recursive: true });
  assert.deepEqual(da(auf(o, s)), ['w1', 'w2', 'w3', 'w4']);
  db.close();
});

test('Verdichten: Nach vielen Aenderungen entsteht ein neuer Stand', (t) => {
  const home = ordner(t);
  const s = crypto.randomBytes(32);
  const db = auf(home, s);
  t.mock.method(fs, 'fsyncSync', () => {});
  db.neuerNotfallcode();
  for (let i = 0; i < 2100; i++) zettel(db, `w${i}`);
  const o = ordner(t); fs.cpSync(home, o, { recursive: true });
  assert.equal(fs.readdirSync(path.join(o, 'data')).filter((d) => d.startsWith('aenderungen-')).length, 1);
  assert.equal(da(auf(o, s)).length, 2100);
});

test('Vorrat: Nachricht nur fuer das Geraet lesbar, Versand in der Sperre, danach nicht doppelt', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: zeitpunkt('2027-01-04', '12:00') });
  t.mock.method(console, 'log', () => {}); t.mock.method(console, 'error', () => {});
  const home = ordner(t);
  const s = crypto.randomBytes(32);
  let db = auf(home, s);
  db.neuerNotfallcode();
  db.prepare("INSERT INTO members (id, name, color, role, username, password, created_at) VALUES (1, 'Mama', 'himmel', 'admin', 'mama', 'x', 1)").run();
  db.prepare("INSERT INTO sessions (id, token_hash, member_id, expires_at) VALUES (1, 't', 1, 9e15)").run();
  const geraet = crypto.createECDH('prime256v1'); geraet.generateKeys();
  const geheim = crypto.randomBytes(16);
  db.prepare("INSERT INTO push_subscriptions (endpoint, session_id, p256dh, auth, created_at) VALUES ('https://web.push.apple.com/abc', 1, ?, ?, 1)").run(geraet.getPublicKey('base64url'), geheim.toString('base64url'));
  const todo = (titel, tag) => db.prepare("INSERT INTO todos (title, note, due_date, due_time, remind, remind_since) VALUES (?, '', ?, '18:00', 'm0', 0)").run(titel, tag);
  const mir = () => db.exec('INSERT INTO todo_assignees (todo_id, member_id) SELECT id, 1 FROM todos');
  todo('Zahnarzt anrufen', '2027-01-05'); todo('Reifen', '2027-01-16'); todo('Zu weit weg', '2027-02-20'); mir();
  const config = { publicUrl: 'https://familie.example.de' };
  const verschickt = [];
  const push = { bereit: true, vapid: webpush.generateVAPIDKeys(), abosVon: () => db.prepare('SELECT * FROM push_subscriptions').all(), async senden(a, i) { verschickt.push(i.title); return { erfolgreich: 1 }; } };
  const bau = () => { const erinnerungen = neueErinnerungen({ db, push }); return { erinnerungen, vorrat: neuerVorrat({ db, home, push, erinnerungen, config }) }; };
  let x = bau();
  await x.vorrat.plane();
  const datei = path.join(home, 'data', 'vorrat.json');
  const stand = () => JSON.parse(fs.readFileSync(datei, 'utf8'));
  assert.equal(stand().eintraege.length, 2);
  assert.doesNotMatch(fs.readFileSync(datei, 'utf8'), /Zahnarzt|Mama|Reifen/);
  assert.equal(new Set(stand().eintraege.map((e) => e.sendungen[0].inhalt.length)).size, 1);
  const vorher = fs.readFileSync(datei, 'utf8');
  await x.vorrat.plane();
  assert.equal(fs.readFileSync(datei, 'utf8'), vorher);
  x.vorrat.beenden(); db.close();

  // Gesperrt: Es gibt keinen Schluessel, verschickt wird trotzdem
  const gesendet = []; let geht = false;
  const not = neuerNotversand({ home, async sende(absender, e) { gesendet.push(e); assert.equal(absender.subject, config.publicUrl); return geht; } });
  await not.takt(zeitpunkt('2027-01-05', '17:59'));
  assert.equal(gesendet.length, 0);
  await not.takt(zeitpunkt('2027-01-05', '18:00'));
  assert.equal(stand().eintraege[0].gesendet, false); // Stoerung: noch einmal
  geht = true;
  await not.takt(zeitpunkt('2027-01-05', '18:01'));
  await not.takt(zeitpunkt('2027-01-05', '18:02'));
  assert.equal(gesendet.length, 2);
  not.beenden();
  // Der echte Versand: fertiges Chiffrat, frischer Absendernachweis, Stoerung und Ablehnung
  const post = [];
  let antwort = 201;
  t.mock.method(globalThis, 'fetch', async (url, o) => { post.push([url, o]); return new Response(null, { status: antwort }); });
  assert.equal(await sendeFertig(stand().absender, gesendet[1]), true);
  assert.deepEqual([post[0][0], post[0][1].headers['Content-Encoding'], post[0][1].body.length], ['https://web.push.apple.com/abc', 'aes128gcm', Buffer.from(gesendet[1].inhalt, 'base64').length]);
  assert.match(post[0][1].headers.Authorization, /^vapid t=[^,]+, ?k=/);
  antwort = 503; assert.equal(await sendeFertig(stand().absender, gesendet[1]), false);
  antwort = 410; assert.equal(await sendeFertig(stand().absender, gesendet[1]), true);
  assert.equal(await sendeFertig(stand().absender, { ...gesendet[1], endpoint: 'https://192.168.1.1/x' }), true);
  assert.equal(post.length, 3);
  // So liest es das Geraet (RFC 8291)
  const roh = Buffer.from(gesendet[1].inhalt, 'base64');
  const fremd = roh.subarray(21, 21 + roh[20]);
  const hk = (salz, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salz, info, n));
  const ikm = hk(geheim, geraet.computeSecret(fremd), Buffer.concat([Buffer.from('WebPush: info\0'), geraet.getPublicKey(), fremd]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', hk(roh.subarray(0, 16), ikm, 'Content-Encoding: aes128gcm\0', 16), hk(roh.subarray(0, 16), ikm, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(roh.subarray(-16));
  const text = Buffer.concat([d.update(roh.subarray(21 + roh[20], -16)), d.final()]).toString();
  const { notification } = JSON.parse(text.slice(0, text.lastIndexOf('}') + 1));
  assert.deepEqual([notification.title, notification.body], ['Zahnarzt anrufen', 'Heute fällig, 18:00 Uhr']);

  // Aufgeschlossen: gilt als erledigt
  t.mock.timers.setTime(zeitpunkt('2027-01-05', '18:10'));
  db = auf(home, s); x = bau();
  x.vorrat.uebernimm();
  await x.erinnerungen.takt(Date.now());
  assert.deepEqual(verschickt, []);
  await x.vorrat.plane();
  assert.equal(stand().eintraege.length, 1);
  db.close();
});

test('Bitte zum Oeffnen: Verwalter zuerst, nachts Ruhe, einen Tag spaeter alle, dann Schluss', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: zeitpunkt('2027-01-04', '12:00') });
  t.mock.method(console, 'log', () => {}); t.mock.method(console, 'error', () => {});
  const home = ordner(t);
  const db = auf(home, crypto.randomBytes(32));
  db.neuerNotfallcode();
  const config = { publicUrl: 'https://familie.example.de' };
  const push = { bereit: true, vapid: webpush.generateVAPIDKeys(), abosVon: () => [] };
  const neu = () => neuerVorrat({ db, home, push, erinnerungen: neueErinnerungen({ db, push }), config });
  const datei = path.join(home, 'data', 'vorrat.json');
  const abo = (id, rolle, bis = 9e15) => {
    const g = crypto.createECDH('prime256v1'); g.generateKeys();
    db.prepare('INSERT INTO members (id, name, color, role, username, password, created_at) VALUES (?, ?, ?, ?, ?, ?, 1)').run(id, `Person${id}`, 'himmel', rolle, `person${id}`, 'x');
    db.prepare('INSERT INTO sessions (id, token_hash, member_id, expires_at) VALUES (?, ?, ?, ?)').run(id, `t${id}`, id, bis);
    db.prepare('INSERT INTO push_subscriptions (endpoint, session_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, 1)').run(`https://web.push.apple.com/${id}`, id, g.getPublicKey('base64url'), crypto.randomBytes(16).toString('base64url'));
  };
  const not = (jetzt, antwort, an) => neuerNotversand({ home, jetzt, sende: async () => true, weckruf: async (_, s) => { an.push(s.endpoint.at(-1)); return antwort(); } });
  const gut = () => ({ ok: true, nochmal: false });

  // Niemand hat Benachrichtigungen
  let v = neu(); await v.plane(); v.beenden();
  let an = []; let n = not(zeitpunkt('2027-01-04', '12:00'), gut, an);
  assert.equal(n.stand().geraete, 0);
  await n.takt(zeitpunkt('2027-01-04', '13:00'));
  assert.deepEqual([an, await n.jetztBitten(zeitpunkt('2027-01-04', '13:00'))], [[], { grund: 'keine' }]);

  abo(1, 'admin'); abo(2, 'member'); abo(3, 'admin', 5); // Anmeldung 3 ist abgelaufen
  const frisch = async () => { fs.rmSync(datei); const x = neu(); await x.plane(); x.beenden(); };
  await frisch();
  assert.doesNotMatch(fs.readFileSync(datei, 'utf8'), /Person|Neustart|oeffnen|öffnen/);
  assert.equal(JSON.parse(fs.readFileSync(datei, 'utf8')).sperre, undefined);
  // Neustart nachts um drei: bis acht ist Ruhe
  an = []; n = not(zeitpunkt('2027-01-05', '03:00'), gut, an);
  await n.takt(zeitpunkt('2027-01-05', '03:10')); await n.takt(zeitpunkt('2027-01-05', '07:59'));
  assert.deepEqual(an, []);
  await n.takt(zeitpunkt('2027-01-05', '08:00')); await n.takt(zeitpunkt('2027-01-05', '08:01'));
  assert.deepEqual(an, ['1']);
  assert.deepEqual(n.stand(), { seit: zeitpunkt('2027-01-05', '03:00'), um: zeitpunkt('2027-01-05', '08:00'), erreicht: 1, geraete: 2 });
  assert.deepEqual(await n.jetztBitten(zeitpunkt('2027-01-05', '08:30')), { grund: 'frueh' });
  n.beenden();
  // Noch ein Neustart in der Sperre: Zeitpunkt bleibt, niemand wird doppelt gebeten
  n = not(zeitpunkt('2027-01-05', '10:00'), gut, an);
  assert.equal(n.stand().seit, zeitpunkt('2027-01-05', '03:00'));
  await n.takt(zeitpunkt('2027-01-05', '11:00')); assert.deepEqual(an, ['1']);
  await n.takt(zeitpunkt('2027-01-06', '08:05')); assert.deepEqual(an, ['1', '1', '2']);
  await n.takt(zeitpunkt('2027-01-08', '12:00')); assert.equal(an.length, 3);
  assert.deepEqual(await n.jetztBitten(zeitpunkt('2027-01-08', '23:00')), { erreicht: 2 }); // von Hand auch nachts
  n.beenden();

  // Fuenf Minuten Zeit, dann Stoerung beim Push-Dienst: spaeter noch einmal
  await frisch();
  an = []; let antwort = () => ({ ok: false, nochmal: true });
  n = not(zeitpunkt('2027-01-05', '12:00'), () => antwort(), an);
  await n.takt(zeitpunkt('2027-01-05', '12:04')); assert.equal(an.length, 0);
  await n.takt(zeitpunkt('2027-01-05', '12:05')); await n.takt(zeitpunkt('2027-01-05', '12:06'));
  assert.deepEqual([an, n.stand().um], [['1'], null]);
  assert.deepEqual(await n.jetztBitten(zeitpunkt('2027-01-05', '12:07')), { grund: 'dienst' });
  // Geraet des Verwalters gibt es nicht mehr: gleich an alle
  antwort = () => ({ ok: false, nochmal: false });
  await n.takt(zeitpunkt('2027-01-05', '12:16'));
  antwort = gut;
  await n.takt(zeitpunkt('2027-01-05', '12:17'));
  assert.deepEqual(an.slice(3), ['1', '1', '2']);
  // Nach dem Aufschliessen entsteht der Vorrat neu, die naechste Sperre faengt von vorn an
  n.beenden(); v = neu(); await v.plane(); v.beenden();
  assert.equal(JSON.parse(fs.readFileSync(datei, 'utf8')).sperre, undefined);
  db.close();
});

test('Service Worker: Die Bitte ruft den Server auf, gewoehnliche Nachrichten nicht', async () => {
  const { nachricht } = require('../server/push.js');
  const lauf = async (e) => {
    const h = {}; const da = { gezeigt: [], geholt: [] };
    const self = { addEventListener: (n, f) => { h[n] = f; }, registration: { async showNotification(...x) { da.gezeigt.push(x); } }, location: { origin: 'https://a.example' } };
    new Function('self', 'fetch', 'caches', fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'))(self, async (u) => { da.geholt.push(u); throw new Error('offline'); }, {});
    let p; h.push({ ...e, waitUntil: (x) => { p = x; } }); await p;
    return da;
  };
  const daten = (x) => ({ data: { json: () => JSON.parse(nachricht({ title: 'T', body: 'B', url: 'https://a.example/', ...x })) } });
  let da = await lauf(daten({}));
  assert.deepEqual([da.gezeigt[0][0], da.geholt], ['T', []]);
  da = await lauf(daten({ wecken: true }));
  assert.deepEqual([da.gezeigt[0][0], da.geholt], ['T', ['/api/state']]);
  // Safari ab 18.4: keine Daten, die fertige Nachricht zeigt der Browser selbst
  da = await lauf({ data: null, notification: {} });
  assert.deepEqual([da.gezeigt, da.geholt], [[], ['/api/state']]);
  da = await lauf({ data: null });
  assert.deepEqual([da.gezeigt[0][0], da.geholt], ['Family App', []]);
  assert.equal(JSON.parse(nachricht({ title: 'T', body: 'B', url: 'u' })).mutable, undefined);
});

// ---------- Der echte Server ----------
function dienst(t, home) {
  let kind = null;
  const env = { ...process.env, FAMILY_HOME: home, FERIEN_URL: '', WETTER_URL: '' };
  const d = {
    env, text: '',
    async hoch() {
      d.text = '';
      kind = spawn(process.execPath, [START], { env });
      for (const s of [kind.stdout, kind.stderr]) s.on('data', (x) => { d.text += x; });
      for (let i = 0; i < 100 && !d.text.includes('Strg+C'); i++) await new Promise((ok) => setTimeout(ok, 50));
      assert.match(d.text, /Strg\+C/);
      // Den Zustand traegt der Waechter erst ein, wenn sich die App bei ihm gemeldet hat.
      for (let i = 0; i < 100 && !(d.status().zustand === 'laeuft' && d.status().version); i++) await new Promise((ok) => setTimeout(ok, 50));
    },
    async runter() { if (kind) { const zu = new Promise((ok) => kind.on('close', ok)); kind.kill('SIGTERM'); await zu; kind = null; } },
    async befehl(b, zustand) { fs.writeFileSync(path.join(home, 'steuerung', 'befehl.txt'), b); for (let i = 0; i < 100; i++) { await new Promise((ok) => setTimeout(ok, 100)); if (!fs.existsSync(path.join(home, 'steuerung', 'befehl.txt')) && d.status().zustand === zustand) return; } assert.fail(d.text); },
    status: () => ((d) => { for (let n = 0; ; n++) try { return JSON.parse(d()); } catch (fehler) { if (n > 100) throw fehler; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); } })(() => fs.readFileSync(path.join(home, 'steuerung', 'status.json'), 'utf8')) /* wird vielleicht gerade geschrieben */,
  };
  t.after(() => d.runter());
  return d;
}
function geraet() {
  let cookie = '';
  return async (m, p, daten, ip = '1.1.1.1') => {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/${p}`, { method: m, headers: { cookie, origin: `http://127.0.0.1:${PORT}`, 'x-forwarded-for': ip, ...(daten && { 'content-type': 'application/json' }) }, body: daten && JSON.stringify(daten) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, ...(await r.json()) };
  };
}

test('Server: Sperre, Aufschliessen, Notfallcode, Backup, kein Klartext', async (t) => {
  const home = ordner(t);
  const schreibeConfig = (x) => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: PORT, ...x }));
  schreibeConfig({ encrypted: true });
  const d = dienst(t, home);
  await d.hoch();
  const code = /erste Konto: (\d{8})/.exec(d.text)[1];
  const mama = geraet(); const papa = geraet(); const fremd = geraet();
  const PW = 'mamas-geheimwort'; const PW2 = 'papas-geheimwort';
  const e = await mama('POST', 'setup', { name: 'Kunigunde', color: 'himmel', username: 'kunigunde', password: PW, code });
  assert.match(e.recoveryCode, /^[2-9A-HJKMNP-TV-Z]{32}$/);
  assert.deepEqual([(await mama('GET', 'state')).recoveryOpen, (await fremd('GET', 'state')).recoveryOpen], [true, false]);
  assert.equal((await mama('POST', 'recovery/confirm', { code: 'x' })).status, 409);
  assert.equal((await mama('POST', 'recovery/confirm', { code: e.recoveryCode })).status, 200);
  assert.equal((await mama('GET', 'state')).recoveryOpen, false);
  const p = await mama('POST', 'members', { name: 'Balduin', color: 'koralle', role: 'member', username: 'balduin', password: PW2 });
  assert.equal(p.status, 200, JSON.stringify(p));
  assert.equal((await papa('POST', 'login', { username: 'balduin', password: PW2 })).status, 200);
  assert.equal((await mama('POST', 'todos', { title: 'Quittenmarmelade', members: [] })).status, 200);
  await mama('POST', 'backup', {});

  // Update ueber den Waechter: bleibt offen
  await d.befehl('stopp', 'gestoppt');
  await d.befehl('start', 'laeuft');
  await new Promise((ok) => setTimeout(ok, 500));
  assert.equal(d.status().gesperrt, false);
  assert.equal((await fremd('GET', 'state')).locked, undefined);

  // Neustart des Rechners: gesperrt
  const titel = async (g) => (await g('GET', 'todos')).todos?.map((x) => x.title);
  const neustart = async () => { await d.runter(); await d.hoch(); };
  await neustart();
  assert.equal(d.status().gesperrt, true);
  assert.deepEqual([(await fremd('GET', 'state')).locked, (await fremd('GET', 'todos')).status, (await fremd('POST', 'login', { username: 'kunigunde', password: 'falsch-falsch' })).status], [true, 401, 401]);
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/`)).status, 200);
  assert.equal((await fremd('POST', 'emergency', { code: 'A'.repeat(32) })).status, 403);
  assert.equal(d.status().gesperrt, true);
  // Ein angemeldetes Geraet schliesst fuer alle auf
  assert.deepEqual(await titel(papa), ['Quittenmarmelade']);
  assert.equal((await fremd('GET', 'state')).locked, undefined);
  // Mit Passwort, auch von einem neuen Geraet
  await neustart();
  assert.equal((await geraet()('POST', 'login', { username: 'balduin', password: PW2 })).status, 200);
  // Abgemeldet: Das Geraet schliesst nicht mehr auf
  await papa('POST', 'logout', {});
  assert.equal((await mama('POST', 'me/password', { current: PW, password: 'neues-geheimwort' })).status, 200);
  const paket = lesePaket(home);
  assert.equal(await mitPasswort(paket, PW), null);
  assert.ok(await mitPasswort(paket, 'neues-geheimwort'));
  assert.equal(mitGeraet(paket, 'irgendwas'), null);
  // Notfallcode in der Sperre: Auswahl, dann neues Passwort
  await neustart();
  const klein = e.recoveryCode.toLowerCase().match(/.{4}/g).join('-');
  const wahl = await fremd('POST', 'emergency', { code: klein });
  assert.deepEqual(wahl.members.map((m) => m.name), ['Kunigunde']);
  assert.equal((await fremd('POST', 'emergency', { code: klein, id: 2, password: 'drittes-geheimwort' })).status, 404);
  assert.equal((await fremd('POST', 'emergency', { code: klein, id: wahl.members[0].id, password: 'drittes-geheimwort' })).status, 200);
  assert.deepEqual(await titel(fremd), ['Quittenmarmelade']);
  assert.equal((await mama('GET', 'todos')).status, 401); // alte Anmeldungen gelten nicht mehr
  // Neuer Notfallcode loest den alten ab
  assert.equal((await fremd('POST', 'recovery', { password: 'falsch' })).status, 403);
  const neu = (await fremd('POST', 'recovery', { password: 'drittes-geheimwort' })).recoveryCode;
  assert.deepEqual([mitNotfallcode(lesePaket(home), e.recoveryCode), Boolean(mitNotfallcode(lesePaket(home), neu))], [null, true]);

  // Nirgends Klartext, auch nicht im Protokoll und im Backup
  const [b] = (await fremd('GET', 'backup')).backup.list;
  assert.ok(b);
  await fremd('DELETE', `todos/${(await fremd('GET', 'todos')).todos[0].id}`, {});
  await d.runter();
  const alle = alleDateien(home);
  assert.ok(alle.some((f) => f.includes(`${path.sep}backup${path.sep}`) && f.endsWith('stand.bin')));
  const schluessel = (await mitPasswort(lesePaket(home), 'drittes-geheimwort'));
  for (const f of alle) {
    const roh = fs.readFileSync(f);
    for (const wort of ['Quittenmarmelade', 'Kunigunde', 'kunigunde', 'Balduin', 'balduin', 'geheimwort', 'SQLite format', schluessel, schluessel.toString('base64'), neu]) assert.ok(!roh.includes(wort), `${path.relative(home, f)}: ${wort.length} Zeichen`);
  }

  // Schalter und Passwort-Notfall
  const lauf = (...x) => spawnSync(process.execPath, [START, ...x], { env: d.env, encoding: 'utf8' });
  assert.match(lauf('--passwort', 'kunigunde').stderr, /Notfallcode/);
  schreibeConfig({});
  assert.match(lauf('--direkt').stderr, /muss "encrypted": true stehen/);
  schreibeConfig({ encrypted: true });
  // Zurueckspielen auf dem Server: Danach gelten die Passwoerter aus dem Backup
  const r = lauf('--wiederherstellen', 'manuell', '--ja');
  assert.equal(r.status, 0, r.stderr);
  await d.hoch();
  const alt = geraet();
  assert.equal((await alt('POST', 'login', { username: 'kunigunde', password: 'drittes-geheimwort' }, '2.2.2.2')).status, 401);
  assert.equal((await alt('POST', 'login', { username: 'kunigunde', password: PW }, '2.2.2.2')).status, 200);
  assert.deepEqual(await titel(alt), ['Quittenmarmelade']);
  // Umzug: Der Ordner allein genuegt
  await d.runter();
  const zwei = ordner(t);
  fs.cpSync(home, zwei, { recursive: true });
  const d2 = dienst(t, zwei);
  await d2.hoch();
  assert.deepEqual(await titel(alt), ['Quittenmarmelade']);
  await d2.runter();
});

test('Schalter: nachtraeglich einschalten wird abgelehnt', (t) => {
  const home = ordner(t);
  fs.mkdirSync(path.join(home, 'data'));
  fs.writeFileSync(path.join(home, 'data', 'family.db'), '');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: PORT, encrypted: true }));
  assert.match(spawnSync(process.execPath, [START, '--direkt'], { env: { ...process.env, FAMILY_HOME: home }, encoding: 'utf8' }).stderr, /nicht nachtraeglich/);
});
