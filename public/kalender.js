'use strict';
// Ansicht Kalender: Monat mit Balken und den Terminen des gewaehlten Tages, oder Liste kommender Termine.

const monatVon = (tag) => tag.slice(0, 7);
const alsDatum = (tag) => { const [j, m, t] = tag.split('-').map(Number); return new Date(j, m - 1, t); };
const langerTag = (tag) => new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(alsDatum(tag));

function monatsRaster(monat) {
  const erster = `${monat}-01`;
  const start = plusTage(erster, -((alsDatum(erster).getDay() + 6) % 7));
  const [j, m] = monat.split('-').map(Number);
  const letzter = alsTag(new Date(j, m, 0));
  const tage = [];
  for (let t = start; t <= letzter || tage.length % 7; t = plusTage(t, 1)) tage.push(t);
  return tage;
}

// Kalenderwoche nach ISO 8601: Woche 1 ist die mit dem ersten Donnerstag des Jahres.
function kalenderwoche(tag) {
  const donnerstag = plusTage(tag, 3 - ((alsDatum(tag).getDay() + 6) % 7));
  const [j, m, t] = donnerstag.split('-').map(Number);
  return Math.floor((Date.UTC(j, m - 1, t) - Date.UTC(j, 0, 1)) / 864e5 / 7) + 1;
}
const mitWochen = () => Boolean(zustand.me.settings?.weeks);

function zeigeTag(tag) {
  const vorher = zustand.monat;
  zustand.tag = tag;
  zustand.monat = monatVon(tag);
  zustand.neuZeichnen();
  if (zustand.monat !== vorher) lade('events');
}

// Betroffen sind die Ausgewaehlten und wer abholt.
const dabei = (e) => [...new Set([...e.members, ...(e.pickupMember ? [e.pickupMember] : [])])];
const passt = (e) => (!zustand.nurPerson || dabei(e).includes(zustand.nurPerson)) && (zustand.nurKategorie == null || e.category === zustand.nurKategorie);
const termineAm = (tag) => zustand.events.filter((e) => e.start <= tag && e.end >= tag && passt(e));
const ungefiltert = () => !zustand.nurPerson && zustand.nurKategorie == null;
const feiertagAm = (tag) => zustand.holidays.find((f) => f.date === tag);
const ferienAm = (tag) => zustand.vacations.find((f) => f.start <= tag && f.end >= tag);
const ferienText = (f, tag) => (tag === f.end ? `${f.name}, letzter Tag` : `${f.name} bis ${new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' }).format(alsDatum(f.end))}`);
// Feiertag und Ferien eines Tages als Zeilen ueber den Terminen.
const tagesInfo = (feiertag, ferien, tag) => [
  feiertag && h('p', { class: 'tagesinfo feiertag' }, feiertag.name, h('small', {}, 'Feiertag')),
  ferien && h('p', { class: 'tagesinfo' }, ferienText(ferien, tag), h('small', {}, 'Schulferien')),
];
const kategorieName = (id) => zustand.categories.find((k) => k.id === id)?.name || 'Standard';
const ZEITRAEUME = [[28, '4 Wochen'], [91, '3 Monate'], [365, '12 Monate']];
function kalenderZeitraum() {
  const heute = alsTag(new Date());
  if (zustand.ansicht === 'heute') return [heute, plusTage(heute, 1)];
  if (zustand.alsListe) return [heute, plusTage(heute, zustand.listenTage || 28)];
  const tage = monatsRaster(zustand.monat || monatVon(heute));
  return [tage[0], tage.at(-1)];
}
// Farben fuer Termine und Mitglieder.
const KRAEFTIG = [['kirsche', 'Kirsche'], ['mandarine', 'Mandarine'], ['zitrone', 'Zitrone'], ['limette', 'Limette'], ['tanne', 'Tanne'], ['hellblau', 'Hellblau'], ['ozean', 'Ozean'], ['traube', 'Traube'], ['beere', 'Beere'], ['kakao', 'Kakao'], ['grafit', 'Grafit']];
const SANFT = [['koralle', 'Koralle'], ['pfirsich', 'Pfirsich'], ['sonne', 'Sonne'], ['minze', 'Minze'], ['petrol', 'Petrol'], ['himmel', 'Himmel'], ['lavendel', 'Lavendel'], ['flieder', 'Flieder'], ['rose', 'Rosé'], ['sand', 'Sand']];
const TERMINFARBEN = [...KRAEFTIG, ...SANFT];
// Eigene Farbe des Termins, sonst die der Person, bei mehreren die gemeinsame aus der Verwaltung. null heisst neutral.
const farbeVon = (e) => { if (e.birthday && !e.birthday.member) return null; const p = personen(e.members); const f = e.color || (p.length > 1 ? zustand.sharedColor || 'hellblau' : p[0]?.color); return f && f !== 'none' ? f : null; };

function ansichtKalender() {
  zustand.tag ||= alsTag(new Date());
  zustand.monat ||= monatVon(zustand.tag);
  const art = h('div', { class: 'auswahl', role: 'group', 'aria-label': 'Darstellung' });
  const filter = h('div', { class: 'filter' });
  const filterStand = h('div', { class: 'filterstand' });
  let filterOffen = false;
  const inhalt = h('div', { class: 'stapel' });
  const titel = h('h1', { 'aria-live': 'polite' });
  const blaettern = h('div', { class: 'blaettern' });
  const knoepfe = h('div', { class: 'kopfknoepfe' });
  // Auswahlfelder bleiben bestehen und werden nur aktualisiert. Ein neu gebautes Feld klappt
  // auf dem iPhone zu oder, sobald es den Fokus bekommt, von selbst wieder auf.
  const waehler = (name, beiWahl) => {
    const feld = h('select', { id: `filter-${name}`, 'aria-label': name, onchange: () => { beiWahl(feld.value); zustand.neuZeichnen(); } });
    let bisher = '';
    filter.append(feld);
    return (werte, aktiv) => {
      const neu = JSON.stringify(werte);
      if (neu !== bisher) feld.replaceChildren(...werte.map(([wert, text]) => h('option', { value: wert }, text)));
      bisher = neu;
      if (feld.value !== String(aktiv ?? '')) feld.value = String(aktiv ?? '');
    };
  };
  const personFeld = waehler('Person', (w) => { zustand.nurPerson = Number(w) || null; });
  const kategorieFeld = waehler('Kategorie', (w) => { zustand.nurKategorie = w === '' ? null : Number(w); });
  // Am Computer stehen die Darstellungen als Knoepfe ueber dem Kalender, am Handy in einem Menue.
  const arten = () => [
    ['art-monat', 'Monat', 'kalender', !zustand.alsListe && !zustand.alsPlan && !alsWoche(), () => zeigeAls({})],
    ...(desktop.matches ? [['art-woche', 'Woche', 'uhr', Boolean(alsWoche()), () => zeigeAls({ alsWoche: 'stunden' })]] : [
      ['art-woche', 'Woche', 'tage', alsWoche() === 'tage', () => zeigeAls({ alsWoche: 'tage' })],
      ['art-stunden', 'Woche mit Uhrzeiten', 'uhr', alsWoche() === 'stunden', () => zeigeAls({ alsWoche: 'stunden' })]]),
    ['art-liste', 'Liste', 'einkauf', Boolean(zustand.alsListe && !zustand.alsPlan), () => zeigeAls({ alsListe: true })],
    ['art-plan', 'Stundenplan', 'dokument', Boolean(zustand.alsPlan), () => { zustand.alsPlan = true; lade('timetable'); }],
  ];
  const hilfeZiel = () => (zustand.alsPlan ? 'h-stundenplan' : 'h-kalender');
  const rund = (id, text, bild, aktion, mehr = {}) => h('button', { class: 'ichknopf', type: 'button', id, 'aria-label': text, onclick: aktion, ...mehr }, symbol(bild));
  const knopf = (id, text, an, aktion) => h('button', { class: 'chip', type: 'button', id, 'aria-pressed': String(an), onclick: () => { aktion(); zustand.neuZeichnen(); lade('events'); } }, text);

  zustand.neuZeichnen = () => {
    if (!zustand.members.some((m) => m.id === zustand.nurPerson)) zustand.nurPerson = null;
    if (!zustand.categories.some((k) => k.id === zustand.nurKategorie)) zustand.nurKategorie = null;
    const nur = [zustand.members.find((m) => m.id === zustand.nurPerson)?.name, zustand.categories.find((k) => k.id === zustand.nurKategorie)?.name].filter(Boolean);
    filter.hidden = Boolean(zustand.alsPlan) || (!desktop.matches && !filterOffen);
    ersetze(filterStand, !desktop.matches && !zustand.alsPlan && nur.length > 0 && !filterOffen && [h('span', {}, `Nur ${nur.join(', ')}`), h('button', { class: 'knopf text', type: 'button', id: 'filter-weg', onclick: () => { zustand.nurPerson = zustand.nurKategorie = null; zustand.neuZeichnen(); } }, 'Alle zeigen')]);
    const breit = desktop.matches;
    const woche = alsWoche();
    const monat = !zustand.alsPlan && !zustand.alsListe;
    const [, artName, artBild] = arten().find(([, , , an]) => an);
    const name = woche ? wochenName(zustand.tag, breit) : monat ? monatsName() : breit ? 'Kalender' : artName;
    if (titel.textContent !== name) ersetze(titel, monat ? monatsKnopf(name) : name);
    ersetze(blaettern, breit && monat && (woche ? wochenPfeile() : monatsPfeile()));
    ersetze(art, breit && arten().map(([id, text, , an, aktion]) => knopf(id, text, an, aktion)));
    ersetze(knoepfe, breit ? [monat && heuteKnopf(), kopfKnopf('Neu', 'haupt', () => terminDialog())] : [
      monat && !woche && zustand.tag !== alsTag(new Date()) && heuteKnopf(' pille'),
      rund('kalender-art', `Darstellung: ${artName}`, artBild, (e) => artMenue(e.currentTarget, arten(), hilfeZiel()), { 'aria-haspopup': 'dialog' }),
      !zustand.alsPlan && rund('filter-auf', nur.length ? `Filter, nur ${nur.join(', ')}` : 'Filter', 'filter', () => { filterOffen = !filterOffen; zustand.neuZeichnen(); }, { class: `ichknopf${nur.length ? ' an' : ''}`, 'aria-expanded': String(filterOffen) }),
      rund('termin-neu', 'Neuer Termin', 'plus', () => terminDialog(), { class: 'ichknopf plus' })]);
    personFeld([['', 'Alle Personen'], ...zustand.members.map((m) => [m.id, m.name])], zustand.nurPerson);
    kategorieFeld([['', 'Alle Kategorien'], ...zustand.categories.map((k) => [k.id, k.name])], zustand.nurKategorie);
    const bereit = zustand.eventsVon === kalenderZeitraum().join(' ');
    ersetze(inhalt, zustand.alsPlan ? stundenplanAnsicht() : zustand.alsListe ? terminListe(bereit, knopf) : woche ? wochenAnsicht(bereit, woche) : monatsAnsicht(bereit));
  };
  zustand.neuZeichnen();
  lade('events');
  if (zustand.alsPlan) lade('timetable');
  return [h('div', { class: 'kalenderfest' }, h('header', { class: 'kopf kalenderkopf' }, mitHilfe(titel, hilfeZiel), blaettern, knoepfe),
    h('div', { class: 'kalenderleiste' }, art, filter)), filterStand, inhalt];
}

// Gilt nur, solange weder Liste noch Stundenplan gewaehlt sind. Am Computer gibt es nur die Form mit Uhrzeiten.
const alsWoche = () => (zustand.alsListe || zustand.alsPlan || !zustand.alsWoche ? null : desktop.matches ? 'stunden' : zustand.alsWoche);
function zeigeAls(wahl) { Object.assign(zustand, { alsListe: false, alsPlan: false, alsWoche: null }, wahl); }
function blaettereWoche(n) {
  const heute = alsTag(new Date());
  const montag = plusTage(montagVon(zustand.tag), 7 * n);
  zeigeTag(montag === montagVon(heute) ? heute : montag);
}
const wochenPfeile = () => [[-1, 'Vorige', 'links', 'vor'], [1, 'Nächste', 'rechts', 'nach']].map(([n, wort, bild, id]) => h('button', { class: 'mehr', type: 'button', id: `woche-${id}`, 'aria-label': `${wort} Woche`, onclick: () => blaettereWoche(n) }, symbol(bild)));
// Ein Monat bringt immer ganze Wochen mit, deshalb genuegen seine Daten.
function wochenAnsicht(bereit, art) {
  const breit = desktop.matches;
  const heute = alsTag(new Date());
  const tage = wochenTage(zustand.tag);
  const jetzt = new Date();
  const angaben = { tage, heute, events: bereit ? zustand.events.filter(passt) : [], frei: (tag) => [feiertagAm(tag), ferienAm(tag)], aufTermin: terminAnsicht, aufTag: (tag) => { zustand.alsWoche = null; zeigeTag(tag); },
    uhr: `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}`, zeilen: breit ? 2.4 : 2.7, gross: breit };
  const bild = art === 'tage' ? wochenListe(angaben) : wochenRaster(angaben);
  mitWischen(bild, blaettereWoche, () => app.querySelector('.wochenliste, .wraster'));
  return [!breit && h('div', { class: 'tageskopf' }, h('p', { class: 'kwzeile' }, `Kalenderwoche ${kalenderwoche(tage[0])}`), !tage.includes(heute) && heuteKnopf(' pille')), !bereit && laedt(), (bereit || art !== 'tage') && bild];
}

const heuteKnopf = (art = '') => h('button', { class: `knopf${art}`, type: 'button', id: 'zu-heute', onclick: () => zeigeTag(alsTag(new Date())) }, 'Heute');

// Menue unter dem Knopf am Handy. Als Dialog schliesst es auch mit der Zurueck-Taste, ein Tipp daneben genuegt.
function artMenue(anker, arten, hilfe) {
  const zeile = (id, text, bild, an, aktion) => h('li', {}, h('button', { type: 'button', id: `menue-${id}`, 'aria-pressed': an === null ? null : String(an), onclick: () => { d.close(); aktion(); } }, symbol(bild), text));
  const d = h('dialog', { class: 'menue', 'aria-label': 'Darstellung', onclick: (e) => { if (e.target === d) d.close(); }, onclose: () => d.remove() }, h('ul', {},
    arten.map(([id, text, bild, an, aktion]) => zeile(id, text, bild, an, () => { aktion(); zustand.neuZeichnen(); lade('events'); scrollTo(0, 0); })),
    zeile('hilfe', 'Hilfe', 'hilfe', null, () => zeigeHilfe(hilfe))));
  const [knopf, reihe] = [anker.getBoundingClientRect(), anker.parentElement.getBoundingClientRect()];
  d.style.setProperty('--oben', `${Math.round(knopf.bottom + 6)}px`);
  d.style.setProperty('--rechts', `${Math.round(document.documentElement.clientWidth - reihe.right)}px`);
  merkeWechsel(1);
  document.body.append(d);
  d.showModal();
  (d.querySelector('[aria-pressed=true]') || d.querySelector('button')).focus();
}

const tagTitel = (tag) => {
  const relativ = tagText(tag);
  return ['Heute', 'Morgen', 'Gestern'].includes(relativ) ? `${relativ}, ${langerTag(tag)}` : langerTag(tag);
};
const laedt = (was = 'Termine werden') => h('p', { class: 'leise' }, offline.an ? 'Dieser Zeitraum ist offline nicht verfügbar.' : `${was} geladen …`);

// Am Handy steht „Heute“ in derselben Zeile, deshalb dort kurz: „Jan. 2027“.
const schmalerKopf = matchMedia('(max-width: 479px)');
const monatsName = () => new Intl.DateTimeFormat('de-DE', { month: schmalerKopf.matches ? 'short' : 'long', year: 'numeric' }).format(alsDatum(`${zustand.monat}-01`));
const monatsKnopf = (name) => h('button', { class: 'monatsknopf', type: 'button', id: 'monat-waehlen', 'aria-haspopup': 'dialog', 'aria-label': `${name}, anderen Monat wählen`, onclick: monatDialog }, name, symbol('runter'));
// Der heutige Monat springt auf heute, jeder andere auf seinen Ersten.
function zeigeMonat(monat) {
  const heute = alsTag(new Date());
  zeigeTag(monat === monatVon(heute) ? heute : `${monat}-01`);
}
function monatDialog() {
  let jahr = Number(zustand.monat.slice(0, 4));
  const diesen = monatVon(alsTag(new Date()));
  const zahl = h('b', { 'aria-live': 'polite' });
  const gitter = h('div', { class: 'monatswahl' });
  const pfeil = (n, text, bild) => h('button', { class: 'mehr', type: 'button', 'aria-label': text, onclick: () => { jahr += n; zeichne(); } }, symbol(bild));
  const [vor, nach] = [pfeil(-1, 'Voriges Jahr', 'links'), pfeil(1, 'Nächstes Jahr', 'rechts')];
  const zeichne = () => {
    zahl.textContent = jahr;
    vor.disabled = jahr <= 2000;
    nach.disabled = jahr >= 2099;
    ersetze(gitter, Array.from({ length: 12 }, (_, i) => {
      const monat = `${jahr}-${String(i + 1).padStart(2, '0')}`;
      const name = new Intl.DateTimeFormat('de-DE', { month: 'long' }).format(new Date(2000, i, 1));
      return h('button', { class: `chip${monat === diesen ? ' jetzt' : ''}`, type: 'button', 'aria-label': `${name} ${jahr}${monat === diesen ? ', aktueller Monat' : ''}`, 'aria-pressed': String(monat === zustand.monat),
        onclick: () => { d.close(); zeigeMonat(monat); document.getElementById('monat-waehlen')?.focus({ preventScroll: true }); } }, name);
    }));
  };
  zeichne();
  const d = dialog('Monat wählen', [h('div', { class: 'jahrwahl' }, vor, zahl, nach), gitter], 'Schließen');
}
function blaettere(n) {
  const [j, m] = zustand.monat.split('-').map(Number);
  zeigeMonat(monatVon(alsTag(new Date(j, m - 1 + n, 1))));
}
// Wischen im Monat. Am Rand gehoert die Bewegung dem Geraet (Zurueck-Geste), schraeg oder langsam ist sie kein Blaettern.
function mitWischen(karte, weiter = blaettere, bild = () => app.querySelector('.karte.kalender .monat')) {
  let von = null;
  karte.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    von = e.touches.length === 1 && t.clientX > 30 && t.clientX < innerWidth - 30 ? { x: t.clientX, y: t.clientY, um: Date.now() } : null;
  }, { passive: true });
  karte.addEventListener('touchcancel', () => { von = null; }, { passive: true });
  karte.addEventListener('touchend', (e) => {
    if (!von || e.touches.length) return;
    const [dx, dy, dauer] = [e.changedTouches[0].clientX - von.x, e.changedTouches[0].clientY - von.y, Date.now() - von.um];
    von = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || dauer > 800) return;
    if (weiter(dx < 0 ? 1 : -1) === false) return;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) bild()?.animate([{ transform: `translateX(${dx < 0 ? 24 : -24}px)`, opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }, { passive: true });
  return karte;
}
function monatsPfeile() {
  return [
    h('button', { class: 'mehr', type: 'button', id: 'monat-vor', 'aria-label': 'Voriger Monat', onclick: () => blaettere(-1) }, symbol('links')),
    h('button', { class: 'mehr', type: 'button', id: 'monat-nach', 'aria-label': 'Nächster Monat', onclick: () => blaettere(1) }, symbol('rechts')),
  ];
}

// Am Desktop stehen die Termine im Tag. Die Zelle fasst drei Zeilen, der Rest wird gezaehlt.
function tagesTermine(am, tag) {
  const passen = am.length > 5 ? 4 : 5;
  return h('span', { class: 'imtag' }, am.slice(0, passen).map((e) => {
    const farbe = farbeVon(e);
    return h('span', { class: `kurztermin${farbe ? '' : ' neutral'}`, 'data-farbe': farbe }, tag === e.start && e.startTime && h('span', { class: 'uhr' }, `${e.startTime} `), e.title);
  }), am.length > passen && h('span', { class: 'rest' }, `+${am.length - passen} weitere`));
}

// Zweimal kurz nacheinander auf denselben Tag: neuer Termin. "dblclick" taugt nicht, weil der erste Klick neu zeichnet.
let letzterKlick = { tag: '', um: 0 };
function klickTag(tag) {
  const doppelt = letzterKlick.tag === tag && Date.now() - letzterKlick.um < 400;
  letzterKlick = doppelt ? { tag: '', um: 0 } : { tag, um: Date.now() };
  zeigeTag(tag);
  if (doppelt && desktop.matches) terminDialog();
}

const wochenZahl = (tag) => h('span', { class: 'kw', role: 'img', 'aria-label': `Kalenderwoche ${kalenderwoche(tag)}` }, String(kalenderwoche(tag)));
// Platz im Monatsraster. Zeile 1 gehoert den Wochentagen.
function setze(el, woche, spalte, breite = 1) {
  el.style.gridRow = woche + 2;
  el.style.gridColumn = `${spalte + 1} / span ${breite}`;
  return el;
}

function legeAuf(spur, el, ...platz) {
  el.style.setProperty('--spur', spur);
  return setze(el, ...platz);
}

// Der Name der Ferien steht je Monat einmal an der Schattierung: in der ersten Woche mit mindestens drei Ferientagen, sonst in der laengsten.
function ferienNamen(raster, ferienVon) {
  const namen = new Map();
  for (let w = 0; w * 7 < raster.length; w++) {
    for (const { ferien, von, bis } of ferienBloecke(raster.slice(w * 7, w * 7 + 7), (tag) => [null, ferienVon(tag)])) {
      const n = bis - von + 1;
      const bisher = namen.get(ferien.name);
      if (!bisher || (bisher.n < 3 && n > bisher.n)) namen.set(ferien.name, { name: ferien.name, w, von, n });
    }
  }
  return [...namen.values()];
}

// Auf dem Handy liegen die Termine als Balken ueber den Tagen, mehrtaegige laufen durch. Je Tag passen fuenf Zeilen,
// sind es mehr, steht in der letzten die Zahl der uebrigen. Jede Woche ist so hoch, wie ihr vollster Tag es braucht. Angetippt wird immer der Tag darunter.
// Die Familientafel nutzt dasselbe mit eigenen Daten. Dort ist die Hoehe knapp ("eng"): Sind unten keine zwei Tage nebeneinander frei, steht der Name der Ferien neben der Tageszahl. Er verdraengt nie einen Termin.
function monatsBalken(versatz, zellen, { monat = zustand.monat, events = zustand.events.filter(passt), spuren = 5, mitUhr = false, ferienVon = ferienAm, eng = false } = {}) {
  const raster = monatsRaster(monat);
  const balken = [];
  const namen = ferienNamen(raster, ferienVon);
  for (let w = 0; w * 7 < raster.length; w++) {
    const tage = raster.slice(w * 7, w * 7 + 7);
    const hier = namen.filter((f) => f.w === w);
    const ganztags = (e) => e.start !== e.end || !e.startTime;
    const termine = events.filter((e) => e.start <= tage[6] && e.end >= tage[0])
      .map((e) => ({ e, von: Math.max(tage.indexOf(e.start), 0), bis: e.end > tage[6] ? 6 : tage.indexOf(e.end) }))
      .sort((a, b) => a.von - b.von || (b.bis - b.von) - (a.bis - a.von) || ganztags(b.e) - ganztags(a.e) || (a.e.startTime || '').localeCompare(b.e.startTime || ''));
    // Jeder Termin bekommt die oberste Zeile, die an all seinen Tagen frei ist.
    const belegt = [];
    for (const t of termine) {
      t.spur = belegt.findIndex((s) => s.slice(t.von, t.bis + 1).every((x) => !x));
      if (t.spur < 0) t.spur = belegt.push(Array(7).fill(false)) - 1;
      belegt[t.spur].fill(true, t.von, t.bis + 1);
    }
    const passen = eng ? Math.max(Math.min(belegt.length, spuren), 1) : Infinity;
    const zuViel = tage.map((_, i) => belegt.slice(spuren).some((s) => s[i]));
    const sichtbar = (t, i) => t.spur < spuren - 1 || (t.spur === spuren - 1 && !zuViel[i]);
    for (const t of termine) {
      for (let i = t.von; i <= t.bis; i++) {
        if (!sichtbar(t, i)) continue;
        const ab = i;
        while (i < t.bis && sichtbar(t, i + 1)) i++;
        const farbe = farbeVon(t.e);
        balken.push(legeAuf(t.spur, h('span', { class: `balken${farbe ? '' : ' neutral'}${t.e.start < tage[ab] ? ' weiter' : ''}${t.e.end > tage[i] ? ' laeuft' : ''}`, 'data-farbe': farbe, 'aria-hidden': 'true' }, mitUhr && t.e.startTime && t.e.start === tage[ab] && h('span', { class: 'uhr' }, `${t.e.startTime} `), t.e.title), w, ab + versatz, i - ab + 1));
      }
    }
    zuViel.forEach((voll, i) => {
      if (voll) balken.push(legeAuf(spuren - 1, h('span', { class: 'balken mehrzahl', 'aria-hidden': 'true' }, `+${termine.filter((t) => t.von <= i && t.bis >= i && !sichtbar(t, i)).length}`), w, i + versatz));
    });
    // Ruhige Wochen bleiben niedrig, damit die Tagesliste nicht unnoetig weit unten steht.
    for (const z of zellen.slice(w * 7, w * 7 + 7).flat()) z.style.setProperty('--zeilen', Math.min(belegt.length, spuren) + (hier.length && !eng ? 1 : 0));
    for (const f of hier) {
      // Ein einzelner Ferientag ist zu schmal fuer den Namen, er darf dann in den Nachbartag ragen.
      const rechts = f.n === 1 && f.von > 0;
      const [erster, letzter] = rechts ? [f.von - 1, f.von] : [f.von, Math.max(f.von + f.n - 1, f.von + 1)];
      const untenFrei = (i) => i <= letzter && !belegt.slice(Math.max(passen - 1, 0)).some((s) => s[i]);
      let ab = erster;
      while (ab < letzter && !(untenFrei(ab) && untenFrei(ab + 1))) ab++;
      if (ab === letzter) {
        // Den Platz neben der Zahl braucht an Feiertagen deren Name.
        const woche = zellen.slice(w * 7 + f.von, w * 7 + f.von + f.n);
        (woche.find((z) => !z.classList.contains('feiertag')) || woche[0]).append(h('small', { class: 'ferientext', 'aria-hidden': 'true' }, f.name));
        continue;
      }
      let bis = ab + 1;
      while (untenFrei(bis + 1)) bis++;
      balken.push(setze(h('span', { class: `ferienname${rechts ? ' rechts' : ''}`, 'aria-hidden': 'true' }, f.name), w, ab + versatz, bis - ab + 1));
    }
  }
  return balken;
}
// Nach dem Antippen soll wenigstens der Anfang der Tagesliste zu sehen sein.
function zeigeTagesliste() {
  const r = document.getElementById('tagesliste').getBoundingClientRect();
  const fehlt = Math.min(r.height, 180) + r.top - (app.querySelector('nav').getBoundingClientRect().top - 12);
  if (fehlt > 0) scrollBy({ top: fehlt, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function monatsAnsicht(bereit) {
  const heute = alsTag(new Date());
  const breit = desktop.matches;
  const wochen = mitWochen();
  const raster = monatsRaster(zustand.monat);
  const namen = breit && bereit ? ferienNamen(raster, ferienAm) : [];
  const tage = raster.map((tag, i) => {
    const name = namen.find((f) => f.w === Math.floor(i / 7) && i % 7 >= f.von && i % 7 < f.von + f.n);
    const am = bereit ? termineAm(tag) : [];
    const [feiertag, ferien] = [bereit && feiertagAm(tag), bereit && ferienAm(tag)];
    const zelle = h('button', { type: 'button', id: `tag-${tag}`, class: `tag${monatVon(tag) !== zustand.monat ? ' fremd' : ''}${tag === heute ? ' heute' : ''}${feiertag ? ' feiertag' : ''}${ferien ? ' ferien' : ''}${name ? ' mitname' : ''}`,
      'aria-pressed': String(tag === zustand.tag), 'aria-label': `${langerTag(tag)}, ${am.length === 0 ? 'keine Termine' : am.length === 1 ? '1 Termin' : `${am.length} Termine`}${feiertag ? `, ${feiertag.name}` : ''}${ferien ? `, ${ferien.name}` : ''}`,
      onclick: () => { klickTag(tag); if (!breit) zeigeTagesliste(); } },
    h('span', { class: 'zahl' }, String(Number(tag.slice(8)))),
    breit && feiertag && h('span', { class: 'feiertagsname' }, feiertag.name),
    breit && tagesTermine(am, tag),
    name && i % 7 === name.von && h('span', { class: 'ferienname', 'aria-hidden': 'true', 'data-tage': String(name.n) }, name.name));
    if (!breit) setze(zelle, Math.floor(i / 7), i % 7 + (wochen ? 1 : 0));
    return wochen && i % 7 === 0 ? [breit ? wochenZahl(tag) : setze(wochenZahl(tag), i / 7, 0), zelle] : zelle;
  });
  const balken = !breit && bereit && monatsBalken(wochen ? 1 : 0, tage);
  const am = termineAm(zustand.tag);
  const teile = [
    h('div', { class: `karte kalender${wochen ? ' mitkw' : ''}` }, h('div', { class: 'monat' }, wochen && h('span', { class: 'wochentag', 'aria-hidden': 'true' }, 'KW'), TAGE.map((t) => h('span', { class: 'wochentag', 'aria-hidden': 'true' }, t.slice(0, 2))), tage, balken)),
    h('section', { class: 'gruppe', id: 'tagesliste' }, h('div', { class: 'tageskopf' }, h('h2', {}, tagTitel(zustand.tag))), bereit && tagesInfo(feiertagAm(zustand.tag), ferienAm(zustand.tag), zustand.tag),
      !bereit ? laedt() : am.length ? am.map((e) => terminKarte(e, zustand.tag)) : h('p', { class: 'leise' }, 'Keine Termine an diesem Tag.')),
  ];
  mitWischen(teile[0]); // auch breit, dort sind es Tablets
  return breit ? h('div', { class: 'monatpaar' }, teile) : teile;
}

// Kommende Termine ab heute. Mehrtaegige stehen einmal, am Beginn oder unter heute.
function terminListe(bereit, knopf) {
  const heute = alsTag(new Date());
  const dauer = zustand.listenTage || 28;
  const nachTag = new Map();
  for (const e of zustand.events.filter(passt)) {
    const tag = e.start < heute ? heute : e.start;
    nachTag.set(tag, [...(nachTag.get(tag) || []), e]);
  }
  // Feiertage und Ferienbeginn nur ohne Filter, sonst lenken sie vom Gesuchten ab.
  const infos = new Map();
  if (ungefiltert()) {
    for (const f of zustand.holidays) infos.set(f.date, { feiertag: f });
    for (const f of zustand.vacations) { const tag = f.start < heute ? heute : f.start; infos.set(tag, { ...infos.get(tag), ferien: f }); }
  }
  const alleTage = [...new Set([...nachTag.keys(), ...infos.keys()])].sort();
  const jahr = (tag) => (tag.slice(0, 4) === heute.slice(0, 4) ? '' : ` ${tag.slice(0, 4)}`);
  return [
    h('div', { class: 'auswahl', role: 'group', 'aria-label': 'Zeitraum' }, ZEITRAEUME.map(([tage, text]) => knopf(`zeitraum-${tage}`, text, tage === dauer, () => { zustand.listenTage = tage; }))),
    !bereit ? laedt() : alleTage.length ? alleTage.map((tag, i) => h('section', { class: 'gruppe' },
      mitWochen() && (i === 0 || montagVon(tag) !== montagVon(alleTage[i - 1])) && h('p', { class: 'kwzeile' }, `Kalenderwoche ${kalenderwoche(tag)}`), h('h2', {}, tagTitel(tag) + jahr(tag)),
      tagesInfo(infos.get(tag)?.feiertag, infos.get(tag)?.ferien, tag), (nachTag.get(tag) || []).map((e) => terminKarte(e, tag))))
      : h('p', { class: 'leise' }, `Keine passenden Termine in den nächsten ${ZEITRAEUME.find(([t]) => t === dauer)[1].replace('Monate', 'Monaten')}.`),
  ];
}

const abholText = (e) => {
  const [m] = personen([e.pickupMember]);
  if (m) return m.id === zustand.me?.id ? 'Du holst ab' : `${m.name} holt ab`;
  return e.pickupText && `${e.pickupText} holt ab`;
};

// Ende eines Termins ueber mehrere Tage. Endet er nach weniger als 24 Stunden am naechsten Tag, sagt die Uhrzeit allein genug.
const endeText = (e) => (!e.endTime ? `bis ${tagKurz(e.end)}`
  : e.end === plusTage(e.start, 1) && e.endTime < e.startTime ? `bis ${e.endTime}` : `bis ${tagKurz(e.end)}, ${e.endTime}`);
// Das erste Stueck muss fuer sich allein verstaendlich sein, "Morgen" zeigt nur dieses.
function zeitraum(e, tag) {
  if (e.start === e.end) return e.startTime ? [e.startTime, e.endTime] : ['Ganztägig'];
  if (tag === e.start) return [e.startTime || 'Ganztägig', endeText(e)];
  if (tag === e.end) return e.endTime ? [`bis ${e.endTime}`] : ['Ganztägig', 'letzter Tag'];
  return ['Ganztägig', endeText(e)];
}
const tagKurz = (tag) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric' }).format(alsDatum(tag));

function terminKarte(e, tag) {
  const leute = e.birthday ? [] : personen(e.members);
  const allein = dabei(e).length === 1 && dabei(e)[0] === zustand.me.id && zustand.me.role !== 'child';
  const farbe = farbeVon(e);
  const [oben, unten] = zeitraum(e, tag);
  const zeile = satz(e.birthday ? ['Geburtstag', e.private && 'Privat']
    : [e.category !== 0 && kategorieName(e.category), allein && e.private ? 'Nur für dich' : leute.map((m) => m.name).join(', '), e.private && !allein && 'Privat', e.place, abholText(e)]);
  return h('button', { class: `termin${farbe ? '' : ' neutral'}`, 'data-farbe': farbe, type: 'button', id: `termin-${e.id}-${e.start}`, onclick: () => terminAnsicht(e, tag) },
    h('span', { class: 'zeit' }, oben, unten && h('small', {}, unten)),
    h('span', { class: 'eintrag' }, h('b', {}, e.title), h('small', {}, zeile), listenText(e) && h('small', {}, listenText(e)), wetterZeile(e, tag)),
    e.files.length > 0 && h('span', { class: 'klammer', role: 'img', 'aria-label': e.files.length === 1 ? '1 Anhang' : `${e.files.length} Anhänge` }, symbol('klammer')),
    leute.length > (e.color ? 0 : 1) && h('span', { class: 'personen' }, (leute.length > 3 ? leute.slice(0, 2) : leute).map(kreis), leute.length > 3 && h('span', { class: 'weitere' }, `+${leute.length - 2}`)));
}

// Ein Tipp auf einen Termin zeigt ihn zuerst an. Geaendert wird erst ueber "Bearbeiten".
function terminAnsicht(e, tag = e.start) {
  const zumKalender = zustand.ansicht !== 'kalender' && h('button', { class: 'knopf breit', type: 'button', onclick: () => { d.close(); wechsleZu('kalender', tag); } }, 'Zum Kalender');
  const fuss = (oeffne) => (zumKalender || e.canEdit) && h('div', { class: `fuss${zumKalender && e.canEdit ? ' paarweise' : ''}` }, zumKalender,
    e.canEdit && h('button', { class: 'knopf haupt breit', type: 'button', onclick: () => { d.close(); oeffne(e); } }, 'Bearbeiten'));
  const leute = e.members.length > 0 && h('div', { class: 'leute' }, personen(e.members).map((m) => h('span', {}, kreis(m), m.name)));
  const privat = e.private && angabe('Privat', 'Nur die Eingetragenen sehen ihn.');
  let d;
  if (e.birthday) {
    const hinweis = !e.birthday.member ? 'Diesen Geburtstag kannst du ansehen, aber nicht ändern.'
      : zustand.me.role === 'admin' ? 'Das Geburtsdatum änderst du unter „Verwaltung“, „Mitglieder“.' : 'Das Geburtsdatum ändert, wer die Familie verwaltet.';
    d = dialog(e.title, [h('div', { class: 'wann' }, h('b', {}, langerTag(e.start))), !e.birthday.member && leute, privat, angabe('Notiz', e.note),
      !e.canEdit && h('p', { class: 'meldung' }, hinweis), fuss(geburtstagDialog)].filter(Boolean), 'Schließen', 'h-geburtstag');
    return d;
  }
  const mehrtaegig = e.end !== e.start;
  const zeit = (tag, uhr) => [langerTag(tag), uhr && `${uhr} Uhr`].filter(Boolean).join(', ');
  const uhr = !e.startTime ? 'Ganztägig' : `${e.endTime && e.endTime !== e.startTime ? `${e.startTime} bis ${e.endTime}` : e.startTime} Uhr`;
  d = dialog(e.title, [
    h('div', { class: 'wann' }, h('b', {}, mehrtaegig ? `${zeit(e.start, e.startTime)} bis` : langerTag(e.start)), mehrtaegig ? h('b', {}, zeit(e.end, e.endTime)) : h('span', {}, uhr),
      e.repeat && h('small', {}, satz([wiederholungText(e.repeat)]))),
    leute, privat, e.category !== 0 && angabe('Kategorie', kategorieName(e.category)),
    angabe('Ort', e.place), e.place && routeKnopf(e.place), wetterAngabe(e),
    angabe('Abholen', abholText(e)), angabe('Notiz', e.note),
    e.files.length > 0 && h('div', { class: 'anhaenge' }, h('p', { class: 'name' }, 'Anhänge'), h('ul', { class: 'zeilen' }, e.files.map((f) => anhangZeile(f)))),
    e.remind && angabe('Erinnerung', e.remind === 'm0' ? 'Zu Beginn' : erinnerungText({ remind: e.remind, repeat: e.repeat, due: e.start, seriesDue: e.start })),
    // Wer nicht aendern darf, ordnet Listen hier zu, alle anderen ueber "Bearbeiten".
    e.canEdit ? listenBlock(e, () => d.close()) : listenZuordnen(e, () => d.close()),
    h('button', { class: 'knopf breit', type: 'button', id: 'termin-teilen', onclick: () => teilenDialog(e) }, symbol('teilen'), 'Termin teilen'),
    !e.canEdit && h('p', { class: 'meldung' }, 'Diesen Termin kannst du ansehen, aber nicht ändern.'), fuss(terminDialog),
  ].filter(Boolean), 'Schließen', 'h-sichtbar');
  return d;
}

// ---------- Dialog ----------
// Kinder bekommen keinen Schalter, ihre Termine sehen die Eltern immer. Wer verwaltet, ohne eingetragen
// zu sein, laesst den Wert, wie er ist: Sonst verschwaende der Termin auch fuer ihn selbst.
function privatWahl(e, beiAenderung) {
  const moeglich = zustand.me.role !== 'child' && !e?.fromChild && !e?.readAlong;
  const tafelZeile = schalterzeile({ name: 'hideOnBoard', checked: Boolean(e?.hideOnBoard) }, 'Nicht auf der Familientafel zeigen', 'Sonst steht er auf dem Tablet im Haus');
  const tafelSchalter = tafelZeile.querySelector('input');
  const mitTafel = zustand.hasBoards || e?.hideOnBoard;
  const pruefeTafel = () => { tafelZeile.hidden = !mitTafel || schalter.checked; };
  const zeile = schalterzeile({ name: 'private', checked: Boolean(e?.private), onchange: () => { pruefeTafel(); beiAenderung(); } }, 'Privat', 'Nur die Ausgewählten sehen ihn. Sonst sehen ihn auch alle, die die Familie verwalten.');
  const schalter = zeile.querySelector('input');
  pruefeTafel();
  // Privates steht ohnehin nie auf der Tafel.
  return { feld: (moeglich || mitTafel) && h('div', { class: 'karte zugang' }, moeglich && zeile, tafelZeile), an: () => schalter.checked, ausgeblendet: () => tafelSchalter.checked };
}
// Was nach dem Speichern niemand oder man selbst nicht mehr sehen koennte.
function sichtWarnung(alle, privat, was) {
  if (privat && !personen(alle).some((m) => m.username)) return `Bei „Privat“ braucht mindestens eine Person eine Anmeldung, sonst kann niemand den ${was} sehen.`;
  return !alle.includes(zustand.me.id) && (privat || zustand.me.role !== 'admin') ? `Du bist nicht dabei und siehst diesen ${was} nach dem Speichern selbst nicht mehr.` : '';
}

const kategorieWahl = (aktiv, auswahl, beiWahl) => h('select', { name: 'category', onchange: (ev) => beiWahl?.(Number(ev.target.value)) },
  auswahl.map((k) => h('option', { value: k.id, selected: k.id === aktiv }, k.name)));

// Geburtstag von jemandem ohne Konto. "vorgabe" kommt aus dem Termindialog.
function geburtstagDialog(e, vorgabe = {}) {
  const kategorie = kategorieWahl(zustand.categories.find((k) => k.birthday).id, zustand.categories, (id) => {
    const titel = d.querySelector('[name=title]').value;
    d.close();
    terminDialog(null, { titel, kategorie: id });
  });
  let gruppe = e ? [...e.members] : zustand.members.map((m) => m.id);
  const warnung = h('p', { class: 'meldung warnung', role: 'status' });
  const pruefe = () => {
    warnung.textContent = !gruppe.length ? 'Wähle aus, wer den Geburtstag sehen soll.' : sichtWarnung(gruppe, privat.an(), 'Geburtstag');
  };
  const privat = privatWahl(e, () => pruefe());
  const wer = personenWahl('Für wen?', gruppe, (id, an) => { gruppe = an ? [...gruppe, id] : gruppe.filter((x) => x !== id); pruefe(); });
  pruefe();
  const d = dialog(e ? 'Geburtstag bearbeiten' : 'Neuer Geburtstag', [
    formular([
      feld('Name', { name: 'title', required: true, maxlength: 60, autocomplete: 'off', placeholder: 'z. B. Oma', value: e?.birthday.name || vorgabe.titel || '' }),
      !e && h('label', { class: 'feld' }, feldName('Kategorie'), kategorie),
      feld('Geburtsdatum', { name: 'birthDate', type: 'date', required: true, min: '1900-01-01', max: alsTag(new Date()), value: e?.birthday.date || '' }),
      h('div', { class: 'karte zugang' }, schalterzeile({ name: 'yearUnknown', checked: Boolean(e && !e.birthday.yearKnown) }, 'Jahr unbekannt', 'Nur Tag und Monat zählen, ohne Alter')),
      wer, privat.feld, warnung,
      h('p', { class: 'meldung' }, 'Alle Ausgewählten werden am Vorabend um 18 Uhr und am Tag um 8 Uhr erinnert. Abschalten kann das jeder unter „Ich“.'),
      h('label', { class: 'feld' }, feldName('Notiz'), h('textarea', { name: 'note', rows: 3, maxlength: 1000 }, e?.note || '')),
    ].filter(Boolean), senden('Speichern'), async (f) => {
      await api(e ? 'PUT' : 'POST', e ? `events/${e.id}` : 'events', {
        title: f.title, category: Number(kategorie.value), birthDate: f.birthDate, yearUnknown: Boolean(f.yearUnknown), members: gruppe, note: f.note, private: privat.an(), hideOnBoard: privat.ausgeblendet(),
      });
      d.close();
      melde('Geburtstag gespeichert.');
      await lade('events');
    }),
    e && loeschKnopf('Geburtstag löschen', `Geburtstag von ${e.birthday.name} für alle löschen?`, `events/${e.id}`, 'events', () => d),
  ].filter(Boolean), undefined, 'h-geburtstag');
}

// Ein Knopf zum Aufklappen. "werte" nennt, was in den Feldern steht. Fehlt darin eine Pflichtangabe,
// klappt der Bereich beim Speichern von selbst auf, sonst bliebe der Knopf ohne Wirkung.
function mehrAngaben(inhalt, werte) {
  const titel = h('b', {});
  const text = h('small', {});
  const felder = h('div', { class: 'stapel', id: 'mehr-angaben' }, inhalt.flat().filter(Boolean));
  const stelle = (offen) => {
    felder.hidden = !offen;
    text.hidden = offen;
    titel.textContent = offen ? 'Weniger Angaben' : 'Mehr Angaben';
    const da = werte().filter(Boolean);
    text.textContent = !da.length ? 'Ort, Erinnerung, Notiz und mehr'
      : da.length === 1 && da[0].startsWith('Erinnerung') ? `${da[0]}. Dazu Ort, Notiz und mehr` : `Eingetragen: ${da.join(', ')}`;
    knopf.setAttribute('aria-expanded', String(offen));
  };
  const knopf = h('button', { class: 'liste mehrangaben', type: 'button', 'aria-controls': 'mehr-angaben', onclick: () => stelle(felder.hidden) }, h('span', { class: 'eintrag' }, titel, text), symbol('runter'));
  felder.addEventListener('invalid', () => { if (felder.hidden) stelle(true); }, true);
  stelle(false);
  return { knopf, felder, erneuere: () => stelle(!felder.hidden) };
}

function terminDialog(e, vorgabe = {}) {
  const serieVorher = Boolean(e?.repeat);
  let umfang = serieVorher ? 'one' : 'all';
  const naechste = (new Date().getHours() + 1) % 24;
  const stunde = (n) => `${String(n).padStart(2, '0')}:00`;
  // Nach 23 Uhr liegt die naechste volle Stunde schon im naechsten Tag.
  const startTag = e?.start || (naechste === 0 && zustand.tag === alsTag(new Date()) ? plusTage(zustand.tag, 1) : zustand.tag);

  const titel = feld('Titel', { name: 'title', required: true, maxlength: 120, autocomplete: 'off', autofocus: !e, value: e?.title || vorgabe.titel || '' });
  // Ein bestehender Termin laesst sich nicht in einen Geburtstag umwandeln.
  const kategorie = kategorieWahl(e?.category ?? vorgabe.kategorie ?? 0, zustand.categories.filter((k) => !e || !k.birthday), (id) => {
    if (zustand.categories.find((k) => k.id === id).birthday) zumGeburtstag();
    else stelleEin();
  });
  const zumGeburtstag = () => {
    const name = titel.querySelector('input').value;
    d.close();
    geburtstagDialog(null, { titel: name });
  };
  const ganztagZeile = schalterzeile({ name: 'allDay', checked: Boolean(e && !e.startTime), onchange: () => stelleEin() }, 'Ganztägig');
  const ganztag = ganztagZeile.querySelector('input');
  const start = h('input', { name: 'start', type: 'date', required: true, value: startTag });
  const startTime = h('input', { name: 'startTime', type: 'time', value: e ? e.startTime || '09:00' : stunde(naechste) });
  const end = h('input', { name: 'end', type: 'date', required: true, value: e?.end || startTag });
  const endTime = h('input', { name: 'endTime', type: 'time', value: e ? e.endTime || '' : naechste < 23 ? stunde(naechste + 1) : '23:59' });
  const startUhr = h('label', { class: 'feld' }, feldName('Uhrzeit'), startTime);
  const endUhr = h('label', { class: 'feld' }, feldName('Uhrzeit'), endTime);

  let gruppe = e ? [...e.members] : [zustand.me.id];
  const personenFeld = personenWahl('Für wen?', gruppe, (id, an) => { gruppe = an ? [...gruppe, id] : gruppe.filter((x) => x !== id); stelleEin(); });
  let abholer = e?.pickupMember ? String(e.pickupMember) : e?.pickupText ? 'text' : '';
  const abholWahl = h('select', { name: 'pickup', onchange: () => { abholer = abholWahl.value; stelleEin(); } },
    [['', 'Niemand'], ...zustand.members.map((m) => [String(m.id), m.name]), ['text', 'Andere Person …']].map(([wert, text]) => h('option', { value: wert, selected: wert === abholer }, text)));
  const abholName = feld('Name', { name: 'pickupText', maxlength: 40, autocomplete: 'off', placeholder: 'z. B. Oma', value: e?.pickupText || '' });
  const ort = feld('Ort', { name: 'place', maxlength: 120, autocomplete: 'off', value: e?.place || '' });
  const notiz = h('textarea', { name: 'note', rows: 3, maxlength: 1000 }, e?.note || '');
  const hinweis = h('p', { class: 'meldung', role: 'status' });
  const warnung = h('p', { class: 'meldung warnung', role: 'status' });

  const privat = privatWahl(e, () => stelleEin());
  const farbe = farbFeld({ bisher: e?.color ?? null, fest: [[null, 'Automatisch', 'Farbe der Person, bei mehreren die gemeinsame'], ['none', 'Keine Farbe']], bild: (w) => farbeVon({ members: gruppe, color: w }), zusatz: (f) => farbeGehoert(f, true) });
  const anhaenge = anhangFeld(e?.files || []);
  const wiederholung = wiederholungWahl(e?.repeat, () => start.value, () => stelleEin());
  const erinnerung = erinnerungWahl(e ? { remind: e.remind, repeat: e.repeat, due: e.start, seriesDue: e.start } : { remind: 'm60' }, () => stelleEin(),
    { standard: { mit: 'm60', ohne: 'd1-18:00' }, nullText: 'Zu Beginn' });
  const loeschen = (text, scope, frage) => h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
    if (!confirm(frage)) return;
    try { await api('DELETE', `events/${e.id}`, { scope, occurrence: e.start }); d.close(); melde('Gelöscht.'); } catch (err) { melde(err.message); }
    await lade('events');
  } }, text);
  const umfangFeld = serieVorher && h('fieldset', {}, h('legend', {}, 'Änderung gilt für'),
    h('div', { class: 'auswahl' }, waehle('radio', 'scope', [['one', 'Nur diesen Termin'], ['following', 'Diesen und alle folgenden'], ['all', 'Alle Termine']], (x) => x === umfang, (x) => { umfang = x; stelleEin(); })));

  const listen = listenFeld(e, { titel: () => (privat.an() ? '' : titel.querySelector('input').value.trim()), beiWahl: () => stelleEin() });

  function stelleEin() {
    const nurEiner = serieVorher && umfang === 'one';
    startUhr.hidden = endUhr.hidden = ganztag.checked;
    startTime.required = !ganztag.checked;
    startTime.disabled = endTime.disabled = ganztag.checked;
    end.min = start.value;
    abholName.hidden = abholer !== 'text';
    farbe.zeichne();
    anhaenge.hinweis(!(serieVorher || wiederholung.serie()) ? '' : nurEiner ? 'Änderungen gelten nur für diesen Termin.' : umfang === 'following' ? 'Gilt für diesen und alle folgenden Termine.' : 'Gilt für alle Termine der Serie.');
    wiederholung.stelleEin(nurEiner);
    const alle = [...new Set([...gruppe, ...(Number(abholer) ? [Number(abholer)] : [])])];
    erinnerung.stelleEin({ tag: start.value, zeit: ganztag.checked ? '' : startTime.value, serie: nurEiner ? '' : wiederholung.serie(), gruppe: alle });
    listen?.stelleEin({ serie: Boolean(wiederholung.serie()), nurEiner, folgende: serieVorher && umfang === 'following' });
    hinweis.textContent = zustand.me.role === 'child' && (!e || e.createdBy === zustand.me.id) ? 'Deine Eltern können deine Termine auch sehen.' : '';
    warnung.textContent = !gruppe.length ? 'Wähle aus, für wen der Termin ist.' : sichtWarnung(alle, privat.an(), 'Termin');
    mehr.erneuere();
  }

  // Was selten gebraucht wird, steckt hinter "Mehr Angaben". Die Zeile nennt, was dort schon eingetragen ist.
  // Die Warnung zur Erinnerung bleibt auch zugeklappt sichtbar.
  const [erinnerungFeld, erinnerungEigen, erinnerungHinweis, erinnerungWarnung] = erinnerung.felder;
  const mehr = mehrAngaben([
    h('label', { class: 'feld' }, feldName('Kategorie'), kategorie), ort, routeKnopf(ort.querySelector('input')), wetterAngabe(e),
    erinnerungFeld, erinnerungEigen, erinnerungHinweis, wiederholung.feld, wiederholung.mehr,
    h('label', { class: 'feld' }, feldName('Notiz'), notiz), anhaenge.feld,
    h('label', { class: 'feld' }, feldName('Wer holt ab?'), abholWahl), abholName, listen?.feld, privat.feld, farbe.feld,
  ], () => {
    const wahl = erinnerungFeld.querySelector('select');
    return [Number(kategorie.value) !== 0 && kategorieName(Number(kategorie.value)), ort.querySelector('input').value.trim() && 'Ort',
      wahl.value && `Erinnerung ${wahl.selectedOptions[0].textContent}`, wiederholung.serie() && 'Wiederholung', notiz.value.trim() && 'Notiz',
      anhaenge.feld.querySelector('.anhang') && 'Anhänge', abholer && 'Abholen', listen?.anzahl() > 0 && 'Listen',
      privat.an() && 'Privat', farbe.wert() && 'Farbe'];
  });

  // Verschiebt man den Beginn, wandert das Ende mit.
  const punkt = (t, u) => alsDatum(t).setHours(...(u || '00:00').split(':').map(Number));
  let vorher = punkt(start.value, startTime.value);
  const beginnGeaendert = () => {
    if (!start.value || (!ganztag.checked && !startTime.value)) return stelleEin();
    const neu = punkt(start.value, startTime.value);
    if (end.value) {
      const ende = new Date(punkt(end.value, endTime.value || startTime.value) + neu - vorher);
      end.value = alsTag(ende);
      if (endTime.value) endTime.value = `${String(ende.getHours()).padStart(2, '0')}:${String(ende.getMinutes()).padStart(2, '0')}`;
    }
    vorher = neu;
    stelleEin();
  };
  start.addEventListener('change', beginnGeaendert);
  startTime.addEventListener('change', beginnGeaendert);
  end.addEventListener('change', stelleEin);
  stelleEin();

  const d = dialog(e ? 'Termin bearbeiten' : 'Neuer Termin', [
    formular([
      umfangFeld, titel, !e && h('button', { class: 'knopf text geburtstag', type: 'button', onclick: zumGeburtstag }, 'Stattdessen Geburtstag eintragen'),
      personenFeld, hinweis, warnung, h('div', { class: 'karte zugang' }, ganztagZeile),
      h('div', { class: 'zwei' }, h('label', { class: 'feld' }, feldName('Beginn'), start), startUhr),
      h('div', { class: 'zwei' }, h('label', { class: 'feld' }, feldName('Ende'), end), endUhr),
      mehr.knopf, mehr.felder, erinnerungWarnung,
    ].filter(Boolean), senden('Speichern'), async (f) => {
      const files = await anhaenge.werte();
      const { id } = await api(e ? 'PUT' : 'POST', e ? `events/${e.id}` : 'events', {
        files, title: f.title, category: Number(f.category), start: f.start, startTime: ganztag.checked ? '' : f.startTime, end: f.end, endTime: ganztag.checked ? '' : f.endTime,
        members: gruppe, pickupMember: Number(abholer) || null, pickupText: abholer === 'text' ? f.pickupText : '', place: f.place, note: f.note, private: privat.an(), hideOnBoard: privat.ausgeblendet(), color: farbe.wert(),
        repeat: wiederholung.werte(), ...erinnerung.werte(), ...(e && { scope: umfang, occurrence: e.start }), ...(serieVorher && umfang !== 'all' && listen && { copyPacks: listen.kopien() }),
      });
      // Der Termin ist gespeichert. Klappen die Listen nicht, darf der Dialog ihn nicht ein zweites Mal anlegen.
      let problem = '';
      try { await listen?.speichere(id, serieVorher && id !== e.id); } catch (err) { problem = `Der Termin ist gespeichert, die Listen nicht: ${err.message}`; }
      d.close();
      // Ein Filter soll den gerade gespeicherten Termin nicht verstecken.
      if (zustand.nurKategorie !== Number(f.category)) zustand.nurKategorie = null;
      if (![...gruppe, Number(abholer)].includes(zustand.nurPerson)) zustand.nurPerson = null;
      zeigeTag(f.start);
      await Promise.all([lade('events'), ladeListen()]);
      if (problem) melde(problem);
    }),
    e && !serieVorher && loeschen('Termin löschen', 'all', `„${e.title}“ löschen?`),
    serieVorher && h('div', {},
      loeschen('Nur diesen Termin löschen', 'one', `„${e.title}“ nur am ${langerTag(e.start)} löschen?`),
      loeschen('Diesen und alle folgenden löschen', 'following', `„${e.title}“ ab ${langerTag(e.start)} löschen? Frühere Termine bleiben.`),
      loeschen('Alle Termine löschen', 'all', `„${e.title}“ mit allen Wiederholungen löschen, auch den vergangenen?`)),
  ].filter(Boolean), undefined, 'h-termin');
  d.addEventListener('close', anhaenge.raeumeAuf);
}
