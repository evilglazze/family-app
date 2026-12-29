'use strict';
const crypto = require('node:crypto');

// Doppeltes verhindern: Geht nur die Antwort verloren, schickt Chrome dieselbe Anfrage von selbst noch einmal, oder jemand
// tippt noch einmal auf "Speichern". Die App gibt jedem Speichern eine Kennung mit. Kommt sie ein zweites Mal, wird nichts
// noch einmal ausgefuehrt, sondern dieselbe Antwort geschickt. Steht nur im Arbeitsspeicher, nach einem Neustart ist sie vergessen.
const MERKEN_MS = 10 * 60 * 1000;
const HOECHSTENS = 2000;

function neueVorgaenge({ jetzt = Date.now } = {}) {
  const bekannt = new Map();
  return async (wer, kennung, inhalt, arbeit) => {
    if (typeof kennung !== 'string' || !/^[\w-]{16,64}$/.test(kennung)) return arbeit();
    for (const [k, v] of bekannt) { if (v.bis > jetzt() && bekannt.size <= HOECHSTENS) break; bekannt.delete(k); }
    // Der Inhalt gehoert dazu: Dieselbe Kennung mit anderen Angaben ist etwas Neues.
    const schluessel = crypto.createHash('sha256').update(`${wer}\n${kennung}\n${inhalt}`).digest('base64url');
    const alt = bekannt.get(schluessel);
    if (alt) return alt.ergebnis;
    const ergebnis = (async () => arbeit())();
    bekannt.set(schluessel, { bis: jetzt() + MERKEN_MS, ergebnis });
    // Abgelehntes darf man wiederholen.
    ergebnis.catch(() => bekannt.delete(schluessel));
    return ergebnis;
  };
}

module.exports = { neueVorgaenge };
