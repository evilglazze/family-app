'use strict';
const { plusTage } = require('./zeit.js');
const { wochentag } = require('./wiederholung.js');

const LAENDER = {
  'DE-BW': 'Baden-Württemberg', 'DE-BY': 'Bayern', 'DE-BE': 'Berlin', 'DE-BB': 'Brandenburg', 'DE-HB': 'Bremen', 'DE-HH': 'Hamburg',
  'DE-HE': 'Hessen', 'DE-MV': 'Mecklenburg-Vorpommern', 'DE-NI': 'Niedersachsen', 'DE-NW': 'Nordrhein-Westfalen', 'DE-RP': 'Rheinland-Pfalz',
  'DE-SL': 'Saarland', 'DE-SN': 'Sachsen', 'DE-ST': 'Sachsen-Anhalt', 'DE-SH': 'Schleswig-Holstein', 'DE-TH': 'Thüringen',
};

// Gregorianische Osterformel (Meeus/Jones/Butcher)
function ostersonntag(j) {
  const a = j % 19; const b = Math.floor(j / 100); const c = j % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const summe = h + l - 7 * m + 114;
  return `${j}-${String(Math.floor(summe / 31)).padStart(2, '0')}-${String((summe % 31) + 1).padStart(2, '0')}`;
}

// Nur landesweite Feiertage. Rein oertliche (z. B. Augsburg) fehlen bewusst.
function feiertageImJahr(jahr, land) {
  const ostern = ostersonntag(jahr);
  // Ohne Bundesland nur, was ueberall gilt.
  const in_ = (...laender) => laender.includes(land?.slice(3));
  let bussUndBettag = `${jahr}-11-22`;
  while (wochentag(bussUndBettag) !== 3) bussUndBettag = plusTage(bussUndBettag, -1);
  return [
    [`${jahr}-01-01`, 'Neujahr'],
    in_('BW', 'BY', 'ST') && [`${jahr}-01-06`, 'Heilige Drei Könige'],
    in_('BE', 'MV') && [`${jahr}-03-08`, 'Internationaler Frauentag'],
    [plusTage(ostern, -2), 'Karfreitag'],
    in_('BB') && [ostern, 'Ostersonntag'],
    [plusTage(ostern, 1), 'Ostermontag'],
    [`${jahr}-05-01`, 'Tag der Arbeit'],
    [plusTage(ostern, 39), 'Christi Himmelfahrt'],
    in_('BB') && [plusTage(ostern, 49), 'Pfingstsonntag'],
    [plusTage(ostern, 50), 'Pfingstmontag'],
    in_('BW', 'BY', 'HE', 'NW', 'RP', 'SL') && [plusTage(ostern, 60), 'Fronleichnam'],
    in_('SL') && [`${jahr}-08-15`, 'Mariä Himmelfahrt'],
    in_('TH') && [`${jahr}-09-20`, 'Weltkindertag'],
    [`${jahr}-10-03`, 'Tag der Deutschen Einheit'],
    in_('BB', 'HB', 'HH', 'MV', 'NI', 'SN', 'ST', 'SH', 'TH') && [`${jahr}-10-31`, 'Reformationstag'],
    in_('BW', 'BY', 'NW', 'RP', 'SL') && [`${jahr}-11-01`, 'Allerheiligen'],
    in_('SN') && [bussUndBettag, 'Buß- und Bettag'],
    [`${jahr}-12-25`, '1. Weihnachtstag'],
    [`${jahr}-12-26`, '2. Weihnachtstag'],
  ].filter(Boolean).map(([date, name]) => ({ date, name }));
}

function feiertage(von, bis, land) {
  const liste = [];
  for (let j = Number(von.slice(0, 4)); j <= Number(bis.slice(0, 4)); j++) liste.push(...feiertageImJahr(j, land));
  return liste.filter((f) => f.date >= von && f.date <= bis);
}

module.exports = { LAENDER, feiertage };
