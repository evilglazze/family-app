'use strict';
// Kopie der Backups auf das NAS, von der Verwaltung aus eingerichtet. Kopiert wird weiter von einer eigenen geplanten Aufgabe,
// nur sie und der Helfer kennen den Zugang. Das Passwort kommt hier schon verschluesselt an.
const fs = require('node:fs');
const { ApiFehler } = require('./pruefe.js');

const PROBE_MS = 15 * 60 * 1000;
const GRUENDE = {
  anmeldung: 'Das NAS hat Benutzer oder Passwort abgelehnt, oder der Benutzer darf nicht in diesen Ordner.', ordner: 'Diesen Ordner gibt es auf dem NAS nicht.',
  rechte: 'Der Benutzer darf in diesen Ordner nicht schreiben.', platz: 'Auf dem NAS ist kein Platz mehr frei.', pruefung: 'Eine Kopie auf dem NAS wich vom Original ab.',
  quelle: 'Ein Backup auf diesem Rechner ist unvollständig.', verbindung: 'Das NAS ist unter dieser Adresse nicht erreichbar, oder SMB ist dort ausgeschaltet.',
  windows: 'Windows konnte sich nicht am NAS anmelden. An deinen Angaben liegt das vermutlich nicht.',
};
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));

function neuesNas({ helfer, statusDatei, hatBackup, probeMs = PROBE_MS }) {
  let laeuft = null; let fehler = null;
  const lies = () => { try { return JSON.parse(fs.readFileSync(statusDatei(), 'utf8')); } catch { return null; } };
  const text = (s) => GRUENDE[s.fehler] || 'Die Kopie hat nicht geklappt.';
  // Wartet auf einen Lauf nach "seit".
  async function ergebnis(seit) {
    for (const bis = Date.now() + probeMs; Date.now() < bis; await warte(1000)) { const s = lies(); if (s?.lauf > seit) return s; }
    return { fehler: 'zeit' };
  }
  function los(was, auftrag) {
    if (laeuft) throw new ApiFehler(409, 'Gerade läuft schon eine Kopie. Bitte einen Moment warten.');
    laeuft = was;
    fehler = null;
    return auftrag().catch((f) => { fehler = f.message; console.error(`[NAS] ${f.message}`); throw f; }).finally(() => { laeuft = null; });
  }
  return {
    stand() {
      const nas = helfer.stand()?.nas ?? null;
      const s = nas && lies();
      return { target: nas, busy: laeuft, error: fehler, last: s ? { at: s.lauf, okAt: s.erfolg, count: s.anzahl, error: s.fehler ? text(s) : null, details: s.fehler ? String(s.text || '').slice(0, 300) : '' } : null };
    },
    // Die Antwort kommt, sobald der Helfer die Angaben angenommen hat. Die Probekopie laeuft im Hintergrund weiter.
    async einrichten(d) {
      if (!helfer.da()) throw new ApiFehler(409, 'Der Helfer ist noch nicht eingerichtet.');
      if (!hatBackup()) throw new ApiFehler(409, 'Es gibt noch kein nächtliches Backup. Bitte morgen noch einmal versuchen.');
      const folder = String(d.folder || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');
      const user = String(d.user || '').trim();
      if (!/^\\\\[^\\:*?"<>|]+\\[^\\:*?"<>|]+$/.test(folder)) throw new ApiFehler(400, 'Bitte den Ordner genau so angeben: \\\\192.168.0.10\\family-app-backup, ohne Unterordner.');
      if (!user) throw new ApiFehler(400, 'Der Benutzer fehlt.');
      if (d.keep !== true && typeof d.secret !== 'string') throw new ApiFehler(400, 'Das Passwort fehlt.');
      const seit = Date.now();
      let vorher = null;
      try { vorher = fs.readFileSync(statusDatei(), 'utf8'); } catch { /* noch keiner */ }
      let angenommen;
      const annahme = new Promise((ok, nein) => { angenommen = [ok, nein]; });
      los('probe', async () => {
        try { await helfer.ruf('nas-einrichten', { folder, user, ...(d.keep === true ? { keep: true } : { secret: d.secret }) }, 60000); } catch (f) { angenommen[1](f); throw f; }
        angenommen[0]();
        const s = await ergebnis(seit);
        if (!s.fehler) return void await helfer.ruf('nas-bestaetigen');
        await helfer.ruf('nas-verwerfen');
        // Der Stand der bisherigen Einrichtung soll nicht den Fehler des neuen Versuchs zeigen.
        try { if (vorher && helfer.stand()?.nas) fs.writeFileSync(statusDatei(), vorher); else fs.rmSync(statusDatei(), { force: true }); } catch { /* dann bis zur naechsten Kopie */ }
        throw new Error(`${s.fehler === 'zeit' ? 'Die Probekopie kam zu keinem Ergebnis.' : text(s)} ${helfer.stand()?.nas ? 'Es gilt wieder die bisherige Einrichtung.' : 'Es wurde nichts eingerichtet.'}`);
      }).catch((f) => angenommen[1](f));
      await annahme;
      return {};
    },
    async jetzt() {
      const seit = Date.now();
      let angenommen;
      const annahme = new Promise((ok, nein) => { angenommen = [ok, nein]; });
      los('kopie', async () => {
        try { await helfer.ruf('nas-start'); } catch (f) { angenommen[1](f); throw f; }
        angenommen[0]();
        const s = await ergebnis(seit);
        if (s.fehler) throw new Error(s.fehler === 'zeit' ? 'Die Kopie kam zu keinem Ergebnis.' : text(s));
      }).catch((f) => angenommen[1](f));
      await annahme;
      return {};
    },
    async entfernen() { await los('entfernen', async () => { await helfer.ruf('nas-entfernen'); try { fs.rmSync(statusDatei(), { force: true }); } catch { /* im App-Ordner darf die Verwaltung nichts loeschen */ } }); return {}; },
  };
}

module.exports = { neuesNas };
