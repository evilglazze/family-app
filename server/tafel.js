'use strict';
const crypto = require('node:crypto');
const { ApiFehler, pflichttext, freitext, jaNein, datum } = require('./pruefe.js');
const { plusTage, ortszeit } = require('./zeit.js');
const { wochentag } = require('./wiederholung.js');
const { gemeinsameFarbe, familienname } = require('./termine.js');
const { setzeCookie, leseCookie, altGrenze } = require('./auth.js');

// Familientafel: ein Geraet im Haus ohne Benutzer. Es bekommt die Uebersicht zum Ansehen und darf nur
// Artikel freigegebener Einkaufslisten aendern. Keine andere Route nimmt seine Anmeldung an.
const COOKIE = 'family_board';
const COOKIE_TAGE = 400; // laenger erlauben Browser nicht, jeder Abruf verlaengert
const CODE_MS = 15 * 60 * 1000;
const HOECHSTENS = 20;
const GESEHEN_MS = 5 * 60 * 1000;
const TERMINE_TAGE = 7;
const GEBURTSTAGE_TAGE = 14;
const FREI_TAGE = 30;
// So weit laesst sich im Kalender der Tafel blaettern, in Monaten.
const KALENDER_MONATE = [-12, 24];
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

function leseTafel(db, req) {
  const c = leseCookie(req, COOKIE);
  if (!c) return null;
  const z = db.prepare('SELECT id, name, last_seen, show_contacts FROM boards WHERE token_hash = ?').get(hash(c.token));
  return z && !(c.alt && z.id > altGrenze(db).boards) ? { ...z, token: c.token } : null;
}
// Von hier aus rechnet "Route anzeigen" auf der Tafel. Nur Verwaltung und Tafel bekommen die Adresse.
const startadresse = (db) => db.prepare("SELECT wert FROM meta WHERE schluessel = 'startadresse'").get()?.wert ?? '';
const tafelCookie = (token, sicher) => setzeCookie(COOKIE, token, COOKIE_TAGE * 24 * 3600, sicher);
function merkeGesehen(db, tafel) {
  if (Date.now() - (tafel.last_seen || 0) > GESEHEN_MS) db.prepare('UPDATE boards SET last_seen = ? WHERE id = ?').run(Date.now(), tafel.id);
}

function tafelRouten({ db, live, wetter, gebremst, quellen }) {
  // Sieht wie jemand, der verwaltet. Privates und Ausgeblendetes faellt danach heraus.
  const LESER = { id: 0, role: 'admin', is_child: 0, show_holidays: 1, show_vacations: 1 };
  const rufe = (name, query = {}) => quellen[name].lauf({ daten: {}, id: null, query: new URLSearchParams(query), sitzung: { member: LESER } });
  const heute = () => ortszeit(Date.now()).tag;
  function pruefeMonat(monat) {
    const nummer = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
    const abstand = nummer(monat) - nummer(heute());
    if (abstand < KALENDER_MONATE[0] || abstand > KALENDER_MONATE[1]) throw new ApiFehler(400, 'So weit reicht der Kalender der Familientafel nicht.');
  }
  const sichtbar = (e) => !e.private && !e.hideOnBoard;

  // Nur diese Felder eines Termins verlassen den Server. Von Anhaengen geht nur die Anzahl hinaus.
  function terminAusgabe() {
    const listen = rufe('GET /api/shopping').lists.filter((l) => l.onBoard);
    const kategorien = new Map(rufe('GET /api/categories').categories.map((k) => [k.id, k.name]));
    return (e) => ({
      id: e.id, title: e.title, birthday: e.birthday ? { member: e.birthday.member ?? null } : null, start: e.start, startTime: e.startTime, end: e.end, endTime: e.endTime,
      place: e.place, members: e.members, pickupMember: e.pickupMember, pickupText: e.pickupText,
      category: e.birthday || !e.category ? null : kategorien.get(e.category) ?? null, color: e.color, note: e.note, repeat: e.repeat, files: e.files.length,
      // Nur Einkaufslisten, die selbst auf der Tafel stehen.
      lists: listen.filter((l) => l.events.some((x) => x.id === e.id)).map((l) => ({ id: l.id, name: l.name })),
    });
  }

  // Alle offenen Aufgaben, dazu getrennt, was heute abgehakt wurde. Ist eine Wiederholung heute erledigt, folgt die naechste erst morgen.
  function aufgabenAusgabe(tag, listen) {
    const alle = rufe('GET /api/todos').todos.filter((t) => !t.hideOnBoard);
    const erledigt = alle.filter((t) => t.done && ortszeit(t.doneAt).tag === tag);
    const fertig = new Set(erledigt.map((t) => t.id));
    const ausgabe = (t) => ({ id: t.id, title: t.title, due: t.due, dueTime: t.dueTime, assignees: t.assignees, note: t.note, repeat: t.repeat, rotate: Boolean(t.rotate),
      lists: listen.filter((l) => t.lists.includes(l.id)).map((l) => ({ id: l.id, name: l.name })) });
    return { todos: alle.filter((t) => !t.done && !(fertig.has(t.id) && t.due > tag)).map(ausgabe), todosDone: erledigt.map(ausgabe) };
  }

  const hole = (id) => {
    const z = db.prepare('SELECT * FROM boards WHERE id = ?').get(id);
    if (!z) throw new ApiFehler(404, 'Diese Tafel gibt es nicht mehr.');
    return z;
  };
  function neuerCode(id) {
    for (;;) {
      const code = String(crypto.randomInt(1e8)).padStart(8, '0');
      if (db.prepare('SELECT 1 FROM boards WHERE code_hash = ?').get(hash(code))) continue;
      const bis = Date.now() + CODE_MS;
      db.prepare('UPDATE boards SET code_hash = ?, code_until = ? WHERE id = ?').run(hash(code), bis, id);
      return { id, code, until: bis };
    }
  }
  // Artikel aendern geht nur ueber Listen mit on_board, sonst verhaelt sich die Route, als gaebe es sie nicht.
  const aufTafel = db.prepare('SELECT 1 FROM shopping_lists WHERE id = ? AND on_board = 1');
  const artikelAufTafel = db.prepare('SELECT 1 FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE i.id = ? AND l.on_board = 1');
  const einkauf = (erlaubt, name) => ({ tafel: true, lauf(ctx) {
    if (!erlaubt.get(ctx.id)) throw new ApiFehler(404, erlaubt === aufTafel ? 'Diese Liste steht nicht mehr auf der Tafel.' : 'Dieser Artikel wurde schon entfernt.');
    return quellen[name].lauf(ctx);
  } });
  const geaendert = () => { live.melde('boards'); live.melde('members'); };

  return {
    'GET /api/boards': { admin: true, lauf() {
      const online = live.tafelnOnline();
      return { boards: db.prepare('SELECT * FROM boards ORDER BY id').all().map((b) => ({
        id: b.id, name: b.name, contacts: b.show_contacts === 1, connected: b.token_hash !== null, online: online.has(b.id), lastSeen: b.last_seen, codeUntil: b.code_until > Date.now() ? b.code_until : null,
      })), routeStart: startadresse(db) };
    } },
    'PUT /api/route-start': { admin: true, lauf(ctx) {
      if (typeof ctx.daten.address !== 'string') throw new ApiFehler(400, 'Ungültige Daten.');
      const adresse = freitext(ctx.daten.address, 200).replace(/\s+/g, ' ');
      if (adresse) db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('startadresse', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(adresse);
      else db.prepare("DELETE FROM meta WHERE schluessel = 'startadresse'").run();
      live.melde('boards');
      return { routeStart: adresse };
    } },
    // Der Code steht nur in dieser Antwort, gespeichert wird seine Pruefsumme.
    'POST /api/boards': { admin: true, lauf(ctx) {
      const name = pflichttext(ctx.daten.name, 40, 'einen Namen');
      if (db.prepare('SELECT count(*) AS n FROM boards').get().n >= HOECHSTENS) throw new ApiFehler(409, `Möglich sind höchstens ${HOECHSTENS} Tafeln.`);
      const code = neuerCode(db.prepare('INSERT INTO boards (name, show_contacts, created_at) VALUES (?, ?, ?)').run(name, ctx.daten.contacts !== undefined && jaNein(ctx.daten.contacts) ? 1 : 0, Date.now()).lastInsertRowid);
      geaendert();
      return code;
    } },
    'PUT /api/boards/:id': { admin: true, lauf(ctx) {
      const alt = hole(ctx.id);
      // Aeltere, noch geoeffnete Apps schicken contacts nicht mit, dann bleibt der Wert.
      const kontakte = ctx.daten.contacts === undefined ? alt.show_contacts : jaNein(ctx.daten.contacts) ? 1 : 0;
      db.prepare('UPDATE boards SET name = ?, show_contacts = ? WHERE id = ?').run(pflichttext(ctx.daten.name, 40, 'einen Namen'), kontakte, ctx.id);
      geaendert();
      return {};
    } },
    // Fuer ein neues Geraet. Das bisherige bleibt verbunden, bis der Code eingegeben wird.
    'POST /api/boards/:id/code': { admin: true, lauf(ctx) {
      hole(ctx.id);
      const code = neuerCode(ctx.id);
      geaendert();
      return code;
    } },
    'DELETE /api/boards/:id': { admin: true, lauf(ctx) {
      hole(ctx.id);
      db.prepare('DELETE FROM boards WHERE id = ?').run(ctx.id);
      live.trenneTafel(ctx.id);
      geaendert();
      return {};
    } },

    'POST /api/board/connect': { offen: true, lauf(ctx) {
      const schluessel = gebremst(ctx, 'tafel', 8);
      // Zusaetzlich fuer alle Adressen zusammen, damit niemand Codes verteilt durchprobiert.
      gebremst({ ip: 'alle' }, 'tafel', 60);
      const code = String(ctx.daten.code || '').replace(/\D/g, '');
      const b = code.length === 8 && db.prepare('SELECT id FROM boards WHERE code_hash = ? AND code_until > ?').get(hash(code), Date.now());
      if (!b) throw new ApiFehler(403, 'Der Code stimmt nicht oder ist abgelaufen.');
      const token = crypto.randomBytes(32).toString('base64url');
      db.prepare('UPDATE boards SET token_hash = ?, code_hash = NULL, code_until = NULL, last_seen = ?, key_wrap = ? WHERE id = ?').run(hash(token), Date.now(), db.tresor?.fuerGeraet(token) ?? null, b.id);
      ctx.loeseBremse(schluessel);
      live.trenneTafel(b.id);
      ctx.setTafelCookie(token);
      geaendert();
      return {};
    } },

    'POST /api/board/lists/:id/items': einkauf(aufTafel, 'POST /api/shopping/lists/:id/items'),
    'POST /api/board/lists/:id/clear': einkauf(aufTafel, 'POST /api/shopping/lists/:id/clear'),
    'PUT /api/board/items/:id': einkauf(artikelAufTafel, 'PUT /api/shopping/items/:id'),
    'PUT /api/board/items/:id/done': einkauf(artikelAufTafel, 'PUT /api/shopping/items/:id/done'),
    'DELETE /api/board/items/:id': einkauf(artikelAufTafel, 'DELETE /api/shopping/items/:id'),

    // Nur Felder, die auf der Tafel stehen.
    'GET /api/board': { tafel: true, lauf(ctx) {
      const tag = heute();
      const morgen = plusTage(tag, 1);
      const { events, holidays, vacations } = rufe('GET /api/events', { from: tag, to: plusTage(tag, FREI_TAGE) });
      const bisGeburtstag = plusTage(tag, GEBURTSTAGE_TAGE);
      const bisTermin = plusTage(tag, TERMINE_TAGE);
      const aufDerTafel = rufe('GET /api/shopping').lists.filter((l) => l.onBoard);
      return {
        board: { id: ctx.tafel.id, name: ctx.tafel.name }, today: tag, sharedColor: gemeinsameFarbe(db), familyName: familienname(db), routeStart: startadresse(db),
        members: db.prepare('SELECT id, name, color FROM members ORDER BY id').all(),
        events: events.filter((e) => sichtbar(e) && e.start <= (e.birthday ? bisGeburtstag : bisTermin)).map(terminAusgabe()),
        holidays, vacations,
        school: rufe('GET /api/timetable', { from: tag, to: morgen }).school,
        ...aufgabenAusgabe(tag, aufDerTafel),
        notes: rufe('GET /api/notes').notes.slice(0, 50).map((n) => ({ id: n.id, text: n.text, author: n.author, createdAt: n.createdAt, changedAt: n.changedAt, expires: n.expires, pinned: n.pinned, poll: n.poll, files: n.files })),
        lists: aufDerTafel.map((l) => ({ id: l.id, name: l.name, items: l.items })),
        // Nur, wenn es fuer diese Tafel eingeschaltet ist, sonst null. "Nur fuer Erwachsene" nie.
        contacts: ctx.tafel.show_contacts ? rufe('GET /api/infos').infos.contacts.filter((k) => !k.adultsOnly).map((k) => ({ id: k.id, name: k.name, phone: k.phone, phone2: k.phone2, email: k.email, address: k.address, website: k.website, note: k.note, files: k.files })) : null,
      };
    } },
    // Ein Monat samt den Tagen davor und danach, die seine Wochen auffuellen.
    'GET /api/board/calendar': { tafel: true, lauf(ctx) {
      const monat = ctx.query.get('month') || '';
      if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(monat)) throw new ApiFehler(400, 'Ungültiger Monat.');
      pruefeMonat(monat);
      const erster = `${monat}-01`;
      const { events, holidays, vacations } = rufe('GET /api/events', { from: plusTage(erster, -6), to: plusTage(erster, 36) });
      return { month: monat, events: events.filter(sichtbar).map(terminAusgabe()), holidays, vacations };
    } },
    // Schulwoche ab einem Montag. Stundenplaene sehen auch in der App alle.
    'GET /api/board/timetable': { tafel: true, lauf(ctx) {
      const montag = datum(ctx.query.get('from'));
      if (!montag || wochentag(montag) !== 1) throw new ApiFehler(400, 'Ungültige Woche.');
      pruefeMonat(montag.slice(0, 7));
      return rufe('GET /api/timetable', { from: montag, to: plusTage(montag, 4) });
    } },
    'GET /api/board/weather/forecast': { tafel: true, lauf: () => wetter.routen['GET /api/weather/forecast'].lauf() },
    // Getrennt, damit die Tafel nie auf das Wetter wartet.
    'GET /api/board/weather': { tafel: true, async lauf() {
      const tag = heute();
      const events = rufe('GET /api/events', { from: tag, to: plusTage(tag, TERMINE_TAGE) }).events.filter(sichtbar);
      const [jetzt, termine] = await Promise.all([wetter.routen['GET /api/weather'].lauf(), wetter.terminRoute({ lauf: () => ({ events }) }).lauf({})]);
      return { ...jetzt, events: termine.events };
    } },
  };
}

module.exports = { leseTafel, tafelCookie, merkeGesehen, tafelRouten };
