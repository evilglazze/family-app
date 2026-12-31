'use strict';
// Die Liste der fremden Bausteine (docs/sbom.cyclonedx.json) muss zu dem passen, was beiliegt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { verschluessle, oeffneStand } = require('../server/tresor.js');
const { neueFerien } = require('../server/ferien.js');
const { oeffneDb } = require('../server/db.js');

const APP = path.join(__dirname, '..');
const lies = (...p) => JSON.parse(fs.readFileSync(path.join(APP, ...p), 'utf8'));

test('Bausteinliste nennt genau die beigelegten Module und Versionen', () => {
  const da = [];
  const suche = (ordner) => {
    if (!fs.existsSync(ordner)) return;
    for (const n of fs.readdirSync(ordner)) {
      if (n.startsWith('.')) continue;
      if (n.startsWith('@')) { suche(path.join(ordner, n)); continue; }
      const { name, version } = JSON.parse(fs.readFileSync(path.join(ordner, n, 'package.json'), 'utf8'));
      da.push(`${name}@${version}`);
      suche(path.join(ordner, n, 'node_modules'));
    }
  };
  suche(path.join(APP, 'node_modules'));
  da.push(`pdfjs-dist@${/"(6\.\d+\.\d+)"/.exec(fs.readFileSync(path.join(APP, 'public/pdfjs/pdf.min.mjs'), 'utf8'))[1]}`);
  assert.deepEqual(lies('docs', 'sbom.cyclonedx.json').components.map((c) => `${c.name}@${c.version}`).sort(), da.sort());
});

test('Skripte fuer Windows: nur ASCII, Startskripte mit CRLF, Verweise stimmen', () => {
  const ps = fs.readdirSync(path.join(APP, 'werkzeuge')).filter((n) => n.endsWith('.ps1'));
  const cmd = fs.readdirSync(APP).filter((n) => n.endsWith('.cmd'));
  assert.ok(ps.includes('helfer.ps1') && cmd.includes('helfer-einrichten-windows.cmd') && cmd.includes('helfer-entfernen-windows.cmd'));
  for (const n of ps) {
    const text = fs.readFileSync(path.join(APP, 'werkzeuge', n), 'utf8');
    assert.doesNotMatch(text, /[^\x00-\x7f]/, n);
    // Eine Funktion, die wie ein aufgerufenes Programm heisst, ruft sich selbst auf.
    for (const [, name] of text.matchAll(/^function ([\w-]+)/gm)) assert.doesNotMatch(text, new RegExp(`& ${name}\\s`, 'i'), `${n}: ${name}`);
  }
  for (const n of cmd) {
    const text = fs.readFileSync(path.join(APP, n), 'latin1');
    assert.doesNotMatch(text, /[^\r]\n/, n);
    for (const [, ziel] of text.matchAll(/%~dp0(werkzeuge\\[\w-]+\.ps1)/g)) assert.ok(fs.existsSync(path.join(APP, ...ziel.split('\\'))), ziel);
  }
});

test('Ein Backup, das sich beim Entpacken aufblaeht, wird abgelehnt', () => {
  const s = crypto.randomBytes(32);
  const kopf = 'FAMILYAPP-TRESOR {"db":1}\n';
  const datei = Buffer.concat([Buffer.from(kopf), verschluessle(s, zlib.deflateSync(JSON.stringify({ x: ' '.repeat(5000) })), kopf)]);
  assert.equal(oeffneStand(datei, s).x.length, 5000);
  assert.throws(() => oeffneStand(datei, s, 1000), { art: 'schluessel' });
  assert.equal(oeffneStand(datei, s, 0).x.length, 5000); // der eigene Stand oeffnet sich immer
});

test('Ferien: Umleitungen auf andere Adressen werden nicht verfolgt', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ferien-'));
  const db = oeffneDb(home);
  db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('land', 'DE-NW')").run();
  const besucht = [];
  let umleiten = true;
  const server = http.createServer((req, res) => {
    besucht.push(req.url.split('?')[0]);
    if (umleiten) return res.writeHead(302, { location: '/anders' }).end();
    res.end(JSON.stringify([{ startDate: '2027-03-22', endDate: '2027-04-02', name: [{ language: 'DE', text: 'Osterferien' }] }]));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const vorher = process.env.FERIEN_URL;
  process.env.FERIEN_URL = `http://127.0.0.1:${server.address().port}/start`;
  t.after(() => { if (vorher === undefined) delete process.env.FERIEN_URL; else process.env.FERIEN_URL = vorher; server.close(); server.closeAllConnections(); db.close(); fs.rmSync(home, { recursive: true, force: true }); });
  const ferien = neueFerien({ db, live: { melde() {} } });
  await ferien.laden();
  assert.deepEqual([besucht, ferien.zwischen('2027-01-01', '2027-12-31')], [['/start'], []]);
  umleiten = false;
  await ferien.laden();
  assert.equal(ferien.zwischen('2027-01-01', '2027-12-31')[0].name, 'Osterferien');
});

test('Hilfe der Verwaltung: jedes Skript erklaert, jeder Verweis trifft ein Thema', () => {
  const { HILFE, SKRIPTE } = require('../verwaltung/hilfe.js');
  const erklaert = SKRIPTE.flatMap(([, l]) => l.map(([n]) => n));
  assert.deepEqual(erklaert.sort(), fs.readdirSync(APP).filter((n) => /\.(cmd|sh|command)$/.test(n)).sort());
  for (const [n, s] of SKRIPTE.slice(0, 3).flatMap(([, l]) => l)) for (const k of ['zweck', 'wann', 'admin', 'zurueck']) assert.ok(s[k], `${n}: ${k}`);
  // Ob ein Skript Administratorrechte verlangt, steht im Skript selbst.
  for (const [n, s] of SKRIPTE.slice(0, 3).flatMap(([, l]) => l)) assert.equal(/RunAs/.test(fs.readFileSync(path.join(APP, n), 'latin1')), s.admin !== 'Nein', n);
  const themen = HILFE.flatMap(([, l]) => l.map(([k]) => k));
  assert.equal(new Set(themen).size, themen.length);
  const seite = fs.readFileSync(path.join(APP, 'verwaltung/seite.js'), 'utf8');
  const ziele = [...seite.matchAll(/(?:hilfeZu|gruppeMitHilfe|zeigeHilfe)\('([\w-]+)'/g)].map((m) => m[1]);
  assert.ok(ziele.length > 7);
  for (const z of ziele) assert.ok(themen.includes(z), z);
  // Genannte Skripte und Schaltflaechen gibt es wirklich.
  const text = JSON.stringify(HILFE);
  for (const [n] of text.matchAll(/[\w-]+\.(?:cmd|sh|command)\b/g)) assert.ok(erklaert.includes(n), n);
  for (const k of ['Neue Instanz', 'Familie benachrichtigen', 'Subdomain prüfen', 'Anmeldesperren aufheben', 'Kopie auf dem NAS', 'Speichern und Probekopie starten', 'Jetzt kopieren', 'Eigenes Konto einrichten', 'Eigenes Konto entfernen', 'Alle aktualisieren', 'Version prüfen', 'Protokoll ansehen', 'Angaben ändern', 'Auf anderen Rechner umziehen', 'Aus NAS-Kopie wiederherstellen', 'Prüfen und hier starten', 'Nur über den Proxy erreichbar', 'Adresse des Proxys und Zugriff']) assert.ok(text.includes(k) && seite.includes(k), k);
});

test('Jedes neue Passwort der App wird zweimal eingegeben', () => {
  const wo = fs.readdirSync(path.join(APP, 'public')).filter((n) => n.endsWith('.js')).map((n) => [n, fs.readFileSync(path.join(APP, 'public', n), 'utf8')]);
  // Felder fuer neue Passwoerter gibt es nur an zwei Stellen, beide mit Wiederholung: neuesPasswort() und neuesSafePasswort().
  const neu = wo.flatMap(([n, t]) => t.split('\n').filter((z) => z.includes("'new-password'")).map(() => n)).sort();
  assert.deepEqual(neu, ['app.js', 'safe.js', 'safe.js']);
  const nutzt = Object.fromEntries(wo.map(([n, t]) => [n, t.split('\n').filter((z) => /(?<!function )neuesPasswort\(/.test(z)).length]).filter(([, z]) => z));
  assert.deepEqual(nutzt, { 'app.js': 2, 'einrichten.js': 1, 'schutz.js': 1, 'verwaltung.js': 1 });
  assert.match(wo.find(([n]) => n === 'app.js')[1], /\(daten\.password \?\? ''\) !== \(password2 \?\? ''\)[^\n]*throw new Error\(PASSWORT_UNGLEICH\)/);
});
