'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { ApiFehler } = require('./pruefe.js');
const { formVon } = require('./sicherform.js');
const { plusTage, ortszeit } = require('./zeit.js');
const { wochentag } = require('./wiederholung.js');

const UHRZEIT = '03:00';
const NAECHTE = 3;
const TAKT_MS = 10 * 60 * 1000;
const NOCHMAL_MS = 3600 * 1000;
const WARNEN_MS = 47 * 3600 * 1000;
const WARNUNG_WIEDERHOLEN_MS = 7 * 24 * 3600 * 1000;
const NACHT = /^\d{4}-\d\d-\d\d$/;
const VON_HAND = 'manuell';
// Entsteht vor dem Aufraeumen und verfaellt, damit Geloeschtes nicht ewig liegen bleibt.
const VOR_AUFRAEUMEN = 'vor-aufraeumen';
// Der Stand direkt vor dem letzten Zurueckspielen, damit es sich rueckgaengig machen laesst.
const VOR_WIEDERHERSTELLUNG = 'vor-wiederherstellung';
const VERFAELLT = [VOR_AUFRAEUMEN, VOR_WIEDERHERSTELLUNG];
const VERFALL_MS = 7 * 24 * 3600 * 1000;
const NAS_TEXTE = {
  anmeldung: 'Das NAS lehnt Benutzer oder Passwort ab. Trage den Zugang in der Verwaltung der Instanzen neu ein oder führe auf dem Server „nas-einrichten-windows.cmd“ noch einmal aus.',
  ordner: 'Der Ordner auf dem NAS ist nicht mehr da.',
  rechte: 'Der Benutzer darf auf dem NAS nicht mehr schreiben.',
  platz: 'Auf dem NAS ist kein Speicherplatz mehr frei.',
  pruefung: 'Eine Kopie auf dem NAS wich vom Original ab. In der nächsten Nacht folgt ein neuer Versuch.',
  quelle: 'Das Backup auf dem Server ist unvollständig und wurde nicht kopiert.',
  windows: 'Windows konnte sich nicht am NAS anmelden. Führe auf dem Server „nas-einrichten-windows.cmd“ noch einmal aus.',
  verbindung: 'Das NAS war nicht erreichbar.',
};
const istBackup = (n) => NACHT.test(n) || n === VON_HAND || VERFAELLT.includes(n);

// Aufbau: backup/JJJJ-MM-TT/ enthaelt family.db, config.json und inhalt.json.
// Bei verschluesselten Instanzen stand.bin und schluessel.json statt family.db.
// Anhaenge aendern sich nie und liegen fuer alle Backups gemeinsam in backup/anhaenge.
const ordnerVon = (home) => path.join(home, 'backup');

function lies(home) {
  let namen = [];
  try { namen = fs.readdirSync(ordnerVon(home)); } catch { /* noch keins */ }
  return namen.filter(istBackup).flatMap((name) => {
    try { return [{ name, ...JSON.parse(fs.readFileSync(path.join(ordnerVon(home), name, 'inhalt.json'), 'utf8')) }]; } catch { return []; }
  }).sort((a, b) => b.erstellt - a.erstellt);
}

// Behalten werden die letzten drei Naechte und die juengste Nacht von Sonntag auf Montag.
function ueberzaehlig(naechte) {
  const neueste = [...naechte].sort().reverse();
  const bleibt = new Set([...neueste.slice(0, NAECHTE), neueste.find((n) => wochentag(n) === 1)]);
  return neueste.filter((n) => !bleibt.has(n));
}

// Die letzte Nacht, deren Backup schon da sein muesste.
function faelligeNacht(jetzt) {
  const { tag, uhrzeit } = ortszeit(jetzt);
  return uhrzeit >= UHRZEIT ? tag : plusTage(tag, -1);
}

function neuesBackup({ db, home, live, push, system = process.platform }) {
  const ordner = ordnerVon(home);
  const form = formVon(db);
  const merke = (k) => db.prepare('SELECT wert FROM meta WHERE schluessel = ?').get(k)?.wert ?? null;
  const setze = (k, wert) => (wert === null ? db.prepare('DELETE FROM meta WHERE schluessel = ?').run(k)
    : db.prepare('INSERT INTO meta (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert').run(k, String(wert)));
  const weg = (p) => fs.rmSync(p, { recursive: true, force: true });
  let laufend = null;
  let letzterVersuch = 0;
  let uhr;

  async function schreibe(name) {
    const ziel = path.join(ordner, name);
    const neu = `${ziel}.neu`;
    const alt = `${ziel}.alt`;
    const anhaenge = path.join(ordner, 'anhaenge');
    fs.mkdirSync(anhaenge, { recursive: true, mode: 0o700 });
    weg(neu);
    fs.mkdirSync(neu, { mode: 0o700 });

    // Ein in sich stimmiger Stand, auch waehrend die App laeuft.
    const kopie = path.join(neu, form.name);
    form.schreibe(kopie);
    const pruefling = form.oeffne(kopie, { readOnly: true });
    let dateien;
    try {
      if (pruefling.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Kopie der Datenbank ist beschaedigt');
      dateien = pruefling.prepare('SELECT stored, size FROM files').all();
    } finally { pruefling.close(); }
    for (const d of form.weitere) fs.copyFileSync(path.join(home, 'data', d), path.join(neu, d));
    if (fs.existsSync(path.join(home, 'config.json'))) fs.copyFileSync(path.join(home, 'config.json'), path.join(neu, 'config.json'));

    const gesichert = [];
    for (const f of dateien) {
      const hier = path.join(anhaenge, f.stored);
      if (fs.statSync(hier, { throwIfNoEntry: false })?.size !== f.size + form.mehr) {
        try {
          await fs.promises.copyFile(path.join(home, 'data', 'anhaenge', f.stored), `${hier}.neu`);
          fs.renameSync(`${hier}.neu`, hier);
        } catch (fehler) {
          if (fehler.code !== 'ENOENT') throw fehler;
          console.error(`[Backup] Anhang fehlt und wurde uebersprungen: ${f.stored}`);
          continue;
        }
      }
      gesichert.push(f);
    }
    const inhalt = { erstellt: Date.now(), groesse: fs.statSync(kopie).size + gesichert.reduce((s, f) => s + f.size, 0), anhaenge: gesichert.map((f) => f.stored), ...(db.tresor && { verschluesselt: true }) };
    fs.writeFileSync(path.join(neu, 'inhalt.json'), JSON.stringify(inhalt));

    // Erst jetzt ersetzt das neue Backup ein gleichnamiges altes.
    weg(alt);
    if (fs.existsSync(ziel)) fs.renameSync(ziel, alt);
    fs.renameSync(neu, ziel);
    weg(alt);
  }

  function raeumeAuf() {
    const da = fs.readdirSync(ordner);
    for (const n of ueberzaehlig(da.filter((x) => NACHT.test(x)))) weg(path.join(ordner, n));
    for (const b of lies(home)) if (VERFAELLT.includes(b.name) && Date.now() - b.erstellt > VERFALL_MS) weg(path.join(ordner, b.name));
    const alle = lies(home);
    // Ist ein Backup unlesbar, bleibt lieber ein Anhang zu viel liegen.
    if (alle.length !== fs.readdirSync(ordner).filter(istBackup).length) return;
    const gebraucht = new Set(alle.flatMap((b) => b.anhaenge));
    for (const d of fs.readdirSync(path.join(ordner, 'anhaenge'))) if (!gebraucht.has(d)) weg(path.join(ordner, 'anhaenge', d));
  }

  async function sichere(name) {
    while (laufend) await laufend.catch(() => {});
    laufend = (async () => {
      letzterVersuch = Date.now();
      try {
        await schreibe(name);
        raeumeAuf();
        for (const k of ['backup_fehler_seit', 'backup_grund', 'backup_gewarnt']) setze(k, null);
        console.log(`[Backup] ${name} erstellt`);
      } catch (fehler) {
        if (!merke('backup_fehler_seit')) setze('backup_fehler_seit', Date.now());
        setze('backup_grund', ['EPERM', 'EACCES'].includes(fehler.code) || /unable to open/.test(fehler.message) ? 'rechte' : fehler.code === 'ENOSPC' || /full/.test(fehler.message) ? 'platz' : 'sonst');
        console.error(`[Backup] ${name} fehlgeschlagen: ${fehler.message}`);
        throw fehler;
      } finally { live.melde('backup'); }
    })();
    try { await laufend; } finally { laufend = null; }
  }

  function warne(jetzt) {
    const seit = Number(merke('backup_fehler_seit'));
    if (!seit || jetzt - seit < WARNEN_MS || jetzt - Number(merke('backup_gewarnt')) < WARNUNG_WIEDERHOLEN_MS) return;
    setze('backup_gewarnt', jetzt);
    for (const { id } of db.prepare("SELECT id FROM members WHERE role = 'admin'").all()) {
      push.anPerson(id, { title: 'Backup klappt nicht', body: 'Seit zwei Tagen gibt es kein neues Backup. Sieh in der Verwaltung nach.', pfad: '/?ansicht=verwaltung' });
    }
  }

  // Die Kopie aufs NAS macht eine eigene Windows-Aufgabe (werkzeuge/nas-kopie.js). Die App liest nur deren Ergebnis.
  function nas(jetzt) {
    let s;
    try { s = JSON.parse(fs.readFileSync(path.join(home, 'steuerung', 'nas.json'), 'utf8')); } catch { return system === 'win32' ? { active: false } : null; }
    const zahl = (x) => (Number.isFinite(x) ? x : null);
    const erfolg = zahl(s.erfolg);
    const alt = jetzt - (erfolg ?? zahl(s.eingerichtet) ?? 0) >= WARNEN_MS;
    const problem = s.fehler ? NAS_TEXTE[s.fehler] || NAS_TEXTE.verbindung : alt ? 'Die Kopie aufs NAS ist seit zwei Tagen nicht gelaufen.' : null;
    return { active: true, copiedAt: erfolg, count: zahl(s.anzahl) ?? 0, problem, overdue: alt };
  }

  function warneNas(jetzt) {
    const n = nas(jetzt);
    if (!n?.active || !n.overdue) return void (merke('nas_gewarnt') && setze('nas_gewarnt', null));
    if (jetzt - Number(merke('nas_gewarnt')) < WARNUNG_WIEDERHOLEN_MS) return;
    setze('nas_gewarnt', jetzt);
    for (const { id } of db.prepare("SELECT id FROM members WHERE role = 'admin'").all()) {
      push.anPerson(id, { title: 'Kopie aufs NAS klappt nicht', body: 'Seit zwei Tagen kam kein Backup auf dem NAS an. Sieh in der Verwaltung nach.', pfad: '/?ansicht=verwaltung' });
    }
  }

  async function takt(jetzt = Date.now()) {
    // Vor der Einrichtung einer verschluesselten Instanz gibt es noch nichts zu sichern.
    if (db.tresor && !db.tresor.aktiv) return;
    const nacht = faelligeNacht(jetzt);
    if (!lies(home).some((b) => b.name === nacht) && !laufend && jetzt - letzterVersuch >= NOCHMAL_MS) await sichere(nacht).catch(() => {});
    warne(jetzt);
    warneNas(jetzt);
  }

  const TEXTE = {
    rechte: 'Die App darf nicht in den Backup-Ordner schreiben. Führe auf dem Server einmal „autostart-einrichten-windows.cmd“ aus.',
    platz: 'Auf dem Server ist kein Speicherplatz mehr frei.',
    sonst: 'Das Backup hat nicht geklappt. Einzelheiten stehen auf dem Server in protokoll/app.log.',
  };
  return {
    sichere, takt,
    starten() { takt(); uhr = setInterval(takt, TAKT_MS); },
    beenden() { clearInterval(uhr); },
    routen: {
      // Nur Eckdaten. Herunterladen und zurueckspielen: einspielen.js, beides nur mit Passwort.
      'GET /api/backup': { admin: true, lauf: () => ({ backup: {
        list: lies(home).map((b) => ({ name: b.name, manual: b.name === VON_HAND, beforeCleanup: b.name === VOR_AUFRAEUMEN, beforeRestore: b.name === VOR_WIEDERHERSTELLUNG, createdAt: b.erstellt, size: b.groesse })),
        problem: TEXTE[merke('backup_grund')] || null,
        nas: nas(Date.now()),
      } }) },
      'POST /api/backup': { admin: true, async lauf() {
        try { await sichere(VON_HAND); } catch { throw new ApiFehler(500, TEXTE[merke('backup_grund')] || TEXTE.sonst); }
        return {};
      } },
    },
  };
}

module.exports = { neuesBackup, lies, ordnerVon, ueberzaehlig, faelligeNacht, VOR_AUFRAEUMEN, VOR_WIEDERHERSTELLUNG };
