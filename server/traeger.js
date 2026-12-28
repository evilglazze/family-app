'use strict';
// Haelt die Verwaltung am Laufen und behaelt die Schluessel der Instanzen im Arbeitsspeicher. So kann sich die
// Verwaltung selbst aktualisieren oder abstuerzen, ohne dass eine Familie ausgesperrt wird. Bewusst klein:
// Dieser Teil laeuft immer aus dem App-Ordner und wird erst mit dem naechsten vollstaendigen Neustart neu geladen.
const { fork } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const NEUSTART = 4;
const WURZEL = path.join(__dirname, '..');

async function traeger(argumente) {
  const ordner = process.env.FAMILY_INSTANZEN || path.join(WURZEL, 'instanzen');
  const datei = path.join(ordner, 'verwaltung.json');
  const schluessel = {};
  let kind = null; let amEnde = false; let jeBereit = false; let pause = 1000;
  const lies = () => { try { return JSON.parse(fs.readFileSync(datei, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } };
  const programm = () => { const v = lies().dienst; const p = v && path.join(ordner, 'programme', v); return p && fs.existsSync(path.join(p, 'server', 'start.js')) ? p : WURZEL; };

  function starte(rest) {
    let bereit = false;
    kind = fork(path.join(programm(), 'server', 'start.js'), ['--dienst', ...rest], { env: { ...process.env, FAMILY_WURZEL: WURZEL, FAMILY_INSTANZEN: ordner } });
    kind.send({ alle: schluessel }, () => {});
    kind.on('message', (m) => {
      if (m?.schluessel) { if (m.schluessel.wert) schluessel[m.schluessel.id] = m.schluessel.wert; else delete schluessel[m.schluessel.id]; }
      if (m?.bereit) { bereit = jeBereit = true; pause = 1000; }
    });
    kind.on('error', (fehler) => console.error(`[Verwaltung] ${fehler.message}`));
    kind.on('close', (code) => {
      kind = null;
      if (amEnde || code === 0) process.exit(0);
      if (code === NEUSTART) return starte([]);
      if (!bereit) {
        // Kam eine neue Version der Verwaltung nie hoch, laeuft wieder die vorige.
        const d = lies();
        if (d.dienstVorher !== undefined && jeBereit) {
          console.error('[Verwaltung] Die neue Version startet nicht, es geht mit der vorigen weiter.');
          const { dienstVorher, ...neu } = d;
          fs.writeFileSync(`${datei}.neu`, `${JSON.stringify({ ...neu, dienst: dienstVorher, dienstFehler: d.dienst }, null, 2)}\n`);
          fs.renameSync(`${datei}.neu`, datei);
          return starte([]);
        }
        if (!jeBereit) process.exit(code || 1);
      }
      console.error(`[Verwaltung] unerwartet beendet (Code ${code}), neuer Versuch in ${pause / 1000} s.`);
      setTimeout(() => { if (!amEnde) starte([]); }, pause);
      pause = Math.min(pause * 2, 60000);
    });
  }
  const ende = () => { amEnde = true; if (!kind) process.exit(0); if (kind.connected) kind.send('beenden', () => {}); };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, ende);
  starte(argumente.slice(1));
}

module.exports = { traeger, NEUSTART };
