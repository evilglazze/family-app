'use strict';
const { tagZahl, zahlTag, plusTage } = require('./zeit.js');

// Regel: { start, unit: day|week|month|year, every, days: [1..7, Montag = 1], until }
// Bei "week" muss start auf einem der Wochentage liegen, siehe ausrichten().
const wochentag = (tag) => ((tagZahl(tag) + 3) % 7) + 1;

function tagNummer(regel, n) {
  let tag;
  if (regel.unit === 'day') tag = plusTage(regel.start, n * regel.every);
  else if (regel.unit === 'week') {
    const heute = wochentag(regel.start);
    const stelle = regel.days.indexOf(heute) + n;
    const wochen = Math.floor(stelle / regel.days.length) * regel.every;
    tag = zahlTag(tagZahl(regel.start) - (heute - 1) + wochen * 7 + regel.days[stelle % regel.days.length] - 1);
  } else {
    // Immer vom Starttag aus gerechnet: Der 31. wird im Februar zum 28. und im Maerz wieder zum 31.
    const [j, m, t] = regel.start.split('-').map(Number);
    const monate = m - 1 + n * regel.every * (regel.unit === 'year' ? 12 : 1);
    const jahr = j + Math.floor(monate / 12);
    const letzter = new Date(Date.UTC(jahr, (monate % 12) + 1, 0)).getUTCDate();
    tag = new Date(Date.UTC(jahr, monate % 12, Math.min(t, letzter))).toISOString().slice(0, 10);
  }
  return regel.until && tag > regel.until ? null : tag;
}

// Nummer der letzten Ausfuehrung bis einschliesslich "tag", -1 wenn es noch keine gab.
function letzteNummer(regel, tag) {
  const passt = (n) => { const t = tagNummer(regel, n); return t !== null && t <= tag; };
  if (!passt(0)) return -1;
  let oben = 1;
  while (passt(oben)) oben *= 2;
  let unten = Math.floor(oben / 2);
  while (oben - unten > 1) {
    const mitte = Math.floor((unten + oben) / 2);
    if (passt(mitte)) unten = mitte; else oben = mitte;
  }
  return unten;
}

function nummerVon(regel, tag) {
  const n = letzteNummer(regel, tag);
  return n >= 0 && tagNummer(regel, n) === tag ? n : -1;
}

// Erster passender Tag ab "tag".
function ausrichten(unit, days, tag) {
  if (unit !== 'week') return tag;
  let t = tag;
  while (!days.includes(wochentag(t))) t = plusTage(t, 1);
  return t;
}

// Die Ausfuehrung, die gerade dran ist: Eine verpasste bleibt stehen, bis die naechste
// faellig wird. Sonst die naechste, die noch nicht erledigt ist.
function aktuelle(regel, heute, istErledigt) {
  let n = Math.max(letzteNummer(regel, heute), 0);
  for (;;) {
    const tag = tagNummer(regel, n);
    if (tag === null || !istErledigt(tag)) return tag;
    n++;
  }
}

module.exports = { tagNummer, letzteNummer, nummerVon, ausrichten, aktuelle, wochentag };
