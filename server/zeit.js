'use strict';
// Kalendertage sind Texte JJJJ-MM-TT, Uhrzeiten HH:MM. Beides gilt in dieser Zeitzone,
// unabhaengig davon, wie der Server eingestellt ist.
const ZONE = 'Europe/Berlin';
const TAG_MS = 24 * 3600 * 1000;
const format = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

const tagZahl = (tag) => Date.parse(`${tag}T00:00:00Z`) / TAG_MS;
const zahlTag = (zahl) => new Date(zahl * TAG_MS).toISOString().slice(0, 10);
const plusTage = (tag, n) => zahlTag(tagZahl(tag) + n);
const tageZwischen = (von, bis) => tagZahl(bis) - tagZahl(von);

function ortszeit(ms) {
  const t = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]));
  return { tag: `${t.year}-${t.month}-${t.day}`, uhrzeit: `${t.hour}:${t.minute}` };
}

// Ortszeit in Millisekunden. Die uebersprungene Stunde im Maerz rutscht nach hinten.
function zeitpunkt(tag, uhrzeit) {
  const wunsch = Date.parse(`${tag}T${uhrzeit}:00Z`);
  const versatz = (ms) => { const o = ortszeit(ms); return Date.parse(`${o.tag}T${o.uhrzeit}:00Z`) - ms; };
  const erster = wunsch - versatz(wunsch);
  const zweiter = wunsch - versatz(erster);
  const trifft = (ms) => ms + versatz(ms) === wunsch;
  return [zweiter, erster].find(trifft) ?? Math.max(erster, zweiter);
}

module.exports = { tagZahl, zahlTag, plusTage, tageZwischen, ortszeit, zeitpunkt };
