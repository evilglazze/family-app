'use strict';
const { ApiFehler, pflichttext, freitext, jaNein } = require('./pruefe.js');
const { terminlisten } = require('./terminlisten.js');

// API fuer Einkaufslisten. Sie sind fuer die ganze Familie sichtbar.
function einkaufRouten({ db, live }) {
  const { jeListe } = terminlisten({ db });
  const geaendert = () => { live.melde('shopping'); return {}; };
  const mussTreffen = (ergebnis, text) => {
    if (!ergebnis.changes) throw new ApiFehler(404, text);
  };
  const LISTE_WEG = 'Diese Einkaufsliste gibt es nicht mehr.';
  const ARTIKEL_WEG = 'Dieser Artikel wurde schon entfernt.';

  return {
    'GET /api/shopping': { lauf(ctx) {
      const amTermin = jeListe(ctx.sitzung.member);
      const lists = db.prepare('SELECT id, name, on_board FROM shopping_lists ORDER BY id').all().map((l) => ({ id: l.id, name: l.name, onBoard: l.on_board === 1, events: amTermin.get(l.id) || [], items: [] }));
      const nachId = new Map(lists.map((l) => [l.id, l]));
      const items = db.prepare(`SELECT id, list_id, text, amount, done_at FROM shopping_items
        ORDER BY done_at IS NOT NULL, done_at DESC, id`).all();
      for (const i of items) {
        nachId.get(i.list_id).items.push({ id: i.id, text: i.text, amount: i.amount, done: i.done_at !== null });
      }
      return { lists };
    } },

    'POST /api/shopping/lists': { lauf(ctx) {
      const { lastInsertRowid } = db.prepare('INSERT INTO shopping_lists (name) VALUES (?)')
        .run(pflichttext(ctx.daten.name, 40, 'einen Namen'));
      return { ...geaendert(), id: lastInsertRowid };
    } },

    'PUT /api/shopping/lists/:id': { lauf(ctx) {
      const name = pflichttext(ctx.daten.name, 40, 'einen Namen');
      // Aeltere, noch geoeffnete Apps schicken onBoard nicht mit, dann bleibt der Wert.
      const tafel = ctx.daten.onBoard === undefined ? null : Number(jaNein(ctx.daten.onBoard));
      mussTreffen(db.prepare('UPDATE shopping_lists SET name = ?, on_board = coalesce(?, on_board) WHERE id = ?').run(name, tafel, ctx.id), LISTE_WEG);
      return geaendert();
    } },

    'DELETE /api/shopping/lists/:id': { admin: true, lauf(ctx) {
      mussTreffen(db.prepare('DELETE FROM shopping_lists WHERE id = ?').run(ctx.id), LISTE_WEG);
      return geaendert();
    } },

    'POST /api/shopping/lists/:id/items': { lauf(ctx) {
      const werte = [pflichttext(ctx.daten.text, 120, 'einen Artikel'), freitext(ctx.daten.amount, 30)];
      if (!db.prepare('SELECT 1 FROM shopping_lists WHERE id = ?').get(ctx.id)) throw new ApiFehler(404, LISTE_WEG);
      db.prepare('INSERT INTO shopping_items (list_id, text, amount) VALUES (?, ?, ?)').run(ctx.id, ...werte);
      return geaendert();
    } },

    'POST /api/shopping/lists/:id/clear': { lauf(ctx) {
      db.prepare('DELETE FROM shopping_items WHERE list_id = ? AND done_at IS NOT NULL').run(ctx.id);
      return geaendert();
    } },

    'PUT /api/shopping/items/:id': { lauf(ctx) {
      const werte = [pflichttext(ctx.daten.text, 120, 'einen Artikel'), freitext(ctx.daten.amount, 30)];
      mussTreffen(db.prepare('UPDATE shopping_items SET text = ?, amount = ? WHERE id = ?').run(...werte, ctx.id), ARTIKEL_WEG);
      return geaendert();
    } },

    // Setzt einen Zustand statt umzuschalten: Haken zwei Personen gleichzeitig ab, bleibt es abgehakt.
    'PUT /api/shopping/items/:id/done': { lauf(ctx) {
      const zeit = jaNein(ctx.daten.done) ? Date.now() : null;
      mussTreffen(db.prepare('UPDATE shopping_items SET done_at = ? WHERE id = ?').run(zeit, ctx.id), ARTIKEL_WEG);
      return geaendert();
    } },

    'DELETE /api/shopping/items/:id': { lauf(ctx) {
      db.prepare('DELETE FROM shopping_items WHERE id = ?').run(ctx.id);
      return geaendert();
    } },
  };
}

module.exports = { einkaufRouten };
