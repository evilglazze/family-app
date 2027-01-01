'use strict';
// Wetter auf "Heute", Schalter fuer den Standort unter "Ich", Heimatort in der Verwaltung.

const WETTER_FRISCH_MS = 15 * 60 * 1000;
const NOCHMAL_MS = 2 * 60 * 1000;
const STANDORT_MS = 30 * 60 * 1000;
const wetter = { daten: null, naechster: 0, laeuft: false, punkt: null, punktZeit: 0, ohneStandort: false, zeichne: () => {} };

// Gilt fuer das Geraet, weil auch die Erlaubnis des Systems am Geraet haengt.
let standortAn = false;
try { standortAn = localStorage.getItem('standort') === '1'; } catch { /* dann bis zum Schliessen */ }
function merkeStandort(an) {
  standortAn = an;
  Object.assign(wetter, { daten: null, naechster: 0, punkt: null, punktZeit: 0, ohneStandort: false });
  try { localStorage.setItem('standort', an ? '1' : '0'); } catch { /* siehe oben */ }
}
// Schon auf dem Geraet auf rund einen Kilometer gerundet.
const holeStandort = () => new Promise((ok, nein) => {
  if (!navigator.geolocation) return nein(new Error('fehlt'));
  // Manche iPhones antworten nie, daher eine eigene Frist.
  const frist = setTimeout(() => nein(new Error('Zeit')), 20000);
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => { clearTimeout(frist); ok({ lat: Math.round(c.latitude * 100) / 100, lon: Math.round(c.longitude * 100) / 100 }); },
    (err) => { clearTimeout(frist); nein(err); }, { maximumAge: STANDORT_MS, timeout: 15000 });
});

const WETTERLAGEN = [
  [0, 'Klar', 'sonne'], [1, 'Meist klar', 'sonne'], [2, 'Teils bewölkt', 'heiter'], [3, 'Bedeckt', 'wolke'], [48, 'Nebel', 'nebel'], [55, 'Nieselregen', 'regen'], [57, 'Gefrierender Niesel', 'regen'],
  [61, 'Leichter Regen', 'regen'], [63, 'Regen', 'regen'], [65, 'Starker Regen', 'regen'], [67, 'Gefrierender Regen', 'regen'], [71, 'Leichter Schneefall', 'schnee'], [73, 'Schneefall', 'schnee'], [77, 'Starker Schneefall', 'schnee'],
  [80, 'Leichte Schauer', 'regen'], [81, 'Schauer', 'regen'], [82, 'Kräftige Schauer', 'regen'], [86, 'Schneeschauer', 'schnee'], [99, 'Gewitter', 'gewitter'],
];
function wetterlage(code, tags) {
  const [, text, bild] = WETTERLAGEN.find(([bis]) => code <= bis) || WETTERLAGEN.at(-1);
  if (tags) return [code === 0 ? 'Sonnig' : code === 1 ? 'Meist sonnig' : text, bild];
  return [text, bild === 'sonne' ? 'mond' : bild === 'heiter' ? 'wolke' : bild];
}
const grad = (t) => `${String(Math.round(t) || 0).replace('-', '−')}°`;

const wetterGilt = (d) => (d?.weather && Date.now() - d.weather.at < 3 * 3600 * 1000 && alsTag(new Date(d.weather.at)) === alsTag(new Date()) ? d.weather : null);
const wetterHeute = () => wetterGilt(wetter.daten);
function oeffneWetter() {
  if (offline.an) return melde('Die Vorhersage lässt sich nur mit Verbindung öffnen.');
  const d = wetter.daten;
  const punkt = standortAn && !d.place ? wetter.punkt : null;
  wetterFenster(d.place ? `Wetter in ${d.place}` : 'Wetter an deinem Standort', wetterHeute(), () => (punkt ? api('POST', 'weather/forecast', punkt) : api('GET', 'weather/forecast')), d.alerts);
}

function wetterKarte() {
  const el = h('section', { class: 'wetter', 'aria-label': 'Wetter' });
  // Die ganze Karte oeffnet die Vorhersage, nur der Link zur Quelle nicht.
  el.addEventListener('click', (e) => { if ((wetterHeute() || geltendeWarnungen(wetter.daten?.alerts).length) && !e.target.closest('a')) oeffneWetter(); });
  let zuletzt;
  function zeichne() {
    const d = wetter.daten;
    const w = wetterHeute();
    // Nur bei Aenderung austauschen, sonst liest ein Vorleseprogramm es immer wieder vor.
    const fehlt = Boolean(d?.unset);
    const zeichen = warnZeichen(d?.alerts);
    const stand = JSON.stringify([w, zeichen && zeichen.outerHTML, fehlt, d?.place, wetter.ohneStandort, wetter.laeuft && !w]);
    if (stand === zuletzt) return;
    zuletzt = stand;
    el.classList.toggle('offen', Boolean(w || zeichen));
    // Noch kein Heimatort: Nur wer ihn waehlen darf, bekommt den Hinweis.
    const darf = fehlt && !w && zustand.me.role === 'admin' && !offline.an;
    el.hidden = fehlt && !w && !darf;
    el.classList.toggle('ohne', !w && !wetter.laeuft && !darf && !zeichen);
    if (darf) return ersetze(el, h('span', { class: 'eintrag' }, h('b', {}, 'Wetter für zu Hause'), h('small', {}, 'Dafür fehlt noch euer Heimatort.')),
      h('button', { class: 'knopf', type: 'button', id: 'heimatort', onclick: () => { zustand.bereich = 'wetter'; wechsleZu('verwaltung'); } }, 'Wählen'));
    const mehr = () => h('button', { class: 'mehr', type: 'button', id: 'wetter-mehr', 'aria-label': 'Vorhersage ansehen' }, symbol('rechts'));
    if (!w && zeichen) return ersetze(el, h('span', { class: 'eintrag' }, h('b', {}, `Wetterwarnung für ${d.alerts.place}`)), zeichen, mehr());
    if (!w) return ersetze(el, h('p', { class: 'leise' }, wetter.laeuft ? 'Wetter wird geladen …' : 'Das Wetter ist gerade nicht verfügbar.'));
    const [text, bild] = wetterlage(w.code, w.day);
    ersetze(el, symbol(bild), h('b', { class: 'grad' }, grad(w.temp)), h('span', { class: 'eintrag' },
      h('b', {}, d.place ? `${text} in ${d.place}` : `${text} an deinem Standort`),
      h('small', { class: 'werte' }, satz([`${grad(w.min)} bis ${grad(w.max)}`, w.rain !== null && `${desktop.matches ? 'Niederschlag' : bild === 'schnee' ? 'Schnee' : 'Regen'} ${Math.round(w.rain)} %`])),
      h('small', { class: 'quelle' }, wetter.ohneStandort && 'Standort nicht verfügbar. ', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, h('span', { class: 'nurbreittext' }, 'Daten: '), 'Open-Meteo'))), zeichen, mehr());
  }
  // Die Antwort zeichnet die Karte, die dann gerade zu sehen ist.
  wetter.zeichne = zeichne;
  async function ladeWetter() {
    zeichne();
    if (wetter.laeuft || offline.an || Date.now() < wetter.naechster) return;
    wetter.laeuft = true;
    zeichne();
    const wer = zustand.me.id;
    const mitStandort = standortAn;
    try {
      // Den Standort hoechstens alle 30 Minuten erfragen, auch nach einer Ablehnung.
      if (mitStandort && Date.now() - wetter.punktZeit > STANDORT_MS) {
        wetter.punktZeit = Date.now();
        try { wetter.punkt = await holeStandort(); wetter.ohneStandort = false; } catch { wetter.punkt = null; wetter.ohneStandort = true; }
      }
      const antwort = await (mitStandort && wetter.punkt ? api('POST', 'weather', wetter.punkt, {}, offline.frist) : api('GET', 'weather'));
      if (zustand.me?.id !== wer) return;
      if (mitStandort !== standortAn) return; // inzwischen umgeschaltet
      if (antwort.weather || antwort.unset) wetter.daten = antwort;
      else if (antwort.alerts) wetter.daten = { place: antwort.place, weather: null, ...wetter.daten, alerts: antwort.alerts };
      wetter.naechster = Date.now() + (antwort.weather && !antwort.alerts?.failed ? WETTER_FRISCH_MS : NOCHMAL_MS);
    } catch { wetter.naechster = Date.now() + NOCHMAL_MS; } finally { wetter.laeuft = false; }
    wetter.zeichne();
    // Der Begruessungsspruch kann vom Wetter abhaengen.
    if (zustand.ansicht === 'heute' && zustand.me) zustand.neuZeichnen();
  }
  return { el, lade: ladeWetter };
}

// ---------- Vorhersage an Terminen ----------
// Kommt getrennt von den Terminen, damit der Kalender nie auf das Wetter wartet.
const terminWetter = { daten: new Map(), stand: '', naechster: 0, laeuft: false };
const wetterZu = (e) => { const w = terminWetter.daten.get(`${e.id} ${e.start}`); return w && w.for === e.place ? w : null; };
async function ladeTerminWetter() {
  const heute = alsTag(new Date());
  const bis = plusTage(heute, 7);
  const stand = JSON.stringify([heute, zustand.events.filter((e) => e.place && e.start <= bis && e.end >= heute).map((e) => [e.id, e.start, e.startTime, e.end, e.endTime, e.place])]);
  if (offline.an || terminWetter.laeuft || stand === `["${heute}",[]]` || (stand === terminWetter.stand && Date.now() < terminWetter.naechster)) return;
  terminWetter.laeuft = true;
  const wer = zustand.me.id;
  let nochmal = false;
  try {
    const { events } = await api('GET', 'weather/events', undefined, {}, 40000);
    if (zustand.me?.id !== wer) return;
    const neu = new Map(events.map((w) => [`${w.id} ${w.start}`, w]));
    const anders = JSON.stringify([...neu]) !== JSON.stringify([...terminWetter.daten]);
    Object.assign(terminWetter, { daten: neu, stand, naechster: Date.now() + WETTER_FRISCH_MS });
    nochmal = true;
    if (anders && ['heute', 'kalender'].includes(zustand.ansicht)) zustand.neuZeichnen();
  } catch { Object.assign(terminWetter, { stand, naechster: Date.now() + NOCHMAL_MS }); } finally { terminWetter.laeuft = false; }
  // Hat sich waehrenddessen ein Termin geaendert, gleich noch einmal.
  if (nochmal) ladeTerminWetter();
}
const wetterWerte = (d) => satz([Math.round(d.min) === Math.round(d.max) ? grad(d.min) : `${grad(d.min)} bis ${grad(d.max)}`, d.rain !== null && `Niederschlag ${Math.round(d.rain)} %`]);
// Kurze Zeile auf der Terminkarte.
function wetterZeile(e, tag) {
  const d = wetterZu(e)?.days.find((x) => x.date === tag);
  if (!d) return null;
  const [text, bild] = wetterlage(d.code, d.day);
  return h('small', { class: 'wetterzeile' }, symbol(bild), h('span', {}, `Vorhersage: ${text}, ${wetterWerte(d)}`));
}
// Ausfuehrlich im geoeffneten Termin, mit dem erkannten Ort.
function wetterAngabe(e) {
  const w = e && wetterZu(e);
  if (!w) return null;
  // Der Zeitraum steht dabei, damit klar ist, dass es nicht das Wetter von jetzt ist.
  const uhr = e.start === e.end && e.startTime ? `, ${e.endTime && e.endTime !== e.startTime ? `${e.startTime} bis ${e.endTime}` : `ab ${e.startTime}`}` : '';
  const tage = w.days.map((d) => h('span', { class: 'wetterzeile' }, symbol(wetterlage(d.code, d.day)[1]),
    h('span', {}, `${langerTag(d.date)}${uhr}: ${wetterlage(d.code, d.day)[0]}, ${wetterWerte(d)}`)));
  return h('div', { class: 'terminwetter' }, h('p', { class: 'name' }, `Vorhersage für ${w.place}`), tage,
    h('small', {}, h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Daten: Open-Meteo')));
}

function bereichWetter() {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  return h('section', { class: 'gruppe' }, mitHilfe(h('h2', {}, 'Wetter'), 'h-wetter'), h('div', { class: 'karte zugang' }, schalterzeile({ checked: standortAn, onchange: async (e) => {
    const schalter = e.target;
    fehler.textContent = '';
    if (!schalter.checked) return merkeStandort(false);
    schalter.disabled = true;
    try {
      const punkt = await holeStandort();
      merkeStandort(true);
      Object.assign(wetter, { punkt, punktZeit: Date.now() });
    } catch (err) {
      schalter.checked = false;
      fehler.textContent = err.code === 1 ? 'Der Zugriff auf den Standort ist nicht erlaubt. Du kannst ihn in den Einstellungen deines Geräts freigeben.' : 'Der Standort ließ sich nicht bestimmen. Bitte noch einmal versuchen.';
    }
    schalter.disabled = false;
  } }, 'Wetter am aktuellen Standort', 'Sonst gilt der Heimatort. Nur auf diesem Gerät, der Standort wird gerundet und nicht gespeichert.')), fehler);
}

// ---------- Verwaltung ----------
function ansichtWetter() {
  const stand = h('p', {});
  const treffer = h('div', { class: 'stapel' });
  const name = h('input', { name: 'ort', required: true, minlength: 2, maxlength: 80, autocomplete: 'off', placeholder: 'z. B. Köln' });
  const schalter = schalterzeile({ onchange: async (e) => {
    try { await api('PUT', 'weather/alerts', { on: e.target.checked }); wetter.naechster = 0; await lade('settings'); } catch (err) { e.target.checked = !e.target.checked; melde(err.message); }
  } }, 'Amtliche Warnungen zeigen', 'Ein Ausrufezeichen am Wetter auf „Heute“ und auf der Familientafel. Nur für Orte in Deutschland.');
  zustand.neuZeichnen = () => { const o = zustand.settings?.weatherPlace; schalter.querySelector('input').checked = Boolean(zustand.settings?.weatherAlerts); stand.textContent = o ? `Heimatort: ${o.name}` : zustand.settings ? 'Noch kein Heimatort gewählt. Suche ihn hier, dann erscheint das Wetter auf „Heute“.' : ''; };
  zustand.neuZeichnen();
  lade('settings');
  return [zurVerwaltung(), kopf('Wetter', null, 'h-heimatort'), stand,
    h('p', { class: 'leise' }, 'Auf „Heute“ sehen alle das Wetter am Heimatort. Wer möchte, schaltet unter „Ich“ auf den aktuellen Standort um.'),
    formular([h('label', { class: 'feld' }, feldName('Ort suchen'), name, h('small', {}, 'Ortsname, keine Postleitzahl'))], senden('Ort suchen'), async () => {
      const { places } = await api('POST', 'weather/search', { name: name.value });
      ersetze(treffer, places.length ? h('ul', { class: 'zeilen' }, places.map((o) => h('li', {}, h('button', { class: 'liste', type: 'button', onclick: async () => {
        try {
          await api('PUT', 'weather/place', { name: o.name, lat: o.lat, lon: o.lon });
          wetter.naechster = 0;
          treffer.replaceChildren();
          name.value = '';
          melde(`Heimatort ist jetzt ${o.name}.`);
          await lade('settings');
        } catch (err) { melde(err.message); }
      } }, h('span', { class: 'eintrag' }, h('b', {}, o.name), h('small', {}, o.region)))))) : h('p', { class: 'leise' }, 'Keinen passenden Ort gefunden.'));
    }), treffer, h('div', { class: 'karte zugang' }, schalter),
    h('p', { class: 'leise' }, 'Daten: ', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Open-Meteo'), ', Lizenz ',
      h('a', { href: 'https://creativecommons.org/licenses/by/4.0/deed.de', target: '_blank', rel: 'noopener' }, 'CC BY 4.0'), '. Ortsnamen: GeoNames. Warnungen: ', DWD(), ' über Bright Sky.')];
}
