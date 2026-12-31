'use strict';
// Feuerwerk auf der Familientafel, am 1. Januar von 0:00 bis 1:00 Uhr. Ohne Ton, antippen beendet es.
// Am 31. Dezember zeigen fuenf Tipps auf die Uhr der Tafel eine Vorschau von 20 Sekunden.

const FEUERWERK_MINUTEN = 60;
const feuerwerk = { el: null, bild: 0, bis: 0, genug: 0, tipps: [] };
// Liefert, wann es aufhoert, oder 0.
const feuerwerkBis = (jetzt) => (jetzt.getMonth() === 0 && jetzt.getDate() === 1 && jetzt.getHours() === 0 && jetzt.getMinutes() < FEUERWERK_MINUTEN
  ? new Date(jetzt.getFullYear(), 0, 1, 0, FEUERWERK_MINUTEN).getTime() : 0);

// Laeuft mit jeder Zeichnung der Tafel, also jede volle Minute.
function pruefeFeuerwerk(jetzt, name) {
  const bis = feuerwerkBis(jetzt);
  if (bis && !feuerwerk.el && feuerwerk.genug !== bis) starteFeuerwerk(name, bis);
}
function feuerwerkVorschau(name) {
  const jetzt = new Date();
  feuerwerk.tipps = [...feuerwerk.tipps.filter((t) => jetzt - t < 3000), Number(jetzt)];
  if (feuerwerk.tipps.length < 5 || jetzt.getMonth() !== 11 || jetzt.getDate() !== 31 || feuerwerk.el) return;
  feuerwerk.tipps = [];
  // Nicht in den Jahreswechsel hinein, sonst verdeckt die Vorschau den Anfang.
  starteFeuerwerk(name, Math.min(Number(jetzt) + 20000, new Date(jetzt.getFullYear() + 1, 0, 1).getTime()));
}
function beendeFeuerwerk() {
  cancelAnimationFrame(feuerwerk.bild);
  clearTimeout(feuerwerk.uhr);
  feuerwerk.el?.remove();
  feuerwerk.el = null;
}

function starteFeuerwerk(name, bis) {
  const beginn = Date.now();
  const flaeche = h('canvas', { 'aria-hidden': 'true' });
  feuerwerk.el = h('button', { class: 'feuerwerk', type: 'button', onclick: () => {
    // Ein Tipp zu viel auf die Uhr soll die Vorschau nicht gleich beenden.
    if (Date.now() - beginn < 1000) return;
    feuerwerk.genug = bis;
    beendeFeuerwerk();
  } },
    flaeche, h('b', {}, `Frohes neues Jahr${name ? `, ${name}` : ''}!`), h('small', {}, 'Antippen zum Schließen'));
  document.body.append(feuerwerk.el);
  feuerwerk.uhr = setTimeout(beendeFeuerwerk, bis - Date.now());
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const stift = flaeche.getContext('2d');
  const stil = getComputedStyle(feuerwerk.el);
  const farben = [1, 2, 3, 4, 5].map((n) => stil.getPropertyValue(`--funke${n}`).trim());
  const zufall = (von, ende) => von + Math.random() * (ende - von);
  let raketen = [];
  let funken = [];
  let naechste = 0;
  let zuletzt = 0;
  const schritt = (zeit) => {
    feuerwerk.bild = requestAnimationFrame(schritt);
    // 30 Bilder je Sekunde reichen und schonen aeltere Tablets.
    if (zeit - zuletzt < 30) return;
    const dt = Math.min((zeit - zuletzt) / 1000, .1);
    zuletzt = zeit;
    const [breite, hoehe] = [flaeche.clientWidth, flaeche.clientHeight];
    const mass = Math.min(devicePixelRatio || 1, 1.5);
    if (flaeche.width !== Math.round(breite * mass) || flaeche.height !== Math.round(hoehe * mass)) { flaeche.width = Math.round(breite * mass); flaeche.height = Math.round(hoehe * mass); }
    stift.setTransform(mass, 0, 0, mass, 0, 0);
    // Aelteres verblasst, dadurch ziehen die Funken einen kurzen Schweif.
    stift.globalCompositeOperation = 'destination-out';
    stift.globalAlpha = Math.min(dt * 5, 1);
    stift.fillRect(0, 0, breite, hoehe);
    stift.globalCompositeOperation = 'source-over';

    if (zeit > naechste) {
      naechste = zeit + zufall(700, 1700);
      const ziel = hoehe * zufall(.12, .4);
      raketen.push({ x: breite * zufall(.1, .9), y: hoehe, ziel, tempo: (hoehe - ziel) / zufall(1, 1.4), farbe: farben[Math.floor(Math.random() * farben.length)] });
    }
    const punkt = (x, y, r, farbe, kraft) => { stift.globalAlpha = kraft; stift.fillStyle = farbe; stift.beginPath(); stift.arc(x, y, r, 0, 7); stift.fill(); };
    raketen = raketen.filter((r) => {
      r.y -= r.tempo * dt;
      if (r.y > r.ziel) { punkt(r.x, r.y, 1.75, r.farbe, .8); return true; }
      const weite = Math.min(breite, hoehe) * zufall(.22, .38);
      for (let i = 0; i < 64; i++) {
        const winkel = zufall(0, Math.PI * 2);
        const kraft = weite * Math.sqrt(Math.random());
        funken.push({ x: r.x, y: r.ziel, vx: Math.cos(winkel) * kraft, vy: Math.sin(winkel) * kraft, farbe: r.farbe, alter: 0, dauer: zufall(1.4, 2.4) });
      }
      return false;
    });
    funken = funken.filter((f) => {
      f.alter += dt;
      if (f.alter >= f.dauer) return false;
      const bremse = Math.exp(-1.6 * dt);
      f.vx *= bremse;
      f.vy = f.vy * bremse + hoehe * .06 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      punkt(f.x, f.y, 2, f.farbe, 1 - f.alter / f.dauer);
      return true;
    });
  };
  feuerwerk.bild = requestAnimationFrame(schritt);
}
