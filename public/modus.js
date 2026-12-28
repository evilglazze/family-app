'use strict';
// Hell oder dunkel. Laeuft vor dem Stylesheet, damit die App beim Start nicht in der falschen Farbe aufblitzt.
// Gilt fuer das Geraet und auch vor der Anmeldung. "auto" folgt dem Geraet, auch wenn es abends umschaltet.
const geraetDunkel = matchMedia('(prefers-color-scheme: dark)');
let modus = 'auto';
try { modus = localStorage.getItem('modus') || 'auto'; } catch { /* dann bis zum Schliessen */ }
function zeigeModus() {
  const dunkel = modus === 'dunkel' || (modus !== 'hell' && geraetDunkel.matches);
  document.documentElement.dataset.modus = dunkel ? 'dunkel' : 'hell';
  document.querySelector('meta[name=theme-color]').content = dunkel ? '#0b151b' : '#fefdfc';
}
function merkeModus(neu) {
  modus = neu;
  try { localStorage.setItem('modus', neu); } catch { /* siehe oben */ }
  zeigeModus();
}
geraetDunkel.addEventListener('change', zeigeModus);
// Zweites Fenster derselben App
addEventListener('storage', (e) => { if (e.key === 'modus') { modus = e.newValue || 'auto'; zeigeModus(); } });
zeigeModus();
