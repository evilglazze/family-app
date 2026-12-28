'use strict';
const { ApiFehler, datum } = require('./pruefe.js');
const { plusTage, tageZwischen, ortszeit } = require('./zeit.js');
const { tagNummer, letzteNummer } = require('./wiederholung.js');
const { regelVon } = require('./regeln.js');
const { SPALTEN } = require('./termine.js');
const { VOR_AUFRAEUMEN } = require('./backup.js');

// Letzter Tag eines Termins. null: Er hoert nie auf (Serie ohne Ende, Geburtstag).
function endeVon(t) {
  if (t.birth_year !== null) return null;
  const regel = regelVon(t);
  if (!regel) return t.end_date;
  if (!regel.until) return null;
  const letzter = tagNummer(regel, Math.max(letzteNummer(regel, regel.until), 0)) || t.start_date;
  return plusTage(letzter, tageZwischen(t.start_date, t.end_date));
}

// Loescht alte Termine oder nur ihre Anhaenge. Das betrifft auch private Termine anderer,
// deshalb gibt es nur Zahlen und nie Titel zurueck.
function aufraeumRouten({ db, live, anhaenge, backup }) {
  function ermittle(wert) {
    const bis = datum(wert);
    if (!bis) throw new ApiFehler(400, 'Bitte ein Datum wählen.');
    if (bis >= ortszeit(Date.now()).tag) throw new ApiFehler(400, 'Aufräumen geht nur für vergangene Tage.');
    const termine = db.prepare(`SELECT ${SPALTEN} FROM events e`).all().filter((t) => { const e = endeVon(t); return e !== null && e <= bis; }).map((t) => t.id);
    const weg = new Set(termine);
    // Frei wird eine Datei nur, wenn kein bleibender Termin mehr auf sie verweist.
    const nutzer = new Map();
    for (const z of db.prepare('SELECT event_id, file_id FROM event_files').all()) nutzer.set(z.file_id, [...(nutzer.get(z.file_id) || []), z.event_id]);
    const dateien = [...nutzer].filter(([, wer]) => wer.every((id) => weg.has(id))).map(([id]) => id);
    const groesse = db.prepare('SELECT size FROM files WHERE id = ?');
    return { termine, dateien, zahlen: { events: termine.length, files: dateien.length, bytes: dateien.reduce((s, id) => s + groesse.get(id).size, 0) } };
  }

  return {
    'GET /api/cleanup': { admin: true, lauf: (ctx) => ({ cleanup: ermittle(ctx.query.get('until')).zahlen }) },

    'POST /api/cleanup': { admin: true, async lauf(ctx) {
      const { mode, until, events, files } = ctx.daten;
      if (mode !== 'events' && mode !== 'files') throw new ApiFehler(400, 'Ungültige Daten.');
      // Geloescht wird nur, was die Vorschau gezeigt hat.
      const pruefe = () => {
        const e = ermittle(until);
        if (e.zahlen.events !== events || e.zahlen.files !== files) throw new ApiFehler(409, 'Inzwischen hat sich etwas geändert. Bitte prüfe die Zahlen noch einmal.');
        return e;
      };
      pruefe();
      try { await backup.sichere(VOR_AUFRAEUMEN); } catch { throw new ApiFehler(500, 'Das Backup vorher hat nicht geklappt. Es wurde nichts gelöscht.'); }
      let dateien = [];
      db.transaktion(() => {
        const e = pruefe();
        const befehl = db.prepare(mode === 'events' ? 'DELETE FROM events WHERE id = ?' : 'DELETE FROM event_files WHERE event_id = ?');
        for (const id of e.termine) befehl.run(id);
        dateien = e.dateien;
      });
      anhaenge.loescheUnbenutzte(dateien);
      console.log(`[Aufraeumen] bis ${until}: ${mode === 'events' ? `${events} Termine, ` : ''}${files} Anhaenge geloescht`);
      live.melde('events');
      return {};
    } },
  };
}

module.exports = { aufraeumRouten, endeVon };
