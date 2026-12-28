'use strict';
// Suche ueber alles. Termine sucht der Server, weil das Geraet nur den gezeigten Zeitraum kennt.
// Aufgaben, Einkauf, Pinnwand und Familien-Infos liegen schon hier, und nur, was diese Person sehen darf.

// Dieselbe Regel wie in server/suche.js.
const falte = (t) => t.toLocaleLowerCase('de').replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');
const JE_BEREICH = 5;

function ansichtSuche() {
  zustand.suchtext ||= '';
  const alleZeigen = new Set();
  let termine = null; // { text, upcoming, past, ... } der letzten Antwort
  let fehler = '';
  let nr = 0;
  let uhr;
  let gesehen = zustand.events;

  const eingabe = h('input', { type: 'search', id: 'suchfeld', 'aria-label': 'Suchen', placeholder: 'Termin, Artikel, Kontakt …', maxlength: 100, autocomplete: 'off', autocapitalize: 'none', enterkeyhint: 'search', value: zustand.suchtext,
    oninput: () => { zustand.suchtext = eingabe.value; alleZeigen.clear(); clearTimeout(uhr); uhr = setTimeout(frage, 250); zeichne(); } });
  const stand = h('p', { class: 'leise', role: 'status' });
  const treffer = h('div', { class: 'stapel' });
  const text = () => zustand.suchtext.trim();

  async function frage() {
    const q = text();
    const ich = ++nr;
    if (q.length < 2 || offline.an) return zeichne();
    try {
      const antwort = await api('POST', 'events/search', { q }, {}, 15000);
      if (ich !== nr) return; // Inzwischen steht etwas anderes im Feld
      termine = { ...antwort, text: q };
      fehler = '';
    } catch (err) {
      if (ich !== nr) return;
      fehler = err.message;
    }
    zeichne();
  }

  function zeichne() {
    const q = text();
    if (q.length < 2) {
      stand.textContent = q ? 'Noch ein Zeichen.' : 'Gesucht wird in Terminen, Aufgaben, Einkauf, Packlisten, Pinnwand und Familien-Infos.';
      return ersetze(treffer);
    }
    const worte = falte(q).split(/\s+/);
    const passt = (...teile) => { const t = falte(teile.filter(Boolean).join('\n')); return worte.every((w) => t.includes(w)); };
    const namen = (ids) => personen(ids).map((m) => m.name);
    // Zeigt die Stelle, an der ein Wort steht, wenn sie sonst nirgends zu sehen ist.
    const stelle = (sichtbar, lang) => {
      const zeile = falte(sichtbar);
      const wort = worte.find((w) => !zeile.includes(w));
      if (!wort || !lang) return '';
      const woerter = lang.split(/\s+/);
      const i = woerter.findIndex((x) => falte(x).includes(wort));
      if (i < 0) return '';
      const von = Math.max(0, i - 4);
      return `${von ? '… ' : ''}${woerter.slice(von, i + 8).join(' ')}${i + 8 < woerter.length ? ' …' : ''}`;
    };
    const zeile = (id, titel, zusatz, oeffne, mehr) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `treffer-${id}`, onclick: oeffne },
      h('span', { class: 'eintrag' }, h('b', { class: 'zweizeilig' }, titel), zusatz && h('small', {}, zusatz), mehr && h('small', { class: 'fundstelle' }, mehr)), symbol('rechts')));

    const terminZeile = (e) => {
      const sichtbar = [e.title, e.place, kategorieName(e.category), ...namen(e.members), abholText(e)].filter(Boolean).join(' ');
      const datei = e.files.find((f) => stelle(sichtbar, f.name));
      const fund = stelle(sichtbar, e.note) || (datei && `Anhang: ${datei.name}`);
      return h('div', { class: 'suchtermin' }, h('h3', {}, tagTitel(e.start) + (e.start.slice(0, 4) === alsTag(new Date()).slice(0, 4) ? '' : ` ${e.start.slice(0, 4)}`), e.repeat && !e.birthday && h('small', {}, wiederholungText(e.repeat))), terminKarte(e, e.start), fund && h('small', { class: 'fundstelle' }, fund));
    };
    // Eine Serie kann offen und gerade erledigt zugleich in der Liste stehen, die offene Zeile gewinnt.
    const aufgaben = zustand.todos.filter((t, i, alle) => alle.findIndex((x) => x.id === t.id) === i && passt(t.title, t.note, ...namen(t.assignees)));
    const einkauf = zustand.lists.flatMap((l) => [
      ...(passt(l.name) ? [zeile(`liste-${l.id}`, l.name, 'Einkaufsliste', () => oeffne(l.id))] : []),
      ...l.items.filter((i) => passt(i.text, i.amount)).map((i) => zeile(`artikel-${i.id}`, i.amount ? `${i.text}, ${i.amount}` : i.text, satz([l.name, i.done && 'im Wagen']), () => oeffne(l.id))),
    ]);
    function oeffne(id) { Object.assign(zustand, { ansicht: 'einkauf', einkaufArt: 'einkauf' }); oeffneListe(id); }
    const packen = zustand.packs.flatMap((p) => [
      ...(passt(p.name) ? [zeile(`pack-${p.id}`, p.name, p.template ? 'Vorlage für Packlisten' : satz(['Packliste', packStand(p)]), () => oeffnePack(p.id))] : []),
      // Eintraege aus Vorlagen stuenden sonst doppelt da.
      ...(p.template ? [] : p.items.filter((i) => passt(i.text, ...namen([i.member])))).map((i) => zeile(`teil-${i.id}`, i.text, satz([p.name, namen([i.member])[0] || 'Gemeinsam', i.done && 'gepackt']), () => oeffnePack(p.id))),
    ]);
    const zettel = sichtbareZettel().filter((z) => passt(z.text, autorVon(z).name, ...(z.poll?.options.map((o) => o.text) || []), ...z.files.map((f) => f.name)));
    const { contacts, sizes, upkeep } = zustand.infos;
    const zuInfos = (art) => () => { zustand.infoArt = art; wechsleZu('infos'); };
    const infos = [
      ...contacts.filter((k) => passt(k.name, k.phone, nummer(k.phone), k.phone2, nummer(k.phone2), k.email, k.address, k.website, k.note, ...(k.files || []).map((f) => f.name))).map((k) => zeile(`kontakt-${k.id}`, k.name, satz([k.phone || k.phone2 || k.address || k.email || (k.website && webName(k.website)), nurErwachseneText(k)]), () => kontaktAnsicht(k), stelle([k.name, k.phone].join(' '), [k.address, k.email, k.website && webName(k.website), k.note, ...(k.files || []).map((f) => f.name)].filter(Boolean).join(' ')))),
      ...sizes.filter((g) => passt(g.label, g.value, ...namen([g.memberId]))).map((g) => zeile(`groesse-${g.id}`, `${namen([g.memberId])[0] || ''}: ${g.label} ${g.value}`, 'Größe', istErwachsen() ? () => groesseDialog(g) : zuInfos('sizes'))),
      ...upkeep.filter((w) => passt(w.title, w.note, ...namen([w.memberId]))).map((w) => zeile(`wartung-${w.id}`, w.title, satz(['Wartung', faelligText(w)]), istErwachsen() ? () => wartungDialog(w) : zuInfos('upkeep'), stelle(w.title, w.note))),
    ];

    const teil = (schluessel, titel, liste, gesamt, alsListe = true) => {
      if (!liste.length) return null;
      const gezeigt = alleZeigen.has(schluessel) ? liste : liste.slice(0, JE_BEREICH);
      return h('section', { class: 'gruppe', id: `suche-${schluessel}` }, h('h2', {}, `${titel} (${gesamt})`), alsListe ? h('ul', { class: 'zeilen' }, gezeigt) : gezeigt,
        gezeigt.length < liste.length && h('button', { class: 'knopf breit', type: 'button', id: `mehr-${schluessel}`, onclick: () => { alleZeigen.add(schluessel); zeichne(); } }, liste.length < gesamt ? `Erste ${liste.length} anzeigen` : `Alle ${liste.length} anzeigen`),
        gezeigt.length === liste.length && liste.length < gesamt && h('p', { class: 'leise' }, `Weitere ${gesamt - liste.length} werden nicht gezeigt. Ein zweites Wort grenzt die Suche ein.`));
    };
    const aktuell = termine?.text === q && !offline.an ? termine : null;
    const anzahl = (aktuell ? aktuell.upcomingTotal + aktuell.pastTotal : 0) + aufgaben.length + einkauf.length + packen.length + zettel.length + infos.length;
    stand.textContent = offline.an ? 'Du bist offline. Termine lassen sich gerade nicht durchsuchen.' : fehler || (!aktuell ? 'Termine werden gesucht …' : anzahl ? `${anzahl} Treffer` : 'Nichts gefunden.');
    ersetze(treffer,
      aktuell && teil('kommend', 'Kommende Termine', aktuell.upcoming.map(terminZeile), aktuell.upcomingTotal, false),
      teil('aufgaben', 'Aufgaben', aufgaben.map((t) => zeile(`todo-${t.id}`, t.title, satz([t.done ? 'Erledigt' : t.due && [tagText(t.due), t.dueTime].filter(Boolean).join(', '), namen(t.assignees).join(', ')]), () => todoDialog(t), stelle(t.title, t.note))), aufgaben.length),
      teil('einkauf', 'Einkaufslisten', einkauf, einkauf.length),
      teil('packen', 'Packlisten', packen, packen.length),
      teil('pinnwand', 'Pinnwand', zettel.map((z) => zeile(`zettel-${z.id}`, z.text, satz([autorVon(z).name, z.poll && 'Abstimmung']), () => {
        wechsleZu('pinnwand');
        const el = document.getElementById(`wand-${z.id}`);
        el?.scrollIntoView({ block: 'center' });
        el?.focus({ preventScroll: true });
      }, stelle(z.text, [...z.files.map((f) => f.name), ...(z.poll?.options.map((o) => o.text) || [])].join(' ')))), zettel.length),
      teil('infos', 'Familien-Infos', infos, infos.length),
      aktuell && teil('vergangen', 'Vergangene Termine', aktuell.past.map(terminZeile), aktuell.pastTotal, false));
  }

  zustand.neuZeichnen = () => {
    zeichne();
    // Nach einer Aenderung an Terminen stimmt die letzte Antwort nicht mehr.
    if (zustand.events !== gesehen) { gesehen = zustand.events; frage(); }
  };
  zeichne();
  frage();
  return [zurueckKnopf(),
    kopf('Suche', null, 'h-suche'), h('div', { class: 'suchzeile' }, symbol('suche'), eingabe), stand, treffer];
}

// Muss direkt aus dem Antippen kommen, sonst oeffnet das iPhone die Tastatur nicht.
function oeffneSuche() {
  wechsleZu('suche');
  const el = document.getElementById('suchfeld');
  el.focus();
  el.select();
}
