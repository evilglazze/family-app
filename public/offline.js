'use strict';
// Offline-Ansicht: letzter Stand auf dem Geraet, Hinweis oben, Einkaufshaken zum Nachreichen.
// Die Dateien der App selbst haelt sw.js vor. Hier liegen nur Daten der angemeldeten Person.

const offline = { an: false, stand: 0, vorrat: null, haken: new Map(), frist: 15000 };
const SPEICHER = 'familie-daten';
const START_FRIST = 4000;

// Alle Zugriffe laufen nacheinander, damit Loeschen beim Abmelden immer gilt.
let speicherKette = Promise.resolve();
function speicher(arbeit) {
  const lauf = speicherKette.then(async () => (window.caches ? arbeit(await caches.open(SPEICHER)) : null)).catch(() => null);
  speicherKette = lauf;
  return lauf;
}
const lies = (name) => speicher(async (c) => (await c.match(`/${name}`))?.json() ?? null);
// Schreibt nur, solange dieselbe Person angemeldet ist.
const schreib = (name, wer, inhalt) => speicher((c) => (zustand.me?.id === wer ? c.put(`/${name}`, new Response(JSON.stringify(inhalt))) : null));

function vergiss() {
  clearTimeout(standUhr);
  offline.vorrat = null;
  offline.stand = 0;
  offline.haken.clear();
  ohneAntwort.clear();
  return speicher(() => caches.delete(SPEICHER));
}

// ---------- Stand sichern ----------
let standUhr;
function sichereStand() {
  clearTimeout(standUhr);
  standUhr = setTimeout(async () => {
    const wer = zustand.me?.id;
    if (!wer || offline.an) return;
    try {
      const heute = alsTag(new Date());
      const [j, m] = heute.split('-').map(Number);
      const from = monatsRaster(monatVon(alsTag(new Date(j, m - 2, 1))))[0];
      // Reicht auch fuer die Terminliste ueber 3 Monate, wenn der Stand ein paar Tage alt ist.
      const to = monatsRaster(monatVon(plusTage(heute, 98))).at(-1);
      const montag = montagVon(heute);
      const [termine, { school }] = await Promise.all([api('GET', `events?from=${from}&to=${to}`), api('GET', `timetable?from=${montag}&to=${plusTage(montag, 25)}`)]);
      if (zustand.me?.id !== wer) return;
      offline.vorrat = { ...termine, from, to, school };
      offline.stand = Date.now();
      const { me, push, sharedColor, members, lists, packs, todos, notes, infos, categories } = zustand;
      await schreib('stand', wer, { me, push, sharedColor, members, lists, packs, todos, notes, infos, categories, vorrat: offline.vorrat, stand: offline.stand });
    } catch { /* naechster Versuch bei der naechsten Aenderung */ }
  }, 1500);
}

// Passende Tage aus dem Vorrat. Fehlt ein Teil des Zeitraums, gilt er als nicht verfuegbar.
function vorratTermine(von, bis) {
  const v = offline.vorrat;
  if (!v || von < v.from || bis > v.to) return null;
  const imZeitraum = (x) => x.start <= bis && x.end >= von;
  return { events: v.events.filter(imZeitraum), holidays: v.holidays.filter((f) => f.date >= von && f.date <= bis), vacations: v.vacations.filter(imZeitraum) };
}
function vorratSchule(from, to) {
  const s = offline.vorrat?.school;
  return !s || from < s.from || to > s.to ? null : { ...s, from, to, days: s.days.filter((d) => d.date >= from && d.date <= to) };
}
// Offline sofort aus dem Vorrat, sonst vom Server und nur bei Verbindungsfehler aus dem Vorrat.
async function mitVorrat(abruf, vorrat) {
  const ersatz = (err) => { const daten = vorrat(); if (daten) return daten; throw err; };
  if (offline.an) return ersatz(new Error('offline'));
  try { return await abruf(); } catch (err) { if (!err.keineVerbindung) throw err; return ersatz(err); }
}

// ---------- Einkaufshaken ----------
const speichereHaken = () => { const wer = zustand.me?.id; return wer && schreib('haken', wer, { wer, haken: [...offline.haken] }); };
function merkeHaken(id, done) {
  offline.haken.set(id, done);
  zeichneOffline();
  return speichereHaken();
}
function mitHaken(lists) {
  for (const l of lists) for (const i of l.items) if (offline.haken.has(i.id)) i.done = offline.haken.get(i.id);
  return lists;
}

// Reicht gemerkte Haken nach. Ohne Verbindung bleiben sie stehen, abgelehnte (Artikel weg) verfallen.
let nachreichen = null;
function reicheNach() {
  return nachreichen ||= (async () => {
    let gesendet = 0;
    let problem = '';
    while (offline.haken.size && zustand.me) {
      const [id, done] = offline.haken.entries().next().value;
      try { await api('PUT', `shopping/items/${id}/done`, { done }, {}, offline.frist); gesendet += 1; }
      catch (err) {
        if (err.keineVerbindung || !(err.status >= 400 && err.status < 500)) { problem = err.keineVerbindung ? '' : err.message; break; }
        problem = err.message;
      }
      // Wurde inzwischen neu getippt, geht der neue Zustand noch hinterher.
      if (offline.haken.get(id) === done) offline.haken.delete(id);
      await speichereHaken();
    }
    zeichneOffline();
    return { gesendet, problem };
  })().finally(() => { nachreichen = null; });
}

// ---------- Hinweis und Wechsel ----------
function zeichneOffline() {
  zeichneVersion();
  const el = document.getElementById('offline');
  el.hidden = !offline.an || !zustand.me;
  if (el.hidden) return el.replaceChildren();
  const n = offline.haken.size;
  const text = [
    offline.stand ? `Stand: ${zeitpunktText(offline.stand)}.` : '',
    n ? `${n === 1 ? '1 Haken wird' : `${n} Haken werden`} nachgereicht, sobald du wieder verbunden bist.` : 'Nur zum Ansehen. Einkaufslisten kannst du abhaken.',
  ].filter(Boolean).join(' ');
  // Nur bei Aenderung austauschen, sonst liest ein Vorleseprogramm den Hinweis immer wieder vor.
  const titel = navigator.onLine ? 'Offline: Family App nicht erreichbar' : 'Du bist offline';
  if (el.textContent !== titel + text) el.replaceChildren(h('div', {}, symbol('offline'), h('p', {}, h('b', {}, titel), h('small', {}, text))));
}

function geheOffline() {
  clearTimeout(pruefUhr);
  pruefUhr = null;
  if (offline.an || !zustand.me) return;
  offline.an = true;
  probiereWeiter(5000);
  zeichneOffline();
  zustand.neuZeichnen();
  lade('events');
  lade('timetable');
}

// Solange die App zu sehen und offline ist, fragt sie selbst nach: die erste Minute alle 5 Sekunden, danach alle 15.
let probeUhr = null;
function probiereWeiter(ms, seit = Date.now()) {
  clearTimeout(probeUhr);
  probeUhr = setTimeout(async () => {
    if (!offline.an) return;
    if (!document.hidden && navigator.onLine && await erreichbar() && zustand.me && leitung?.readyState !== WebSocket.OPEN) verbinde();
    if (offline.an) probiereWeiter(Date.now() - seit < 60000 ? 5000 : 15000, seit);
  }, ms);
}

// Ein kurzer Aussetzer soll noch keinen Hinweis ausloesen. Nach dem Aufwachen meldet sich das WLAN oft erst nach ein paar
// Sekunden zurueck, und im Hintergrund eingefrorene Abfragen laufen dann alle auf einmal ab. Darum zwei Proben im Abstand,
// und solange die App nicht zu sehen ist, wird gar nicht geurteilt.
const WACH_MS = 5000;
let pruefUhr = null;
let sichtbarSeit = Date.now();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { sichtbarSeit = Date.now(); return; }
  clearTimeout(pruefUhr);
  pruefUhr = null;
});
const geradeWach = () => Date.now() - sichtbarSeit < WACH_MS;
function keineVerbindung() {
  if (offline.an || pruefUhr || !zustand.me || document.hidden) return;
  if (!navigator.onLine && !geradeWach()) return geheOffline();
  pruefUhr = setTimeout(() => pruefeVerbindung(2), 1500);
}
async function pruefeVerbindung(proben) {
  const meine = pruefUhr;
  const ja = await erreichbar();
  // Inzwischen kam eine Antwort, oder die App ging in den Hintergrund.
  if (pruefUhr !== meine) return;
  if (ja) pruefUhr = null;
  else if (proben > 1) pruefUhr = setTimeout(() => pruefeVerbindung(proben - 1), 3000);
  else geheOffline();
}
const erreichbar = () => api('GET', 'state', undefined, {}, 6000).then(() => true, (err) => !err.keineVerbindung);

// Wird nach jeder gelungenen Antwort gerufen.
async function wiederOnline() {
  clearTimeout(pruefUhr);
  pruefUhr = null;
  if (!offline.an) return;
  offline.an = false;
  zeichneOffline();
  zustand.neuZeichnen();
  await aktualisiere();
}

// Erst die eigenen Haken, dann den gemeinsamen Stand.
async function aktualisiere() {
  const { gesendet, problem } = offline.haken.size ? await reicheNach() : {};
  if (problem) melde(problem);
  else if (gesendet) melde(gesendet === 1 ? '1 Haken nachgereicht.' : `${gesendet} Haken nachgereicht.`);
  if (zustand.me) await ladeAlles();
}

addEventListener('offline', () => { if (geradeWach()) keineVerbindung(); else if (!document.hidden) geheOffline(); });
addEventListener('online', () => { if (zustand.me) { zeichneOffline(); erreichbar().then((ja) => { if (ja && leitung?.readyState !== WebSocket.OPEN) verbinde(); }); } });
