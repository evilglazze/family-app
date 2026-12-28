'use strict';
// Ersatz fuer node:crypto in der Demo. Hier gibt es nichts zu schuetzen, die Daten sind erfunden und nur im Speicher.
const K = new Uint32Array(64); const H0 = new Uint32Array(8);
{ let n = 0; for (let p = 2; n < 64; p++) { let prim = true; for (let i = 2; i * i <= p; i++) if (p % i === 0) prim = false; if (!prim) continue; if (n < 8) H0[n] = (Math.sqrt(p) % 1) * 2 ** 32; K[n++] = (Math.cbrt(p) % 1) * 2 ** 32; } }
function sha256(ein) {
  const l = ein.length; const b = new Uint8Array(((l + 72) >> 6) << 6); b.set(ein); b[l] = 128; new DataView(b.buffer).setUint32(b.length - 4, l * 8);
  const H = H0.slice(); const w = new Uint32Array(64); const v = new DataView(b.buffer); const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < b.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) { const x = w[i - 15], y = w[i - 2]; w[i] = w[i - 16] + (r(x, 7) ^ r(x, 18) ^ (x >>> 3)) + w[i - 7] + (r(y, 17) ^ r(y, 19) ^ (y >>> 10)); }
    let [a, c, d, e, f, g, h, j] = H;
    for (let i = 0; i < 64; i++) { const t = (j + (r(f, 6) ^ r(f, 11) ^ r(f, 25)) + ((f & g) ^ (~f & h)) + K[i] + w[i]) | 0; const u = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & c) ^ (a & d) ^ (c & d))) | 0; j = h; h = g; g = f; f = (e + t) | 0; e = d; d = c; c = a; a = (t + u) | 0; }
    [a, c, d, e, f, g, h, j].forEach((x, i) => { H[i] += x; });
  }
  const aus = Buffer.alloc(32); H.forEach((x, i) => aus.writeUInt32BE(x, i * 4)); return aus;
}
const randomBytes = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
module.exports = {
  randomBytes,
  randomInt: (a, b) => { const [von, bis] = b === undefined ? [0, a] : [a, b]; return von + Math.floor(Math.random() * (bis - von)); },
  createHash() { const t = []; return { update(x) { t.push(Buffer.from(x)); return this; }, digest(art) { const d = sha256(Buffer.concat(t)); return art ? d.toString(art) : d; } }; },
  timingSafeEqual: (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0,
  scrypt(p, s, n, o, f) { f(null, sha256(Buffer.concat([Buffer.from(p), Buffer.from(s)])).subarray(0, n)); },
};
