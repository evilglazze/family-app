'use strict';
// Umzug aller Instanzen auf einen anderen Rechner und Einlesen aus der Kopie auf dem NAS.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Protokolle und Status aendern sich auch ohne Daten, das Verzeichnis selbst haelt den Umzug fest.
const OHNE = (teile) => ['protokoll', 'steuerung', 'laeufer.json'].includes(teile[1]) || ['verwaltung.json', 'zugang.txt', 'umzug.json', 'nas.json', 'updates'].includes(teile[0]);

async function summe(p) {
  const h = crypto.createHash('sha256');
  for await (const teil of fs.createReadStream(p)) h.update(teil);
  return h.digest('hex');
}
async function summenVon(ordner, ohne = () => false) {
  const alle = {};
  for (const e of await fs.promises.readdir(ordner, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const voll = path.join(e.parentPath, e.name);
    const teile = path.relative(ordner, voll).split(path.sep);
    if (!ohne(teile)) alle[teile.join('/')] = await summe(voll);
  }
  return alle;
}
const unterschiede = (soll, ist) => [...Object.keys(soll).filter((k) => soll[k] !== ist[k]), ...Object.keys(ist).filter((k) => !(k in soll))];
// Kopiert einen Ordner und vergleicht jede Datei.
async function kopiereGeprueft(von, nach) {
  await fs.promises.cp(von, nach, { recursive: true });
  if (unterschiede(await summenVon(von), await summenVon(nach)).length) throw new Error(`Kopie weicht ab: ${path.basename(von)}`);
}

module.exports = { OHNE, summenVon, unterschiede, kopiereGeprueft };
