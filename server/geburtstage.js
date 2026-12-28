'use strict';
const { ApiFehler } = require('./pruefe.js');
const { ortszeit } = require('./zeit.js');
const { tagNummer, letzteNummer } = require('./wiederholung.js');

// Ein Geburtstag ist eine jaehrliche Serie ab dem Tag der Geburt: Die Nummer der Ausfuehrung ist das Alter.
// Der 29. Februar faellt in anderen Jahren auf den 28.
const regel = (geboren) => ({ start: geboren, unit: 'year', every: 1, days: [], until: null });
// Ohne Jahr steht 2000 in der Datenbank, ein Schaltjahr. So bleibt auch der 29. Februar moeglich.
const JAHR_UNBEKANNT = '2000';

function geburtsdatum(wert) {
  if (wert === '' || wert == null) return null;
  const tag = typeof wert === 'string' && /^(19|20)\d\d-\d\d-\d\d$/.test(wert) ? new Date(`${wert}T00:00:00Z`) : null;
  if (!tag || Number.isNaN(tag.getTime()) || tag.toISOString().slice(0, 10) !== wert) throw new ApiFehler(400, 'Dieses Geburtsdatum ist ungültig.');
  if (wert > ortszeit(Date.now()).tag) throw new ApiFehler(400, 'Das Geburtsdatum liegt in der Zukunft.');
  return wert;
}

const alterAm = (geboren, tag) => Number(tag.slice(0, 4)) - Number(geboren.slice(0, 4));
const geburtstagText = (name, alter) => (alter ? `${name} wird ${alter}` : `Geburtstag von ${name}`);

function geburtstageZwischen(geboren, von, bis) {
  const tage = [];
  for (let n = Math.max(letzteNummer(regel(geboren), von), 0); ; n++) {
    const tag = tagNummer(regel(geboren), n);
    if (tag > bis) return tage;
    if (tag >= von) tage.push(tag);
  }
}

module.exports = { geburtsdatum, alterAm, geburtstagText, geburtstageZwischen, JAHR_UNBEKANNT };
