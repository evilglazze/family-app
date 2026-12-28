'use strict';
// Zugang zur Verwaltung. Der Schluessel liegt in instanzen/zugang.txt. Eine Instanz kommt dort nicht heran, weil sie nur ihren
// eigenen Ordner lesen darf. Das Startskript oeffnet die Seite mit einem Code, der einmal und kurz gilt. So steht der Schluessel
// nie in der Adresse, im Verlauf oder in der Liste der Prozesse.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { schreibeSicher } = require('./tresor.js');

const NAME = 'zugang.txt';
const CODE_MS = 2 * 60 * 1000;
const MUSTER = /^[\w-]{43}$/;
const zugangDatei = (ordner) => path.join(ordner, NAME);
const liesZugang = (ordner) => { try { const s = fs.readFileSync(zugangDatei(ordner), 'utf8').replace(/^\uFEFF/, '').trim(); return MUSTER.test(s) ? s : null; } catch { return null; } };
const gleich = (a, b) => crypto.timingSafeEqual(...[a, b].map((x) => crypto.createHash('sha256').update(String(x)).digest()));

function neuerZugang({ ordner, uhr = Date.now }) {
  let schluessel = liesZugang(ordner);
  if (!schluessel) {
    // Fehlt die Datei oder ist sie unbrauchbar, entsteht ein neuer. Wer sie loescht, sperrt damit nach dem Neustart alle Browser aus.
    schluessel = crypto.randomBytes(32).toString('base64url');
    schreibeSicher(zugangDatei(ordner), `${schluessel}\n`);
  }
  const codes = new Map(); // Code -> gueltig bis
  return {
    gilt: (wert) => typeof wert === 'string' && gleich(wert, schluessel),
    neuerCode() {
      for (const [c, bis] of codes) if (bis < uhr() || codes.size >= 20) codes.delete(c);
      const code = crypto.randomBytes(24).toString('base64url');
      codes.set(code, uhr() + CODE_MS);
      return code;
    },
    // Tauscht den Code gegen den Schluessel, den sich der Browser merkt.
    loeseEin(code) {
      const bis = codes.get(code);
      codes.delete(code);
      return bis >= uhr() ? schluessel : null;
    },
  };
}

module.exports = { neuerZugang, liesZugang, zugangDatei, CODE_MS };
