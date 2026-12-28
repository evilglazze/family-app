'use strict';
// Kopiert die naechtlichen Backups in einen Ordner auf dem NAS, prueft sie dort und raeumt alte weg.
// Laeuft getrennt von der App in einer eigenen Windows-Aufgabe und braucht deshalb nichts aus server/.
// Die Aufgabe benutzt eine Kopie dieser Datei in C:\ProgramData\FamilyAppNAS.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const NAECHTE = 14;
const MONATE = 6;
const NACHT = /^\d{4}-\d\d-\d\d$/;
const ANHANG = /^[\w-]+$/;
// Verschluesselte Instanzen sichern stand.bin und schluessel.json statt family.db. Zusatz darf fehlen.
const HAUPT = ['stand.bin', 'family.db'];
const ZUSATZ = ['schluessel.json', 'config.json'];
const UNTERORDNER = 'family-app';

// Behalten werden die letzten 14 Naechte und das erste Backup jedes der letzten sechs Monate.
function ueberzaehlig(naechte) {
  const alle = [...naechte].sort();
  const erste = new Map();
  for (const n of alle) if (!erste.has(n.slice(0, 7))) erste.set(n.slice(0, 7), n);
  const bleibt = new Set([...alle.slice(-NAECHTE), ...[...erste.values()].slice(-MONATE)]);
  return alle.filter((n) => !bleibt.has(n));
}

const lies = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const naechteIn = (ordner) => fs.readdirSync(ordner).filter((n) => NACHT.test(n)).sort();
const groesse = (p) => { const s = fs.lstatSync(p, { throwIfNoEntry: false }); return s?.isFile() ? s.size : null; };
const weg = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 });
// Netzlaufwerke halten frisch geschriebene Dateien manchmal noch kurz fest.
async function benenneUm(von, nach) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(von, nach); } catch (fehler) {
      if (i === 4 || !['EPERM', 'EACCES', 'EBUSY'].includes(fehler.code)) throw fehler;
      await new Promise((ok) => setTimeout(ok, 500 * (i + 1)));
    }
  }
}
async function summe(p) {
  const h = crypto.createHash('sha256');
  for await (const teil of fs.createReadStream(p)) h.update(teil);
  return h.digest('hex');
}
// Liest die Kopie zurueck und vergleicht sie. Erst danach zaehlt sie.
async function kopiere(von, nach) {
  if (groesse(von) === null) throw Object.assign(new Error(`Fehlt im Backup: ${path.basename(von)}`), { code: 'QUELLE' });
  await fs.promises.copyFile(von, nach);
  const s = await summe(von);
  if (s !== await summe(nach)) throw Object.assign(new Error(`Kopie weicht ab: ${path.basename(von)}`), { code: 'PRUEFUNG' });
  return s;
}

async function sichere(quelle, freigabe, unterordner = UNTERORDNER) {
  if (!fs.existsSync(path.join(freigabe, path.sep))) throw Object.assign(new Error('Ordner auf dem NAS nicht erreichbar'), { code: 'ENOENT' });
  const ziel = path.join(freigabe, unterordner);
  const anhaenge = path.join(ziel, 'anhaenge');
  const da = naechteIn(quelle).filter((n) => lies(path.join(quelle, n, 'inhalt.json')));
  if (!da.length) throw Object.assign(new Error('Es gibt noch kein naechtliches Backup'), { code: 'LEER' });
  fs.mkdirSync(anhaenge, { recursive: true });

  let kopiert = 0;
  for (const nacht of da) {
    const inhalt = lies(path.join(quelle, nacht, 'inhalt.json'));
    const fertig = path.join(ziel, nacht);
    // Anhaenge aendern sich nie und liegen fuer alle Backups gemeinsam. Fehlt einer auf dem NAS, kommt er wieder.
    for (const a of inhalt.anhaenge) {
      if (!ANHANG.test(a)) throw Object.assign(new Error('Unerwarteter Name eines Anhangs'), { code: 'QUELLE' });
      const von = path.join(quelle, 'anhaenge', a);
      const nach = path.join(anhaenge, a);
      if (groesse(nach) !== null && groesse(nach) === groesse(von)) continue;
      await kopiere(von, `${nach}.neu`);
      await benenneUm(`${nach}.neu`, nach);
    }
    const haupt = HAUPT.find((d) => groesse(path.join(quelle, nacht, d)) !== null) || 'family.db';
    if (lies(path.join(fertig, 'inhalt.json'))?.erstellt === inhalt.erstellt && groesse(path.join(fertig, haupt)) === groesse(path.join(quelle, nacht, haupt))) continue;
    const neu = `${fertig}.neu`;
    weg(neu);
    fs.mkdirSync(neu);
    const summen = {};
    for (const d of [haupt, ...ZUSATZ, 'inhalt.json']) if (!ZUSATZ.includes(d) || groesse(path.join(quelle, nacht, d)) !== null) summen[d] = await kopiere(path.join(quelle, nacht, d), path.join(neu, d));
    fs.writeFileSync(path.join(neu, 'pruefsummen.json'), JSON.stringify(summen, null, 2));
    weg(fertig);
    await benenneUm(neu, fertig);
    kopiert++;
  }

  // Gezaehlt wird, was auf dem NAS liegt. Verschwinden Backups auf dem Server, loescht das hier nichts.
  for (const n of ueberzaehlig(naechteIn(ziel))) weg(path.join(ziel, n));
  const bleibt = naechteIn(ziel).map((n) => ({ name: n, inhalt: lies(path.join(ziel, n, 'inhalt.json')) }));
  // Ist ein Backup unlesbar, bleibt lieber ein Anhang zu viel liegen.
  if (bleibt.every((b) => b.inhalt)) {
    const gebraucht = new Set(bleibt.flatMap((b) => b.inhalt.anhaenge));
    for (const d of fs.readdirSync(anhaenge)) if (ANHANG.test(d.replace(/\.neu$/, '')) && !gebraucht.has(d)) weg(path.join(anhaenge, d));
  }
  const neueste = bleibt.filter((b) => b.inhalt).at(-1);
  return { kopiert, anzahl: bleibt.length, neuestes: neueste.inhalt.erstellt };
}

const weichtAb = (von, nach) => fs.readdirSync(von, { recursive: true, withFileTypes: true }).some((e) => { if (!e.isFile()) return false; const p = path.join(e.parentPath, e.name); return groesse(p) !== groesse(path.join(nach, path.relative(von, p))); });

// Alle Instanzen der Verwaltung, dazu Verzeichnis und Programm. Damit laesst sich auf einem neuen Rechner alles wiederherstellen.
async function sichereInstanzen(ordner, freigabe) {
  const v = lies(path.join(ordner, 'verwaltung.json'));
  if (!v) throw Object.assign(new Error('Das Verzeichnis der Instanzen fehlt'), { code: 'QUELLE' });
  const ziel = path.join(freigabe, 'instanzen');
  let kopiert = 0; let anzahl = 0; let fehler = null;
  for (const i of v.instanzen) {
    if (!/^[a-z0-9-]{1,40}$/.test(i.id)) continue;
    const status = path.join(ordner, i.id, 'steuerung', 'nas.json');
    try {
      const e = await sichere(path.join(ordner, i.id, 'backup'), freigabe, i.nas === UNTERORDNER ? UNTERORDNER : path.join('instanzen', i.id));
      kopiert += e.kopiert; anzahl += e.anzahl;
      vermerke(status, { erfolg: Date.now(), neuestes: e.neuestes, anzahl: e.anzahl });
    } catch (f) {
      // Eine neue Instanz ohne naechtliches Backup ist kein Fehler.
      if (f.code === 'LEER' || (f.code === 'ENOENT' && !fs.existsSync(path.join(ordner, i.id, 'backup')))) continue;
      try { vermerke(status, { fehler: grund(f.code), text: `${f.code || ''} ${f.message}`.trim() }); } catch { /* Ordner fehlt */ }
      fehler ??= f;
    }
  }
  fs.mkdirSync(ziel, { recursive: true });
  // Nur was in der Verwaltung ausdruecklich endgueltig geloescht wurde, verschwindet auch hier.
  for (const g of v.geloescht || []) if (g.endgueltig && !g.nas && /^[a-z0-9-]{1,40}$/.test(g.id)) weg(path.join(ziel, g.id));
  const versionen = new Set([v.dienst, ...v.instanzen.map((i) => i.programm)].filter((x) => /^\d+\.\d+\.\d+$/.test(x || '')));
  fs.mkdirSync(path.join(ziel, 'programme'), { recursive: true });
  for (const p of versionen) {
    const [von, nach] = [path.join(ordner, 'programme', p), path.join(ziel, 'programme', p)];
    if (!fs.existsSync(von) || (fs.existsSync(nach) && !weichtAb(von, nach))) continue;
    weg(`${nach}.neu`);
    fs.cpSync(von, `${nach}.neu`, { recursive: true });
    weg(nach);
    await benenneUm(`${nach}.neu`, nach);
  }
  // Offene Einladungen und die Verbindung zum eigenen Konto gehoeren nicht in die Kopie.
  const verzeichnis = { ...v, instanzen: v.instanzen.map(({ code, konto, ...i }) => i) };
  fs.writeFileSync(path.join(ziel, 'verwaltung.json.neu'), JSON.stringify(verzeichnis, null, 2));
  fs.renameSync(path.join(ziel, 'verwaltung.json.neu'), path.join(ziel, 'verwaltung.json'));
  if (fehler) throw fehler;
  return { kopiert, anzahl };
}

// Der Stand fuer die Anzeige in der App. Bei einem Fehler bleibt der letzte Erfolg stehen.
function vermerke(datei, daten) {
  const alt = lies(datei) || {};
  const jetzt = Date.now();
  const neu = { eingerichtet: alt.eingerichtet || jetzt, erfolg: alt.erfolg ?? null, neuestes: alt.neuestes ?? null, anzahl: alt.anzahl ?? 0, fehler: null, text: '', ...daten, lauf: jetzt };
  const zwischen = `${datei}.${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(zwischen, JSON.stringify(neu), { flag: 'wx' });
  fs.renameSync(zwischen, datei);
}

function grund(code) {
  if (['EACCES', 'EPERM', 'EROFS'].includes(code)) return 'rechte';
  if (['ENOSPC', 'EDQUOT'].includes(code)) return 'platz';
  if (['QUELLE', 'LEER'].includes(code)) return 'quelle';
  if (code === 'PRUEFUNG') return 'pruefung';
  return 'verbindung';
}

// Aufruf: node nas-kopie.js BACKUPORDNER FREIGABE STATUSDATEI [INSTANZENORDNER]
//         node nas-kopie.js --fehler GRUND STATUSDATEI TEXT
async function start(a) {
  if (a[0] === '--fehler') { vermerke(a[2], { fehler: a[1], text: a[3] || '' }); return 1; }
  const [quelle, freigabe, status, instanzen] = a;
  try {
    const verzeichnis = instanzen && lies(path.join(instanzen, 'verwaltung.json'));
    let e = { kopiert: 0, anzahl: 0, neuestes: null };
    // Nach der Uebernahme gehoert die eigene App zu den Instanzen. Ihr alter Ordner bekommt keine neuen Backups mehr. Manchmal gibt es gar keine eigene App.
    const nurInstanzen = Boolean(verzeichnis) && (verzeichnis.uebernommen || !fs.existsSync(quelle));
    if (!nurInstanzen) {
      e = await sichere(quelle, freigabe);
      vermerke(status, { erfolg: Date.now(), neuestes: e.neuestes, anzahl: e.anzahl });
    }
    if (verzeichnis) {
      const i = await sichereInstanzen(instanzen, freigabe);
      e = { ...e, kopiert: e.kopiert + i.kopiert, anzahl: e.anzahl + i.anzahl };
      if (nurInstanzen) vermerke(status, { erfolg: Date.now(), anzahl: e.anzahl });
    }
    console.log(`${e.kopiert} Backups kopiert, ${e.anzahl} liegen auf dem NAS`);
    return 0;
  } catch (fehler) {
    vermerke(status, { fehler: grund(fehler.code), text: `${fehler.code || ''} ${fehler.message}`.trim() });
    console.error(fehler.message);
    return 1;
  }
}

if (require.main === module) start(process.argv.slice(2)).then((c) => { process.exitCode = c; });
module.exports = { ueberzaehlig, sichere, sichereInstanzen, vermerke, start };
