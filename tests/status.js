'use strict';
// Liest steuerung/status.json. Der Waechter schreibt sie vielleicht gerade, dann ist sie einen Moment lang leer oder halb.
const fs = require('node:fs');

module.exports = function liesStatus(datei) {
  for (let n = 0; ; n++) {
    try { return JSON.parse(fs.readFileSync(datei, 'utf8')); } catch (fehler) {
      if (n > 100) throw fehler;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
};
