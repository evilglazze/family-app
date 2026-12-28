'use strict';
// Eine verschluesselte Instanz ist nach dem Neustart gesperrt: Der Server hat dann keinen Schluessel.
// Das erste angemeldete Geraet, ein Passwort oder der Notfallcode schliesst sie fuer alle auf.
const { ApiFehler } = require('./pruefe.js');
const { herkunftOk } = require('./herkunft.js');
const { neueBremse, neueSperre } = require('./auth.js');
const { leseJson, clientIp } = require('./app.js');
const { lesePaket, mitGeraet, mitPasswort, mitNotfallcode } = require('./tresor.js');

const GESPERRT = { setup: false, locked: true, encrypted: true, passkeys: false, me: null, board: null, hasBoards: false, sharedColor: null, push: { bereit: false, publicKey: null } };

// "oeffne(schluessel)" baut die App und liefert { api, hoch }.
// Ein Passwort wird hier mit allen Konten verglichen, deshalb gilt die Grenze fuer die ganze Familie.
const VERSUCHE = 50;

function neuesSchloss({ home, config, oeffne, sperre = neueSperre() }) {
  const paket = lesePaket(home);
  const bremse = neueBremse();
  sperre.beimLeeren(() => bremse.loescheArt('login'));
  let app = null;
  let reihe = Promise.resolve(); // Passwoerter einzeln probieren, jedes braucht viel Speicher

  function schliesseAuf(schluessel) {
    if (app || !schluessel) return app;
    try { app = oeffne(schluessel); } catch (fehler) {
      console.error('[Tresor] Aufschliessen fehlgeschlagen:', fehler);
      throw new ApiFehler(409, 'Die gespeicherten Daten sind beschädigt. Bitte wende dich an die Person, die den Server betreibt.');
    }
    return app;
  }
  function mitCookies(req) {
    for (const [, token] of (req.headers.cookie || '').matchAll(/(?:^|;\s*)(?:__Host-)?family_(?:session|board)=([\w-]+)/g)) {
      const s = mitGeraet(paket, token);
      if (s) return schliesseAuf(s);
    }
    return null;
  }
  const gebremst = (art, req, maximum) => { if (!bremse.versuch(`${art}|${clientIp(req, config.proxy)}`, maximum)) throw new ApiFehler(429, 'Zu viele Versuche. Bitte in 15 Minuten noch einmal probieren.'); };

  async function api(req, res, pfad) {
    if (!app) mitCookies(req);
    if (!app) {
      const name = `${req.method} ${pfad}`;
      if (name === 'GET /api/state') return GESPERRT;
      if (name !== 'POST /api/login' && name !== 'POST /api/emergency') throw new ApiFehler(401, 'Bitte neu anmelden.');
      if (!herkunftOk(req, config.publicUrl)) throw new ApiFehler(403, 'Anfrage von fremder Adresse abgelehnt.');
      const daten = await leseJson(req);
      req.gelesen = daten;
      if (name === 'POST /api/login') {
        gebremst('login', req, 20);
        if (!sperre.versuch('aufschliessen', VERSUCHE, true)) throw new ApiFehler(429, 'Zu viele Fehlversuche. Öffne die App auf einem Gerät, das schon angemeldet ist, oder benutze den Notfallcode.');
        const passwort = String(daten.password || '').slice(0, 200);
        const versuch = reihe.then(async () => { if (!app) schliesseAuf(await mitPasswort(paket, passwort)); });
        reihe = versuch.catch(() => {});
        await versuch;
        if (!app) throw new ApiFehler(401, 'Benutzername oder Passwort stimmt nicht.');
        sperre.loesche('aufschliessen');
      } else {
        gebremst('notfall', req, 10);
        if (!app) schliesseAuf(mitNotfallcode(paket, daten.code));
        if (!app) throw new ApiFehler(403, 'Der Notfallcode stimmt nicht.');
      }
    }
    return app.api(req, res, pfad);
  }
  return {
    api, schliesseAuf,
    hoch(req, socket, kopf) {
      try { if (!app) mitCookies(req); } catch { /* schon gemeldet */ }
      if (app) return app.hoch(req, socket, kopf);
      socket.on('error', () => socket.destroy());
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    },
  };
}

module.exports = { neuesSchloss };
