'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ApiFehler } = require('./pruefe.js');
const { termine } = require('./termine.js');
const { ortszeit } = require('./zeit.js');

const MAX_BYTES = 15 * 1024 * 1024;
const JE_TERMIN = 10;
const JE_PERSON_OFFEN = 30;
const TAG_MS = 24 * 3600 * 1000;
const CHIFFRAT = 'application/octet-stream';
// Der Anfang der Datei entscheidet, nicht ihr Name oder die Angabe des Geraets.
const TYPEN = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
};

function dateiname(kopf) {
  let name = '';
  try { name = decodeURIComponent(String(kopf || '')); } catch { /* unlesbar */ }
  // Steuerzeichen, Pfadtrenner und Richtungswechsel haben in einem Namen nichts verloren.
  name = name.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069\\/]/g, ' ').trim();
  return [...name].slice(0, 100).join('') || 'Datei';
}

// "chiffrat": verschluesselte Datei fuer den Safe, deren Inhalt sich nicht pruefen laesst.
async function leseDatei(req, chiffrat = false) {
  const typ = String(req.headers['content-type'] || '').split(';')[0].trim();
  if (chiffrat ? typ !== CHIFFRAT : !Object.hasOwn(TYPEN, typ)) throw new ApiFehler(415, 'Möglich sind nur Bilder und PDF.');
  const zuGross = () => new ApiFehler(413, 'Die Datei ist zu groß. Möglich sind höchstens 15 MB.');
  const max = MAX_BYTES + (chiffrat ? 28 : 0);
  if (Number(req.headers['content-length']) > max) throw zuGross();
  const teile = [];
  let laenge = 0;
  for await (const teil of req) {
    laenge += teil.length;
    if (laenge > max) throw zuGross();
    teile.push(teil);
  }
  const inhalt = Buffer.concat(teile);
  if (chiffrat) return { typ, inhalt, name: 'Safe' };
  if (!TYPEN[typ](inhalt)) throw new ApiFehler(400, 'Diese Datei ist kein gültiges Bild oder PDF.');
  return { typ, inhalt, name: dateiname(req.headers['x-dateiname']) };
}

// Dateien liegen unter data/anhaenge mit zufaelligem Namen. Jede gibt es nur einmal,
// event_files (Termine), note_files (Pinnwand) und contact_files (Kontakte) verweisen darauf. Ohne Verweis wird sie geloescht.
function neueAnhaenge({ db, home }) {
  const ordner = path.join(home, 'data', 'anhaenge');
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  const ort = (f) => path.join(ordner, f.stored);
  const { sicht } = termine({ db });
  const verwendet = db.prepare('SELECT 1 FROM (SELECT file_id FROM event_files UNION ALL SELECT file_id FROM note_files UNION ALL SELECT file_id FROM contact_files UNION ALL SELECT file_id FROM safe_files) WHERE file_id = ?');
  const OFFEN = 'id NOT IN (SELECT file_id FROM event_files) AND id NOT IN (SELECT file_id FROM note_files) AND id NOT IN (SELECT file_id FROM contact_files) AND id NOT IN (SELECT file_id FROM safe_files)';
  const vonZettel = db.prepare('SELECT f.id, f.name, f.type, f.size FROM note_files n JOIN files f ON f.id = n.file_id WHERE n.note_id = ? ORDER BY f.id');
  const vonKontakt = db.prepare('SELECT f.id, f.name, f.type, f.size FROM contact_files k JOIN files f ON f.id = k.file_id WHERE k.contact_id = ? ORDER BY f.id');
  const vonTermin = db.prepare('SELECT f.id, f.name, f.type, f.size FROM event_files e JOIN files f ON f.id = e.file_id WHERE e.event_id = ? ORDER BY f.id');
  let uhr;

  const weg = () => new ApiFehler(404, 'Diesen Anhang gibt es nicht mehr.');
  const amZettel = (id) => Boolean(db.prepare('SELECT 1 FROM note_files v JOIN notes n ON n.id = v.note_id WHERE v.file_id = ? AND (n.expires IS NULL OR n.expires >= ?)').get(id, ortszeit(Date.now()).tag));
  // Kontakte sehen alle Angemeldeten, "nur fuer Erwachsene" aber keine Kinder.
  const amKontakt = (id, ich) => db.prepare('SELECT k.adults_only FROM contact_files v JOIN contacts k ON k.id = v.contact_id WHERE v.file_id = ?').all(id).some((k) => !(k.adults_only && ich.is_child));
  async function liefere(f) {
    let inhalt = await fs.promises.readFile(ort(f)).catch(() => { console.error(`[Anhang] Datei fehlt: ${f.stored}`); throw weg(); });
    if (db.tresor) try { inhalt = db.tresor.entschluessle(inhalt, `anhang:${f.stored}`); } catch { console.error(`[Anhang] Datei beschaedigt: ${f.stored}`); throw weg(); }
    return { datei: { inhalt, typ: f.type, name: f.name } };
  }

  function loesche(id) {
    const f = db.prepare('SELECT * FROM files WHERE id = ?').get(id);
    if (!f || verwendet.get(id)) return;
    db.prepare('DELETE FROM files WHERE id = ?').run(id);
    try { fs.rmSync(ort(f), { force: true }); } catch (fehler) { console.error(`[Anhang] Loeschen fehlgeschlagen: ${fehler.code}`); }
  }
  async function nimmAn(req, ich, chiffrat) {
    const offen = db.prepare(`SELECT count(*) AS n FROM files WHERE uploaded_by = ? AND ${OFFEN}`).get(ich).n;
    if (offen >= JE_PERSON_OFFEN) throw new ApiFehler(429, 'Zu viele Anhänge, die nicht gespeichert wurden. Bitte morgen noch einmal probieren.');
    const { typ, inhalt, name } = await leseDatei(req, chiffrat);
    const f = { stored: crypto.randomBytes(16).toString('hex') };
    await fs.promises.writeFile(ort(f), db.tresor ? db.tresor.verschluessle(inhalt, `anhang:${f.stored}`) : inhalt, { flag: 'wx', mode: 0o600 });
    try {
      return db.prepare('INSERT INTO files (stored, name, type, size, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(f.stored, name, typ, inhalt.length, ich, Date.now()).lastInsertRowid;
    } catch (fehler) {
      fs.rmSync(ort(f), { force: true });
      throw fehler;
    }
  }
  // Hochgeladen, aber nie mit einem Termin, Zettel oder Kontakt gespeichert.
  function raeumeAuf(jetzt = Date.now()) {
    for (const { id } of db.prepare(`SELECT id FROM files WHERE created_at < ? AND ${OFFEN}`).all(jetzt - TAG_MS)) loesche(id);
  }

  return {
    vonTermin: (id) => vonTermin.all(id).map((f) => ({ ...f })),
    vonZettel: (id) => vonZettel.all(id).map((f) => ({ ...f })),
    vonKontakt: (id) => vonKontakt.all(id).map((f) => ({ ...f })),
    raeumeAuf,
    speichereChiffrat: (req, ich) => nimmAn(req, ich, true),
    liefere: (id) => liefere(db.prepare('SELECT * FROM files WHERE id = ?').get(id)),
    // Prueft die gewuenschte Liste. Erlaubt ist, was schon am Termin, Zettel oder Kontakt haengt oder selbst hochgeladen wurde.
    pruefe(ids, person, altId = null, bisher = altId === null ? [] : vonTermin.all(altId)) {
      if (!Array.isArray(ids) || !ids.every(Number.isInteger)) throw new ApiFehler(400, 'Ungültige Daten.');
      const liste = [...new Set(ids)];
      if (liste.length > JE_TERMIN) throw new ApiFehler(400, `Höchstens ${JE_TERMIN} Anhänge sind möglich.`);
      const schonDa = new Set(bisher.map((f) => f.id));
      const eigen = db.prepare('SELECT 1 FROM files WHERE id = ? AND uploaded_by = ? AND type IN (\'image/jpeg\', \'application/pdf\')');
      if (!liste.every((id) => schonDa.has(id) || (eigen.get(id, person.id) && !verwendet.get(id)))) {
        throw new ApiFehler(409, 'Ein Anhang ist nicht mehr da. Bitte füge ihn noch einmal hinzu.');
      }
      return liste;
    },
    // Innerhalb einer Transaktion. Das Entfernte danach an loescheUnbenutzte() geben.
    setze(eventId, ids) {
      const bisher = vonTermin.all(eventId).map((f) => f.id);
      db.prepare('DELETE FROM event_files WHERE event_id = ?').run(eventId);
      for (const id of ids) db.prepare('INSERT INTO event_files (event_id, file_id) VALUES (?, ?)').run(eventId, id);
      return bisher.filter((id) => !ids.includes(id));
    },
    setzeZettel(noteId, ids) {
      const bisher = vonZettel.all(noteId).map((f) => f.id);
      db.prepare('DELETE FROM note_files WHERE note_id = ?').run(noteId);
      for (const id of ids) db.prepare('INSERT INTO note_files (note_id, file_id) VALUES (?, ?)').run(noteId, id);
      return bisher.filter((id) => !ids.includes(id));
    },
    setzeKontakt(contactId, ids) {
      const bisher = vonKontakt.all(contactId).map((f) => f.id);
      db.prepare('DELETE FROM contact_files WHERE contact_id = ?').run(contactId);
      for (const id of ids) db.prepare('INSERT INTO contact_files (contact_id, file_id) VALUES (?, ?)').run(contactId, id);
      return bisher.filter((id) => !ids.includes(id));
    },
    loescheUnbenutzte(ids) { for (const id of ids) loesche(id); },
    starten() { raeumeAuf(); uhr = setInterval(raeumeAuf, 3600 * 1000); },
    beenden() { clearInterval(uhr); },

    routen: {
      // Familientafel: was an der Pinnwand haengt und, wenn sie Kontakte zeigt, was an diesen haengt. Anhaenge an Terminen bekommt sie nie.
      'GET /api/board/files/:id': { tafel: true, async lauf(ctx) {
        const f = db.prepare('SELECT * FROM files WHERE id = ?').get(ctx.id);
        if (!f || (!amZettel(ctx.id) && !(ctx.tafel?.show_contacts && amKontakt(ctx.id, { is_child: 1 })))) throw weg();
        return liefere(f);
      } },

      'POST /api/files': { datei: true, lauf: async (ctx) => ({ id: await nimmAn(ctx.req, ctx.sitzung.member.id, false) }) },

      // Sichtbar ist eine Datei nur ueber einen Termin, den die Person sehen darf, ueber einen Zettel oder einen Kontakt.
      // Zettel sehen alle Angemeldeten, bis sie ablaufen.
      'GET /api/files/:id': { async lauf(ctx) {
        const f = db.prepare('SELECT * FROM files WHERE id = ?').get(ctx.id);
        const events = db.prepare('SELECT e.* FROM event_files v JOIN events e ON e.id = v.event_id WHERE v.file_id = ?').all(ctx.id);
        if (!f || (!amZettel(ctx.id) && !amKontakt(ctx.id, ctx.sitzung.member) && !events.some((e) => sicht(e, ctx.sitzung.member).sehen))) throw weg();
        return liefere(f);
      } },
    },
  };
}

module.exports = { neueAnhaenge };
