'use strict';
// Dateien nur im Speicher.
const dateien = new Map();
const fehlt = () => Object.assign(new Error('fehlt'), { code: 'ENOENT' });
const fs = {
  dateien, mkdirSync() {}, readdirSync: () => [], existsSync: (p) => dateien.has(p), rmSync(p) { dateien.delete(p); },
  readFileSync(p) { if (!dateien.has(p)) throw fehlt(); return dateien.get(p); }, writeFileSync(p, x) { dateien.set(p, Buffer.from(x)); },
  promises: { async readFile(p) { return fs.readFileSync(p); }, async writeFile(p, x) { fs.writeFileSync(p, x); }, async rm(p) { dateien.delete(p); } },
};
module.exports = fs;
