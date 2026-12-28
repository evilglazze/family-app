'use strict';
const { plusTage, tageZwischen, ortszeit } = require('./zeit.js');
const { tagNummer, wochentag, ausrichten, letzteNummer } = require('./wiederholung.js');

// Liest iCalendar-Texte (RFC 5545), soweit unsere Termine es abbilden koennen.
// Was nicht passt, landet mit Begruendung in "uebersprungen" und wird nie stillschweigend verfaelscht.

const entschaerfe = (t) => t.replace(/\\([\\;,nN])/g, (_, z) => (z === 'n' || z === 'N' ? '\n' : z)).trim();

function zeilen(text) {
  // Lange Zeilen sind umbrochen, die Fortsetzung beginnt mit Leerzeichen oder Tabulator.
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}
function feld(zeile) {
  // Doppelpunkte und Semikolons in Anfuehrungszeichen trennen nicht.
  let i = 0;
  let zitat = false;
  while (i < zeile.length && (zitat || zeile[i] !== ':')) { if (zeile[i] === '"') zitat = !zitat; i++; }
  if (i === zeile.length) return null;
  const [name, ...rest] = zeile.slice(0, i).match(/(?:[^;"]|"[^"]*")+/g) || [''];
  const param = {};
  for (const p of rest) { const n = p.indexOf('='); if (n > 0) param[p.slice(0, n).toUpperCase()] = p.slice(n + 1).replace(/^"|"$/g, ''); }
  return { name: name.toUpperCase(), param, wert: zeile.slice(i + 1) };
}

// Uhrzeit einer anderen Zone als Zeitpunkt.
function zonenzeit(tag, uhr, zone) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const wunsch = Date.parse(`${tag}T${uhr}:00Z`);
  const versatz = (ms) => { const t = Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value])); return Date.parse(`${t.year}-${t.month}-${t.day}T${t.hour}:${t.minute}:00Z`) - ms; };
  const erster = wunsch - versatz(wunsch);
  return wunsch - versatz(erster);
}
// { tag, zeit } in Ortszeit. Ganztaegig: zeit = null.
function datumzeit({ param, wert }) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(wert.trim());
  if (!m) throw new Error('Datum nicht lesbar');
  const tag = `${m[1]}-${m[2]}-${m[3]}`;
  if (new Date(`${tag}T00:00:00Z`).toISOString().slice(0, 10) !== tag) throw new Error('Datum nicht lesbar');
  if (!m[4]) return { tag, zeit: null };
  const uhr = `${m[4]}:${m[5]}`;
  if (!m[7] && !param.TZID) return { tag, zeit: uhr };
  const o = ortszeit(m[7] ? Date.parse(`${tag}T${uhr}:00Z`) : zonenzeit(tag, uhr, param.TZID));
  return { tag: o.tag, zeit: o.uhrzeit };
}

const EINHEIT = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' };
const TAGE = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
function regel(text, start) {
  const r = Object.fromEntries(text.trim().toUpperCase().split(';').filter(Boolean).map((t) => t.split('=')));
  const fremd = () => new Error('Diese Wiederholung kennt die App nicht');
  const unit = EINHEIT[r.FREQ];
  const every = Number(r.INTERVAL || 1);
  if (!unit || !Number.isInteger(every) || every < 1 || every > 99) throw fremd();
  if (Object.keys(r).some((k) => !['FREQ', 'INTERVAL', 'UNTIL', 'COUNT', 'BYDAY', 'BYMONTH', 'BYMONTHDAY', 'WKST'].includes(k))) throw fremd();
  let days = [];
  if (unit === 'week') {
    days = r.BYDAY ? r.BYDAY.split(',').map((d) => TAGE.indexOf(d) + 1).sort() : [wochentag(start)];
    if (days.includes(0) || r.BYMONTH || r.BYMONTHDAY) throw fremd();
  } else {
    // Monatlich und jaehrlich gehen nur am Datum des ersten Termins.
    if (r.BYDAY || (r.BYMONTHDAY && Number(r.BYMONTHDAY) !== Number(start.slice(8))) || (r.BYMONTH && (unit !== 'year' || Number(r.BYMONTH) !== Number(start.slice(5, 7))))) throw fremd();
    if (unit === 'day' && r.BYMONTHDAY) throw fremd();
  }
  const s = ausrichten(unit, days, start);
  let until = r.UNTIL ? datumzeit({ param: {}, wert: r.UNTIL }).tag : null;
  if (r.COUNT) until = tagNummer({ start: s, unit, every, days, until: null }, Number(r.COUNT) - 1);
  return { start: s, unit, every, days, until };
}

function leseIcal(text) {
  const kalender = { name: '', termine: [], uebersprungen: [] };
  if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)) return null;
  const ersetzt = [];
  let roh = null;
  let tiefe = 0;
  for (const z of zeilen(text)) {
    const f = feld(z);
    if (!f) continue;
    if (f.name === 'BEGIN') { if (f.wert.toUpperCase() === 'VEVENT') { roh = { ATTENDEE: [], EXDATE: [] }; tiefe = 0; } else if (roh) tiefe++; continue; }
    if (f.name === 'END' && roh && tiefe) { tiefe--; continue; }
    if (f.name === 'END' && roh) { uebernimm(roh); roh = null; continue; }
    if (!roh) { if (f.name === 'X-WR-CALNAME') kalender.name = entschaerfe(f.wert).slice(0, 80); continue; }
    if (tiefe) continue; // Angaben eines Alarms gehoeren nicht zum Termin
    if (Array.isArray(roh[f.name])) roh[f.name].push(f); else roh[f.name] ||= f;
  }

  function uebernimm(e) {
    const titel = entschaerfe(e.SUMMARY?.wert || '') || 'Ohne Titel';
    try {
      if (e.STATUS?.wert.toUpperCase() === 'CANCELLED') return;
      if (!e.DTSTART) throw new Error('Kein Beginn');
      const a = datumzeit(e.DTSTART);
      let b = e.DTEND ? datumzeit(e.DTEND) : { ...a };
      // Ganztaegig nennt iCal als Ende den Tag danach. Endet ein Termin um Mitternacht, gehoert er zum Vortag.
      if (!a.zeit) b = { tag: b.tag > a.tag ? plusTage(b.tag, -1) : a.tag, zeit: null };
      else if (b.zeit === '00:00' && b.tag > a.tag) b = { tag: plusTage(b.tag, -1), zeit: '23:59' };
      if (b.tag < a.tag || (b.tag === a.tag && a.zeit && b.zeit < a.zeit)) b = { ...a };
      const dauer = tageZwischen(a.tag, b.tag);
      if (dauer > 365) throw new Error('Länger als ein Jahr');
      if (!/^20/.test(a.tag) || !/^20/.test(b.tag)) throw new Error('Beginnt nicht zwischen 2000 und 2099');
      const wdh = e.RRULE ? regel(e.RRULE.wert, a.tag) : null;
      if (wdh?.until && wdh.until < wdh.start) throw new Error('Wiederholung endet vor dem ersten Termin');
      const start = wdh ? wdh.start : a.tag;
      const ort = entschaerfe(e.LOCATION?.wert || '').replace(/\s*\n\s*/g, ', ');
      const notiz = [titel.length > 120 && titel, ort.length > 120 && `Ort: ${ort}`, entschaerfe(e.DESCRIPTION?.wert || '')].filter(Boolean).join('\n\n');
      const t = {
        uid: (e.UID?.wert.trim() || `${titel}|${a.tag}|${a.zeit}`).slice(0, 300),
        titel: [...titel.replace(/\s*\n\s*/g, ' ')].slice(0, 120).join(''), start, startZeit: a.zeit, ende: plusTage(start, dauer), endZeit: a.zeit && !(b.tag === a.tag && b.zeit === a.zeit) ? b.zeit : null,
        ort: ort.slice(0, 120), notiz: notiz.slice(0, 1000), wdh, ausnahmen: e.EXDATE.flatMap((x) => x.wert.split(',').map((w) => datumzeit({ param: x.param, wert: w }).tag)),
        personen: [...new Set(e.ATTENDEE.map((x) => entschaerfe(x.param.CN || '')).filter(Boolean))],
      };
      if (e['RECURRENCE-ID']) { ersetzt.push([t.uid, datumzeit(e['RECURRENCE-ID']).tag]); t.uid += `#${ersetzt.at(-1)[1]}`; t.wdh = null; }
      kalender.termine.push(t);
    } catch (fehler) {
      kalender.uebersprungen.push({ title: titel.slice(0, 120), date: /^\d{8}/.test(e.DTSTART?.wert || '') ? e.DTSTART.wert.replace(/^(\d{4})(\d\d)(\d\d).*/, '$1-$2-$3') : '', reason: fehler instanceof RangeError ? 'Zeitzone oder Datum unbekannt' : fehler.message });
    }
  }
  // Einzeln verschobene Termine einer Serie ersetzen dort ihren urspruenglichen Tag.
  for (const [uid, tag] of ersetzt) kalender.termine.find((t) => t.uid === uid && t.wdh)?.ausnahmen.push(tag);
  return kalender;
}

// Fuer "nur ab heute": null, wenn alles vorbei ist. Laufende Serien beginnen mit ihrem naechsten Termin.
function abTag(t, heute) {
  const dauer = tageZwischen(t.start, t.ende);
  if (!t.wdh) return t.ende >= heute ? t : null;
  for (let n = Math.max(letzteNummer(t.wdh, plusTage(heute, -dauer - 1)), 0); ; n++) {
    const tag = tagNummer(t.wdh, n);
    if (tag === null) return null;
    if (plusTage(tag, dauer) < heute || t.ausnahmen.includes(tag)) continue;
    return { ...t, start: tag, ende: plusTage(tag, dauer), wdh: { ...t.wdh, start: tag }, ausnahmen: t.ausnahmen.filter((x) => x > tag) };
  }
}

module.exports = { leseIcal, abTag };
