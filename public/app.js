'use strict';
// Steht unter "Ich". Ein Test vergleicht sie mit package.json.
const VERSION = '0.71.0';

// Gestaltung: docs/DESIGN.md. Die Farbwerte zu den Schluesseln stehen in app.css.
const app = document.getElementById('app');
let zustand = { me: null, push: {}, ansicht: 'heute', members: [], lists: [], packs: [], todos: [], notes: [], infos: { contacts: [], sizes: [], upkeep: [] }, events: [], holidays: [], vacations: [], settings: null, categories: [], neuZeichnen() {} };

// ---------- Helfer ----------
// Texte landen immer als Textknoten im Dokument, nie als HTML.
function h(tag, attribute = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [name, wert] of Object.entries(attribute)) {
    if (wert === false || wert == null) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), wert);
    else el.setAttribute(name, wert === true ? '' : wert);
  }
  el.append(...kinder.flat(3).filter((k) => k != null && k !== false && k !== ''));
  return el;
}

// Linien-Symbole, 24 x 24. SVG braucht einen eigenen Namensraum, daher nicht ueber h().
const SYMBOLE = {
  aufgaben: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6',
  einkauf: 'M9.500 6H20M9.500 12H20M9.500 18H20M4.500 6h.01M4.500 12h.01M4.500 18h.01',
  heute: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  verwaltung: 'M4 7h8M18 7h2M4 17h2M12 17h8M18 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M12 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  ich: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 8 0 0 1 16 0',
  plus: 'M12 5v14M5 12h14',
  mehr: 'M5 12h.01M12 12h.01M19 12h.01',
  hilfe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9.300 9.300a2.750 2.750 0 0 1 5.300.9c0 1.800-2.600 2.300-2.600 3.800M12 17h.01',
  filter: 'M4 6h16M7 12h10M10 18h4',
  suche: 'M17 10.500a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0M15.500 15.500L20 20',
  runter: 'M6 9l6 6 6-6',
  hoch: 'M12 19V5M6 11l6-6 6 6',
  klammer: 'M20 11.5l-8.5 8.5a5 5 0 0 1-7-7l9-9a3.3 3.3 0 0 1 4.7 4.7l-8.7 8.7a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8',
  dokument: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  minus: 'M5 12h14',
  teilen: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8',
  weg: 'M6 6l12 12M18 6L6 18',
  links: 'M15 5l-7 7 7 7',
  rechts: 'M9 5l7 7-7 7',
  offline: 'M3 3l18 18M8.5 15.5a5 5 0 0 1 6 -.5M5 12a10 10 0 0 1 4.5-2.6M14 9.2a10 10 0 0 1 5 2.8M2 8.5a15 15 0 0 1 4-2.6M10 4.6a15 15 0 0 1 12 3.9M12 19h.01',
  pinnwand: 'M5 4h14v10l-6 6H5zM13 20v-6h6M8.5 9h7',
  infos: 'M6 3h13v18H6zM6 7H3.5M6 12H3.5M6 17H3.5M15 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M8.5 17a4 4 0 0 1 8 0',
  telefon: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  brief: 'M3 6h18v12H3zM3 7l9 6 9-6',
  route: 'M21 3L3 10l8 3 3 8z',
  welt: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18',
  schloss: 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3M12 15v2.500',
  nadel: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  sonne: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  mond: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.500 10.500',
  heiter: 'M8 2.500v1.500M3 4.500l1 1M13 4.500l-1 1M1.500 9.500H3M5 11a3.500 3.500 0 1 1 6-3.300M8 20h9a4 4 0 0 0 .5-8 5.500 5.500 0 0 0-10.500 1A3.500 3.500 0 0 0 8 20',
  wolke: 'M7 18h10a4 4 0 0 0 .5-8 5.500 5.500 0 0 0-10.700 1A3.500 3.500 0 0 0 7 18',
  nebel: 'M7 13h10a3.500 3.500 0 0 0 .5-7 5.500 5.500 0 0 0-10.700 1A3 3 0 0 0 7 13M4 17h16M7 21h10',
  regen: 'M7 14h10a4 4 0 0 0 .5-8 5.500 5.500 0 0 0-10.700 1A3.500 3.500 0 0 0 7 14M8 17.500l-1 3M12.500 17.500l-1 3M17 17.500l-1 3',
  schnee: 'M7 14h10a4 4 0 0 0 .5-8 5.500 5.500 0 0 0-10.700 1A3.500 3.500 0 0 0 7 14M8 18h.01M12 18h.01M16 18h.01M10 21.500h.01M14 21.500h.01',
  gewitter: 'M7 14h1.500M16 14h1a4 4 0 0 0 .5-8 5.500 5.500 0 0 0-10.700 1A3.500 3.500 0 0 0 7 14M13 11l-3 5h4l-3 5',
  tage: 'M4 5h3v3H4zM4 10.500h3v3H4zM4 16h3v3H4zM11 6.500h9M11 12h9M11 17.500h9',
  uhr: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3.500 2',
  kalender: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M3 10h18M8 3v4M16 3v4',
};
function symbol(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const pfad = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ class: 'symbol', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'mehr' ? 3 : 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  pfad.setAttribute('d', SYMBOLE[name]);
  svg.append(pfad);
  return svg;
}

// Jedes Speichern bekommt eine Kennung, daran erkennt der Server eine Wiederholung und legt nichts doppelt an.
// Blieb beim Anlegen die Antwort aus, gilt fuer genau dieselbe Eingabe noch neun Minuten dieselbe Kennung. Nur beim Anlegen:
// Ein Haken oder "Abgehakte entfernen" darf spaeter noch einmal kommen und muss dann auch wirken.
const LEGT_AN = /^(?!log|weather|passkeys)[a-z-]+(\/lists)?(\/\d+\/items)?$/;
const ohneAntwort = new Map();
const neueKennung = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
function kennungFuer(vorgang) {
  for (const [k, v] of ohneAntwort) if (v.bis < Date.now()) ohneAntwort.delete(k);
  return ohneAntwort.get(vorgang)?.kennung || neueKennung();
}
// Diese Wege duerfen laenger dauern: Backup, Importe, Einrichten, Dateien.
const SCHREIB_FRIST = 30000;
const DAUERT = /^(backup|setup|import|files|cleanup|me\/export|emergency|recovery|safe|contacts\/import|settings\/vacations)/;

// "daten" ist ein Objekt oder eine Datei (Blob). Bei zaehem Netz ist nach einer Frist Schluss.
async function api(methode, pfad, daten, kopf = {}, frist = methode === 'GET' ? offline.frist : DAUERT.test(pfad) ? 0 : SCHREIB_FRIST) {
  const roh = daten instanceof Blob;
  const vorgang = methode === 'GET' || roh ? null : `${methode} ${pfad} ${JSON.stringify(daten || {})}`;
  const kennung = vorgang && kennungFuer(vorgang);
  const ohneNetz = () => {
    keineVerbindung();
    if (vorgang && methode === 'POST' && LEGT_AN.test(pfad)) ohneAntwort.set(vorgang, { kennung, bis: Date.now() + 9 * 60000 });
    return Object.assign(new Error(methode === 'GET' ? 'Prüfe deine Internetverbindung und versuche es noch einmal.' : 'Keine Antwort vom Server. Versuche es noch einmal, doppelt wird dabei nichts gespeichert.'), { keineVerbindung: true });
  };
  let antwort;
  let inhalt;
  try {
    antwort = await fetch(`/api/${pfad}`, {
      method: methode,
      headers: methode === 'GET' ? kopf : { 'Content-Type': roh ? daten.type : 'application/json', ...(kennung && { 'X-Vorgang': kennung }), ...kopf },
      body: methode === 'GET' ? undefined : roh ? daten : JSON.stringify(daten || {}),
      signal: frist ? AbortSignal.timeout(frist) : undefined,
    });
    inhalt = await antwort.json().catch((err) => { if (err.name !== 'SyntaxError') throw err; return null; });
  } catch {
    throw ohneNetz();
  }
  // NGINX antwortet so, wenn die App selbst gerade nicht laeuft. Erfolg ohne JSON kommt z. B. von einer Hotspot-Anmeldeseite.
  if ([502, 503, 504].includes(antwort.status) || (antwort.ok && !inhalt)) throw ohneNetz();
  inhalt ||= {};
  if (vorgang) ohneAntwort.delete(vorgang);
  wiederOnline();
  if (antwort.status === 401 && zustand.me) {
    trenne();
    vergiss();
    zustand.me = null;
    zustand.suchtext = '';
    document.querySelector('dialog')?.close();
    zeige();
  }
  if (!antwort.ok) throw Object.assign(new Error(inhalt.error || (antwort.status === 413 ? 'Der Webserver (NGINX) lässt so große Dateien nicht durch.' : `Fehler ${antwort.status}`)), { status: antwort.status });
  return inhalt;
}

// Tauscht den Inhalt aus und laesst den Tastaturfokus auf demselben Element.
// Auswahlfelder ausgenommen: Das iPhone klappt sie auf, sobald sie den Fokus bekommen.
function ersetze(ziel, ...kinder) {
  const fokus = ziel.contains(document.activeElement) && !document.activeElement.matches('select') && document.activeElement.id;
  ziel.replaceChildren(...kinder.flat(3).filter((k) => k != null && k !== false && k !== ''));
  if (fokus) document.getElementById(fokus)?.focus({ preventScroll: true });
}

// Kurze Meldung ueber der Navigation, auf Wunsch mit "Rueckgaengig".
let toastUhr;
function melde(text, zurueck, knopf = 'Rückgängig') {
  const el = document.getElementById('toast');
  clearTimeout(toastUhr);
  const weg = () => { el.hidden = true; el.replaceChildren(); };
  el.replaceChildren(h('span', {}, text), ...(zurueck ? [h('button', { type: 'button', onclick: () => { weg(); zurueck(); } }, knopf)] : []));
  el.hidden = false;
  toastUhr = setTimeout(weg, 4000);
}

const feldName = (text) => h('span', { class: 'name' }, text);
function feld(beschriftung, attribute, hinweis) {
  return h('label', { class: 'feld' }, feldName(beschriftung), h('input', attribute), hinweis && h('small', {}, hinweis));
}
// Jedes neue Passwort wird zweimal eingegeben. Ob beide gleich sind, prueft formular() vor dem Absenden.
const PASSWORT_UNGLEICH = 'Die beiden Passwörter sind nicht gleich.';
function neuesPasswort(text = 'Neues Passwort', hinweis = 'Mindestens 10 Zeichen.', required = true) {
  const eingabe = { type: 'password', autocomplete: 'new-password', maxlength: 200, required };
  const erstes = feld(text, { ...eingabe, name: 'password', minlength: 10 }, hinweis);
  const zweites = feld('Passwort wiederholen', { ...eingabe, name: 'password2' });
  const [a, b] = [erstes, zweites].map((f) => f.querySelector('input'));
  const meldung = h('small', { class: 'ungleich', role: 'status' });
  zweites.append(meldung);
  const pruefe = () => { meldung.textContent = b.value && a.value !== b.value ? PASSWORT_UNGLEICH : ''; };
  // Beim Tippen nicht stoeren, eine Meldung aber sofort wegnehmen, sobald es passt.
  for (const x of [a, b]) { x.addEventListener('change', pruefe); x.addEventListener('input', () => { if (meldung.textContent) pruefe(); }); }
  return [erstes, zweites];
}
// Auswahlknoepfe aus Optionsfeldern (radio) oder Kaestchen (checkbox).
function waehle(typ, feldname, werte, istAktiv, beiWahl) {
  return werte.map(([wert, ...inhalt]) => h('label', { class: 'wahl' },
    h('input', { type: typ, name: feldname, value: wert, checked: istAktiv(wert), onchange: (e) => beiWahl?.(wert, e.target.checked) }),
    h('span', { class: 'chip' }, inhalt)));
}
const kopf = (titel, knopf, hilfe) => h('header', { class: 'kopf' }, mitHilfe(h('h1', {}, titel), hilfe), knopf);
const kopfKnopf = (text, art, aktion) => h('button', { class: `knopf ${art}`, type: 'button', onclick: aktion }, symbol('plus'), text);
const FELD_BENUTZER = { name: 'username', autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', maxlength: 32 };

function formular(inhalt, knoepfe, absenden) {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      fehler.textContent = '';
      const knopf = form.querySelector('[type=submit]');
      knopf.disabled = true;
      // Dauert es, sagt die App das. Knoepfe nur mit Symbol behalten es.
      const vorher = [...knopf.childNodes];
      const uhren = [setTimeout(() => { if (!knopf.querySelector('svg')) knopf.textContent = knopf.textContent === 'Speichern' ? 'Wird gespeichert …' : 'Einen Moment …'; }, 700),
        setTimeout(() => langsam(), 8000)];
      // Die Zeit, in der ein Mensch Fingerabdruck oder Geraetecode bestaetigt, zaehlt nicht.
      const los = Date.now();
      const langsam = () => {
        const rest = 8000 - (Date.now() - Math.max(los, amGeraet.an ? Date.now() : amGeraet.bis));
        if (rest > 0) return uhren.push(setTimeout(langsam, rest));
        fehler.classList.replace('fehler', 'warnung');
        fehler.textContent = 'Die Verbindung ist gerade langsam. Bitte warte noch einen Moment.';
      };
      const fertig = () => { uhren.forEach(clearTimeout); fehler.textContent = ''; fehler.classList.replace('warnung', 'fehler'); if (vorher.some((x) => !x.isConnected)) knopf.replaceChildren(...vorher); };
      try {
        const { password2, ...daten } = Object.fromEntries(new FormData(form));
        if (form.elements.password2 && (daten.password ?? '') !== (password2 ?? '')) { form.elements.password2.focus(); throw new Error(PASSWORT_UNGLEICH); }
        await absenden(daten);
        fertig();
      }
      catch (err) { fertig(); fehler.textContent = err.message; }
      finally { knopf.disabled = false; }
    },
  }, inhalt, h('div', { class: 'fuss' }, fehler, knoepfe));
  return form;
}
const angabe = (titel, text) => text && h('div', {}, h('p', { class: 'name' }, titel), h('p', { class: 'notiz' }, text));
const senden = (text) => h('button', { class: 'knopf haupt breit', type: 'submit' }, text);

// Farbauswahl als Zeile im Formular. Antippen oeffnet die Liste mit Farbklecks und Name.
// "fest" sind Eintraege vor den Farben: [Wert, Name, Zusatz]. "bild" liefert dazu die gezeigte Farbe.
const klecks = (farbe) => h('span', { class: `klecks${farbe ? '' : ' leer'}`, 'data-farbe': farbe, 'aria-hidden': 'true' });
function farbFeld({ name = 'Farbe', bisher, fest = [], bild = (w) => (w === 'none' ? null : w), zusatz = () => '', beiWahl = () => {} }) {
  let farbe = bisher;
  const text = (wert) => (fest.find(([w]) => w === wert) || TERMINFARBEN.find(([w]) => w === wert) || ['', ''])[1];
  const feldwert = h('input', { type: 'hidden', name: 'color' });
  const hinweis = h('small', { role: 'status' });
  const knopf = h('button', { class: 'knopf auswahlfeld', type: 'button', 'aria-haspopup': 'dialog', onclick: () => {
    const zeile = ([wert, , mehr]) => h('button', { class: 'farbzeile', type: 'button', 'aria-pressed': String(wert === farbe), onclick: () => { farbe = wert; zeichne(); d.close(); knopf.focus(); beiWahl(wert); } },
      klecks(bild(wert)), h('span', { class: 'eintrag' }, text(wert), (mehr || zusatz(wert)) && h('small', {}, mehr || zusatz(wert))), wert === farbe && symbol('aufgaben'));
    const gruppe = (titel, werte) => werte.length > 0 && h('section', { class: 'gruppe' }, titel && h('h2', {}, titel), h('div', { class: 'karte farbliste' }, werte.map(zeile)));
    const d = dialog(name, [gruppe('', fest), gruppe('Kräftig', KRAEFTIG), gruppe('Sanft', SANFT)], 'Schließen');
  } });
  const zeichne = () => {
    ersetze(knopf, klecks(bild(farbe)), h('span', { class: 'eintrag' }, text(farbe)), symbol('rechts'));
    knopf.setAttribute('aria-label', `${name}: ${text(farbe)}`);
    feldwert.value = farbe ?? '';
    hinweis.textContent = zusatz(farbe) && `${zusatz(farbe)}.`;
  };
  zeichne();
  return { feld: h('div', { class: 'feld' }, feldName(name), knopf, feldwert, hinweis), wert: () => farbe, zeichne };
}
// Wem eine Farbe gehoert, fuer die Farbwahl an Terminen.
const farbeGehoert = (f, mitGemeinsam) => {
  const leute = zustand.members.filter((m) => m.color === f).map((m) => m.name);
  return satz([leute.length > 0 && `Farbe von ${leute.join(', ')}`, mitGemeinsam && f === (zustand.sharedColor || 'hellblau') && f !== 'none' && 'Gemeinsame Termine']);
};
// Farbe eines Mitglieds. Doppelt ist erlaubt, die Liste nennt, wer sie schon hat.
const mitgliedFarbe = (aktiv, ichId) => farbFeld({ bisher: aktiv, zusatz: (f) => {
  const andere = zustand.members.filter((m) => m.color === f && m.id !== ichId).map((m) => m.name);
  return andere.length ? `Hat schon: ${andere.join(', ')}` : '';
} }).feld;

// Schalter mit Beschriftung links, wie in den Einstellungen des Handys.
const schalterzeile = (attribute, text, zusatz) => h('label', { class: 'schalterzeile' },
  h('span', {}, text, zusatz && h('small', {}, zusatz)), h('input', { type: 'checkbox', role: 'switch', class: 'schieber', ...attribute }));

// Auf dem Handy legt sich die Tastatur ueber die Seite, ohne sie zu verkleinern. Dialoge haengen unten und waeren dann verdeckt.
// --tastatur haelt fest, wie viel unten fehlt. Hat das Handy selbst schon geschoben, zaehlt das mit.
let tastatur = 0;
function messeTastatur() {
  const v = window.visualViewport;
  const ganz = Math.max(document.documentElement.clientHeight, innerHeight);
  const fehlt = v.scale > 1.05 ? 0 : Math.round(ganz - v.height - v.offsetTop);
  const neu = fehlt > 100 ? fehlt : 0; // Kleineres ist nur eine Leiste des Browsers
  if (neu === tastatur) return;
  const auf = neu > tastatur;
  tastatur = neu;
  document.documentElement.style.setProperty('--tastatur', `${neu}px`);
  const feld = document.activeElement;
  if (auf && feld?.closest('dialog')) feld.scrollIntoView({ block: 'nearest' });
}
if (window.visualViewport) for (const was of ['resize', 'scroll']) visualViewport.addEventListener(was, messeTastatur);

// Beim Oeffnen liegt der Fokus auf der Ueberschrift, damit die Tastatur nicht ungefragt aufgeht.
// Felder mit autofocus gehen vor.
function dialog(titel, inhalt, zu = 'Abbrechen', hilfe) {
  const ueberschrift = h('h2', { tabindex: -1, id: 'dialogtitel' }, titel);
  let zumachen = () => d.close();
  const d = h('dialog', { 'aria-labelledby': 'dialogtitel', onclose: () => { if (!bleibtOffen(d)) d.remove(); } },
    h('header', { class: 'kopf' }, hilfe ? mitHilfe(ueberschrift, hilfe) : ueberschrift, h('button', { class: 'knopf text', type: 'button', onclick: () => zumachen() }, zu)),
    h('div', { class: 'stapel' }, offline.an && zu === 'Abbrechen' && h('p', { class: 'meldung warnung' }, 'Du bist offline. Änderungen lassen sich gerade nicht speichern.'), inhalt));
  if (zu === 'Abbrechen') zumachen = bewacheEingaben(d);
  merkeWechsel(1);
  document.body.append(d);
  d.showModal();
  (d.querySelector('[autofocus]') || ueberschrift).focus();
  return d;
}

// ---------- Anmelden und Einrichten ----------
function ansichtSetup() {
  const namensfeld = feld('Dein Name', { name: 'name', autocomplete: 'given-name', required: true, maxlength: 40 });
  // Ein Einladungslink bringt den Code hinter "#" mit. Dieser Teil der Adresse geht nie an den Server.
  const code = /^#code=(\d{8})$/.exec(location.hash)?.[1];
  return h('div', { class: 'stapel' },
    h('h1', {}, 'Family App einrichten'),
    h('p', { class: 'leise' }, 'Lege zuerst dein eigenes Konto an. Die restliche Familie fügst du danach hinzu.'),
    formular([
      feld('Einrichtungscode', { name: 'code', inputmode: 'numeric', autocomplete: 'off', required: true, value: code }, code ? 'Aus deiner Einladung übernommen.' : 'Acht Ziffern aus deiner Einladung oder aus dem Fenster des Servers.'),
      namensfeld,
      feld('Benutzername', { ...FELD_BENUTZER, required: true }),
      ...neuesPasswort('Passwort'),
      mitgliedFarbe('himmel'),
    ], senden('Konto anlegen'), async (d) => {
      const { recoveryCode } = await api('POST', 'setup', d);
      if (location.hash) history.replaceState(null, '', '/');
      await starte();
      // Verschluesselte Instanz: Der Notfallcode wird nur jetzt gezeigt.
      if (recoveryCode) appCodeDialog(recoveryCode, bieteEinfuehrungAn); else bieteEinfuehrungAn();
    }),
    h('section', { class: 'gruppe' }, mitHilfe(h('h2', {}, 'Schon ein Backup?'), 'h-einrichten'), h('p', { class: 'leise' }, 'Dann brauchst du kein neues Konto. Alles aus dem Backup kommt mit.'),
      h('button', { class: 'knopf breit', type: 'button', id: 'aus-backup', onclick: () => einrichtenAusBackup(code) }, 'Aus einem Backup einrichten')));
}

function ansichtLogin() {
  return h('div', { class: 'stapel' },
    h('h1', {}, 'Family App'),
    sperrHinweis(),
    formular([
      feld('Benutzername', { ...FELD_BENUTZER, required: true }),
      feld('Passwort', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }),
    ], senden('Anmelden'), async (d) => { await api('POST', 'login', d); await starte(); bieteEinfuehrungAn(); }),
    passkeyAnmeldung(),
    notfallAnmeldung(),
    h('button', { class: 'knopf text breit', type: 'button', onclick: tafelDialog }, 'Als Familientafel verbinden'),
    h('button', { class: 'knopf text breit', type: 'button', onclick: () => zeigeHilfe('h-anmelden') }, 'Hilfe'));
}

// ---------- Familie ----------
const anfang = (m) => [...m.name][0].toUpperCase();
// Personenkreis. Der Name steht als Text fuer Vorleseprogramme dabei.
const kreis = (m) => h('span', { class: 'person', role: 'img', 'aria-label': m.name, 'data-farbe': m.color }, anfang(m));


// ---------- Einstellungen ----------
const istIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const istInstalliert = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function pushMoeglich() {
  return isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
const b64 = (puffer) => btoa(String.fromCharCode(...new Uint8Array(puffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (z) => z.charCodeAt(0));

async function aktuellesAbo() {
  if (!pushMoeglich()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function pushEin() {
  // Muss die erste Aktion nach dem Tippen sein, sonst fragt iOS nicht nach.
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error(istIos
      ? 'Nicht erlaubt. In den iPhone-Einstellungen unter „Mitteilungen“ lässt sich das ändern.'
      : 'Nicht erlaubt. In den Einstellungen des Browsers oder der App unter „Benachrichtigungen“ lässt sich das ändern.');
  }
  const reg = await navigator.serviceWorker.ready;
  let abo = await reg.pushManager.getSubscription();
  if (abo && b64(abo.options.applicationServerKey) !== zustand.push.publicKey) {
    await abo.unsubscribe();
    abo = null;
  }
  abo ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(zustand.push.publicKey) });
  await api('POST', 'push/subscribe', abo.toJSON());
}

async function pushAus() {
  await api('POST', 'push/unsubscribe');
  await (await aktuellesAbo())?.unsubscribe();
}

function bereichPush() {
  const inhalt = h('div', { class: 'stapel' });
  const aktion = (arbeit, danach) => async (e) => {
    e.target.disabled = true;
    try { await arbeit(); melde(danach); } catch (err) { melde(err.message); }
    await zeichne();
  };
  async function zeichne() {
    if (istIos && !istInstalliert) {
      return inhalt.replaceChildren(
        h('p', {}, 'Auf dem iPhone gehen Benachrichtigungen nur aus der installierten App:'),
        h('ol', {},
          h('li', {}, 'Diese Seite in Safari öffnen. Unten auf das Symbol links neben der Adresse oder rechts auf „⋯“ tippen, dann auf „Teilen“. Steht „Teilen“ schon in der Leiste, direkt darauf tippen.'),
          h('li', {}, '„Mehr anzeigen“ antippen, falls es da steht, und „Zum Home-Bildschirm“ wählen.'),
          h('li', {}, '„Als Web-App öffnen“ eingeschaltet lassen und „Hinzufügen“ antippen.'),
          h('li', {}, 'Die App über das neue Symbol öffnen, anmelden und hier einschalten.')));
    }
    if (!isSecureContext) return inhalt.replaceChildren(h('p', {}, 'Dafür muss die App über ihre https-Adresse geöffnet sein.'));
    if (!pushMoeglich()) return inhalt.replaceChildren(h('p', {}, istIos
      ? 'Dafür ist iOS 16.4 oder neuer nötig.' : 'Dieser Browser unterstützt keine Benachrichtigungen. Unter Android am besten Chrome verwenden.'));
    if (!zustand.push.bereit) return inhalt.replaceChildren(h('p', {}, 'Auf dem Server fehlt noch die https-Adresse (publicUrl in config.json).'));

    const an = Notification.permission === 'granted' && await aktuellesAbo().catch(() => null);
    if (!an) {
      return inhalt.replaceChildren(
        h('p', { class: 'leise' }, 'Auf diesem Gerät ausgeschaltet.'),
        h('button', { class: 'knopf haupt breit', onclick: aktion(pushEin, 'Benachrichtigungen sind eingeschaltet.') }, 'Benachrichtigungen einschalten'));
    }
    inhalt.replaceChildren(
      h('p', {}, 'Auf diesem Gerät eingeschaltet.'),
      h('div', { class: 'reihe' },
        h('button', { class: 'knopf', onclick: aktion(() => api('POST', 'push/test'), 'Testnachricht verschickt.') }, 'Jetzt testen'),
        h('button', { class: 'knopf', onclick: aktion(() => api('POST', 'push/test', { delay: true }), 'Kommt in 10 Sekunden. Du kannst das Handy sperren.') }, 'In 10 Sekunden testen')),
      h('button', { class: 'knopf', onclick: aktion(pushAus, 'Benachrichtigungen sind ausgeschaltet.') }, 'Ausschalten'));
  }
  zeichne();
  return h('section', { class: 'gruppe' }, mitHilfe(h('h2', {}, 'Benachrichtigungen'), 'h-benachrichtigungen'), h('div', { class: 'karte' }, inhalt),
    h('div', { class: 'karte zugang' }, einstellung('birthdays', 'An Geburtstage erinnern', 'Am Vorabend um 18 Uhr und am Tag um 8 Uhr')));
}

const istAndroid = /Android/.test(navigator.userAgent);

function bereichInstallieren() {
  return h('section', { class: 'gruppe' }, mitHilfe(h('h2', {}, 'App installieren'), 'h-installieren'),
    h('ol', { class: 'karte schritte' },
      h('li', {}, 'Diese Seite in Chrome öffnen und oben rechts auf „⋮“ tippen.'),
      h('li', {}, '„Installieren und Verknüpfung erstellen“ wählen. Auf manchen Handys heißt es „App installieren“ oder „Zum Startbildschirm hinzufügen“.'),
      h('li', {}, '„Installieren“ antippen, nicht die Verknüpfung, und noch einmal bestätigen.'),
      h('li', {}, 'Die App über das neue Symbol öffnen.')));
}

function passwortDialog() {
  const d = dialog('Passwort ändern', formular([
    feld('Bisheriges Passwort', { name: 'current', type: 'password', autofocus: true, autocomplete: 'current-password', required: true }),
    ...neuesPasswort('Neues Passwort', 'Mindestens 10 Zeichen. Andere Geräte werden abgemeldet.'),
  ], senden('Passwort ändern'),
  async (f) => { await api('POST', 'me/password', f); d.close();
    if (!zustand.me.hasPasskey) return melde('Passwort geändert.');
    const hinweis = dialog('Passwort geändert', [h('p', {}, 'Deine Passkeys gelten weiter. Sie hängen nicht am Passwort.'),
      h('p', { class: 'leise' }, 'Lösche einen nur, wenn du das Gerät nicht mehr hast oder ihn nicht selbst eingerichtet hast.'),
      h('button', { class: 'knopf breit', type: 'button', onclick: () => { hinweis.close(); document.getElementById('passkeys')?.scrollIntoView({ block: 'start' }); } }, 'Passkeys ansehen')], 'Schließen');
  }));
}

// Gilt fuer die Person auf allen ihren Geraeten und wird sofort gespeichert.
const einstellung = (name, text, zusatz) => schalterzeile({ checked: zustand.me.settings[name], onchange: async (e) => {
  const schalter = e.target;
  // Sofort merken, damit zwei schnell geaenderte Schalter sich nicht gegenseitig zuruecksetzen.
  zustand.me.settings = { ...zustand.me.settings, [name]: schalter.checked };
  try { await api('PUT', 'me/settings', zustand.me.settings); } catch (err) {
    schalter.checked = !schalter.checked;
    zustand.me.settings = { ...zustand.me.settings, [name]: schalter.checked };
    melde(err.message);
  }
} }, text, zusatz);
function bereichKalender() {
  return h('section', { class: 'gruppe' }, h('h2', {}, 'Kalender'), h('div', { class: 'karte zugang' },
    einstellung('holidays', 'Feiertage anzeigen'),
    einstellung('vacations', 'Schulferien anzeigen'),
    einstellung('weeks', 'Kalenderwochen anzeigen')));
}

function bereichDarstellung() {
  return h('fieldset', { class: 'gruppe' }, h('legend', { class: 'abschnitt' }, 'Darstellung'),
    h('div', { class: 'auswahl' }, waehle('radio', 'modus', [['auto', 'Automatisch'], ['hell', 'Hell'], ['dunkel', 'Dunkel']], (x) => x === modus, merkeModus)),
    h('small', {}, '„Automatisch“ richtet sich nach deinem Gerät. Die Wahl gilt nur auf diesem Gerät.'));
}

function ansichtIch() {
  return [
    zurueckKnopf(),
    kopf(zustand.me.name, kreis(zustand.me), 'h-ich'),
    h('p', { class: 'leise' }, `Deine Einstellungen. Angemeldet als ${zustand.me.username}`),
    istAndroid && !istInstalliert && bereichInstallieren(),
    bereichPush(),
    bereichDarstellung(),
    bereichKalender(),
    bereichWetter(),
    istIos && bereichKarten(),
    bereichEinfuehrung(),
    bereichPasskeys(),
    bereichMeineDaten(),
    h('section', { class: 'gruppe' }, h('h2', {}, 'Konto'),
      h('div', { class: 'reihe' },
        h('button', { class: 'knopf', onclick: passwortDialog }, 'Passwort ändern'),
        h('button', { class: 'knopf', onclick: async () => {
          try {
            await (await aktuellesAbo().catch(() => null))?.unsubscribe();
            await api('POST', 'logout');
            trenne();
            zustand.me = null;
            zustand.suchtext = '';
            await vergiss();
            // Die Anmeldung zeigt "Mit Passkey anmelden" nur, wenn es jetzt einen gibt.
            const { passkeys, locked } = await api('GET', 'state').catch(() => zustand);
            Object.assign(zustand, { passkeys, locked });
            zustand.ansicht = 'heute';
            zeige();
          } catch (err) { melde(err.message); }
        } }, 'Abmelden'))),
    h('p', { class: 'leise', id: 'version' }, `Family App ${VERSION}`),
  ];
}

// ---------- Daten und Live-Abgleich ----------
const QUELLEN = {
  shopping: async () => { zustand.lists = mitHaken((await api('GET', 'shopping')).lists); },
  packs: async () => { zustand.packs = (await api('GET', 'packs')).packs; },
  todos: async () => { zustand.todos = (await api('GET', 'todos')).todos; },
  notes: async () => { zustand.notes = (await api('GET', 'notes')).notes; },
  infos: async () => { zustand.infos = (await api('GET', 'infos')).infos; },
  categories: async () => { zustand.categories = (await api('GET', 'categories')).categories; },
  // Laedt genau den Zeitraum, den der Kalender gerade zeigt.
  events: async () => {
    const [von, bis] = kalenderZeitraum();
    Object.assign(zustand, await mitVorrat(() => api('GET', `events?from=${von}&to=${bis}`), () => vorratTermine(von, bis)), { eventsVon: `${von} ${bis}` });
    ladeTerminWetter();
  },
  // "timetable" sind die fertig berechneten Tage, "plaene" die Plaene selbst zum Bearbeiten.
  timetable: async () => {
    const [von, bis] = schulZeitraum();
    zustand.school = await mitVorrat(async () => (await api('GET', `timetable?from=${von}&to=${bis}`)).school, () => vorratSchule(von, bis));
    if (zustand.ansicht === 'verwaltung' && zustand.me.role === 'admin') ({ timetables: zustand.plaene, subjects: zustand.faecher } = await api('GET', 'timetables'));
  },
  safe: ladeSafe,
  backup: async () => { if (zustand.me.role === 'admin') zustand.backup = (await api('GET', 'backup')).backup; },
  boards: async () => { if (zustand.me.role === 'admin') { const { boards, routeStart } = await api('GET', 'boards'); Object.assign(zustand, { boards, routeStart }); } },
  settings: async () => { if (zustand.me.role === 'admin') zustand.settings = (await api('GET', 'settings')).settings; },
  members: async () => {
    const [{ members }, { me, hasBoards, sharedColor, familyName }] = await Promise.all([api('GET', 'members'), api('GET', 'state')]);
    const vorher = zustand.me.role;
    Object.assign(zustand, { members, me, hasBoards, sharedColor, familyName });
    // Mit der Rolle aendert sich die Navigation.
    if (me && me.role !== vorher) zeige();
  },
};

// Laeuft fuer einen Bereich schon eine Abfrage, folgt danach genau eine weitere.
// So gewinnt nie eine aeltere Antwort gegen eine neuere.
const laufend = {};
function lade(bereich) {
  const l = laufend[bereich] ||= { aktiv: null, nochmal: null };
  if (l.aktiv) return l.nochmal ||= l.aktiv.then(() => { l.nochmal = null; return lade(bereich); });
  l.aktiv = QUELLEN[bereich]()
    .then(() => { if (!zustand.me) return; zustand.neuZeichnen(); if (bereich !== 'backup' && bereich !== 'safe') sichereStand(); }, () => {})
    .finally(() => { l.aktiv = null; });
  return l.aktiv;
}
const ladeAlles = () => Promise.all(Object.keys(QUELLEN).map(lade));

let leitung = null;
let wartezeit = 1000;
const AUFBAU_FRIST = 8000;
let wiederUhr;
function trenne() {
  clearTimeout(wiederUhr);
  const alt = leitung;
  leitung = null;
  alt?.close();
}
function verbinde() {
  trenne();
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`);
  leitung = ws;
  // Bleibt der Aufbau haengen, meldet der Browser das minutenlang nicht. Dann von vorn.
  const haengt = setTimeout(() => { if (ws.readyState === WebSocket.CONNECTING) { ws.onopen = null; ws.close(); ende(); } }, AUFBAU_FRIST);
  ws.onopen = () => {
    clearTimeout(haengt);
    // Die Verbindung war abgerissen, vielleicht fuer ein Update des Servers.
    if (wartezeit > 1000) sucheVersion();
    wartezeit = 1000;
    if (offline.an) wiederOnline(); else aktualisiere();
  };
  ws.onmessage = (e) => { const { changed } = JSON.parse(e.data); if (QUELLEN[changed]) lade(changed); if (changed === 'events') { lade('packs'); lade('shopping'); } };
  let beendet = false;
  const ende = () => {
    clearTimeout(haengt);
    if (leitung !== ws || beendet) return;
    beendet = true;
    // Auch ohne Live-Verbindung bleibt die App brauchbar, sie fragt dann regelmaessig nach.
    wiederUhr = setTimeout(async () => {
      if (document.hidden) return;
      // Offline genuegt eine kleine Probe, sie laedt bei Erfolg alles nach.
      if (offline.an) await erreichbar(); else ladeAlles();
      if (leitung === ws) verbinde();
    }, wartezeit);
    wartezeit = Math.min(wartezeit * 2, 30000);
  };
  ws.onclose = ende;
}
// iOS friert Verbindungen im Hintergrund ein, ohne sie zu schliessen. Daher immer neu aufbauen.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  benutzt = false;
  if (neueVersion && ladeNeu()) return;
  sucheVersion();
  if (zustand.me) { if (offline.an) erreichbar(); else ladeAlles(); verbinde(); }
});

// ---------- Ablauf ----------
// Ab 1100 px ordnen sich Navigation, Heute und Kalender neu an. Daten und API bleiben gleich.
const desktop = matchMedia('(min-width: 68.75rem)');
desktop.addEventListener('change', () => { if (zustand.me) (zustand.ansicht === 'mehr' ? zeige : zustand.neuZeichnen)(); });
const ANSICHTEN = { heute: ansichtHeute, kalender: ansichtKalender, einkauf: ansichtEinkauf, todos: ansichtTodos, pinnwand: ansichtPinnwand, infos: ansichtInfos, suche: ansichtSuche, verwaltung: ansichtVerwaltung, ich: ansichtIch, mehr: ansichtMehr, safe: ansichtSafe };

// Uebersicht und geoeffneter Teil. Am Desktop stehen beide nebeneinander, darunter zeigt CSS nur einen.
// So bleibt beim Drehen des Geraets stehen, was gerade eingegeben wird.
function zweiTeile(offen, uebersicht, teil) {
  const baue = (ansicht) => {
    zustand.neuZeichnen = () => {};
    const el = h('div', { class: 'stapel' }, ansicht());
    return [el, zustand.neuZeichnen];
  };
  const [links, zeichneLinks] = baue(uebersicht);
  const [rechts, zeichneRechts] = baue(teil);
  zustand.neuZeichnen = () => { zeichneLinks(); zeichneRechts(); };
  return [h('div', { class: `paar${offen ? ' offen' : ''}` }, links, rechts)];
}
// Nach der Auswahl links bleibt dort der Fokus, damit die Tastatur weiterarbeiten kann.
const fokusLinks = (id) => { if (desktop.matches && id) document.getElementById(id)?.focus({ preventScroll: true }); };

// Diese Seiten oeffnet am Handy "Mehr". Von "Heute" aus gelangt man auch direkt zu Pinnwand, Infos und Suche, dann geht es dorthin zurueck.
const MEHR_SEITEN = ['pinnwand', 'infos', 'safe', 'suche', 'verwaltung', 'ich'];
const kamUeberMehr = () => !desktop.matches && (['safe', 'verwaltung', 'ich'].includes(zustand.ansicht) || (MEHR_SEITEN.includes(zustand.ansicht) && Boolean(zustand.ueberMehr)));
const zurueckKnopf = () => (kamUeberMehr() ? h('button', { class: 'zurueck nurschmal', type: 'button', onclick: () => wechsleZu('mehr') }, symbol('links'), 'Mehr')
  : h('button', { class: 'zurueck nurschmal', type: 'button', onclick: () => wechsleZu('heute') }, symbol('links'), 'Heute'));

// Am Handy: alles, was unten keinen eigenen Platz hat.
function ansichtMehr() {
  const ich = zustand.me;
  const zeile = (id, bild, titel, zusatz, ziel, li = {}) => h('li', li, h('button', { class: 'liste', type: 'button', id: `mehr-${id}`, onclick: ziel }, bild, h('span', { class: 'eintrag' }, h('b', {}, titel), zusatz && h('small', {}, zusatz)), symbol('rechts')));
  const gruppe = (...zeilen) => h('ul', { class: 'zeilen' }, zeilen.filter(Boolean));
  return [kopf('Mehr', null, 'h-mehr'),
    gruppe(zeile('pinnwand', symbol('pinnwand'), 'Pinnwand', 'Zettel und Abstimmungen', () => wechsleZu('pinnwand')),
      zeile('infos', symbol('infos'), 'Familien-Infos', 'Kontakte, Kleidergrößen, Wartung', () => wechsleZu('infos')),
      zeile('safe', symbol('schloss'), 'Safe', 'Ausweise und Verträge, verschlüsselt', () => wechsleZu('safe'), { class: 'nurmitsafe', hidden: !tresor.info }),
      zeile('suche', symbol('suche'), 'Suche', 'Termine, Aufgaben, Listen und mehr', oeffneSuche)),
    gruppe(zeile('ich', kreis(ich), 'Ich', `${ich.name}: Konto, Benachrichtigungen, Darstellung`, () => wechsleZu('ich')),
      ich.role === 'admin' && zeile('verwaltung', symbol('verwaltung'), 'Verwaltung', 'Mitglieder, Stundenpläne, Backup', () => wechsleZu('verwaltung')),
      zeile('hilfe', symbol('hilfe'), 'Hilfe', 'Alles zur Bedienung', () => zeigeHilfe('h-heute')))];
}

// Das Plus auf "Heute": Was soll neu dazu?
function neuDialog() {
  const zeile = (bild, titel, zusatz, ziel) => h('li', {}, h('button', { class: 'liste', type: 'button', onclick: () => { d.close(); ziel(); } }, symbol(bild), h('span', { class: 'eintrag' }, h('b', {}, titel), zusatz && h('small', {}, zusatz)), symbol('rechts')));
  const d = dialog('Was möchtest du eintragen?', [h('ul', { class: 'zeilen' }, zeile('kalender', 'Termin', '', () => terminDialog()), zeile('aufgaben', 'Aufgabe', '', () => todoDialog()),
    zeile('einkauf', 'Einkauf', 'Öffnet deine Einkaufslisten', () => { zustand.listeId = zustand.packId = zustand.einkaufArt = null; wechsleZu('einkauf'); }), zeile('pinnwand', 'Zettel', 'Für die Pinnwand', () => zettelDialog()))], 'Schließen');
}

function zeige() {
  merkeWechsel();
  zustand.neuZeichnen = () => {};
  zeichneVersion();
  if (!zustand.me) schliesseSafe();
  if (!zustand.me) return app.replaceChildren(zustand.setup ? ansichtSetup() : ansichtLogin());
  const verwaltet = zustand.me.role === 'admin';
  if (zustand.ansicht === 'verwaltung' && !verwaltet) zustand.ansicht = 'ich';
  // Am Desktop steht alles in der Leiste, etwa nach dem Drehen eines Tablets.
  if (zustand.ansicht === 'mehr' && desktop.matches) zustand.ansicht = 'heute';
  app.classList.toggle('weit', zustand.ansicht === 'kalender');
  app.classList.toggle('schmal', zustand.ansicht === 'ich');
  const reiter = (id, text, klasse, bild, hidden = false) => h('button', {
    type: 'button', class: klasse, hidden,
    // Auf dem Handy gehoeren diese Seiten zu "Mehr".
    'aria-current': (zustand.ansicht === id || (id === 'mehr' && MEHR_SEITEN.includes(zustand.ansicht) && !desktop.matches)) && 'page',
    onclick: () => { if (id === 'suche') return oeffneSuche(); zustand.ansicht = id; zustand.listeId = zustand.packId = zustand.einkaufArt = zustand.bereich = zustand.planId = null; zeige(); scrollTo(0, 0); },
  }, bild || symbol(id === 'todos' ? 'aufgaben' : id), text);
  app.replaceChildren(
    ...ANSICHTEN[zustand.ansicht]().filter(Boolean),
    h('nav', { 'aria-label': 'Bereiche' }, h('p', { class: 'marke' }, 'Family App'), reiter('heute', 'Heute'), reiter('kalender', 'Kalender'), reiter('todos', 'Aufgaben'), reiter('einkauf', 'Listen'), reiter('pinnwand', 'Pinnwand', 'nurbreit'), reiter('infos', 'Infos', 'nurbreit'), reiter('safe', 'Safe', 'nurbreit nurmitsafe', symbol('schloss'), !tresor.info), reiter('suche', 'Suche', 'nurbreit'), reiter('mehr', 'Mehr', 'nurschmal'), verwaltet && reiter('verwaltung', 'Verwaltung', 'nurbreit'),
      reiter('ich', zustand.me.name, 'nurbreit konto', h('span', { class: 'person', 'data-farbe': zustand.me.color, 'aria-hidden': 'true' }, anfang(zustand.me)))));
}

// Zeigt den gespeicherten Stand, wenn der Server beim Start nicht antwortet.
function zeigeStand({ vorrat, stand, ...daten }) {
  Object.assign(zustand, daten);
  Object.assign(offline, { vorrat, stand });
  mitHaken(zustand.lists);
  geheOffline();
  zeige();
  verbinde();
}

async function starte() {
  // Ziel aus einer angetippten Benachrichtigung
  const suche = new URLSearchParams(location.search);
  const ziel = suche.get('ansicht');
  if (/^\d{4}-\d\d-\d\d$/.test(suche.get('tag') || '')) { zustand.tag = suche.get('tag'); zustand.monat = null; zustand.alsListe = zustand.alsPlan = false; zustand.alsWoche = null; }
  if (ziel) history.replaceState(history.state, '', '/');
  if (Object.hasOwn(ANSICHTEN, ziel)) zustand.ansicht = ziel;
  if (/^\d+$/.test(suche.get('packliste') || '')) Object.assign(zustand, { einkaufArt: 'packen', packId: Number(suche.get('packliste')) });
  if (/^\d+$/.test(suche.get('liste') || '')) Object.assign(zustand, { einkaufArt: null, listeId: Number(suche.get('liste')) });
  if (suche.has('safe')) zustand.ansicht = 'safe';
  const lokal = zustand.me ? null : await lies('stand');
  const gemerkt = lokal && await lies('haken');
  offline.haken = new Map(gemerkt?.wer === lokal?.me.id ? gemerkt?.haken : []);
  // Gibt es einen gespeicherten Stand, muss niemand lange auf ein zaehes Netz warten.
  if (lokal) offline.frist = START_FRIST;
  try {
    Object.assign(zustand, { locked: false }, await api('GET', 'state'));
    if (!zustand.me) await vergiss();
    if (!zustand.me && zustand.board) return zeigeTafel(liesTafel());
    if (!zustand.board) merkeTafel(null);
    else if (lokal && zustand.me.id !== lokal.me.id) offline.haken.clear();
    if (zustand.me) {
      if (offline.haken.size) await reicheNach();
      const teile = await Promise.all(['members', 'shopping', 'packs', 'todos', 'categories', 'notes', 'infos'].map((p) => api('GET', p)));
      Object.assign(zustand, ...teile);
      mitHaken(zustand.lists);
      // Fuer die Begruessung am eigenen Geburtstag
      if (zustand.ansicht === 'heute') await Promise.all([QUELLEN.events(), QUELLEN.timetable()]);
    }
    zeige();
    if (zustand.me && !leitung) verbinde();
    // Haelt den Server auf Stand, falls iOS das Abo erneuert hat oder neu angemeldet wurde.
    if (zustand.me && pushMoeglich() && Notification.permission === 'granted' && await aktuellesAbo()) pushEin().catch(() => {});
  } catch (err) {
    if (err.keineVerbindung && lokal) return zeigeStand(lokal);
    if (err.keineVerbindung && !zustand.me && liesTafel()) return zeigeTafel(liesTafel());
    if (zustand.me) return melde(err.message);
    app.replaceChildren(h('div', { class: 'stapel' }, h('h1', {}, 'Keine Verbindung'), h('p', {}, err.message),
      h('button', { class: 'knopf haupt', onclick: starte }, 'Erneut versuchen'),
      h('button', { class: 'knopf text breit', type: 'button', onclick: () => zeigeHilfe('h-offline') }, 'Hilfe')));
  } finally { offline.frist = 15000; }
}

// ---------- Neue Version ----------
// Die Dateien der App kommen aus dem Speicher des Geraets. Liegt eine neue Version fertig geladen bereit, laedt die
// Seite von selbst neu, solange seit dem Oeffnen oder der Rueckkehr niemand getippt hat. Sonst erscheint oben ein Hinweis.
let neueVersion = false;
let benutzt = false;
for (const art of ['pointerdown', 'keydown']) addEventListener(art, () => { benutzt = true; }, { capture: true, passive: true });
const inEingabe = () => Boolean(document.activeElement?.matches('input:not([type=checkbox], [type=radio]), textarea, select'))
  || [...app.querySelectorAll('form input:not([type=checkbox], [type=radio], [type=hidden]), form textarea')].some((x) => x.value !== x.defaultValue);
function ladeNeu(frage = false) {
  if (document.querySelector('dialog')) return false;
  if (inEingabe() && !(frage && confirm('Was du gerade eingibst, ist noch nicht gespeichert und geht verloren. Trotzdem aktualisieren?'))) return false;
  if (zustand.me) location.replace(`/?ansicht=${zustand.ansicht}`); else location.reload();
  return true;
}
function zeichneVersion() {
  const el = document.getElementById('neueversion');
  // Ohne Verbindung steht dort schon der Hinweis "offline".
  const zeigen = neueVersion && zustand.me && !offline.an;
  if (zeigen === !el.hidden) return;
  el.hidden = !zeigen;
  el.replaceChildren(...(zeigen ? [h('div', {}, h('p', { class: 'eintrag' }, h('b', {}, 'Neue Version verfügbar')),
    h('button', { class: 'knopf', type: 'button', id: 'aktualisieren', onclick: () => ladeNeu(true) }, 'Jetzt aktualisieren'))] : []));
}
// Die installierte App wird selten neu gestartet, nur aus dem Hintergrund geholt. Der Browser sieht dann nicht selbst nach.
const sucheVersion = () => navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
if ('serviceWorker' in navigator) {
  let hatte = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Anmeldung und Familientafel laden immer von selbst neu.
    if (hatte) { neueVersion = true; if ((benutzt && zustand.me) || !ladeNeu()) zeichneVersion(); }
    hatte = true;
  });
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  setInterval(() => { if (!document.hidden) sucheVersion(); }, 3600 * 1000);
}
starte();
