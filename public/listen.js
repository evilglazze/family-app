'use strict';
// Ansicht Einkauf und die gemeinsame Hakenzeile. Helfer wie h(), api() und dialog() stehen in app.js.

// Nach dem Antippen sofort anzeigen, dann speichern und den echten Stand holen.
async function haken(bereich, eintrag, pfad, done, mehr = {}) {
  const vorher = { ...eintrag };
  eintrag.done = done;
  eintrag.doneAt = done ? Date.now() : null;
  if (done && 'doneBy' in eintrag) eintrag.doneBy = zustand.me.id;
  // Einkaufshaken werden zuerst auf dem Geraet gemerkt und dann gesendet, so gehen sie ohne Netz nicht verloren.
  if (bereich === 'shopping') {
    merkeHaken(eintrag.id, done);
    zustand.neuZeichnen();
    const { problem } = offline.an ? {} : await reicheNach();
    if (problem) melde(problem);
    else if (done) melde('Abgehakt.', () => haken(bereich, eintrag, pfad, false, mehr));
    return offline.an || lade(bereich);
  }
  zustand.neuZeichnen();
  try {
    await api('PUT', `${pfad}/done`, { done, ...mehr });
    if (done) melde('Abgehakt.', () => haken(bereich, eintrag, pfad, false, mehr));
  } catch (err) {
    melde(err.message);
    if (err.keineVerbindung) { Object.assign(eintrag, vorher); zustand.neuZeichnen(); }
  }
  await lade(bereich);
}

// "nurKreis": Abgehakt wird nur am Kreis, der Text oeffnet den Eintrag. Sonst zaehlt die ganze Zeile.
function hakenzeile({ id, done, titel, zusatz, rechts, hoch, bearbeiten, umschalten, nurKreis }) {
  if (nurKreis) return h('li', { class: `zeile geteilt${done ? ' fertig' : ''}${hoch ? ' hoch' : ''}` },
    h('label', {}, h('input', { type: 'checkbox', class: 'kreis', id, checked: done, 'aria-label': `${titel} erledigt`, onchange: (e) => umschalten(e.target.checked) })),
    h('button', { class: 'zeilentext', type: 'button', id: `${id}-mehr`, onclick: bearbeiten }, h('span', { class: 'eintrag' }, h('b', {}, titel), zusatz), rechts, symbol('rechts')));
  return h('li', { class: `zeile${done ? ' fertig' : ''}${hoch ? ' hoch' : ''}` },
    h('label', {},
      h('input', { type: 'checkbox', class: 'kreis', id, checked: done, onchange: (e) => umschalten(e.target.checked) }),
      h('span', { class: 'eintrag' }, h('b', {}, titel), zusatz), rechts),
    h('button', { class: 'mehr', type: 'button', id: `${id}-mehr`, 'aria-label': `${titel} bearbeiten`, onclick: bearbeiten }, symbol('mehr')));
}

function abschnitt(titel, zeilen, klasse) {
  return zeilen.length > 0 && h('section', { class: 'gruppe' }, h('h2', { class: klasse }, titel), h('ul', { class: 'zeilen' }, zeilen));
}

function loeschKnopf(text, frage, pfad, bereich, d) {
  return h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
    if (!confirm(frage)) return;
    try { await api('DELETE', pfad); d().close(); await lade(bereich); melde('Gelöscht.'); } catch (err) { melde(err.message); }
  } }, text);
}

// ---------- Einkauf ----------
const aktiveListe = () => zustand.lists.find((l) => l.id === zustand.listeId);

// Ohne Auswahl erscheint die Uebersicht, sonst die Seite der Liste.
function oeffneListe(id) {
  zustand.listeId = id;
  zeige();
  scrollTo(0, 0);
  fokusLinks(id && `liste-${id}`);
}

function ansichtEinkauf() {
  if (zustand.einkaufArt === 'packen') return ansichtPacken();
  if (desktop.matches && !aktiveListe()) zustand.listeId = zustand.lists[0]?.id;
  const offen = Boolean(aktiveListe());
  return zweiTeile(offen, ansichtListen, offen ? ansichtListe : () => [h('p', { class: 'leise' }, zustand.lists.length ? 'Wähle links eine Liste.' : '')]);
}

function ansichtListen() {
  const alle = h('div', { class: 'stapel' });
  zustand.neuZeichnen = () => ersetze(alle, zustand.lists.length
    ? h('ul', { class: 'zeilen' }, zustand.lists.map((l) => {
      const offen = l.items.filter((i) => !i.done).length;
      return h('li', {}, h('button', { class: 'liste', type: 'button', id: `liste-${l.id}`, 'aria-current': l.id === zustand.listeId && 'true', onclick: () => oeffneListe(l.id) },
        h('span', { class: 'eintrag' }, h('b', {}, l.name), h('small', {}, offen ? `Noch ${offen} Artikel` : l.items.length ? 'Alles im Wagen' : 'Leer')), symbol('rechts')));
    }))
    : h('p', { class: 'leise' }, 'Noch keine Einkaufsliste. Lege oben mit „Liste“ die erste an.'));
  zustand.neuZeichnen();
  return [kopf('Listen', kopfKnopf('Liste', aktiveListe() ? '' : 'haupt', () => listeDialog()), 'h-einkauf'), einkaufWahl(), alle];
}

function ansichtListe() {
  const titel = h('h1', {});
  const oben = h('div', { class: 'stapel' });
  const eintraege = h('div', { class: 'stapel' });
  const eingabe = formular([h('div', {},
    h('input', { name: 'text', 'aria-label': 'Artikel', placeholder: 'Neuer Artikel', maxlength: 120, required: true, autocomplete: 'off', enterkeyhint: 'done' }),
    h('input', { name: 'amount', 'aria-label': 'Menge', placeholder: 'Menge', maxlength: 30, autocomplete: 'off', enterkeyhint: 'done' }),
    h('button', { class: 'knopf haupt', type: 'submit', 'aria-label': 'Artikel hinzufügen' }, symbol('plus')))], null,
  async (d) => {
    await api('POST', `shopping/lists/${aktiveListe().id}/items`, d);
    eingabe.reset();
    eingabe.elements.text.focus();
    await lade('shopping');
  });
  eingabe.classList.add('schnell');

  const zeile = (i) => hakenzeile({
    id: `artikel-${i.id}`, done: i.done, titel: i.amount ? `${i.text}, ${i.amount}` : i.text,
    umschalten: (an) => haken('shopping', i, `shopping/items/${i.id}`, an),
    bearbeiten: () => artikelDialog(i),
  });
  zustand.neuZeichnen = () => {
    const liste = aktiveListe();
    // Jemand anderes hat die Liste geloescht
    if (!liste) return oeffneListe(null);
    titel.textContent = liste.name;
    const offen = liste.items.filter((i) => !i.done);
    const imWagen = liste.items.filter((i) => i.done);
    // Die naechsten Termine, an denen die Liste haengt.
    const heute = alsTag(new Date());
    const termine = (liste.events || []).filter((x) => x.date >= heute).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
    const aufgaben = aufgabenDer(liste).slice(0, 3);
    ersetze(oben, termine.length + aufgaben.length > 0 && h('ul', { class: 'zeilen' }, termine.map((x) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `liste-termin-${x.id}`, onclick: () => wechsleZu('kalender', x.date) }, symbol('kalender'),
      h('span', { class: 'eintrag' }, h('b', {}, x.title), h('small', {}, satz([tagTitel(x.date), x.series && 'Gilt für jeden Termin', x.remind && 'Erinnerung am Vorabend']))), symbol('rechts')))),
    aufgaben.map((t) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `liste-aufgabe-${t.id}`, onclick: () => zeigeAufgabe(t) }, symbol('aufgaben'),
      h('span', { class: 'eintrag' }, h('b', {}, t.title), h('small', {}, satz([t.due ? tagText(t.due) : 'Aufgabe', t.dueTime, personen(t.assignees).map((m) => m.name).join(', ')]))), symbol('rechts'))))));
    ersetze(eintraege,
      !liste.items.length && h('p', { class: 'leise' }, 'Noch keine Artikel. Trage den ersten ein.'),
      liste.items.length > 0 && !offen.length && h('p', { class: 'leise' }, 'Alles im Wagen.'),
      abschnitt(`Noch ${offen.length} Artikel`, offen.map(zeile)),
      abschnitt('Im Wagen', imWagen.map(zeile), 'leise'),
      imWagen.length > 0 && h('button', { class: 'knopf', type: 'button', id: 'aufraeumen', onclick: async () => {
        try { await api('POST', `shopping/lists/${liste.id}/clear`); } catch (err) { melde(err.message); }
        await lade('shopping');
      } }, 'Abgehakte entfernen'),
      h('div', { class: 'platz' }));
  };
  zustand.neuZeichnen();
  return [
    h('button', { class: 'zurueck nurschmal', type: 'button', onclick: () => oeffneListe(null) }, symbol('links'), 'Alle Listen'),
    h('header', { class: 'kopf' }, mitHilfe(titel, 'h-einkauf'), h('button', { class: 'knopf', type: 'button', onclick: () => listeDialog(aktiveListe()) }, 'Bearbeiten')),
    oben, eintraege, eingabe];
}

function artikelDialog(i) {
  const d = dialog('Artikel bearbeiten', [
    formular([
      feld('Artikel', { name: 'text', required: true, maxlength: 120, autocomplete: 'off', value: i.text }),
      feld('Menge', { name: 'amount', maxlength: 30, autocomplete: 'off', value: i.amount }),
    ], senden('Speichern'), async (f) => {
      await api('PUT', `shopping/items/${i.id}`, f);
      d.close();
      await lade('shopping');
    }),
    loeschKnopf('Artikel löschen', `„${i.text}“ löschen?`, `shopping/items/${i.id}`, 'shopping', () => d),
  ]);
}

function listeDialog(liste) {
  const mitTafel = liste && (zustand.hasBoards || liste.onBoard);
  const d = dialog(liste ? 'Liste bearbeiten' : 'Neue Einkaufsliste', [
    formular([feld('Name', { name: 'name', required: true, maxlength: 40, autocomplete: 'off', autofocus: !liste, value: liste?.name || '' }),
      mitTafel && h('div', { class: 'karte zugang' }, schalterzeile({ name: 'onBoard', checked: Boolean(liste.onBoard) }, 'Auf der Familientafel zeigen', 'Dort kann jeder Artikel eintragen, ändern, abhaken und löschen'))].filter(Boolean),
      senden(liste ? 'Speichern' : 'Liste anlegen'), async (f) => {
        const antwort = await api(liste ? 'PUT' : 'POST', liste ? `shopping/lists/${liste.id}` : 'shopping/lists', { name: f.name, ...(mitTafel && { onBoard: Boolean(f.onBoard) }) });
        d.close();
        await lade('shopping');
        if (!liste) oeffneListe(antwort.id);
      }),
    liste && h('button', { class: 'knopf breit', type: 'button', id: 'liste-termin', onclick: () => terminWaehlen(async (t) => {
      try { await api('PUT', `events/${t.id}/lists`, { add: [{ id: liste.id }], remove: [] }); d.close(); melde(`Hängt jetzt an „${t.title}“.`); } catch (err) { melde(err.message); }
      await lade('shopping');
    }) }, 'An einen Termin hängen'),
    liste && h('button', { class: 'knopf breit', type: 'button', id: 'liste-aufgabe', onclick: () => aufgabeWaehlen(liste, async (t) => {
      try { await api('PUT', `todos/${t.id}/lists`, { add: [liste.id], remove: [] }); d.close(); melde(`Hängt jetzt an „${t.title}“.`); } catch (err) { melde(err.message); }
      await lade('todos');
    }) }, 'An eine Aufgabe hängen'),
    liste && zustand.me.role === 'admin' && loeschKnopf('Liste löschen',
      `„${liste.name}“ mit allen Artikeln löschen? Das lässt sich nicht rückgängig machen.`, `shopping/lists/${liste.id}`, 'shopping', () => d),
  ].filter(Boolean));
}
