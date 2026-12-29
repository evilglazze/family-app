'use strict';
const { ApiFehler, jaNein } = require('./pruefe.js');
const { packTage } = require('./packtag.js');
const { termine, SPALTEN } = require('./termine.js');

const HOECHSTENS = 20;

// Einkaufslisten an Terminen. Verknuepft wird die Liste selbst, sie wird nie kopiert und darf an mehreren Terminen haengen.
// Bei Serien gilt sie fuer jeden Termin. Wer den Termin nicht sehen darf, erfaehrt von der Verknuepfung nichts.
function terminlisten({ db }) {
  const { sicht } = termine({ db });
  const { aktuell } = packTage(db);
  const alle = db.prepare(`SELECT ${SPALTEN}, l.list_id, l.remind AS list_remind FROM event_lists l JOIN events e ON e.id = l.event_id ORDER BY e.start_date, e.id`);
  return {
    // Je Liste die Termine, die "ich" sehen darf. "date" ist bei Serien der Termin, der gerade dran ist.
    jeListe(ich) {
      const m = new Map();
      const tage = new Map();
      for (const t of alle.all()) {
        if (!sicht(t, ich).sehen) continue;
        if (!tage.has(t.id)) tage.set(t.id, aktuell(t)?.tag ?? null);
        const tag = tage.get(t.id);
        if (tag) m.set(t.list_id, [...(m.get(t.list_id) || []), { id: t.id, title: t.title, date: tag, series: Boolean(t.repeat_unit), remind: t.list_remind === 1 }]);
      }
      return m;
    },
  };
}

function terminlistenRouten({ db, live }) {
  const { sicht } = termine({ db });
  const termin = db.prepare(`SELECT ${SPALTEN} FROM events e WHERE e.id = ?`);
  const da = db.prepare('SELECT remind FROM event_lists WHERE event_id = ? AND list_id = ?');
  return {
    // Schickt nur Aenderungen, damit niemand eine Zuordnung verliert, die jemand anderes gerade angelegt hat.
    'PUT /api/events/:id/lists': { lauf(ctx) {
      const { add = [], remove = [] } = ctx.daten;
      if (!Array.isArray(add) || !Array.isArray(remove) || add.length > HOECHSTENS || remove.length > 1000) throw new ApiFehler(400, 'Ungültige Daten.');
      const t = termin.get(ctx.id);
      if (!t || !sicht(t, ctx.sitzung.member).sehen || t.birth_year !== null) throw new ApiFehler(404, 'Diesen Termin gibt es nicht mehr.');
      db.transaktion(() => {
        for (const id of remove) if (Number.isInteger(id)) db.prepare('DELETE FROM event_lists WHERE event_id = ? AND list_id = ?').run(t.id, id);
        for (const l of add) {
          if (!Number.isInteger(l?.id) || !db.prepare('SELECT 1 FROM shopping_lists WHERE id = ?').get(l.id)) throw new ApiFehler(404, 'Diese Einkaufsliste gibt es nicht mehr.');
          const alt = da.get(t.id, l.id);
          const remind = l.remind === undefined ? alt?.remind ?? 0 : jaNein(l.remind) ? 1 : 0;
          if (!alt) db.prepare('INSERT INTO event_lists (event_id, list_id, remind, remind_since) VALUES (?, ?, ?, ?)').run(t.id, l.id, remind, Date.now());
          else if (alt.remind !== remind) db.prepare('UPDATE event_lists SET remind = ?, remind_since = ? WHERE event_id = ? AND list_id = ?').run(remind, Date.now(), t.id, l.id);
        }
        if (db.prepare('SELECT count(*) AS n FROM event_lists WHERE event_id = ?').get(t.id).n > HOECHSTENS) throw new ApiFehler(400, `Mehr als ${HOECHSTENS} Einkaufslisten passen nicht an einen Termin.`);
      });
      live.melde('shopping');
      return {};
    } },
  };
}

// Quelle fuer erinnerung.js: am Vorabend um 18 Uhr an die Eingetragenen, wenn auf der Liste noch etwas offen ist.
function einkaufErinnerung({ db, betroffene }) {
  const offen = db.prepare('SELECT text FROM shopping_items WHERE list_id = ? AND done_at IS NULL ORDER BY id');
  return {
    eintraege: db.prepare(`SELECT l.id, l.event_id, l.list_id, l.remind_since, s.name, 'd1-18:00' AS remind, NULL AS due_time,
      e.start_date AS due_date, e.repeat_unit, e.repeat_every, e.repeat_days, e.repeat_until
      FROM event_lists l JOIN events e ON e.id = l.event_id JOIN shopping_lists s ON s.id = l.list_id WHERE l.remind = 1`),
    entfaellt: db.prepare('SELECT 1 FROM event_exceptions WHERE event_id = (SELECT event_id FROM event_lists WHERE id = ?) AND occurrence = ?'),
    personen: (l) => (offen.all(l.list_id).length ? betroffene(l.event_id) : []),
    // Nennt die Liste, nicht den Termin. Haengt dieselbe an zwei Terminen am selben Tag, kommt eine Nachricht.
    buendel: (l, tag, zeit, person) => ['liste', l.list_id, tag, zeit, person].join('|'),
    gebuendelt: () => ({}),
    inhalt(l) {
      const teile = offen.all(l.list_id).map((i) => i.text);
      return { title: `Einkaufsliste „${l.name}“ für morgen`, body: `Noch offen: ${teile.slice(0, 4).join(', ')}${teile.length > 4 ? ` und ${teile.length - 4} weitere` : ''}`, pfad: `/?ansicht=einkauf&liste=${l.list_id}` };
    },
  };
}

module.exports = { terminlisten, terminlistenRouten, einkaufErinnerung };
