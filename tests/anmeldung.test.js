'use strict';
// Bremse je Konto, Adresse des Proxys und Cookies.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { neueSperre, setzeCookie, leseCookie, leseSitzung, neueSitzung, altGrenze } = require('../server/auth.js');
const { clientIp } = require('../server/app.js');
const { darfHerein, herkunftOk, pruefeProtokoll } = require('../server/herkunft.js');
const { neuesSchloss } = require('../server/schloss.js');
const { pruefeProxy } = require('../server/config.js');
const { oeffneDb } = require('../server/db.js');

const PORT = process.env.TRESOR ? 18145 : 18144;
const U = `http://127.0.0.1:${PORT}`;
const PW = 'ein-langes-passwort';
const https = { 'x-forwarded-proto': 'https' };

test('Sperre: nur die letzten 24 Stunden, je Konto, ausgedachte Namen verdraengen niemanden', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const s = neueSperre();
  for (let i = 0; i < 3; i++) assert.equal(s.versuch('a', 3, true), true);
  assert.equal(s.versuch('a', 3, true), false);
  assert.equal(s.versuch('b', 3, true), true);
  t.mock.timers.setTime(1e12 + 23 * 3600e3);
  assert.equal(s.versuch('a', 3, true), false); // gesperrte Versuche zaehlen nicht mit
  for (let i = 0; i < 6000; i++) s.versuch(`x${i}`, 3, false);
  assert.equal(s.versuch('a', 3, true), false);
  t.mock.timers.setTime(1e12 + 24 * 3600e3 + 1);
  assert.equal(s.versuch('a', 3, true), true);
  let geleert = 0;
  s.beimLeeren(() => { geleert++; });
  for (let i = 0; i < 3; i++) s.versuch('a', 3, true);
  s.leere();
  assert.deepEqual([s.versuch('a', 3, true), geleert], [true, 1]);
});

test('Absenderadresse: nur vom eingetragenen Proxy', () => {
  const req = (von, xff) => ({ socket: { remoteAddress: von }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(clientIp(req('::ffff:192.168.7.9', '5.5.5.5')), '5.5.5.5'); // ohne Eintrag wie bisher
  assert.equal(clientIp(req('192.168.7.9', '5.5.5.5'), ['192.168.7.10']), '192.168.7.9');
  assert.equal(clientIp(req('::ffff:192.168.7.10', '1.1.1.1, 5.5.5.5'), ['192.168.7.10']), '5.5.5.5');
  assert.deepEqual(['', undefined, '192.168.7.10', '10.0.0.1, FD00::1', ['10.0.0.1'], 'proxy.lan', '1.2.3'].map(pruefeProxy), [[], [], ['192.168.7.10'], ['10.0.0.1', 'fd00::1'], ['10.0.0.1'], null, null]);
});

test('HTTPS-Angabe: nur vom Proxy', () => {
  const bleibt = (von, proxy) => { const r = { socket: { remoteAddress: von }, headers: { ...https } }; pruefeProtokoll(r, proxy); return r.headers['x-forwarded-proto'] === 'https'; };
  assert.deepEqual([bleibt('::ffff:192.168.7.6', ['192.168.7.6']), bleibt('192.168.7.7', ['192.168.7.6']), bleibt('192.168.7.7', []), bleibt('8.8.8.8', []), bleibt(undefined, [])], [true, false, true, false, false]);
});

test('Nur ueber den Proxy: alle anderen Adressen kommen nicht herein', () => {
  const darf = (remoteAddress, mehr = {}, localAddress = '::ffff:192.168.7.5') => darfHerein({ socket: { remoteAddress, localAddress }, headers: { 'x-forwarded-for': '192.168.7.6' } }, { proxy: ['192.168.7.6'], proxyOnly: true, ...mehr });
  assert.deepEqual([darf('::ffff:192.168.7.6'), darf('127.0.0.1'), darf('::1'), darf('::ffff:192.168.7.5')], [true, true, true, true]);
  assert.deepEqual([darf('::ffff:192.168.7.66'), darf('192.168.7.60'), darf('8.8.8.8'), darf(undefined, {}, undefined)], [false, false, false, false]);
  assert.deepEqual([darf('192.168.7.66', { proxyOnly: false }), darf('192.168.7.66', { proxy: [] })], [true, true]);
});

test('Herkunft: unter der Subdomain zaehlt auch das Protokoll', () => {
  const ok = (origin, host, url = 'https://familie.example.de') => herkunftOk({ headers: { origin, host } }, url);
  assert.equal(ok('https://familie.example.de', 'familie.example.de'), true);
  assert.equal(ok('https://familie.example.de', '127.0.0.1:8080'), true); // Proxy reicht den Namen nicht durch
  assert.equal(ok('http://familie.example.de', 'familie.example.de'), false);
  assert.equal(ok('https://familie.example.de:444', 'familie.example.de'), false);
  assert.equal(ok('http://192.168.7.5:8080', '192.168.7.5:8080'), true); // direkt im Heimnetz
  assert.equal(ok('https://boese.example.de', 'familie.example.de'), false);
  assert.equal(ok('http://localhost:8080', 'localhost:8080', ''), true);
  for (const o of [undefined, 'null', '']) assert.equal(ok(o, 'familie.example.de'), false);
});

test('Cookies: ueber HTTPS an die Subdomain gebunden, alte Anmeldungen gelten weiter, neue nicht unter dem alten Namen', (t) => {
  assert.match(setzeCookie('family_session', 'x', 5, true), /^__Host-family_session=x; Path=\/; HttpOnly; SameSite=Lax; Max-Age=5; Secure$/);
  assert.doesNotMatch(setzeCookie('family_session', 'x', 5, true), /Domain/);
  assert.match(setzeCookie('family_session', 'x', 5, false), /^family_session=x;.*Max-Age=5$/);
  assert.equal(setzeCookie('family_session', '', 5, true).length, 2);
  assert.deepEqual(leseCookie({ headers: { ...https, cookie: 'family_session=fremd; __Host-family_session=gut' } }, 'family_session'), { token: 'gut', alt: false });

  const ort = fs.mkdtempSync(path.join(os.tmpdir(), 'cookie-'));
  const db = oeffneDb(ort);
  t.after(() => { db.close(); fs.rmSync(ort, { recursive: true, force: true }); });
  db.prepare("INSERT INTO members (name, color, role, is_child, created_at) VALUES ('Mama', 'sand', 'admin', 0, 1)").run();
  const alt = neueSitzung(db, 1);
  altGrenze(db); // Start nach dem Update
  const neu = neueSitzung(db, 1);
  const lies = (cookie, kopf = https) => leseSitzung(db, { headers: { ...kopf, cookie } });
  assert.equal(lies(`family_session=${alt}`).verlaengern, true); // bekommt gleich das neue Cookie
  assert.equal(lies(`family_session=${neu}`), null);
  assert.equal(lies(`__Host-family_session=${neu}`).verlaengern, false);
  assert.ok(lies(`family_session=${neu}`, {})); // ohne HTTPS gibt es nur den einfachen Namen
});

test('Am Server: Sperre ueber alle Adressen, neues Passwort hebt sie auf', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'anmeldung-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: PORT, publicUrl: 'familie.example.de', ...(process.env.TRESOR && { encrypted: true }) }));
  let text = '';
  const server = spawn(process.execPath, [path.join(__dirname, '../server/start.js'), '--direkt'], { env: { ...process.env, FAMILY_HOME: home, FERIEN_URL: '', WETTER_URL: '' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const runter = async () => { if (server.exitCode !== null) return; const zu = new Promise((ok) => server.on('close', ok)); server.kill('SIGTERM'); await zu; };
  t.after(async () => { await runter(); fs.rmSync(home, { recursive: true, force: true }); });
  const post = [];
  server.on('message', (m) => post.push(m));
  await new Promise((ok, nein) => { for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { text += d; if (text.includes('Strg+C')) ok(); }); server.on('exit', () => nein(new Error(text))); });
  let mama = '';
  const ruf = async (m, p, d, { ip = '9.9.9.9', cookie = '', kopf = https } = {}) => {
    const r = await fetch(U + p, { method: m, headers: { origin: 'https://familie.example.de', 'x-forwarded-for': ip, cookie, ...kopf, ...(d && { 'content-type': 'application/json' }) }, body: d && JSON.stringify(d) });
    return { status: r.status, cookies: r.headers.getSetCookie(), ...(await r.json()) };
  };
  const r = await ruf('POST', '/api/setup', { name: 'Mama', color: 'koralle', username: 'mama', password: PW, code: /Konto: (\d{8})/.exec(text)[1] });
  mama = r.cookies[0].split(';')[0];
  assert.match(mama, /^__Host-family_session=/);
  assert.equal((await ruf('POST', '/api/members', { name: 'Opa', color: 'himmel', role: 'member', username: 'opa', password: PW }, { cookie: mama })).status, 200);
  const login = (username, password, ip) => ruf('POST', '/api/login', { username, password }, { ip });
  // Von lauter verschiedenen Adressen. Ausgedachte Namen verhalten sich genauso.
  const versuche = async (name) => { const s = []; for (let i = 0; i < 21; i++) s.push((await login(name, 'falsch', `7.${name.length}.0.${i}`)).status); return s; };
  const soll = [...Array(20).fill(401), 429];
  assert.deepEqual(await versuche('opa'), soll);
  assert.deepEqual(await versuche('niemand'), soll);
  assert.equal((await login('opa', PW, '6.6.6.1')).status, 429);
  assert.equal((await login('mama', PW, '6.6.6.2')).status, 200); // andere sind nicht betroffen
  assert.equal((await ruf('GET', '/api/state', null, { cookie: mama })).me.name, 'Mama'); // Angemeldete bleiben es

  const { members } = await ruf('GET', '/api/members', null, { cookie: mama });
  const opa = members.find((m) => m.name === 'Opa');
  assert.equal((await ruf('PUT', `/api/members/${opa.id}`, { name: 'Opa', color: 'himmel', role: 'member', username: 'opa', password: `${PW}-neu` }, { cookie: mama })).status, 200);
  assert.equal((await login('opa', `${PW}-neu`, '6.6.6.3')).status, 200);

  // Aus der Verwaltung: alle Sperren aufheben
  assert.deepEqual(await versuche('mama'), soll);
  server.send({ entsperren: 'nr1' });
  for (let i = 0; i < 50 && !post.some((m) => m.entsperrt === 'nr1'); i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal((await login('mama', PW, '6.6.6.4')).status, 200);

  // Nur die Verwaltung erfaehrt, von wo der Proxy anfragt
  const probe = 'a'.repeat(24);
  assert.ok(!JSON.stringify(await ruf('GET', `/api/kennung?probe=${probe}`)).includes('127.0.0.1'));
  assert.ok(post.some((m) => m.probe === probe && m.von === '127.0.0.1'));

  // Ein anderer Proxy eingetragen: Die gemeldete Adresse zaehlt nicht mehr
  const zweite = (await login('mama', PW, '6.6.6.7')).cookies[0].split(';')[0];
  server.send({ proxy: '10.0.0.1' });
  await new Promise((ok) => setTimeout(ok, 200));
  const s = [];
  for (let i = 0; i < 9; i++) s.push((await login('x', 'falsch', `5.5.5.${i}`)).status);
  assert.deepEqual(s, [...Array(8).fill(401), 429]);
  // Auch die Angabe HTTPS zaehlt dann nicht. Wer schon angemeldet ist, bleibt es.
  assert.deepEqual((await ruf('POST', '/api/logout', {}, { cookie: zweite })).cookies.map((c) => c.split(';')[0]), ['family_session=']);
  assert.equal((await ruf('GET', '/api/state', null, { cookie: mama })).me.name, 'Mama');
  server.send({ proxy: '' });
  await new Promise((ok) => setTimeout(ok, 200));

  const ab = await ruf('POST', '/api/logout', {}, { cookie: mama });
  assert.deepEqual(ab.cookies.map((c) => c.split(';')[0]), ['__Host-family_session=', 'family_session=']);

  if (!process.env.TRESOR) return;
  // Nach einem Neustart gesperrt: Die Grenze gilt fuer die ganze Familie, angemeldete Geraete schliessen trotzdem auf.
  const frisch = (await login('mama', PW, '6.6.6.5')).cookies[0].split(';')[0];
  await runter();
  const sperre = neueSperre();
  let offen = 0;
  const schloss = neuesSchloss({ home, config: { publicUrl: 'https://familie.example.de', proxy: [] }, sperre, oeffne: () => { offen++; return { api: () => ({ da: true }) }; } });
  const anfrage = (cookie) => ({ method: 'POST', headers: { ...https, host: 'familie.example.de', origin: 'https://familie.example.de', cookie }, socket: { remoteAddress: '10.0.0.1' }, gelesen: { username: 'x', password: PW } });
  for (let i = 0; i < 50; i++) sperre.versuch('aufschliessen', 50, true);
  await assert.rejects(schloss.api(anfrage(''), {}, '/api/login'), { status: 429 });
  assert.equal(offen, 0);
  assert.deepEqual(await schloss.api(anfrage(frisch), {}, '/api/login'), { da: true });
  assert.equal(offen, 1);
});
