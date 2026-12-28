'use strict';
const { ApiFehler } = require('./pruefe.js');
const { plusTage, tageZwischen } = require('./zeit.js');
const { tagNummer, letzteNummer } = require('./wiederholung.js');

// Gross und klein, Umlaute und Akzente sind egal: "mull" findet "Müll". Gleich in public/suche.js, ein Test vergleicht beide.
const falte = (t) => t.toLocaleLowerCase('de').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');

function leseWorte(q) {
  const text = typeof q === 'string' ? falte(q).trim() : '';
  if (text.length < 2 || text.length > 100) throw new ApiFehler(400, 'Bitte 2 bis 100 Zeichen eingeben.');
  return text.split(/\s+/);
}
// Alle Worte muessen vorkommen, egal wo.
const passt = (worte, teile) => { const text = falte(teile.filter(Boolean).join('\n')); return worte.every((w) => text.includes(w)); };

// Von einer Serie zaehlt nur ein Tag: der laufende oder naechste, sonst der letzte. null, wenn alle entfallen.
function naechsterTag(regel, dauer, heute, faelltAus) {
  const ab = Math.max(letzteNummer(regel, plusTage(heute, -dauer - 1)), 0);
  for (let n = ab; ; n++) {
    const tag = tagNummer(regel, n);
    if (tag === null) break;
    if (plusTage(tag, dauer) >= heute && !faelltAus(tag)) return tag;
  }
  for (let n = letzteNummer(regel, heute); n >= 0; n--) { const tag = tagNummer(regel, n); if (!faelltAus(tag)) return tag; }
  return null;
}
const dauerVon = (t) => tageZwischen(t.start_date, t.end_date);

module.exports = { falte, leseWorte, passt, naechsterTag, dauerVon };
