'use strict';
// Wochenansicht Montag bis Sonntag, fuer den Kalender in der App und auf der Familientafel.
// Zwei Formen: Tag fuer Tag untereinander oder als Raster mit Uhrzeiten.

const wochenTage = (tag) => Array.from({ length: 7 }, (_, i) => plusTage(montagVon(tag), i));
// "8. bis 14. März", ueber den Monatswechsel "28.12. bis 3.1.". Am Handy mit kurzem Monatsnamen, damit es in eine Zeile passt.
function wochenName(tag, jahr = false) {
  const [von, , , , , , bis] = wochenTage(tag);
  const f = (t, o) => new Intl.DateTimeFormat('de-DE', o).format(alsDatum(t));
  if (monatVon(von) !== monatVon(bis)) return `${f(von, { day: 'numeric', month: 'numeric' })} bis ${f(bis, jahr ? { day: 'numeric', month: 'numeric', year: 'numeric' } : { day: 'numeric', month: 'numeric' })}`;
  return `${Number(von.slice(8))}. bis ${f(bis, { day: 'numeric', month: jahr ? 'long' : 'short' })}${jahr ? ` ${bis.slice(0, 4)}` : ''}`;
}

const minuten = (uhr) => Number(uhr.slice(0, 2)) * 60 + Number(uhr.slice(3, 5));
// Was sich keiner Uhrzeit an einem Tag zuordnen laesst, steht oben: ganztaegig, mehrtaegig, ueber Mitternacht.
const imKopf = (e) => e.start !== e.end || !e.startTime;
const endeVon = (e) => { const von = minuten(e.startTime); const bis = e.endTime ? minuten(e.endTime) : 0; return bis > von ? bis : Math.min(von + 60, 1440); };

// Ueberschneidet sich etwas, teilen sich die Termine die Breite des Tages.
// Kurze zaehlen dabei mindestens so lange, wie sie gezeichnet werden, damit eine Zeile Text hineinpasst.
function nebeneinander(termine, mindest = 30) {
  const liste = termine.map((e) => ({ e, von: minuten(e.startTime), bis: Math.max(endeVon(e), minuten(e.startTime) + mindest) })).sort((a, b) => a.von - b.von || b.bis - a.bis);
  let gruppe = [];
  let ende = -1;
  const fertig = () => { 
    const n = Math.max(0, ...gruppe.map((t) => t.platz + 1));
    // Beginnen sie deutlich nacheinander, bleibt jeder Titel auch dann lesbar, wenn der spaetere den frueheren teilweise verdeckt.
    const versetzt = n > 1 && gruppe.every((t, i) => !i || t.von - gruppe[i - 1].von >= 45);
    for (const t of gruppe) Object.assign(t, { breite: n, versetzt });
    gruppe = [];
  };
  for (const t of liste) {
    if (t.von >= ende) { fertig(); ende = -1; }
    t.platz = 0;
    while (gruppe.some((x) => x.platz === t.platz && x.bis > t.von)) t.platz++;
    gruppe.push(t);
    ende = Math.max(ende, t.bis);
  }
  fertig();
  return liste;
}
// Jeder Eintrag im Kopf bekommt die oberste Zeile, die an all seinen Tagen frei ist.
function kopfZeilen(termine, tage) {
  const belegt = [];
  return termine.map((e) => ({ e, von: Math.max(tage.indexOf(e.start), 0), bis: e.end > tage[6] ? 6 : tage.indexOf(e.end) }))
    .sort((a, b) => a.von - b.von || (b.bis - b.von) - (a.bis - a.von))
    .map((t) => {
      t.zeile = belegt.findIndex((z) => z.slice(t.von, t.bis + 1).every((x) => !x));
      if (t.zeile < 0) t.zeile = belegt.push(Array(7).fill(false)) - 1;
      belegt[t.zeile].fill(true, t.von, t.bis + 1);
      return t;
    });
}
// Von 7 bis 21 Uhr, frueher oder spaeter nur, wenn dort etwas steht.
const stundenVon = (termine) => [Math.min(7, ...termine.map((e) => Math.floor(minuten(e.startTime) / 60))), Math.max(21, ...termine.map((e) => Math.ceil(endeVon(e) / 60)))];

const mitMass = (el, masse) => { for (const [name, wert] of Object.entries(masse)) el.style.setProperty(`--${name}`, wert); return el; };
const wochenLeute = (ids) => { const p = personen(ids); return p.length > 0 && h('span', { class: 'personen' }, (p.length > 3 ? p.slice(0, 2) : p).map(kreis), p.length > 3 && h('span', { class: 'weitere' }, `+${p.length - 2}`)); };
function wochenZeit(e, tag) {
  if (e.startTime && e.start === tag) return e.startTime;
  return e.endTime && e.end === tag && e.start !== e.end ? `bis ${e.endTime}` : 'ganztags';
}

// Zusammenhaengende Ferientage einer Woche, damit der Name nur einmal dasteht.
function ferienBloecke(tage, frei) {
  const bloecke = [];
  tage.forEach((tag, i) => {
    const ferien = frei(tag)[1];
    const letzter = bloecke.at(-1);
    if (!ferien) return;
    if (letzter?.ferien.name === ferien.name && letzter.bis === i - 1) letzter.bis = i;
    else bloecke.push({ ferien, von: i, bis: i });
  });
  return bloecke;
}

// "frei" liefert zu einem Tag Feiertag und Ferien, "aufTermin" und "aufTag" oeffnen Einzelheiten.
function wochenListe({ tage, events, heute, frei, aufTermin, aufTag }) {
  const beginn = new Map(ferienBloecke(tage, frei).map((b) => [tage[b.von], b.ferien]));
  return h('ul', { class: 'karte wochenliste' }, tage.map((tag) => {
    const [feiertag, ferien] = frei(tag);
    const am = events.filter((e) => e.start <= tag && e.end >= tag);
    return h('li', { class: `${tag === heute ? 'heute' : ''}${ferien ? ' ferien' : ''}` },
      h('button', { class: `wt${feiertag ? ' feiertag' : ''}`, type: 'button', id: `w-${tag}`, 'aria-label': `${langerTag(tag)}${ferien ? `, ${ferien.name}` : ''}, im Monat zeigen`, onclick: () => aufTag(tag) }, h('small', {}, TAGE[tage.indexOf(tag)].slice(0, 2)), h('b', {}, String(Number(tag.slice(8))))),
      h('div', {}, beginn.has(tag) && h('p', { class: 'wferien' }, ferienText(beginn.get(tag), tag)), feiertag && h('p', { class: 'wfeiertag' }, feiertag.name),
        am.map((e) => { const farbe = farbeVon(e); return h('button', { class: `wz${farbe ? '' : ' neutral'}`, type: 'button', id: `w-${tag}-${e.id}`, 'data-farbe': farbe, onclick: () => aufTermin(e, tag) }, h('span', { class: 'zeit' }, wochenZeit(e, tag)), h('b', {}, e.title), !e.birthday && wochenLeute(e.members)); }),
        !am.length && !feiertag && h('p', { class: 'leise' }, 'Keine Termine')));
  }));
}

// Ist ein Wortteil breiter als die Spalte, rueckt nur dieser Titel zusammen und wird kleiner, hoechstens um gut ein Viertel.
// Reicht das nicht, bricht das Wort ohne Trennstrich um. Abgeschnitten wird nichts.
function passeTitelAn(raster) {
  const zuBreit = (b) => b.scrollWidth > b.clientWidth;
  const titel = [...raster.querySelectorAll('.wb:not(.kurz) b, .wraster:not(.gross) .wb b')];
  for (const b of titel) { b.style.fontSize = ''; b.classList.remove('eng', 'hart'); }
  for (const b of titel.filter(zuBreit)) {
    const voll = parseFloat(getComputedStyle(b).fontSize);
    b.classList.add('eng');
    for (let px = voll - .25; px >= voll * .72 && zuBreit(b); px -= .25) b.style.fontSize = `${px}px`;
    if (zuBreit(b)) { b.style.fontSize = ''; b.classList.replace('eng', 'hart'); }
  }
}
// Meldet sich vor dem ersten Zeichnen und wenn sich die Breite aendert, etwa beim Drehen.
const titelWaechter = () => new ResizeObserver((eintraege) => { for (const { target } of eintraege) passeTitelAn(target); });

// "zeilen" ist die Zahl der Textzeilen, die in eine Stunde passen. "gross" zeigt dazu, wer dabei ist.
function wochenRaster({ tage, events, heute, uhr, frei, aufTermin, aufTag, zeilen, gross, mindest }) {
  const hier = events.filter((e) => e.start <= tage[6] && e.end >= tage[0]);
  const nachUhr = hier.filter((e) => !imKopf(e));
  const [ab, bis] = stundenVon(nachUhr);
  const feiertage = tage.map((tag, i) => ({ i, name: frei(tag)[0]?.name })).filter((x) => x.name);
  const ferien = ferienBloecke(tage, frei);
  const kopf = kopfZeilen(hier.filter(imKopf), tage);
  const unter = feiertage.length ? 1 : 0;
  const text = (e) => [e.title, e.birthday && 'Geburtstag', langerTag(e.start), e.startTime && `${e.startTime}${e.end !== e.start ? ` ${endeText(e)}` : e.endTime ? ` bis ${e.endTime}` : ''} Uhr`, !e.birthday && personen(e.members).map((m) => m.name).join(', ')].filter(Boolean).join(', ');
  const block = (t, d) => {
    const { e } = t;
    const farbe = farbeVon(e);
    const dauer = t.bis - t.von;
    const kurz = dauer <= 60;
    const platz = Math.max(Math.floor(dauer / 60 * zeilen), 1);
    const mitZeit = !kurz && platz > 1;
    // Die Personen stehen unten rechts. In halber Breite brauchen sie eine eigene Zeile, sonst verdecken sie die Uhrzeit.
    const schmal = t.breite > 1;
    const mitLeuten = gross && t.breite < 3 && dauer >= (schmal ? 150 : 90);
    const zeit = h('small', {}, e.startTime);
    return mitMass(h('button', { class: `wb${farbe ? '' : ' neutral'}${kurz ? ' kurz' : ''}${t.versetzt && !gross ? ' versetzt' : ''}`, type: 'button', id: `w-${e.start}-${e.id}`, 'data-farbe': farbe, 'aria-label': text(e), onclick: () => aufTermin(e, e.start) },
      kurz && gross ? h('b', {}, h('span', {}, e.title), zeit) : h('b', {}, e.title), mitZeit && zeit, mitLeuten && wochenLeute(e.members)),
    { d, a: t.von / 60 - ab, l: Math.min(dauer, bis * 60 - t.von) / 60, n: t.breite, k: t.platz, z: mitZeit ? Math.max(platz - (mitLeuten && schmal ? 3 : 1), 1) : platz });
  };
  const jetzt = uhr && tage.includes(heute) ? minuten(uhr) / 60 : -1;
  const raster = h('div', { class: `karte wraster${gross ? ' gross' : ''}` },
    h('div', { class: 'wkopf' }, h('span', { class: 'wecke' }, gross && `KW ${kalenderwoche(tage[0])}`), tage.map((tag, i) => {
      const [feiertag, ferien] = frei(tag);
      return h('button', { class: `wt${tag === heute ? ' heute' : ''}${feiertag ? ' feiertag' : ''}${ferien ? ' ferien' : ''}`, type: 'button', id: `w-${tag}`, 'aria-label': `${langerTag(tag)}${feiertag ? `, ${feiertag.name}` : ''}${ferien ? `, ${ferien.name}` : ''}`, onclick: () => aufTag(tag) }, h('small', {}, TAGE[i].slice(0, 2)), h('b', {}, String(Number(tag.slice(8)))));
    })),
    ferien.length > 0 && h('div', { class: 'wferienzeile', 'aria-hidden': 'true' }, ferien.map((b) => {
      // Bei wenigen Tagen darf der Name neben die Schattierung ragen, am Wochenende nach links.
      const n = ferien.length > 1 ? b.bis - b.von + 1 : Math.max(b.bis - b.von + 1, 4);
      const links = b.von + n > 7;
      return [mitMass(h('span', { class: 'ferien' }), { a: b.von + 2, n: b.bis - b.von + 1 }),
        mitMass(h('span', { class: `wferien${links ? ' links' : ''}` }, ferienText(b.ferien, tage[b.von])), { a: (links ? 7 - n : b.von) + 2, n })];
    })),
    (kopf.length > 0 || unter > 0) && h('div', { class: 'wganz' },
      feiertage.map(({ i, name }) => mitMass(h('span', { class: 'wg feiertag' }, name), { a: i + 2, n: 1, z: 1 })),
      kopf.map((t) => { const farbe = farbeVon(t.e); return mitMass(h('button', { class: `wg${farbe ? '' : ' neutral'}`, type: 'button', id: `w-ganz-${t.e.id}-${t.e.start}`, 'data-farbe': farbe, 'aria-label': text(t.e), onclick: () => aufTermin(t.e, tage[t.von]) }, t.e.startTime && t.e.start === tage[t.von] && `${t.e.startTime} `, t.e.title), { a: t.von + 2, n: t.bis - t.von + 1, z: t.zeile + 1 + unter }); })),
    mitMass(h('div', { class: 'wfeld' },
      Array.from({ length: bis - ab }, (_, i) => mitMass(h('span', { class: 'wstunde', 'aria-hidden': 'true' }, h('span', {}, String(ab + i))), { a: i })),
      tage.map((tag, d) => mitMass(h('span', { class: `wspalte${tag === heute ? ' heute' : ''}`, 'aria-hidden': 'true' }), { d })),
      tage.map((tag, d) => nebeneinander(nachUhr.filter((e) => e.start === tag), mindest).map((t) => block(t, d))),
      jetzt >= ab && jetzt <= bis && mitMass(h('span', { class: 'wjetzt', 'aria-hidden': 'true' }), { a: jetzt - ab, d: tage.indexOf(heute) })), { h: bis - ab }));
  titelWaechter().observe(raster);
  return raster;
}
