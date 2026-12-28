'use strict';
class ApiFehler extends Error {
  constructor(status, text) { super(text); this.status = status; }
}

function pflichttext(wert, maximum, bezeichnung) {
  const text = typeof wert === 'string' ? wert.trim() : '';
  if (!text) throw new ApiFehler(400, `Bitte ${bezeichnung} eingeben.`);
  if (text.length > maximum) throw new ApiFehler(400, `Höchstens ${maximum} Zeichen sind möglich.`);
  return text;
}

function freitext(wert, maximum) {
  const text = typeof wert === 'string' ? wert.trim() : '';
  if (text.length > maximum) throw new ApiFehler(400, `Höchstens ${maximum} Zeichen sind möglich.`);
  return text;
}

// Kalendertag ohne Uhrzeit und Zeitzone, oder null.
function datum(wert) {
  if (wert === '' || wert == null) return null;
  const tag = typeof wert === 'string' && /^20\d\d-\d\d-\d\d$/.test(wert) ? new Date(`${wert}T00:00:00Z`) : null;
  if (!tag || Number.isNaN(tag.getTime()) || tag.toISOString().slice(0, 10) !== wert) {
    throw new ApiFehler(400, 'Dieses Datum ist ungültig.');
  }
  return wert;
}

// Uhrzeit HH:MM oder null.
function uhrzeit(wert) {
  if (wert === '' || wert == null) return null;
  if (typeof wert !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(wert)) throw new ApiFehler(400, 'Diese Uhrzeit ist ungültig.');
  return wert;
}

function jaNein(wert) {
  if (typeof wert !== 'boolean') throw new ApiFehler(400, 'Ungültige Daten.');
  return wert;
}

module.exports = { ApiFehler, pflichttext, freitext, datum, uhrzeit, jaNein };
