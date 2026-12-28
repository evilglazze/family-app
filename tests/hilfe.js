'use strict';
// Gemeinsamer Aufbau fuer Tests rund um den Kalender.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { oeffneDb, migriere } = require('../server/db.js');
const { oeffneTresor } = require('../server/tresor.js');
const { zeitpunkt } = require('../server/zeit.js');
const { terminRouten } = require('../server/termine.js');
const { neueAnhaenge } = require('../server/anhaenge.js');
const { neueErinnerungen } = require('../server/erinnerung.js');

const [MAMA, PAPA, OPA, LENA, BEN] = [1, 2, 3, 4, 5];

// Mit TRESOR=1 laufen dieselben Tests auf einer verschluesselten Instanz. Am Ende muss alles von der Platte wiederkommen.
const abzug = (db) => Object.fromEntries([...db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((x) => x.name)].map((n) => [n, db.prepare(`SELECT * FROM "${n}"`).all().map((z) => JSON.stringify(z)).sort()]));
const GEHEIM = new WeakMap();
function imTresor(t, ort) {
  const schluessel = crypto.randomBytes(32);
  const db = oeffneTresor(ort, schluessel, 'probe', migriere);
  GEHEIM.set(db, schluessel);
  db.neuerNotfallcode();
  return db;
}
function pruefeTresor(db, ort) {
  const vorher = abzug(db);
  // Erst wie nach einem Stromausfall, nur aus Stand und Protokoll, danach wie nach dem Beenden.
  const kopie = `${ort}-kopie`;
  fs.cpSync(ort, kopie, { recursive: true });
  try { const zwei = oeffneTresor(kopie, GEHEIM.get(db), 'probe', migriere); assert.deepEqual(abzug(zwei), vorher); zwei.close(); } finally { fs.rmSync(kopie, { recursive: true, force: true }); }
  db.close();
  const drei = oeffneTresor(ort, GEHEIM.get(db), 'probe', migriere); assert.deepEqual(abzug(drei), vorher); drei.close();
}

// Anhaenge so ablegen und lesen, wie es die App in dieser Betriebsart tut.
const legeAb = (a, name, inhalt) => fs.writeFileSync(path.join(a.ordner, name), a.db.tresor ? a.db.tresor.verschluessle(Buffer.from(inhalt), `anhang:${name}`) : inhalt);
const liesAb = (a, name) => { const roh = fs.readFileSync(path.join(a.ordner, name)); return (a.db.tresor ? a.db.tresor.entschluessle(roh, `anhang:${name}`) : roh).toString(); };

function aufbau(t, { ferien = { land: () => 'DE-NW', zwischen: () => [] } } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: zeitpunkt('2027-01-04', '12:00') }); // Montag
  const ort = fs.mkdtempSync(path.join(os.tmpdir(), 'family-termin-'));
  const db = process.env.TRESOR ? imTresor(t, ort) : oeffneDb(ort);
  t.after(() => { if (db.tresor) pruefeTresor(db, ort); else db.close(); fs.rmSync(ort, { recursive: true, force: true }); });
  // Mama und Papa verwalten, Opa ist erwachsen ohne Verwaltung, Lena ein Kind mit, Ben ohne Konto
  for (const [n, rolle, kind, konto] of [['Mama', 'admin', 0, 1], ['Papa', 'admin', 0, 1], ['Opa', 'member', 0, 1], ['Lena', 'member', 1, 1], ['Ben', 'member', 1, 0]]) {
    db.prepare("INSERT INTO members (name, color, role, is_child, username, password, created_at) VALUES (?, 'sand', ?, ?, ?, ?, 1)").run(n, rolle, kind, konto ? n : null, konto ? 'x' : null);
  }
  const person = (id) => db.prepare('SELECT * FROM members WHERE id = ?').get(id);
  const live = [];
  const post = [];
  const push = {
    bereit: true, abosVon: (p) => [p],
    anPerson: (p, i) => post.push([p, i.title, i.body]),
    async senden([p], i) { post.push([p, i.title, i.body]); return { erfolgreich: 1 }; },
  };
  const anhaenge = neueAnhaenge({ db, home: ort });
  const routen = terminRouten({ db, live: { melde: (b, wer) => live.push([b, [...(wer || [])].sort()]) }, push, ferien, anhaenge });
  const ruf = (name, wer, daten = {}, id = null, query = '') => routen[name].lauf({ daten, id, query: new URLSearchParams(query), sitzung: { member: person(wer) } });
  const erinnerungen = neueErinnerungen({ db, push });
  return {
    db, live, post, person, ruf, anhaenge, ordner: path.join(ort, 'data', 'anhaenge'),
    neu(wer, d) { ruf('POST /api/events', wer, { title: 'T', start: '2027-01-05', startTime: '10:00', members: [wer], ...d }); return db.prepare('SELECT max(id) AS id FROM events').get().id; },
    aendere: (wer, id, d) => ruf('PUT /api/events/:id', wer, d, id),
    loesche: (wer, id, d = {}) => ruf('DELETE /api/events/:id', wer, d, id),
    liste: (wer, von = '2027-01-01', bis = '2027-02-28') => ruf('GET /api/events', wer, {}, null, `from=${von}&to=${bis}`).events,
    alles: (wer, von, bis) => ruf('GET /api/events', wer, {}, null, `from=${von}&to=${bis}`),
    leere: () => post.splice(0),
    async um(tag, zeit) { t.mock.timers.setTime(zeitpunkt(tag, zeit)); await erinnerungen.takt(Date.now()); return post.splice(0); },
  };
}

module.exports = { aufbau, legeAb, liesAb, MAMA, PAPA, OPA, LENA, BEN };
