'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ueberzaehlig, sichere, start } = require('../werkzeuge/nas-kopie.js');
const { neuesBackup } = require('../server/backup.js');
const { zeitpunkt, plusTage } = require('../server/zeit.js');
const { aufbau, MAMA, PAPA } = require('./hilfe.js');

function ordner(t) {
  const basis = fs.mkdtempSync(path.join(os.tmpdir(), 'nas-'));
  t.after(() => fs.rmSync(basis, { recursive: true, force: true }));
  const quelle = path.join(basis, 'backup');
  const nas = path.join(basis, 'freigabe');
  fs.mkdirSync(path.join(quelle, 'anhaenge'), { recursive: true });
  fs.mkdirSync(nas);
  const p = (...x) => path.join(nas, 'family-app', ...x);
  return {
    basis, quelle, nas, p, status: path.join(basis, 'nas.json'),
    backup(tag, anhaenge = [], inhalt = `db ${tag}`) {
      const o = path.join(quelle, tag);
      fs.mkdirSync(o, { recursive: true });
      for (const a of anhaenge) fs.writeFileSync(path.join(quelle, 'anhaenge', a), `inhalt ${a}`);
      fs.writeFileSync(path.join(o, 'family.db'), inhalt);
      fs.writeFileSync(path.join(o, 'config.json'), '{}');
      fs.writeFileSync(path.join(o, 'inhalt.json'), JSON.stringify({ erstellt: Date.parse(tag) + inhalt.length, groesse: 1, anhaenge }));
    },
    da: () => fs.readdirSync(p()).sort(),
  };
}
const still = (t) => { t.mock.method(console, 'log', () => {}); t.mock.method(console, 'error', () => {}); };

test('Aufbewahrung auf dem NAS: 14 Naechte und das erste Backup aus sechs Monaten', () => {
  let da = [];
  for (let i = 0; i < 400; i++) { da.push(plusTage('2026-12-26', i)); const weg = ueberzaehlig(da); da = da.filter((x) => !weg.includes(x)); }
  assert.equal(da.at(-1), '2028-01-29');
  assert.deepEqual(da.slice(0, 6), ['2027-08-01', '2027-09-01', '2027-10-01', '2027-11-01', '2027-12-01', '2028-01-01']);
  assert.deepEqual([da.length, da[6]], [20, '2028-01-16']);
  assert.deepEqual(ueberzaehlig([]), []);
});

test('Kopieren, pruefen, nichts doppelt, Anhaenge nur einmal und erst weg, wenn sie keiner mehr braucht', async (t) => {
  const a = ordner(t);
  a.backup('2027-01-04', ['aa', 'bb']);
  a.backup('2027-01-05', ['aa']);
  fs.mkdirSync(path.join(a.quelle, 'manuell'));
  fs.mkdirSync(path.join(a.quelle, '2027-01-06.neu'));
  assert.deepEqual(await sichere(a.quelle, a.nas), { kopiert: 2, anzahl: 2, neuestes: Date.parse('2027-01-05') + 13 });
  assert.deepEqual([a.da(), fs.readdirSync(a.p('anhaenge')).sort()], [['2027-01-04', '2027-01-05', 'anhaenge'], ['aa', 'bb']]);
  assert.deepEqual(fs.readdirSync(a.p('2027-01-04')).sort(), ['config.json', 'family.db', 'inhalt.json', 'pruefsummen.json']);
  assert.equal((await sichere(a.quelle, a.nas)).kopiert, 0);
  // Verschluesselte Instanz: stand.bin samt verpackten Schluesseln
  const z = path.join(a.quelle, '2027-01-04');
  fs.renameSync(path.join(z, 'family.db'), path.join(z, 'stand.bin'));
  fs.writeFileSync(path.join(z, 'schluessel.json'), '{}');
  assert.equal((await sichere(a.quelle, a.nas)).kopiert, 1);
  assert.deepEqual(fs.readdirSync(a.p('2027-01-04')).sort(), ['config.json', 'inhalt.json', 'pruefsummen.json', 'schluessel.json', 'stand.bin']);
  assert.equal((await sichere(a.quelle, a.nas)).kopiert, 0);
  fs.renameSync(path.join(z, 'stand.bin'), path.join(z, 'family.db')); fs.rmSync(path.join(z, 'schluessel.json'));
  assert.equal((await sichere(a.quelle, a.nas)).kopiert, 1);
  // Beschaedigtes und Fehlendes kommt wieder, Fremdes und Reste stoeren nicht
  fs.writeFileSync(a.p('2027-01-04', 'family.db'), 'kurz');
  fs.rmSync(a.p('anhaenge', 'bb'));
  fs.mkdirSync(a.p('anhaenge', '@eaDir'));
  fs.mkdirSync(a.p('2027-01-05.neu'));
  fs.writeFileSync(path.join(a.nas, 'fremd.txt'), 'x');
  assert.equal((await sichere(a.quelle, a.nas)).kopiert, 1);
  assert.equal(fs.readFileSync(a.p('2027-01-04', 'family.db'), 'utf8'), 'db 2027-01-04');
  assert.ok(fs.existsSync(a.p('anhaenge', 'bb')));
  // Der Server raeumt auf, das NAS behaelt laenger
  fs.rmSync(path.join(a.quelle, '2027-01-04'), { recursive: true });
  for (let i = 6; i <= 25; i++) { a.backup(`2027-01-${String(i).padStart(2, '0')}`, ['aa']); await sichere(a.quelle, a.nas); fs.rmSync(path.join(a.quelle, `2027-01-${String(i).padStart(2, '0')}`), { recursive: true }); }
  assert.equal(a.da().filter((n) => /^\d/.test(n) && !n.endsWith('.neu')).length, 15);
  assert.ok(a.da().includes('2027-01-04') && fs.existsSync(a.p('anhaenge', 'bb')) && fs.existsSync(path.join(a.nas, 'fremd.txt')));
  for (const n of ['2027-01-04']) fs.rmSync(a.p(n), { recursive: true });
  await sichere(a.quelle, a.nas);
  assert.deepEqual(fs.readdirSync(a.p('anhaenge')).sort(), ['@eaDir', 'aa']);
});

test('Fehler loeschen nichts und stehen im Status, der letzte Erfolg bleibt', async (t) => {
  still(t);
  const a = ordner(t);
  const stand = () => JSON.parse(fs.readFileSync(a.status, 'utf8'));
  assert.equal(await start([a.quelle, a.nas, a.status]), 1);
  assert.deepEqual([stand().fehler, stand().erfolg], ['quelle', null]);
  a.backup('2027-01-04', ['aa']);
  assert.equal(await start([a.quelle, a.nas, a.status]), 0);
  const gut = stand();
  assert.deepEqual([gut.fehler, gut.anzahl, gut.neuestes, gut.erfolg > 0], [null, 1, Date.parse('2027-01-04') + 13, true]);
  a.backup('2027-01-05', ['cc']);
  fs.rmSync(path.join(a.quelle, 'anhaenge', 'cc'));
  assert.equal(await start([a.quelle, a.nas, a.status]), 1);
  assert.deepEqual([stand().fehler, stand().erfolg, a.da()], ['quelle', gut.erfolg, ['2027-01-04', 'anhaenge']]);
  fs.writeFileSync(path.join(a.quelle, '2027-01-05', 'inhalt.json'), JSON.stringify({ erstellt: 1, anhaenge: ['../x'] }));
  assert.equal(await start([a.quelle, a.nas, a.status]), 1);
  assert.equal(await start([a.quelle, path.join(a.basis, 'weg'), a.status]), 1);
  assert.equal(stand().fehler, 'verbindung');
  assert.equal(await start(['--fehler', 'anmeldung', a.status, '1326']), 1);
  assert.deepEqual([stand().fehler, stand().text, stand().erfolg, stand().eingerichtet], ['anmeldung', '1326', gut.erfolg, gut.eingerichtet]);
  assert.deepEqual(fs.readdirSync(a.basis).sort(), ['backup', 'freigabe', 'nas.json']);
});

test('Die App zeigt den Stand und warnt nach zwei Tagen', async (t) => {
  still(t);
  const a = aufbau(t);
  const home = path.dirname(path.dirname(a.ordner));
  const nachrichten = [];
  const neu = (system) => neuesBackup({ db: a.db, home, system, live: { melde() {} }, push: { anPerson: (p, i) => nachrichten.push([p, i.title]) } });
  const b = neu('win32');
  const nas = (x = b) => x.routen['GET /api/backup'].lauf().backup.nas;
  assert.deepEqual([nas(neu('linux')), nas()], [null, { active: false }]);
  const um = async (tag, uhr) => { t.mock.timers.setTime(zeitpunkt(tag, uhr)); await b.takt(Date.now()); };
  const schreibe = (x) => { fs.mkdirSync(path.join(home, 'steuerung'), { recursive: true }); fs.writeFileSync(path.join(home, 'steuerung', 'nas.json'), JSON.stringify(x)); };
  const erfolg = zeitpunkt('2027-01-05', '03:31');
  schreibe({ eingerichtet: erfolg, erfolg, anzahl: 3, fehler: null });
  await um('2027-01-06', '03:20');
  assert.deepEqual(nas(), { active: true, copiedAt: erfolg, count: 3, problem: null, overdue: false });
  schreibe({ eingerichtet: erfolg, erfolg, anzahl: 3, fehler: 'verbindung', text: 'intern' });
  await um('2027-01-06', '09:00');
  assert.match(nas().problem, /nicht erreichbar/);
  assert.equal(nachrichten.length, 0);
  await um('2027-01-07', '04:00');
  await um('2027-01-08', '04:00');
  assert.deepEqual(nachrichten, [[MAMA, 'Kopie aufs NAS klappt nicht'], [PAPA, 'Kopie aufs NAS klappt nicht']]);
  schreibe({ eingerichtet: erfolg, erfolg: Date.now(), anzahl: 4, fehler: null });
  await um('2027-01-08', '05:00');
  assert.equal(nas().problem, null);
  await um('2027-01-11', '05:00'); // Aufgabe laeuft gar nicht mehr
  assert.match(nas().problem, /seit zwei Tagen/);
  assert.equal(nachrichten.length, 4);
});
