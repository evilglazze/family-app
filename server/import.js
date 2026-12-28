'use strict';
const crypto = require('node:crypto');
const { ApiFehler } = require('./pruefe.js');
const { ortszeit } = require('./zeit.js');
const { leseIcal, abTag } = require('./ical.js');
const { VORLAUF } = require('./regeln.js');
const { dateiRouten } = require('./kalenderdatei.js');
const { JAHR_UNBEKANNT } = require('./geburtstage.js');

const MAX_BYTES = 10 * 1024 * 1024;
const GUELTIG_MS = 30 * 60 * 1000;
const GEBURTSTAG = /🎁|geburtstag|birthday/iu;
const klein = (t) => t.toLocaleLowerCase('de').trim();

// Nur FamilyWall, damit niemand den Server andere Adressen im Heimnetz abrufen laesst.
function pruefeLink(wert) {
  let url;
  try { url = new URL(String(wert || '').trim().replace(/^webcals?:/i, 'https:')); } catch { throw new ApiFehler(400, 'Das ist kein gültiger Link.'); }
  if (url.protocol !== 'https:' || !/(^|\.)familywall\.com$/i.test(url.hostname) || url.port || url.username) throw new ApiFehler(400, 'Möglich sind nur Kalender-Links von FamilyWall, sie beginnen mit https://api.familywall.com/ical/.');
  return url;
}
// Fehler als 422: Bei 502 bis 504 haelt die Oberflaeche die App selbst fuer nicht erreichbar.
async function hole(url) {
  const problem = (text) => new ApiFehler(422, text);
  let antwort;
  try { antwort = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(45000) }); } catch { throw problem('Der Server erreicht FamilyWall nicht. Bitte später noch einmal versuchen.'); }
  if (!antwort.ok) throw problem(`FamilyWall gibt den Kalender nicht heraus (Status ${antwort.status}). Ist der Link noch gültig?`);
  const teile = [];
  let laenge = 0;
  try {
    for await (const teil of antwort.body) {
      laenge += teil.length;
      if (laenge > MAX_BYTES) throw problem('Der Kalender ist zu groß.');
      teile.push(teil);
    }
  } catch (fehler) { throw fehler instanceof ApiFehler ? fehler : problem('Die Verbindung zu FamilyWall ist abgebrochen. Bitte noch einmal versuchen.'); }
  return Buffer.concat(teile).toString('utf8');
}

// Uebernimmt Termine aus FamilyWall. Der Link ist wie ein Passwort: Er wird weder gespeichert noch protokolliert.
function importRouten({ db, live, anhaenge, lade = hole }) {
  const geburtstagId = db.prepare("SELECT id FROM event_categories WHERE fixed = 'birthday'").get().id;
  const schonDa = db.prepare('SELECT 1 FROM events WHERE import_uid = ?');
  let ablage = null; // Immer nur die letzte Vorschau, nur im Speicher

  const heute = () => ortszeit(Date.now()).tag;
  const verwaltende = () => db.prepare("SELECT id FROM members WHERE role = 'admin' ORDER BY id").all().map((m) => m.id);
  // Name in FamilyWall zu Mitglied: gleicher Name oder gleicher Vorname.
  function zuordnung(namen) {
    const leute = db.prepare('SELECT id, name FROM members ORDER BY id').all();
    return new Map(namen.map((n) => [n, (leute.find((m) => klein(m.name) === klein(n)) || leute.find((m) => klein(m.name) === klein(n).split(/\s/)[0]))?.id ?? null]));
  }
  const istJaehrlich = (t) => t.wdh?.unit === 'year' && t.wdh.every === 1 && !t.wdh.until && !t.startZeit && t.start === t.ende;
  const geburtstagsName = (t) => t.titel.replace(/🎁/gu, '').replace(/\b(geburtstag( von)?|birthday( of)?|hat geburtstag)\b/giu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || t.titel.slice(0, 60);
  // Eure eigenen Geburtstage entstehen schon aus den Mitgliedern, andere koennen von Hand eingetragen sein.
  function gibtEs(t) {
    const tag = t.start.slice(5);
    const name = klein(geburtstagsName(t));
    return db.prepare('SELECT name, birth_date AS tag FROM members WHERE birth_date IS NOT NULL').all().some((m) => m.tag.slice(5) === tag)
      || db.prepare('SELECT title AS name, start_date AS tag FROM events WHERE birth_year IS NOT NULL').all().some((m) => m.tag.slice(5) === tag && (klein(m.name).includes(name) || name.includes(klein(m.name))));
  }

  function vorschau(k) {
    const neu = k.termine.filter((t) => !schonDa.get(t.uid));
    const jaehrlich = neu.filter(istJaehrlich);
    const normale = neu.filter((t) => !istJaehrlich(t));
    const zaehle = (liste) => ({ events: liste.length, series: liste.filter((t) => t.wdh).length, first: liste.reduce((a, t) => (a && a < t.start ? a : t.start), '') || null, last: liste.reduce((a, t) => (a > t.ende ? a : t.ende), '') || null });
    const namen = zuordnung([...new Set(neu.flatMap((t) => t.personen))]);
    return {
      calendar: k.name, known: k.termine.length - neu.length, all: zaehle(normale), future: zaehle(normale.map((t) => abTag(t, heute())).filter(Boolean)),
      yearly: jaehrlich.map((t) => ({ uid: t.uid, title: t.titel, name: geburtstagsName(t), date: t.start.slice(5), exists: gibtEs(t), birthday: GEBURTSTAG.test(t.titel) })).sort((a, b) => a.date.localeCompare(b.date)),
      people: [...namen].map(([name, id]) => ({ name, memberId: id, events: neu.filter((t) => t.personen.includes(name)).length })),
      nobody: neu.filter((t) => !t.personen.length).length, skipped: k.uebersprungen,
    };
  }

  return {
    ...dateiRouten({ db, live, anhaenge }),

    'GET /api/import': { admin: true, lauf: () => ({
      imports: db.prepare('SELECT i.id, i.created_at, i.name, (SELECT count(*) FROM events e WHERE e.import_id = i.id) AS n FROM imports i ORDER BY i.id DESC').all()
        .map((i) => ({ id: i.id, createdAt: i.created_at, calendar: i.name, events: i.n })),
    }) },

    'POST /api/import/preview': { admin: true, async lauf(ctx) {
      const k = leseIcal(await lade(pruefeLink(ctx.daten.url)));
      if (!k) throw new ApiFehler(422, 'Unter diesem Link liegt kein Kalender.');
      ablage = { token: crypto.randomBytes(16).toString('hex'), wer: ctx.sitzung.member.id, bis: Date.now() + GUELTIG_MS, kalender: k };
      return { token: ablage.token, preview: vorschau(k) };
    } },

    // "yearly" legt je Eintrag fest: birthday (Geburtstag), event (normaler Termin) oder skip.
    'POST /api/import': { admin: true, lauf(ctx) {
      const { token, range, yearly, remind = null } = ctx.daten;
      if ((range !== 'all' && range !== 'future') || !yearly || typeof yearly !== 'object' || Array.isArray(yearly) || (remind !== null && !VORLAUF.test(remind))) throw new ApiFehler(400, 'Ungültige Daten.');
      if (!ablage || ablage.token !== token || ablage.wer !== ctx.sitzung.member.id || ablage.bis < Date.now()) throw new ApiFehler(409, 'Die Vorschau ist nicht mehr aktuell. Bitte lade den Kalender noch einmal.');
      const k = ablage.kalender;
      const jetzt = Date.now();
      let anzahl = 0;
      db.transaktion(() => {
        const importId = db.prepare('INSERT INTO imports (created_at, name) VALUES (?, ?)').run(jetzt, k.name).lastInsertRowid;
        const wer = zuordnung([...new Set(k.termine.flatMap((t) => t.personen))]);
        const sonst = verwaltende();
        const befehl = db.prepare(`INSERT INTO events (title, category_id, start_date, start_time, end_date, end_time, place, note, pickup_text, repeat_unit, repeat_every, repeat_days, repeat_until,
          remind, remind_since, created_by, birth_year, private, import_id, import_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`);
        for (const roh of k.termine) {
          if (schonDa.get(roh.uid)) continue;
          const art = istJaehrlich(roh) ? yearly[roh.uid] ?? 'skip' : 'event';
          if (!['birthday', 'event', 'skip'].includes(art)) throw new ApiFehler(400, 'Ungültige Daten.');
          if (art === 'skip') continue;
          const geburtstag = art === 'birthday';
          const t = geburtstag || range === 'all' ? roh : abTag(roh, heute());
          if (!t) continue;
          // Eine Erinnerung bekommen nur kommende Termine mit Uhrzeit.
          const erinnern = t.startZeit && abTag(t, heute()) ? remind : null;
          const tag = geburtstag ? JAHR_UNBEKANNT + t.start.slice(4) : t.start;
          const id = befehl.run(geburtstag ? geburtstagsName(t) : t.titel, geburtstag ? geburtstagId : null, tag, t.startZeit, geburtstag ? tag : t.ende, t.endZeit, t.ort, t.notiz,
            t.wdh?.unit ?? null, t.wdh?.every ?? null, t.wdh ? t.wdh.days.join(',') : null, t.wdh?.until ?? null, geburtstag ? 'birthday' : erinnern, jetzt, ctx.sitzung.member.id, geburtstag ? 0 : null, importId, t.uid).lastInsertRowid;
          const personen = [...new Set(t.personen.map((n) => wer.get(n)).filter(Boolean))];
          for (const p of personen.length ? personen : sonst) db.prepare('INSERT INTO event_members (event_id, member_id) VALUES (?, ?)').run(id, p);
          for (const x of new Set(t.ausnahmen)) if (t.wdh) db.prepare('INSERT OR IGNORE INTO event_exceptions (event_id, occurrence) VALUES (?, ?)').run(id, x);
          anzahl++;
        }
        if (!anzahl) throw new ApiFehler(409, 'Es gibt nichts zu übernehmen.');
      });
      ablage = null;
      console.log(`[Import] ${anzahl} Termine uebernommen`);
      live.melde('events');
      return { events: anzahl };
    } },

    // Entfernt alles aus einem Import, auch was danach geaendert wurde.
    'DELETE /api/import/:id': { admin: true, lauf(ctx) {
      if (!db.prepare('SELECT 1 FROM imports WHERE id = ?').get(ctx.id)) throw new ApiFehler(404, 'Diesen Import gibt es nicht mehr.');
      const ids = db.prepare('SELECT id FROM events WHERE import_id = ?').all(ctx.id).map((z) => z.id);
      const dateien = ids.flatMap((id) => anhaenge.vonTermin(id).map((f) => f.id));
      db.transaktion(() => {
        db.prepare('DELETE FROM events WHERE import_id = ?').run(ctx.id);
        db.prepare('DELETE FROM imports WHERE id = ?').run(ctx.id);
      });
      anhaenge.loescheUnbenutzte(dateien);
      console.log(`[Import] zurueckgenommen, ${ids.length} Termine entfernt`);
      live.melde('events');
      return { events: ids.length };
    } },
  };
}

module.exports = { importRouten, pruefeLink };
