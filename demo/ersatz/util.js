'use strict';
module.exports = { promisify: (f) => (...a) => new Promise((ok, nein) => { f(...a, (e, w) => (e ? nein(e) : ok(w))); }) };
