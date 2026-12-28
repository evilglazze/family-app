'use strict';
const { ApiFehler, pflichttext, freitext, datum, jaNein } = require('./pruefe.js');
const { ortszeit, plusTage } = require('./zeit.js');
const { tagNummer } = require('./wiederholung.js');

const EINHEITEN = ['week', 'month', 'year'];

// Von einem Tag aus einen Abstand weiter.
const weiter = (tag, unit, every) => (unit === 'week' ? plusTage(tag, 7 * every) : tagNummer({ start: tag, unit, every }, 1));

// Oft fehlt beim Eintippen das "https://". Erlaubt sind nur Webseiten, sonst waere der Link ein Einfallstor.
function webseite(wert) {
  const text = freitext(wert, 500);
  if (!text) return '';
  const falsch = () => new ApiFehler(400, 'Diese Website ist ungültig. Sie sieht zum Beispiel so aus: www.pizzeria.de');
  if (/\s/.test(text) || (!/^https?:\/\//i.test(text) && /^[a-z][a-z\d+.-]*:(?!\d)/i.test(text))) throw falsch();
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  let u;
  try { u = new URL(url); } catch { throw falsch(); }
  if (!['http:', 'https:'].includes(u.protocol) || !/[^.]\.[^.]/.test(u.hostname) || u.username || u.password) throw falsch();
  return url;
}

// Familien-Infos: Kontakte, Kleidergroessen, Wartung. Erwachsene tragen ein, Kinder lesen.
// Eintraege "nur fuer Erwachsene" gibt der Server an Kinder gar nicht erst heraus.
function infoRouten({ db, live, anhaenge }) {
  const geaendert = () => { live.melde('infos'); return {}; };
  const sieht = (z, ich) => !(z.adults_only && ich.is_child);

  // Was Kinder nicht sehen duerfen, gibt es fuer sie auch in Fehlermeldungen nicht.
  function hole(tabelle, ctx) {
    const z = db.prepare(`SELECT * FROM ${tabelle} WHERE id = ?`).get(ctx.id);
    if (!z || !sieht(z, ctx.sitzung.member)) throw new ApiFehler(404, 'Diesen Eintrag gibt es nicht mehr.');
    return z;
  }
  const nurErwachsene = (ctx) => { if (ctx.sitzung.member.is_child) throw new ApiFehler(403, 'Das dürfen nur Erwachsene ändern.'); };
  const mitglied = (id) => {
    const m = Number.isInteger(id) && db.prepare('SELECT * FROM members WHERE id = ?').get(id);
    if (!m) throw new ApiFehler(400, 'Dieses Familienmitglied gibt es nicht mehr.');
    return m;
  };

  function kontakt(d, alt) {
    const email = freitext(d.email, 120);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiFehler(400, 'Diese E-Mail-Adresse ist ungültig.');
    return { name: pflichttext(d.name, 80, 'einen Namen'), phone: freitext(d.phone, 40), phone2: freitext(d.phone2, 40), email, address: freitext(d.address, 200), note: freitext(d.note, 1000),
      // Eine App aus der Zeit vor dem Feld schickt es nicht mit und darf es nicht leeren.
      website: d.website === undefined ? alt?.website ?? '' : webseite(d.website) };
  }
  const groesse = (d, alt) => {
    const w = { member_id: mitglied(d.memberId).id, label: pflichttext(d.label, 40, 'eine Bezeichnung'), value: pflichttext(d.value, 40, 'eine Größe') };
    return { ...w, changed_at: alt && alt.value === w.value ? alt.changed_at : Date.now() };
  };
  const wartung = (d, alt) => {
    if (!EINHEITEN.includes(d.unit) || !Number.isInteger(d.every) || d.every < 1 || d.every > 99) throw new ApiFehler(400, 'Bitte einen Abstand von 1 bis 99 wählen.');
    const due = datum(d.due);
    if (!due) throw new ApiFehler(400, 'Bitte ein Datum wählen.');
    const person = d.memberId == null ? null : mitglied(d.memberId);
    if (person?.is_child && d.adultsOnly) throw new ApiFehler(400, 'Ein Kind kann nicht zuständig sein, wenn nur Erwachsene den Eintrag sehen.');
    return { title: pflichttext(d.title, 80, 'eine Bezeichnung'), note: freitext(d.note, 1000), unit: d.unit, every: d.every, due_date: due, member_id: person?.id ?? null, remind_since: alt && alt.due_date === due ? alt.remind_since : Date.now() };
  };

  // Anlegen, Aendern und Loeschen laufen fuer alle drei Arten gleich. Dokumente haengen nur an Kontakten.
  const pflege = (pfad, tabelle, lies, mitDateien = false) => ({
    [`POST /api/${pfad}`]: { lauf(ctx) {
      nurErwachsene(ctx);
      const w = { ...lies(ctx.daten), adults_only: jaNein(ctx.daten.adultsOnly) ? 1 : 0 };
      const felder = Object.keys(w);
      const files = mitDateien ? anhaenge.pruefe(ctx.daten.files ?? [], ctx.sitzung.member) : [];
      db.transaktion(() => {
        const neu = db.prepare(`INSERT INTO ${tabelle} (${felder.join(', ')}) VALUES (${felder.map(() => '?').join(', ')})`).run(...Object.values(w)).lastInsertRowid;
        if (mitDateien) anhaenge.setzeKontakt(neu, files);
      });
      return geaendert();
    } },
    [`PUT /api/${pfad}/:id`]: { lauf(ctx) {
      nurErwachsene(ctx);
      const w = { ...lies(ctx.daten, hole(tabelle, ctx)), adults_only: jaNein(ctx.daten.adultsOnly) ? 1 : 0 };
      const files = mitDateien && ctx.daten.files !== undefined ? anhaenge.pruefe(ctx.daten.files, ctx.sitzung.member, null, anhaenge.vonKontakt(ctx.id)) : null;
      let frei = [];
      db.transaktion(() => {
        db.prepare(`UPDATE ${tabelle} SET ${Object.keys(w).map((f) => `${f} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(w), ctx.id);
        if (files) frei = anhaenge.setzeKontakt(ctx.id, files);
      });
      if (frei.length) anhaenge.loescheUnbenutzte(frei);
      return geaendert();
    } },
    [`DELETE /api/${pfad}/:id`]: { lauf(ctx) {
      nurErwachsene(ctx);
      hole(tabelle, ctx);
      const frei = mitDateien ? anhaenge.vonKontakt(ctx.id).map((f) => f.id) : [];
      db.prepare(`DELETE FROM ${tabelle} WHERE id = ?`).run(ctx.id);
      if (frei.length) anhaenge.loescheUnbenutzte(frei);
      return geaendert();
    } },
  });
  const darfErledigen = (z, ich) => !ich.is_child || z.member_id === ich.id;

  return {
    'GET /api/infos': { lauf(ctx) {
      const ich = ctx.sitzung.member;
      const alle = (tabelle) => db.prepare(`SELECT * FROM ${tabelle}`).all().filter((z) => sieht(z, ich));
      const nachName = (feld) => (a, b) => a[feld].localeCompare(b[feld], 'de', { numeric: true }) || a.id - b.id;
      return { infos: {
        contacts: alle('contacts').sort(nachName('name')).map((k) => ({ id: k.id, name: k.name, phone: k.phone, phone2: k.phone2, email: k.email, address: k.address, website: k.website, note: k.note, files: anhaenge.vonKontakt(k.id), adultsOnly: k.adults_only === 1 })),
        sizes: alle('clothing_sizes').sort(nachName('label')).map((g) => ({ id: g.id, memberId: g.member_id, label: g.label, value: g.value, changedAt: g.changed_at, adultsOnly: g.adults_only === 1 })),
        upkeep: alle('upkeep').sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id).map((w) => ({
          id: w.id, title: w.title, note: w.note, unit: w.unit, every: w.every, due: w.due_date, memberId: w.member_id, lastDone: w.last_done, adultsOnly: w.adults_only === 1, canDone: darfErledigen(w, ich),
        })),
      } };
    } },

    ...pflege('contacts', 'contacts', kontakt, true),
    // Mehrere aus einem Telefonbuch: alle oder keiner. Gelesen und ausgewaehlt wird auf dem Geraet.
    'POST /api/contacts/import': { lauf(ctx) {
      nurErwachsene(ctx);
      const { contacts, adultsOnly } = ctx.daten;
      if (!Array.isArray(contacts) || !contacts.length || contacts.length > 100 || !contacts.every((k) => k && typeof k === 'object')) throw new ApiFehler(400, 'Ungültige Daten.');
      const nurGrosse = jaNein(adultsOnly) ? 1 : 0;
      const neu = contacts.map((k) => kontakt(k));
      const befehl = db.prepare('INSERT INTO contacts (name, phone, phone2, email, address, website, note, adults_only) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      db.transaktion(() => { for (const k of neu) befehl.run(k.name, k.phone, k.phone2, k.email, k.address, k.website, k.note, nurGrosse); });
      geaendert();
      return { contacts: neu.length };
    } },
    ...pflege('sizes', 'clothing_sizes', groesse),
    ...pflege('upkeep', 'upkeep', wartung),

    // Der naechste Termin zaehlt ab dem Tag, an dem es wirklich gemacht wurde.
    'POST /api/upkeep/:id/done': { lauf(ctx) {
      const w = hole('upkeep', ctx);
      if (!darfErledigen(w, ctx.sitzung.member)) throw new ApiFehler(403, 'Das dürfen nur Erwachsene und wer zuständig ist.');
      const tag = datum(ctx.daten.date);
      if (!tag || tag > ortszeit(Date.now()).tag) throw new ApiFehler(400, 'Bitte einen Tag bis heute wählen.');
      // Zwei Geraete kurz nacheinander: Nur die Faelligkeit, die man gesehen hat, wird erledigt.
      if (ctx.daten.due !== w.due_date) throw new ApiFehler(409, 'Das hat gerade schon jemand erledigt.');
      const due = weiter(tag, w.unit, w.every);
      db.prepare('UPDATE upkeep SET last_done = ?, due_date = ?, remind_since = ? WHERE id = ?').run(tag, due, Date.now(), w.id);
      return { ...geaendert(), due };
    } },
  };
}

module.exports = { infoRouten, weiter };
