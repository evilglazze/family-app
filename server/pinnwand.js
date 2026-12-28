'use strict';
const { ApiFehler, pflichttext, datum, jaNein } = require('./pruefe.js');
const { ortszeit } = require('./zeit.js');

const WEG = 'Diesen Zettel gibt es nicht mehr.';
const ANTWORTEN = [2, 10];

// Pinnwand: Zettel und Abstimmungen, sichtbar fuer alle Angemeldeten.
// Aendern darf nur, wer geschrieben hat, loeschen zusaetzlich, wer die Familie verwaltet.
function neuePinnwand({ db, live, push, anhaenge }) {
  let uhr;
  const heute = () => ortszeit(Date.now()).tag;
  const geaendert = () => { live.melde('notes'); return {}; };
  const optionen = db.prepare('SELECT id, text FROM note_options WHERE note_id = ? ORDER BY position, id');
  const stimmen = db.prepare('SELECT v.option_id, v.member_id FROM note_votes v JOIN note_options o ON o.id = v.option_id WHERE o.note_id = ? ORDER BY v.member_id');
  const darfAendern = (z, ich) => z.author === ich.id;
  const darfLoeschen = (z, ich) => z.author === ich.id || ich.role === 'admin';

  function hole(id) {
    const z = db.prepare('SELECT * FROM notes WHERE id = ? AND (expires IS NULL OR expires >= ?)').get(id, heute());
    if (!z) throw new ApiFehler(404, WEG);
    return z;
  }
  function ausgabe(z, ich) {
    const abgegeben = z.is_poll ? stimmen.all(z.id) : [];
    return {
      id: z.id, text: z.text, author: z.author, createdAt: z.created_at, changedAt: z.changed_at, pinned: z.pinned === 1, expires: z.expires,
      files: anhaenge.vonZettel(z.id), canEdit: darfAendern(z, ich), canDelete: darfLoeschen(z, ich),
      poll: z.is_poll ? { multiple: z.multiple === 1, options: optionen.all(z.id).map((o) => ({ id: o.id, text: o.text, votes: abgegeben.filter((s) => s.option_id === o.id).map((s) => s.member_id) })) } : null,
    };
  }

  function lies(d, bisher) {
    const abstimmung = bisher ? bisher.is_poll === 1 : d.poll != null;
    const expires = datum(d.expires);
    if (expires && expires < heute()) throw new ApiFehler(400, 'Das Ablaufdatum liegt in der Vergangenheit.');
    const werte = { text: pflichttext(d.text, 1000, abstimmung ? 'eine Frage' : 'einen Text'), pinned: jaNein(d.pinned) ? 1 : 0, expires, multiple: 0, antworten: null };
    if (!abstimmung) return werte;
    const p = d.poll;
    if (!p || !Array.isArray(p.options) || !p.options.every((o) => o && typeof o === 'object')) throw new ApiFehler(400, 'Ungültige Daten.');
    if (p.options.length < ANTWORTEN[0] || p.options.length > ANTWORTEN[1]) throw new ApiFehler(400, `Eine Abstimmung braucht ${ANTWORTEN[0]} bis ${ANTWORTEN[1]} Antworten.`);
    werte.multiple = jaNein(p.multiple) ? 1 : 0;
    werte.antworten = p.options.map((o) => ({ id: Number.isInteger(o.id) ? o.id : null, text: pflichttext(o.text, 80, 'jede Antwort') }));
    if (new Set(werte.antworten.map((o) => o.text.toLocaleLowerCase('de'))).size < werte.antworten.length) throw new ApiFehler(400, 'Jede Antwort darf nur einmal vorkommen.');
    return werte;
  }

  // Nach der ersten Stimme bleiben die Antworten, wie sie sind. Sonst wechselte eine Stimme heimlich ihre Bedeutung.
  function setzeAntworten(id, werte, bisher) {
    const alt = optionen.all(id);
    const nachId = new Map(alt.map((o) => [o.id, o]));
    const neu = werte.antworten;
    if (neu.some((o) => o.id !== null && !nachId.has(o.id)) || new Set(neu.filter((o) => o.id).map((o) => o.id)).size < neu.filter((o) => o.id).length) throw new ApiFehler(409, 'Die Antworten haben sich geändert. Bitte öffne die Abstimmung neu.');
    if (stimmen.all(id).length && (bisher.multiple !== werte.multiple || !alt.every((a) => neu.some((o) => o.id === a.id && o.text === a.text)))) {
      throw new ApiFehler(409, 'Es wurde schon abgestimmt. Du kannst nur noch Antworten ergänzen.');
    }
    for (const a of alt) if (!neu.some((o) => o.id === a.id)) db.prepare('DELETE FROM note_options WHERE id = ?').run(a.id);
    neu.forEach((o, i) => {
      if (o.id) db.prepare('UPDATE note_options SET text = ?, position = ? WHERE id = ?').run(o.text, i, o.id);
      else db.prepare('INSERT INTO note_options (note_id, text, position) VALUES (?, ?, ?)').run(id, o.text, i);
    });
  }

  function entferne(ids) {
    const dateien = ids.flatMap((id) => anhaenge.vonZettel(id).map((f) => f.id));
    db.transaktion(() => { for (const id of ids) db.prepare('DELETE FROM notes WHERE id = ?').run(id); });
    anhaenge.loescheUnbenutzte(dateien);
  }
  // Abgelaufene Zettel sind sofort unsichtbar, geloescht werden sie hier.
  function raeumeAuf() {
    const ids = db.prepare('SELECT id FROM notes WHERE expires < ?').all(heute()).map((z) => z.id);
    if (ids.length) { entferne(ids); geaendert(); }
  }

  return {
    raeumeAuf,
    starten() { raeumeAuf(); uhr = setInterval(raeumeAuf, 3600 * 1000); },
    beenden() { clearInterval(uhr); },
    routen: {
      'GET /api/notes': { lauf: (ctx) => ({
        notes: db.prepare('SELECT * FROM notes WHERE expires IS NULL OR expires >= ? ORDER BY pinned DESC, created_at DESC, id DESC').all(heute()).map((z) => ausgabe(z, ctx.sitzung.member)),
      }) },

      'POST /api/notes': { lauf(ctx) {
        const ich = ctx.sitzung.member;
        const w = lies(ctx.daten);
        const melden = jaNein(ctx.daten.notify);
        const files = anhaenge.pruefe(ctx.daten.files, ich);
        const id = db.transaktion(() => {
          const neu = Number(db.prepare('INSERT INTO notes (text, author, created_at, pinned, expires, is_poll, multiple) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(w.text, ich.id, Date.now(), w.pinned, w.expires, w.antworten ? 1 : 0, w.multiple).lastInsertRowid);
          if (w.antworten) setzeAntworten(neu, { ...w, antworten: w.antworten.map((o) => ({ ...o, id: null })) }, w);
          anhaenge.setzeZettel(neu, files);
          return neu;
        });
        if (melden) {
          for (const { id: person } of db.prepare('SELECT id FROM members WHERE password IS NOT NULL AND id <> ?').all(ich.id)) {
            push.anPerson(person, { title: `${w.antworten ? 'Neue Abstimmung' : 'Neuer Zettel'} von ${ich.name}`, body: w.text.length > 150 ? `${[...w.text].slice(0, 149).join('')}…` : w.text, pfad: '/?ansicht=pinnwand' });
          }
        }
        return { ...geaendert(), id };
      } },

      'PUT /api/notes/:id': { lauf(ctx) {
        const ich = ctx.sitzung.member;
        let frei = [];
        db.transaktion(() => {
          const z = hole(ctx.id);
          if (!darfAendern(z, ich)) throw new ApiFehler(403, 'Ändern kann den Zettel nur, wer ihn geschrieben hat.');
          const w = lies(ctx.daten, z);
          const files = anhaenge.pruefe(ctx.daten.files, ich, null, anhaenge.vonZettel(z.id));
          db.prepare('UPDATE notes SET text = ?, pinned = ?, expires = ?, multiple = ?, changed_at = ? WHERE id = ?').run(w.text, w.pinned, w.expires, w.multiple, Date.now(), z.id);
          if (w.antworten) setzeAntworten(z.id, w, z);
          frei = anhaenge.setzeZettel(z.id, files);
        });
        anhaenge.loescheUnbenutzte(frei);
        return geaendert();
      } },

      'DELETE /api/notes/:id': { lauf(ctx) {
        const z = hole(ctx.id);
        if (!darfLoeschen(z, ctx.sitzung.member)) throw new ApiFehler(403, 'Löschen kann den Zettel nur, wer ihn geschrieben hat oder die Familie verwaltet.');
        entferne([z.id]);
        return geaendert();
      } },

      // Schickt immer die ganze eigene Auswahl. Eine leere Liste nimmt die Stimme zurueck.
      'PUT /api/notes/:id/vote': { lauf(ctx) {
        const ich = ctx.sitzung.member.id;
        db.transaktion(() => {
          const z = hole(ctx.id);
          const wahl = ctx.daten.options;
          if (!z.is_poll || !Array.isArray(wahl) || !wahl.every(Number.isInteger)) throw new ApiFehler(400, 'Ungültige Daten.');
          const moeglich = optionen.all(z.id).map((o) => o.id);
          const neu = [...new Set(wahl)];
          if (!z.multiple && neu.length > 1) throw new ApiFehler(400, 'Hier ist nur eine Antwort möglich.');
          if (!neu.every((id) => moeglich.includes(id))) throw new ApiFehler(409, 'Diese Antwort gibt es nicht mehr.');
          for (const id of moeglich) db.prepare('DELETE FROM note_votes WHERE option_id = ? AND member_id = ?').run(id, ich);
          for (const id of neu) db.prepare('INSERT INTO note_votes (option_id, member_id) VALUES (?, ?)').run(id, ich);
        });
        return geaendert();
      } },
    },
  };
}

module.exports = { neuePinnwand };
