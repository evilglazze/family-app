'use strict';
// Verbindung zum Helfer (werkzeuge/helfer.ps1), der mit Systemrechten laeuft. Die Verwaltung legt einen Auftrag in seinen Eingang,
// startet seine Aufgabe und liest die Antwort aus seinem Ausgang. Im Ausgang kann sie nichts aendern.
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ApiFehler } = require('./pruefe.js');

const FASSUNG = 1; // wie in werkzeuge/helfer.ps1
const AUFGABE = 'Family App Helfer';
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const fuehreAus = (befehl, argumente) => new Promise((ok, nein) => { execFile(befehl, argumente, { windowsHide: true, timeout: 120000 }, (fehler) => (fehler ? nein(fehler) : ok())); });

// "ersatz" ist ein Programm, das unter Linux die Rolle von schtasks und icacls uebernimmt, nur fuer Tests.
function neuerHelfer({ ordner, ersatz = null }) {
  const lies = (n) => { try { return JSON.parse(fs.readFileSync(path.join(ordner, 'ausgang', n), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
  // Waehrend der Helfer die Datei ersetzt, fehlt sie kurz. Dann gilt der letzte Stand, solange es ihn ueberhaupt gibt.
  let letzter = null;
  const stand = () => { if (!ordner) return null; letzter = lies('stand.json') ?? (fs.existsSync(path.join(ordner, 'eingang')) ? letzter : null); return letzter; };
  const starte = () => (ersatz ? fuehreAus(ersatz, ['starte']) : fuehreAus('schtasks.exe', ['/run', '/tn', AUFGABE]));
  return {
    // Ein aelterer Helfer kennt vielleicht einen Auftrag nicht. Dann muss er zuerst neu eingerichtet werden.
    da: () => stand()?.fassung === FASSUNG,
    veraltet: () => { const s = stand(); return Boolean(s) && s.fassung !== FASSUNG; },
    stand,
    async ruf(auftrag, daten = {}, ms = 90000) {
      if (!ordner || !fs.existsSync(path.join(ordner, 'eingang'))) throw new ApiFehler(409, 'Der Helfer ist noch nicht eingerichtet.');
      const nr = crypto.randomBytes(12).toString('hex');
      const ziel = path.join(ordner, 'eingang', `${nr}.json`);
      fs.writeFileSync(`${ziel}.neu`, JSON.stringify({ auftrag, daten }));
      fs.renameSync(`${ziel}.neu`, ziel);
      let start = 0;
      for (const bis = Date.now() + ms; Date.now() < bis; await warte(250)) {
        // Hoerte er gerade auf, als der Auftrag kam, liegt der noch da. Klappt der Start nie, sieht er womoeglich selbst jede Minute nach.
        if (Date.now() - start > 10000 && fs.existsSync(ziel)) { start = Date.now(); await starte().catch((fehler) => console.error(`[Helfer] Start: ${fehler.message.split('\n')[0]}`)); }
        const a = lies(`${nr}.json`);
        if (!a) continue;
        if (a.ok === true) return a.wert ?? {};
        throw new ApiFehler(409, `Der Helfer meldet: ${String(a.fehler || 'unbekannter Fehler').slice(0, 300)}`);
      }
      fs.rmSync(ziel, { force: true });
      throw new ApiFehler(504, 'Der Helfer antwortet nicht.');
    },
    // Rechte im Ordner einer Instanz vergibt die Verwaltung selbst, der Helfer fasst dort nichts an.
    rechte(home, sid, an) {
      if (!/^S-1-5-21(-\d+){4}$/.test(sid) && !ersatz) throw new Error('Unerwartete Kennung des Kontos');
      if (ersatz) return fuehreAus(ersatz, ['rechte', home, sid, an ? 'an' : 'aus']);
      return fuehreAus('icacls.exe', an ? [home, '/grant', `*${sid}:(OI)(CI)M`, '/Q'] : [home, '/remove', `*${sid}`, '/Q']);
    },
  };
}

module.exports = { neuerHelfer, FASSUNG };
