'use strict';
// Startseite "Heute": Begruessung, eigene Termine und Aufgaben, Vorschau auf morgen.

function wechsleZu(ansicht, tag) {
  zustand.ueberMehr = zustand.ansicht === 'mehr';
  zustand.ansicht = ansicht;
  if (tag) Object.assign(zustand, { tag, monat: monatVon(tag), alsListe: false, alsPlan: false, alsWoche: null, nurPerson: null, nurKategorie: null });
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
    const kinder = am.filter((e) => e.birthday?.member && e.start === heute).map((e) => e.birthday.member);
    const eigene = (tag) => Boolean(zustand.school && schultag(zustand.me.id, tag)?.lessons.some((s) => s.change?.kind !== 'cancelled'));
    const offen = zustand.todos.filter((t) => fuerMich(t) && !t.done && t.due && t.due <= heute);
    const [gruss, text] = begruesse(zustand.me.name, lageVon({ jetzt, geburtstag: kinder.includes(zustand.me.id) ? [zustand.me.name] : [], andere: personen(kinder.filter((id) => id !== zustand.me.id)).map((m) => m.name),
      feiertag: bereit ? feiertagAm(heute)?.name : null, ferien: (tag) => (bereit ? ferienAm(tag) : null), schule: eigene, schueler: Boolean(zustand.school?.members.includes(zustand.me.id)),
      termine: bereit ? am.filter((e) => !e.birthday).length : null, aufgaben: offen.length, wetter: wetterHeute() }));
    titel.textContent = gruss;
    // Der Spruch richtet sich nach dem Tag. Solange die Termine noch laden, steht nur das Datum da.
    spruch.textContent = bereit || offline.an ? `${langerTag(heute)}. ${text}` : `${langerTag(heute)}.`;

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
