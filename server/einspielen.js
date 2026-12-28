'use strict';
// Backups ueber die App herunterladen und zurueckspielen. Der Weg auf dem Server (wiederherstellen.js) bleibt daneben bestehen.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ApiFehler } = require('./pruefe.js');
const { MIGRATIONEN, migriere } = require('./db.js');
const { lies, ordnerVon, VOR_WIEDERHERSTELLUNG } = require('./backup.js');
const { formVon } = require('./sicherform.js');
const { haengeStandAn } = require('./tresor.js');
const { CHIFFRAT } = require('./safe.js');
const { zipTeile, laengeVon } = require('./zip.js');
const { baueExport } = require('./export.js');
const { oeffneSqlite } = require('./sqlitelesen.js');

const STUECK = 1024 * 1024;
const DB_MAX = 500 * 1024 * 1024;
const ANHANG_MAX = 15 * 1024 * 1024 + 56; // Safe und verschluesselte Instanz brauchen je 28 Byte mehr
const LADEN_MS = 5 * 60 * 1000;
const BEREIT_MS = 60 * 60 * 1000;
const NAME = /^[\w-]{1,64}$/;

// Gehoert zu den Geraeten und nicht zum Stand der Familie: bleibt, wie es gerade ist. Sonst waeren
// nach dem Zurueckspielen abgemeldete Geraete wieder angemeldet und getrennte Tafeln wieder verbunden.
const GERAETE = ['sessions', 'push_subscriptions', 'boards'];
const META_BLEIBT = "schluessel = 'vapid' OR schluessel LIKE 'backup\\_%' ESCAPE '\\' OR schluessel LIKE 'nas\\_%' ESCAPE '\\' OR schluessel IN ('schluessel_notfall', 'notfall_offen', 'alte_cookies')";
const VERGLEICH = ['events', 'todos', 'shopping_items', 'pack_items', 'notes', 'contacts', 'clothing_sizes', 'upkeep', 'timetables', 'members', 'files', 'safe_docs'];
const ALLES = ['members', 'categories', 'events', 'todos', 'shopping', 'packs', 'notes', 'infos', 'timetable', 'settings', 'boards', 'backup', 'safe'];

const tabellen = (db, wo) => db.prepare(`SELECT name FROM ${wo}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name`).all().map((t) => t.name);
const spalten = (db, wo, tabelle) => db.prepare(`SELECT name FROM pragma_table_info('${tabelle}', '${wo}') ORDER BY name`).all().map((s) => `"${s.name}"`).join(', ');
const aufbau = (db) => tabellen(db, 'main').map((t) => `${t}: ${spalten(db, 'main', t)}`).join('\n');

// Ersetzt alle Daten in einem Zug: Entweder gilt danach alles aus "quelle" oder alles bleibt, wie es war.
// "quelle" ist der Pfad eines Backups oder ein fertig gelesener Stand (standVon). "danach" laeuft noch in derselben Transaktion.
function ersetzeAlles(db, quelle, danach = () => {}) {
  if (typeof quelle === 'string') formVon(db).haengeAn(quelle); else haengeStandAn(db, quelle);
  try {
    db.transaktion(() => {
      db.exec('PRAGMA defer_foreign_keys = ON');
      const alle = tabellen(db, 'main');
      // Bereits verschickte Erinnerungen bleiben vermerkt, sonst kaemen sie ein zweites Mal.
      const verschickt = alle.filter((t) => t.endsWith('reminders_sent'));
      for (const t of [...GERAETE, ...verschickt]) db.exec(`CREATE TEMP TABLE alt_${t} AS SELECT * FROM main.${t}`);
      db.exec(`CREATE TEMP TABLE alt_meta AS SELECT * FROM main.meta WHERE ${META_BLEIBT};
        CREATE TEMP TABLE alt_members AS SELECT id, username FROM main.members;
        CREATE TEMP TABLE alt_folge AS SELECT name, seq FROM main.sqlite_sequence`);
      for (const t of alle) db.exec(`DELETE FROM main.${t}`);
      const uebernimm = (t, von, zusatz = '', art = 'INSERT') => { const s = spalten(db, 'main', t); db.exec(`${art} INTO main.${t} (${s}) SELECT ${s} FROM ${von} ${zusatz}`); };
      for (const t of alle) if (!GERAETE.includes(t)) uebernimm(t, `quelle.${t}`, t === 'meta' ? `WHERE NOT (${META_BLEIBT})` : '');
      uebernimm('meta', 'temp.alt_meta');
      // Angemeldet bleibt nur, wer im Backup dieselbe Person ist.
      uebernimm('sessions', 'temp.alt_sessions', `WHERE member_id IN (SELECT m.id FROM main.members m JOIN temp.alt_members a ON a.id = m.id AND a.username = m.username WHERE m.password IS NOT NULL)`);
      uebernimm('push_subscriptions', 'temp.alt_push_subscriptions', 'WHERE session_id IN (SELECT id FROM main.sessions)');
      uebernimm('boards', 'temp.alt_boards');
      for (const t of verschickt) {
        const eltern = db.prepare(`SELECT "table" AS t, "from" AS von, coalesce("to", 'id') AS zu FROM pragma_foreign_key_list('${t}', 'main')`).all();
        uebernimm(t, `temp.alt_${t}`, `WHERE ${eltern.map((e) => `"${e.von}" IN (SELECT "${e.zu}" FROM main.${e.t})`).join(' AND ')}`, 'INSERT OR IGNORE');
      }
      // Nummern nie doppelt vergeben, sonst traefe eine noch geoeffnete App den falschen Eintrag.
      db.exec('UPDATE main.sqlite_sequence SET seq = max(seq, coalesce((SELECT a.seq FROM temp.alt_folge a WHERE a.name = main.sqlite_sequence.name), 0))');
      db.exec('INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM temp.alt_folge WHERE name NOT IN (SELECT name FROM main.sqlite_sequence)');
      for (const t of [...GERAETE, ...verschickt, 'meta', 'members', 'folge']) db.exec(`DROP TABLE temp.alt_${t}`);
      danach();
    });
  } finally { db.exec('DETACH DATABASE quelle'); }
}

// Zahlen, nie Titel: Der Vergleich zaehlt auch private Termine anderer.
function vergleiche(db, datei) {
  formVon(db).haengeAn(datei);
  try {
    const zahl = (sql) => db.prepare(sql).get().n;
    const lost = {}; const back = {};
    let changed = 0;
    for (const t of VERGLEICH) {
      lost[t] = zahl(`SELECT count(*) AS n FROM main.${t} WHERE id NOT IN (SELECT id FROM quelle.${t})`);
      back[t] = zahl(`SELECT count(*) AS n FROM quelle.${t} WHERE id NOT IN (SELECT id FROM main.${t})`);
      const s = spalten(db, 'main', t);
      changed += zahl(`SELECT count(*) AS n FROM (SELECT ${s} FROM main.${t} EXCEPT SELECT ${s} FROM quelle.${t}) WHERE id IN (SELECT id FROM quelle.${t})`);
    }
    return { lost, back, changed };
  } finally { db.exec('DETACH DATABASE quelle'); }
}

// "bestaetige(ctx, passwort)" prueft das eigene Passwort und bremst Fehlversuche.
function einspielRouten({ db, home, live, push, backup, bestaetige }) {
  const form = formVon(db);
  const ablage = path.join(home, 'data', 'einspielen');
  const anhaenge = path.join(home, 'data', 'anhaenge');
  const gesichert = path.join(ordnerVon(home), 'anhaenge');
  const weg = (p) => fs.rmSync(p, { recursive: true, force: true });
  const groesse = (p) => { const s = fs.lstatSync(p, { throwIfNoEntry: false }); return s?.isFile() ? s.size : null; };
  weg(ablage);
  // Immer nur eins zugleich. "bereit" ist gesetzt, sobald die Pruefung bestanden ist.
  let vorgang = null;
  let beschaeftigt = false;
  const karten = new Map();

  function neuerVorgang(ctx, quelle) {
    if (beschaeftigt) throw new ApiFehler(409, 'Gerade wird schon ein Backup zurückgespielt.');
    weg(ablage);
    fs.mkdirSync(path.join(ablage, 'anhaenge'), { recursive: true, mode: 0o700 });
    vorgang = { token: crypto.randomBytes(16).toString('hex'), wer: ctx.sitzung.member.id, bis: Date.now() + BEREIT_MS, bereit: null, migriert: false, ...quelle };
    return vorgang;
  }
  function hole(ctx, token) {
    if (!vorgang || vorgang.token !== token || vorgang.wer !== ctx.sitzung.member.id || vorgang.bis < Date.now()) throw new ApiFehler(409, 'Die Auswahl ist abgelaufen. Bitte wähle das Backup noch einmal.');
    if (beschaeftigt) throw new ApiFehler(409, 'Gerade wird schon ein Backup zurückgespielt.');
    return vorgang;
  }
  const bereitDb = path.join(ablage, form.name);
  const vorhanden = (name) => {
    const b = NAME.test(name || '') && lies(home).find((x) => x.name === name);
    if (!b) throw new ApiFehler(404, 'Dieses Backup gibt es nicht mehr.');
    return b;
  };

  // Alles pruefen, bevor irgendetwas veraendert wird. Aeltere Staende bekommen hier schon den heutigen Aufbau.
  function pruefeDb(v) {
    if (v.migriert) return;
    let quelle;
    try {
      quelle = form.oeffne(bereitDb);
      if (quelle.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new ApiFehler(422, 'Dieses Backup ist beschädigt. Bitte wähle ein anderes.');
      const version = quelle.prepare('PRAGMA user_version').get().user_version;
      if (version > MIGRATIONEN.length) throw new ApiFehler(422, 'Dieses Backup stammt aus einer neueren Version der App. Aktualisiere zuerst die App.');
      const fremd = () => new ApiFehler(422, 'Das ist kein Backup der Family App.');
      if (version < 1 || quelle.prepare("SELECT 1 FROM sqlite_master WHERE type NOT IN ('table', 'index') LIMIT 1").get()) throw fremd();
      migriere(quelle);
      if (aufbau(quelle) !== aufbau(db)) throw fremd();
      if (quelle.prepare('PRAGMA foreign_key_check').get()) throw new ApiFehler(422, 'Dieses Backup ist beschädigt. Bitte wähle ein anderes.');
      if (quelle.prepare('SELECT stored, type FROM files').all().some((f) => !NAME.test(f.stored) || !['image/jpeg', 'application/pdf', CHIFFRAT].includes(f.type))) throw fremd();
      if (!quelle.prepare("SELECT 1 FROM members WHERE role = 'admin' AND password IS NOT NULL").get()) throw new ApiFehler(422, 'In diesem Backup kann niemand die Familie verwalten.');
      form.sichere(quelle, bereitDb);
      v.migriert = true;
    } catch (fehler) {
      if (fehler instanceof ApiFehler) throw fehler;
      console.error(`[Einspielen] Pruefung: ${fehler.message}`);
      throw new ApiFehler(422, 'Diese Datei lässt sich nicht lesen. Ist es ein vollständiges Backup?');
    } finally { quelle?.close(); }
  }
  const lesend = (arbeit) => { const q = form.oeffne(bereitDb, { readOnly: true }); try { return arbeit(q); } finally { q.close(); } };
  const dateienVon = () => lesend((q) => q.prepare('SELECT stored, size FROM files').all());
  // Wo die Datei schon liegt. Der Name ist zufaellig, gleicher Name und gleiche Groesse heisst gleiche Datei.
  const woLiegt = (f) => [anhaenge, path.join(ablage, 'anhaenge'), gesichert].map((o) => path.join(o, f.stored)).find((p) => groesse(p) === f.size + form.mehr) || null;

  function vorschau(v, ctx) {
    pruefeDb(v);
    const missing = dateienVon().filter((f) => !woLiegt(f)).map((f) => f.stored);
    const ich = ctx.sitzung.member;
    const konto = lesend((q) => q.prepare('SELECT role FROM members WHERE id = ? AND username = ?').get(ich.id, ich.username));
    v.bereit = { missing: missing.length };
    return { token: v.token, createdAt: v.erstellt, missing, account: !konto ? 'missing' : konto.role === 'admin' ? 'ok' : 'member', safe: lesend((q) => Boolean(q.prepare('SELECT 1 FROM safe').get())), ...vergleiche(db, bereitDb) };
  }

  const zeitname = (ms, mitUhr) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short', ...(mitUhr && { timeStyle: 'short' }) }).format(ms).replace(' ', '-').replace(':', '');
  const wurzelVon = (b, lesbar) => `family-app-${lesbar ? 'lesbar' : 'backup'}-${zeitname(b.erstellt, true)}`;
  const WURZEL_ICH = 'family-app-meine-daten';
  const heute = () => zeitname(Date.now());

  // Eine Kennung gilt einmal, fuenf Minuten und nur fuer diese Person.
  function neueKarte(karte) {
    for (const [k, x] of karten) if (x.bis < Date.now()) karten.delete(k);
    const token = crypto.randomBytes(24).toString('hex');
    karten.set(token, { ...karte, bis: Date.now() + LADEN_MS });
    return token;
  }
  function nimmKarte(ctx, passt) {
    const token = ctx.query.get('token');
    const karte = karten.get(token);
    if (!karte || !passt(karte) || karte.wer !== ctx.sitzung.member.id || karte.bis < Date.now()) throw new ApiFehler(409, 'Der Download ist abgelaufen. Bitte starte ihn noch einmal.');
    karten.delete(token);
    return karte;
  }
  const strom = (dateien, wurzel) => ({ strom: { teile: zipTeile(dateien), laenge: laengeVon(dateien), typ: 'application/zip', name: `${wurzel}.zip` } });
  const anhangAus = (ordner) => ({
    da: (f) => NAME.test(f.stored) && groesse(path.join(ordner, f.stored)) === f.size + form.mehr,
    async hole(f) { const roh = await fs.promises.readFile(path.join(ordner, f.stored)); return db.tresor ? db.tresor.entschluessle(roh, `anhang:${f.stored}`) : roh; },
  });
  // Das Backup wird im Arbeitsspeicher gelesen und dort auf den heutigen Aufbau gebracht.
  function lesbaresBackup(b, wurzel) {
    const datei = path.join(ordnerVon(home), b.name, form.name);
    let q;
    try {
      q = db.tresor ? form.oeffne(datei) : oeffneSqlite(fs.readFileSync(datei));
      migriere(q);
      return strom(baueExport({ db: q, wurzel, erstellt: Date.now(), stand: b.erstellt, ...anhangAus(gesichert) }), wurzel);
    } catch (fehler) {
      if (fehler instanceof ApiFehler) throw fehler;
      console.error(`[Export] ${fehler.message}`);
      throw new ApiFehler(422, 'Dieses Backup ist beschädigt. Bitte wähle ein anderes.');
    } finally { q?.close(); }
  }

  return {
    'POST /api/backup/check': { admin: true, async lauf(ctx) {
      const { name, token } = ctx.daten;
      if (token !== undefined) return { preview: vorschau(hole(ctx, token), ctx) };
      const b = vorhanden(name);
      const v = neuerVorgang(ctx, { erstellt: b.erstellt, name });
      try { await fs.promises.copyFile(path.join(ordnerVon(home), name, form.name), bereitDb); } catch { throw new ApiFehler(422, 'Dieses Backup ist unvollständig. Bitte wähle ein anderes.'); }
      return { preview: vorschau(v, ctx) };
    } },

    // Ein Backup von einem Geraet, in Stuecken: Reines NGINX laesst hoechstens 1 MB je Anfrage durch.
    'POST /api/backup/upload': { admin: true, lauf(ctx) {
      const erstellt = Number(ctx.daten.createdAt);
      return { token: neuerVorgang(ctx, { erstellt: Number.isSafeInteger(erstellt) && erstellt > 0 && erstellt < 8e15 ? erstellt : null, name: null }).token };
    } },
    'POST /api/backup/upload/part': { admin: true, datei: true, async lauf(ctx) {
      const k = ctx.req.headers;
      const v = hole(ctx, k['x-token']);
      const datei = String(k['x-datei'] || '');
      const istDb = ['family.db', 'stand.bin'].includes(datei); // passt die Art nicht, sagt es die Pruefung
      if (v.name !== null || (istDb ? v.migriert : !NAME.test(datei))) throw new ApiFehler(400, 'Ungültige Daten.');
      if (!/^application\/octet-stream\b/.test(k['content-type'] || '')) throw new ApiFehler(415, 'Ungültige Daten.');
      const teile = [];
      let laenge = 0;
      for await (const teil of ctx.req) {
        laenge += teil.length;
        if (laenge > STUECK) throw new ApiFehler(413, 'Anfrage zu groß.');
        teile.push(teil);
      }
      // Waehrend des Lesens kann sich etwas geaendert haben.
      hole(ctx, k['x-token']);
      const ziel = istDb ? bereitDb : path.join(ablage, 'anhaenge', datei);
      const ab = Number(k['x-position']);
      if (ab !== 0 && ab !== groesse(ziel)) throw new ApiFehler(409, 'Beim Hochladen fehlt ein Stück. Bitte versuche es noch einmal.');
      if (ab + laenge > (istDb ? DB_MAX : ANHANG_MAX)) throw new ApiFehler(413, 'Diese Datei ist zu groß.');
      fs.writeFileSync(ziel, Buffer.concat(teile), { flag: ab === 0 ? 'w' : 'a', mode: 0o600 });
      v.bis = Date.now() + BEREIT_MS;
      return {};
    } },

    'POST /api/backup/cancel': { admin: true, lauf(ctx) {
      if (vorgang && !beschaeftigt && vorgang.token === ctx.daten.token) { weg(ablage); vorgang = null; }
      return {};
    } },

    'POST /api/backup/restore': { admin: true, async lauf(ctx) {
      await bestaetige(ctx, ctx.daten.password);
      const v = hole(ctx, ctx.daten.token);
      if (!v.bereit) throw new ApiFehler(409, 'Das Backup ist noch nicht geprüft.');
      beschaeftigt = true;
      const neue = [];
      try {
        // Zuerst die Anhaenge: Das Sichern danach darf nicht mehr gebrauchte aus backup/ entfernen.
        for (const f of dateienVon()) {
          const da = woLiegt(f);
          const ziel = path.join(anhaenge, f.stored);
          if (!da || da === ziel) continue;
          await fs.promises.copyFile(da, `${ziel}.neu`);
          fs.renameSync(`${ziel}.neu`, ziel);
          neue.push(ziel);
        }
        try { await backup.sichere(VOR_WIEDERHERSTELLUNG); } catch { throw new ApiFehler(500, 'Die Sicherung vorher hat nicht geklappt. Es wurde nichts geändert.'); }
        ersetzeAlles(db, bereitDb);
      } catch (fehler) {
        for (const p of neue) try { weg(p); } catch { /* stoert nicht */ }
        if (fehler instanceof ApiFehler) throw fehler;
        console.error(`[Einspielen] fehlgeschlagen: ${fehler.message}`);
        throw new ApiFehler(500, 'Das Zurückspielen hat nicht geklappt. Es wurde nichts geändert.');
      } finally { beschaeftigt = false; }
      const stand = v.erstellt ? new Date(v.erstellt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'unbekannt';
      const wer = ctx.sitzung.member;
      console.log(`[Einspielen] Backup vom ${stand} zurueckgespielt von Person ${wer.id}`);
      vorgang = null;
      try { weg(ablage); } catch (fehler) { console.error(`[Einspielen] Ablage bleibt liegen: ${fehler.code}`); }
      for (const b of ALLES) live.melde(b);
      for (const { id } of db.prepare("SELECT id FROM members WHERE role = 'admin' AND id <> ?").all(wer.id)) {
        push.anPerson(id, { title: 'Backup zurückgespielt', body: `${wer.name} hat die App auf den Stand vom ${stand} zurückgesetzt. Sieben Tage lang lässt sich das unter „Verwaltung“, „Backup“ rückgängig machen.`, pfad: '/?ansicht=verwaltung' });
      }
      return { signedIn: Boolean(db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(ctx.sitzung.sessionId)) };
    } },

    // Das Passwort geht als POST und steht so in keiner Adresse. Dafuer gibt es eine Kennung, die einmal und fuenf Minuten gilt.
    // "readable": lesbare Fassung statt der Datei zum Zurueckspielen.
    'POST /api/backup/download': { admin: true, async lauf(ctx) {
      const lesbar = ctx.daten.readable === true;
      await bestaetige(ctx, ctx.daten.password);
      const b = vorhanden(ctx.daten.name);
      const token = neueKarte({ name: b.name, lesbar, wer: ctx.sitzung.member.id });
      return { token, file: `${wurzelVon(b, lesbar)}.zip` };
    } },
    'GET /api/backup/file': { admin: true, lauf(ctx) {
      const karte = nimmKarte(ctx, (k) => k.name);
      const b = vorhanden(karte.name);
      const wurzel = wurzelVon(b, karte.lesbar);
      console.log(`[Backup] ${b.name} ${karte.lesbar ? 'lesbar ' : ''}heruntergeladen von Person ${ctx.sitzung.member.id}`);
      if (karte.lesbar) return lesbaresBackup(b, wurzel);
      const datei = (voll, name) => ({ name: `${wurzel}/${name}`, groesse: groesse(voll), zeit: b.erstellt, lies: () => fs.promises.readFile(voll) });
      // Gleicher Aufbau wie backup/, damit sich der Ordner auch auf dem Server verwenden laesst.
      const dateien = [...['inhalt.json', form.name, ...form.weitere, 'config.json'].map((n) => datei(path.join(ordnerVon(home), b.name, n), `${b.name}/${n}`)),
        ...b.anhaenge.filter((n) => NAME.test(n)).map((n) => datei(path.join(gesichert, n), `anhaenge/${n}`))].filter((d) => d.groesse !== null);
      return strom(dateien, wurzel);
    } },

    // "Meine Daten": jede Person fuer sich, aus dem laufenden Stand.
    'POST /api/me/export': { async lauf(ctx) {
      await bestaetige(ctx, ctx.daten.password);
      return { token: neueKarte({ wer: ctx.sitzung.member.id }), file: `${WURZEL_ICH}-${heute()}.zip` };
    } },
    'GET /api/me/export/file': { lauf(ctx) {
      nimmKarte(ctx, (k) => !k.name);
      const ich = ctx.sitzung.member;
      const jetzt = Date.now();
      const wurzel = `${WURZEL_ICH}-${heute()}`;
      console.log(`[Export] eigene Daten geladen von Person ${ich.id}`);
      return strom(baueExport({ db, person: ich, wurzel, erstellt: jetzt, stand: jetzt, ...anhangAus(anhaenge) }), wurzel);
    } },
  };
}

module.exports = { einspielRouten, ersetzeAlles, aufbau, VERGLEICH };
