'use strict';
// Zurueck-Taste und Zurueck-Geste: schliessen erst das oberste Fenster, dann die Unterseite, dann geht es zu "Heute".
// Erst danach verlaesst man die App. Dafuer steht im Verlauf je offener Ebene ein Eintrag, die Adresse bleibt gleich.
// Dazu die Rueckfrage, bevor ein Formular mit neuen Eingaben zugeht.

const verlauf = { pos: 0, rollen: [], unterwegs: false, uhr: null, notbremse: null };
const offeneDialoge = () => [...document.querySelectorAll('dialog[open]')];

// Je Ebene ein Schritt zurueck, die oberste zuletzt. Am Desktop stehen Uebersicht und Teil nebeneinander, dort zaehlt der Teil nicht.
function seitenEbenen() {
  if (typeof tafel !== 'undefined' && tafel.zeichne) return tafel.monat || tafel.plan || tafel.kontakte || tafel.aufgaben ? [() => zeigeTafelMonat(null)] : [];
  if (!zustand.me) return [];
  const e = [];
  const schmal = !desktop.matches;
  if (zustand.ansicht !== 'heute') e.push(() => wechsleZu('heute'));
  if (kamUeberMehr()) e.push(() => wechsleZu('mehr'));
  if (zustand.ansicht === 'einkauf' && schmal) {
    if (zustand.einkaufArt === 'packen' && zustand.packId) e.push(() => oeffnePack(null));
    if (zustand.einkaufArt !== 'packen' && zustand.listeId) e.push(() => oeffneListe(null));
  }
  if (zustand.ansicht === 'safe' && tresor.docId && schmal) e.push(() => oeffneDokument(null));
  if (zustand.ansicht === 'verwaltung') {
    if (zustand.bereich && schmal) e.push(() => oeffneBereich(null));
    if (zustand.bereich === 'stundenplaene' && zustand.planId) e.push(() => oeffneBearbeiten(null));
  }
  return e;
}
const tiefe = () => seitenEbenen().length + offeneDialoge().length;

// Vor dem Wechsel aufrufen, solange noch die alte Seite zu sehen ist: Das iPhone macht bei "pushState" ein Bild von ihr
// und zeigt es waehrend der Zurueck-Geste. "mehr" zaehlt ein Fenster mit, das gleich aufgeht.
function merkeWechsel(mehr = 0) {
  gleicheVerlaufAn();
  if (!verlauf.unterwegs) lege(tiefe() + mehr);
}
function lege(soll) {
  while (verlauf.pos < soll) { verlauf.rollen[verlauf.pos] = scrollY; history.pushState({ tiefe: ++verlauf.pos }, ''); }
}
// Kurz warten: Oft schliesst ein Fenster und das naechste oeffnet sich im selben Moment.
function gleicheVerlaufAn() { clearTimeout(verlauf.uhr); verlauf.uhr = setTimeout(richteVerlauf, 60); }
function richteVerlauf() {
  if (verlauf.unterwegs) return;
  const soll = tiefe();
  lege(soll);
  if (verlauf.pos > soll) {
    verlauf.unterwegs = true;
    // Meldet sich der Browser nicht, darf es trotzdem weitergehen.
    verlauf.notbremse = setTimeout(() => { verlauf.unterwegs = false; verlauf.pos = history.state?.tiefe ?? 0; }, 1000);
    history.go(soll - verlauf.pos);
  }
}
// Schliesst die oberste Ebene. Fenster duerfen das ablehnen, zum Beispiel waehrend etwas hochlaedt.
function schliesseOberste() {
  const d = offeneDialoge().at(-1);
  if (!d) return seitenEbenen().at(-1)?.();
  if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close();
}
addEventListener('popstate', (e) => {
  const selbst = verlauf.unterwegs;
  clearTimeout(verlauf.notbremse);
  verlauf.unterwegs = false;
  verlauf.pos = e.state?.tiefe ?? 0;
  // "Vorwaerts" gibt es hier nicht, das naechste Angleichen fuehrt wieder zurueck.
  if (!selbst) {
    const seiten = seitenEbenen().length;
    for (let n = tiefe() - verlauf.pos; n > 0; n--) {
      const vorher = tiefe();
      schliesseOberste();
      if (tiefe() >= vorher) break;
    }
    // Dorthin zurueck, wo man war, sonst springt die Seite nach der Geste.
    if (seitenEbenen().length < seiten) scrollTo(0, verlauf.rollen[verlauf.pos] ?? 0);
  }
  gleicheVerlaufAn();
});
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
verlauf.pos = history.state?.tiefe ?? 0;
// Fenster haengen alle direkt am Dokument.
new MutationObserver(gleicheVerlaufAn).observe(document.body, { childList: true });

// ---------- Ungespeicherte Eingaben ----------
// Passwoerter, Suche und Dateiauswahl zaehlen nicht, dafuer lohnt keine Rueckfrage.
const eingabenVon = (d) => JSON.stringify([[...d.querySelectorAll('form :is(input, select, textarea)')].filter((x) => !['password', 'search', 'file'].includes(x.type))
  .map((x) => [x.name, x.type, ['checkbox', 'radio'].includes(x.type) ? x.checked : x.value]), [...d.querySelectorAll('.anhang')].map((x) => x.textContent), [...d.querySelectorAll('.reihenfolge li')].map((x) => x.textContent)]);
// Verglichen wird mit dem Stand vor der ersten Beruehrung, denn manches Feld fuellt sich erst nach dem Oeffnen.
// Chrome auf Android schliesst ein Fenster nach mehrfachem Zurueck auch ohne zu fragen ("cancel" laesst sich dann nicht verhindern).
// Hat nicht die App selbst geschlossen und steht noch etwas darin, geht es deshalb wieder auf.
const bleibtOffen = (d) => Boolean(d.wiederAuf?.());
function bewacheEingaben(d) {
  let anfang = null;
  let selbst = false;
  let offeneFrage = null;
  const schliesse = d.close.bind(d);
  d.close = (...x) => { selbst = true; schliesse(...x); };
  for (const art of ['pointerdown', 'keydown', 'beforeinput', 'change']) d.addEventListener(art, () => { anfang ??= eingabenVon(d); }, { capture: true });
  const geaendert = () => anfang !== null && Boolean(d.querySelector('form')) && eingabenVon(d) !== anfang;
  d.wiederAuf = () => {
    if (selbst || !geaendert()) return false;
    offeneFrage?.close();
    d.showModal();
    frage();
    return true;
  };
  const frage = () => {
    const f = offeneFrage = dialog('Eingaben verwerfen?', [h('p', {}, 'Was du hier geändert hast, ist noch nicht gespeichert.'),
      h('button', { class: 'knopf haupt breit', type: 'button', autofocus: true, onclick: () => f.close() }, 'Weiter bearbeiten'),
      h('button', { class: 'knopf gefahr breit', type: 'button', onclick: () => { f.close(); d.close(); } }, 'Verwerfen')], 'Schließen');
  };
  d.addEventListener('cancel', (e) => { if (e.target === d && !e.defaultPrevented && geaendert()) { e.preventDefault(); frage(); } });
  return () => { if (geaendert()) frage(); else d.close(); };
}
