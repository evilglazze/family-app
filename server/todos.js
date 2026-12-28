'use strict';
const { ApiFehler, pflichttext, freitext, datum, uhrzeit, jaNein } = require('./pruefe.js');
const { ortszeit } = require('./zeit.js');
const { regelVon, leseWiederholung, leseErinnerung } = require('./regeln.js');
const { nummerVon, ausrichten, aktuelle } = require('./wiederholung.js');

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

    const werte = [titel, notiz, tag, zeit, wdh?.unit ?? null, wdh?.every ?? null, wdh ? wdh.days : null, wdh?.until ?? null,
      wechsel ? 1 : 0, erinnerung, seit];
    let id = alt?.id;
    if (alt) {
      db.prepare(`UPDATE todos SET title = ?, note = ?, due_date = ?, due_time = ?, repeat_unit = ?, repeat_every = ?,
        repeat_days = ?, repeat_until = ?, rotate = ?, remind = ?, remind_since = ? WHERE id = ?`).run(...werte, id);
      if (wdh) {
        db.prepare('UPDATE todos SET done_at = NULL, done_by = NULL WHERE id = ?').run(id);
        if (!weiter) db.prepare('DELETE FROM todo_completions WHERE todo_id = ? AND occurrence >= ?').run(id, tag);
      }
    } else {
      id = db.prepare(`INSERT INTO todos (title, note, due_date, due_time, repeat_unit, repeat_every, repeat_days,
        repeat_until, rotate, remind, remind_since) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...werte).lastInsertRowid;
    }
    db.prepare('DELETE FROM todo_assignees WHERE todo_id = ?').run(id);
    gruppe.forEach((m, i) => db.prepare('INSERT INTO todo_assignees (todo_id, member_id, position) VALUES (?, ?, ?)').run(id, m, i));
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
      const letzte = db.prepare('SELECT * FROM todo_completions WHERE todo_id = ? ORDER BY occurrence DESC LIMIT 1');
      for (const t of db.prepare('SELECT * FROM todos ORDER BY id').all()) {
        const gruppe = gruppen.get(t.id) || [];
        const basis = { id: t.id, title: t.title, note: t.note, dueTime: t.due_time, remind: t.remind };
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
      db.transaktion(() => speichere(ctx.daten, null));
      return geaendert();
    } },

    'PUT /api/todos/:id': { lauf(ctx) {
      db.transaktion(() => speichere(ctx.daten, hole(ctx.id)));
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
