'use strict';
// Lesbarer Export: ein ZIP mit Uebersicht (HTML), Kalender, Kontakten, allen Angaben als JSON und den Anhaengen.
// Entweder alles aus einem Backup (Verwaltung) oder nur, was eine Person betrifft ("Meine Daten").
// Alles entsteht im Arbeitsspeicher, auf dem Server bleibt nichts Lesbares liegen.
const { termine, SPALTEN } = require('./termine.js');
const { regelVon } = require('./regeln.js');
const { plusTage, ortszeit } = require('./zeit.js');
const { CHIFFRAT } = require('./safe.js');
const { ZONE, icalText, utc, falte, wann, regelText } = require('./termindatei.js');

// Was nie hinausgeht: Passwoerter, Schluessel, Anmeldungen, Geraete, Safe und reine Technik.
const TABELLEN = ['members', 'event_categories', 'events', 'event_members', 'event_exceptions', 'event_files', 'event_lists', 'todos', 'todo_assignees', 'todo_completions', 'todo_lists', 'shopping_lists', 'shopping_items', 'pack_lists', 'pack_items',
  'notes', 'note_options', 'note_votes', 'note_files', 'contacts', 'contact_files', 'clothing_sizes', 'upkeep', 'timetables', 'timetable_periods', 'timetable_lessons', 'lesson_changes', 'files'];
const GEHEIM = ['password', 'key_wrap', 'stored', 'import_uid'];

// ---------- Sammeln ----------
function sammle(db, person = null) {
  const alle = Object.fromEntries(TABELLEN.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all().map((z) => ({ ...z }))]));
  alle.files = alle.files.filter((f) => f.type !== CHIFFRAT);
  if (person) nurFuer(db, alle, person);
  return alle;
}
// Eingetragen, angelegt, zustaendig, erledigt, geschrieben oder abgestimmt. Privates anderer faellt durch sicht() immer heraus.
function nurFuer(db, a, ich) {
  const { betroffene, sicht } = termine({ db });
  const behalte = (t, f) => { a[t] = a[t].filter(f); };
  const ids = (t) => new Set(a[t].map((z) => z.id));
  const meins = (z) => z.member_id === ich.id;
  const lesbar = (z) => !(z.adults_only && ich.is_child);
  const voll = db.prepare(`SELECT ${SPALTEN} FROM events e WHERE e.id = ?`);
  behalte('events', (e) => (e.created_by === ich.id || betroffene(e.id).includes(ich.id)) && sicht(voll.get(e.id), ich).sehen);
  const events = ids('events');
  for (const t of ['event_members', 'event_exceptions', 'event_files']) behalte(t, (z) => events.has(z.event_id));
  const aufgaben = new Set([...a.todo_assignees.filter(meins).map((z) => z.todo_id), ...a.todo_completions.filter((z) => z.done_by === ich.id).map((z) => z.todo_id), ...a.todos.filter((t) => t.done_by === ich.id).map((t) => t.id)]);
  behalte('todos', (t) => aufgaben.has(t.id));
  behalte('todo_assignees', (z) => aufgaben.has(z.todo_id));
  behalte('todo_completions', (z) => aufgaben.has(z.todo_id) && z.done_by === ich.id);
  behalte('note_votes', meins);
  const gestimmt = new Set(a.note_options.filter((o) => a.note_votes.some((v) => v.option_id === o.id)).map((o) => o.note_id));
  behalte('notes', (n) => n.author === ich.id || gestimmt.has(n.id));
  const zettel = ids('notes');
  for (const t of ['note_options', 'note_files']) behalte(t, (z) => zettel.has(z.note_id));
  behalte('clothing_sizes', (z) => meins(z) && lesbar(z));
  behalte('upkeep', (z) => meins(z) && lesbar(z));
  behalte('timetables', meins);
  const plaene = ids('timetables');
  for (const t of ['timetable_periods', 'timetable_lessons']) behalte(t, (z) => plaene.has(z.timetable_id));
  behalte('lesson_changes', meins);
  behalte('pack_items', meins);
  const listen = new Set(a.pack_items.map((i) => i.list_id));
  behalte('pack_lists', (l) => listen.has(l.id) || l.created_by === ich.id);
  // An einer Packliste kann ein Termin haengen, den die Person nicht sehen darf.
  for (const l of a.pack_lists) if (l.event_id && !events.has(l.event_id)) l.event_id = null;
  const kategorien = new Set(a.events.map((e) => e.category_id));
  behalte('event_categories', (k) => kategorien.has(k.id));
  const dateien = new Set([...a.event_files, ...a.note_files].map((z) => z.file_id));
  behalte('files', (f) => dateien.has(f.id));
  a.members = a.members.map((m) => (m.id === ich.id ? m : { id: m.id, name: m.name }));
  delete a.event_lists; delete a.todo_lists; delete a.shopping_lists; delete a.shopping_items; delete a.contacts; delete a.contact_files; // gemeinsam, nicht persoenlich
  a.passkeys = db.prepare('SELECT name, created_at, last_used FROM passkeys WHERE member_id = ? ORDER BY id').all(ich.id).map((z) => ({ ...z }));
  a.devices = db.prepare('SELECT s.expires_at, EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.session_id = s.id) AS notifications FROM sessions s WHERE s.member_id = ? AND s.expires_at > ? ORDER BY s.id').all(ich.id, Date.now()).map((z) => ({ ...z }));
}

// ---------- Kalender (RFC 5545) ----------
function kalender(d, name) {
  const person = new Map(d.members.map((m) => [m.id, m.name]));
  const kategorie = new Map(d.event_categories.map((k) => [k.id, k.name]));
  const jetzt = utc(Date.now());
  const z = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Family App//Export//DE', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icalText(name)}`, ...ZONE];
  const geburtstag = (uid, wer, geboren, mitJahr) => z.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${jetzt}`, wann('DTSTART', geboren, null), wann('DTEND', plusTage(geboren, 1), null),
    `RRULE:${regelText({ start: geboren, unit: 'year', every: 1, days: [], until: null }, null)}`, `SUMMARY:${icalText(`Geburtstag von ${wer}`)}`, ...(mitJahr ? [`DESCRIPTION:Geboren ${geboren.slice(0, 4)}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT');
  for (const m of d.members) if (m.birth_date) geburtstag(`mitglied-${m.id}@family-app`, m.name, m.birth_date, true);
  for (const e of d.events) {
    const uid = `termin-${e.id}@family-app`;
    if (e.birth_year !== null) { geburtstag(uid, e.title, e.start_date, e.birth_year > 0); continue; }
    const regel = regelVon({ ...e, due_date: e.start_date });
    const dabei = d.event_members.filter((x) => x.event_id === e.id).map((x) => person.get(x.member_id)).filter(Boolean);
    const holt = e.pickup_member ? person.get(e.pickup_member) : e.pickup_text;
    const text = [e.note, dabei.length && `Eingetragen: ${dabei.join(', ')}`, holt && `Wer holt ab: ${holt}`].filter(Boolean).join('\n');
    z.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${jetzt}`, wann('DTSTART', e.start_date, e.start_time));
    if (!e.start_time) z.push(wann('DTEND', plusTage(e.end_date, 1), null)); else if (e.end_time) z.push(wann('DTEND', e.end_date, e.end_time));
    if (regel) z.push(`RRULE:${regelText(regel, e.start_time)}`);
    for (const x of d.event_exceptions) if (x.event_id === e.id) z.push(wann('EXDATE', x.occurrence, e.start_time));
    z.push(`SUMMARY:${icalText(e.title)}`);
    if (e.place) z.push(`LOCATION:${icalText(e.place)}`);
    if (text) z.push(`DESCRIPTION:${icalText(text)}`);
    if (kategorie.get(e.category_id)) z.push(`CATEGORIES:${icalText(kategorie.get(e.category_id))}`);
    if (e.private) z.push('CLASS:PRIVATE');
    z.push('END:VEVENT');
  }
  z.push('END:VCALENDAR');
  return `${z.map(falte).join('\r\n')}\r\n`;
}
const visitenkarten = (kontakte) => kontakte.map((k) => ['BEGIN:VCARD', 'VERSION:3.0', `FN:${icalText(k.name)}`, `N:${icalText(k.name)};;;;`, ...[k.phone, k.phone2].filter(Boolean).map((t) => `TEL:${icalText(t)}`),
  k.email && `EMAIL:${icalText(k.email)}`, k.address && `ADR:;;${icalText(k.address)};;;;`, k.website && `URL:${k.website}`, k.note && `NOTE:${icalText(k.note)}`, 'END:VCARD'].filter(Boolean).map(falte).join('\r\n')).join('\r\n') + '\r\n';

// ---------- Uebersicht zum Lesen ----------
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (z) => `&#${z.charCodeAt(0)};`);
const tagText = (tag) => (tag ? tag.split('-').reverse().join('.') : '');
const zeitText = (ms) => { if (!ms) return ''; const o = ortszeit(ms); return `${tagText(o.tag)}, ${o.uhrzeit}`; };
const WOCHE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
function wiederholt(z) {
  if (!z.repeat_unit) return '';
  const [eins, viele] = { day: ['Täglich', 'Tage'], week: ['Wöchentlich', 'Wochen'], month: ['Monatlich', 'Monate'], year: ['Jährlich', 'Jahre'] }[z.repeat_unit];
  const tage = z.repeat_days ? ` (${z.repeat_days.split(',').map((t) => WOCHE[t - 1].slice(0, 2)).join(', ')})` : '';
  return `${z.repeat_every > 1 ? `Alle ${z.repeat_every} ${viele}` : eins}${tage}${z.repeat_until ? ` bis ${tagText(z.repeat_until)}` : ''}`;
}
function uebersicht(d, titel, einleitung, pfade) {
  const person = new Map(d.members.map((m) => [m.id, m.name]));
  const namen = (liste) => liste.map((x) => person.get(x.member_id)).filter(Boolean).join(', ');
  const links = (verweise) => ({ html: verweise.map((v) => pfade.get(v.file_id)).filter(Boolean).map(([pfad, name]) => `<a href="${pfad.split('/').map(encodeURIComponent).join('/')}">${esc(name)}</a>`).join('<br>') });
  const tabelle = (name, kopf, zeilen) => {
    const da = kopf.map((_, i) => zeilen.some((z) => (z[i]?.html ?? z[i]) !== '' && z[i] != null)); // leere Spalten weglassen
    return zeilen.length ? `<h2>${esc(name)} (${zeilen.length})</h2><div class="t"><table><thead><tr>${kopf.filter((_, i) => da[i]).map((k) => `<th scope="col">${esc(k)}</th>`).join('')}</tr></thead><tbody>${zeilen.map((z) => `<tr>${z.filter((_, i) => da[i]).map((w) => `<td>${w?.html ?? esc(w).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('\n')}</tbody></table></div>` : '';
  };
  const nach = (...f) => (a, b) => { for (const x of f) { const v = String(a[x] ?? '9999').localeCompare(String(b[x] ?? '9999'), 'de', { numeric: true }); if (v) return v; } return 0; };
  const kategorie = new Map(d.event_categories.map((k) => [k.id, k.name]));
  const von = (t, feld, id) => (d[t] || []).filter((z) => z[feld] === id);
  const rolle = (m) => (m.role ? (m.role === 'admin' ? 'Verwaltet die Familie' : m.is_child ? 'Kind' : 'Erwachsen') : '');
  const teile = [
    tabelle('Mitglieder', ['Name', 'Rolle', 'Benutzername', 'Geboren'], d.members.map((m) => [m.name, rolle(m), m.username, tagText(m.birth_date)])),
    tabelle('Termine', ['Datum', 'Uhrzeit', 'Titel', 'Ort', 'Eingetragen', 'Wer holt ab', 'Wiederholung', 'Kategorie', 'Privat', 'Listen', 'Notiz', 'Anhänge'], [...d.events].sort(nach('start_date', 'start_time')).map((e) => [
      e.birth_year !== null ? (e.birth_year === 0 ? tagText(e.start_date).slice(0, 6) : tagText(e.start_date)) : tagText(e.start_date) + (e.end_date > e.start_date ? ` bis ${tagText(e.end_date)}` : ''),
      e.start_time ? e.start_time + (e.end_time ? ` bis ${e.end_time}` : '') : '', e.birth_year !== null ? `Geburtstag von ${e.title}` : e.title, e.place, namen(von('event_members', 'event_id', e.id)),
      e.pickup_member ? person.get(e.pickup_member) : e.pickup_text, wiederholt(e), kategorie.get(e.category_id), e.private ? 'ja' : '', [...von('pack_lists', 'event_id', e.id), ...von('event_lists', 'event_id', e.id).map((l) => d.shopping_lists.find((x) => x.id === l.list_id))].filter(Boolean).map((l) => l.name).join(', '), e.note, links(von('event_files', 'event_id', e.id))])),
    tabelle('Aufgaben', ['Aufgabe', 'Fällig', 'Uhrzeit', 'Zuständig', 'Wiederholung', 'Erledigt', 'Listen', 'Notiz'], [...d.todos].sort(nach('due_date', 'due_time')).map((t) => [t.title, tagText(t.due_date), t.due_time, namen(von('todo_assignees', 'todo_id', t.id)), wiederholt(t),
      [t.done_at && `${zeitText(t.done_at)} ${person.get(t.done_by) || ''}`, ...von('todo_completions', 'todo_id', t.id).map((c) => `${tagText(c.occurrence)} ${person.get(c.done_by) || ''}`)].filter(Boolean).join('\n'),
      von('todo_lists', 'todo_id', t.id).map((l) => d.shopping_lists.find((x) => x.id === l.list_id)?.name).filter(Boolean).join(', '), t.note])),
    ...(d.shopping_lists || []).map((l) => tabelle(`Einkaufsliste ${l.name}`, ['Artikel', 'Menge', 'Im Wagen'], von('shopping_items', 'list_id', l.id).map((i) => [i.text, i.amount, i.done_at ? 'ja' : '']))),
    ...d.pack_lists.map((l) => tabelle(`${l.is_template ? 'Packvorlage' : 'Packliste'} ${l.name}`, ['Eintrag', 'Für', 'Eingepackt'], von('pack_items', 'list_id', l.id).map((i) => [i.text, person.get(i.member_id), i.done_at ? 'ja' : '']))),
    tabelle('Pinnwand', ['Von', 'Geschrieben', 'Text', 'Antworten', 'Anhänge'], [...d.notes].sort(nach('created_at')).map((n) => [person.get(n.author), zeitText(n.created_at), n.text,
      von('note_options', 'note_id', n.id).map((o) => { const s = von('note_votes', 'option_id', o.id); return `${o.text}${s.length ? `: ${namen(s)}` : ''}`; }).join('\n'), links(von('note_files', 'note_id', n.id))])),
    tabelle('Kontakte', ['Name', 'Telefon', 'E-Mail', 'Adresse', 'Website', 'Notiz', 'Dokumente', 'Nur Erwachsene'], [...(d.contacts || [])].sort(nach('name')).map((k) => [k.name, [k.phone, k.phone2].filter(Boolean).join('\n'), k.email, k.address, k.website, k.note, links(von('contact_files', 'contact_id', k.id)), k.adults_only ? 'ja' : ''])),
    tabelle('Kleidergrößen', ['Person', 'Was', 'Größe', 'Stand'], [...d.clothing_sizes].sort(nach('member_id', 'label')).map((g) => [person.get(g.member_id), g.label, g.value, zeitText(g.changed_at)])),
    tabelle('Wartung', ['Was', 'Nächstes Mal', 'Zuletzt', 'Zuständig', 'Notiz'], [...d.upkeep].sort(nach('due_date')).map((w) => [w.title, tagText(w.due_date), tagText(w.last_done), person.get(w.member_id), w.note])),
    ...[...d.timetables].sort(nach('member_id', 'valid_from')).map((p) => tabelle(`Stundenplan ${person.get(p.member_id)} ab ${tagText(p.valid_from)}`, ['Tag', 'Stunde', 'Zeit', 'Fach', 'Raum', 'Lehrkraft', 'Mitbringen'],
      [...von('timetable_lessons', 'timetable_id', p.id)].sort(nach('weekday', 'period')).map((s) => { const u = d.timetable_periods.find((x) => x.timetable_id === p.id && x.number === s.period); return [WOCHE[s.weekday - 1], s.period, u ? `${u.start_time} bis ${u.end_time}` : '', s.subject, s.room, s.teacher, s.bring]; }))),
    tabelle('Passkeys', ['Name', 'Eingerichtet', 'Zuletzt benutzt'], (d.passkeys || []).map((p) => [p.name, zeitText(p.created_at), zeitText(p.last_used)])),
    tabelle('Angemeldete Geräte', ['Angemeldet bis', 'Benachrichtigungen'], (d.devices || []).map((g) => [zeitText(g.expires_at), g.notifications ? 'ja' : 'nein'])),
  ].filter(Boolean);
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(titel)}</title>
<style>:root{color-scheme:light dark}body{font:1rem/1.5 system-ui,sans-serif;margin:0 auto;max-width:75rem;padding:1.5rem 1rem}h1{font-size:1.75rem;margin:0 0 .5rem}h2{font-size:1.25rem;margin:2.5rem 0 .75rem}.t{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #8886;padding:.5rem .75rem .5rem 0;text-align:left;vertical-align:top}th{font-weight:600;white-space:nowrap}@media print{.t{overflow:visible}tr{break-inside:avoid}}</style></head>
<body><h1>${esc(titel)}</h1>${einleitung.map((t) => `<p>${esc(t)}</p>`).join('')}
${teile.join('\n') || '<p>Es gibt noch keine Einträge.</p>'}
</body></html>
`;
}

// ---------- Zusammenstellen ----------
// Auch unter Windows gueltig. Die Nummer vorn macht jeden Namen eindeutig.
function dateiname(f) {
  const endung = f.type === 'image/jpeg' ? 'jpg' : 'pdf';
  const name = f.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\.(jpe?g|pdf|png|heic|webp)$/i, '').trim().slice(0, 80).replace(/[. ]+$/, '') || 'Datei';
  return `${f.id} ${name}.${endung}`;
}
const ohneGeheimes = (z) => Object.fromEntries(Object.entries(z).filter(([k]) => !GEHEIM.includes(k)));

// "hole(datei)" liefert den Inhalt eines Anhangs oder null, "da(datei)" sagt vorab, ob es ihn gibt.
// Ergebnis: Dateien fuer zipTeile(), alles unter "wurzel".
function baueExport({ db, person = null, wurzel, erstellt, stand, da, hole }) {
  const d = sammle(db, person);
  const titel = person ? `Daten von ${person.name}` : 'Family App, alle Daten';
  const pfade = new Map(d.files.filter(da).map((f) => [f.id, [`anhaenge/${dateiname(f)}`, f.name]]));
  const einleitung = [`Stand: ${zeitText(stand)}.`, person ? 'Enthalten ist, was dich betrifft: Termine, bei denen du eingetragen bist oder die du angelegt hast, deine Aufgaben, Zettel, Größen und Stundenpläne. Gemeinsame Einkaufslisten und Kontakte stehen nicht darin.'
    : 'Enthalten ist alles aus der App, auch die privaten Termine aller. Bewahre die Dateien sicher auf.', 'Dokumente aus dem Safe fehlen. Sie sind verschlüsselt und lassen sich nur im geöffneten Safe einzeln sichern.'];
  const fehlen = d.files.length - pfade.size;
  if (fehlen) einleitung.push(`${fehlen === 1 ? 'Ein Anhang war' : `${fehlen} Anhänge waren`} nicht mehr vorhanden.`);
  const lies = ['uebersicht.html: alles zum Lesen und Drucken, im Browser oeffnen', 'termine.ics: Termine fuer jeden gaengigen Kalender', ...(d.contacts?.length ? ['kontakte.vcf: Kontakte fuer jedes Telefonbuch'] : []), 'daten.json: alle Angaben zur Weiterverarbeitung', ...(pfade.size ? ['anhaenge: Bilder und PDF'] : [])];
  const text = (name, inhalt) => { const b = Buffer.from(inhalt); return { name: `${wurzel}/${name}`, groesse: b.length, zeit: erstellt, lies: async () => b }; };
  return [
    text('LIESMICH.txt', `\uFEFF${[titel, '', ...einleitung, '', ...lies].join('\r\n')}\r\n`),
    text('uebersicht.html', uebersicht(d, titel, einleitung, pfade)),
    text('termine.ics', kalender(d, person ? person.name : 'Family App')),
    ...(d.contacts?.length ? [text('kontakte.vcf', visitenkarten(d.contacts))] : []),
    text('daten.json', JSON.stringify({ app: 'Family App', exportedAt: new Date(erstellt).toISOString(), state: new Date(stand).toISOString(), ...Object.fromEntries(Object.entries(d).map(([t, zeilen]) => [t, zeilen.map((z) => ({ ...ohneGeheimes(z), ...(t === 'files' && { path: pfade.get(z.id)?.[0] ?? null }) }))])) }, null, 1)),
    ...d.files.filter((f) => pfade.has(f.id)).map((f) => ({ name: `${wurzel}/${pfade.get(f.id)[0]}`, groesse: f.size, zeit: f.created_at, lies: () => hole(f) })),
  ];
}

module.exports = { baueExport };
