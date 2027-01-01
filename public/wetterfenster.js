'use strict';
// Fenster mit der ausfuehrlichen Vorhersage, von der Wetterkarte auf "Heute" und vom Wetter auf der Familientafel.

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attribute, ...kinder) {
  const el = document.createElementNS(SVG, tag);
  for (const [name, wert] of Object.entries(attribute)) el.setAttribute(name, wert);
  el.append(...kinder);
  return el;
}
const kommazahl = (n) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
// Ab 10 mm ohne Nachkommastelle, damit es in die Spalte passt. Weniger als 0,1 mm zeigt 0,1.
const menge = (mm) => `${mm >= 10 ? Math.round(mm) : kommazahl(mm > 0 ? Math.max(mm, .1) : 0)} mm`;
const SPALTE = 56; // Breite einer Stunde in der Zeichnung, in der Seite 3.5rem
const KURVE_HOCH = 68;

// "hole" laedt die Vorhersage, "jetzt" ist das Wetter der Karte, von der man kommt.
function wetterFenster(titel, jetzt, hole, warnungen) {
  const el = h('div', { class: 'wf' }, h('p', { class: 'leise', role: 'status' }, 'Wird geladen …'));
  const d = dialog(titel, [warnBereich(warnungen), el, warnStand(warnungen), h('small', { class: 'leise' }, h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Daten: Open-Meteo'))].filter(Boolean), 'Schließen');
  d.classList.add('wetterfenster');
  hole().then(({ forecast }) => {
    if (!forecast?.days.length) throw new Error();
    let tag = forecast.days.find((t) => t.date === alsTag(new Date())) || forecast.days[0];
    const zeichne = () => ersetze(el, wetterTag(forecast, tag, jetzt), wetterTage(forecast.days, tag, (neu) => { tag = neu; zeichne(); }));
    zeichne();
  }).catch((err) => { if (err?.status === 401 && typeof tafel !== 'undefined' && tafel.zeichne) return trenneTafel(); ersetze(el, h('p', { class: 'leise', role: 'status' }, 'Die Vorhersage ist gerade nicht verfügbar. Versuch es später noch einmal.')); });
  return d;
}

function wetterTag(v, tag, jetzt) {
  const nun = new Date();
  const heute = tag.date === alsTag(nun);
  const ab = `${alsTag(nun)}T${String(nun.getHours()).padStart(2, '0')}:00`;
  const stunden = (heute ? v.hours.filter((s) => s.time >= ab) : v.hours.filter((s) => s.time.startsWith(tag.date))).slice(0, 24);
  const dieser = heute && stunden[0];
  const [text, bild] = heute && jetzt ? wetterlage(jetzt.code, jetzt.day) : dieser ? wetterlage(dieser.code, dieser.day) : wetterlage(tag.code, true);
  const gross = heute ? grad(jetzt?.temp ?? dieser?.temp ?? tag.max) : grad(tag.max);
  const gefuehlt = stunden.map((s) => s.feels).filter((n) => n !== null);
  const werte = [
    ['Gefühlt', dieser?.feels != null ? grad(dieser.feels) : !heute && gefuehlt.length && `${grad(Math.min(...gefuehlt))} bis ${grad(Math.max(...gefuehlt))}`],
    ['Wind', dieser?.wind != null ? `${Math.round(dieser.wind)} km/h` : tag.wind !== null && `bis ${Math.round(tag.wind)} km/h`],
    ['Niederschlag', tag.sum !== null && `${kommazahl(tag.sum)} mm`],
    ['Sonne', tag.sunrise && tag.sunset && `${tag.sunrise.replace(/^0/, '')}–${tag.sunset}`],
  ].filter(([, w]) => w);
  return h('section', { class: 'wf-tag', 'aria-live': 'polite' },
    h('div', { class: 'wf-kopf' }, symbol(bild), h('b', {}, gross), h('span', { class: 'eintrag' }, h('b', {}, text), h('small', {}, `${heute ? 'Heute' : langerTag(tag.date)}, ${grad(tag.min)} bis ${grad(tag.max)}`))),
    werte.length > 0 && h('dl', { class: 'wf-werte' }, werte.map(([k, w]) => h('div', {}, h('dt', {}, k), h('dd', {}, w)))),
    stunden.length > 1 && h('div', {}, h('h3', {}, 'Stunde für Stunde'), wetterStunden(stunden, heute)));
}

function wetterStunden(stunden, abJetzt) {
  const werte = stunden.map((s) => s.temp);
  const [tief, hoch] = [Math.min(...werte), Math.max(...werte)];
  const x = (i) => i * SPALTE + SPALTE / 2;
  const y = (t) => Math.round((KURVE_HOCH - 8 - ((t - tief) / Math.max(hoch - tief, 4)) * (KURVE_HOCH - 34)) * 10) / 10;
  // Die Zahlen stehen fuer Vorleseprogramme zusaetzlich in der Liste.
  const kurve = svg('svg', { class: 'kurve', viewBox: `0 0 ${stunden.length * SPALTE} ${KURVE_HOCH}`, 'aria-hidden': 'true' },
    svg('path', { d: werte.map((t, i) => `${i ? 'L' : 'M'}${x(i)} ${y(t)}`).join('') }),
    ...werte.flatMap((t, i) => [svg('circle', { cx: x(i), cy: y(t), r: 3.5 }), svg('text', { x: x(i), y: y(t) - 10 }, grad(t))]));
  kurve.style.width = `${stunden.length * 3.5}rem`;
  const nass = stunden.some((s) => s.rain !== null);
  // Saeulen gibt es nur, wenn etwas faellt. Die Skala reicht mindestens bis 2 mm, damit Niesel klein bleibt.
  const viel = Math.max(0, ...stunden.map((s) => s.mm ?? 0));
  const saeule = (mm) => { const el = h('span', { class: 'wf-saeule', 'aria-hidden': 'true' }, mm > 0 && h('i', {})); if (mm > 0) el.firstChild.style.height = `${Math.max(mm / Math.max(viel, 2), .08) * 100}%`; return el; };
  const el = h('div', { class: 'wf-stunden', tabindex: 0, role: 'group', 'aria-label': 'Stunde für Stunde, seitlich verschieben' }, h('div', {}, kurve, h('ul', {}, stunden.map((s, i) => h('li', {},
    h('span', { class: abJetzt && !i ? 'wf-jetzt' : 'wf-zeit' }, abJetzt && !i ? 'Jetzt' : `${Number(s.time.slice(11, 13))} Uhr`), symbol(wetterlage(s.code, s.day)[1]),
    h('span', { class: 'wf-platz' }, h('span', { class: 'verdeckt-text' }, `${wetterlage(s.code, s.day)[0]}, ${grad(s.temp)}`)),
    nass && h('span', { class: `wf-regen${s.rain >= 50 ? ' nass' : ''}` }, s.rain === null ? '–' : `${Math.round(s.rain)} %`),
    viel > 0 && [saeule(s.mm ?? 0), h('span', { class: s.mm > 0 ? 'wf-menge' : 'wf-regen' }, s.mm === null ? '–' : menge(s.mm))])))));
  // An anderen Tagen beginnt die Anzeige am Morgen, die Nacht liegt links davon.
  if (!abJetzt) requestAnimationFrame(() => { el.scrollLeft = el.firstChild.offsetWidth / stunden.length * 6; });
  return el;
}

function wetterTage(tage, gewaehlt, waehle) {
  const tief = Math.min(...tage.map((t) => t.min));
  const spanne = Math.max(Math.max(...tage.map((t) => t.max)) - tief, 1);
  const heute = alsTag(new Date());
  const kurz = (tag) => (tag === heute ? 'Heute' : new Intl.DateTimeFormat('de-DE', { weekday: 'short' }).format(alsDatum(tag)).replace('.', ''));
  return h('section', {}, h('h3', {}, 'Die nächsten Tage'), h('ul', { class: 'wf-tage' }, tage.map((t) => h('li', {}, h('button', { type: 'button', id: `wf-${t.date}`, 'aria-pressed': String(t === gewaehlt),
    'aria-label': `${t.date === heute ? 'Heute' : langerTag(t.date)}: ${wetterlage(t.code, true)[0]}, ${grad(t.min)} bis ${grad(t.max)}${t.rain === null ? '' : `, Niederschlag ${Math.round(t.rain)} %`}${t.sum > 0 ? `, ${menge(t.sum)}` : ''}`, onclick: () => waehle(t) },
  h('b', {}, kurz(t.date)), symbol(wetterlage(t.code, true)[1]), h('small', {}, t.rain === null ? '' : `${Math.round(t.rain)} %`, t.sum > 0 && h('span', {}, menge(t.sum))), h('span', { class: 'min' }, grad(t.min)),
  svg('svg', { class: 'spanne', viewBox: '0 0 100 6', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, svg('rect', { class: 'bahn', width: 100, height: 6 }),
    svg('rect', { class: 'wert', x: ((t.min - tief) / spanne) * 100, width: Math.max(((t.max - t.min) / spanne) * 100, 3), height: 6 })),
  h('span', { class: 'max' }, grad(t.max)))))));
}
