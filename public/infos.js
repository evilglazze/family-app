'use strict';
// Familien-Infos: Kontakte, Kleidergroessen, Wartung. Dazu der Knopf, der die Navigation oeffnet.

// ---------- Route ----------
// Android oeffnet die eingestellte Karten-App, der Computer Google Maps im Browser. Auf iPhone und iPad
// kann eine Web-App weder installierte Apps erkennen noch die Auswahl des Systems zeigen, daher eine eigene.
// Google und Waze laufen ueber normale Web-Links: Fehlt die App, oeffnet sich die Webseite statt einer Fehlermeldung.
const googleRoute = (q) => `https://www.google.com/maps/dir/?api=1&destination=${q}`;
const KARTEN = {
  apple: ['Apple Karten', (q) => `maps://?daddr=${q}`],
  google: ['Google Maps', googleRoute],
  waze: ['Waze', (q) => `https://waze.com/ul?q=${q}&navigate=yes`],
};
// Gilt fuer das Geraet, nicht fuer die Person: '' noch nicht gewaehlt, 'fragen' oder ein Schluessel aus KARTEN.
let kartenWahl = '';
try { kartenWahl = localStorage.getItem('karten') || ''; } catch { /* dann gilt die Wahl bis zum Schliessen */ }
if (kartenWahl !== 'fragen' && !Object.hasOwn(KARTEN, kartenWahl)) kartenWahl = '';
function merkeKarten(wahl) {
  kartenWahl = wahl;
  try { localStorage.setItem('karten', wahl); } catch { /* siehe oben */ }
}

function routeZiel(ort) {
  const q = encodeURIComponent(ort.trim());
  if (istIos) return (KARTEN[kartenWahl] || KARTEN.apple)[1](q);
  return istAndroid ? `geo:0,0?q=${q}` : googleRoute(q);
}
const neuerTab = (url) => (url.startsWith('https:') ? '_blank' : '');

function kartenDialog(ort) {
  const q = encodeURIComponent(ort.trim());
  const d = dialog('Womit öffnen?', [
    Object.entries(KARTEN).map(([id, [name, url]]) => h('a', { class: 'knopf breit', href: url(q), rel: 'noopener', target: neuerTab(url(q)) || null,
      onclick: () => { if (kartenWahl !== 'fragen') merkeKarten(id); setTimeout(() => d.close(), 300); } }, name)),
    h('p', { class: 'leise' }, kartenWahl === 'fragen' ? 'Eine feste App kannst du unter „Ich“ einstellen.' : 'Dieses Gerät merkt sich deine Wahl. Ändern kannst du sie unter „Ich“.'),
  ], 'Schließen');
}

// "ort" ist ein Text oder ein Eingabefeld, dem der Knopf folgt.
function routeKnopf(ort) {
  const feld = ort instanceof HTMLInputElement ? ort : null;
  const text = () => (feld ? feld.value : ort);
  const knopf = h('a', { class: 'knopf breit', rel: 'noopener', onclick: (e) => {
    if (istIos && !Object.hasOwn(KARTEN, kartenWahl)) { e.preventDefault(); return kartenDialog(text()); }
    stelleEin(); // Die Wahl kann sich seit dem Oeffnen geaendert haben.
  } }, symbol('route'), 'Route anzeigen');
  const stelleEin = () => {
    knopf.hidden = !text().trim();
    knopf.href = routeZiel(text());
    knopf.target = neuerTab(knopf.href);
  };
  feld?.addEventListener('input', stelleEin);
  stelleEin();
  return knopf;
}

// Abschnitt unter "Ich", nur auf iPhone und iPad.
function bereichKarten() {
  const wahl = h('select', { onchange: () => { merkeKarten(wahl.value); wahl.querySelector('[value=""]')?.remove(); melde('Gespeichert.'); } },
    [...(kartenWahl ? [] : [['', 'Noch nicht gewählt']]), ...Object.entries(KARTEN).map(([id, [name]]) => [id, name]), ['fragen', 'Jedes Mal fragen']]
      .map(([id, name]) => h('option', { value: id, selected: id === kartenWahl }, name)));
  return h('section', { class: 'gruppe' }, h('h2', {}, 'Routen'), h('label', { class: 'feld' }, feldName('Routen öffnen mit'), wahl, h('small', {}, 'Gilt nur für dieses Gerät.')));
}

// ---------- Ansicht ----------
const INFO_ARTEN = [['contacts', 'Kontakte'], ['sizes', 'Größen'], ['upkeep', 'Wartung']];
const INFO_HILFE = { contacts: 'h-kontakte', sizes: 'h-groessen', upkeep: 'h-wartung' };
const istErwachsen = () => zustand.me.role !== 'child';
const nurErwachseneText = (x) => x.adultsOnly && 'Nur Erwachsene';
const nurErwachseneFeld = (x) => h('div', { class: 'karte zugang' }, schalterzeile({ name: 'adultsOnly', checked: Boolean(x?.adultsOnly) }, 'Nur für Erwachsene', 'Kinder sehen diesen Eintrag nicht'));

function ansichtInfos() {
  const art = zustand.infoArt ||= 'contacts';
  const inhalt = h('div', { class: 'stapel' });
  const knopf = kopfKnopf('Neu', 'haupt', () => ({ contacts: kontaktDialog, sizes: groesseDialog, upkeep: wartungDialog })[art]());
  const auswahl = h('div', { class: 'auswahl', role: 'radiogroup', 'aria-label': 'Anzeigen' },
    waehle('radio', 'infoart', INFO_ARTEN, (w) => w === art, (w) => { zustand.infoArt = w; zeige(); app.querySelector('[name=infoart]:checked')?.focus(); }));
  zustand.neuZeichnen = () => ersetze(inhalt, ({ contacts: kontaktListe, sizes: groessenListe, upkeep: wartungsListe })[art]());
  zustand.neuZeichnen();
  return [zurueckKnopf(), kopf('Familien-Infos', istErwachsen() && knopf, () => INFO_HILFE[art]), auswahl, inhalt];
}
const leer = (was) => h('p', { class: 'leise' }, `Noch keine ${was}.${istErwachsen() ? ' Trage oben mit „Neu“ etwas ein.' : ''}`);

async function speichereInfo(pfad, x, daten, d) {
  await api(x ? 'PUT' : 'POST', x ? `${pfad}/${x.id}` : pfad, daten);
  d.close();
  melde('Gespeichert.');
  await lade('infos');
}

// ---------- Kontakte ----------
const nummer = (text) => text.replace(/[^\d+*#]/g, '');
// Kurzform zum Lesen: ohne "https://www." und Schraegstrich am Ende.
const webName = (url) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
const webKnopf = (k) => k.website && /^https?:\/\//i.test(k.website) && h('a', { class: 'knopf breit', id: 'kontakt-website', href: k.website, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Website ${webName(k.website)} öffnen` }, symbol('welt'), h('span', { class: 'webname' }, webName(k.website)));
const dokumenteText = (k) => k.files?.length > 0 && (k.files.length === 1 ? '1 Dokument' : `${k.files.length} Dokumente`);
const istNummer = (text) => nummer(text).length > 2;

function kontaktListe() {
  const alle = zustand.infos.contacts;
  if (!alle.length) return leer('Kontakte');
  return h('ul', { class: 'zeilen' }, alle.map((k) => h('li', { class: 'anhang' },
    h('button', { class: 'liste', type: 'button', id: `kontakt-${k.id}`, onclick: () => kontaktAnsicht(k) },
      h('span', { class: 'eintrag' }, h('b', {}, k.name), h('small', {}, satz([k.phone || k.phone2 || k.address || k.email || (k.website && webName(k.website)), dokumenteText(k), nurErwachseneText(k)])))),
    istNummer(k.phone) && h('a', { class: 'mehr', href: `tel:${nummer(k.phone)}`, 'aria-label': `${k.name} anrufen` }, symbol('telefon')))));
}

function kontaktAnsicht(k) {
  const anruf = (text) => text && (istNummer(text) ? h('a', { class: 'knopf breit', href: `tel:${nummer(text)}` }, symbol('telefon'), text) : h('p', {}, text));
  const d = dialog(k.name, [
    k.adultsOnly && h('p', { class: 'meldung' }, 'Diesen Kontakt sehen nur Erwachsene.'),
    anruf(k.phone), anruf(k.phone2),
    k.email && h('a', { class: 'knopf breit', href: `mailto:${encodeURIComponent(k.email).replace('%40', '@')}` }, symbol('brief'), k.email),
    webKnopf(k),
    angabe('Adresse', k.address), k.address && routeKnopf(k.address), angabe('Notiz', k.note),
    k.files?.length > 0 && h('div', { class: 'anhaenge' }, h('p', { class: 'name' }, 'Dokumente'), h('ul', { class: 'zeilen' }, k.files.map((f) => anhangZeile(f)))),
    istErwachsen() && h('button', { class: 'knopf text breit', type: 'button', onclick: () => { d.close(); kontaktDialog(k); } }, 'Bearbeiten'),
  ].filter(Boolean), 'Schließen');
}

function kontaktDialog(k) {
  const dokumente = anhangFeld(k?.files || [], { titel: 'Dokumente' });
  dokumente.hinweis('Zum Beispiel Speisekarte, Vertrag oder Anfahrt');
  const fuelle = (neu) => { for (const f of ['name', 'phone', 'phone2', 'email', 'address', 'website']) d.querySelector(`[name=${f}]`).value = neu[f]; };
  const d = dialog(k ? 'Kontakt bearbeiten' : 'Neuer Kontakt', [
    !k && telefonbuchFeld(fuelle, (viele) => { d.close(); kontakteAuswahl(viele); }),
    formular([
      feld('Name', { name: 'name', required: true, maxlength: 80, autocomplete: 'off', autofocus: !k && desktop.matches, value: k?.name || '', placeholder: 'z. B. Kinderarzt Dr. Klein' }),
      feld('Telefon', { name: 'phone', type: 'tel', maxlength: 40, autocomplete: 'off', value: k?.phone || '' }),
      feld('Weitere Nummer', { name: 'phone2', type: 'tel', maxlength: 40, autocomplete: 'off', value: k?.phone2 || '' }),
      feld('E-Mail', { name: 'email', type: 'email', maxlength: 120, autocomplete: 'off', value: k?.email || '' }),
      feld('Adresse', { name: 'address', maxlength: 200, autocomplete: 'off', value: k?.address || '', placeholder: 'Straße 1, 12345 Ort' }),
      feld('Website', { name: 'website', inputmode: 'url', maxlength: 500, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: k?.website || '', placeholder: 'z. B. www.pizzeria.de' }),
      h('label', { class: 'feld' }, feldName('Notiz'), h('textarea', { name: 'note', rows: 3, maxlength: 1000 }, k?.note || '')),
      dokumente.feld,
      nurErwachseneFeld(k),
    ], senden('Speichern'), async (f) => speichereInfo('contacts', k, { ...f, files: await dokumente.werte(), adultsOnly: Boolean(f.adultsOnly) }, d)),
    k && loeschKnopf('Kontakt löschen', k.files?.length ? `„${k.name}“ mit allen Dokumenten löschen?` : `„${k.name}“ löschen?`, `contacts/${k.id}`, 'infos', () => d),
  ].filter(Boolean));
  d.addEventListener('close', dokumente.raeumeAuf);
}

// ---------- Kleidergroessen ----------
const GROESSEN = ['Schuhe', 'Hose', 'Oberteil', 'Jacke', 'Kleid', 'Unterwäsche', 'Socken', 'Mütze', 'Handschuhe', 'Fahrradhelm'];

function groessenListe() {
  const alle = zustand.infos.sizes;
  const leute = zustand.members.filter((m) => alle.some((g) => g.memberId === m.id));
  if (!leute.length) return leer('Größen');
  return h('div', { class: 'groessen' }, leute.map((m) => h('section', { class: 'gruppe' }, h('h2', { class: 'mitkreis' }, kreis(m), h('span', { 'aria-hidden': 'true' }, m.name)),
    h('ul', { class: 'zeilen' }, alle.filter((g) => g.memberId === m.id).map((g) => {
      const inhalt = [h('span', { class: 'eintrag' }, h('b', {}, g.label), h('small', {}, satz([`Stand ${vollesDatum(alsTag(new Date(g.changedAt)))}`, nurErwachseneText(g)]))), h('b', { class: 'groesse' }, g.value)];
      return h('li', {}, istErwachsen() ? h('button', { class: 'liste', type: 'button', id: `groesse-${g.id}`, onclick: () => groesseDialog(g) }, inhalt) : h('div', { class: 'liste' }, inhalt));
    })))));
}

const personenAuswahl = (name, aktiv, leer0) => h('select', { name }, leer0 && h('option', { value: '' }, leer0), zustand.members.map((m) => h('option', { value: m.id, selected: m.id === aktiv }, m.name)));

function groesseDialog(g) {
  const d = dialog(g ? 'Größe bearbeiten' : 'Neue Größe', [
    formular([
      h('label', { class: 'feld' }, feldName('Person'), personenAuswahl('memberId', g?.memberId ?? zustand.letzteGroesse)),
      feld('Wofür?', { name: 'label', required: true, maxlength: 40, autocomplete: 'off', list: 'groessenarten', value: g?.label || '', placeholder: 'z. B. Schuhe' }),
      h('datalist', { id: 'groessenarten' }, GROESSEN.map((x) => h('option', { value: x }))),
      feld('Größe', { name: 'value', required: true, maxlength: 40, autocomplete: 'off', autofocus: Boolean(g), value: g?.value || '', placeholder: 'z. B. 34' }),
      nurErwachseneFeld(g),
    ], senden('Speichern'), async (f) => {
      // Meist traegt man mehrere Groessen fuer dieselbe Person ein.
      zustand.letzteGroesse = Number(f.memberId);
      await speichereInfo('sizes', g, { ...f, memberId: Number(f.memberId), adultsOnly: Boolean(f.adultsOnly) }, d);
    }),
    g && loeschKnopf('Größe löschen', `„${g.label}“ löschen?`, `sizes/${g.id}`, 'infos', () => d),
  ].filter(Boolean));
}

// ---------- Wartung ----------
const EINHEITEN = { week: ['Woche', 'Wochen', 'Jede'], month: ['Monat', 'Monate', 'Jeden'], year: ['Jahr', 'Jahre', 'Jedes'] };
const abstandText = (w) => (w.every === 1 ? `${EINHEITEN[w.unit][2]} ${EINHEITEN[w.unit][0]}` : `Alle ${w.every} ${EINHEITEN[w.unit][1]}`);
const faelligText = (w) => { const heute = alsTag(new Date()); return w.due < heute ? `Überfällig seit ${tagText(w.due) === 'Gestern' ? 'gestern' : vollesDatum(w.due)}` : w.due === heute ? 'Heute fällig' : `Fällig am ${vollesDatum(w.due)}`; };

function wartungsListe() {
  const alle = zustand.infos.upkeep;
  if (!alle.length) return leer('Wartungen');
  const heute = alsTag(new Date());
  return h('ul', { class: 'zeilen' }, alle.map((w) => {
    const [wer] = personen([w.memberId]);
    const inhalt = h('span', { class: 'eintrag' }, h('b', {}, w.title), h('small', { class: w.due < heute ? 'ueberfaellig' : null }, faelligText(w)),
      h('small', {}, satz([abstandText(w), wer?.name, w.lastDone && `zuletzt ${vollesDatum(w.lastDone)}`, nurErwachseneText(w)])), w.note && h('small', { class: 'notiz' }, w.note));
    return h('li', { class: 'anhang wartung' }, istErwachsen() ? h('button', { class: 'liste', type: 'button', id: `wartung-${w.id}`, onclick: () => wartungDialog(w) }, inhalt) : h('div', { class: 'liste' }, inhalt),
      w.canDone && h('button', { class: 'knopf', type: 'button', id: `erledigt-${w.id}`, 'aria-label': `${w.title} erledigt`, onclick: () => erledigtDialog(w) }, 'Erledigt'));
  }));
}

function erledigtDialog(w) {
  const heute = alsTag(new Date());
  const d = dialog(w.title, formular([
    feld('Erledigt am', { name: 'date', type: 'date', required: true, max: heute, value: heute }, `Der nächste Termin zählt ab diesem Tag: ${abstandText(w).replace(/^./, (z) => z.toLowerCase())}.`),
  ], senden('Als erledigt eintragen'), async (f) => {
    const { due } = await api('POST', `upkeep/${w.id}/done`, { date: f.date, due: w.due });
    d.close();
    melde(`Nächster Termin: ${vollesDatum(due)}.`);
    await lade('infos');
  }));
}

function wartungDialog(w) {
  const person = personenAuswahl('memberId', w?.memberId ?? (w ? null : zustand.me.id), 'Niemand');
  const warnung = h('p', { class: 'meldung warnung', role: 'status' });
  const pruefe = () => {
    const [m] = personen([Number(person.value)]);
    warnung.textContent = !m ? 'Ohne zuständige Person kommt keine Erinnerung.' : m.reachable ? '' : `${m.name} hat ${m.username ? 'keine Benachrichtigungen eingeschaltet' : 'keine Anmeldung'} und bekommt keine Erinnerung.`;
  };
  person.addEventListener('change', pruefe);
  pruefe();
  const d = dialog(w ? 'Wartung bearbeiten' : 'Neue Wartung', [
    formular([
      feld('Was?', { name: 'title', required: true, maxlength: 80, autocomplete: 'off', autofocus: !w, value: w?.title || '', placeholder: 'z. B. Heizung' }),
      h('div', { class: 'zwei' },
        feld('Alle', { name: 'every', type: 'number', inputmode: 'numeric', min: 1, max: 99, required: true, value: w?.every || 1 }),
        h('label', { class: 'feld' }, feldName('Einheit'), h('select', { name: 'unit' }, Object.entries(EINHEITEN).map(([id, [, viele]]) => h('option', { value: id, selected: id === (w?.unit || 'year') }, viele))))),
      feld('Nächster Termin', { name: 'due', type: 'date', required: true, value: w?.due || '' }),
      h('label', { class: 'feld' }, feldName('Wer kümmert sich?'), person, h('small', {}, 'Wird eine Woche vorher und am Tag selbst um 8 Uhr erinnert.')), warnung,
      h('label', { class: 'feld' }, feldName('Notiz'), h('textarea', { name: 'note', rows: 3, maxlength: 1000 }, w?.note || '')),
      nurErwachseneFeld(w),
    ], senden('Speichern'), (f) => speichereInfo('upkeep', w, { ...f, every: Number(f.every), memberId: Number(f.memberId) || null, adultsOnly: Boolean(f.adultsOnly) }, d)),
    w && loeschKnopf('Wartung löschen', `„${w.title}“ löschen?`, `upkeep/${w.id}`, 'infos', () => d),
  ].filter(Boolean));
}

// ---------- Baustein fuer "Heute" ----------
// Auf dem Handy fuehrt nur dieser Weg zu den Infos. Am Desktop erscheint die Zeile nur, wenn etwas ansteht.
function infosHeute() {
  const heute = alsTag(new Date());
  const faellig = zustand.infos.upkeep.filter((w) => w.memberId === zustand.me.id && w.due <= heute);
  if (!faellig.length) return null;
  return h('ul', { class: 'zeilen' }, h('li', {}, h('button', { class: 'liste', type: 'button', id: 'zu-infos', onclick: () => { if (faellig.length) zustand.infoArt = 'upkeep'; wechsleZu('infos'); } },
    h('span', { class: 'eintrag' }, h('b', {}, 'Familien-Infos'), h('small', { class: faellig.length ? 'ueberfaellig' : null }, faellig.length ? `Wartung fällig: ${faellig.map((w) => w.title).join(', ')}` : `Kontakte, Kleidergrößen, Wartung`)), symbol('rechts'))));
}
