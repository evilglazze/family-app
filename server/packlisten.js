'use strict';
const { ApiFehler, pflichttext, jaNein } = require('./pruefe.js');
const { packTage } = require('./packtag.js');
const { termine, SPALTEN } = require('./termine.js');

const WEG = 'Diese Packliste gibt es nicht mehr.';
const TEIL_WEG = 'Dieser Eintrag wurde schon entfernt.';
const TEILE_MAX = 300;

const findeTermin = (db) => { const q = db.prepare(`SELECT ${SPALTEN} FROM events e WHERE e.id = ?`); return (id) => q.get(id); };

// Packlisten und Vorlagen. Alle sehen sie, auch Kinder packen und ergaenzen. Vorlagen aendern nur Erwachsene.
// Haengt eine Liste an einem Termin, den jemand nicht sehen darf, erfaehrt diese Person nichts davon.
function packRouten({ db, live }) {
  const { sicht } = termine({ db });
  const { aktuell, istGepackt } = packTage(db);
  const termin = findeTermin(db);
  const geaendert = (mehr = {}) => { live.melde('packs'); return mehr; };
  const teileVon = db.prepare('SELECT id, text, member_id, done_at FROM pack_items WHERE list_id = ? ORDER BY id');
  const neuesTeil = db.prepare('INSERT INTO pack_items (list_id, text, member_id) VALUES (?, ?, ?)');

  const darf = (liste, ich) => { if (liste.is_template && ich.is_child) throw new ApiFehler(403, 'Vorlagen ändern nur Erwachsene.'); };
  function hole(id) {
    const l = Number.isInteger(id) && db.prepare('SELECT * FROM pack_lists WHERE id = ?').get(id);
    if (!l) throw new ApiFehler(404, WEG);
    return l;
  }
  function holeTeil(ctx) {
    const t = db.prepare('SELECT * FROM pack_items WHERE id = ?').get(ctx.id);
    if (!t) throw new ApiFehler(404, TEIL_WEG);
    const liste = hole(t.list_id);
    darf(liste, ctx.sitzung.member);
    return { teil: t, liste };
  }
  const mitglied = (id) => {
    if (id === null) return null;
    if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM members WHERE id = ?').get(id)) throw new ApiFehler(400, 'Dieses Familienmitglied gibt es nicht mehr.');
    return id;
  };
  const siehtTermin = (l, ich) => { const t = l.event_id && termin(l.event_id); return t && sicht(t, ich).sehen ? t : null; };

  // Fuer welchen Tag gerade gepackt wird und ab wann Haken zaehlen. Ohne Termin zaehlen alle.
  const standVon = (l) => (l.event_id && aktuell(termin(l.event_id))) || { tag: null, seit: 0 };

  // undefined laesst alles, wie es ist. Haengt die Liste an einem Termin, den die Person nicht sehen darf, bleibt er.
  function leseTermin(d, ich, alt) {
    const verborgen = Boolean(alt?.event_id && !siehtTermin(alt, ich));
    if (d.event === undefined || (d.event === null && verborgen)) return alt?.event_id ?? null;
    if (d.event === null) return null;
    if (verborgen) throw new ApiFehler(409, 'Diese Packliste lässt sich nicht zuordnen. Bitte nimm eine andere.');
    const t = Number.isInteger(d.event?.id) && termin(d.event.id);
    if (!t || !sicht(t, ich).sehen || t.birth_year !== null) throw new ApiFehler(409, 'Diesen Termin gibt es nicht mehr.');
    return t.id;
  }

  return {
    'GET /api/packs': { lauf(ctx) {
      const ich = ctx.sitzung.member;
      return { packs: db.prepare('SELECT * FROM pack_lists ORDER BY id').all().map((l) => {
        const t = siehtTermin(l, ich);
        const { tag, seit } = standVon(l);
        return {
          id: l.id, name: l.name, template: l.is_template === 1, templateId: l.template_id, remind: l.remind === 1, canDelete: !ich.is_child || (!l.is_template && l.created_by === ich.id),
          event: t && tag ? { id: t.id, title: t.title, date: tag, series: Boolean(t.repeat_unit) } : null,
          items: teileVon.all(l.id).map((i) => ({ id: i.id, text: i.text, member: i.member_id, done: istGepackt(i, seit) })),
        };
      }) };
    } },

    // "from" kopiert eine Vorlage oder Liste, immer ohne Haken.
    'POST /api/packs': { lauf(ctx) {
      const d = ctx.daten;
      const ich = ctx.sitzung.member;
      const vorlage = jaNein(d.template);
      darf({ is_template: vorlage }, ich);
      const name = pflichttext(d.name, 40, 'einen Namen');
      const von = d.from == null ? null : hole(d.from);
      const eventId = vorlage ? null : leseTermin(d, ich, null);
      const jetzt = Date.now();
      const id = db.transaktion(() => {
        const herkunft = vorlage || !von ? null : von.is_template ? von.id : von.template_id;
        const neu = db.prepare('INSERT INTO pack_lists (name, is_template, template_id, event_id, remind, remind_since, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(name, vorlage ? 1 : 0, herkunft, eventId, eventId && jaNein(d.remind) ? 1 : 0, jetzt, ich.id, jetzt).lastInsertRowid;
        if (von) for (const i of teileVon.all(von.id)) neuesTeil.run(neu, i.text, i.member_id);
        // Wird aus einer Liste eine Vorlage, gehoert die Liste danach zu ihr.
        if (vorlage && von && !von.is_template) db.prepare('UPDATE pack_lists SET template_id = ? WHERE id = ?').run(neu, von.id);
        return neu;
      });
      return geaendert({ id });
    } },

    'PUT /api/packs/:id': { lauf(ctx) {
      const alt = hole(ctx.id);
      darf(alt, ctx.sitzung.member);
      const name = pflichttext(ctx.daten.name, 40, 'einen Namen');
      const eventId = alt.is_template ? null : leseTermin(ctx.daten, ctx.sitzung.member, alt);
      const remind = !eventId ? 0 : ctx.daten.remind === undefined ? alt.remind : jaNein(ctx.daten.remind) ? 1 : 0;
      const neu = remind && (!alt.remind || eventId !== alt.event_id);
      db.prepare('UPDATE pack_lists SET name = ?, event_id = ?, occurrence = NULL, remind = ?, remind_since = ? WHERE id = ?').run(name, eventId, remind, neu ? Date.now() : alt.remind_since, alt.id);
      return geaendert();
    } },

    'DELETE /api/packs/:id': { lauf(ctx) {
      const l = hole(ctx.id);
      const ich = ctx.sitzung.member;
      darf(l, ich);
      if (ich.is_child && l.created_by !== ich.id) throw new ApiFehler(403, 'Diese Packliste löschen nur Erwachsene.');
      db.prepare('DELETE FROM pack_lists WHERE id = ?').run(l.id);
      return geaendert();
    } },

    // Ohne Personen ein gemeinsames Teil, sonst fuer jede Person ein eigenes.
    'POST /api/packs/:id/items': { lauf(ctx) {
      const l = hole(ctx.id);
      darf(l, ctx.sitzung.member);
      const text = pflichttext(ctx.daten.text, 120, 'einen Eintrag');
      const { members } = ctx.daten;
      if (!Array.isArray(members) || members.length > 50) throw new ApiFehler(400, 'Ungültige Daten.');
      const fuer = members.length ? [...new Set(members)].map((id) => mitglied(id ?? undefined)) : [null];
      if (teileVon.all(l.id).length + fuer.length > TEILE_MAX) throw new ApiFehler(400, `Mehr als ${TEILE_MAX} Einträge passen nicht in eine Liste.`);
      const ids = db.transaktion(() => fuer.map((m) => neuesTeil.run(l.id, text, m).lastInsertRowid));
      return geaendert({ ids });
    } },

    'PUT /api/packs/items/:id': { lauf(ctx) {
      const { teil } = holeTeil(ctx);
      db.prepare('UPDATE pack_items SET text = ?, member_id = ? WHERE id = ?').run(pflichttext(ctx.daten.text, 120, 'einen Eintrag'), mitglied(ctx.daten.member), teil.id);
      return geaendert();
    } },

    'PUT /api/packs/items/:id/done': { lauf(ctx) {
      const { teil, liste } = holeTeil(ctx);
      if (liste.is_template) throw new ApiFehler(400, 'In einer Vorlage wird nichts abgehakt.');
      db.prepare('UPDATE pack_items SET done_at = ? WHERE id = ?').run(jaNein(ctx.daten.done) ? Date.now() : null, teil.id);
      return geaendert();
    } },

    // "Alles gepackt!" und das Rueckgaengig dazu. Hakt nur ab, was offen ist, und nennt es, damit sich genau das zuruecknehmen laesst.
    'PUT /api/packs/:id/done': { lauf(ctx) {
      const l = hole(ctx.id);
      if (l.is_template) throw new ApiFehler(400, 'In einer Vorlage wird nichts abgehakt.');
      const alle = teileVon.all(l.id);
      const setze = db.prepare('UPDATE pack_items SET done_at = ? WHERE id = ?');
      if (jaNein(ctx.daten.done)) {
        const { seit } = standVon(l);
        const ids = alle.filter((i) => !istGepackt(i, seit)).map((i) => i.id);
        db.transaktion(() => { for (const id of ids) setze.run(Date.now(), id); });
        return geaendert({ ids });
      }
      const { ids } = ctx.daten;
      if (!Array.isArray(ids)) throw new ApiFehler(400, 'Ungültige Daten.');
      db.transaktion(() => { for (const i of alle) if (ids.includes(i.id)) setze.run(null, i.id); });
      return geaendert();
    } },

    // Was beim Packen einfaellt, fuer das naechste Mal merken. Doppeltes entsteht nicht.
    'POST /api/packs/items/:id/template': { lauf(ctx) {
      const { teil, liste } = holeTeil(ctx);
      darf({ is_template: 1 }, ctx.sitzung.member);
      const vorlage = liste.template_id && hole(liste.template_id);
      if (!vorlage) throw new ApiFehler(409, 'Zu dieser Liste gibt es keine Vorlage.');
      const da = teileVon.all(vorlage.id);
      if (da.some((i) => i.member_id === teil.member_id && i.text.toLocaleLowerCase('de') === teil.text.toLocaleLowerCase('de'))) return {};
      if (da.length >= TEILE_MAX) throw new ApiFehler(400, 'Die Vorlage ist voll.');
      neuesTeil.run(vorlage.id, teil.text, teil.member_id);
      return geaendert();
    } },

    'DELETE /api/packs/items/:id': { lauf(ctx) {
      const { teil } = holeTeil(ctx);
      db.prepare('DELETE FROM pack_items WHERE id = ?').run(teil.id);
      return geaendert();
    } },
  };
}

const aufzaehlung = (teile) => teile.slice(0, 4).join(', ') + (teile.length > 4 ? ` und ${teile.length - 4} weitere` : '');

// Quelle fuer erinnerung.js: am Vorabend um 18 Uhr, was noch fehlt. Nur an Personen, die beim Termin eingetragen sind.
// Gemeinsames und die Sachen von allen, die keine Nachricht bekommen koennen, melden sich bei den Erwachsenen des Termins.
function packErinnerung({ db, push, betroffene }) {
  const { seit, istGepackt } = packTage(db);
  const termin = findeTermin(db);
  const teile = db.prepare('SELECT i.text, i.member_id, i.done_at, m.name FROM pack_items i LEFT JOIN members m ON m.id = i.member_id WHERE i.list_id = ? ORDER BY i.id');
  const kind = db.prepare('SELECT 1 FROM members WHERE id = ? AND is_child = 1');
  function fuer(liste, person, tag) {
    const dabei = betroffene(liste.event_id);
    const selbst = (id) => id !== null && dabei.includes(id) && push.abosVon(id).length > 0;
    const ab = seit(termin(liste.event_id), tag);
    const alle = teile.all(liste.id).filter((i) => !istGepackt(i, ab));
    const eigene = alle.filter((i) => i.member_id === person).map((i) => i.text);
    const rest = kind.get(person) ? [] : alle.filter((i) => i.member_id !== person && !selbst(i.member_id));
    return { eigene, rest };
  }
  return {
    // Bei Serien am Vorabend jedes Termins.
    eintraege: db.prepare(`SELECT p.id, p.name, p.event_id, p.remind_since, 'd1-18:00' AS remind, NULL AS due_time,
      e.start_date AS due_date, e.repeat_unit, e.repeat_every, e.repeat_days, e.repeat_until
      FROM pack_lists p JOIN events e ON e.id = p.event_id WHERE p.remind = 1 AND p.is_template = 0`),
    entfaellt: db.prepare('SELECT 1 FROM event_exceptions WHERE event_id = (SELECT event_id FROM pack_lists WHERE id = ?) AND occurrence = ?'),
    personen: (liste, tag) => betroffene(liste.event_id).filter((p) => { const { eigene, rest } = fuer(liste, p, tag); return eigene.length + rest.length > 0; }),
    inhalt(liste, tag, person) {
      const { eigene, rest } = fuer(liste, person, tag);
      const gemeinsam = rest.filter((i) => i.member_id === null).map((i) => i.text);
      const andere = new Map();
      for (const i of rest) if (i.member_id !== null) andere.set(i.name, (andere.get(i.name) || 0) + 1);
      const absaetze = [eigene.length && `Du: ${aufzaehlung(eigene)}`, gemeinsam.length && `Gemeinsam: ${aufzaehlung(gemeinsam)}`, ...[...andere].map(([name, n]) => `${name}: noch ${n}`)].filter(Boolean);
      return { title: `Packliste „${liste.name}“ für morgen`, body: `Es fehlt noch: ${absaetze.join(' · ')}`, pfad: `/?ansicht=einkauf&packliste=${liste.id}` };
    },
  };
}

module.exports = { packRouten, packErinnerung };
