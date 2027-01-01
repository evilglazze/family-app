'use strict';
const { ApiFehler, pflichttext, freitext, datum, uhrzeit } = require('./pruefe.js');
const { plusTage, tageZwischen, ortszeit } = require('./zeit.js');
const { wochentag } = require('./wiederholung.js');
const { feiertage } = require('./feiertage.js');

const WEG = 'Diesen Stundenplan gibt es nicht mehr.';
const STUNDEN_MAX = 12;
const ARTEN = ['cancelled', 'changed'];
// Vorschlaege beim Eintragen, bis jemand die Liste in der Verwaltung aendert. Dann steht sie in meta unter 'faecher'.
const FAECHER = ['Biologie', 'Chemie', 'Deutsch', 'Englisch', 'Erdkunde', 'Ethik', 'Französisch', 'Geschichte', 'GU (Gesamtunterricht)', 'Klassenrat', 'Kunst', 'Latein', 'Mathe', 'Musik', 'Physik', 'Religion', 'Sachunterricht', 'Schwimmen', 'Sozialkunde', 'Sport', 'Werken'];
const FAECHER_MAX = 100;
const FACH_WEG = 'Dieses Fach steht nicht mehr in der Liste.';
const klein = (t) => t.toLocaleLowerCase('de');

function stundenplanRouten({ db, live, ferien }) {
  const zeiten = db.prepare('SELECT number, start_time AS start, end_time AS end FROM timetable_periods WHERE timetable_id = ? ORDER BY number');
  const faecher = db.prepare('SELECT weekday AS day, period, subject, room, teacher, bring FROM timetable_lessons WHERE timetable_id = ? ORDER BY weekday, period');
  const gueltig = db.prepare('SELECT id FROM timetables WHERE member_id = ? AND valid_from <= ? ORDER BY valid_from DESC LIMIT 1');
  const aenderungen = db.prepare('SELECT period, kind, text FROM lesson_changes WHERE member_id = ? AND date = ?');
  const fachliste = () => { const z = db.prepare("SELECT wert FROM meta WHERE schluessel = 'faecher'").get(); return (z ? JSON.parse(z.wert) : FAECHER).toSorted((a, b) => a.localeCompare(b, 'de')); };
  const merkeFaecher = (liste) => db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('faecher', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(JSON.stringify(liste));
  function leseFach(wert, liste, ausser) {
    const name = pflichttext(wert, 40, 'ein Fach');
    if (liste.some((f) => f !== ausser && klein(f) === klein(name))) throw new ApiFehler(409, 'Dieses Fach gibt es schon.');
    return name;
  }
  const geaendert = () => { live.melde('timetable'); return {}; };

  // Feiertage und Ferien gelten hier immer, auch wenn jemand sie im Kalender ausgeblendet hat.
  function freieTage(von, bis) {
    const frei = new Map();
    for (const f of ferien.zwischen(von, bis)) {
      for (let t = f.start < von ? von : f.start; t <= f.end && t <= bis; t = plusTage(t, 1)) frei.set(t, f.name);
    }
    for (const f of feiertage(von, bis, ferien.land())) frei.set(f.date, f.name);
    return frei;
  }

  function stundenAm(mitglied, tag) {
    const plan = gueltig.get(mitglied, tag);
    if (!plan) return [];
    const uhr = new Map(zeiten.all(plan.id).map((z) => [z.number, z]));
    const anders = new Map(aenderungen.all(mitglied, tag).map((a) => [a.period, { kind: a.kind, text: a.text }]));
    return faecher.all(plan.id).filter((f) => f.day === wochentag(tag)).map(({ day, ...f }) => ({
      ...f, start: uhr.get(f.period).start, end: uhr.get(f.period).end, change: anders.get(f.period) || null,
    }));
  }

  function lesePlan(d) {
    const ab = datum(d.validFrom);
    if (!ab) throw new ApiFehler(400, 'Bitte wählen, ab wann der Stundenplan gilt.');
    if (!Array.isArray(d.periods) || !d.periods.length || d.periods.length > STUNDEN_MAX) throw new ApiFehler(400, `Möglich sind 1 bis ${STUNDEN_MAX} Stunden am Tag.`);
    let vorher = '';
    const stunden = d.periods.map((z, i) => {
      const [start, ende] = [uhrzeit(z?.start), uhrzeit(z?.end)];
      if (!start || !ende) throw new ApiFehler(400, `Bitte Beginn und Ende der ${i + 1}. Stunde eintragen.`);
      if (ende <= start) throw new ApiFehler(400, `Die ${i + 1}. Stunde endet vor ihrem Beginn.`);
      if (start < vorher) throw new ApiFehler(400, `Die ${i + 1}. Stunde beginnt, bevor die vorige endet.`);
      vorher = ende;
      return [start, ende];
    });
    if (!Array.isArray(d.lessons) || d.lessons.length > 5 * STUNDEN_MAX) throw new ApiFehler(400, 'Ungültige Daten.');
    const belegt = new Set();
    const lessons = d.lessons.map((l) => {
      const platz = `${l?.day}-${l?.period}`;
      if (!Number.isInteger(l?.day) || l.day < 1 || l.day > 5 || !Number.isInteger(l.period) || l.period < 1 || l.period > stunden.length || belegt.has(platz)) {
        throw new ApiFehler(400, 'Ungültige Daten.');
      }
      belegt.add(platz);
      return [l.day, l.period, pflichttext(l.subject, 40, 'ein Fach'), freitext(l.room, 20), freitext(l.teacher, 40), freitext(l.bring, 60)];
    });
    return { ab, stunden, lessons };
  }

  function speichere(id, mitglied, { ab, stunden, lessons }) {
    return db.transaktion(() => {
      if (db.prepare('SELECT 1 FROM timetables WHERE member_id = ? AND valid_from = ? AND id <> ?').get(mitglied, ab, id || 0)) {
        throw new ApiFehler(409, 'Ab diesem Datum gibt es schon einen Stundenplan.');
      }
      if (id) db.prepare('UPDATE timetables SET valid_from = ? WHERE id = ?').run(ab, id);
      else id = db.prepare('INSERT INTO timetables (member_id, valid_from) VALUES (?, ?)').run(mitglied, ab).lastInsertRowid;
      db.prepare('DELETE FROM timetable_lessons WHERE timetable_id = ?').run(id);
      db.prepare('DELETE FROM timetable_periods WHERE timetable_id = ?').run(id);
      stunden.forEach(([start, ende], i) => db.prepare('INSERT INTO timetable_periods (timetable_id, number, start_time, end_time) VALUES (?, ?, ?, ?)').run(id, i + 1, start, ende));
      for (const l of lessons) db.prepare('INSERT INTO timetable_lessons (timetable_id, weekday, period, subject, room, teacher, bring) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, ...l);
      return id;
    });
  }
  const hole = (id) => {
    const p = db.prepare('SELECT * FROM timetables WHERE id = ?').get(id);
    if (!p) throw new ApiFehler(404, WEG);
    return p;
  };

  return {
    // Was an welchem Tag gilt, fertig verrechnet. Stundenplaene sind fuer alle sichtbar.
    'GET /api/timetable': { lauf(ctx) {
      const [von, bis] = [datum(ctx.query.get('from')), datum(ctx.query.get('to'))];
      if (!von || !bis || bis < von || tageZwischen(von, bis) > 31) throw new ApiFehler(400, 'Ungültiger Zeitraum.');
      const mitglieder = db.prepare('SELECT DISTINCT member_id AS id FROM timetables ORDER BY member_id').all().map((z) => z.id);
      const frei = freieTage(von, bis);
      const days = [];
      for (let tag = von; tag <= bis; tag = plusTage(tag, 1)) {
        for (const id of mitglieder) days.push({ memberId: id, date: tag, free: frei.get(tag) || null, lessons: frei.has(tag) ? [] : stundenAm(id, tag) });
      }
      return { school: { from: von, to: bis, members: mitglieder, days } };
    } },

    // Aenderung nur fuer einen Tag. Das eigene Kind darf das auch, den Plan selbst aendern nur Verwalter.
    'PUT /api/timetable/change': { lauf(ctx) {
      const { memberId, period, kind } = ctx.daten;
      const ich = ctx.sitzung.member;
      if (!Number.isInteger(memberId) || !Number.isInteger(period) || (kind !== null && !ARTEN.includes(kind))) throw new ApiFehler(400, 'Ungültige Daten.');
      if (ich.role !== 'admin' && ich.id !== memberId) throw new ApiFehler(403, 'Das darfst du nur bei deinem eigenen Stundenplan.');
      const tag = datum(ctx.daten.date);
      if (!tag || freieTage(tag, tag).size || !stundenAm(memberId, tag).some((s) => s.period === period)) throw new ApiFehler(409, 'Diese Stunde gibt es an dem Tag nicht mehr.');
      const text = freitext(ctx.daten.text, 60);
      if (kind === 'changed' && !text) throw new ApiFehler(400, 'Bitte kurz eintragen, was sich ändert.');
      db.transaktion(() => {
        db.prepare('DELETE FROM lesson_changes WHERE member_id = ? AND date = ? AND period = ?').run(memberId, tag, period);
        if (kind) db.prepare('INSERT INTO lesson_changes (member_id, date, period, kind, text) VALUES (?, ?, ?, ?, ?)').run(memberId, tag, period, kind, text);
        // Alte Aenderungen braucht niemand mehr.
        db.prepare('DELETE FROM lesson_changes WHERE date < ?').run(plusTage(ortszeit(Date.now()).tag, -60));
      });
      return geaendert();
    } },

    // Ein ganzer Tag, auf Wunsch gleich fuer mehrere Personen.
    'PUT /api/timetable/day': { lauf(ctx) {
      const { memberIds, cancelled } = ctx.daten;
      const ich = ctx.sitzung.member;
      if (!Array.isArray(memberIds) || !memberIds.length || memberIds.length > 50 || !memberIds.every(Number.isInteger) || typeof cancelled !== 'boolean') throw new ApiFehler(400, 'Ungültige Daten.');
      if (ich.role !== 'admin' && memberIds.some((id) => id !== ich.id)) throw new ApiFehler(403, 'Das darfst du nur bei deinem eigenen Stundenplan.');
      const tag = datum(ctx.daten.date);
      const text = freitext(ctx.daten.text, 60);
      if (!tag || freieTage(tag, tag).size) throw new ApiFehler(409, 'An diesem Tag ist kein Unterricht.');
      const plan = [...new Set(memberIds)].map((id) => [id, stundenAm(id, tag)]).filter(([, stunden]) => stunden.length);
      if (!plan.length) throw new ApiFehler(409, 'An diesem Tag ist kein Unterricht.');
      db.transaktion(() => {
        for (const [id, stunden] of plan) {
          db.prepare(`DELETE FROM lesson_changes WHERE member_id = ? AND date = ?${cancelled ? '' : " AND kind = 'cancelled'"}`).run(id, tag);
          if (cancelled) for (const s of stunden) db.prepare("INSERT INTO lesson_changes (member_id, date, period, kind, text) VALUES (?, ?, ?, 'cancelled', ?)").run(id, tag, s.period, text);
        }
      });
      return geaendert();
    } },

    'GET /api/timetables': { admin: true, lauf: () => ({
      subjects: fachliste(),
      timetables: db.prepare('SELECT * FROM timetables ORDER BY member_id, valid_from DESC').all().map((p) => ({
        id: p.id, memberId: p.member_id, validFrom: p.valid_from,
        periods: zeiten.all(p.id).map(({ start, end }) => ({ start, end })), lessons: faecher.all(p.id).map((f) => ({ ...f })),
      })),
    }) },
    // Die Fachliste macht nur Vorschlaege. Im Plan steht der Name selbst, daher bleibt dort auch Geloeschtes stehen.
    'POST /api/subjects': { admin: true, lauf(ctx) {
      const liste = fachliste();
      if (liste.length >= FAECHER_MAX) throw new ApiFehler(409, `Mehr als ${FAECHER_MAX} Fächer sind nicht möglich.`);
      merkeFaecher([...liste, leseFach(ctx.daten.name, liste)]);
      return geaendert();
    } },
    // Umbenennen gilt auch in allen Plaenen.
    'PUT /api/subjects': { admin: true, lauf(ctx) {
      const liste = fachliste();
      const alt = ctx.daten.from;
      if (!liste.includes(alt)) throw new ApiFehler(404, FACH_WEG);
      const neu = leseFach(ctx.daten.name, liste, alt);
      db.transaktion(() => {
        merkeFaecher(liste.map((f) => (f === alt ? neu : f)));
        const gleiche = db.prepare('SELECT DISTINCT subject FROM timetable_lessons').all().filter((z) => klein(z.subject) === klein(alt));
        for (const z of gleiche) db.prepare('UPDATE timetable_lessons SET subject = ? WHERE subject = ?').run(neu, z.subject);
      });
      return geaendert();
    } },
    'DELETE /api/subjects': { admin: true, lauf(ctx) {
      const liste = fachliste();
      if (!liste.includes(ctx.daten.name)) throw new ApiFehler(404, FACH_WEG);
      merkeFaecher(liste.filter((f) => f !== ctx.daten.name));
      return geaendert();
    } },
    'POST /api/timetables': { admin: true, lauf(ctx) {
      const mitglied = ctx.daten.memberId;
      if (!Number.isInteger(mitglied) || !db.prepare('SELECT 1 FROM members WHERE id = ?').get(mitglied)) throw new ApiFehler(400, 'Bitte auswählen, für wen der Stundenplan ist.');
      const id = speichere(null, mitglied, lesePlan(ctx.daten));
      return { ...geaendert(), id };
    } },
    'PUT /api/timetables/:id': { admin: true, lauf(ctx) {
      speichere(ctx.id, hole(ctx.id).member_id, lesePlan(ctx.daten));
      return geaendert();
    } },
    'DELETE /api/timetables/:id': { admin: true, lauf(ctx) {
      hole(ctx.id);
      db.prepare('DELETE FROM timetables WHERE id = ?').run(ctx.id);
      return geaendert();
    } },
  };
}

module.exports = { stundenplanRouten };
