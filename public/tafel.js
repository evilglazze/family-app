'use strict';
// Familientafel: Uebersicht fuer ein Tablet im Haus, ohne Benutzer. Antippen zeigt Einzelheiten,
// aendern lassen sich nur Artikel auf freigegebenen Einkaufslisten.
// Dazu das Verbinden per Code und die Pflege in der Verwaltung.

const tafel = { daten: null, wetter: null, stand: 0, ws: null, pause: 1000, uhren: [], laedt: null, sperre: null, offen: new Set(), ruhe: null, monat: null, woche: null, kontakte: false, aufgaben: false, kalender: null };
const TAFEL_ALLE_MS = 5 * 60 * 1000;
const STAND_ALT_MS = 2 * 60 * 1000;
const RUHE_MS = 2 * 60 * 1000;
// Beruehrungen auf der Google-Karte bekommt die Tafel nicht mit, daher mehr Zeit.
const RUHE_KARTE_MS = 5 * 60 * 1000;
const KARTE_IM_FENSTER = true;
// Der Server gibt nicht mehr heraus.
const MONATE_VOR = 24;
const MONATE_ZURUECK = 12;

// Letzter Stand, falls beim Einschalten gerade kein WLAN da ist.
// Ein Stand von vor 0.26.0 hat noch keine Listen und passt nicht mehr.
const liesTafel = () => { try { const t = JSON.parse(localStorage.getItem('tafel')); return t?.daten?.lists ? t : null; } catch { return null; } };
function merkeTafel(daten) { try { if (daten) localStorage.setItem('tafel', JSON.stringify(daten)); else localStorage.removeItem('tafel'); } catch { /* dann ohne */ } }

// Kalenderwochen im Monat der Tafel, je Geraet.
const tafelWochen = () => { try { return localStorage.getItem('tafel-kw') === '1'; } catch { return tafel.wochen === true; } };
function setzeTafelWochen(an) { tafel.wochen = an; try { localStorage.setItem('tafel-kw', an ? '1' : '0'); } catch { /* gilt dann bis zum Neuladen */ } }

// Ob der Kalender der Tafel zuletzt die Woche zeigte, je Geraet.
const tafelAlsWoche = () => { try { return localStorage.getItem('tafel-woche') === '1'; } catch { return tafel.alsWoche === true; } };
function setzeTafelAlsWoche(an) { tafel.alsWoche = an; try { localStorage.setItem('tafel-woche', an ? '1' : '0'); } catch { /* gilt dann bis zum Neuladen */ } }

// ---------- Verbinden ----------
function tafelDialog() {
  const d = dialog('Als Familientafel verbinden', formular([
    h('p', { class: 'leise' }, 'Für ein Tablet, das im Haus für alle sichtbar steht. Den Code erzeugt, wer die Familie verwaltet: „Verwaltung“, „Familientafeln“.'),
    feld('Code', { name: 'code', inputmode: 'numeric', autocomplete: 'off', required: true, maxlength: 9, autofocus: true, placeholder: '1234 5678' }),
  ], senden('Verbinden'), async (f) => { await api('POST', 'board/connect', f); d.close(); await starte(); }), undefined, 'h-tafel');
}

// ---------- Anzeige ----------
function zeigeTafel(gemerkt) {
  beendeTafel();
  if (gemerkt) Object.assign(tafel, gemerkt);
  document.documentElement.classList.add('tafelmodus');
  const uhr = h('p', { class: 't-uhr', onclick: () => feuerwerkVorschau(familienName(tafel.daten?.familyName)) });
  const datum = h('p', { class: 't-datum' });
  const wetterEl = h('button', { class: 't-wetter', type: 'button', id: 't-wetter', onclick: () => { const w = tafel.wetter; if (w?.weather || geltendeWarnungen(w?.alerts).length) wetterFenster(`Wetter in ${w.place}`, w.weather, () => api('GET', 'board/weather/forecast'), w.alerts); } });
  const gruss = h('div', { class: 't-gruss' });
  const hinweis = h('p', { class: 'meldung warnung t-hinweis', role: 'status' });
  const inhalt = h('div', { class: 't-inhalt' });
  // tafel.plan ist der Montag des Stundenplans, dann ist tafel.monat leer.
  // tafel.monat ist nur im Kalender gesetzt, tafel.woche nur in dessen Wochenansicht, tafel.aufgaben und tafel.kontakte nur dort.
  const wahl = h('div', { class: 't-wahl', role: 'group', 'aria-label': 'Ansicht' });
  const kopfzeile = h('header', { class: 't-kopf' }, h('div', { class: 't-zeit' }, uhr, datum), wetterEl);
  // Neben Uhr und Wetter haben die Knoepfe keinen Platz.
  const grusszeile = h('div', { class: 't-zeile' }, gruss, wahl);
  const rahmen = h('div', { class: 'tafel' }, kopfzeile, grusszeile, hinweis, inhalt);
  app.replaceChildren(rahmen);

  tafel.zeichne = () => {
    const jetzt = new Date();
    const heute = alsTag(jetzt);
    uhr.textContent = `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}`;
    ersetze(datum, langerTag(heute), h('small', {}, `Kalenderwoche ${kalenderwoche(heute)}`));
    const alt = Date.now() - tafel.stand > STAND_ALT_MS && tafel.ws?.readyState !== WebSocket.OPEN;
    hinweis.textContent = !alt ? '' : tafel.stand ? `Keine Verbindung. Stand: ${zeitpunktText(tafel.stand)}` : 'Keine Verbindung.';
    const d = tafel.daten;
    if (!d) return ersetze(inhalt, h('p', { class: 'leise' }, 'Wird geladen …'));
    Object.assign(zustand, { members: d.members, holidays: d.holidays, vacations: d.vacations, school: d.school, sharedColor: d.sharedColor });
    const w = tafel.wetter;
    terminWetter.daten = new Map((w?.events || []).map((x) => [`${x.id} ${x.start}`, x]));
    ersetze(wetterEl, w?.weather && Date.now() - w.weather.at < 3 * 3600 * 1000 && tafelWetter(w), warnZeichen(w?.alerts));
    if (!d.contacts) tafel.kontakte = false; // in der Verwaltung ausgeschaltet
    const ansichten = [['Übersicht', 'heute', !tafel.monat && !tafel.plan && !tafel.kontakte && !tafel.aufgaben, () => zeigeTafelMonat(null)], ['Kalender', 'kalender', Boolean(tafel.monat || tafel.plan), () => { if (!tafel.monat && !tafel.plan) zeigeTafelKalender(heute); }],
      ['Aufgaben', 'aufgaben', tafel.aufgaben, zeigeTafelAufgaben],
      ...(d.contacts ? [['Kontakte', 'telefon', tafel.kontakte, zeigeTafelKontakte]] : [])];
    ersetze(wahl, ansichten.map(([text, bild, an, onclick]) => h('button', { class: 'chip', type: 'button', id: `t-ansicht-${bild}`, 'aria-pressed': String(an), onclick }, symbol(bild), text)));
    rahmen.classList.toggle('mitkontakten', tafel.kontakte);
    rahmen.classList.toggle('mitkalender', Boolean(tafel.monat || tafel.plan));
    const kinder = d.events.filter((e) => e.birthday?.member && e.start === heute).map((e) => personen([e.birthday.member])[0]?.name).filter(Boolean);
    // Nur, was auf der Tafel steht. Private Termine verraten sich auch nicht ueber den Spruch.
    const [anrede, satzDazu] = begruesse(familienName(d.familyName), lageVon({ jetzt, wir: true, geburtstag: kinder, feiertag: feiertagAm(heute)?.name, ferien: ferienAm,
      schule: (tag) => d.school.members.some((id) => schultag(id, tag)?.lessons.some((s) => s.change?.kind !== 'cancelled')), schueler: d.school.members.length > 0,
      termine: d.events.filter((e) => !e.birthday && e.start <= heute && e.end >= heute).length, aufgaben: d.todos.filter((t) => t.due && t.due <= heute).length, wetter: wetterGilt(w) }));
    ersetze(gruss, h('h1', {}, anrede), h('p', { class: 'leise' }, satzDazu));
    // Auch im Kalender noetig, dort greifen die Dialoge der Uebersicht auf ihre Zeilen zu.
    const spalten = tafelSpalten(d, heute, `${uhr.textContent}`);
    if (tafel.plan && !d.school.members.length) tafel.plan = null; // letzter Stundenplan geloescht
    if (tafel.plan) tafelPlan(inhalt, heute); else if (tafel.woche) tafelWoche(inhalt, heute, uhr.textContent); else if (tafel.monat) tafelMonat(inhalt, heute); else ersetze(inhalt, tafel.kontakte ? tafelKontakte(d.contacts) : tafel.aufgaben ? tafelAufgaben(d, heute, uhr.textContent) : spalten);
    for (const pruefe of [...tafel.offen]) pruefe();
    pruefeFeuerwerk(jetzt, familienName(d.familyName));
  };
  tafel.zeichne();

  // Jede volle Minute, damit die Uhr stimmt und Vergangenes zurücktritt.
  const minute = () => { tafel.zeichne(); tafel.uhren[0] = setTimeout(minute, 60000 - (Date.now() % 60000) + 50); };
  tafel.uhren[0] = setTimeout(minute, 60000 - (Date.now() % 60000) + 50);
  tafel.uhren[1] = setInterval(() => { if (!document.hidden) ladeTafel(); }, TAFEL_ALLE_MS);
  ladeTafel();
  verbindeTafel();
  haltWach();
}
function beendeTafel() {
  document.documentElement.classList.remove('tafelmodus');
  clearTimeout(tafel.uhren[0]);
  clearInterval(tafel.uhren[1]);
  clearTimeout(tafel.uhren[2]);
  schliesseTafelDialoge();
  beendeFeuerwerk();
  const ws = tafel.ws;
  tafel.ws = null;
  ws?.close();
  tafel.sperre?.release().catch(() => {});
  Object.assign(tafel, { zeichne: null, sperre: null, pause: 1000, monat: null, woche: null, kontakte: false, aufgaben: false, kalender: null, plan: null, schule: null });
}
async function trenneTafel() {
  beendeTafel();
  merkeTafel(null);
  Object.assign(tafel, { daten: null, wetter: null, stand: 0 });
  terminWetter.daten = new Map();
  await starte();
}

// Laeuft schon eine Abfrage, folgt danach genau eine weitere.
function ladeTafel() {
  if (tafel.laedt) { tafel.nochmal = true; return; }
  tafel.laedt = (async () => {
    try {
      const daten = await api('GET', 'board');
      if (!tafel.zeichne) return;
      Object.assign(tafel, { daten, stand: Date.now() });
      tafel.zeichne();
      merkeTafel({ daten, stand: tafel.stand });
      if (tafel.monat) await ladeTafelMonat();
      if (tafel.plan) await ladeTafelPlan();
      const w = await api('GET', 'board/weather', undefined, {}, 40000);
      if (tafel.zeichne) { tafel.wetter = w; tafel.zeichne(); }
    } catch (err) {
      if (err.status === 401) return trenneTafel();
      tafel.zeichne?.();
    }
  })().finally(() => { tafel.laedt = null; if (tafel.nochmal) { tafel.nochmal = false; if (tafel.zeichne) ladeTafel(); } });
}
function verbindeTafel() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`);
  tafel.ws = ws;
  ws.onopen = () => {
    if (tafel.ws !== ws) return;
    tafel.pause = 1000;
    ladeTafel();
    // Die Tafel wird nie neu geoeffnet. Nach einem Neustart des Servers daher selbst nach einer neuen Version sehen.
    navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
  };
  ws.onmessage = () => ladeTafel();
  ws.onclose = () => {
    if (tafel.ws !== ws) return;
    tafel.uhren[2] = setTimeout(() => { if (tafel.ws === ws) { ladeTafel(); verbindeTafel(); } }, tafel.pause);
    tafel.pause = Math.min(tafel.pause * 2, 30000);
  };
}
// Bildschirm anlassen, soweit das Geraet es erlaubt. Manche verlangen dafuer eine Beruehrung.
async function haltWach() {
  if (!navigator.wakeLock || document.hidden || !tafel.zeichne || (tafel.sperre && !tafel.sperre.released)) return;
  try { tafel.sperre = await navigator.wakeLock.request('screen'); } catch { /* naechster Versuch bei Beruehrung */ }
}
document.addEventListener('click', () => haltWach());
// Offene Einzelheiten sollen nicht stehen bleiben, wenn niemand mehr davorsteht.
const schliesseTafelDialoge = () => { for (const d of [...document.querySelectorAll('dialog[open]')].reverse()) d.close(); };
function regung() {
  if (!tafel.zeichne) return;
  clearTimeout(tafel.ruhe);
  tafel.ruhe = setTimeout(() => {
    if (!tafel.zeichne) return;
    schliesseTafelDialoge();
    if (tafel.monat || tafel.plan || tafel.kontakte || tafel.aufgaben) zeigeTafelMonat(null);
  }, document.querySelector('dialog .kartenrahmen') ? RUHE_KARTE_MS : RUHE_MS);
}
for (const art of ['pointerdown', 'keydown', 'input', 'scroll']) document.addEventListener(art, regung, { capture: true, passive: true });
// Wie viele Termine in einen Tag passen, haengt an der Hoehe.
addEventListener('resize', () => { if (tafel.monat) tafel.zeichne?.(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !tafel.zeichne) return;
  tafel.zeichne();
  ladeTafel();
  haltWach();
  if (tafel.ws?.readyState !== WebSocket.OPEN) { clearTimeout(tafel.uhren[2]); verbindeTafel(); }
});

// ---------- Bausteine ----------
function tafelWetter({ weather: w }) {
  const [text, bild] = wetterlage(w.code, w.day);
  return [symbol(bild), h('b', {}, grad(w.temp)), h('span', {}, text, h('small', {}, satz([`${grad(w.min)} bis ${grad(w.max)}`, w.rain !== null && `Niederschlag ${Math.round(w.rain)} %`])))];
}
const tafelTeil = (titel, ...inhalt) => h('section', { class: 't-teil' }, h('h2', {}, titel), inhalt);
// "alle" liefert die Zeilen, damit der Dialog sie fuer sich noch einmal erzeugen kann.
function tafelListe(titel, alle, hoechstens) {
  const zeilen = alle();
  return [h('ul', { class: 't-liste bunt' }, zeilen.slice(0, zeilen.length > hoechstens ? hoechstens - 1 : hoechstens)), zeilen.length > hoechstens && tafelRest(titel, zeilen.length - hoechstens + 1)];
}
const tafelRest = (titel, n) => h('button', { class: 't-mehr', type: 'button', id: `mehr-${titel}`, onclick: () => tafelAlle(titel) }, n === 1 ? 'und 1 weiterer Eintrag' : `und ${n} weitere`);
// Traegt die Farbe des Termins wie die Karten unter "Heute".
const bunt = (e, li) => { const farbe = e && farbeVon(e); if (farbe) li.dataset.farbe = farbe; return li; };
// Zeile zum Antippen oder, ohne Aktion, nur zum Lesen.
const tafelZeile = (aktion, ...inhalt) => h('li', {}, aktion ? h('button', { type: 'button', onclick: aktion }, inhalt) : h('div', {}, inhalt));
const tafelLeute = (ids) => { const p = personen(ids); return h('span', { class: 'personen' }, (p.length > 3 ? p.slice(0, 2) : p).map(kreis), p.length > 3 && h('span', { class: 'weitere' }, `+${p.length - 2}`)); };

const terminVorbei = (e, tag, uhr) => e.end < tag || (e.end === tag && Boolean(e.startTime) && (e.endTime || e.startTime) < uhr);
function tafelTermin(e, tag, klasse) {
  const farbe = farbeVon(e);
  const [oben, unten] = zeitraum(e, tag);
  const wer = e.birthday ? 'Geburtstag' : personen(e.members).map((m) => m.name).join(', ');
  return h('li', {}, h('button', { class: `t-termin ${klasse}${farbe ? '' : ' neutral'}`, type: 'button', 'data-farbe': farbe, onclick: () => tafelTerminDetail(e) }, h('span', { class: 'zeit' }, oben, unten && h('small', {}, unten)),
    h('span', { class: 'eintrag' }, h('b', {}, e.title), h('small', {}, satz([wer, e.place, abholText(e)])), wetterZeile(e, tag))));
}
function tafelSpalten(d, heute, uhr) {
  const morgen = plusTage(heute, 1);
  const am = (tag) => d.events.filter((e) => e.start <= tag && e.end >= tag);
  let termine = am(heute);
  // Wird es eng, tritt Vergangenes zuerst zurueck.
  const vorbei = termine.filter((e) => terminVorbei(e, heute, uhr));
  if (termine.length > 6) termine = termine.filter((e) => !vorbei.includes(e));
  const naechster = termine.find((e) => e.startTime && e.start === heute && e.startTime >= uhr);
  const zeigbar = termine.slice(0, termine.length > 6 ? 5 : 6);
  const infos = tagesInfo(feiertagAm(heute), ferienAm(heute), heute).filter(Boolean);
  const klasse = (e) => (vorbei.includes(e) ? 'vorbei' : e === naechster ? 'naechster' : '');

  // Sobald die Schule heute vorbei ist, zaehlt der naechste Tag.
  const schule = (tag) => (d.school.from <= tag && d.school.to >= tag ? personen(d.school.members).map((m) => [m, schultag(m.id, tag) && schulInfo(m, tag)]).filter(([, i]) => i) : []);
  const heuteSchule = schule(heute);
  const schluss = heuteSchule.map(([m]) => schultag(m.id, heute).lessons.at(-1).end).sort().at(-1);
  const schulTag = heuteSchule.length && uhr <= schluss ? heute : morgen;
  const schulZeilen = () => (schulTag === heute ? heuteSchule : schule(morgen)).map(([m, i]) => tafelZeile(() => zeigeTafelPlan(schulTag, m.id), kreis(m), h('span', { class: 'eintrag' }, h('b', {}, m.name), h('span', {}, i.zeit),
    i.anders && h('small', { class: 'aenderung' }, i.anders), i.bring && h('small', {}, `Mitbringen: ${i.bring}`))));
  const schulTitel = schulTag === heute ? 'Schule' : 'Schule morgen';

  const spaet = (t) => tafelSpaet(t, heute, uhr);
  const spaeter = d.todos.filter((t) => !t.due || t.due > heute).length;
  const aufgaben = () => d.todos.filter((t) => t.due && t.due <= heute).sort((a, b) => spaet(b) - spaet(a)).map((t) => tafelZeile(() => tafelAufgabeDetail(t), t.assignees.length > 0 && tafelLeute(t.assignees), h('span', { class: 'eintrag' }, h('b', {}, t.title),
    spaet(t) ? h('small', { class: 'ueberfaellig' }, ueberfaelligSeit(t, heute)) : t.dueTime && h('small', {}, `bis ${t.dueTime}`))));

  const morgens = () => am(morgen).map((e) => bunt(e, tafelZeile(() => tafelTerminDetail(e), h('span', { class: 'zeit' }, zeitraum(e, morgen)[0]), h('span', { class: 'eintrag' }, h('b', {}, e.title), !e.birthday && h('small', {}, namen(e.members))), wetterSymbol(e, morgen))));
  const zettel = (n) => {
    const von = personen([n.author])[0];
    return h('li', {}, h('button', { class: `t-zettel${von ? '' : ' neutral'}`, type: 'button', 'data-farbe': von?.color, onclick: () => tafelZettelDetail(n) }, h('span', { class: 't-text' }, n.text),
      h('small', {}, satz([von?.name, n.poll && 'Abstimmung', n.files.length > 0 && (n.files.length === 1 ? '1 Anhang' : `${n.files.length} Anhänge`)]))));
  };
  const einkauf = d.lists.map((l) => {
    const offen = l.items.filter((i) => !i.done);
    return tafelZeile(() => tafelEinkauf(l.id), h('span', { class: 'eintrag' }, h('b', {}, l.name), h('small', { class: 'zweizeilig' }, offen.length ? `Noch ${offen.length} Artikel: ${offen.slice(0, 8).map((i) => i.text).join(', ')}${offen.length > 8 ? ' …' : ''}` : l.items.length ? 'Alles im Wagen' : 'Leer')), symbol('rechts'));
  });
  const ferienDanach = d.vacations.find((f) => f.start > morgen);
  const bald = () => [
    ...d.events.filter((e) => e.start > morgen).map((e) => [e.start, e.startTime || '', e.title, e.birthday ? 'Geburtstag' : satz([namen(e.members), e.end !== e.start && endeText(e)]), e]),
    ...d.holidays.filter((f) => f.date > morgen).map((f) => [f.date, '', f.name, 'Feiertag']),
    ...(ferienDanach ? [[ferienDanach.start, '', ferienDanach.name, `Schulferien bis ${tagKurz(ferienDanach.end)}`]] : []),
  ].sort((a, b) => `${a[0]} ${a[1]}`.localeCompare(`${b[0]} ${b[1]}`)).map(([tag, zeit, text, dazu, e]) => bunt(e, tafelZeile(e && (() => tafelTerminDetail(e)),
    h('span', { class: 'zeit' }, tagMini(tag), zeit && h('small', {}, zeit)), h('span', { class: 'eintrag' }, h('b', {}, text), h('small', {}, dazu)), e && wetterSymbol(e, tag))));

  // Was in den Dialog kommt, wenn der Platz nicht reicht.
  tafel.alle = { Heute: () => am(heute).map((e) => tafelTermin(e, heute, klasse(e))), Morgen: morgens, [schulTitel]: schulZeilen, Aufgaben: aufgaben, Pinnwand: () => d.notes.map(zettel), Demnächst: bald };
  const zettelHier = d.notes.length > 3 || d.lists.length ? 2 : 3;
  const pinnwand = d.notes.length > 0 && tafelTeil('Pinnwand', h('ul', { class: 't-termine' }, d.notes.slice(0, zettelHier).map(zettel)), d.notes.length > zettelHier && tafelRest('Pinnwand', d.notes.length - zettelHier));
  // Ohne Schule ist in der Mitte Platz fuer die Pinnwand, dann bekommt "Demnaechst" die rechte Spalte.
  const schulfrei = !schulZeilen().length;
  const spalte = (...teile) => h('div', { class: 't-spalte' }, teile);
  return [
    spalte(tafelTeil('Heute', infos, zeigbar.length ? h('ul', { class: 't-termine' }, zeigbar.map((e) => tafelTermin(e, heute, klasse(e)))) : h('p', { class: 'leise' }, vorbei.length ? 'Für heute ist alles vorbei.' : 'Heute stehen keine Termine an.'),
      termine.length > zeigbar.length && tafelRest('Heute', termine.length - zeigbar.length)),
    am(morgen).length > 0 && tafelTeil('Morgen', tafelListe('Morgen', morgens, 4))),
    spalte(!schulfrei && tafelTeil(schulTitel, tafelListe(schulTitel, schulZeilen, 6)),
      tafelTeil('Aufgaben', aufgaben().length ? tafelListe('Aufgaben', aufgaben, einkauf.length ? 5 : 6) : h('p', { class: 'leise' }, 'Für heute ist nichts offen.'),
        spaeter > 0 && h('button', { class: 't-mehr', type: 'button', id: 't-alle-aufgaben', onclick: zeigeTafelAufgaben }, spaeter === 1 ? 'Alle Aufgaben, 1 weitere' : `Alle Aufgaben, ${spaeter} weitere`)),
      einkauf.length > 0 && tafelTeil('Einkauf', h('ul', { class: 't-liste' }, einkauf)), schulfrei && pinnwand),
    spalte(bald().length > 0 && tafelTeil('Demnächst', tafelListe('Demnächst', bald, schulfrei ? 8 : 8 - Math.min(d.notes.length, 3))), !schulfrei && pinnwand),
  ];
}
const namen = (ids) => personen(ids).map((m) => m.name).join(', ');
const tagMini = (tag) => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }).format(alsDatum(tag)).replace(',', '');
const ueberfaelligSeit = (t, heute) => `Überfällig seit ${t.due === heute ? t.dueTime : tagText(t.due).replace('Gestern', 'gestern')}`;
function wetterSymbol(e, tag) {
  const d = wetterZu(e)?.days.find((x) => x.date === tag);
  return d && h('span', { class: 't-klein', role: 'img', 'aria-label': `Vorhersage: ${wetterlage(d.code, d.day)[0]}, ${wetterWerte(d)}` }, symbol(wetterlage(d.code, d.day)[1]), grad(d.max));
}

// ---------- Aufgaben ----------
const tafelSpaet = (t, heute, uhr) => Boolean(t.due) && (t.due < heute || (t.due === heute && Boolean(t.dueTime) && t.dueTime < uhr));
function zeigeTafelAufgaben() {
  Object.assign(tafel, { monat: null, woche: null, kontakte: false, aufgaben: true, plan: null });
  merkeWechsel();
  tafel.zeichne();
  scrollTo(0, 0);
}
// Eine Spalte je Person, dazu eine fuer Aufgaben ohne Zustaendige. Nur zum Ansehen, abgehakt wird in der App.
function tafelAufgaben(d, heute, uhr) {
  const sonntag = plusTage(montagVon(heute), 6);
  const GRUPPEN = [['ueberfaellig', 'Überfällig'], ['heute', 'Heute'], ['woche', 'Diese Woche'], ['spaeter', 'Später'], ['ohne', 'Ohne Datum'], ['erledigt', 'Heute erledigt']];
  const gruppe = (t) => (tafelSpaet(t, heute, uhr) ? 'ueberfaellig' : !t.due ? 'ohne' : t.due === heute ? 'heute' : t.due <= sonntag ? 'woche' : 'spaeter');
  const wann = (t, g) => (g === 'ueberfaellig' ? `seit ${t.due === heute ? t.dueTime : tagText(t.due).replace('Gestern', 'gestern')}` : g === 'erledigt' ? '' : satz([g !== 'heute' && t.due && tagText(t.due), t.dueTime && `${t.due === heute ? 'bis ' : ''}${t.dueTime}`, t.repeat && wiederholungText(t.repeat)]));
  const spalte = (id, titel, wer, farbe) => {
    const meine = (t) => (id ? t.assignees.includes(id) : !t.assignees.length);
    const [offen, fertig] = [d.todos.filter(meine), (d.todosDone || []).filter(meine)];
    if (!id && !offen.length && !fertig.length) return null;
    const alle = offen.filter((t) => t.due && t.due <= heute).length + fertig.length;
    const zeile = (t, g) => h('li', {}, h('button', { type: 'button', id: `t-aufgabe-${id}-${t.id}${g === 'erledigt' ? '-fertig' : ''}`, onclick: () => tafelAufgabeDetail(t) }, g === 'erledigt' && symbol('aufgaben'), h('span', { class: 'eintrag' }, h('b', {}, t.title), wann(t, g) && h('small', {}, wann(t, g)))));
    return h('section', { class: 't-person', 'aria-label': `Aufgaben: ${titel}` }, h('header', { 'data-farbe': farbe }, wer, h('h2', {}, titel), alle > 0 && h('small', { 'aria-label': `Heute ${fertig.length} von ${alle} erledigt` }, `${fertig.length} von ${alle}`)),
      GRUPPEN.map(([g, name]) => {
        const zeilen = (g === 'erledigt' ? fertig : offen.filter((t) => gruppe(t) === g)).map((t) => zeile(t, g));
        return zeilen.length > 0 && h('div', { class: `t-${g}` }, h('h3', {}, name), h('ul', {}, zeilen));
      }), !offen.length && h('p', { class: 'leise' }, fertig.length ? 'Alles erledigt.' : 'Nichts offen.'));
  };
  return h('div', { class: 't-aufgaben' }, spalte(0, 'Für alle', null, null), d.members.map((m) => spalte(m.id, m.name, kreis(m), m.color)));
}

// ---------- Kalender ----------
const monatPlus = (monat, n) => { const [j, m] = monat.split('-').map(Number); return monatVon(alsTag(new Date(j, m - 1 + n, 1))); };
function zeigeTafelMonat(monat) {
  Object.assign(tafel, { monat, woche: null, kontakte: false, aufgaben: false, plan: null });
  merkeWechsel();
  tafel.zeichne();
  if (monat && tafel.kalender?.month !== monat) ladeTafelMonat();
}
// Die Woche nutzt die Daten des Monats, in dem ihr Montag liegt. Sie reichen immer bis zum Sonntag.
function zeigeTafelWoche(tag) {
  const montag = montagVon(tag);
  Object.assign(tafel, { monat: monatVon(montag), woche: montag, kontakte: false, aufgaben: false, plan: null });
  merkeWechsel();
  tafel.zeichne();
  if (tafel.kalender?.month !== tafel.monat) ladeTafelMonat();
}
function zeigeTafelKalender(tag) { if (tafelAlsWoche()) zeigeTafelWoche(tag); else zeigeTafelMonat(monatVon(tag)); }
// Umschalter zwischen Monat und Woche. Die Woche bleibt in der Naehe dessen, was gerade zu sehen ist.
function tafelArt(heute) {
  const knopf = (id, text, an, tun) => h('button', { class: 'chip', type: 'button', id, 'aria-pressed': String(an), onclick: () => { setzeTafelAlsWoche(id === 't-als-woche'); tun(); } }, text);
  const mitte = tafel.woche ? plusTage(tafel.woche, 3) : tafel.plan && plusTage(tafel.plan, 3);
  const gemeint = tafel.woche || tafel.plan || (tafel.monat === monatVon(heute) ? heute : `${tafel.monat}-01`);
  return h('div', { class: 't-art', role: 'group', 'aria-label': 'Darstellung' }, knopf('t-als-monat', 'Monat', !tafel.woche && !tafel.plan, () => zeigeTafelMonat(mitte ? monatVon(mitte) : tafel.monat)),
    knopf('t-als-woche', 'Woche', Boolean(tafel.woche), () => zeigeTafelWoche(gemeint)),
    tafel.daten.school.members.length > 0 && h('button', { class: 'chip', type: 'button', id: 't-als-plan', 'aria-pressed': String(Boolean(tafel.plan)), onclick: () => zeigeTafelPlan(gemeint) }, 'Stundenplan'));
}
async function ladeTafelMonat() {
  const monat = tafel.monat;
  try {
    const k = await api('GET', `board/calendar?month=${monat}`);
    // Wer inzwischen weitergeblaettert hat, wartet auf einen anderen Monat.
    if (tafel.monat !== monat) return;
    tafel.kalender = k;
  } catch (err) {
    if (err.status === 401) return trenneTafel();
    if (tafel.kalender?.month !== monat) tafel.kalender = { month: monat, fehler: err.message };
  }
  tafel.zeichne?.();
}
const tafelTermineAm = (tag) => (tafel.kalender?.events || []).filter((e) => e.start <= tag && e.end >= tag);
const tafelFrei = (tag) => [(tafel.kalender?.holidays || []).find((f) => f.date === tag), (tafel.kalender?.vacations || []).find((f) => f.start <= tag && f.end >= tag)];
// Behaelt auch unsichtbar seinen Platz, sonst springt der Kalender beim Blaettern.
const tafelHeute = (sichtbar, onclick) => h('button', { class: `knopf${sichtbar ? '' : ' t-haltplatz'}`, type: 'button', id: 't-heute', disabled: !sichtbar, onclick }, 'Heute');
function tafelMonat(inhalt, heute) {
  const monat = tafel.monat;
  const wochen = tafelWochen();
  const versatz = wochen ? 1 : 0;
  const dieser = monatVon(heute);
  const k = tafel.kalender?.month === monat ? tafel.kalender : null;
  const pfeil = (id, text, bild, ziel, aus) => h('button', { class: 'mehr', type: 'button', id, 'aria-label': text, disabled: aus, onclick: () => zeigeTafelMonat(ziel) }, symbol(bild));
  const leiste = h('div', { class: 't-monatsleiste' },
    pfeil('t-vor', 'Voriger Monat', 'links', monatPlus(monat, -1), monat <= monatPlus(dieser, -MONATE_ZURUECK)),
    h('h2', { 'aria-live': 'polite' }, new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(alsDatum(`${monat}-01`))),
    pfeil('t-nach', 'Nächster Monat', 'rechts', monatPlus(monat, 1), monat >= monatPlus(dieser, MONATE_VOR)),
    tafelHeute(monat !== dieser, () => zeigeTafelMonat(dieser)),
    h('label', { class: 't-kwschalter' }, 'Kalenderwochen', h('input', { type: 'checkbox', role: 'switch', class: 'schieber', id: 't-kw', checked: wochen, onchange: (e) => { setzeTafelWochen(e.target.checked); tafel.zeichne(); } })), tafelArt(heute));
  if (k?.fehler) return ersetze(inhalt, leiste, h('p', { class: 'leise' }, k.fehler));
  const zellen = monatsRaster(monat).map((tag, i) => {
    const [feiertag, ferien] = tafelFrei(tag);
    const n = tafelTermineAm(tag).length;
    return setze(h('button', { type: 'button', id: `t-tag-${tag}`, class: `t-tag${monatVon(tag) !== monat ? ' fremd' : ''}${tag === heute ? ' heute' : ''}${feiertag ? ' feiertag' : ''}${ferien ? ' ferien' : ''}`,
      'aria-label': `${langerTag(tag)}, ${n === 0 ? 'keine Termine' : n === 1 ? '1 Termin' : `${n} Termine`}${feiertag ? `, ${feiertag.name}` : ''}${ferien ? `, ${ferien.name}` : ''}`, onclick: () => tafelTag(tag) },
    h('span', { class: 'zahl' }, String(Number(tag.slice(8)))), feiertag && h('small', {}, feiertag.name)), Math.floor(i / 7), i % 7 + versatz);
  });
  const wochenzahlen = wochen ? monatsRaster(monat).filter((_, i) => i % 7 === 0).map((tag, w) => setze(wochenZahl(tag), w, 0)) : [];
  const raster = h('div', { class: `t-monat${wochen ? ' mitkw' : ''}`, 'aria-busy': String(!k) }, wochen && h('span', { class: 'wochentag', 'aria-hidden': 'true' }, 'KW'), TAGE.map((t) => h('span', { class: 'wochentag', 'aria-hidden': 'true' }, t.slice(0, 2))), wochenzahlen, zellen);
  ersetze(inhalt, leiste, raster);
  mitWischen(raster, (n) => { const ziel = monatPlus(tafel.monat, n); if (ziel < monatPlus(dieser, -MONATE_ZURUECK) || ziel > monatPlus(dieser, MONATE_VOR)) return false; zeigeTafelMonat(ziel); return true; }, () => inhalt.querySelector('.t-monat'));
  if (!k) return;
  raster.append(...monatsBalken(versatz, zellen, { monat, events: k.events, mitUhr: true, ferienVon: (tag) => tafelFrei(tag)[1], eng: true }));
  // Volle Wochen bekommen den Platz der ruhigen. Passt auch die vollste in eine gleich hohe Zeile, bleiben alle gleich.
  // Reicht es fuer alle zusammen nicht, ruecken die Zeilen enger. Erst danach laesst sich die Seite schieben.
  const hoehen = zellen.filter((_, i) => i % 7 === 0).map((z) => parseFloat(getComputedStyle(z).minHeight));
  const unten = parseFloat(getComputedStyle(raster.closest('.tafel')).paddingBottom);
  const platz = innerHeight - unten - 2 - (raster.getBoundingClientRect().top + scrollY) - raster.querySelector('.wochentag').offsetHeight;
  raster.classList.toggle('gleich', Math.max(...hoehen) * hoehen.length <= platz);
  raster.classList.toggle('dicht', hoehen.reduce((a, b) => a + b) > platz);
}
function tafelWoche(inhalt, heute, uhr) {
  const k = tafel.kalender?.month === tafel.monat ? tafel.kalender : null;
  const dieser = monatVon(heute);
  const geht = (montag) => monatVon(montag) >= monatPlus(dieser, -MONATE_ZURUECK) && monatVon(montag) <= monatPlus(dieser, MONATE_VOR);
  const pfeil = (id, text, bild, n) => h('button', { class: 'mehr', type: 'button', id, 'aria-label': text, disabled: !geht(plusTage(tafel.woche, n)), onclick: () => zeigeTafelWoche(plusTage(tafel.woche, n)) }, symbol(bild));
  const leiste = h('div', { class: 't-monatsleiste' }, pfeil('t-vor', 'Vorige Woche', 'links', -7), h('h2', { 'aria-live': 'polite' }, wochenName(tafel.woche, true)), pfeil('t-nach', 'Nächste Woche', 'rechts', 7),
    tafelHeute(tafel.woche !== montagVon(heute), () => zeigeTafelWoche(heute)), tafelArt(heute));
  if (k?.fehler) return ersetze(inhalt, leiste, h('p', { class: 'leise' }, k.fehler));
  const raster = wochenRaster({ tage: wochenTage(tafel.woche), events: k?.events || [], heute, uhr, frei: tafelFrei, aufTermin: tafelTerminDetail, aufTag: tafelTag, zeilen: 1.7, gross: true, mindest: 40 });
  raster.setAttribute('aria-busy', String(!k));
  ersetze(inhalt, leiste, raster);
  mitWischen(raster, (n) => { const ziel = plusTage(tafel.woche, 7 * n); if (!geht(ziel)) return false; zeigeTafelWoche(ziel); return true; }, () => inhalt.querySelector('.wraster'));
}

// ---------- Stundenplan ----------
// Nur zum Ansehen. Am Wochenende ist die kommende Woche gemeint.
function zeigeTafelPlan(tag, person = tafel.planPerson) {
  const montag = montagVon([6, 0].includes(alsDatum(tag).getDay()) ? plusTage(tag, 2) : tag);
  Object.assign(tafel, { monat: null, woche: null, kontakte: false, aufgaben: false, plan: montag, planPerson: person });
  merkeWechsel();
  tafel.zeichne();
  if (tafel.schule?.from !== montag) ladeTafelPlan();
}
async function ladeTafelPlan() {
  const montag = tafel.plan;
  try {
    const { school } = await api('GET', `board/timetable?from=${montag}`);
    if (tafel.plan !== montag) return;
    tafel.schule = school;
  } catch (err) {
    if (err.status === 401) return trenneTafel();
    if (tafel.plan === montag && tafel.schule?.from !== montag) tafel.schule = { from: montag, fehler: err.message };
  }
  tafel.zeichne?.();
}
// Kein Auswahlfeld des Geraets: Die Tafel zeichnet jede Minute neu und wuerde es dabei zuklappen.
function tafelPlanMenue(anker, kinder) {
  const d = h('dialog', { class: 'menue t-planmenue', 'aria-label': 'Stundenplan von', onclick: (e) => { if (e.target === d) d.close(); }, onclose: () => d.remove() }, h('ul', {}, kinder.map((m) =>
    h('li', {}, h('button', { type: 'button', id: `t-plan-${m.id}`, 'aria-pressed': String(m.id === tafel.planPerson), onclick: () => { d.close(); tafel.planPerson = m.id; tafel.zeichne(); } }, kreis(m), h('span', {}, m.name))))));
  const feld = anker.getBoundingClientRect();
  d.style.setProperty('--oben', `${Math.round(feld.bottom + 6)}px`);
  d.style.setProperty('--links', `${Math.round(Math.max(8, Math.min(feld.left, document.documentElement.clientWidth - 232)))}px`);
  d.style.setProperty('--breite', `${Math.round(feld.width)}px`);
  merkeWechsel(1);
  document.body.append(d);
  d.showModal();
  d.querySelector('[aria-pressed=true]').focus();
}
function tafelPlan(inhalt, heute) {
  const montag = tafel.plan;
  const diese = montagVon([6, 0].includes(alsDatum(heute).getDay()) ? plusTage(heute, 2) : heute);
  const dieser = monatVon(heute);
  const geht = (ziel) => monatVon(ziel) >= monatPlus(dieser, -MONATE_ZURUECK) && monatVon(ziel) <= monatPlus(dieser, MONATE_VOR);
  const pfeil = (id, text, bild, n) => h('button', { class: 'mehr', type: 'button', id, 'aria-label': text, disabled: !geht(plusTage(montag, n)), onclick: () => zeigeTafelPlan(plusTage(montag, n)) }, symbol(bild));
  const mitPlan = personen(tafel.daten.school.members);
  if (!mitPlan.some((m) => m.id === tafel.planPerson)) tafel.planPerson = mitPlan[0]?.id;
  const wer = tafel.planPerson;
  const gewaehlt = mitPlan.find((m) => m.id === wer);
  const wahl = gewaehlt && h('button', { class: 'chip t-planwahl', type: 'button', id: 't-planwahl', 'aria-haspopup': 'dialog', 'aria-label': `Stundenplan von ${gewaehlt.name}, Kind wählen`, onclick: (e) => tafelPlanMenue(e.currentTarget, mitPlan) },
    kreis(gewaehlt), h('span', {}, gewaehlt.name), symbol('runter'));
  const leiste = h('div', { class: 't-monatsleiste' }, pfeil('t-vor', 'Vorige Woche', 'links', -7), h('h2', { 'aria-live': 'polite' }, wochenName(montag, true)), pfeil('t-nach', 'Nächste Woche', 'rechts', 7),
    tafelHeute(montag !== diese, () => zeigeTafelPlan(heute)), wahl, tafelArt(heute));
  const s = tafel.schule?.from === montag ? tafel.schule : null;
  if (s?.fehler) return ersetze(inhalt, leiste, h('p', { class: 'leise' }, s.fehler));
  const tage = SCHULTAGE.map((_, i) => plusTage(montag, i));
  const hole = (t) => s?.days.find((x) => x.memberId === wer && x.date === t) || { free: null, lessons: [] };
  const alle = tage.flatMap((t) => hole(t).lessons);
  const nummern = [...new Set(alle.map((x) => x.period))].sort((a, b) => a - b);
  const plan = h('div', { class: 't-plan', 'aria-busy': String(!s) }, h('div', { class: 'woche' }, h('span', {}),
    tage.map((t, i) => h('span', { class: `wochenkopf${t === heute ? ' heute' : ''}` }, SCHULTAGE[i], h('small', {}, hole(t).free || new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' }).format(alsDatum(t))))),
    nummern.map((n) => { const z = alle.find((x) => x.period === n); return [h('span', { class: 'zeit' }, z.start, h('small', {}, z.end)),
      tage.map((t) => { const x = hole(t).lessons.find((y) => y.period === n); return x ? stundeZeile(x, wer, t, false) : h('span', { class: 'leer' }); })]; })),
  s && !nummern.length && h('p', { class: 'leise' }, 'In dieser Woche ist kein Unterricht.'));
  ersetze(inhalt, leiste, plan);
  mitWischen(plan, (n) => { const ziel = plusTage(montag, 7 * n); if (!geht(ziel)) return false; zeigeTafelPlan(ziel); return true; }, () => inhalt.querySelector('.t-plan'));
}
function tafelTag(tag) {
  const el = h('div', { class: 'stapel t-alle' });
  const d = dialog(langerTag(tag), el, 'Schließen');
  const pruefe = () => {
    const termine = tafelTermineAm(tag);
    ersetze(el, tagesInfo(...tafelFrei(tag), tag), termine.length ? h('ul', { class: 't-termine' }, termine.map((e) => tafelTermin(e, tag, ''))) : h('p', { class: 'leise' }, 'Keine Termine an diesem Tag.'));
  };
  pruefe();
  tafel.offen.add(pruefe);
  d.addEventListener('close', () => tafel.offen.delete(pruefe));
  regung();
}

// ---------- Einzelheiten ----------
// Bleibt aktuell, solange er offen ist: "finde" holt den Eintrag aus dem neuen Stand. Fehlt er dort, schliesst der Dialog.
function tafelDetail(finde, titel, baue, oben) {
  const erster = finde();
  if (!erster) return;
  const el = h('div', { class: 'stapel' });
  const d = dialog(titel(erster), [oben, el], 'Schließen');
  let stand;
  const pruefe = () => {
    const x = finde();
    if (!x) return d.close();
    const neu = JSON.stringify(x);
    if (neu === stand) return;
    stand = neu;
    d.querySelector('h2').textContent = titel(x);
    ersetze(el, baue(x));
  };
  pruefe();
  tafel.offen.add(pruefe);
  d.addEventListener('close', () => tafel.offen.delete(pruefe));
  regung();
}
function tafelAlle(titel) {
  const el = h('ul', { class: `t-alle ${['Heute', 'Pinnwand'].includes(titel) ? 't-termine' : 't-liste bunt'}` });
  const d = dialog(titel, el, 'Schließen');
  // Steht nichts mehr an, etwa nach Mitternacht, schliesst der Dialog.
  const pruefe = () => { const zeilen = tafel.alle[titel]?.() || []; if (zeilen.length) ersetze(el, zeilen); else d.close(); };
  pruefe();
  tafel.offen.add(pruefe);
  d.addEventListener('close', () => tafel.offen.delete(pruefe));
  regung();
}
// Mit Startadresse zeigt ein Fenster die Route, ohne sie oeffnet sich Google Maps und fragt nach dem Standort.
// Erst der Tipp schickt Start und Ziel an Google. Links zu Videotreffen im Feld "Ort" sind kein Ziel.
function tafelRoute(ort) {
  if (!ort?.trim() || ort.includes('://')) return null;
  if (!KARTE_IM_FENSTER || !tafel.daten.routeStart) return routeLink(ort, { class: 'knopf breit', id: 't-route' }, 'Route anzeigen');
  return h('button', { class: 'knopf breit', type: 'button', id: 't-route', onclick: () => tafelKarte(ort) }, symbol('route'), 'Route anzeigen');
}
// Immer die Webseite, auch auf Android und iPad: Sie nimmt den Start mit und zeigt die Fahrzeit nach Verkehrslage.
function routeLink(ort, attribute, text) {
  const start = tafel.daten.routeStart;
  return h('a', { ...attribute, target: '_blank', rel: 'noopener noreferrer',
    href: `${googleRoute(encodeURIComponent(ort.trim()))}${start ? `&origin=${encodeURIComponent(start)}` : ''}&travelmode=driving` }, symbol('route'), text);
}
function tafelKarte(ort) {
  const d = dialog(`Route: ${ort.trim()}`, [
    h('iframe', { class: 'kartenrahmen', title: 'Route bei Google Maps', src: `/karte.html#${new URLSearchParams({ von: tafel.daten.routeStart, nach: ort.trim() })}` }),
    h('div', { class: 'kartenfuss' }, h('p', { class: 'leise' }, 'Bleibt das Fenster leer oder erscheint die ganze Welt, öffne Google Maps.'), routeLink(ort, { class: 'knopf' }, 'In Google Maps öffnen')),
  ], 'Schließen');
  d.classList.add('ganz', 'karte-gross');
  regung();
}
function tafelTerminDetail({ id, start }) {
  const zeit = (tag, uhr) => [langerTag(tag), uhr].filter(Boolean).join(', ');
  tafelDetail(() => { const e = [...tafel.daten.events, ...(tafel.monat && tafel.kalender?.events || [])].find((x) => x.id === id && x.start === start); return e && { e, wetter: wetterZu(e), leute: zustand.members, start: tafel.daten.routeStart }; }, ({ e }) => e.title, ({ e }) => (e.birthday
    ? [angabe('Geburtstag', langerTag(e.start)), angabe('Notiz', e.note)]
    : [angabe('Beginn', zeit(e.start, e.startTime)), (e.end !== e.start || e.endTime) && angabe('Ende', zeit(e.end, e.endTime)),
      e.repeat && angabe('Wiederholung', satz([wiederholungText(e.repeat)])), angabe('Ort', e.place), tafelRoute(e.place), wetterAngabe(e), angabe('Für', namen(e.members)), angabe('Abholen', abholText(e)),
      angabe('Kategorie', e.category), e.lists?.length > 0 && angabe(e.lists.length === 1 ? 'Einkaufsliste' : 'Einkaufslisten', e.lists.map((l) => l.name).join(', ')), angabe('Notiz', e.note), e.files > 0 && h('p', { class: 'leise' }, e.files === 1 ? 'Dazu gibt es einen Anhang. Du findest ihn in der App.' : `Dazu gibt es ${e.files} Anhänge. Du findest sie in der App.`)]));
}
function tafelAufgabeDetail({ id }) {
  tafelDetail(() => { const t = [...tafel.daten.todos, ...(tafel.daten.todosDone || [])].find((x) => x.id === id); return t && { t, leute: zustand.members }; }, ({ t }) => t.title, ({ t }) => [
    angabe('Fällig', t.due ? satz([tagText(t.due), t.dueTime]) : 'Ohne Datum'), angabe('Zuständig', namen(t.assignees) || 'Alle'),
    t.repeat && angabe('Wiederholung', satz([wiederholungText(t.repeat, t.rotate)])), t.lists?.length > 0 && angabe(t.lists.length === 1 ? 'Einkaufsliste' : 'Einkaufslisten', t.lists.map((l) => l.name).join(', ')), angabe('Notiz', t.note)]);
}
function tafelZettelDetail({ id }) {
  tafelDetail(() => { const n = tafel.daten.notes.find((x) => x.id === id); return n && { n, leute: zustand.members }; }, ({ n }) => `${n.poll ? 'Abstimmung' : 'Zettel'} von ${autorVon(n).name}`, ({ n }) => {
    const dateien = n.files.map((f) => ({ ...f, url: `/api/board/files/${f.id}` }));
    const fotos = dateien.filter(istBild);
    const andere = dateien.filter((f) => !istBild(f));
    return [h('p', { class: 'leise' }, satz([zeitpunktText(n.createdAt), n.changedAt && 'geändert', n.expires && `bis ${tagKurz(n.expires)}`])), h('p', { class: `notiz${n.poll ? ' frage' : ''}` }, n.text),
      n.poll && h('ul', { class: 'zeilen' }, n.poll.options.map((o) => h('li', { class: 't-antwort' }, h('span', { class: 'eintrag' }, o.text, o.votes.length > 0 && h('small', {}, namen(o.votes))), h('span', { class: 'anzahl', 'aria-label': stimmenText(o.votes.length) }, String(o.votes.length))))),
      n.poll && h('p', { class: 'leise' }, 'Abstimmen kannst du in der App.'),
      fotos.length > 0 && h('div', { class: `zettelbilder${fotos.length === 1 ? ' eins' : ''}` }, fotos.map((f) => h('button', { class: 'zettelbild', type: 'button', 'aria-label': `${f.name} ansehen`, onclick: () => zeigeAnhang(f) }, h('img', { src: f.url, alt: '' })))),
      andere.length > 0 && h('ul', { class: 'zeilen' }, andere.map((f) => anhangZeile(f)))];
  });
}

// ---------- Kontakte ----------
// Nur, wenn es fuer diese Tafel eingeschaltet ist. Ohne Anrufknopf, eine Tafel an der Wand telefoniert nicht.
function zeigeTafelKontakte() {
  Object.assign(tafel, { monat: null, woche: null, aufgaben: false, kontakte: true, plan: null });
  merkeWechsel();
  tafel.zeichne();
  scrollTo(0, 0);
}
function tafelKontakte(alle) {
  if (!alle.length) return h('p', { class: 'leise' }, 'Noch keine Kontakte. Eintragen kannst du sie in der App unter „Familien-Infos“.');
  return h('ul', { class: 't-kontakte' }, alle.map((k) => h('li', {}, h('button', { type: 'button', id: `t-kontakt-${k.id}`, onclick: () => tafelKontaktDetail(k) },
    h('span', { class: 'eintrag' }, h('b', {}, k.name), h('span', {}, k.phone || k.phone2 || k.email || (k.website && webName(k.website)) || k.address), h('small', {}, dokumenteText(k)))))));
}
function tafelKontaktDetail({ id }) {
  tafelDetail(() => tafel.daten.contacts?.find((k) => k.id === id), (k) => k.name, (k) => [
    [k.phone, k.phone2].filter(Boolean).map((n) => h('p', { class: 't-nummer' }, n)), angabe('E-Mail', k.email), angabe('Adresse', k.address), angabe('Notiz', k.note), webKnopf(k),
    k.files.length > 0 && h('div', { class: 'anhaenge' }, h('p', { class: 'name' }, 'Dokumente'), h('ul', { class: 'zeilen' }, k.files.map((f) => anhangZeile({ ...f, url: `/api/board/files/${f.id}` }))))]);
}

// ---------- Einkauf ----------
// Meldungen stehen im Dialog, die Leiste am unteren Rand laege dahinter.
function tafelEinkauf(id) {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const sende = async (methode, pfad, daten) => {
    fehler.textContent = '';
    try { await api(methode, `board/${pfad}`, daten); } catch (err) { fehler.textContent = err.message; return false; } finally { ladeTafel(); }
    return true;
  };
  const eingabe = formular([h('div', {},
    h('input', { name: 'text', 'aria-label': 'Artikel', placeholder: 'Neuer Artikel', maxlength: 120, required: true, autocomplete: 'off', enterkeyhint: 'done' }),
    h('input', { name: 'amount', 'aria-label': 'Menge', placeholder: 'Menge', maxlength: 30, autocomplete: 'off', enterkeyhint: 'done' }),
    h('button', { class: 'knopf haupt', type: 'submit', 'aria-label': 'Artikel hinzufügen' }, symbol('plus')))], null, async (f) => {
    await api('POST', `board/lists/${id}/items`, f);
    eingabe.reset();
    eingabe.elements.text.focus();
    ladeTafel();
  });
  eingabe.classList.add('schnell');
  const zeile = (i) => hakenzeile({
    id: `t-artikel-${i.id}`, done: i.done, titel: i.amount ? `${i.text}, ${i.amount}` : i.text, bearbeiten: () => tafelArtikel(i),
    umschalten: async (an) => {
      i.done = an;
      tafel.zeichne();
      if (!await sende('PUT', `items/${i.id}/done`, { done: an })) { i.done = !an; tafel.zeichne?.(); }
    },
  });
  tafelDetail(() => tafel.daten.lists.find((l) => l.id === id), (l) => l.name, (l) => {
    const offen = l.items.filter((i) => !i.done);
    const imWagen = l.items.filter((i) => i.done);
    return [!l.items.length && h('p', { class: 'leise' }, 'Noch keine Artikel. Trage den ersten ein.'), l.items.length > 0 && !offen.length && h('p', { class: 'leise' }, 'Alles im Wagen.'),
      abschnitt(`Noch ${offen.length} Artikel`, offen.map(zeile)), abschnitt('Im Wagen', imWagen.map(zeile), 'leise'),
      imWagen.length > 0 && h('button', { class: 'knopf breit', type: 'button', onclick: () => sende('POST', `lists/${id}/clear`) }, 'Abgehakte entfernen')];
  }, [eingabe, fehler]);
}
function tafelArtikel(i) {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const d = dialog('Artikel bearbeiten', [
    formular([feld('Artikel', { name: 'text', required: true, maxlength: 120, autocomplete: 'off', value: i.text }), feld('Menge', { name: 'amount', maxlength: 30, autocomplete: 'off', value: i.amount })],
      senden('Speichern'), async (f) => { await api('PUT', `board/items/${i.id}`, f); d.close(); ladeTafel(); }),
    h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
      if (!confirm(`„${i.text}“ löschen?`)) return;
      try { await api('DELETE', `board/items/${i.id}`); d.close(); ladeTafel(); } catch (err) { fehler.textContent = err.message; }
    } }, 'Artikel löschen'), fehler]);
}

// ---------- Verwaltung ----------
function ansichtTafeln() {
  const inhalt = h('div', { class: 'stapel' });
  zustand.neuZeichnen = () => {
    const l = zustand.boards;
    if (!l) return ersetze(inhalt, h('p', { class: 'leise' }, 'Wird geladen …'));
    ersetze(inhalt, l.length
      ? h('ul', { class: 'zeilen' }, l.map((b) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `tafel-${b.id}`, onclick: () => tafelBearbeiten(b) }, h('span', { class: 'eintrag' }, h('b', {}, b.name), h('small', {}, satz([tafelStand(b), b.contacts && 'Mit Kontakten']))), symbol('rechts')))))
      : h('p', { class: 'leise' }, 'Noch keine Tafel. Tippe auf „Neu“, um ein Tablet zu verbinden.'),
    l.length > 0 && h('section', { class: 'gruppe' }, h('h2', {}, 'Für alle Tafeln'), h('ul', { class: 'zeilen' }, h('li', {}, h('button', { class: 'liste', type: 'button', id: 'startadresse', onclick: startadresseDialog },
      h('span', { class: 'eintrag' }, h('b', {}, 'Startadresse für Routen'), h('small', {}, zustand.routeStart || 'Nicht eingetragen')), symbol('rechts'))))),
    h('p', { class: 'leise' }, 'Eine Familientafel zeigt auf einem Tablet im Haus Termine, Schule, Aufgaben, Pinnwand und Wetter, ohne Anmeldung. Antippen zeigt die Einzelheiten samt Notizen.'),
    h('p', { class: 'leise' }, 'Private Termine erscheinen dort nie. Andere kannst du am Termin mit „Nicht auf der Familientafel zeigen“ ausblenden, Aufgaben ebenso.'),
    h('p', { class: 'leise' }, 'Einkaufslisten erscheinen nur, wenn du sie unter „Listen“ beim Bearbeiten der Liste freigibst. Ihre Artikel kann dann jeder am Tablet ändern.'),
    h('p', { class: 'leise' }, 'Kontakte erscheinen nur, wenn du sie für eine Tafel einschaltest. Tippe dazu auf die Tafel.'));
  };
  zustand.neuZeichnen();
  lade('boards');
  return [zurVerwaltung(), kopf('Familientafeln', kopfKnopf('Neu', 'haupt', () => tafelBearbeiten()), 'h-tafel'), inhalt];
}
function startadresseDialog() {
  const d = dialog('Startadresse für Routen', formular([
    h('p', { class: 'leise' }, 'Von hier aus rechnet „Route anzeigen“ an Terminen auf der Tafel. Ohne Adresse fragt Google Maps nach dem Standort.'),
    feld('Adresse', { name: 'address', maxlength: 200, autocomplete: 'off', autofocus: desktop.matches, placeholder: 'Straße 1, 12345 Ort', value: zustand.routeStart || '' }, 'Wer auf der Tafel „Route anzeigen“ antippt, schickt diese Adresse und den Ort des Termins an Google.'),
  ], senden('Speichern'), async (f) => { await api('PUT', 'route-start', { address: f.address }); d.close(); melde('Gespeichert.'); await lade('boards'); }), undefined, 'h-tafel');
}
const tafelStand = (b) => satz([b.online ? 'Online' : b.connected ? (b.lastSeen ? `Zuletzt online: ${zeitpunktText(b.lastSeen)}` : 'Verbunden') : !b.codeUntil && 'Noch nicht verbunden', b.codeUntil && `Code gilt bis ${zeitpunktText(b.codeUntil).split(', ').at(-1)}`]);
function zeigeCode({ code, until }) {
  dialog('Code für die Tafel', [
    h('p', { class: 't-code', 'aria-label': [...code].join(' ') }, `${code.slice(0, 4)} ${code.slice(4)}`),
    h('ol', {}, h('li', {}, `Auf dem Tablet ${location.host} öffnen.`), h('li', {}, 'Unter der Anmeldung auf „Als Familientafel verbinden“ tippen.'), h('li', {}, 'Diesen Code eingeben.')),
    h('p', { class: 'leise' }, `Der Code gilt einmal und bis ${zeitpunktText(until).split(', ').at(-1)}.`),
  ], 'Schließen', 'h-tafel');
}
function tafelBearbeiten(b) {
  const d = dialog(b ? 'Tafel bearbeiten' : 'Neue Tafel', [
    b && h('p', { class: 'leise' }, tafelStand(b)),
    formular([feld('Name', { name: 'name', required: true, maxlength: 40, autocomplete: 'off', autofocus: !b, placeholder: 'z. B. Flur', value: b?.name || '' }),
      h('div', { class: 'karte zugang' }, schalterzeile({ name: 'contacts', checked: Boolean(b?.contacts) }, 'Kontakte zeigen', 'Mit Nummern, Notizen und Dokumenten, sichtbar auch für Besuch. Kontakte nur für Erwachsene erscheinen nie.'))],
      senden(b ? 'Speichern' : 'Code erzeugen'), async (f) => {
        const antwort = await api(b ? 'PUT' : 'POST', b ? `boards/${b.id}` : 'boards', { name: f.name, contacts: Boolean(f.contacts) });
        d.close();
        await lade('boards');
        if (!b) zeigeCode(antwort);
      }),
    b && h('button', { class: 'knopf breit', type: 'button', onclick: async () => {
      if (b.connected && !confirm(`Neuen Code für „${b.name}“ erzeugen? Das bisherige Gerät wird getrennt, sobald der Code eingegeben ist.`)) return;
      try { const code = await api('POST', `boards/${b.id}/code`); d.close(); await lade('boards'); zeigeCode(code); } catch (err) { melde(err.message); }
    } }, b.connected ? 'Anderes Gerät verbinden' : 'Neuen Code erzeugen'),
    b && loeschKnopf('Trennen und löschen', `„${b.name}“ trennen und löschen? Das Gerät zeigt danach wieder die Anmeldung.`, `boards/${b.id}`, 'boards', () => d),
  ].filter(Boolean));
}
