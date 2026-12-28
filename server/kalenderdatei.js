'use strict';
const crypto = require('node:crypto');
const { ApiFehler, pflichttext } = require('./pruefe.js');
const { ortszeit } = require('./zeit.js');
const { leseIcal, abTag } = require('./ical.js');
const { VORLAUF } = require('./regeln.js');
const { TERMINFARBEN } = require('./termine.js');

const MAX_BYTES = 10 * 1024 * 1024;
const GUELTIG_MS = 30 * 60 * 1000;
// Bei mehr verschiedenen Titeln ist die Wahl je Titel keine Hilfe mehr, dann gilt eine Zeile fuer alle.
const ARTEN_MAX = 30;
const GANZTAGS = ['d0-08:00', 'd1-18:00'];
const klein = (t) => t.toLocaleLowerCase('de').trim();

// Vorschlaege fuer Muellkalender: Farbe je Tonne, Rest bleibt auf "Automatisch".
const MUELL = /müll|abfall|abfuhr|tonne|wertstoff|gelber? sack|papier|entsorgung/iu;
const MUELLFARBEN = [[/schadstoff|problemstoff/iu, 'kirsche'], [/bio|garten|laub/iu, 'kakao'], [/papier|pappe|blaue/iu, 'ozean'], [/gelbe|leicht|wertstoff/iu, 'zitrone'],
  [/sperr/iu, 'mandarine'], [/weihnacht|christ/iu, 'limette'], [/grün/iu, 'tanne'], [/rest|graue|schwarze/iu, 'grafit']];
const muellfarbe = (titel) => MUELLFARBEN.find(([muster]) => muster.test(titel))?.[1] ?? null;

async function leseKoerper(req) {
  const teile = [];
  let laenge = 0;
  for await (const teil of req) {
    laenge += teil.length;
    if (laenge > MAX_BYTES) throw new ApiFehler(413, 'Die Datei ist zu groß. Möglich sind höchstens 10 MB.');
    teile.push(teil);
  }
  const roh = Buffer.concat(teile);
  // Aeltere Programme schreiben Umlaute noch nicht als UTF-8.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(roh); } catch { return new TextDecoder('windows-1252').decode(roh); }
}

// Uebernimmt Termine aus einer Kalenderdatei (.ics), etwa dem Muellkalender der Stadt.
// Personen aus der Datei zaehlen nicht, wer sie bekommt, legt die Vorschau fest.
function dateiRouten({ db, live, anhaenge }) {
  let ablage = null; // Immer nur die letzte Vorschau, nur im Speicher
  const heute = () => ortszeit(Date.now()).tag;

  function gruppiere(k) {
    const titel = [...new Set(k.termine.map((t) => t.titel))];
    if (titel.length > ARTEN_MAX) return [{ title: null, termine: k.termine }];
    return titel.map((title) => ({ title, termine: k.termine.filter((t) => t.titel === title) })).sort((a, b) => a.title.localeCompare(b.title, 'de'));
  }
  // Kommende Termine frueherer Importe desselben Kalenders, soweit die neue Datei ihren Zeitraum abdeckt.
  // Vor dem ersten und nach dem letzten Tag der Datei bleibt alles stehen.
  function ersetzbar(k) {
    const von = k.termine.reduce((a, t) => (a < t.start ? a : t.start), '9999');
    const bis = k.termine.reduce((a, t) => (a > t.start ? a : t.start), '');
    return db.prepare('SELECT e.id FROM events e JOIN imports i ON i.id = e.import_id WHERE i.name = ? AND e.start_date >= ? AND e.start_date <= ?')
      .all(k.name, von > heute() ? von : heute(), bis).map((z) => z.id);
  }
  // Schon da ist ein Termin mit derselben Kennung. Weil Anbieter sie beim naechsten Export aendern koennen,
  // zaehlt im selben Kalender auch derselbe Titel zur selben Zeit.
  function pruefer(k, ohne = []) {
    const weg = new Set(ohne);
    const kennung = (title, tag, zeit) => JSON.stringify([title, tag, zeit]);
    const uids = new Set(db.prepare('SELECT id, import_uid AS uid FROM events WHERE import_uid IS NOT NULL').all().filter((z) => !weg.has(z.id)).map((z) => z.uid));
    const gleiche = new Set(db.prepare('SELECT e.id, e.title, e.start_date, e.start_time FROM events e JOIN imports i ON i.id = e.import_id WHERE i.name = ?').all(k.name)
      .filter((z) => !weg.has(z.id)).map((z) => kennung(z.title, z.start_date, z.start_time)));
    return (t) => uids.has(t.uid) || gleiche.has(kennung(t.titel, t.start, t.startZeit));
  }

  function vorschau({ kalender: k, arten }) {
    const alt = ersetzbar(k);
    const [da, daErsetzt] = [pruefer(k), pruefer(k, alt)];
    const kommend = (t) => abTag(t, heute());
    const zahlen = (liste) => ({ all: liste.length, future: liste.filter(kommend).length });
    const muell = MUELL.test(k.name) || k.termine.filter((t) => MUELL.test(t.titel)).length * 2 >= k.termine.length;
    return {
      calendar: k.name, waste: muell, replaceable: alt.length,
      known: k.termine.filter(da).length,
      kinds: arten.map((a, id) => ({
        id, title: a.title, color: muell && a.title ? muellfarbe(a.title) : null,
        // Das Schadstoffmobil holt nichts ab, es steht an wechselnden Orten.
        selected: !(muell && a.title && /mobil/iu.test(a.title)),
        fresh: zahlen(a.termine.filter((t) => !da(t))), replacing: zahlen(a.termine.filter((t) => !daErsetzt(t))),
        first: a.termine.reduce((x, t) => (x < t.start ? x : t.start), '9999'), last: a.termine.reduce((x, t) => (x > t.ende ? x : t.ende), ''),
      })),
      past: k.termine.filter((t) => !kommend(t)).length,
      timed: k.termine.some((t) => t.startZeit), allDay: k.termine.some((t) => !t.startZeit),
      place: k.termine.find((t) => t.ort)?.ort ?? null, skipped: k.uebersprungen,
    };
  }

  // Entfernt Termine samt Anhaengen. Die Dateien selbst erst nach der Transaktion.
  function entferne(ids) {
    const dateien = ids.flatMap((id) => anhaenge.vonTermin(id).map((f) => f.id));
    for (const id of ids) db.prepare('DELETE FROM events WHERE id = ?').run(id);
    return dateien;
  }

  function leseWahl(d, arten) {
    const falsch = () => new ApiFehler(400, 'Ungültige Daten.');
    if (!Array.isArray(d.kinds) || !Array.isArray(d.members) || (d.range !== 'all' && d.range !== 'future')) throw falsch();
    if ([d.place, d.replace].some((x) => typeof x !== 'boolean')) throw falsch();
    const wahl = new Map();
    for (const a of d.kinds) {
      if (!arten[a?.id] || (a.color !== null && a.color !== 'none' && !TERMINFARBEN.includes(a.color))) throw falsch();
      wahl.set(a.id, a.color);
    }
    if (!wahl.size) throw new ApiFehler(400, 'Bitte mindestens eine Zeile auswählen.');
    const leute = [...new Set(d.members)];
    if (!leute.length) throw new ApiFehler(400, 'Bitte mindestens eine Person auswählen.');
    if (!leute.every((id) => Number.isInteger(id) && db.prepare('SELECT 1 FROM members WHERE id = ?').get(id))) throw falsch();
    const { remind = null, remindDay = null } = d;
    if ((remind !== null && !VORLAUF.test(remind)) || (remindDay !== null && !GANZTAGS.includes(remindDay))) throw falsch();
    let kategorie = d.category ?? null;
    const neueKategorie = d.newCategory ? pflichttext(d.newCategory, 30, 'einen Namen für die Kategorie') : null;
    if (neueKategorie) {
      if (klein(neueKategorie) === 'standard') throw new ApiFehler(409, 'Diese Kategorie gibt es schon.');
      if (db.prepare('SELECT name FROM event_categories').all().some((z) => klein(z.name) === klein(neueKategorie))) throw new ApiFehler(409, 'Diese Kategorie gibt es schon.');
      kategorie = null;
    } else if (kategorie !== null && (!Number.isInteger(kategorie) || !db.prepare('SELECT 1 FROM event_categories WHERE id = ? AND fixed IS NULL').get(kategorie))) throw new ApiFehler(400, 'Diese Kategorie gibt es nicht mehr.');
    return { wahl, leute, remind, remindDay, kategorie, neueKategorie };
  }

  return {
    'POST /api/import/file': { admin: true, datei: true, async lauf(ctx) {
      const k = leseIcal(await leseKoerper(ctx.req));
      if (!k) throw new ApiFehler(422, 'Das ist keine Kalenderdatei. Sie endet meist auf .ics.');
      if (!k.termine.length) throw new ApiFehler(422, 'In dieser Datei stehen keine Termine, die sich übernehmen lassen.');
      ablage = { token: crypto.randomBytes(16).toString('hex'), wer: ctx.sitzung.member.id, bis: Date.now() + GUELTIG_MS, kalender: k, arten: gruppiere(k) };
      return { token: ablage.token, preview: vorschau(ablage) };
    } },

    // "kinds" nennt nur, was uebernommen wird: [{ id, color }]
    'POST /api/import/calendar': { admin: true, lauf(ctx) {
      const d = ctx.daten;
      if (!ablage || ablage.token !== d.token || ablage.wer !== ctx.sitzung.member.id || ablage.bis < Date.now()) throw new ApiFehler(409, 'Die Vorschau ist nicht mehr aktuell. Bitte wähle die Datei noch einmal aus.');
      const { kalender: k, arten } = ablage;
      const w = leseWahl(d, arten);
      const jetzt = Date.now();
      let anzahl = 0;
      let entfernt = 0;
      let dateien = [];
      db.transaktion(() => {
        if (d.replace) {
          const alt = ersetzbar(k);
          entfernt = alt.length;
          dateien = entferne(alt);
          db.prepare('DELETE FROM imports WHERE name = ? AND id NOT IN (SELECT import_id FROM events WHERE import_id IS NOT NULL)').run(k.name);
        }
        const kategorie = w.neueKategorie ? db.prepare('INSERT INTO event_categories (name) VALUES (?)').run(w.neueKategorie).lastInsertRowid : w.kategorie;
        const schonDa = pruefer(k);
        const importId = db.prepare('INSERT INTO imports (created_at, name) VALUES (?, ?)').run(jetzt, k.name).lastInsertRowid;
        const termin = db.prepare(`INSERT INTO events (title, category_id, color, start_date, start_time, end_date, end_time, place, note, pickup_text, repeat_unit, repeat_every, repeat_days, repeat_until,
          remind, remind_since, created_by, private, import_id, import_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`);
        const person = db.prepare('INSERT INTO event_members (event_id, member_id) VALUES (?, ?)');
        const ausfall = db.prepare('INSERT OR IGNORE INTO event_exceptions (event_id, occurrence) VALUES (?, ?)');
        const auswahl = [...w.wahl].flatMap(([id, farbe]) => arten[id].termine.map((roh) => ({ farbe, roh }))).filter((x) => !schonDa(x.roh));
        for (const { farbe, roh } of auswahl) {
          const kommend = abTag(roh, heute());
          const t = d.range === 'all' ? roh : kommend;
          if (!t) continue;
          const id = termin.run(t.titel, kategorie, farbe, t.start, t.startZeit, t.ende, t.endZeit, d.place ? t.ort : '', t.notiz,
            t.wdh?.unit ?? null, t.wdh?.every ?? null, t.wdh ? t.wdh.days.join(',') : null, t.wdh?.until ?? null, kommend ? (t.startZeit ? w.remind : w.remindDay) : null, jetzt, ctx.sitzung.member.id, importId, t.uid).lastInsertRowid;
          for (const p of w.leute) person.run(id, p);
          for (const x of new Set(t.ausnahmen)) if (t.wdh) ausfall.run(id, x);
          anzahl++;
        }
        if (!anzahl) throw new ApiFehler(409, 'Es gibt nichts zu übernehmen.');
      });
      ablage = null;
      anhaenge.loescheUnbenutzte(dateien);
      console.log(`[Import] ${anzahl} Termine aus Datei uebernommen, ${entfernt} ersetzt`);
      if (w.neueKategorie) live.melde('categories');
      live.melde('events');
      return { events: anzahl, replaced: entfernt };
    } },
  };
}

module.exports = { dateiRouten };
