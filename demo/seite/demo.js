'use strict';
const el = (id) => document.getElementById(id);
const breit = matchMedia('(min-width: 56rem)');
const PERSONEN = {
  1: ['Julia', 'Sie verwaltet die Familie zusammen mit Markus und sieht alle Termine, die nicht privat sind.', ['Lege im Kalender einen Termin für Lena an und wechsle dann oben zu Lena.', 'Öffne die Klassenfahrt und sieh dir den Elternbrief an.', 'Schreib etwas auf die Einkaufsliste und wechsle zur Tafel.', 'Tippe auf „Heute“ einen Termin an. Mit „Termin teilen“ gibst du ihn an Leute ohne die App weiter.', 'Richte den Safe für Ausweise und Verträge ein. Am Handy findest du ihn unter „Mehr“.']],
  2: ['Markus', 'Er verwaltet die Familie zusammen mit Julia.', ['Hake unter „Listen“ im Supermarkt etwas ab.', 'Stell den Kalender auf „Woche“ um.', 'Such über die Lupe nach „Klassenfahrt“.', 'Stimm an der Pinnwand ab, was es am Samstag gibt.', 'Sieh dir in der Verwaltung die Mitglieder an. Am Handy findest du sie unter „Mehr“.']],
  3: ['Lena', 'Sie ist 13. Bens Geburtstagsgeschenk bleibt vor ihr verborgen, denn der Termin ist privat.', ['Pack unter „Listen“, „Packlisten“ für die Klassenfahrt weiter.', 'Öffne im Kalender den Stundenplan. Am Handy wischst du von Tag zu Tag.', 'Stell die Darstellung auf „Dunkel“ um. Am Handy geht das unter „Mehr“, „Ich“.', 'Lege einen eigenen Termin an. Julia und Markus sehen ihn immer.']],
  tafel: ['Familientafel', 'Sie hängt in der Küche und braucht keine Anmeldung.', ['Tippe auf einen Termin oder Zettel.', 'Öffne die Einkaufsliste und schreib etwas dazu.', 'Wische im Kalender durch die Wochen.', 'Öffne im Kalender den Stundenplan und wechsle von Lena zu Ben.', 'Tippe auf das Wetter. Was bedeutet das Ausrufezeichen?', 'Sieh dir unter „Kontakte“ die Speisekarte der Pizzeria an.']],
};
const MASSE = { handy: [390, 780], computer: [1280, 800], tafel: [1180, 760] };
let wer = '1';
let art = 'handy';

function passe() {
  const g = el('geraet');
  if (!breit.matches) { g.removeAttribute('style'); g.className = 'geraet'; return; }
  const form = wer === 'tafel' ? 'tafel' : art;
  const [b, h] = MASSE[form];
  g.className = `geraet ${form}`;
  g.style.width = `${b}px`;
  g.style.height = `${h}px`;
  g.style.setProperty('--faktor', Math.min(1, el('flaeche').clientWidth / (b + 24), el('flaeche').clientHeight / (h + 24)));
}
function zeichne() {
  const [name, rolle, ideen] = PERSONEN[wer];
  el('name').textContent = name;
  el('rolle').textContent = rolle;
  el('ideen').replaceChildren(...ideen.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
  for (const k of document.querySelectorAll('[data-wer]')) k.setAttribute('aria-pressed', k.dataset.wer === wer);
  for (const k of document.querySelectorAll('[data-art]')) k.setAttribute('aria-pressed', k.dataset.art === art);
  el('art').hidden = wer === 'tafel';
  passe();
}
function wechsle(neu) {
  wer = neu;
  zeichne();
  Familie.melde('demo', wer === 'tafel' ? 'tafel' : Number(wer));
  el('rahmen').contentWindow.location.replace(new URL('demo/app/index.html?ansicht=heute', location.href));
}

zeichne();
new ResizeObserver(passe).observe(el('flaeche'));
el('neu').onclick = () => location.reload();
Familie.bereit.then(() => {
  el('stand').remove();
  el('rahmen').hidden = false;
  for (const k of document.querySelectorAll('[data-wer]')) k.onclick = () => wechsle(k.dataset.wer);
  for (const k of document.querySelectorAll('[data-art]')) k.onclick = () => { art = k.dataset.art; zeichne(); };
  wechsle(PERSONEN[location.hash.slice(1)] ? location.hash.slice(1) : '1');
  // Wer sich in der App selbst ab- und anders anmeldet, steht danach auch oben richtig.
  setInterval(() => { const p = Familie.person('demo'); if (p && String(p) !== wer) { wer = String(p); zeichne(); } }, 1000);
}).catch((fehler) => { console.error(fehler); el('stand').textContent = 'Die Demo konnte nicht starten. Sie braucht einen aktuellen Browser, auf dem iPhone iOS 16.4 oder neuer.'; });
