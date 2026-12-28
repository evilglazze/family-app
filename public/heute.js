'use strict';
// Startseite "Heute": Begruessung, eigene Termine und Aufgaben, Vorschau auf morgen.

// Ostersonntag, dieselbe Formel wie in server/feiertage.js. Der Ostergruss soll auch erscheinen,
// wenn jemand Feiertage ausgeblendet hat.
function ostersonntag(j) {
  const a = j % 19; const b = Math.floor(j / 100); const c = j % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return `${j}-${String(Math.floor(f / 31)).padStart(2, '0')}-${String((f % 31) + 1).padStart(2, '0')}`;
}

const tageszeit = (jetzt) => { const s = jetzt.getHours(); return s < 5 || s >= 23 ? 'nacht' : s < 11 ? 'morgen' : s < 18 ? 'tag' : 'abend'; };
const GRUESSE = {
  morgen: ['Guten Morgen', ['Hab einen guten Start in den Tag.', 'Schön, dass du da bist.', 'Auf einen schönen Tag!']],
  tag: ['Guten Tag', ['Hier ist dein Überblick für heute.', 'Schön, dass du vorbeischaust.', 'Weiterhin einen guten Tag!']],
  abend: ['Guten Abend', ['Lass den Tag gemütlich ausklingen.', 'Schön, dass du noch vorbeischaust.', 'Einen schönen Abend dir!']],
  nacht: ['Hallo', ['Morgen ist auch noch ein Tag.', 'Schlaf nachher gut.']],
};
// Dieselben Anlaesse fuer alle zusammen, auf der Familientafel.
const FAMILIENSAETZE = {
  morgen: ['Habt einen guten Start in den Tag.', 'Schön, dass ihr da seid.', 'Auf einen schönen Tag!'],
  tag: ['Das steht heute bei euch an.', 'Schön, dass ihr vorbeischaut.', 'Habt noch einen guten Tag!'],
  abend: ['Lasst den Tag gemütlich ausklingen.', 'Schön, dass ihr zu Hause seid.', 'Einen schönen Abend euch allen!'],
  nacht: ['Morgen ist auch noch ein Tag.', 'Schlaft nachher gut.'],
};
const aufzaehlung = (namen) => (namen.length < 2 ? namen.join('') : `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`);
function familienGruss(familie, jetzt, geburtstagskinder) {
  const tag = alsTag(jetzt);
  const ostern = ostersonntag(jetzt.getFullYear());
  const wer = familie ? `, Familie ${familie}` : '';
  if (geburtstagskinder.length) return [`Alles Gute zum Geburtstag, ${aufzaehlung(geburtstagskinder)}!`, 'Heute wird gefeiert.'];
  if (tag === ostern || tag === plusTage(ostern, 1)) return [`Frohe Ostern${wer}!`, 'Viel Spaß beim Eiersuchen.'];
  if (/-12-2[456]$/.test(tag)) return [`Frohe Weihnachten${wer}!`, 'Genießt die Zeit miteinander.'];
  const zeit = tageszeit(jetzt);
  return [`${GRUESSE[zeit][0]}${wer}`, FAMILIENSAETZE[zeit][jetzt.getDate() % FAMILIENSAETZE[zeit].length]];
}

// Eigener Geburtstag geht vor, dann Ostern und Weihnachten. Der Satz bleibt den Tag ueber gleich.
function begruessung(name, jetzt, hatGeburtstag) {
  const tag = alsTag(jetzt);
  const ostern = ostersonntag(jetzt.getFullYear());
  if (hatGeburtstag) return [`Alles Gute zum Geburtstag, ${name}!`, 'Lass dich heute feiern.'];
  if (tag === ostern || tag === plusTage(ostern, 1)) return [`Frohe Ostern, ${name}!`, 'Viel Spaß beim Eiersuchen.'];
  if (/-12-2[456]$/.test(tag)) return [`Frohe Weihnachten, ${name}!`, 'Genieß die Zeit mit deinen Lieben.'];
  const [gruss, saetze] = GRUESSE[tageszeit(jetzt)];
  return [`${gruss}, ${name}`, saetze[jetzt.getDate() % saetze.length]];
}

function wechsleZu(ansicht, tag) {
  zustand.ueberMehr = zustand.ansicht === 'mehr';
  zustand.ansicht = ansicht;
  if (tag) Object.assign(zustand, { tag, monat: monatVon(tag), alsListe: false, alsPlan: false, nurPerson: null, nurKategorie: null });
  zeige();
  scrollTo(0, 0);
}

// Von "Heute" zur Aufgabe in ihrer Liste. "Meine" zeigt nur Zugeteiltes, alles andere steht unter "Alle".
function zeigeAufgabe(t) {
  zustand.filter = t.assignees.includes(zustand.me.id) ? 'meine' : 'alle';
  wechsleZu('todos');
  const zeile = document.getElementById(`todo-${t.id}-${t.repeat ? t.due : ''}`)?.closest('li');
  if (!zeile) return;
  zeile.scrollIntoView({ block: 'center' });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) zeile.animate([{ backgroundColor: 'var(--primary-soft)' }, { backgroundColor: 'transparent' }], { duration: 1600, easing: 'ease-in' });
}

function ansichtHeute() {
  const titel = h('h1', {});
  const spruch = h('p', { class: 'leise spruch' });
  const wetterstand = wetterKarte();
  const inhalt = h('div', { class: 'stapel spalten' });
  // Ohne Filter des Kalenders und ohne Termine, bei denen man nicht eingetragen ist.
  const termine = (tag) => zustand.events.filter((e) => e.start <= tag && e.end >= tag && !e.readAlong);
  const fuerMich = (t) => !t.assignees.length || t.assignees.includes(zustand.me.id);

  zustand.neuZeichnen = () => {
    wetterstand.lade();
    const jetzt = new Date();
    const heute = alsTag(jetzt);
    const morgen = plusTage(heute, 1);
    const bereit = zustand.eventsVon === kalenderZeitraum().join(' ');
    const am = bereit ? termine(heute) : [];
    const [gruss, text] = begruessung(zustand.me.name, jetzt, am.some((e) => e.birthday?.member === zustand.me.id));
    titel.textContent = gruss;
    spruch.textContent = `${langerTag(heute)}. ${text}`;

    const aufgaben = zustand.todos.filter(fuerMich);
    const faellig = aufgaben.filter((t) => !t.done && istUeberfaellig(t));
    // Heute Abgehaktes bleibt stehen, wie in der Ansicht Aufgaben.
    const dran = aufgaben.filter((t) => (t.done ? alsTag(new Date(t.doneAt)) === heute : t.due === heute && !istUeberfaellig(t)));
    const infos = bereit ? tagesInfo(feiertagAm(heute), ferienAm(heute), heute).filter(Boolean) : [];
    const schule = schuleHeute(heute);
    const naechste = [
      ...schuleMorgen(morgen),
      ...(bereit ? termine(morgen).map((e) => ({ id: `t${e.id}`, wann: zeitraum(e, morgen)[0], titel: e.title, ziel: () => terminAnsicht(e, morgen) })) : []),
      ...aufgaben.filter((t) => !t.done && t.due === morgen).map((t) => ({ id: `a${t.id}`, wann: t.dueTime || 'Aufgabe', titel: t.title, ziel: () => zeigeAufgabe(t) })),
    ];
    const ueberfaellig = abschnitt('Überfällig', faellig.map((t) => todoZeile(t, 'ueberfaellig', () => zeigeAufgabe(t))), 'ueberfaellig');
    const kalender = (am.length > 0 || infos.length > 0) && h('section', { class: 'gruppe' }, h('h2', {}, am.length ? 'Termine' : 'Kalender'), infos, am.map((e) => terminKarte(e, heute)));
    const heuteDran = abschnitt('Aufgaben', dran.map((t) => todoZeile(t, 'heute', () => zeigeAufgabe(t))));
    const hinweis = !bereit ? laedt()
        : !am.length && !schule && !faellig.length && !dran.some((t) => !t.done) && h('p', { class: 'leise' }, dran.length ? 'Alles geschafft für heute.' : 'Heute steht nichts an. Genieß die freie Zeit!');
    const vorschau = naechste.length > 0 && h('section', { class: 'gruppe' }, h('h2', {}, 'Morgen'), h('ul', { class: 'zeilen' }, naechste.map((n) => h('li', {},
        h('button', { class: 'liste vorschauzeile', type: 'button', id: `morgen-${n.id}`, onclick: n.ziel }, h('span', { class: 'zeit' }, n.wann), h('span', { class: 'eintrag' }, h('b', {}, n.titel), n.zusatz && h('small', {}, n.zusatz)), symbol('rechts'))))));
    if (!desktop.matches) return ersetze(inhalt, codeHinweis(), ueberfaellig, schule, kalender, heuteDran, hinweis, vorschau, pinnwandHeute(), infosHeute());
    const spalte = (...teile) => h('div', { class: 'stapel' }, teile);
    ersetze(inhalt, spalte(codeHinweis(), schule, kalender, hinweis || (!am.length && h('p', { class: 'leise' }, 'Heute stehen keine Termine an.'))),
      spalte(ueberfaellig, heuteDran, !ueberfaellig && !heuteDran && !hinweis && h('p', { class: 'leise' }, 'Für heute sind keine Aufgaben offen.'), vorschau, pinnwandHeute(), infosHeute()));
  };
  zustand.neuZeichnen();
  lade('events');
  lade('timetable');
  return [h('header', { class: 'kopf' }, titel, h('div', { class: 'kopfrechts nurschmal' }, h('button', { class: 'ichknopf', type: 'button', id: 'zur-suche', 'aria-label': 'Suchen', onclick: oeffneSuche }, symbol('suche')), h('button', { class: 'ichknopf plus', type: 'button', id: 'heute-neu', 'aria-label': 'Neu eintragen', onclick: neuDialog }, symbol('plus')))),
  mitHilfe(spruch, 'h-heute'), wetterstand.el, inhalt];
}
