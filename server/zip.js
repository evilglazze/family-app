'use strict';
const zlib = require('node:zlib');

// Schreibt ein ZIP ohne Komprimierung, Datei fuer Datei, ohne es im Speicher aufzubauen.
// "dateien": [{ name, groesse, zeit, lies() }]. Reicht bis knapp 4 GB.
const MAX = 0xf0000000;
const laengeVon = (dateien) => dateien.reduce((s, d) => s + 30 + 46 + 2 * Buffer.byteLength(d.name) + d.groesse, 22);

function kopf(d, crc, ort) {
  const name = Buffer.from(d.name);
  const utf8 = name.length === d.name.length ? 0 : 0x0800; // Umlaute im Namen
  const z = new Date(Math.max(d.zeit, 315619200000)); // ZIP kennt nichts vor 1980
  const uhr = (z.getHours() << 11) | (z.getMinutes() << 5) | (z.getSeconds() >> 1);
  const tag = ((z.getFullYear() - 1980) << 9) | ((z.getMonth() + 1) << 5) | z.getDate();
  const b = Buffer.alloc(ort === null ? 30 : 46);
  let p = 0;
  const w16 = (...x) => { for (const v of x) { b.writeUInt16LE(v, p); p += 2; } };
  const w32 = (...x) => { for (const v of x) { b.writeUInt32LE(v, p); p += 4; } };
  if (ort === null) { w32(0x04034b50); w16(20); } else { w32(0x02014b50); w16(20, 20); }
  w16(utf8, 0, uhr, tag);
  w32(crc, d.groesse, d.groesse);
  w16(name.length, 0);
  if (ort !== null) { w16(0, 0, 0); w32(0, ort); }
  return Buffer.concat([b, name]);
}

async function* zipTeile(dateien) {
  if (laengeVon(dateien) > MAX) throw new Error('Zu gross fuer ein ZIP');
  const verzeichnis = [];
  let ort = 0;
  for (const d of dateien) {
    const inhalt = await d.lies();
    if (inhalt.length !== d.groesse) throw new Error(`Groesse hat sich geaendert: ${d.name}`);
    const crc = zlib.crc32(inhalt);
    const k = kopf(d, crc, null);
    verzeichnis.push(kopf(d, crc, ort));
    ort += k.length + inhalt.length;
    yield k;
    yield inhalt;
  }
  const v = Buffer.concat(verzeichnis);
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(0x06054b50, 0);
  ende.writeUInt16LE(dateien.length, 8);
  ende.writeUInt16LE(dateien.length, 10);
  ende.writeUInt32LE(v.length, 12);
  ende.writeUInt32LE(ort, 16);
  yield v;
  yield ende;
}

module.exports = { zipTeile, laengeVon };
