'use strict';
const { ApiFehler, pflichttext } = require('./pruefe.js');

const WEG = 'Diese Kategorie gibt es nicht mehr.';
const STANDARD = { id: 0, name: 'Standard', fixed: true, birthday: false };

// Terminkategorien. "Standard" steht nicht in der Datenbank: events.category_id ist dann NULL.
// So werden Termine einer geloeschten Kategorie von selbst wieder "Standard".
function kategorieRouten({ db, live }) {
  const alle = () => [STANDARD, ...db.prepare('SELECT * FROM event_categories').all()
    .map((k) => ({ id: k.id, name: k.name, fixed: k.fixed !== null, birthday: k.fixed === 'birthday' }))
    .sort((a, b) => b.fixed - a.fixed || a.name.localeCompare(b.name, 'de'))];

  function leseName(wert, ausserId) {
    const name = pflichttext(wert, 30, 'einen Namen');
    const klein = (t) => t.toLocaleLowerCase('de');
    if (alle().some((k) => k.id !== ausserId && klein(k.name) === klein(name))) throw new ApiFehler(409, 'Diese Kategorie gibt es schon.');
    return name;
  }
  function hole(id) {
    const k = db.prepare('SELECT * FROM event_categories WHERE id = ?').get(id);
    if (!k) throw new ApiFehler(404, WEG);
    if (k.fixed) throw new ApiFehler(403, 'Diese Kategorie ist fest eingebaut.');
    return k;
  }

  return {
    'GET /api/categories': { lauf: () => ({ categories: alle() }) },

    'POST /api/categories': { admin: true, lauf(ctx) {
      db.prepare('INSERT INTO event_categories (name) VALUES (?)').run(leseName(ctx.daten.name));
      live.melde('categories');
      return {};
    } },

    'PUT /api/categories/:id': { admin: true, lauf(ctx) {
      hole(ctx.id);
      db.prepare('UPDATE event_categories SET name = ? WHERE id = ?').run(leseName(ctx.daten.name, ctx.id), ctx.id);
      live.melde('categories');
      return {};
    } },

    'DELETE /api/categories/:id': { admin: true, lauf(ctx) {
      hole(ctx.id);
      db.prepare('DELETE FROM event_categories WHERE id = ?').run(ctx.id);
      live.melde('categories');
      live.melde('events');
      return {};
    } },
  };
}

module.exports = { kategorieRouten };
