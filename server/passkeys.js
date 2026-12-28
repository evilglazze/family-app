'use strict';
const crypto = require('node:crypto');
const { ApiFehler, pflichttext } = require('./pruefe.js');

// Passkeys (WebAuthn): anmelden und bestaetigen mit Face ID, Fingerabdruck oder Geraetecode.
// Der Server kennt nur den oeffentlichen Schluessel. Biometrische Daten verlassen das Geraet nie.
const GUELTIG_MS = 5 * 60 * 1000;
const AUFGABEN_MAX = 1000;
const JE_PERSON = 10;
const ANWESEND = 0x01;
const GEPRUEFT = 0x04; // Face ID, Fingerabdruck oder Geraetecode
const MIT_SCHLUESSEL = 0x40;
// Verfahren nach COSE: ES256, EdDSA, RS256. Dazu die Pruefsumme der Unterschrift.
const VERFAHREN = { '-7': 'sha256', '-8': null, '-257': 'sha256' };

const sha256 = (x) => crypto.createHash('sha256').update(x).digest();
const falsch = () => new ApiFehler(403, 'Der Passkey wurde nicht angenommen. Bitte noch einmal versuchen.');
function roh(wert, max = 4096) {
  if (typeof wert !== 'string' || !wert || wert.length > max * 2 || !/^[\w-]+$/.test(wert)) throw falsch();
  return Buffer.from(wert, 'base64url');
}

// Liest CBOR, so weit Geraete es fuer Passkeys benutzen: Zahlen, Bytes, Text, Listen und Zuordnungen. Was danach kommt, bleibt unbeachtet.
function leseCbor(b) {
  let i = 0;
  const nimm = (n) => { if (i + n > b.length) throw falsch(); i += n; return b.subarray(i - n, i); };
  const wert = (tiefe) => {
    if (tiefe > 4) throw falsch();
    const [kopf] = nimm(1);
    const art = kopf >> 5;
    let n = kopf & 31;
    if (n >= 24 && n <= 26) n = nimm(2 ** (n - 24)).readUIntBE(0, 2 ** (n - 24)); else if (n > 26) throw falsch();
    if (art === 0) return n;
    if (art === 1) return -1 - n;
    if (art === 2) return nimm(n);
    if (art === 3) return nimm(n).toString('utf8');
    if (art === 4) return Array.from({ length: Math.min(n, b.length) }, () => wert(tiefe + 1));
    if (art !== 5) throw falsch();
    const liste = new Map();
    for (let k = 0; k < n; k++) {
      const name = wert(tiefe + 1);
      if (!['number', 'string'].includes(typeof name) || liste.has(name)) throw falsch();
      liste.set(name, wert(tiefe + 1));
    }
    return liste;
  };
  const ergebnis = wert(0);
  if (!(ergebnis instanceof Map)) throw falsch();
  return ergebnis;
}
// Den oeffentlichen Schluessel liest der Server selbst aus der Antwort des Geraets (COSE). getPublicKey() im Browser liefert auf manchen iPhones nichts.
function leseSchluessel(cose) {
  const x = (k) => { const b = cose.get(k); if (!Buffer.isBuffer(b)) throw falsch(); return b.toString('base64url'); };
  const verfahren = cose.get(3);
  const art = `${verfahren} ${cose.get(1)} ${cose.get(1) === 3 ? '' : cose.get(-1)}`;
  let jwk;
  if (art === '-7 2 1') jwk = { kty: 'EC', crv: 'P-256', x: x(-2), y: x(-3) };
  else if (art === '-8 1 6') jwk = { kty: 'OKP', crv: 'Ed25519', x: x(-2) };
  else if (art === '-257 3 ') jwk = { kty: 'RSA', n: x(-1), e: x(-2) };
  else throw falsch();
  let schluessel;
  try { schluessel = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { throw falsch(); }
  const { modulusLength } = schluessel.asymmetricKeyDetails;
  if (jwk.kty === 'RSA' && !(modulusLength >= 2048 && modulusLength <= 4096)) throw falsch();
  return { verfahren, spki: schluessel.export({ format: 'der', type: 'spki' }) };
}

function neuePasskeys({ db, uhr = Date.now }) {
  const aufgaben = new Map(); // Zufallswert -> { zweck, person, sitzung, bis }

  // Jede Aufgabe gilt einmal und nur fuer den Zweck, fuer den sie ausgestellt wurde.
  function neueAufgabe(zweck, sitzung) {
    for (const [k, a] of aufgaben) if (a.bis < uhr() || aufgaben.size >= AUFGABEN_MAX) aufgaben.delete(k); else break;
    const wert = crypto.randomBytes(32).toString('base64url');
    aufgaben.set(wert, { zweck, person: sitzung?.member.id ?? null, sitzung: sitzung?.sessionId ?? null, bis: uhr() + GUELTIG_MS });
    return wert;
  }

  // Prueft, was bei Einrichten und Benutzen gleich ist, und liefert die Rohdaten.
  function pruefeAntwort(ctx, c, art, zweck) {
    if (!c || typeof c !== 'object') throw falsch();
    const text = roh(c.clientData);
    // Beim Einrichten steckt authData in der Bescheinigung.
    const auth = art === 'webauthn.create' ? leseCbor(roh(c.attestation, 16384)).get('authData') : roh(c.authData);
    if (!Buffer.isBuffer(auth)) throw falsch();
    let d;
    try { d = JSON.parse(text.toString('utf8')); } catch { throw falsch(); }
    const a = aufgaben.get(d?.challenge);
    if (a) aufgaben.delete(d.challenge);
    if (!a || a.bis < uhr()) throw new ApiFehler(403, 'Das hat zu lange gedauert. Bitte noch einmal versuchen.');
    if (a.zweck !== zweck || a.person !== (ctx.sitzung?.member.id ?? null) || a.sitzung !== (ctx.sitzung?.sessionId ?? null)) throw falsch();
    // Die Herkunft der Anfrage hat app.js schon gegen die eigene Adresse geprueft.
    if (d.type !== art || d.origin !== ctx.herkunft || d.crossOrigin === true) throw falsch();
    if (auth.length < 37 || !auth.subarray(0, 32).equals(sha256(new URL(ctx.herkunft).hostname))) throw falsch();
    if ((auth[32] & (ANWESEND | GEPRUEFT)) !== (ANWESEND | GEPRUEFT)) throw falsch();
    return { text, auth };
  }

  // Liefert die Zeile des Passkeys, wenn die Unterschrift stimmt.
  function pruefe(ctx, c, zweck) {
    const { text, auth } = pruefeAntwort(ctx, c, 'webauthn.get', zweck);
    const p = db.prepare('SELECT * FROM passkeys WHERE credential_id = ?').get(roh(c.id).toString('base64url'));
    if (!p || (ctx.sitzung && p.member_id !== ctx.sitzung.member.id)) throw new ApiFehler(404, 'Diesen Passkey gibt es in der App nicht mehr. Bitte nimm dein Passwort.');
    const schluessel = crypto.createPublicKey({ key: Buffer.from(p.public_key, 'base64'), format: 'der', type: 'spki' });
    let stimmt = false;
    try { stimmt = crypto.verify(VERFAHREN[p.algorithm], Buffer.concat([auth, sha256(text)]), schluessel, roh(c.signature)); } catch { /* unlesbare Unterschrift */ }
    if (!stimmt) throw falsch();
    // Manche Geraete zaehlen mit. Ein kleinerer Stand deutet auf eine Kopie hin.
    const stand = auth.readUInt32BE(33);
    if ((stand || p.sign_count) && stand <= p.sign_count) throw falsch();
    db.prepare('UPDATE passkeys SET sign_count = ?, last_used = ? WHERE id = ?').run(stand, uhr(), p.id);
    return p;
  }

  return {
    gibtEs: () => Boolean(db.prepare('SELECT 1 FROM passkeys LIMIT 1').get()),
    hat: (person) => Boolean(db.prepare('SELECT 1 FROM passkeys WHERE member_id = ? LIMIT 1').get(person)),
    bestaetige: (ctx, c) => { pruefe(ctx, c, 'confirm'); },
    routen: ({ gebremst, bestaetige, melde, anmelden }) => ({
      // Schritt 1: Zufallswert holen, den das Geraet unterschreibt.
      'POST /api/passkeys/options': { offen: true, async lauf(ctx) {
        const zweck = ctx.daten.purpose;
        gebremst(ctx, 'passkey', 60);
        if (!['login', 'register', 'confirm'].includes(zweck)) throw new ApiFehler(400, 'Ungültige Daten.');
        if (zweck === 'login') return { challenge: neueAufgabe('login', null) };
        if (!ctx.sitzung) throw new ApiFehler(401, 'Bitte neu anmelden.');
        const ich = ctx.sitzung.member;
        const ids = db.prepare('SELECT credential_id AS id FROM passkeys WHERE member_id = ?').all(ich.id).map((z) => z.id);
        if (zweck === 'confirm') return { challenge: neueAufgabe('confirm', ctx.sitzung), ids };
        if (ids.length >= JE_PERSON) throw new ApiFehler(409, `Möglich sind höchstens ${JE_PERSON} Passkeys.`);
        // Ein Passkey oeffnet das Konto dauerhaft, deshalb vorher das Passwort.
        await bestaetige(ctx, ctx.daten.password);
        const konto = Buffer.from(`family-app:${ich.id}:${ich.created_at}`).toString('base64url');
        return { challenge: neueAufgabe('register', ctx.sitzung), ids, user: { id: konto, name: ich.username, displayName: ich.name } };
      } },

      'POST /api/passkeys/login': { offen: true, lauf(ctx) {
        gebremst(ctx, 'passkey-login', 30);
        // Eine alte Anmeldung auf diesem Geraet zaehlt hier nicht.
        const p = pruefe({ ...ctx, sitzung: null }, ctx.daten.credential, 'login');
        return anmelden(ctx, p.member_id);
      } },

      'GET /api/passkeys': { lauf: (ctx) => ({
        passkeys: db.prepare('SELECT id, name, created_at AS createdAt, last_used AS lastUsed FROM passkeys WHERE member_id = ? ORDER BY id').all(ctx.sitzung.member.id).map((z) => ({ ...z })),
      }) },

      'POST /api/passkeys': { lauf(ctx) {
        const c = ctx.daten.credential;
        const { auth } = pruefeAntwort(ctx, c, 'webauthn.create', 'register');
        const id = roh(c.id, 1023);
        if (!(auth[32] & MIT_SCHLUESSEL) || auth.length < 55 + id.length || auth.readUInt16BE(53) !== id.length || !auth.subarray(55, 55 + id.length).equals(id)) throw falsch();
        const { verfahren, spki } = leseSchluessel(leseCbor(auth.subarray(55 + id.length)));
        const name = pflichttext(ctx.daten.name, 40, 'einen Namen');
        const ich = ctx.sitzung.member.id;
        if (db.prepare('SELECT 1 FROM passkeys WHERE credential_id = ?').get(id.toString('base64url'))) throw new ApiFehler(409, 'Diesen Passkey gibt es schon.');
        db.prepare('INSERT INTO passkeys (member_id, credential_id, public_key, algorithm, sign_count, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(ich, id.toString('base64url'), spki.toString('base64'), verfahren, auth.readUInt32BE(33), name, uhr());
        melde(ich);
        return {};
      } },

      'DELETE /api/passkeys/:id': { lauf(ctx) {
        const ich = ctx.sitzung.member.id;
        const p = db.prepare('SELECT credential_id FROM passkeys WHERE id = ? AND member_id = ?').get(ctx.id, ich);
        if (!p) throw new ApiFehler(404, 'Diesen Passkey gibt es nicht mehr.');
        db.prepare('DELETE FROM passkeys WHERE id = ?').run(ctx.id);
        melde(ich);
        return { credentialId: p.credential_id };
      } },
    }),
  };
}

module.exports = { neuePasskeys, GUELTIG_MS };
