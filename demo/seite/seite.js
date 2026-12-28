'use strict';
// Am grossen Bildschirm laufen Handy und Tablet im Auftakt wirklich. Kleine Geraete zeigen Bilder und laden nichts nach.
const gross = matchMedia('(min-width: 68.75rem)');
const lade = (src) => new Promise((ok, nein) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = nein; document.head.append(s); });

function setzeEin(geraet, name, breite, hoehe, suche) {
  const bild = geraet.querySelector('img');
  const schirm = document.createElement('div');
  schirm.className = 'schirm';
  const rahmen = document.createElement('iframe');
  Object.assign(rahmen, { name, title: name === 'handy' ? 'Family App auf dem Handy' : 'Familientafel auf dem Tablet', src: `demo/app/index.html${suche}` });
  rahmen.style.width = `${breite}px`;
  rahmen.style.height = `${hoehe}px`;
  const passe = () => { const f = schirm.clientWidth / breite; schirm.style.height = `${hoehe * f}px`; rahmen.style.transform = `scale(${f})`; };
  schirm.append(rahmen);
  // Bis die App steht, bleibt das Bild sichtbar.
  bild.after(schirm);
  schirm.style.height = '0';
  return new Promise((ok) => { rahmen.onload = () => setTimeout(() => { bild.remove(); new ResizeObserver(passe).observe(schirm); passe(); ok(); }, 500); });
}

let laeuft = false;
async function starte() {
  if (laeuft || !gross.matches) return;
  laeuft = true;
  try {
    await lade('demo/sql.js');
    await lade('demo/familie.js');
    await Familie.bereit;
    Familie.melde('handy', 1);
    Familie.melde('tablet', 'tafel');
    const [tablet, handy] = document.querySelectorAll('.buehne .geraet');
    await Promise.all([setzeEin(tablet, 'tablet', 1180, 760, ''), setzeEin(handy, 'handy', 390, 780, '?ansicht=einkauf&liste=1')]);
    document.getElementById('probier').hidden = false;
  } catch (fehler) { console.error(fehler); /* dann bleiben die Bilder */ }
}
addEventListener('load', starte);
gross.addEventListener('change', starte);
