'use strict';
// Termine als Kalenderdatei (RFC 5545). Benutzt vom Export und beim Teilen eines einzelnen Termins.
const crypto = require('node:crypto');
const { plusTage, tageZwischen, zeitpunkt } = require('./zeit.js');

const TAGE = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const ZONE = `BEGIN:VTIMEZONE
TZID:Europe/Berlin
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE`.split('\n');
const icalText = (t) => String(t).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[;,]/g, '\\$&');
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
// Hoechstens 75 Byte je Zeile, ohne ein Zeichen zu zerteilen.
function falte(zeile) {
  const teile = [''];
  for (const z of zeile) { if (Buffer.byteLength(teile.at(-1) + z) > 74) teile.push(''); teile[teile.length - 1] += z; }
  return teile.join('\r\n ');
}
function regelText(regel, zeit) {
  const r = [`FREQ=${{ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[regel.unit]}`];
  if (regel.every > 1) r.push(`INTERVAL=${regel.every}`);
  if (regel.unit === 'week') r.push(`WKST=MO;BYDAY=${regel.days.map((t) => TAGE[t - 1]).join(',')}`);
  // Die App nimmt in kurzen Monaten den letzten Tag. Andere Kalender liessen den Termin sonst aus.
  const [, monat, tag] = regel.start.split('-').map(Number);
  const spaet = `BYMONTHDAY=${[28, 29, 30, 31].filter((t) => t <= tag).join(',')};BYSETPOS=-1`;
  if (regel.unit === 'month' && tag > 28) r.push(spaet);
  if (regel.unit === 'year' && monat === 2 && tag === 29) r.push(`BYMONTH=2;${spaet}`);
  if (regel.until) r.push(`UNTIL=${zeit ? utc(zeitpunkt(regel.until, zeit)) : regel.until.replaceAll('-', '')}`);
  return r.join(';');
}
const zahl = (tag) => tag.replaceAll('-', '');
const wann = (feld, tag, zeit) => (zeit ? `${feld};TZID=Europe/Berlin:${zahl(tag)}T${zeit.replace(':', '')}00` : `${feld};VALUE=DATE:${zahl(tag)}`);

// Ein Termin fuer Aussenstehende: nur Titel, Zeit, Ort und auf Wunsch die Notiz. Namen, Abholer, Kategorie
// und Anhaenge bleiben hier. "tag" meint einen einzelnen Termin, ohne ihn geht die ganze Serie hinaus.
// Die Kennung haengt an der Instanz, sonst ueberschriebe Termin 5 der einen Familie den der anderen.
// Beim zweiten Teilen ist sie gleich, dann aktualisieren die meisten Kalender den Termin.
function terminDatei(t, { regel, ausnahmen, tag, notiz, instanz }) {
  const start = tag || t.start_date;
  const ende = plusTage(start, tageZwischen(t.start_date, t.end_date));
  const uid = crypto.createHash('sha256').update(`${instanz}|${t.id}|${regel && tag ? tag : ''}`).digest('hex').slice(0, 32);
  const jetzt = Date.now();
  const z = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Family App//Termin//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...ZONE,
    'BEGIN:VEVENT', `UID:${uid}@family-app`, `DTSTAMP:${utc(jetzt)}`, `SEQUENCE:${Math.floor(jetzt / 1000) - 1700000000}`, wann('DTSTART', start, t.start_time)];
  if (!t.start_time) z.push(wann('DTEND', plusTage(ende, 1), null)); else if (t.end_time) z.push(wann('DTEND', ende, t.end_time));
  if (regel && !tag) z.push(`RRULE:${regelText(regel, t.start_time)}`, ...ausnahmen.map((x) => wann('EXDATE', x, t.start_time)));
  z.push(`SUMMARY:${icalText(t.title)}`);
  if (t.place) z.push(`LOCATION:${icalText(t.place)}`);
  if (notiz && t.note) z.push(`DESCRIPTION:${icalText(t.note)}`);
  z.push('END:VEVENT', 'END:VCALENDAR');
  return `${z.map(falte).join('\r\n')}\r\n`;
}
// Ohne Zeichen, an denen Handys oder Windows sich stoeren.
const dateiName = (titel) => `${titel.normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50).trim() || 'Termin'}.ics`;

module.exports = { ZONE, icalText, utc, falte, wann, regelText, terminDatei, dateiName };
