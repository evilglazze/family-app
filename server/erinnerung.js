'use strict';
const { plusTage, tageZwischen, ortszeit } = require('./zeit.js');
const { nummerVon } = require('./wiederholung.js');
const { erinnerungsZeit, regelVon, codesVon, TAGE_VORHER } = require('./regeln.js');
const { zustaendig, gruppeVon } = require('./todos.js');
const { alterAm, geburtstagText } = require('./geburtstage.js');
const { termine, terminText, SPALTEN } = require('./termine.js');
const { packErinnerung } = require('./packlisten.js');
const { einkaufErinnerung } = require('./terminlisten.js');
const { safeErinnerung } = require('./safe.js');

const TAKT_MS = 20000;
// So lange wird eine Erinnerung nachgeholt, etwa nach einem Neustart oder ohne Internet.
const NACHHOLEN_MS = 12 * 3600 * 1000;

// Alle Ausfuehrungen einer Aufgabe oder eines Termins, deren Erinnerung jetzt ansteht.
const anstehend = (eintrag, jetzt) => codesVon(eintrag.remind).flatMap((code) => anstehendFuer(eintrag, code, jetzt));

function anstehendFuer(todo, code, jetzt) {
  const treffer = [];
  const pruefe = (tag) => {
    const zeit = erinnerungsZeit(code, tag, todo.due_time);
    if (zeit !== null && zeit <= jetzt && zeit > jetzt - NACHHOLEN_MS && zeit > todo.remind_since - 60000) treffer.push({ tag, zeit });
  };
  const regel = regelVon(todo);
  if (!regel) {
    pruefe(todo.due_date);
    return treffer;
  }
  // Aus dem Abstand folgt, welche Faelligkeiten ueberhaupt in Frage kommen.
  const abstand = Number(TAGE_VORHER.exec(code)?.[1] ?? 0);
  const mitte = plusTage(ortszeit(jetzt).tag, abstand);
  for (const n of [-1, 0, 1]) {
    const tag = plusTage(mitte, n);
    if (nummerVon(regel, tag) >= 0) pruefe(tag);
  }
  return treffer;
}

function text(todo, tag, jetzt) {
  if (!tag) return 'Erinnerung';
  const abstand = tageZwischen(ortszeit(jetzt).tag, tag);
  const [j, m, t] = tag.split('-');
  const wann = { 0: 'Heute', 1: 'Morgen', '-1': 'Gestern' }[abstand] || `Am ${t}.${m}.${j}`;
  return `${wann} fällig${todo.due_time ? `, ${todo.due_time} Uhr` : ''}`;
}

function neueErinnerungen({ db, push }) {
  const { betroffene } = termine({ db });
  // Aufgaben und Termine fuehren je eine eigene Liste verschickter Erinnerungen.
  const vermerk = (tabelle, spalte) => ({
    setze: db.prepare(`INSERT OR IGNORE INTO ${tabelle} (${spalte}, occurrence, remind_at, member_id) VALUES (?, ?, ?, ?)`),
    loesche: db.prepare(`DELETE FROM ${tabelle} WHERE ${spalte} = ? AND occurrence = ? AND remind_at = ? AND member_id = ?`),
    raeumeAuf: db.prepare(`DELETE FROM ${tabelle} WHERE remind_at < ?`),
    gibtEs: db.prepare(`SELECT 1 FROM ${tabelle} WHERE ${spalte} = ? AND occurrence = ? AND remind_at = ? AND member_id = ?`),
  });
  // Wer Geburtstagserinnerungen abgeschaltet hat, bekommt keine.
  const willGeburtstage = db.prepare('SELECT 1 FROM members WHERE id = ? AND birthday_reminders = 1');
  const quellen = [{
    vermerk: vermerk('reminders_sent', 'todo_id'),
    eintraege: db.prepare('SELECT * FROM todos WHERE remind IS NOT NULL AND done_at IS NULL'),
    entfaellt: db.prepare('SELECT 1 FROM todo_completions WHERE todo_id = ? AND occurrence = ?'),
    personen: (todo, tag) => zustaendig(todo, gruppeVon(db, todo.id), tag),
    inhalt: (todo, tag, person, jetzt) => ({ title: todo.title, body: text(todo, tag, jetzt), pfad: '/?ansicht=todos' }),
  }, {
    vermerk: vermerk('event_reminders_sent', 'event_id'),
    eintraege: db.prepare(`SELECT ${SPALTEN}, (SELECT name FROM imports i WHERE i.id = e.import_id) AS import_name FROM events e WHERE e.remind IS NOT NULL`),
    entfaellt: db.prepare('SELECT 1 FROM event_exceptions WHERE event_id = ? AND occurrence = ?'),
    personen: (termin) => betroffene(termin.id).filter((p) => termin.birth_year === null || willGeburtstage.get(p)),
    inhalt: (termin, tag, person, jetzt) => ({
      title: termin.birth_year === null ? termin.title : geburtstagText(termin.title, termin.birth_year && alterAm(termin.start_date, tag)), body: [terminText(termin, tag, termin.start_time, jetzt), termin.pickup_member === person && 'Du holst ab'].filter(Boolean).join(' · '),
      pfad: `/?ansicht=kalender&tag=${tag}`,
    }),
    // Ganztaegige Termine aus demselben Import kommen am selben Tag als eine Nachricht, etwa zwei Tonnen.
    buendel: (termin, tag, zeit, person) => (termin.import_id !== null && termin.start_time === null && termin.birth_year === null && termin.pickup_member !== person ? [termin.import_id, tag, zeit, person].join('|') : null),
  }, {
    // Geburtstage der Mitglieder: an alle anderen
    vermerk: vermerk('birthday_reminders_sent', 'birthday_of'),
    eintraege: db.prepare(`SELECT id, name, birth_date AS due_date, 'birthday' AS remind, 0 AS remind_since,
      'year' AS repeat_unit, 1 AS repeat_every FROM members WHERE birth_date IS NOT NULL`),
    entfaellt: { get: () => false },
    personen: (kind) => db.prepare('SELECT id FROM members WHERE id <> ? AND birthday_reminders = 1').all(kind.id).map((z) => z.id),
    inhalt: (kind, tag, person, jetzt) => ({
      title: geburtstagText(kind.name, alterAm(kind.due_date, tag)), body: terminText({}, tag, null, jetzt), pfad: `/?ansicht=kalender&tag=${tag}`,
    }),
  }, {
    vermerk: vermerk('upkeep_reminders_sent', 'upkeep_id'),
    eintraege: db.prepare("SELECT *, 'upkeep' AS remind FROM upkeep WHERE member_id IS NOT NULL"),
    entfaellt: { get: () => false },
    // Wurde die Person inzwischen zum Kind und der Eintrag ist nur fuer Erwachsene, bleibt es still.
    personen: (w) => db.prepare('SELECT id FROM members WHERE id = ? AND (is_child = 0 OR ? = 0)').all(w.member_id, w.adults_only).map((z) => z.id),
    inhalt: (w, tag, person, jetzt) => ({ title: w.title, body: `Wartung: ${text(w, tag, jetzt)}`, pfad: '/?ansicht=infos' }),
  }, { vermerk: vermerk('pack_reminders_sent', 'pack_id'), ...packErinnerung({ db, push, betroffene }) },
  { vermerk: vermerk('list_reminders_sent', 'link_id'), ...einkaufErinnerung({ db, betroffene }) }, { vermerk: vermerk('safe_reminders_sent', 'doc_id'), ...safeErinnerung({ db }) }];
  let beschaeftigt = false;
  let uhr;

  // Alles, was zum Zeitpunkt "jetzt" ansteht, gebuendelt je Person. "nimm" entscheidet je Erinnerung und vermerkt sie.
  function sammle(jetzt, nimm) {
    const versand = [];
    for (const q of quellen) {
      for (const eintrag of q.eintraege.all()) {
        for (const { tag, zeit } of anstehend(eintrag, jetzt)) {
          if (q.entfaellt.get(eintrag.id, tag)) continue;
          for (const person of q.personen(eintrag, tag)) {
            const marke = [eintrag.id, tag || '', zeit, person];
            if (!nimm(q, marke, zeit)) continue;
            const abos = push.abosVon(person);
            if (!abos.length) continue;
            const schluessel = q.buendel?.(eintrag, tag, zeit, person);
            const vorhanden = schluessel && versand.find((v) => v.q === q && v.schluessel === schluessel);
            if (vorhanden) {
              vorhanden.marken.push(marke);
              vorhanden.titel.push(eintrag.title);
              if (q.gebuendelt) Object.assign(vorhanden.inhalt, q.gebuendelt(vorhanden.titel.length));
              else Object.assign(vorhanden.inhalt, { title: `${terminText({}, tag, null, vorhanden.jetzt)}: ${vorhanden.titel.join(', ')}`, body: eintrag.import_name || `${vorhanden.titel.length} Termine` });
            } else { const j = Math.min(jetzt, Math.max(zeit, Date.now())); versand.push({ q, zeit, jetzt: j, marken: [marke], titel: [eintrag.title], schluessel, abos, inhalt: q.inhalt(eintrag, tag, person, j) }); }
          }
        }
      }
    }
    return versand;
  }

  async function takt(jetzt = Date.now()) {
    if (beschaeftigt || !push.bereit) return;
    beschaeftigt = true;
    try {
      for (const q of quellen) q.vermerk.raeumeAuf.run(jetzt - 4 * NACHHOLEN_MS);
      // Erst vermerken, dann senden: So kommt nach einem Absturz nichts doppelt.
      const versand = sammle(jetzt, (q, marke) => q.vermerk.setze.run(...marke).changes);
      await Promise.all(versand.map(async ({ q, marken, abos, inhalt }) => {
        const ergebnis = await push.senden(abos, inhalt);
        // Kam nirgends etwas an und lag es am Netz, versucht es der naechste Takt noch einmal.
        if (!ergebnis.erfolgreich && ergebnis.voruebergehend) for (const marke of marken) q.vermerk.loesche.run(...marke);
      }));
      if (versand.length) console.log(`[Erinnerung] ${versand.length} verschickt`);
    } catch (fehler) {
      console.error('[Erinnerung]', fehler);
    } finally {
      beschaeftigt = false;
    }
  }

  // Fuer den Vorrat verschluesselter Instanzen: was bis "bis" ansteht, ohne etwas zu vermerken.
  // In halben Tagen, damit die App dazwischen Anfragen beantworten kann.
  function* voraus(bis, jetzt = Date.now()) {
    for (let ab = jetzt - NACHHOLEN_MS; ab < bis; ab += NACHHOLEN_MS) {
      const ende = ab + NACHHOLEN_MS;
      yield sammle(ende, (q, marke, zeit) => zeit > ab && zeit <= bis && !q.vermerk.gibtEs.get(...marke)).map(({ q, ...v }) => ({ ...v, quelle: quellen.indexOf(q) }));
    }
  }
  const vermerke = (quelle, marken) => { for (const m of marken) quellen[quelle]?.vermerk.setze.run(...m); };

  return {
    takt, voraus, vermerke,
    starten() { takt(); uhr = setInterval(takt, TAKT_MS); },
    beenden() { clearInterval(uhr); },
  };
}

module.exports = { neueErinnerungen, NACHHOLEN_MS };
