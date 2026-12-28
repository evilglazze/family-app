'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SITZUNG_MS = 180 * 24 * 3600 * 1000;
const COOKIE = 'family_session';
const SPERRE_MS = 24 * 3600 * 1000;
const SPERRE_PLATZ = 5000;

async function hashPasswort(passwort) {
  const salz = crypto.randomBytes(16);
  const hash = await scrypt(passwort.normalize('NFKC'), salz, 32, SCRYPT);
  return `${salz.toString('base64')}:${hash.toString('base64')}`;
}

const ATTRAPPE = `${Buffer.alloc(16).toString('base64')}:${Buffer.alloc(32).toString('base64')}`;

// Rechnet auch ohne gespeicherten Hash, damit die Antwortzeit keine Benutzernamen verraet.
async function pruefePasswort(passwort, gespeichert) {
  const [salz, soll] = (gespeichert || ATTRAPPE).split(':').map((t) => Buffer.from(t, 'base64'));
  const ist = await scrypt(passwort.normalize('NFKC'), salz, 32, SCRYPT);
  return crypto.timingSafeEqual(ist, soll) && Boolean(gespeichert);
}

const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

function neueSitzung(db, memberId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, member_id, expires_at, key_wrap) VALUES (?, ?, ?, ?)')
    .run(tokenHash(token), memberId, Date.now() + SITZUNG_MS, db.tresor?.fuerGeraet(token) ?? null);
  return token;
}

// Ueber HTTPS heissen Cookies "__Host-...". Solche nimmt der Browser nur von genau dieser Subdomain an,
// eine andere Seite unter derselben Domain kann sie nicht unterschieben.
const ueberHttps = (req) => req.headers['x-forwarded-proto'] === 'https';
function setzeCookie(name, token, dauer, sicher) {
  const eines = (n, wert, alter) => `${n}=${wert}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${alter}${sicher ? '; Secure' : ''}`;
  if (!sicher) return eines(name, token, token ? dauer : 0);
  // Beim Abmelden verschwindet auch ein Cookie aus der Zeit vor 0.42.0.
  return token ? eines(`__Host-${name}`, token, dauer) : [eines(`__Host-${name}`, '', 0), eines(name, '', 0)];
}
// Der alte Name gilt ueber HTTPS nur noch fuer Anmeldungen, die es vor dem Update schon gab. "tabelle" nennt, wo sie stehen.
function altGrenze(db) {
  const da = db.prepare("SELECT wert FROM meta WHERE schluessel = 'alte_cookies'").get();
  if (da) return JSON.parse(da.wert);
  const hoechste = (tabelle) => db.prepare(`SELECT coalesce(max(id), 0) AS n FROM ${tabelle}`).get().n;
  const grenze = { sessions: hoechste('sessions'), boards: hoechste('boards') };
  db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('alte_cookies', ?)").run(JSON.stringify(grenze));
  return grenze;
}
function leseCookie(req, name) {
  const wert = (n) => new RegExp(`(?:^|;\\s*)${n}=([\\w-]+)`).exec(req.headers.cookie || '')?.[1];
  const neu = wert(`__Host-${name}`);
  if (neu) return { token: neu, alt: false };
  const token = wert(name);
  return token ? { token, alt: ueberHttps(req) } : null;
}

function leseSitzung(db, req) {
  const c = leseCookie(req, COOKIE);
  if (!c) return null;
  const zeile = db.prepare(`SELECT s.id AS session_id, s.expires_at, m.* FROM sessions s
    JOIN members m ON m.id = s.member_id WHERE s.token_hash = ? AND s.expires_at > ?`)
    .get(tokenHash(c.token), Date.now());
  if (!zeile || (c.alt && zeile.session_id > altGrenze(db).sessions)) return null;
  // Aktive Nutzung verlaengert die Anmeldung, hoechstens einmal pro Tag.
  const verlaengern = zeile.expires_at < Date.now() + SITZUNG_MS - 24 * 3600 * 1000;
  if (verlaengern) {
    db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(Date.now() + SITZUNG_MS, zeile.session_id);
  }
  return { sessionId: zeile.session_id, member: zeile, token: c.token, verlaengern: verlaengern || c.alt };
}

const cookie = (token, sicher) => setzeCookie(COOKIE, token, SITZUNG_MS / 1000, sicher);

// Zaehlt Fehlversuche im Speicher, je Schluessel in einem 15-Minuten-Fenster.
function neueBremse(fenster = 15 * 60 * 1000) {
  const zaehler = new Map();
  return {
    versuch(schluessel, maximum) {
      const jetzt = Date.now();
      if (zaehler.size > 5000) {
        for (const [k, v] of zaehler) if (v.bis < jetzt) zaehler.delete(k);
      }
      let eintrag = zaehler.get(schluessel);
      if (!eintrag || eintrag.bis < jetzt) {
        eintrag = { anzahl: 0, bis: jetzt + fenster };
        zaehler.set(schluessel, eintrag);
      }
      eintrag.anzahl++;
      return eintrag.anzahl <= maximum;
    },
    loeschen(schluessel) { zaehler.delete(schluessel); },
    loescheArt(art) { for (const k of zaehler.keys()) if (k.startsWith(art)) zaehler.delete(k); },
  };
}

// Zaehlt Fehlversuche je Konto ueber alle Adressen, jeder verfaellt nach 24 Stunden. Nur im Speicher.
// Ein Versuch zaehlt schon vor der Pruefung, sonst kaemen gleichzeitige Anfragen an der Grenze vorbei.
function neueSperre() {
  const konten = new Map(); // Schluessel -> { zeiten, echt }
  const beimLeeren = [];
  const frisch = (k) => (k?.zeiten || []).filter((z) => z > Date.now() - SPERRE_MS);
  function machePlatz() {
    if (konten.size < SPERRE_PLATZ) return;
    for (const [n, k] of konten) if (!frisch(k).length) konten.delete(n);
    // Ausgedachte Namen duerfen keine echten Konten verdraengen.
    for (const [n, k] of konten) { if (konten.size < SPERRE_PLATZ) return; if (!k.echt) konten.delete(n); }
  }
  return {
    versuch(name, maximum, echt) {
      const zeiten = frisch(konten.get(name));
      if (zeiten.length >= maximum) return false;
      if (!konten.has(name)) machePlatz();
      konten.set(name, { zeiten: [...zeiten, Date.now()], echt });
      return true;
    },
    loesche(name) { konten.delete(name); },
    beimLeeren(f) { beimLeeren.push(f); },
    leere() { konten.clear(); for (const f of beimLeeren) f(); },
  };
}

module.exports = { hashPasswort, pruefePasswort, neueSitzung, leseSitzung, cookie, setzeCookie, leseCookie, altGrenze, neueBremse, neueSperre };
