'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { hashPasswort, pruefePasswort, neueSitzung, leseSitzung, cookie, altGrenze, neueBremse, neueSperre } = require('./auth.js');
const { endpointErlaubt } = require('./push.js');
const { darfHerein, herkunftOk, absender, vomProxy, pruefeProtokoll } = require('./herkunft.js');
const { ApiFehler, jaNein, freitext } = require('./pruefe.js');
const { geburtsdatum } = require('./geburtstage.js');
const { einkaufRouten } = require('./listen.js');
const { todoRouten } = require('./todos.js');
const { aufraeumRouten } = require('./aufraeumen.js');
const { kategorieRouten } = require('./kategorien.js');
const { leseTafel, tafelCookie, merkeGesehen, tafelRouten } = require('./tafel.js');
const { importRouten } = require('./import.js');
const { infoRouten } = require('./infos.js');
const { neuePasskeys } = require('./passkeys.js');
const { packRouten } = require('./packlisten.js');
const { terminlistenRouten } = require('./terminlisten.js');
const { neueVorgaenge } = require('./vorgang.js');
const { einrichtRouten } = require('./einrichten.js');
const { einspielRouten } = require('./einspielen.js');
const { safeRouten } = require('./safe.js');
const { stundenplanRouten } = require('./stundenplan.js');
const { termine, terminRouten, TERMINFARBEN, gemeinsameFarbe, familienname } = require('./termine.js');

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPEN = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const KOPF = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; img-src 'self' blob:",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

// Nur diese Seite darf etwas Fremdes laden, naemlich die Google-Karte. Einbetten darf sie nur die App selbst.
const CSP_KARTE = "default-src 'none'; script-src 'self'; style-src 'self'; frame-src https://www.google.com https://maps.google.com; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

// Dateien, die der Service Worker fuer den Start ohne Verbindung vorhaelt. PDF.js nicht, Anhaenge gibt es nur online.
const inHuelle = (pfad) => !/^\/pdfjs\/|^\/(sw\.js|index\.html)$|\.txt$/.test(pfad);
async function serviceWorker(dateien) {
  const pfade = [...dateien.keys()].filter(inHuelle).sort();
  const summe = crypto.createHash('sha1');
  for (const p of pfade) summe.update(p).update(await fs.promises.readFile(dateien.get(p)));
  const vorlage = await fs.promises.readFile(dateien.get('/sw.js'), 'utf8');
  return Buffer.from(vorlage.replace("'__VERSION__'", JSON.stringify(summe.digest('hex').slice(0, 12))).replace("['__DATEIEN__']", JSON.stringify(pfade)));
}

function dateiliste() {
  const liste = new Map();
  for (const eintrag of fs.readdirSync(PUBLIC, { recursive: true, withFileTypes: true })) {
    if (!eintrag.isFile()) continue;
    const voll = path.join(eintrag.parentPath, eintrag.name);
    liste.set('/' + path.relative(PUBLIC, voll).split(path.sep).join('/'), voll);
  }
  liste.set('/', path.join(PUBLIC, 'index.html'));
  return liste;
}

// Hinter NGINX steht die echte Adresse als letzter Eintrag in X-Forwarded-For.
function clientIp(req, proxy = []) {
  let ip = absender(req);
  const vonProxy = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  if (net.isIP(vonProxy) && vomProxy(req, proxy)) ip = vonProxy;
  return net.isIPv6(ip) ? ip.split(':').slice(0, 4).join(':') : ip;
}

async function leseJson(req) {
  // Beim Aufschliessen einer verschluesselten Instanz ist der Inhalt schon gelesen.
  if (req.gelesen) return req.gelesen;
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new ApiFehler(415, 'JSON erwartet.');
  const teile = [];
  let laenge = 0;
  for await (const teil of req) {
    laenge += teil.length;
    if (laenge > 64 * 1024) throw new ApiFehler(413, 'Anfrage zu groß.');
    teile.push(teil);
  }
  try {
    const daten = JSON.parse(Buffer.concat(teile).toString('utf8') || '{}');
    if (daten && typeof daten === 'object' && !Array.isArray(daten)) return daten;
  } catch { /* faellt durch */ }
  throw new ApiFehler(400, 'Ungültige Daten.');
}

const pruefe = {
  name(wert) {
    const name = typeof wert === 'string' ? wert.trim() : '';
    if (!name || name.length > 40) throw new ApiFehler(400, 'Bitte einen Namen mit höchstens 40 Zeichen eingeben.');
    return name;
  },
  farbe(wert) {
    if (!TERMINFARBEN.includes(wert)) throw new ApiFehler(400, 'Bitte eine Farbe wählen.');
    return wert;
  },
  rolle(wert) {
    if (!['admin', 'member', 'child'].includes(wert)) throw new ApiFehler(400, 'Unbekannte Rolle.');
    return wert;
  },
  benutzer(wert) {
    const name = typeof wert === 'string' ? wert.trim().toLowerCase() : '';
    if (!/^[a-z0-9._-]{2,32}$/.test(name)) {
      throw new ApiFehler(400, 'Benutzername: 2 bis 32 Zeichen, nur a–z, 0–9, Punkt, Binde- und Unterstrich.');
    }
    return name;
  },
  passwort(wert) {
    if (typeof wert !== 'string' || wert.length < 10 || wert.length > 200) {
      throw new ApiFehler(400, 'Das Passwort braucht mindestens 10 Zeichen.');
    }
    return wert;
  },
};

// Liefert die Dateien der Oberflaeche aus und reicht alles unter /api/ an "api" weiter.
function neueAuslieferung({ config, api }) {
  const dateien = dateiliste();
  // Manche Safari-Versionen zaehlen wss:// nicht zu 'self', daher ausdruecklich.
  const csp = KOPF['Content-Security-Policy']
    + (config.publicUrl ? `; connect-src 'self' ${config.publicUrl.replace(/^http/, 'ws')}` : '');
  return async (req, res) => {
    for (const [name, wert] of Object.entries(KOPF)) res.setHeader(name, wert);
    res.setHeader('Content-Security-Policy', csp);
    pruefeProtokoll(req, config.proxy);
    const pfad = req.url.split('?')[0];
    if (pfad === '/karte.html') res.setHeader('Content-Security-Policy', CSP_KARTE);
    const json = (status, daten) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(daten));
    };
    try {
      // Daran erkennt die Verwaltung, ob die Subdomain bei genau dieser Instanz landet.
      // Fragt die Verwaltung ueber die Subdomain an, erfaehrt nur sie, von welcher Adresse der Proxy kommt.
      const probe = pfad === '/api/kennung' && 'x-forwarded-for' in req.headers && /^probe=([0-9a-f]{24})$/.exec(req.url.split('?')[1] || '')?.[1];
      if (probe) process.send?.({ probe, von: absender(req) });
      if (pfad === '/api/kennung') return json(200, { id: process.env.FAMILY_KENNUNG || null });
      // "kennung" bleibt offen: Nur so findet die Verwaltung die neue Adresse, wenn der Proxy umgezogen ist.
      if (!darfHerein(req, config)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
        return res.end('Diese App lässt sich nur über ihre Subdomain öffnen.');
      }
      if (pfad.startsWith('/api/')) {
        const antwort = await api(req, res, pfad);
        if (antwort.strom) {
          const { teile, laenge, typ, name } = antwort.strom;
          res.writeHead(200, { 'Content-Type': typ, 'Content-Length': laenge, 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="${name}"` });
          return await pipeline(Readable.from(teile), res);
        }
        if (!antwort.datei) return json(200, antwort);
        const { inhalt, typ, name } = antwort.datei;
        // Die App zeigt Bilder und PDF selbst an. Ruft jemand die Adresse direkt auf, laedt der Browser die Datei nur herunter.
        res.writeHead(200, {
          'Content-Type': typ, 'Content-Length': inhalt.length, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (z) => `%${z.charCodeAt(0).toString(16)}`)}`,
        });
        return res.end(inhalt);
      }
      const datei = dateien.get(pfad);
      if (!datei || (req.method !== 'GET' && req.method !== 'HEAD')) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Nicht gefunden');
      }
      const inhalt = pfad === '/sw.js' ? await serviceWorker(dateien) : await fs.promises.readFile(datei);
      const etag = `"${crypto.createHash('sha1').update(inhalt).digest('base64url')}"`;
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPEN[path.extname(datei)] || 'application/octet-stream', 'Content-Length': inhalt.length });
      res.end(req.method === 'HEAD' ? undefined : inhalt);
    } catch (fehler) {
      if (res.headersSent) { if (fehler.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`[Fehler] ${req.method} ${pfad}: ${fehler.message}`); return res.destroy(); }
      if (fehler instanceof ApiFehler) return json(fehler.status, { error: fehler.message });
      console.error(`[Fehler] ${req.method} ${pfad}:`, fehler);
      json(500, { error: 'Unerwarteter Fehler auf dem Server.' });
    }
  };
}

const KONTO_VERSUCHE = 20;

function neueApp({ db, push, live, config, setupCode, ferien, wetter, anhaenge, pinnwand, backup, sperre = neueSperre() }) {
  const bremse = neueBremse();
  sperre.beimLeeren(() => bremse.loescheArt('login'));
  altGrenze(db);
  const passkeys = neuePasskeys({ db });
  // Verschluesselte Instanz: Jedes Passwort kann nach einem Neustart aufschliessen.
  const wickle = async (passwort) => (db.tresor ? db.tresor.fuerPasswort(passwort) : null);
  const notfallOffen = () => Boolean(db.prepare("SELECT 1 FROM meta WHERE schluessel = 'notfall_offen'").get());
  const merkeOffen = () => db.prepare("INSERT OR IGNORE INTO meta (schluessel, wert) VALUES ('notfall_offen', '1')").run();

  const oeffentlich = (m) => ({ id: m.id, name: m.name, color: m.color, role: m.is_child ? 'child' : m.role, username: m.username });
  const eigen = (m) => ({ ...oeffentlich(m), hasPasskey: passkeys.hat(m.id), settings: { birthdays: m.birthday_reminders === 1, holidays: m.show_holidays === 1, vacations: m.show_vacations === 1, weeks: m.show_weeks === 1, tour: m.offer_tour === 1 } });
  const holeMitglied = (id) => {
    const m = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
    if (!m) throw new ApiFehler(404, 'Dieses Familienmitglied gibt es nicht mehr.');
    return m;
  };
  const istLeer = () => !db.prepare('SELECT 1 FROM members LIMIT 1').get();
  const benutzerFrei = (name, ausserId = 0) => {
    if (db.prepare('SELECT 1 FROM members WHERE username = ? AND id <> ?').get(name, ausserId)) {
      throw new ApiFehler(409, 'Dieser Benutzername ist schon vergeben.');
    }
  };
  const adminBleibt = () => {
    if (!db.prepare("SELECT 1 FROM members WHERE role = 'admin' AND password IS NOT NULL LIMIT 1").get()) {
      throw new ApiFehler(409, 'Mindestens eine Person mit Anmeldung muss die Familie verwalten können.');
    }
  };
  const gebremst = (ctx, art, maximum) => {
    const schluessel = `${art}|${ctx.ip}`;
    if (!bremse.versuch(schluessel, maximum)) {
      throw new ApiFehler(429, 'Zu viele Versuche. Bitte in 15 Minuten noch einmal probieren.');
    }
    return schluessel;
  };

  function pruefeCode(ctx, wert) {
    gebremst(ctx, 'setup', 10);
    // Der Code einer Einladung gilt laenger, daher auch ueber alle Adressen zusammen begrenzt.
    if (!bremse.versuch('setup|alle', 100)) throw new ApiFehler(429, 'Zu viele Versuche. Bitte in 15 Minuten noch einmal probieren.');
    if (!istLeer()) throw new ApiFehler(409, 'Die App ist schon eingerichtet.');
    const code = Buffer.from(String(wert || '').replace(/\s/g, ''));
    const soll = Buffer.from(setupCode);
    if (code.length !== soll.length || !crypto.timingSafeEqual(code, soll)) {
      throw new ApiFehler(403, 'Der Einrichtungscode stimmt nicht. Er steht in deiner Einladung oder im Fenster des Servers.');
    }
  }

  // Vor Folgenschwerem noch einmal das eigene Passwort oder ein Passkey.
  async function bestaetige(ctx, passwort) {
    if (ctx.daten.passkey) return passkeys.bestaetige(ctx, ctx.daten.passkey);
    const ich = ctx.sitzung.member;
    const schluessel = gebremst(ctx, `passwort:${ich.id}`, 8);
    if (!await pruefePasswort(String(passwort || '').slice(0, 200), ich.password)) throw new ApiFehler(403, 'Das Passwort stimmt nicht.');
    bremse.loeschen(schluessel);
  }

  const kalender = terminRouten({ db, live, push, ferien, anhaenge });
  const routen = {
    ...einkaufRouten({ db, live }),
    ...packRouten({ db, live }),
    ...terminlistenRouten({ db, live }),
    ...todoRouten({ db, live }),
    ...kategorieRouten({ db, live }),
    ...kalender,
    'GET /api/weather/events': wetter.terminRoute(kalender['GET /api/events']),
    ...anhaenge.routen,
    ...pinnwand.routen,
    ...infoRouten({ db, live, anhaenge }),
    ...importRouten({ db, live, anhaenge }),
    ...backup.routen,
    ...einspielRouten({ db, home: config.home, live, push, backup, bestaetige }),
    ...safeRouten({ db, live, anhaenge, bestaetige }),
    ...aufraeumRouten({ db, live, anhaenge, backup }),
    ...ferien.routen,
    'GET /api/settings': { admin: true, lauf(ctx) { const { settings } = ferien.routen['GET /api/settings'].lauf(ctx); return { settings: { ...settings, weatherPlace: wetter.ort(), weatherAlerts: wetter.warnungenAn() } }; } },
    ...wetter.routen,
    ...stundenplanRouten({ db, live, ferien }),
    ...passkeys.routen({ gebremst, bestaetige, melde: (id) => live.melde('members', [id]), anmelden(ctx, id) {
      ctx.setCookie(neueSitzung(db, id));
      return { me: oeffentlich(holeMitglied(id)) };
    } }),

    'GET /api/state': { offen: true, lauf: (ctx) => ({
      setup: istLeer(),
      encrypted: Boolean(db.tresor),
      // Der gezeigte Notfallcode wurde noch nicht als verwahrt bestaetigt.
      recoveryOpen: ctx.sitzung?.member.role === 'admin' && notfallOffen(),
      // Nur ob es welche gibt, damit die Anmeldung den Knopf zeigt.
      passkeys: passkeys.gibtEs(),
      me: ctx.sitzung ? eigen(ctx.sitzung.member) : null,
      board: !ctx.sitzung && ctx.tafel ? { name: ctx.tafel.name } : null,
      // Der Schalter am Termin erscheint nur, wenn es ueberhaupt eine Tafel gibt.
      hasBoards: Boolean(ctx.sitzung && db.prepare('SELECT 1 FROM boards LIMIT 1').get()),
      sharedColor: ctx.sitzung ? gemeinsameFarbe(db) : null,
      familyName: ctx.sitzung ? familienname(db) : null,
      push: { bereit: push.bereit, publicKey: push.publicKey },
    }) },

    // Gespeichert ohne "Familie" davor, das setzt die Anzeige selbst. Leer loescht den Namen.
    'PUT /api/family-name': { admin: true, lauf(ctx) {
      if (typeof ctx.daten.name !== 'string') throw new ApiFehler(400, 'Der Name fehlt.');
      const name = freitext(ctx.daten.name.replace(/\s+/g, ' '), 40).replace(/^familie(\s+|$)/i, '');
      if (name) db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('familienname', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(name);
      else db.prepare("DELETE FROM meta WHERE schluessel = 'familienname'").run();
      live.melde('members');
      return { familyName: name };
    } },

    'PUT /api/shared-color': { admin: true, lauf(ctx) {
      const { color } = ctx.daten;
      if (color !== 'none' && !TERMINFARBEN.includes(color)) throw new ApiFehler(400, 'Diese Farbe gibt es nicht.');
      db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('gemeinsame_farbe', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(color);
      // Laedt auf allen Geraeten den Zustand neu, auch auf der Familientafel.
      live.melde('members');
      return {};
    } },

    ...einrichtRouten({ db, home: config.home, live, bremse, pruefeCode, istLeer, pruefePasswortWunsch: pruefe.passwort, wickle, merkeOffen, oeffentlich }),
    'POST /api/setup': { offen: true, async lauf(ctx) {
      const d = ctx.daten;
      pruefeCode(ctx, d.code);
      const werte = [pruefe.name(d.name), pruefe.farbe(d.color), pruefe.benutzer(d.username)];
      const hash = await hashPasswort(pruefe.passwort(d.password));
      const wrap = await wickle(d.password);
      const id = db.transaktion(() => {
        if (!istLeer()) throw new ApiFehler(409, 'Die App ist schon eingerichtet.');
        return db.prepare("INSERT INTO members (name, color, role, username, password, key_wrap, created_at) VALUES (?, ?, 'admin', ?, ?, ?, ?)")
          .run(...werte, hash, wrap, Date.now()).lastInsertRowid;
      });
      ctx.setCookie(neueSitzung(db, id));
      if (db.tresor) merkeOffen();
      // Erst mit dem Notfallcode beginnt das Speichern auf der Platte.
      return { me: oeffentlich(holeMitglied(id)), ...(db.tresor && { recoveryCode: db.tresor.neuerNotfallcode() }) };
    } },

    'POST /api/login': { offen: true, async lauf(ctx) {
      const benutzer = String(ctx.daten.username || '').trim().toLowerCase().slice(0, 64);
      gebremst(ctx, 'login', 30);
      const schluessel = gebremst(ctx, `login:${benutzer}`, 8);
      const m = db.prepare('SELECT * FROM members WHERE username = ?').get(benutzer);
      // Gilt genauso fuer Namen, die es nicht gibt, sonst verriete die Meldung echte Konten.
      if (!sperre.versuch(`konto:${benutzer}`, KONTO_VERSUCHE, Boolean(m))) throw new ApiFehler(429, 'Zu viele Fehlversuche für dieses Konto. Melde dich mit einem Passkey an oder lass dir in der Verwaltung ein neues Passwort geben.');
      const stimmt = await pruefePasswort(String(ctx.daten.password || '').slice(0, 200), m?.password);
      if (!stimmt) throw new ApiFehler(401, 'Benutzername oder Passwort stimmt nicht.');
      bremse.loeschen(schluessel);
      sperre.loesche(`konto:${benutzer}`);
      if (db.tresor && !m.key_wrap) db.prepare('UPDATE members SET key_wrap = ? WHERE id = ? AND password = ?').run(await wickle(ctx.daten.password), m.id, m.password);
      ctx.setCookie(neueSitzung(db, m.id));
      return { me: oeffentlich(m) };
    } },

    // Nur verschluesselte Instanzen. Mit dem Notfallcode bekommt ein Konto, das die Familie verwaltet, ein neues Passwort.
    // Ohne "id" kommt nur die Auswahl der Konten zurueck.
    'POST /api/emergency': { offen: true, async lauf(ctx) {
      if (!db.tresor) throw new ApiFehler(404, 'Nicht gefunden.');
      const schluessel = gebremst(ctx, 'notfall', 10);
      if (!db.tresor.pruefeNotfallcode(ctx.daten.code)) throw new ApiFehler(403, 'Der Notfallcode stimmt nicht.');
      const konten = db.prepare("SELECT id, name, username FROM members WHERE role = 'admin' AND password IS NOT NULL ORDER BY id").all();
      if (ctx.daten.id === undefined) { bremse.loeschen(schluessel); return { members: konten }; }
      const konto = konten.find((k) => k.id === ctx.daten.id);
      if (!konto) throw new ApiFehler(404, 'Dieses Konto gibt es nicht mehr.');
      const hash = await hashPasswort(pruefe.passwort(ctx.daten.password));
      const wrap = await wickle(ctx.daten.password);
      db.transaktion(() => {
        db.prepare('UPDATE members SET password = ?, key_wrap = ? WHERE id = ?').run(hash, wrap, konto.id);
        db.prepare('DELETE FROM sessions WHERE member_id = ?').run(konto.id);
        db.prepare('DELETE FROM passkeys WHERE member_id = ?').run(konto.id);
      });
      bremse.loeschen(schluessel);
      sperre.loesche(`konto:${konto.username}`);
      ctx.setCookie(neueSitzung(db, konto.id));
      return { me: oeffentlich(holeMitglied(konto.id)) };
    } },
    'POST /api/recovery': { admin: true, async lauf(ctx) {
      if (!db.tresor) throw new ApiFehler(404, 'Nicht gefunden.');
      await bestaetige(ctx, ctx.daten.password);
      merkeOffen();
      return { recoveryCode: db.tresor.neuerNotfallcode() };
    } },
    'POST /api/recovery/confirm': { admin: true, lauf(ctx) {
      if (!db.tresor?.pruefeNotfallcode(ctx.daten.code)) throw new ApiFehler(409, 'Inzwischen gibt es einen neueren Notfallcode.');
      db.prepare("DELETE FROM meta WHERE schluessel = 'notfall_offen'").run();
      return {};
    } },

    'POST /api/logout': { lauf(ctx) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(ctx.sitzung.sessionId);
      ctx.setCookie('');
      return {};
    } },

    'POST /api/me/password': { async lauf(ctx) {
      const ich = ctx.sitzung.member;
      const schluessel = gebremst(ctx, `passwort:${ich.id}`, 8);
      if (!await pruefePasswort(String(ctx.daten.current || '').slice(0, 200), ich.password)) {
        throw new ApiFehler(403, 'Das bisherige Passwort stimmt nicht.');
      }
      bremse.loeschen(schluessel);
      const hash = await hashPasswort(pruefe.passwort(ctx.daten.password));
      const wrap = await wickle(ctx.daten.password);
      db.transaktion(() => {
        db.prepare('UPDATE members SET password = ?, key_wrap = ? WHERE id = ?').run(hash, wrap, ich.id);
        db.prepare('DELETE FROM sessions WHERE member_id = ? AND id <> ?').run(ich.id, ctx.sitzung.sessionId);
      });
      return {};
    } },

    'PUT /api/me/settings': { lauf(ctx) {
      const d = ctx.daten;
      // Aeltere, noch geoeffnete Apps schicken "weeks" oder "tour" nicht mit, dann bleibt es beim Bisherigen.
      const werte = [d.birthdays, d.holidays, d.vacations, d.weeks ?? ctx.sitzung.member.show_weeks === 1, d.tour ?? ctx.sitzung.member.offer_tour === 1].map((w) => (jaNein(w) ? 1 : 0));
      db.prepare('UPDATE members SET birthday_reminders = ?, show_holidays = ?, show_vacations = ?, show_weeks = ?, offer_tour = ? WHERE id = ?').run(...werte, ctx.sitzung.member.id);
      live.melde('members', [ctx.sitzung.member.id]);
      live.melde('events', [ctx.sitzung.member.id]);
      return {};
    } },

    // "reachable": Auf mindestens einem Geraet sind Benachrichtigungen eingeschaltet.
    'GET /api/members': { lauf: (ctx) => {
      const erreichbar = new Set(db.prepare(`SELECT DISTINCT s.member_id AS id FROM push_subscriptions p
        JOIN sessions s ON s.id = p.session_id WHERE s.expires_at > ?`).all(Date.now()).map((z) => z.id));
      return { members: db.prepare('SELECT * FROM members ORDER BY id').all().map((m) => ({
        ...oeffentlich(m), reachable: erreichbar.has(m.id), ...(ctx.sitzung.member.role === 'admin' && { birthDate: m.birth_date }),
      })) };
    } },

    'POST /api/members': { admin: true, async lauf(ctx) {
      const d = ctx.daten;
      const rolle = pruefe.rolle(d.role);
      // Kinder stehen in der Datenbank als Mitglied mit is_child = 1.
      const werte = [pruefe.name(d.name), pruefe.farbe(d.color), rolle === 'admin' ? 'admin' : 'member', rolle === 'child' ? 1 : 0];
      const geboren = geburtsdatum(d.birthDate);
      const benutzer = d.username ? pruefe.benutzer(d.username) : null;
      const hash = benutzer ? await hashPasswort(pruefe.passwort(d.password)) : null;
      const wrap = benutzer ? await wickle(d.password) : null;
      if (benutzer) benutzerFrei(benutzer);
      const id = db.prepare('INSERT INTO members (name, color, role, is_child, username, password, key_wrap, birth_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(...werte, benutzer, hash, wrap, geboren, Date.now()).lastInsertRowid;
      live.melde('members');
      if (geboren) live.melde('events');
      return { member: oeffentlich(holeMitglied(id)) };
    } },

    // Leerer Benutzername entfernt die Anmeldung, leeres Passwort laesst das bisherige bestehen.
    'PUT /api/members/:id': { admin: true, async lauf(ctx) {
      const d = ctx.daten;
      const rolle = pruefe.rolle(d.role);
      // Kinder stehen in der Datenbank als Mitglied mit is_child = 1.
      const werte = [pruefe.name(d.name), pruefe.farbe(d.color), rolle === 'admin' ? 'admin' : 'member', rolle === 'child' ? 1 : 0];
      const geboren = geburtsdatum(d.birthDate);
      const benutzer = d.username ? pruefe.benutzer(d.username) : null;
      const neu = benutzer && d.password ? await hashPasswort(pruefe.passwort(d.password)) : null;
      const neuWrap = neu ? await wickle(d.password) : null;
      db.transaktion(() => {
        const alt = holeMitglied(ctx.id);
        const hash = benutzer ? neu || alt.password : null;
        if (benutzer && !hash) throw new ApiFehler(400, 'Bitte ein Passwort für die Anmeldung festlegen.');
        if (benutzer) benutzerFrei(benutzer, ctx.id);
        db.prepare('UPDATE members SET name = ?, color = ?, role = ?, is_child = ?, username = ?, password = ?, key_wrap = ?, birth_date = ? WHERE id = ?')
          // Aeltere, noch geoeffnete Apps schicken kein Geburtsdatum mit.
          .run(...werte, benutzer, hash, neu ? neuWrap : hash && alt.key_wrap, d.birthDate === undefined ? alt.birth_date : geboren, ctx.id);
        adminBleibt();
        if (hash !== alt.password) {
          db.prepare('DELETE FROM sessions WHERE member_id = ? AND id <> ?')
            .run(ctx.id, hash ? ctx.sitzung.sessionId : 0);
          // Neues Passwort durch die Verwaltung oder Anmeldung entfernt: Auch bisherige Passkeys gelten nicht mehr.
          db.prepare('DELETE FROM passkeys WHERE member_id = ?').run(ctx.id);
        }
      });
      if (neu) sperre.loesche(`konto:${benutzer}`);
      live.melde('members');
      live.melde('notes'); // Wer verwaltet, darf loeschen
      live.melde('infos'); // Kinder sehen nicht alles
      live.melde('events'); // Wer Kind ist, aendert die Sichtbarkeit
      live.melde('safe', [ctx.id]);
      return { member: oeffentlich(holeMitglied(ctx.id)) };
    } },

    'DELETE /api/members/:id': { admin: true, lauf(ctx) {
      if (ctx.id === ctx.sitzung.member.id) throw new ApiFehler(409, 'Du kannst dich nicht selbst entfernen.');
      holeMitglied(ctx.id);
      const dateien = [];
      db.transaktion(() => {
        for (const id of termine({ db }).nurVon(ctx.id)) {
          dateien.push(...anhaenge.vonTermin(id).map((f) => f.id));
          db.prepare('DELETE FROM events WHERE id = ?').run(id);
        }
        db.prepare('DELETE FROM members WHERE id = ?').run(ctx.id);
      });
      anhaenge.loescheUnbenutzte(dateien);
      live.melde('members');
      live.melde('notes');
      live.melde('infos');
      live.melde('events');
      return {};
    } },

    'POST /api/push/subscribe': { lauf(ctx) {
      const { endpoint, keys } = ctx.daten;
      if (typeof endpoint !== 'string' || endpoint.length > 2000 || !endpointErlaubt(endpoint)) {
        throw new ApiFehler(400, 'Dieser Push-Dienst wird nicht unterstützt.');
      }
      const schluesselOk = (w, bytes) => typeof w === 'string' && Buffer.from(w, 'base64url').length === bytes;
      if (!schluesselOk(keys?.p256dh, 65) || !schluesselOk(keys?.auth, 16)) throw new ApiFehler(400, 'Ungültige Daten.');
      const neu = !db.prepare('SELECT 1 FROM push_subscriptions WHERE endpoint = ? AND session_id = ?').get(endpoint, ctx.sitzung.sessionId);
      db.transaktion(() => {
        db.prepare('DELETE FROM push_subscriptions WHERE session_id = ?').run(ctx.sitzung.sessionId);
        db.prepare('INSERT OR REPLACE INTO push_subscriptions (endpoint, session_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(endpoint, ctx.sitzung.sessionId, keys.p256dh, keys.auth, Date.now());
      });
      if (neu) live.melde('members');
      return {};
    } },

    'POST /api/push/unsubscribe': { lauf(ctx) {
      db.prepare('DELETE FROM push_subscriptions WHERE session_id = ?').run(ctx.sitzung.sessionId);
      live.melde('members');
      return {};
    } },

    'POST /api/push/test': { async lauf(ctx) {
      if (!push.bereit) throw new ApiFehler(409, 'In config.json fehlt die https-Adresse (publicUrl).');
      const { sessionId, member } = ctx.sitzung;
      const abos = () => db.prepare('SELECT * FROM push_subscriptions WHERE session_id = ?').all(sessionId);
      if (!abos().length) throw new ApiFehler(409, 'Auf diesem Gerät sind Benachrichtigungen noch nicht eingeschaltet.');
      const inhalt = { title: 'Family App', body: `Hallo ${member.name}, Benachrichtigungen funktionieren.` };
      if (ctx.daten.delay) {
        setTimeout(() => push.senden(abos(), inhalt), 10000).unref();
        return {};
      }
      const ergebnis = await push.senden(abos(), inhalt);
      if (!ergebnis.erfolgreich) throw new ApiFehler(502, ergebnis.fehler);
      return {};
    } },
  };

  const vorgaenge = neueVorgaenge();
  async function api(req, res, pfad) {
    const mitId = /\/(\d{1,9})(?=\/|$)/.exec(pfad);
    const name = `${req.method} ${mitId ? pfad.replace(mitId[0], '/:id') : pfad}`;
    const route = Object.hasOwn(routen, name) ? routen[name] : null;
    if (!route) throw new ApiFehler(404, 'Nicht gefunden.');
    if (req.method !== 'GET' && !herkunftOk(req, config.publicUrl)) throw new ApiFehler(403, 'Anfrage von fremder Adresse abgelehnt.');

    const sicher = req.headers['x-forwarded-proto'] === 'https';
    const ctx = {
      ip: clientIp(req, config.proxy),
      id: mitId ? Number(mitId[1]) : null,
      query: new URLSearchParams(req.url.split('?')[1] || ''),
      sitzung: leseSitzung(db, req),
      nachweis: req.headers['x-safe'],
      herkunft: req.headers.origin,
      tafel: route.tafel || route.offen ? leseTafel(db, req) : null,
      loeseBremse: (schluessel) => bremse.loeschen(schluessel),
      setTafelCookie: (token) => res.setHeader('Set-Cookie', tafelCookie(token, sicher)),
      setCookie: (token) => res.setHeader('Set-Cookie', cookie(token, sicher)),
    };
    if (route.tafel) {
      if (!ctx.tafel) throw new ApiFehler(401, 'Diese Tafel ist nicht mehr verbunden.');
      merkeGesehen(db, ctx.tafel);
      ctx.setTafelCookie(ctx.tafel.token);
      ctx.daten = req.method === 'GET' ? {} : await leseJson(req);
      return route.lauf(ctx);
    }
    if (!route.offen && !ctx.sitzung) throw new ApiFehler(401, 'Bitte neu anmelden.');
    if (route.admin && ctx.sitzung.member.role !== 'admin') {
      throw new ApiFehler(403, 'Das darf nur, wer die Familie verwaltet.');
    }
    if (ctx.sitzung?.verlaengern) ctx.setCookie(ctx.sitzung.token);
    // Uploads liest die Route selbst, erst nach Anmeldung und Herkunftspruefung.
    if (route.datei) ctx.req = req;
    else {
      ctx.daten = req.method === 'GET' ? {} : await leseJson(req);
      if (req.method !== 'GET' && ctx.sitzung) return vorgaenge(ctx.sitzung.sessionId, req.headers['x-vorgang'], `${req.method} ${pfad} ${JSON.stringify(ctx.daten)}`, () => route.lauf(ctx));
    }
    return route.lauf(ctx);
  }

  Object.assign(routen, tafelRouten({ db, live, wetter, gebremst, quellen: routen }));

  return Object.assign(neueAuslieferung({ config, api }), { api });
}

module.exports = { neueApp, neueAuslieferung, leseJson, clientIp };
