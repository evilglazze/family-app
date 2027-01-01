'use strict';
// Amtliche Wetterwarnungen: Ausrufezeichen an der Wetterkarte, Einzelheiten im Fenster mit der Vorhersage.

const WARNSTUFEN = ['', 'Wetterwarnung', 'Warnung vor markantem Wetter', 'Unwetterwarnung', 'Warnung vor extremem Unwetter'];
// Aelter als zwei Stunden ist kein verlaesslicher Stand mehr.
const WARNUNG_ALT_MS = 2 * 3600 * 1000;
const warnungVeraltet = (a) => Boolean(a && !a.failed && Date.now() - a.at > WARNUNG_ALT_MS);
const geltendeWarnungen = (a) => (!a || a.failed || warnungVeraltet(a) ? [] : a.list.filter((w) => w.until === null || w.until > Date.now()));

const warnPunkt = (stufe) => h('span', { class: `warnpunkt stufe${stufe}`, 'aria-hidden': 'true' }, '!');
function warnZeichen(a) {
  const liste = geltendeWarnungen(a);
  return liste.length > 0 && h('span', { class: 'warnzeichen', role: 'img', 'aria-label': `Wetterwarnung: ${liste.map((w) => w.title).join(', ')}` }, warnPunkt(Math.max(...liste.map((w) => w.level))));
}

function warnZeit(w) {
  const heute = alsTag(new Date());
  const um = (ms) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`;
  const tag = (ms) => { const t = alsTag(new Date(ms)); return t === heute ? 'heute' : t === plusTage(heute, 1) ? 'morgen' : tagKurz(t); };
  const gross = (t) => t[0].toUpperCase() + t.slice(1);
  const laeuft = w.from <= Date.now();
  if (w.until === null) return laeuft ? 'Gilt bis auf Weiteres' : `Ab ${tag(w.from)} ${um(w.from)} Uhr`;
  if (laeuft) return `Gilt bis ${tag(w.until)} ${um(w.until)} Uhr`;
  return `${gross(tag(w.from))} ${um(w.from)} bis ${tag(w.from) === tag(w.until) ? '' : `${tag(w.until)} `}${um(w.until)} Uhr`;
}

// Oben im Fenster. Ohne Warnung bleibt es bei einer leisen Zeile unten, siehe warnStand().
function warnBereich(a) {
  const liste = geltendeWarnungen(a);
  if (a && (a.failed || warnungVeraltet(a))) return h('p', { class: 'leise' }, 'Warnungen sind gerade nicht abrufbar.');
  return liste.length > 0 && h('section', { class: 'warnungen', 'aria-label': `Wetterwarnungen für ${a.place}` }, liste.map((w, i) => h('details', { open: i === 0 },
    h('summary', {}, warnPunkt(w.level), h('span', { class: 'eintrag' }, h('b', {}, w.title), h('small', {}, warnZeit(w))), symbol('rechts')),
    h('div', { class: 'warntext' }, h('p', {}, h('b', {}, `${WARNSTUFEN[w.level]} für ${a.place}, Stufe ${w.level} von 4`)), w.text && h('p', {}, w.text), w.advice && h('p', {}, w.advice)))));
}
const DWD = () => h('a', { href: 'https://www.dwd.de/', target: '_blank', rel: 'noopener' }, 'Deutscher Wetterdienst');
function warnStand(a) {
  if (!a || a.failed || warnungVeraltet(a)) return null;
  if (a.outside) return h('small', { class: 'leise' }, `Für ${a.place} gibt es hier keine amtlichen Warnungen.`);
  const uhr = new Date(a.at);
  return h('small', { class: 'leise' }, !geltendeWarnungen(a).length && `Keine amtliche Warnung für ${a.place}. `, 'Warnungen: ', DWD(), ` über Bright Sky. Stand ${String(uhr.getHours()).padStart(2, '0')}:${String(uhr.getMinutes()).padStart(2, '0')} Uhr`);
}
