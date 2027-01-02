'use strict';
const { plusTage, tageZwischen, ortszeit, zeitpunkt } = require('./zeit.js');
const { tagNummer, letzteNummer, nummerVon } = require('./wiederholung.js');
const { regelVon } = require('./regeln.js');

// Eine Packliste an einer Serie gilt fuer jeden Termin. Ihre Haken zaehlen nur fuer den, der gerade dran ist:
// Danach ist sie von selbst wieder offen. Gespeichert wird dafuer nichts, es entscheidet der Zeitpunkt des Hakens.
// "termin" braucht die Spalten aus SPALTEN in termine.js.
function packTage(db) {
  const faelltAus = db.prepare('SELECT 1 FROM event_exceptions WHERE event_id = ? AND occurrence = ?');
  const dauer = (t) => tageZwischen(t.start_date, t.end_date);
  function gueltig(t, n, schritt) {
    const regel = regelVon(t);
    for (; n >= 0; n += schritt) {
      const tag = tagNummer(regel, n);
      if (tag === null) return null;
      if (!faelltAus.get(t.id, tag)) return { n, tag };
    }
    return null;
  }
  // Ab wann Haken fuer den Termin an diesem Tag zaehlen: ab dem Tag nach dem vorigen. Folgen Termine so dicht,
  // dass dazwischen kein Vorabend liegt, schon ab dem Ende des vorigen, spaetestens zur Erinnerung um 18 Uhr.
  function seit(t, tag) {
    if (!t.repeat_unit) return 0;
    const davor = gueltig(t, nummerVon(regelVon(t), tag) - 1, -1);
    if (!davor) return 0;
    const letzterTag = plusTage(davor.tag, dauer(t));
    const mitternacht = zeitpunkt(plusTage(letzterTag, 1), '00:00');
    const vorabend = zeitpunkt(plusTage(tag, -1), '18:00');
    if (mitternacht <= vorabend) return mitternacht;
    const uhr = t.end_time || t.start_time;
    return uhr ? Math.min(zeitpunkt(letzterTag, uhr), vorabend) : vorabend;
  }
  // Der Termin, fuer den gerade gepackt wird. null, wenn alle Tage der Serie entfallen.
  function aktuell(t, jetzt = Date.now()) {
    if (!t.repeat_unit) return { tag: t.start_date, seit: 0 };
    const regel = regelVon(t);
    const heute = ortszeit(jetzt).tag;
    let x = gueltig(t, Math.max(letzteNummer(regel, plusTage(heute, -dauer(t) - 1)), 0), 1);
    while (x && plusTage(x.tag, dauer(t)) < heute) x = gueltig(t, x.n + 1, 1);
    for (let f = x && gueltig(t, x.n + 1, 1); f && jetzt >= seit(t, f.tag); f = gueltig(t, f.n + 1, 1)) x = f;
    x ||= gueltig(t, letzteNummer(regel, heute), -1);
    return x && { tag: x.tag, seit: seit(t, x.tag) };
  }
  return { aktuell, seit, istGepackt: (teil, ab) => teil.done_at !== null && teil.done_at >= ab };
}

// Loest sich ein einzelner Termin aus der Serie, bekommt er eigene Kopien ihrer Packlisten. Vor dem Loesen aufrufen,
// das Ergebnis danach mit der neuen Kennung. Haken nimmt die Kopie nur mit, wenn gerade fuer diesen Tag gepackt wird.
// "nur" nennt die Listen, die mitkommen, sonst alle: [{ id, remind }].
function packKopie(db, termin, tag, personId, nur) {
  const { aktuell, istGepackt } = packTage(db);
  const stand = aktuell(termin);
  const ab = stand?.tag === tag ? stand.seit : Infinity;
  const listen = db.prepare('SELECT * FROM pack_lists WHERE event_id = ?').all(termin.id).filter((l) => !nur || nur.has(l.id)).map((l) => ({ ...l, remind: nur ? Number(nur.get(l.id)) : l.remind, teile: db.prepare('SELECT * FROM pack_items WHERE list_id = ? ORDER BY id').all(l.id) }));
  return (neueId) => {
    const jetzt = Date.now();
    for (const l of listen) {
      const id = db.prepare('INSERT INTO pack_lists (name, is_template, template_id, event_id, remind, remind_since, created_by, created_at) VALUES (?, 0, ?, ?, ?, ?, ?, ?)').run(l.name, l.template_id, neueId, l.remind, jetzt, personId, jetzt).lastInsertRowid;
      for (const i of l.teile) db.prepare('INSERT INTO pack_items (list_id, text, member_id, done_at) VALUES (?, ?, ?, ?)').run(id, i.text, i.member_id, istGepackt(i, ab) ? i.done_at : null);
      // Die Haken sind mit umgezogen, fuer den naechsten Termin der Serie ist wieder alles offen.
      if (ab !== Infinity) db.prepare('UPDATE pack_items SET done_at = NULL WHERE list_id = ?').run(l.id);
    }
    return listen.length > 0;
  };
}

// Beginnt ab einem Termin eine neue Serie und ist von der alten nichts mehr offen, ziehen die Packlisten um.
// Haken bleiben nur, wenn gerade fuer diesen Tag gepackt wird. Sonst gaelten alte Haken in der neuen Serie wieder.
function packUmzug(db, termin, tag, nur) {
  const stand = packTage(db).aktuell(termin);
  const ab = stand?.tag === tag ? stand.seit : Number.MAX_SAFE_INTEGER;
  const listen = db.prepare('SELECT id, remind FROM pack_lists WHERE event_id = ?').all(termin.id).filter((l) => !nur || nur.has(l.id));
  return (neueId) => {
    for (const l of listen) {
      db.prepare('UPDATE pack_lists SET event_id = ?, remind = ?, remind_since = ? WHERE id = ?').run(neueId, nur ? Number(nur.get(l.id)) : l.remind, Date.now(), l.id);
      db.prepare('UPDATE pack_items SET done_at = NULL WHERE list_id = ? AND done_at < ?').run(l.id, ab);
    }
    return listen.length > 0;
  };
}

// Einkaufslisten bleiben dieselben, der geloeste Termin bekommt nur die Verknuepfungen.
function verknuepfungKopie(db, terminId) {
  const listen = db.prepare('SELECT list_id, remind FROM event_lists WHERE event_id = ? ORDER BY id').all(terminId);
  return (neueId) => {
    for (const l of listen) db.prepare('INSERT INTO event_lists (event_id, list_id, remind, remind_since) VALUES (?, ?, ?, ?)').run(neueId, l.list_id, l.remind, Date.now());
    return listen.length > 0;
  };
}

module.exports = { packTage, packKopie, packUmzug, verknuepfungKopie };
