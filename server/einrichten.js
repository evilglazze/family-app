'use strict';
// Eine neue, leere Instanz aus einem Backup einrichten, statt ein erstes Konto anzulegen. Nimmt unverschluesselte und
// verschluesselte Backups. Alles bleibt im Arbeitsspeicher, bis es feststeht. Anhaenge schreibt der Server so, wie die
// Instanz sie auch sonst ablegt, bei verschluesselten also nie im Klartext.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ApiFehler } = require('./pruefe.js');
const { MIGRATIONEN, migriere } = require('./db.js');
const { hashPasswort, pruefePasswort, neueSitzung } = require('./auth.js');
const { CHIFFRAT } = require('./safe.js');
const { aufbau, ersetzeAlles, VERGLEICH } = require('./einspielen.js');
const { oeffneSqlite, istSqlite } = require('./sqlitelesen.js');
const { liesKopf, oeffneStand, imSpeicher, standVon, mitPasswort, mitNotfallcode, entschluessle, MEHR } = require('./tresor.js');

const STUECK = 1024 * 1024;
const DB_MAX = 200 * 1024 * 1024; // liegt ganz im Arbeitsspeicher
const PAKET_MAX = 1024 * 1024;
const BEREIT_MS = 60 * 60 * 1000;
const NAME = /^[\w-]{1,64}$/;
const DATENBANK = ['family.db', 'stand.bin'];

// "pruefeCode(ctx, code)" bremst, prueft den Einrichtungscode und dass die Instanz noch leer ist.
function einrichtRouten({ db, home, live, bremse, pruefeCode, istLeer, pruefePasswortWunsch, wickle, merkeOffen, oeffentlich }) {
  const ablage = path.join(home, 'data', 'einrichten');
  const anhaenge = path.join(home, 'data', 'anhaenge');
  const weg = (p) => fs.rmSync(p, { recursive: true, force: true });
  weg(ablage);
  let v = null; // immer nur eins zugleich
  let beschaeftigt = false;

  const verwirf = () => { try { v?.quelle?.close(); } catch { /* schon zu */ } v = null; weg(ablage); };
  function hole(token) {
    if (!istLeer()) { verwirf(); throw new ApiFehler(409, 'Die App ist schon eingerichtet.'); }
    if (!v || v.token !== token || v.bis < Date.now()) throw new ApiFehler(409, 'Die Auswahl ist abgelaufen. Bitte wähle das Backup noch einmal.');
    if (beschaeftigt) throw new ApiFehler(409, 'Einen Moment, das Backup wird gerade verarbeitet.');
    return v;
  }
  async function alleine(arbeit) { beschaeftigt = true; try { return await arbeit(); } finally { beschaeftigt = false; } }

  // Verschluesseltes braucht zuerst den Schluessel, den das Passwort oder der Notfallcode von damals freigibt.
  async function entsperre(vorgang, d) {
    const roh = Buffer.concat(vorgang.db);
    const unlesbar = () => new ApiFehler(422, 'Diese Datei lässt sich nicht lesen. Ist es ein vollständiges Backup?');
    if (istSqlite(roh)) {
      if (d.recoveryCode !== undefined) throw new ApiFehler(400, 'Dieses Backup ist nicht verschlüsselt und hat keinen Notfallcode. Benutze ein Passwort von damals.');
      try { return { q: oeffneSqlite(roh), schluessel: null }; } catch (fehler) { console.error(`[Einrichten] ${fehler.cause?.message || fehler.message}`); throw unlesbar(); }
    }
    if (!liesKopf(roh)) throw new ApiFehler(422, 'Das ist kein Backup der Family App.');
    let paket;
    try {
      paket = JSON.parse(Buffer.concat(vorgang.paket).toString('utf8'));
      if (!Array.isArray(paket.passwoerter) || paket.passwoerter.length > 100 || !paket.passwoerter.every((e) => typeof e?.salt === 'string' && typeof e.data === 'string')) throw new Error();
    } catch { throw new ApiFehler(422, 'In diesem Backup fehlt die Datei schluessel.json. Ohne sie lässt es sich nicht öffnen.'); }
    const schluessel = d.recoveryCode !== undefined ? mitNotfallcode(paket, d.recoveryCode) : await mitPasswort(paket, String(d.password || '').slice(0, 200));
    if (!schluessel) throw new ApiFehler(403, d.recoveryCode !== undefined ? 'Der Notfallcode stimmt nicht. Es gilt der Code aus der Zeit des Backups.' : 'Benutzername oder Passwort stimmt nicht. Es gelten die aus der Zeit des Backups.');
    try {
      const stand = oeffneStand(roh, schluessel);
      if (stand.version > MIGRATIONEN.length) throw zuNeu();
      return { q: imSpeicher(stand), schluessel };
    } catch (fehler) { if (fehler instanceof ApiFehler) throw fehler; throw unlesbar(); }
  }
  const zuNeu = () => new ApiFehler(422, 'Dieses Backup stammt aus einer neueren Version der App. Diese Instanz muss zuerst aktualisiert werden.');

  function pruefeInhalt(q) {
    const fremd = () => new ApiFehler(422, 'Das ist kein Backup der Family App.');
    const { user_version: version } = q.prepare('PRAGMA user_version').get();
    if (version > MIGRATIONEN.length) throw zuNeu();
    if (version < 1 || q.prepare("SELECT 1 FROM sqlite_master WHERE type NOT IN ('table', 'index') LIMIT 1").get()) throw fremd();
    try { migriere(q); } catch (fehler) { console.error(`[Einrichten] ${fehler.message}`); throw fremd(); }
    if (aufbau(q) !== aufbau(db)) throw fremd();
    if (q.prepare('PRAGMA foreign_key_check').get()) throw new ApiFehler(422, 'Dieses Backup ist beschädigt. Bitte wähle ein anderes.');
    if (q.prepare('SELECT stored, type, size FROM files').all().some((f) => !NAME.test(f.stored) || !['image/jpeg', 'application/pdf', CHIFFRAT].includes(f.type) || !Number.isSafeInteger(f.size) || f.size < 0 || f.size > 15 * STUECK + 28)) throw fremd();
    if (!q.prepare("SELECT 1 FROM members WHERE role = 'admin' AND password IS NOT NULL").get()) throw new ApiFehler(422, 'In diesem Backup kann niemand die Familie verwalten.');
  }

  const fehlende = (vorgang) => vorgang.quelle.prepare('SELECT stored FROM files').all().map((f) => f.stored).filter((n) => !vorgang.da.has(n));
  function vorschau(vorgang) {
    const zahl = (t) => vorgang.quelle.prepare(`SELECT count(*) AS n FROM ${t}`).get().n;
    return { counts: Object.fromEntries(VERGLEICH.map((t) => [t, zahl(t)])), members: vorgang.quelle.prepare('SELECT name FROM members ORDER BY id').all().map((m) => m.name), createdAt: vorgang.erstellt, encrypted: Boolean(vorgang.schluessel), missing: fehlende(vorgang), safe: zahl('safe') > 0 };
  }

  async function liesStueck(req) {
    const teile = [];
    let laenge = 0;
    for await (const teil of req) {
      laenge += teil.length;
      if (laenge > STUECK) throw new ApiFehler(413, 'Anfrage zu groß.');
      teile.push(teil);
    }
    return Buffer.concat(teile);
  }
  // Nimmt eine fertig empfangene Datei an und legt sie so ab, wie diese Instanz Anhaenge speichert.
  function legeAnhangAb(vorgang, f, roh) {
    let inhalt = roh;
    if (vorgang.schluessel) try { inhalt = entschluessle(vorgang.schluessel, roh, `anhang:${f.stored}`); } catch { inhalt = Buffer.alloc(0); }
    if (inhalt.length !== f.size) throw new ApiFehler(422, 'Ein Anhang in diesem Backup ist beschädigt.');
    fs.mkdirSync(ablage, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(ablage, f.stored), db.tresor ? db.tresor.verschluessle(inhalt, `anhang:${f.stored}`) : inhalt, { mode: 0o600 });
    vorgang.da.add(f.stored);
  }

  return {
    'POST /api/setup/backup': { offen: true, lauf(ctx) {
      pruefeCode(ctx, ctx.daten.code);
      if (beschaeftigt) throw new ApiFehler(409, 'Gerade wird schon ein Backup verarbeitet.');
      verwirf();
      const erstellt = Number(ctx.daten.createdAt);
      v = { token: crypto.randomBytes(16).toString('hex'), bis: Date.now() + BEREIT_MS, erstellt: Number.isSafeInteger(erstellt) && erstellt > 0 && erstellt < 8e15 ? erstellt : null, db: [], paket: [], da: new Set(), quelle: null, schluessel: null, wer: null, offen: null };
      return { token: v.token };
    } },

    // In Stuecken, weil reines NGINX hoechstens 1 MB je Anfrage durchlaesst.
    'POST /api/setup/backup/part': { offen: true, datei: true, async lauf(ctx) {
      const k = ctx.req.headers;
      hole(k['x-token']);
      if (!/^application\/octet-stream\b/.test(k['content-type'] || '')) throw new ApiFehler(415, 'Ungültige Daten.');
      const stueck = await liesStueck(ctx.req);
      const vorgang = hole(k['x-token']); // waehrend des Lesens kann sich etwas geaendert haben
      const datei = String(k['x-datei'] || '');
      const ab = Number(k['x-position']);
      const haenge = (liste, max) => {
        if (ab === 0) liste.length = 0;
        const bisher = liste.reduce((s, t) => s + t.length, 0);
        if (ab !== bisher) throw new ApiFehler(409, 'Beim Hochladen fehlt ein Stück. Bitte versuche es noch einmal.');
        if (bisher + stueck.length > max) throw new ApiFehler(413, 'Diese Datei ist zu groß.');
        liste.push(stueck);
        return bisher + stueck.length;
      };
      if (DATENBANK.includes(datei) && !vorgang.quelle) haenge(vorgang.db, DB_MAX);
      else if (datei === 'schluessel.json' && !vorgang.quelle) haenge(vorgang.paket, PAKET_MAX);
      else {
        // Anhaenge erst, wenn feststeht, welche dazugehoeren.
        const f = vorgang.quelle && NAME.test(datei) && vorgang.quelle.prepare('SELECT stored, size FROM files WHERE stored = ?').get(datei);
        if (!f) throw new ApiFehler(400, 'Ungültige Daten.');
        if (ab === 0) vorgang.offen = { name: datei, teile: [] };
        if (vorgang.offen?.name !== datei) throw new ApiFehler(409, 'Beim Hochladen fehlt ein Stück. Bitte versuche es noch einmal.');
        const soll = f.size + (vorgang.schluessel ? MEHR : 0);
        if (haenge(vorgang.offen.teile, soll) === soll) { const roh = Buffer.concat(vorgang.offen.teile); vorgang.offen = null; legeAnhangAb(vorgang, f, roh); }
      }
      vorgang.bis = Date.now() + BEREIT_MS;
      return {};
    } },

    // Anmelden mit einem Konto aus dem Backup oder mit dem Notfallcode. Erst danach nennt die App, was darin steckt.
    'POST /api/setup/backup/open': { offen: true, async lauf(ctx) {
      const d = ctx.daten;
      const vorgang = hole(d.token);
      if (!bremse.versuch(`einrichten|${ctx.ip}`, 20) || !bremse.versuch('einrichten|alle', 100)) throw new ApiFehler(429, 'Zu viele Versuche. Bitte in 15 Minuten noch einmal probieren.');
      if (!vorgang.db.length) throw new ApiFehler(409, 'Das Backup ist noch nicht vollständig hochgeladen.');
      return alleine(async () => {
        const { q, schluessel } = await entsperre(vorgang, d);
        try {
          pruefeInhalt(q);
          const verwalter = "role = 'admin' AND password IS NOT NULL";
          let wer;
          let passwort;
          if (d.recoveryCode !== undefined) {
            const konten = q.prepare(`SELECT id, name, username FROM members WHERE ${verwalter} ORDER BY id`).all();
            if (d.id === undefined) { q.close(); return { members: konten.map((k) => ({ ...k })) }; }
            wer = konten.find((k) => k.id === d.id);
            if (!wer) throw new ApiFehler(404, 'Dieses Konto gibt es in dem Backup nicht.');
            passwort = pruefePasswortWunsch(d.password);
          } else {
            passwort = String(d.password || '').slice(0, 200);
            const m = q.prepare('SELECT * FROM members WHERE username = ?').get(String(d.username || '').trim().toLowerCase().slice(0, 64));
            if (!await pruefePasswort(passwort, m?.password)) throw new ApiFehler(403, 'Benutzername oder Passwort stimmt nicht. Es gelten die aus der Zeit des Backups.');
            if (m.role !== 'admin') throw new ApiFehler(403, 'Dieses Konto verwaltet die Familie nicht. Einrichten kann die App nur, wer das darf.');
            wer = m;
          }
          vorgang.quelle?.close();
          Object.assign(vorgang, { quelle: q, schluessel, db: [], paket: [], wer: { id: wer.id, passwort, neu: d.recoveryCode !== undefined } });
          return { preview: vorschau(vorgang) };
        } catch (fehler) { q.close(); throw fehler; }
      });
    } },

    'POST /api/setup/backup/finish': { offen: true, async lauf(ctx) {
      const vorgang = hole(ctx.daten.token);
      if (!vorgang.quelle) throw new ApiFehler(409, 'Das Backup ist noch nicht geprüft.');
      return alleine(async () => {
        const { id, passwort, neu } = vorgang.wer;
        const hash = neu ? await hashPasswort(passwort) : null;
        const wrap = await wickle(passwort);
        const fehlt = fehlende(vorgang).length;
        const gelegt = [];
        try {
          fs.mkdirSync(anhaenge, { recursive: true, mode: 0o700 });
          for (const n of vorgang.da) { fs.renameSync(path.join(ablage, n), path.join(anhaenge, n)); gelegt.push(n); }
          if (!istLeer()) throw new Error('inzwischen eingerichtet');
          ersetzeAlles(db, standVon(vorgang.quelle), () => {
            // Die verpackten Schluessel aus dem Backup gehoeren zur alten Instanz. Die anderen bekommen ihren beim naechsten Anmelden.
            db.prepare('UPDATE members SET key_wrap = NULL').run();
            db.prepare('UPDATE members SET key_wrap = ? WHERE id = ?').run(wrap, id);
            if (neu) { db.prepare('UPDATE members SET password = ? WHERE id = ?').run(hash, id); db.prepare('DELETE FROM passkeys WHERE member_id = ?').run(id); }
          });
        } catch (fehler) {
          for (const n of gelegt) try { fs.renameSync(path.join(anhaenge, n), path.join(ablage, n)); } catch { weg(path.join(anhaenge, n)); vorgang.da.delete(n); }
          console.error(`[Einrichten] fehlgeschlagen: ${fehler.message}`);
          throw new ApiFehler(500, 'Das Einrichten hat nicht geklappt. Es wurde nichts übernommen.');
        }
        ctx.setCookie(neueSitzung(db, id));
        if (db.tresor) merkeOffen();
        console.log(`[Einrichten] aus einem Backup von Person ${id}`);
        const me = oeffentlich(db.prepare('SELECT * FROM members WHERE id = ?').get(id));
        verwirf();
        live.melde('members');
        // Erst mit dem Notfallcode beginnt bei verschluesselten Instanzen das Speichern auf der Platte.
        return { me, missing: fehlt, ...(db.tresor && { recoveryCode: db.tresor.neuerNotfallcode() }) };
      });
    } },
    'POST /api/setup/backup/cancel': { offen: true, lauf(ctx) {
      if (v && !beschaeftigt && v.token === ctx.daten.token) verwirf();
      return {};
    } },
  };
}

module.exports = { einrichtRouten };
