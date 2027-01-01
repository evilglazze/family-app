'use strict';
// Der Server der Family App, hier im Browser. Alle Daten sind erfunden und nur im Speicher:
// Nach dem Neuladen der Seite ist alles wie am Anfang.
const { Datenbank } = require('../ersatz/datenbank.js');
const { demoBackup } = require('../ersatz/backup.js');
const fs = require('../ersatz/fs.js');
const { migriere } = require('FAMILIE/db.js');
const { hashPasswort, neueSitzung, leseSitzung } = require('FAMILIE/auth.js');
const { neueErinnerungen } = require('FAMILIE/erinnerung.js');
const { neueAnhaenge } = require('FAMILIE/anhaenge.js');
const { neuePinnwand } = require('FAMILIE/pinnwand.js');
const { neueFerien } = require('FAMILIE/ferien.js');
const { neuesWetter } = require('FAMILIE/wetter.js');
const { neueWarnungen } = require('FAMILIE/warnungen.js');
const { neueApp } = require('FAMILIE/app.js');
const { ferienListe, legeAn } = require('./daten.js');
const { hole: holeWetter, holeWarnungen } = require('./wetter.js');

const TAFEL_BEREICHE = new Set(['events', 'todos', 'notes', 'timetable', 'members', 'settings', 'shopping']);
const NICHT_IN_DER_DEMO = /^\/api\/(backup\/|import\/preview)/;
const verbindungen = new Set(); // { geraet, person, tafel, empfange, schliesse }
const geraete = new Map(); // Name -> { cookie, person }
const horcher = new Set();
const wartend = new Map(); // Person -> Nachricht
let db; let behandle; let gefuellt = false; let anhaenge;

const live = {
  melde(bereich, nurAn) {
    for (const v of verbindungen) {
      if (v.tafel) { if (TAFEL_BEREICHE.has(bereich)) v.empfange('{"changed":"board"}'); } else if (!nurAn || nurAn.includes(v.person)) v.empfange(JSON.stringify({ changed: bereich }));
    }
  },
  tafelnOnline: () => new Set([...verbindungen].filter((v) => v.tafel).map((v) => v.tafel)),
  trenneTafel(id) { for (const v of [...verbindungen]) if (v.tafel === id) v.schliesse(); },
};
// Statt ueber einen Push-Dienst geht die Nachricht direkt an die Geraete auf dieser Seite.
const push = {
  bereit: true, publicKey: 'AAAA',
  abosVon: (person) => [{ person }],
  async senden(abos, inhalt) {
    if (gefuellt) for (const { person, session_id: s } of abos) { const wer = person ?? db.prepare('SELECT member_id AS id FROM sessions WHERE id = ?').get(s)?.id; for (const h of horcher) h(wer, inhalt); }
    return { erfolgreich: 1, fehler: null, voruebergehend: false };
  },
  // Ist die Person gerade auf keinem Geraet zu sehen, wartet die letzte Nachricht auf sie.
  anPerson(person, inhalt) { if (!gefuellt) return; if ([...verbindungen].some((v) => v.person === person)) this.senden([{ person }], inhalt); else wartend.set(person, inhalt); },
};

async function rufe(cookies, methode, url, kopf = {}, koerper = null) {
  const kleinerKopf = Object.fromEntries(Object.entries(kopf).map(([k, w]) => [k.toLowerCase(), w]));
  const setzen = [];
  const antwort = await new Promise((fertig) => {
    const kopfzeilen = {}; let status = 200;
    const res = { headersSent: false, setHeader(n, w) { if (n === 'Set-Cookie') setzen.push(w); else kopfzeilen[n] = w; }, writeHead(s, k) { status = s; Object.assign(kopfzeilen, k); }, end(inhalt) { fertig({ status, kopf: kopfzeilen, inhalt }); }, destroy() { fertig({ status: 500, kopf: {}, inhalt: '' }); } };
    const req = { method: methode, url, headers: { ...kleinerKopf, host: 'demo', origin: 'http://demo', cookie: Object.entries(cookies).map(([k, w]) => `${k}=${w}`).join('; ') }, socket: { remoteAddress: '' }, async* [Symbol.asyncIterator]() { if (koerper?.length) yield koerper; } };
    behandle(req, res);
  });
  for (const zeile of setzen) { const [, name, wert] = /^([^=]+)=([^;]*)/.exec(zeile); if (wert) cookies[name] = wert; else delete cookies[name]; }
  return antwort;
}

const holeGeraet = (name) => { if (!geraete.has(name)) geraete.set(name, { cookie: {} }); return geraete.get(name); };

async function starte(sqlBereit) {
  const SQL = await sqlBereit;
  db = new Datenbank(SQL);
  db.exec('PRAGMA foreign_keys = ON;');
  migriere(db);
  const config = { home: '/demo', publicUrl: '' };
  const ferien = neueFerien({ db, live, hole: async () => ferienListe() });
  const wetter = neuesWetter({ db, live, warnungen: neueWarnungen({ db, hole: holeWarnungen }), hole: holeWetter });
  anhaenge = neueAnhaenge({ db, home: config.home });
  const pinnwand = neuePinnwand({ db, live, push, anhaenge });
  behandle = neueApp({ db, push, live, config, setupCode: '', ferien, wetter, anhaenge, pinnwand, backup: demoBackup() });
  db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('land', 'DE-HE'), ('familienname', 'Sommer'), ('startadresse', 'Gartenweg 7, 12345 Lindenau')").run();
  db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('wetter_ort', ?)").run(JSON.stringify({ name: 'Lindenau', lat: 50, lon: 10 }));
  await ferien.laden();
  const personen = {};
  await legeAn({
    db, hash: await hashPasswort('demo'),
    async als(person, methode, pfad, daten, kopf) {
      personen[person] ||= { family_session: neueSitzung(db, person) };
      const roh = daten instanceof Uint8Array;
      const a = await rufe(personen[person], methode, `/api/${pfad}`, { 'content-type': roh ? kopf.typ : 'application/json', ...kopf }, methode === 'GET' ? null : roh ? Buffer.from(daten) : Buffer.from(JSON.stringify(daten || {})));
      const e = JSON.parse(a.inhalt); if (a.status !== 200) throw new Error(`${methode} ${pfad}: ${e.error}`); return e;
    },
    async tafel(code) { const c = {}; await rufe(c, 'POST', '/api/board/connect', { 'content-type': 'application/json' }, Buffer.from(JSON.stringify({ code }))); demo.tafelCookie = c; },
  });
  gefuellt = true;
  const erinnerungen = neueErinnerungen({ db, push }); erinnerungen.starten();
}

const demo = {
  tafelCookie: null,
  // Ordnet einem Geraet eine Person oder die Familientafel zu.
  melde(name, wer) { const g = holeGeraet(name); g.cookie = wer === 'tafel' ? { ...demo.tafelCookie } : { family_session: neueSitzung(db, wer) }; for (const v of [...verbindungen]) if (v.geraet === name) { v.empfange = v.schliesse = () => {}; verbindungen.delete(v); } },
  person(name) { const c = geraete.get(name)?.cookie.family_session; return c ? leseSitzung(db, { headers: { cookie: `family_session=${c}` } })?.member.id ?? null : null; },
  async anfrage(name, methode, url, kopf, koerper) {
    await demo.bereit;
    const pfad = url.split('?')[0];
    if (NICHT_IN_DER_DEMO.test(pfad)) return { status: 422, kopf: { 'Content-Type': 'application/json' }, inhalt: JSON.stringify({ error: 'Das geht nur mit einem echten Server, nicht in der Demo.' }) };
    return rufe(holeGeraet(name).cookie, methode, url, kopf, koerper && Buffer.from(koerper));
  },
  verbinde(name, empfange, geschlossen) {
    const person = demo.person(name);
    const c = geraete.get(name)?.cookie.family_board;
    const tafel = !person && c ? demo.tafelNummer : null;
    if (!person && !tafel) return null;
    const v = { geraet: name, person, tafel, empfange, schliesse() { verbindungen.delete(v); geschlossen(); } };
    verbindungen.add(v);
    if (wartend.has(person)) { const inhalt = wartend.get(person); wartend.delete(person); setTimeout(() => push.senden([{ person }], inhalt), 1200); }
    return () => verbindungen.delete(v);
  },
  // Adresse einer Datei fuer <img> und Download. Der Aufrufer kennt die Nummer nur aus erlaubten Antworten.
  datei(id) { const f = db.prepare('SELECT * FROM files WHERE id = ?').get(id); const inhalt = f && fs.dateien.get(`/demo/data/anhaenge/${f.stored}`); return inhalt ? URL.createObjectURL(new Blob([inhalt], { type: f.type })) : ''; },
  beiNachricht(h) { horcher.add(h); return () => horcher.delete(h); },
  get tafelNummer() { return db.prepare('SELECT id FROM boards WHERE token_hash IS NOT NULL').get()?.id; },
};
demo.bereit = starte(window.initSqlJs());
window.Familie = demo;
