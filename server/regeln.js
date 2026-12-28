'use strict';
// Gemeinsame Regeln fuer Aufgaben und Termine: Wiederholung und Erinnerung.
// Beide liefern Zeilen mit due_date, due_time, repeat_*, remind und remind_since.
const { ApiFehler, datum, uhrzeit } = require('./pruefe.js');
const { plusTage, tageZwischen, zeitpunkt } = require('./zeit.js');

const EINHEITEN = ['day', 'week', 'month', 'year'];
const VORLAUF = /^m(0|15|30|60|1440)$/;
const TAGE_VORHER = /^d(\d{1,3})-(\d\d:\d\d)$/;
const FEST = /^a-(\d{4}-\d\d-\d\d)T(\d\d:\d\d)$/;

const regelVon = (t) => t.repeat_unit && {
  start: t.due_date, unit: t.repeat_unit, every: t.repeat_every,
  days: t.repeat_days ? t.repeat_days.split(',').map(Number) : [], until: t.repeat_until,
};

// Geburtstage haben feste Erinnerungen: am Vorabend und am Morgen.
const GEBURTSTAG = ['d1-18:00', 'd0-08:00'];
// Wartung: eine Woche vorher und am Tag selbst.
const WARTUNG = ['d7-08:00', 'd0-08:00'];
const codesVon = (remind) => (remind === 'birthday' ? GEBURTSTAG : remind === 'upkeep' ? WARTUNG : [remind]);

// Erinnerungen als kurzer Text:
//   m15        15 Minuten vor der Faelligkeit (m1440: am Vortag zur selben Uhrzeit)
//   d1-18:00   einen Tag vorher um 18:00
//   birthday, upkeep   feste Erinnerungen fuer Geburtstage und Wartung, siehe codesVon()
//   a-2027-01-05T17:00  fester Zeitpunkt, nur ohne Wiederholung
function erinnerungsZeit(code, tag, zeit) {
  let m;
  if ((m = VORLAUF.exec(code))) {
    const minuten = Number(m[1]);
    return minuten === 1440 ? zeitpunkt(plusTage(tag, -1), zeit) : zeitpunkt(tag, zeit) - minuten * 60000;
  }
  if ((m = TAGE_VORHER.exec(code))) return zeitpunkt(plusTage(tag, -Number(m[1])), m[2]);
  if ((m = FEST.exec(code))) return zeitpunkt(m[1], m[2]);
  return null;
}

function leseWiederholung(d, tag) {
  if (d.repeat == null) return null;
  const { unit, every, days, until } = d.repeat;
  if (!EINHEITEN.includes(unit) || !Number.isInteger(every) || every < 1 || every > 99) throw new ApiFehler(400, 'Diese Wiederholung ist ungültig.');
  if (!tag) throw new ApiFehler(400, 'Für eine Wiederholung bitte ein Datum wählen.');
  let tage = [];
  if (unit === 'week') {
    if (!Array.isArray(days) || !days.every((t) => Number.isInteger(t) && t >= 1 && t <= 7)) throw new ApiFehler(400, 'Ungültige Daten.');
    tage = [...new Set(days)].sort();
    if (!tage.length) throw new ApiFehler(400, 'Bitte mindestens einen Wochentag wählen.');
  }
  return { unit, every, days: tage.join(','), until: datum(until) };
}

// "bezug" ist der Tag, auf den sich ein eigener Zeitpunkt bezieht. "bisher" darf in der
// Vergangenheit liegen, damit sich alte Eintraege noch bearbeiten lassen.
function leseErinnerung(d, { serie, bezug, zeit, bisher, vergangenesErlaubt }) {
  const code = d.remind || null;
  if (code === null) return null;
  if (code === 'custom') {
    const eTag = datum(d.remindDate);
    const eZeit = uhrzeit(d.remindTime);
    if (!eTag || !eZeit) throw new ApiFehler(400, 'Bitte Datum und Uhrzeit für die Erinnerung wählen.');
    if (serie) {
      const tage = tageZwischen(eTag, bezug);
      if (tage < 0 || tage > 365) throw new ApiFehler(400, 'Die Erinnerung muss am selben Tag oder davor liegen.');
      return `d${tage}-${eZeit}`;
    }
    const fest = `a-${eTag}T${eZeit}`;
    if (fest !== bisher && !vergangenesErlaubt && zeitpunkt(eTag, eZeit) < Date.now() - 60000) {
      throw new ApiFehler(400, 'Der Zeitpunkt für die Erinnerung ist schon vorbei.');
    }
    return fest;
  }
  if (typeof code !== 'string' || !(VORLAUF.test(code) || code === 'd0-08:00' || code === 'd1-18:00')) {
    throw new ApiFehler(400, 'Diese Erinnerung ist ungültig.');
  }
  if (!bezug || (VORLAUF.test(code) && !zeit)) throw new ApiFehler(400, 'Für diese Erinnerung fehlt Datum oder Uhrzeit.');
  return code;
}

module.exports = { regelVon, codesVon, erinnerungsZeit, leseWiederholung, leseErinnerung, TAGE_VORHER, VORLAUF };
