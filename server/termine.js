'use strict';
const { ApiFehler, pflichttext, freitext, datum, uhrzeit, jaNein } = require('./pruefe.js');
const { plusTage, tageZwischen, tagZahl, ortszeit } = require('./zeit.js');
const { tagNummer, letzteNummer, nummerVon, ausrichten } = require('./wiederholung.js');
const { geburtsdatum, alterAm, geburtstagText, geburtstageZwischen, JAHR_UNBEKANNT } = require('./geburtstage.js');
const { feiertage } = require('./feiertage.js');
const { regelVon, leseWiederholung, leseErinnerung } = require('./regeln.js');
const { packKopie, packUmzug, verknuepfungKopie } = require('./packtag.js');
const { leseWorte, passt, naechsterTag, dauerVon } = require('./suche.js');
const { terminDatei, dateiName } = require('./termindatei.js');

const TREFFER_MAX = 50;
const WEG = 'Diesen Termin gibt es nicht mehr.';
// Aliasnamen, damit die gemeinsamen Regeln fuer Aufgaben auch hier passen.
// Dieselben Schluessel wie TERMINFARBEN in public/kalender.js, ein Test vergleicht beide.
const TERMINFARBEN = ['kirsche', 'mandarine', 'zitrone', 'limette', 'tanne', 'hellblau', 'ozean', 'traube', 'beere', 'kakao', 'grafit',
  'koralle', 'pfirsich', 'sonne', 'minze', 'petrol', 'himmel', 'lavendel', 'flieder', 'rose', 'sand'];
// Farbe fuer Termine mit mehreren Personen, die auf "Automatisch" stehen. Waehlbar in der Verwaltung.
const gemeinsameFarbe = (db) => db.prepare("SELECT wert FROM meta WHERE schluessel = 'gemeinsame_farbe'").get()?.wert ?? 'hellblau';
// Fuer die Begruessung auf der Familientafel. Leer heisst: noch keiner eingetragen.
const familienname = (db) => db.prepare("SELECT wert FROM meta WHERE schluessel = 'familienname'").get()?.wert ?? '';
const SPALTEN = 'e.*, e.start_date AS due_date, e.start_time AS due_time';

function termine({ db }) {
  const alleBetroffenen = db.prepare(`SELECT member_id AS id FROM event_members WHERE event_id = ?
    UNION SELECT pickup_member FROM events WHERE id = ? AND pickup_member IS NOT NULL`);
  // Betroffen ist, wer ausgewaehlt wurde oder abholt.
  const betroffene = (id) => alleBetroffenen.all(id, id).map((z) => z.id);
  const vonKind = db.prepare('SELECT 1 FROM events e JOIN members m ON m.id = e.created_by WHERE e.id = ? AND m.is_child = 1');

  return {
    betroffene,
    vonKind: (id) => Boolean(vonKind.get(id)),
    // Zentrale Stelle fuer die Sichtbarkeit. Jede Ausgabe muss hier durch.
    // Wer verwaltet, sieht und aendert alles ausser Privatem. Von Kindern Angelegtes ist nie privat vor ihnen.
    sicht(termin, person) {
      const dabei = betroffene(termin.id).includes(person.id);
      const verwaltet = person.role === 'admin' && (!termin.private || Boolean(vonKind.get(termin.id)));
      return { sehen: dabei || verwaltet, dabei, aendern: person.is_child ? dabei && termin.created_by === person.id : dabei || verwaltet };
    },
    // Wer von einer Aenderung erfahren darf, ohne den Inhalt zu bekommen.
    zuschauer(id) {
      const offen = db.prepare('SELECT 1 FROM events WHERE id = ? AND private = 0').get(id) || vonKind.get(id);
      const verwaltende = offen ? db.prepare("SELECT id FROM members WHERE role = 'admin'").all().map((z) => z.id) : [];
      return [...new Set([...betroffene(id), ...verwaltende])];
    },
    // Vor dem Entfernen einer Person: Termine, die danach niemandem mehr gehoeren oder die niemand mehr sehen koennte.
    nurVon(personId) {
      const hatKonto = db.prepare('SELECT 1 FROM members WHERE id = ? AND password IS NOT NULL');
      return db.prepare('SELECT id, private FROM events').all().filter((t) => {
        const wer = betroffene(t.id);
        const andere = wer.filter((x) => x !== personId);
        return wer.includes(personId) && (!andere.length || (t.private && !andere.some((x) => hatKonto.get(x))));
      }).map((t) => t.id);
    },
  };
}

function terminText(t, tag, zeit, jetzt = Date.now()) {
  const abstand = tageZwischen(ortszeit(jetzt).tag, tag);
  const wann = { 0: 'Heute', 1: 'Morgen', '-1': 'Gestern' }[abstand]
    || new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(tagZahl(tag) * 24 * 3600 * 1000);
  return [zeit ? `${wann}, ${zeit}` : wann, t.place].filter(Boolean).join(' · ');
}

function terminRouten({ db, live, push, ferien, anhaenge }) {
  const { betroffene, sicht, zuschauer, vonKind } = termine({ db });
  const geburtstagId = db.prepare("SELECT id FROM event_categories WHERE fixed = 'birthday'").get().id;
  const ausgefallen = db.prepare('SELECT 1 FROM event_exceptions WHERE event_id = ? AND occurrence = ?');

  function hole(ctx, nurAnsehen = false) {
    const t = db.prepare(`SELECT ${SPALTEN} FROM events e WHERE e.id = ?`).get(ctx.id);
    // Unsichtbares und Geloeschtes sehen gleich aus.
    const s = t && sicht(t, ctx.sitzung.member);
    if (!s?.sehen) throw new ApiFehler(404, WEG);
    if (!s.aendern && !nurAnsehen) throw new ApiFehler(403, 'Diesen Termin darfst du nur ansehen.');
    return t;
  }

  function terminDavor(t, tag) {
    const regel = regelVon(t);
    for (let n = nummerVon(regel, tag) - 1; n >= 0; n--) {
      const davor = tagNummer(regel, n);
      if (!ausgefallen.get(t.id, davor)) return davor;
    }
    return null;
  }

  // Bei Serien: welcher einzelne Termin gemeint ist und was die Aenderung umfasst: "one", "following" oder "all".
  function leseUmfang(t, d, erlaubt = ['one', 'following', 'all']) {
    // Ein Geburtstag gilt immer als Ganzes.
    if (!t.repeat_unit || t.birth_year !== null) return { umfang: 'all', nurEiner: false, tag: t.start_date };
    if (!erlaubt.includes(d.scope)) throw new ApiFehler(400, 'Ungültige Daten.');
    const tag = datum(d.occurrence);
    if (!tag || nummerVon(regelVon(t), tag) < 0 || ausgefallen.get(t.id, tag)) throw new ApiFehler(409, 'Der Termin wurde inzwischen geändert.');
    // Findet davor kein Termin statt, ist "diesen und alle folgenden" die ganze Serie.
    const davor = d.scope === 'following' ? terminDavor(t, tag) : null;
    return { umfang: d.scope === 'following' && !davor ? 'all' : d.scope, nurEiner: d.scope === 'one', tag, davor };
  }

  // Von Kindern Angelegtes bleibt fuer die Eltern sichtbar. Aeltere, noch geoeffnete Apps kennen "private" nicht.
  // Dort hiess "nicht ausgewaehlt" auch "sieht es nicht", also gilt ein neuer Termin von dort als privat.
  function lesePrivat(ctx, alt) {
    const ich = ctx.sitzung.member;
    if (alt ? vonKind(alt.id) : ich.is_child) return 0;
    if (ctx.daten.private === undefined) return alt ? alt.private : 1;
    const privat = jaNein(ctx.daten.private) ? 1 : 0;
    if (alt && privat && !alt.private && !betroffene(alt.id).includes(ich.id)) throw new ApiFehler(403, 'Auf privat stellen kann einen Termin nur, wer selbst eingetragen ist.');
    return privat;
  }

  // Aeltere, noch geoeffnete Apps schicken das Feld nicht mit, dann bleibt es beim Bisherigen.
  const leseTafelwahl = (d, alt) => (d.hideOnBoard === undefined ? alt?.hide_on_board ?? 0 : jaNein(d.hideOnBoard) ? 1 : 0);

  function leseFarbe(d, alt) {
    if (d.color === undefined) return alt?.color ?? null;
    if (d.color === null || d.color === 'none' || TERMINFARBEN.includes(d.color)) return d.color;
    throw new ApiFehler(400, 'Diese Farbe gibt es nicht.');
  }

  function lesePersonen(ids, abholer, privat) {
    if (!Array.isArray(ids) || ids.length > 50 || !ids.every(Number.isInteger)) throw new ApiFehler(400, 'Ungültige Daten.');
    const personen = [...new Set(ids)];
    if (abholer !== null && !Number.isInteger(abholer)) throw new ApiFehler(400, 'Ungültige Daten.');
    const alle = [...new Set([...personen, ...(abholer ? [abholer] : [])])];
    const gefunden = alle.map((id) => db.prepare('SELECT password FROM members WHERE id = ?').get(id));
    if (gefunden.some((m) => !m)) throw new ApiFehler(409, 'Eine ausgewählte Person gibt es nicht mehr.');
    if (!personen.length) throw new ApiFehler(400, 'Bitte auswählen, für wen der Termin ist.');
    if (privat && !gefunden.some((m) => m.password)) throw new ApiFehler(400, 'Bei einem privaten Termin braucht mindestens eine Person eine Anmeldung, sonst kann ihn niemand sehen.');
    return { personen, alle };
  }

  // Geburtstag von jemandem ohne Konto: nur Name, Datum, Personen und Notiz.
  function leseGeburtstag(d, privat, alt) {
    const name = pflichttext(d.title, 60, 'einen Namen');
    let geboren = geburtsdatum(d.birthDate);
    if (!geboren) throw new ApiFehler(400, 'Bitte das Geburtsdatum wählen.');
    if (d.yearUnknown) geboren = JAHR_UNBEKANNT + geboren.slice(4);
    const { personen, alle } = lesePersonen(d.members ?? [], null, privat);
    return {
      personen, alle,
      felder: {
        private: privat, hide_on_board: leseTafelwahl(d, alt), title: name, category_id: geburtstagId, start_date: geboren, start_time: null, end_date: geboren, end_time: null,
        place: '', note: freitext(d.note, 1000), pickup_member: null, pickup_text: '',
        repeat_unit: 'year', repeat_every: 1, repeat_days: '', repeat_until: null, remind: 'birthday',
        birth_year: d.yearUnknown ? 0 : Number(geboren.slice(0, 4)),
      },
    };
  }

  function lese(d, privat, { alt, nurEiner, tag } = {}) {
    const titel = pflichttext(d.title, 120, 'einen Titel');
    let start = datum(d.start);
    if (!start) throw new ApiFehler(400, 'Bitte ein Datum für den Beginn wählen.');
    const startZeit = uhrzeit(d.startTime);
    const ende = datum(d.end) || start;
    const endZeit = startZeit ? uhrzeit(d.endTime) : null;
    const dauer = tageZwischen(start, ende);
    if (dauer < 0 || (dauer === 0 && endZeit && endZeit < startZeit)) throw new ApiFehler(400, 'Das Ende liegt vor dem Beginn.');
    if (dauer > 365) throw new ApiFehler(400, 'Ein Termin kann höchstens ein Jahr dauern.');

    // Aeltere, noch geoeffnete Apps schicken keine Kategorie mit, dann bleibt die bisherige.
    const kategorie = d.category === undefined ? alt?.category_id ?? null : d.category || null;
    if (kategorie !== null) {
      if (!Number.isInteger(kategorie)) throw new ApiFehler(400, 'Ungültige Daten.');
      const k = db.prepare('SELECT fixed FROM event_categories WHERE id = ?').get(kategorie);
      if (!k) throw new ApiFehler(409, 'Diese Kategorie gibt es nicht mehr.');
      if (k.fixed) throw new ApiFehler(400, 'Ein Termin lässt sich nicht in einen Geburtstag umwandeln. Bitte den Geburtstag neu anlegen.');
    }

    const abholer = d.pickupMember ?? null;
    const { personen, alle } = lesePersonen(d.members ?? [], abholer, privat);

    const wdh = nurEiner ? null : leseWiederholung(d, start);
    const bezug = start;
    if (wdh) {
      let tage = wdh.days ? wdh.days.split(',').map(Number) : [];
      if (alt?.repeat_unit) {
        // Verschoben wird die ganze Serie um denselben Abstand, der erste Termin bleibt der Anfang.
        const schritt = tageZwischen(tag, start);
        if (schritt && wdh.unit === 'week' && wdh.days === alt.repeat_days) {
          tage = tage.map((x) => ((((x - 1 + schritt) % 7) + 7) % 7) + 1).sort();
          wdh.days = tage.join(',');
        }
        start = plusTage(alt.start_date, schritt);
      }
      start = ausrichten(wdh.unit, tage, start);
      if (wdh.until && wdh.until < start) throw new ApiFehler(400, 'Das Ende der Wiederholung liegt vor dem ersten Termin.');
    }
    const erinnerung = leseErinnerung(d, { serie: Boolean(wdh), bezug, zeit: startZeit, bisher: alt?.remind, vergangenesErlaubt: nurEiner });
    return {
      personen, alle, abholer,
      felder: {
        private: privat, hide_on_board: leseTafelwahl(d, alt), color: leseFarbe(d, alt), title: titel, category_id: kategorie, start_date: start, start_time: startZeit, end_date: plusTage(start, dauer), end_time: endZeit,
        place: freitext(d.place, 120), note: freitext(d.note, 1000), pickup_member: abholer,
        pickup_text: abholer ? '' : freitext(d.pickupText, 40), repeat_unit: wdh?.unit ?? null, repeat_every: wdh?.every ?? null,
        repeat_days: wdh ? wdh.days : null, repeat_until: wdh?.until ?? null, remind: erinnerung,
      },
    };
  }

  // Wandert eine Serie, wandern ihre ausgelassenen Tage mit. Sonst tauchten geloeschte Termine wieder auf.
  function verschiebeAusnahmen(alt, f) {
    if (!alt.repeat_unit || !f.repeat_unit) return;
    const [von, nach] = [regelVon(alt), regelVon({ ...f, due_date: f.start_date })];
    if (von.unit !== nach.unit || von.every !== nach.every || von.days.length !== nach.days.length) return;
    const tage = db.prepare('SELECT occurrence FROM event_exceptions WHERE event_id = ?').all(alt.id).map((z) => z.occurrence);
    db.prepare('DELETE FROM event_exceptions WHERE event_id = ?').run(alt.id);
    for (const tag of tage) {
      const nummer = nummerVon(von, tag);
      const neu = nummer < 0 ? null : tagNummer(nach, nummer);
      if (neu) db.prepare('INSERT OR IGNORE INTO event_exceptions (event_id, occurrence) VALUES (?, ?)').run(alt.id, neu);
    }
  }

  function schreibe(id, felder, personen) {
    const namen = Object.keys(felder);
    if (id) db.prepare(`UPDATE events SET ${namen.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(felder), id);
    else id = db.prepare(`INSERT INTO events (${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')})`).run(...Object.values(felder)).lastInsertRowid;
    db.prepare('DELETE FROM event_members WHERE event_id = ?').run(id);
    for (const p of personen) db.prepare('INSERT INTO event_members (event_id, member_id) VALUES (?, ?)').run(id, p);
    return id;
  }

  // Nachricht an neu Eingetragene und, wenn sich die Zeit geaendert hat, an die Uebrigen.
  function sageBescheid(ctx, { vorher, neu, tag, zeitGeaendert }) {
    const f = neu.felder;
    if (plusTage(tag, tageZwischen(f.start_date, f.end_date)) < ortszeit(Date.now()).tag) return;
    const ich = ctx.sitzung.member;
    for (const person of neu.alle) {
      const istNeu = !vorher.includes(person);
      if (person === ich.id || (!istNeu && !zeitGeaendert)) continue;
      push.anPerson(person, {
        title: `${istNeu ? 'Neuer Termin' : 'Termin geändert'}: ${f.title}`,
        body: [terminText(f, tag, f.start_time), neu.abholer === person && 'Du holst ab', `von ${ich.name}`].filter(Boolean).join(' · '),
        pfad: `/?ansicht=kalender&tag=${tag}`,
      });
    }
  }

  const melde = (...ids) => live.melde('events', [...new Set(ids.flat())]);

  const personenVon = db.prepare('SELECT member_id FROM event_members WHERE event_id = ? ORDER BY member_id');
  // Ein Termin an einem bestimmten Tag, so wie die App ihn bekommt. "s" ist das Ergebnis von sicht().
  function ausgabe(t, s, tag) {
    const geburtstag = t.birth_year !== null;
    const regel = regelVon(t);
    return {
      id: t.id, title: geburtstag ? geburtstagText(t.title, t.birth_year && alterAm(t.start_date, tag)) : t.title,
      birthday: geburtstag ? { name: t.title, date: t.start_date, yearKnown: t.birth_year > 0 } : null, category: t.category_id ?? 0, start: tag, startTime: t.start_time, end: plusTage(tag, tageZwischen(t.start_date, t.end_date)), endTime: t.end_time,
      place: t.place, note: t.note, members: personenVon.all(t.id).map((z) => z.member_id), pickupMember: t.pickup_member, pickupText: t.pickup_text,
      files: geburtstag ? [] : anhaenge.vonTermin(t.id),
      repeat: regel ? { unit: regel.unit, every: regel.every, days: regel.days, until: regel.until } : null,
      remind: t.remind, createdBy: t.created_by, canEdit: s.aendern, readAlong: !s.dabei, private: t.private === 1, hideOnBoard: t.hide_on_board === 1, color: t.color, fromChild: vonKind(t.id),
    };
  }
  const mitgliedGeburtstag = (m, tag) => ({
    id: `m${m.id}`, title: geburtstagText(m.name, alterAm(m.birth_date, tag)), birthday: { member: m.id }, category: geburtstagId,
    start: tag, startTime: null, end: tag, endTime: null, place: '', note: '', members: [m.id], pickupMember: null, pickupText: '',
    files: [], repeat: null, remind: null, createdBy: null, canEdit: false, readAlong: false, private: false, hideOnBoard: false, color: null, fromChild: false,
  });
  const schluessel = (e) => `${e.start} ${e.startTime || ''}`;
  const nachZeit = (a, b) => schluessel(a).localeCompare(schluessel(b)) || String(a.id).localeCompare(String(b.id), 'de', { numeric: true });

  return {
    // POST, damit der Suchtext nicht in den Protokollen von NGINX landet. Gezaehlt wird nur, was die Person sehen darf.
    'POST /api/events/search': { lauf(ctx) {
      const worte = leseWorte(ctx.daten.q);
      const ich = ctx.sitzung.member;
      const heute = ortszeit(Date.now()).tag;
      const namen = new Map(db.prepare('SELECT id, name FROM members').all().map((m) => [m.id, m.name]));
      const kategorien = new Map(db.prepare('SELECT id, name FROM event_categories').all().map((k) => [k.id, k.name]));
      const alle = [];
      for (const t of db.prepare(`SELECT ${SPALTEN} FROM events e`).all()) {
        if (!passt(worte, [t.title, t.place, t.note, t.pickup_text, kategorien.get(t.category_id) ?? 'Standard', ...betroffene(t.id).map((id) => namen.get(id)), ...anhaenge.vonTermin(t.id).map((f) => f.name)])) continue;
        const s = sicht(t, ich);
        if (!s.sehen) continue;
        const regel = regelVon(t);
        const tag = regel ? naechsterTag(regel, dauerVon(t), heute, (x) => Boolean(ausgefallen.get(t.id, x))) : t.start_date;
        if (tag) alle.push(ausgabe(t, s, tag));
      }
      for (const m of db.prepare('SELECT id, name, birth_date FROM members WHERE birth_date IS NOT NULL').all()) {
        if (!passt(worte, [m.name, 'Geburtstag'])) continue;
        const [tag] = geburtstageZwischen(m.birth_date, heute, plusTage(heute, 366));
        if (tag) alle.push(mitgliedGeburtstag(m, tag));
      }
      const kommend = alle.filter((e) => e.end >= heute).sort(nachZeit);
      const vorbei = alle.filter((e) => e.end < heute).sort((a, b) => nachZeit(b, a));
      return { upcoming: kommend.slice(0, TREFFER_MAX), upcomingTotal: kommend.length, past: vorbei.slice(0, TREFFER_MAX), pastTotal: vorbei.length };
    } },

    'GET /api/events': { lauf(ctx) {
      const von = datum(ctx.query.get('from'));
      const bis = datum(ctx.query.get('to'));
      if (!von || !bis || bis < von || tageZwischen(von, bis) > 370) throw new ApiFehler(400, 'Ungültiger Zeitraum.');
      const ich = ctx.sitzung.member;
      const events = [];
      for (const t of db.prepare(`SELECT ${SPALTEN} FROM events e WHERE e.start_date <= ? AND (e.repeat_unit IS NOT NULL OR e.end_date >= ?)`).all(bis, von)) {
        const s = sicht(t, ich);
        if (!s.sehen) continue;
        const dauer = tageZwischen(t.start_date, t.end_date);
        const regel = regelVon(t);
        const tage = [];
        if (!regel) tage.push(t.start_date);
        else {
          for (let n = Math.max(letzteNummer(regel, plusTage(von, -dauer - 1)), 0); ; n++) {
            const tag = tagNummer(regel, n);
            if (tag === null || tag > bis) break;
            if (plusTage(tag, dauer) >= von && !ausgefallen.get(t.id, tag)) tage.push(tag);
          }
        }
        for (const tag of tage) events.push(ausgabe(t, s, tag));
      }
      // Geburtstage der Mitglieder entstehen aus dem Geburtsdatum und sind fuer alle sichtbar.
      for (const m of db.prepare('SELECT id, name, birth_date FROM members WHERE birth_date IS NOT NULL').all()) {
        for (const tag of geburtstageZwischen(m.birth_date, von, bis)) {
          events.push(mitgliedGeburtstag(m, tag));
        }
      }
      events.sort(nachZeit);
      return {
        events,
        holidays: ich.show_holidays ? feiertage(von, bis, ferien.land()) : [],
        vacations: ich.show_vacations ? ferien.zwischen(von, bis) : [],
      };
    } },

    'POST /api/events': { lauf(ctx) {
      const geburtstag = ctx.daten.category === geburtstagId;
      const privat = lesePrivat(ctx, null);
      const neu = geburtstag ? leseGeburtstag(ctx.daten, privat) : lese(ctx.daten, privat);
      const dateien = geburtstag ? [] : anhaenge.pruefe(ctx.daten.files ?? [], ctx.sitzung.member);
      const id = db.transaktion(() => {
        const neueId = schreibe(null, { ...neu.felder, remind_since: Date.now(), created_by: ctx.sitzung.member.id }, neu.personen);
        anhaenge.setze(neueId, dateien);
        return neueId;
      });
      melde(zuschauer(id));
      // Geburtstage melden sich nur mit ihrer Erinnerung.
      if (!geburtstag) sageBescheid(ctx, { vorher: [], neu, tag: neu.felder.start_date });
      return { id };
    } },

    // Kalenderdatei fuer Menschen ohne die App. Wer den Termin sieht, darf ihn weitergeben.
    'POST /api/events/:id/share': { lauf(ctx) {
      const t = hole(ctx, true);
      if (t.birth_year !== null) throw new ApiFehler(400, 'Geburtstage lassen sich nicht teilen.');
      const { nurEiner, tag } = leseUmfang(t, ctx.daten, ['one', 'all']);
      const ausnahmen = db.prepare('SELECT occurrence FROM event_exceptions WHERE event_id = ? ORDER BY occurrence').all(t.id).map((x) => x.occurrence);
      return { name: dateiName(t.title), ical: terminDatei(t, { regel: regelVon(t), ausnahmen, tag: nurEiner ? tag : null, notiz: jaNein(ctx.daten.note ?? false), instanz: push.publicKey }) };
    } },

    'PUT /api/events/:id': { lauf(ctx) {
      const alt = hole(ctx);
      const privat = lesePrivat(ctx, alt);
      if (alt.birth_year !== null) {
        const neu = leseGeburtstag(ctx.daten, privat, alt);
        const vorher = zuschauer(alt.id);
        db.transaktion(() => schreibe(alt.id, neu.felder, neu.personen));
        melde(vorher, zuschauer(alt.id));
        return { id: alt.id };
      }
      const { umfang, nurEiner, tag, davor } = leseUmfang(alt, ctx.daten);
      const teilen = umfang === 'following';
      // Die neue Serie rechnet ab dem gewaehlten Tag, als haette die alte dort begonnen.
      const abHier = teilen ? { ...alt, start_date: tag, due_date: tag, end_date: plusTage(tag, tageZwischen(alt.start_date, alt.end_date)) } : alt;
      const neu = lese(ctx.daten, privat, { alt: abHier, nurEiner, tag });
      // Eine Serie am 31. faellt im Februar auf den 28. Von dort aus liefe sie fuer immer am 28. weiter.
      if (teilen && ['month', 'year'].includes(neu.felder.repeat_unit) && neu.felder.start_date === tag && tag.slice(8) !== alt.start_date.slice(8)) {
        throw new ApiFehler(400, `Dieser Monat hat keinen ${Number(alt.start_date.slice(8))}. Öffne dafür den Termin davor oder danach.`);
      }
      const vorher = betroffene(alt.id);
      const vorherZuschauer = zuschauer(alt.id);
      const f = neu.felder;
      const dauer = (x) => tageZwischen(x.start_date, x.end_date);
      const zeitGeaendert = datum(ctx.daten.start) !== tag || f.start_time !== alt.start_time || f.end_time !== alt.end_time || dauer(f) !== dauer(alt)
        || (!nurEiner && ['repeat_unit', 'repeat_every', 'repeat_days'].some((k) => f[k] !== alt[k]));
      // Aeltere, noch geoeffnete Apps schicken keine Anhaenge mit, dann bleiben die bisherigen.
      const dateien = anhaenge.pruefe(ctx.daten.files ?? anhaenge.vonTermin(alt.id).map((x) => x.id), ctx.sitzung.member, alt.id);
      let entfernt = [];
      const id = db.transaktion(() => {
        if (umfang === 'all') {
          entfernt = anhaenge.setze(alt.id, dateien);
          verschiebeAusnahmen(alt, f);
          return schreibe(alt.id, { ...f, remind_since: zeitGeaendert || f.remind !== alt.remind ? Date.now() : alt.remind_since }, neu.personen);
        }
        // Ein einzelner Termin loest sich aus der Serie und ist danach eigenstaendig. Bei "following" endet die alte
        // Serie mit dem Termin davor, und ab hier beginnt eine neue.
        // Packlisten kommen als Kopie mit: alle, die genannten oder (aeltere, noch geoeffnete Apps) keine.
        const { copyPacks } = ctx.daten;
        const nur = Array.isArray(copyPacks) ? new Map(copyPacks.filter((p) => Number.isInteger(p?.id)).map((p) => [p.id, p.remind === true])) : undefined;
        const kopierePackliste = copyPacks === false ? () => false
          : teilen && plusTage(davor, tageZwischen(alt.start_date, alt.end_date)) < ortszeit(Date.now()).tag ? packUmzug(db, alt, tag, nur) : packKopie(db, alt, tag, ctx.sitzung.member.id, nur);
        const verknuepfe = verknuepfungKopie(db, alt.id);
        const ausnahmen = teilen && f.repeat_unit ? db.prepare('SELECT occurrence FROM event_exceptions WHERE event_id = ? AND occurrence > ?').all(alt.id, tag) : [];
        if (teilen) db.prepare('UPDATE events SET repeat_until = ? WHERE id = ?').run(davor, alt.id);
        else db.prepare('INSERT INTO event_exceptions (event_id, occurrence) VALUES (?, ?)').run(alt.id, tag);
        // Der geloeste Termin verweist auf dieselben Dateien, sie werden nicht kopiert.
        const neueId = schreibe(null, { ...f, remind_since: Date.now(), created_by: alt.created_by, import_id: alt.import_id }, neu.personen);
        for (const { occurrence } of ausnahmen) db.prepare('INSERT INTO event_exceptions (event_id, occurrence) VALUES (?, ?)').run(neueId, occurrence);
        if (ausnahmen.length) verschiebeAusnahmen({ ...abHier, id: neueId }, f);
        anhaenge.setze(neueId, dateien);
        if (kopierePackliste(neueId)) live.melde('packs');
        if (verknuepfe(neueId)) live.melde('shopping');
        return neueId;
      });
      anhaenge.loescheUnbenutzte(entfernt);
      melde(vorherZuschauer, zuschauer(id));
      sageBescheid(ctx, { vorher, neu, zeitGeaendert, tag: datum(ctx.daten.start) });
      return { id };
    } },

    'DELETE /api/events/:id': { lauf(ctx) {
      const alt = hole(ctx);
      const { umfang, nurEiner, tag, davor } = leseUmfang(alt, ctx.daten);
      const wer = zuschauer(alt.id);
      if (nurEiner) db.prepare('INSERT INTO event_exceptions (event_id, occurrence) VALUES (?, ?)').run(alt.id, tag);
      else if (umfang === 'following') db.prepare('UPDATE events SET repeat_until = ? WHERE id = ?').run(davor, alt.id);
      else {
        const dateien = anhaenge.vonTermin(alt.id).map((x) => x.id);
        db.prepare('DELETE FROM events WHERE id = ?').run(alt.id);
        anhaenge.loescheUnbenutzte(dateien);
      }
      melde(wer);
      return {};
    } },
  };
}

module.exports = { termine, terminRouten, terminText, SPALTEN, TERMINFARBEN, gemeinsameFarbe, familienname };
