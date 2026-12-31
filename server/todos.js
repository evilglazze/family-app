'use strict';
const { ApiFehler, pflichttext, freitext, datum, uhrzeit, jaNein } = require('./pruefe.js');
const { ortszeit } = require('./zeit.js');
const { regelVon, leseWiederholung, leseErinnerung } = require('./regeln.js');
const { nummerVon, ausrichten, aktuelle } = require('./wiederholung.js');

const LISTEN_HOECHSTENS = 20;
const ERLEDIGT_SICHTBAR_MS = 14 * 24 * 3600 * 1000;

// Wer fuer eine Ausfuehrung zustaendig ist. Im Wechsel zaehlt die Nummer in der Serie.
function zustaendig(todo, gruppe, tag) {
  if (!todo.rotate || !gruppe.length) return gruppe;
  return [gruppe[Math.max(nummerVon(regelVon(todo), tag), 0) % gruppe.length]];
}

const gruppeVon = (db, id) => db.prepare('SELECT member_id FROM todo_assignees WHERE todo_id = ? ORDER BY position, member_id')
  .all(id).map((z) => z.member_id);

function todoRouten({ db, live }) {
  const TODO_WEG = 'Diese Aufgabe gibt es nicht mehr.';
  const geaendert = () => { live.melde('todos'); return {}; };
  const hole = (id) => {
    const t = db.prepare('SELECT * FROM todos WHERE id = ?').get(id);
    if (!t) throw new ApiFehler(404, TODO_WEG);
    return t;
  };
  const erledigtAm = db.prepare('SELECT 1 FROM todo_completions WHERE todo_id = ? AND occurrence = ?');
  const aktuellerTag = (t) => aktuelle(regelVon(t), ortszeit(Date.now()).tag, (tag) => Boolean(erledigtAm.get(t.id, tag)));

  // Einkaufslisten an der Aufgabe. Verknuepft wird die Liste selbst, sie darf an mehreren Aufgaben haengen.
  // Kommt nur, was sich aendert, damit niemand eine Zuordnung verliert, die jemand anderes gerade angelegt hat.
  function ordneListen(id, listen) {
    if (listen === undefined) return; // aeltere, noch geoeffnete Apps
    const { add = [], remove = [], create = [] } = listen || {};
    if (![add, remove, create].every(Array.isArray) || add.length + create.length > LISTEN_HOECHSTENS || remove.length > 1000 || ![...add, ...remove].every(Number.isInteger)) throw new ApiFehler(400, 'Ungültige Daten.');
    const haenge = db.prepare('INSERT OR IGNORE INTO todo_lists (todo_id, list_id) VALUES (?, ?)');
    for (const l of remove) db.prepare('DELETE FROM todo_lists WHERE todo_id = ? AND list_id = ?').run(id, l);
    for (const l of add) {
      if (!db.prepare('SELECT 1 FROM shopping_lists WHERE id = ?').get(l)) throw new ApiFehler(404, 'Diese Einkaufsliste gibt es nicht mehr.');
      haenge.run(id, l);
    }
    for (const n of create) {
      const name = pflichttext(n, 40, 'einen Namen');
      // Ging nur die Antwort verloren und jemand speichert noch einmal, haengt die neue Liste schon da.
      if (db.prepare('SELECT 1 FROM todo_lists t JOIN shopping_lists s ON s.id = t.list_id WHERE t.todo_id = ? AND s.name = ?').get(id, name)) continue;
      haenge.run(id, db.prepare('INSERT INTO shopping_lists (name) VALUES (?)').run(name).lastInsertRowid);
    }
    if (db.prepare('SELECT count(*) AS n FROM todo_lists WHERE todo_id = ?').get(id).n > LISTEN_HOECHSTENS) throw new ApiFehler(400, `Mehr als ${LISTEN_HOECHSTENS} Einkaufslisten passen nicht an eine Aufgabe.`);
  }
  const gespeichert = (d) => { if (d.lists?.create?.length) live.melde('shopping'); return geaendert(); };

  function speichere(d, alt) {
    const titel = pflichttext(d.title, 120, 'einen Titel');
    const notiz = freitext(d.note, 1000);
    const zeit = uhrzeit(d.dueTime);
    let tag = datum(d.due);
    if (zeit && !tag) throw new ApiFehler(400, 'Zur Uhrzeit fehlt noch das Datum.');
    const ids = d.assignees ?? [];
    if (!Array.isArray(ids) || ids.length > 50 || !ids.every(Number.isInteger)) throw new ApiFehler(400, 'Ungültige Daten.');
    const gruppe = [...new Set(ids)];
    const wdh = leseWiederholung(d, tag);
    const wechsel = Boolean(wdh && d.rotate && gruppe.length > 1);
    for (const id of gruppe) {
      if (!db.prepare('SELECT 1 FROM members WHERE id = ?').get(id)) throw new ApiFehler(409, 'Eine zuständige Person gibt es nicht mehr.');
    }

    // Eine Serie laeuft unveraendert weiter, wenn weder Rhythmus noch Reihenfolge noch der
    // naechste Termin geaendert wurden. Sonst beginnt sie am gewaehlten Tag neu.
    let weiter = false;
    let bezug = tag;
    if (alt?.repeat_unit && wdh) {
      const regel = regelVon(alt);
      const nummer = nummerVon(regel, tag);
      const jetzt = aktuellerTag(alt);
      const bisher = gruppeVon(db, alt.id);
      const versatz = alt.rotate && bisher.length ? Math.max(nummer, 0) % bisher.length : 0;
      const gezeigt = [...bisher.slice(versatz), ...bisher.slice(0, versatz)];
      weiter = nummer >= 0 && (jetzt === null || tag <= jetzt)
        && wdh.unit === alt.repeat_unit && wdh.every === alt.repeat_every && wdh.days === alt.repeat_days
        && Boolean(alt.rotate) === wechsel && (!wechsel || gezeigt.join() === gruppe.join());
      if (weiter && wechsel) gruppe.splice(0, gruppe.length, ...bisher);
    }
    if (weiter) tag = alt.due_date;
    else if (wdh) { tag = ausrichten(wdh.unit, wdh.days.split(',').map(Number), tag); bezug = tag; }
    if (wdh?.until && wdh.until < tag) throw new ApiFehler(400, 'Das Ende liegt vor dem ersten Termin.');

    const erinnerung = leseErinnerung(d, { serie: Boolean(wdh), bezug, zeit, bisher: alt?.remind });
    if (erinnerung && !gruppe.length) throw new ApiFehler(400, 'Für eine Erinnerung bitte mindestens eine zuständige Person wählen.');

    // Nur Erinnerungen, die nach dem Einstellen liegen, werden verschickt.
    const gleich = alt && alt.remind === erinnerung && alt.due_date === tag && alt.due_time === zeit
      && (alt.repeat_unit ? weiter : !wdh);
    const seit = erinnerung ? (gleich && alt.remind_since) || Date.now() : null;

    // Aeltere, noch geoeffnete Apps schicken das Feld nicht mit, dann bleibt der Wert.
    const ausgeblendet = d.hideOnBoard === undefined ? alt?.hide_on_board ?? 0 : jaNein(d.hideOnBoard) ? 1 : 0;
    const werte = [titel, notiz, tag, zeit, wdh?.unit ?? null, wdh?.every ?? null, wdh ? wdh.days : null, wdh?.until ?? null,
      wechsel ? 1 : 0, erinnerung, seit, ausgeblendet];
    let id = alt?.id;
    if (alt) {
      db.prepare(`UPDATE todos SET title = ?, note = ?, due_date = ?, due_time = ?, repeat_unit = ?, repeat_every = ?,
        repeat_days = ?, repeat_until = ?, rotate = ?, remind = ?, remind_since = ?, hide_on_board = ? WHERE id = ?`).run(...werte, id);
      if (wdh) {
        db.prepare('UPDATE todos SET done_at = NULL, done_by = NULL WHERE id = ?').run(id);
        if (!weiter) db.prepare('DELETE FROM todo_completions WHERE todo_id = ? AND occurrence >= ?').run(id, tag);
      }
    } else {
      id = db.prepare(`INSERT INTO todos (title, note, due_date, due_time, repeat_unit, repeat_every, repeat_days,
        repeat_until, rotate, remind, remind_since, hide_on_board) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...werte).lastInsertRowid;
    }
    db.prepare('DELETE FROM todo_assignees WHERE todo_id = ?').run(id);
    gruppe.forEach((m, i) => db.prepare('INSERT INTO todo_assignees (todo_id, member_id, position) VALUES (?, ?, ?)').run(id, m, i));
    ordneListen(id, d.lists);
    return id;
  }

  return {
    // Eine Serie liefert hoechstens zwei Zeilen: die anstehende und die zuletzt erledigte Ausfuehrung.
    'GET /api/todos': { lauf() {
      const grenze = Date.now() - ERLEDIGT_SICHTBAR_MS;
      const zeilen = [];
      const gruppen = new Map();
      for (const z of db.prepare('SELECT todo_id, member_id FROM todo_assignees ORDER BY position, member_id').all()) {
        if (!gruppen.has(z.todo_id)) gruppen.set(z.todo_id, []);
        gruppen.get(z.todo_id).push(z.member_id);
      }
      const listen = new Map();
      for (const z of db.prepare('SELECT todo_id, list_id FROM todo_lists ORDER BY list_id').all()) listen.set(z.todo_id, [...(listen.get(z.todo_id) || []), z.list_id]);
      const letzte = db.prepare('SELECT * FROM todo_completions WHERE todo_id = ? ORDER BY occurrence DESC LIMIT 1');
      for (const t of db.prepare('SELECT * FROM todos ORDER BY id').all()) {
        const gruppe = gruppen.get(t.id) || [];
        const basis = { id: t.id, title: t.title, note: t.note, dueTime: t.due_time, remind: t.remind, lists: listen.get(t.id) || [], hideOnBoard: t.hide_on_board === 1 };
        if (!t.repeat_unit) {
          if (t.done_at === null || t.done_at > grenze) {
            zeilen.push({ ...basis, due: t.due_date, done: t.done_at !== null, doneAt: t.done_at, doneBy: t.done_by, assignees: gruppe, repeat: null });
          }
          continue;
        }
        const regel = regelVon(t);
        const tag = aktuellerTag(t);
        const zuletzt = letzte.get(t.id);
        const bezug = tag ?? zuletzt?.occurrence ?? t.due_date;
        const versatz = t.rotate && gruppe.length ? Math.max(nummerVon(regel, bezug), 0) % gruppe.length : 0;
        Object.assign(basis, {
          repeat: { unit: regel.unit, every: regel.every, days: regel.days, until: regel.until },
          rotate: Boolean(t.rotate), seriesDue: bezug, group: [...gruppe.slice(versatz), ...gruppe.slice(0, versatz)],
        });
        if (tag) zeilen.push({ ...basis, due: tag, done: false, doneAt: null, doneBy: null, assignees: zustaendig(t, gruppe, tag) });
        if (zuletzt && zuletzt.done_at > grenze) {
          zeilen.push({ ...basis, due: zuletzt.occurrence, done: true, doneAt: zuletzt.done_at, doneBy: zuletzt.done_by, assignees: zustaendig(t, gruppe, zuletzt.occurrence) });
        }
      }
      const schluessel = (z) => `${z.due || '9999'} ${z.dueTime || '99'}`;
      zeilen.sort((a, b) => a.done - b.done || (a.done ? b.doneAt - a.doneAt : schluessel(a).localeCompare(schluessel(b))) || a.id - b.id);
      return { todos: zeilen };
    } },

    'POST /api/todos': { lauf(ctx) {
      const id = db.transaktion(() => speichere(ctx.daten, null));
      return { ...gespeichert(ctx.daten), id };
    } },

    'PUT /api/todos/:id': { lauf(ctx) {
      db.transaktion(() => speichere(ctx.daten, hole(ctx.id)));
      return gespeichert(ctx.daten);
    } },

    // Von der Liste aus: nur zuordnen, die Aufgabe bleibt sonst unveraendert.
    'PUT /api/todos/:id/lists': { lauf(ctx) {
      db.transaktion(() => ordneListen(hole(ctx.id).id, { add: ctx.daten.add, remove: ctx.daten.remove }));
      return geaendert();
    } },

    // Bei Serien nennt "date" die Ausfuehrung, die erledigt oder wieder offen ist.
    'PUT /api/todos/:id/done': { lauf(ctx) {
      const fertig = jaNein(ctx.daten.done);
      const t = hole(ctx.id);
      const wer = ctx.sitzung.member.id;
      if (!t.repeat_unit) {
        db.prepare('UPDATE todos SET done_at = ?, done_by = ? WHERE id = ?').run(fertig ? Date.now() : null, fertig ? wer : null, t.id);
        return geaendert();
      }
      const tag = datum(ctx.daten.date);
      if (!tag) throw new ApiFehler(400, 'Ungültige Daten.');
      if (!fertig) db.prepare('DELETE FROM todo_completions WHERE todo_id = ? AND occurrence = ?').run(t.id, tag);
      else {
        if (nummerVon(regelVon(t), tag) < 0) throw new ApiFehler(409, 'Die Aufgabe wurde inzwischen geändert.');
        db.prepare('INSERT OR IGNORE INTO todo_completions (todo_id, occurrence, done_at, done_by) VALUES (?, ?, ?, ?)').run(t.id, tag, Date.now(), wer);
      }
      return geaendert();
    } },

    'DELETE /api/todos/:id': { lauf(ctx) {
      db.prepare('DELETE FROM todos WHERE id = ?').run(ctx.id);
      return geaendert();
    } },
  };
}

module.exports = { todoRouten, zustaendig, gruppeVon };
