'use strict';
// Die erfundene Familie Sommer. Alle Tage zaehlen ab heute, damit die Demo nie veraltet.
const { ortszeit, plusTage } = require('FAMILIE/zeit.js');
const brief = require('./elternbrief.pdf');
const karte = require('./speisekarte.pdf');
const bild = require('./bild.jpg');

const [JULIA, MARKUS, LENA, BEN] = [1, 2, 3, 4];
const heute = () => ortszeit(Date.now()).tag;
const wochentag = (tag) => new Date(`${tag}T00:00:00Z`).getUTCDay() || 7;

// Ungefaehre Ferien. Was gerade waere, faellt weg, damit der Stundenplan etwas zeigt.
function ferienListe() {
  const tag = heute(); const jahr = Number(tag.slice(0, 4)); const liste = [];
  for (const j of [jahr, jahr + 1]) for (const [name, von, bis] of [['Osterferien', `${j}-03-29`, `${j}-04-09`], ['Sommerferien', `${j}-07-05`, `${j}-08-13`], ['Herbstferien', `${j}-10-11`, `${j}-10-22`], ['Weihnachtsferien', `${j}-12-23`, `${j + 1}-01-07`]]) {
    if (von <= plusTage(tag, 14) && bis >= plusTage(tag, -14)) continue;
    liste.push({ startDate: von, endDate: bis, name: [{ language: 'DE', text: name }] });
  }
  return liste;
}

async function legeAn({ db, hash, als, tafel }) {
  const h = heute(); const t = (n) => plusTage(h, n);
  const naechster = (wt, ab = 0) => { let n = ab; while (wochentag(t(n)) !== wt) n++; return t(n); };
  const jahr = Number(h.slice(0, 4));
  const geboren = (alter, tag) => { const md = tag.slice(5) === '02-29' ? '02-28' : tag.slice(5); return `${Number(tag.slice(0, 4)) - alter}-${md}`; };
  const person = db.prepare('INSERT INTO members (name, color, role, is_child, username, password, birth_date, created_at, offer_tour) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)');
  person.run('Julia', 'lavendel', 'admin', 0, 'julia', hash, geboren(41, t(118)), Date.now());
  person.run('Markus', 'petrol', 'admin', 0, 'markus', hash, geboren(43, t(204)), Date.now());
  person.run('Lena', 'rose', 'member', 1, 'lena', hash, geboren(13, t(67)), Date.now());
  person.run('Ben', 'sonne', 'member', 1, null, null, geboren(10, t(9)), Date.now());
  db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('wetter_ort', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(JSON.stringify({ name: 'Lindenau', lat: 50, lon: 10 }));

  const kat = Object.fromEntries((await als(JULIA, 'GET', 'categories')).categories.map((k) => [k.name, k.id]));
  const termin = (wer, d) => als(wer, 'POST', 'events', { private: false, members: [wer], end: d.start, ...d });
  const woche = (...days) => ({ unit: 'week', every: 1, days, until: null });
  const fuer = async (n) => (await als(JULIA, 'POST', 'files', n.inhalt, { typ: n.typ, 'x-dateiname': encodeURIComponent(n.name) })).id;
  const briefId = await fuer({ inhalt: brief, typ: 'application/pdf', name: 'Elternbrief Klassenfahrt.pdf' });

  // Heute
  await termin(JULIA, { title: 'Zahnarzt', start: h, startTime: '14:30', endTime: '15:15', members: [LENA], pickupMember: JULIA, category: kat.Arzttermin, place: 'Zahnarztpraxis Dr. Feld, Lindenau', remind: 'm60' });
  await termin(MARKUS, { title: 'Fußballtraining', start: h, startTime: '17:00', endTime: '18:30', members: [BEN], pickupMember: MARKUS, place: 'Sportplatz am Wehr, 12345 Lindenau' });
  await termin(JULIA, { title: 'Elternabend 5b', start: h, startTime: '19:30', endTime: '21:00', members: [JULIA, MARKUS], category: kat.Schule, place: 'Aula' });
  // Regelmaessiges
  await termin(MARKUS, { title: 'Büro Frankfurt', start: naechster(4, -20), members: [MARKUS], category: kat['Bürotag'], repeat: woche(4), color: 'grafit' });
  await termin(JULIA, { title: 'Chorprobe', start: naechster(3, -20), startTime: '20:00', endTime: '21:30', repeat: woche(3) });
  await termin(LENA, { title: 'Volleyball', start: naechster(5, -20), startTime: '16:00', endTime: '17:30', repeat: woche(5), pickupText: 'Oma' });
  await termin(JULIA, { title: 'Klavier', start: naechster(1, -20), startTime: '15:30', endTime: '16:15', members: [BEN], repeat: woche(1) });
  // Demnaechst
  const fahrt = await termin(JULIA, { title: 'Klassenfahrt Nordsee', start: t(3), end: t(6), members: [LENA], category: kat.Schule, color: 'ozean', note: 'Abfahrt 7:30 Uhr am Busbahnhof.', files: [briefId] });
  await termin(MARKUS, { title: 'Auto in die Werkstatt', start: t(2), startTime: '08:00', endTime: '08:45', members: [MARKUS], place: 'Werkstatt Bergmann' });
  await termin(LENA, { title: 'Kino mit Mia', start: t(1), startTime: '18:00', endTime: '20:15', place: 'Kino am Markt', remind: 'm60' });
  const essen = await termin(JULIA, { title: 'Essen bei Familie Aydin', start: naechster(6, 7), startTime: '16:00', members: [JULIA, MARKUS, LENA, BEN], note: 'Wir bringen Salat mit.' });
  await termin(JULIA, { title: 'Kinderarzt U-Untersuchung', start: t(12), startTime: '09:20', members: [BEN], pickupMember: MARKUS, category: kat.Arzttermin });
  await termin(JULIA, { title: 'Wochenende am See', start: naechster(5, 19), end: plusTage(naechster(5, 19), 2), members: [JULIA, MARKUS, LENA, BEN], color: 'tanne' });
  await termin(MARKUS, { title: 'Teamtreffen', start: t(15), startTime: '15:00', members: [MARKUS] });
  await als(JULIA, 'POST', 'events', { private: false, category: kat.Geburtstag, title: 'Oma Renate', birthDate: geboren(72, t(5)), members: [JULIA, MARKUS, LENA, BEN] });
  await als(JULIA, 'POST', 'events', { private: false, category: kat.Geburtstag, title: 'Onkel Jan', birthDate: geboren(38, t(23)), members: [JULIA, MARKUS, LENA, BEN] });
  // Geburtstagsgeschenk: privat, nur Julia und Markus sehen es
  await termin(JULIA, { title: 'Bens Geschenk abholen', start: t(4), startTime: '12:00', members: [JULIA, MARKUS], private: true, hideOnBoard: true });

  // Einkaufen
  const { lists } = await als(JULIA, 'GET', 'shopping'); const markt = lists[0].id;
  await als(JULIA, 'PUT', `shopping/lists/${markt}`, { name: 'Supermarkt', onBoard: true });
  for (const [text, amount] of [['Milch', '2 Liter'], ['Bananen', '6'], ['Nudeln', '3 Packungen'], ['Tomaten', '1 kg'], ['Pausenbrot', ''], ['Joghurt', '4 Becher'], ['Käse', '300 g'], ['Äpfel', '1 kg']]) await als(JULIA, 'POST', `shopping/lists/${markt}/items`, { text, amount });
  const artikel = (await als(JULIA, 'GET', 'shopping')).lists[0].items;
  for (const i of artikel.filter((x) => ['Äpfel', 'Käse'].includes(x.text))) await als(MARKUS, 'PUT', `shopping/items/${i.id}/done`, { done: true });
  const { id: drogerie } = await als(JULIA, 'POST', 'shopping/lists', { name: 'Drogerie' });
  for (const text of ['Zahnpasta', 'Sonnencreme', 'Pflaster']) await als(JULIA, 'POST', `shopping/lists/${drogerie}/items`, { text, amount: '' });
  const { id: baumarkt } = await als(MARKUS, 'POST', 'shopping/lists', { name: 'Baumarkt' });
  for (const [text, amount] of [['Dübel', '8 mm'], ['Holzleim', '']]) await als(MARKUS, 'POST', `shopping/lists/${baumarkt}/items`, { text, amount });

  // Aufgaben
  const aufgabe = (d) => als(JULIA, 'POST', 'todos', { note: '', assignees: [], due: null, ...d });
  await aufgabe({ title: 'Müll rausbringen', due: h, dueTime: '18:00', assignees: [LENA, BEN], repeat: { unit: 'week', every: 1, days: [wochentag(h)], until: null }, rotate: true });
  await aufgabe({ title: 'Meerschweinchen füttern', due: h, assignees: [BEN, LENA], repeat: { unit: 'day', every: 1, until: null }, rotate: true });
  await aufgabe({ title: 'Geld für die Klassenfahrt überweisen', due: h, assignees: [MARKUS] });
  await aufgabe({ title: 'Geschenk für Oma besorgen', due: t(4), assignees: [JULIA] });
  await aufgabe({ title: 'Fahrrad flicken', due: t(2), assignees: [MARKUS, BEN], note: 'Hinterrad, Flickzeug liegt im Keller.' });
  await aufgabe({ title: 'Keller aufräumen' });

  // Stundenplaene
  const zeiten = [['07:50', '08:35'], ['08:40', '09:25'], ['09:45', '10:30'], ['10:35', '11:20'], ['11:40', '12:25'], ['12:30', '13:15']].map(([start, end]) => ({ start, end }));
  const plan = (memberId, tage) => als(JULIA, 'POST', 'timetables', { memberId, validFrom: t(-60), periods: zeiten, lessons: tage.flatMap((f, i) => f.map((x, p) => { const [subject, room = '', bring = ''] = x.split('|'); return subject && { day: i + 1, period: p + 1, subject, room, teacher: '', bring }; }).filter(Boolean)) });
  await plan(LENA, [['Mathe|204', 'Mathe|204', 'Englisch|112', 'Bio|B1', 'Deutsch|204', 'Kunst|K2|Malkasten'], ['Deutsch|204', 'Englisch|112', 'Sport|Halle|Sportzeug', 'Sport|Halle|Sportzeug', 'Mathe|204', 'Geschichte|204'], ['Physik|P3', 'Physik|P3', 'Deutsch|204', 'Mathe|204', 'Musik|M1'], ['Englisch|112', 'Französisch|115', 'Mathe|204', 'Deutsch|204', 'Erdkunde|204', 'Bio|B1'], ['Französisch|115', 'Geschichte|204', 'Deutsch|204', 'Englisch|112', 'Ethik|110']]);
  await plan(BEN, [['Deutsch', 'Mathe', 'Sachkunde', 'Musik||Flöte'], ['Mathe', 'Deutsch', 'Schwimmen||Schwimmsachen', 'Schwimmen||Schwimmsachen', 'Religion'], ['Deutsch', 'Deutsch', 'Mathe', 'Kunst||Schere und Kleber'], ['Mathe', 'Sport||Sportzeug', 'Deutsch', 'Englisch'], ['Deutsch', 'Mathe', 'Sachkunde', 'Werken']]);
  const schule = async (tag, period, kind, text) => { try { await als(JULIA, 'PUT', 'timetable/change', { memberId: LENA, date: tag, period, kind, text }); } catch { /* an diesem Tag frei */ } };
  for (const n of [0, 1]) await schule(t(n), n ? 1 : 5, n ? 'cancelled' : 'changed', n ? '' : 'Herr Kern');

  // Packlisten
  const { id: vorlage } = await als(JULIA, 'POST', 'packs', { name: 'Klassenfahrt', template: true });
  for (const text of ['Schlafsack', 'Regenjacke', 'Gummistiefel', 'Taschenlampe', 'Kulturbeutel', 'Badesachen', 'Krankenkassenkarte', 'Taschengeld']) await als(JULIA, 'POST', `packs/${vorlage}/items`, { text, members: [] });
  const { id: tasche } = await als(LENA, 'POST', 'packs', { name: 'Klassenfahrt', template: false, from: vorlage, event: { id: fahrt.id }, remind: true });
  const teile = (await als(LENA, 'GET', 'packs')).packs.find((p) => p.id === tasche).items;
  for (const i of teile.slice(0, 3)) await als(LENA, 'PUT', `packs/items/${i.id}/done`, { done: true });

  // Einkaufsliste an der Aufgabe
  await aufgabe({ title: 'In die Drogerie', due: h, dueTime: '17:00', assignees: [JULIA], lists: { add: [drogerie] } });

  // Einkaufslisten am Termin
  await als(JULIA, 'PUT', `events/${essen.id}/lists`, { add: [{ id: lists[0].id, remind: true }], remove: [] });

  // Pinnwand
  const zettel = (wer, d) => als(wer, 'POST', 'notes', { pinned: false, expires: null, files: [], notify: false, ...d });
  const bildId = (await als(LENA, 'POST', 'files', bild, { typ: 'image/jpeg', 'x-dateiname': 'Ferienhaus.jpg' })).id;
  await zettel(JULIA, { text: 'WLAN für Gäste: Name „Sommergast“, Passwort hängt am Kühlschrank.' });
  await zettel(LENA, { text: 'Das Ferienhaus, das ich euch gezeigt habe. Bitte, bitte!', files: [bildId] });
  await zettel(MARKUS, { text: 'Was gibt es am Samstag?', poll: { multiple: false, options: [{ text: 'Pizza' }, { text: 'Lasagne' }, { text: 'Sushi' }] } });
  await zettel(JULIA, { text: 'Oma kommt am Sonntag um 15 Uhr zum Kaffee.', pinned: true });
  const wahl = (await als(LENA, 'GET', 'notes')).notes.find((n) => n.poll);
  await als(LENA, 'PUT', `notes/${wahl.id}/vote`, { options: [wahl.poll.options[0].id] });
  await als(MARKUS, 'PUT', `notes/${wahl.id}/vote`, { options: [wahl.poll.options[1].id] });

  // Familien-Infos. Rufnummern aus dem Bereich, der fuer Filme reserviert ist.
  const kontakt = (name, phone, note = '', address = '', mehr = {}) => als(JULIA, 'POST', 'contacts', { name, phone, note, address, adultsOnly: false, ...mehr });
  const karteId = await fuer({ inhalt: karte, typ: 'application/pdf', name: 'Speisekarte.pdf' });
  await kontakt('Pizzeria Bella Lindenau', '030 23125 048', 'Lieferung ab 17 Uhr, montags Ruhetag', 'Lindenallee 12, 12345 Lindenau', { website: 'https://example.org/speisekarte', files: [karteId] });
  await kontakt('Oma Renate', '030 23125 011'); await kontakt('Kinderärztin Dr. Wolf', '030 23125 024', 'Mittwochs nachmittags geschlossen', 'Marktstraße 4, 12345 Lindenau'); await kontakt('Schule, Sekretariat', '030 23125 037', 'Krankmeldung bis 7:45 Uhr');
  for (const [memberId, label, value] of [[LENA, 'Schuhe', '39'], [LENA, 'Hose', '164'], [BEN, 'Schuhe', '35'], [BEN, 'Jacke', '140']]) await als(JULIA, 'POST', 'sizes', { memberId, label, value, adultsOnly: false });
  for (const [title, unit, every, due] of [['Heizung warten', 'year', 1, t(41)], ['Wasserfilter tauschen', 'month', 3, t(11)], ['Auto zum TÜV', 'year', 2, t(130)]]) await als(MARKUS, 'POST', 'upkeep', { title, unit, every, due, memberId: MARKUS, adultsOnly: false });

  const { code } = await als(JULIA, 'POST', 'boards', { name: 'Küche', contacts: true });
  await tafel(code);
}
module.exports = { ferienListe, legeAn };
