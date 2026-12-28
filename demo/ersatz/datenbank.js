'use strict';
// Gibt sql.js die Form von node:sqlite, soweit die App sie benutzt.
class Datenbank {
  constructor(SQL) { this.db = new SQL.Database(); this.letzte = null; }
  exec(sql) { this.db.exec(sql); }
  prepare(sql) {
    const { db } = this; const s = db.prepare(sql); const selbst = this;
    const wert = (w) => (w === undefined ? (() => { throw new TypeError(`undefined in ${sql}`); })() : typeof w === 'boolean' ? Number(w) : w);
    const binde = (w) => { s.reset(); s.bind(w.length ? w.map(wert) : null); };
    return {
      get(...w) { binde(w); const z = s.step() ? s.getAsObject() : undefined; s.reset(); return z; },
      all(...w) { binde(w); const l = []; while (s.step()) l.push(s.getAsObject()); s.reset(); return l; },
      run(...w) { binde(w); s.step(); s.reset(); const changes = db.getRowsModified(); selbst.letzte ||= db.prepare('SELECT last_insert_rowid()'); selbst.letzte.step(); const [lastInsertRowid] = selbst.letzte.get(); selbst.letzte.reset(); return { changes, lastInsertRowid }; },
    };
  }
}
module.exports = { Datenbank };
