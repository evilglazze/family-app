'use strict';
// Spielt fuer Tests ein Geraet mit Passkeys nach.
const crypto = require('node:crypto');
const sha = (x) => crypto.createHash('sha256').update(x).digest();
const u = (b) => Buffer.from(b).toString('base64url');

function geraet(origin, art = 'ec') {
  const paar = art === 'ec' ? crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }) : art === 'rsa' ? crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }) : crypto.generateKeyPairSync('ed25519');
  const id = crypto.randomBytes(20);
  const kopf = (x) => { const z = Buffer.alloc(4); z.writeUInt32BE(x.stand ?? 0); return Buffer.concat([sha(x.rp ?? new URL(origin).hostname), Buffer.from([x.flags]), z]); };
  const text = (type, challenge, x) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...x.client }));
  // Der Schluessel, wie ihn ein echtes Geraet in seine Antwort schreibt.
  const zahl = (n, art = n < 0 ? 1 : 0, w = n < 0 ? -1 - n : n) => (w < 24 ? Buffer.from([art << 5 | w]) : w < 256 ? Buffer.from([art << 5 | 24, w]) : Buffer.from([art << 5 | 25, w >> 8, w & 255]));
  const wort = (t) => Buffer.concat([zahl(t.length, 3), Buffer.from(t)]);
  const alg = { ec: -7, rsa: -257, ed: -8 }[art];
  const cose = (p = paar.publicKey, verfahren = alg) => {
    const j = p.export({ format: 'jwk' });
    const liste = { ec: [[1, 2], [3, verfahren], [-1, 1], [-2, j.x], [-3, j.y]], ed: [[1, 1], [3, verfahren], [-1, 6], [-2, j.x]], rsa: [[1, 3], [3, verfahren], [-1, j.n], [-2, j.e]] }[art];
    return Buffer.concat([zahl(liste.length, 5), ...liste.flatMap(([k, w]) => { if (typeof w === 'number') return [zahl(k), zahl(w)]; const b = Buffer.from(w, 'base64url'); return [zahl(k), zahl(b.length, 2), b]; })]);
  };
  return {
    id: u(id), cose,
    neu(challenge, x = {}) {
      const laenge = Buffer.alloc(2); laenge.writeUInt16BE(id.length);
      const auth = Buffer.concat([kopf({ flags: 0x45, ...x }), Buffer.alloc(16), laenge, id, x.cose ?? cose(), x.danach ?? Buffer.alloc(0)]);
      return { id: u(id), clientData: u(text('webauthn.create', challenge, x)), attestation: u(x.roh ?? Buffer.concat([zahl(3, 5), wort('fmt'), wort('packed'),
        wort('attStmt'), zahl(2, 5), wort('alg'), zahl(-7), wort('x5c'), zahl(1, 4), zahl(300, 2), Buffer.alloc(300), wort('authData'), zahl(auth.length, 2), auth])) };
    },
    nutze(challenge, x = {}) {
      const c = text('webauthn.get', challenge, x); const a = kopf({ flags: 0x05, ...x });
      return { id: u(id), clientData: u(c), authData: u(a), signature: u(crypto.sign(art === 'ed' ? null : 'sha256', Buffer.concat([a, sha(c)]), paar.privateKey)) };
    },
  };
}
module.exports = { geraet };
