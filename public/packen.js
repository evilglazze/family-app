'use strict';
// Packlisten und Vorlagen, im Bereich "Listen". Dazu das Feld am Termin.

const aktivePack = () => zustand.packs.find((p) => p.id === zustand.packId);
const packStand = (p) => { const n = p.items.filter((i) => i.done).length; return !p.items.length ? 'Noch leer' : n === p.items.length ? 'Alles gepackt' : `${n} von ${p.items.length} gepackt`; };
const teileText = (n) => (n === 1 ? '1 Eintrag' : `${n} Einträge`);
const packListen = () => zustand.packs.filter((p) => !p.template);
const vorlagen = () => zustand.packs.filter((p) => p.template).sort((a, b) => a.name.localeCompare(b.name, 'de'));

// Umschalter ueber beiden Uebersichten unter "Listen".
function einkaufWahl() {
  return h('div', { class: 'auswahl', role: 'radiogroup', 'aria-label': 'Anzeigen' },
    waehle('radio', 'einkaufart', [['einkauf', 'Einkaufslisten'], ['packen', 'Packlisten']], (w) => w === (zustand.einkaufArt || 'einkauf'), (w) => {
      Object.assign(zustand, { einkaufArt: w, listeId: null, packId: null });
      zeige();
      app.querySelector('[name=einkaufart]:checked')?.focus();
    }));
}

function oeffnePack(id) {
  Object.assign(zustand, { ansicht: 'einkauf', einkaufArt: 'packen', packId: id });
  zeige();
  scrollTo(0, 0);
  fokusLinks(id && `pack-${id}`);
}

function ansichtPacken() {
  if (desktop.matches && !aktivePack()) zustand.packId = (packListen()[0] || vorlagen()[0])?.id ?? null;
  const offen = Boolean(aktivePack());
  return zweiTeile(offen, ansichtPacklisten, offen ? ansichtPack : () => [h('p', { class: 'leise' }, '')]);
}

function ansichtPacklisten() {
  const alle = h('div', { class: 'stapel' });
  const zeile = (p, zusatz) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `pack-${p.id}`, 'aria-current': p.id === zustand.packId && 'true', onclick: () => oeffnePack(p.id) },
    h('span', { class: 'eintrag' }, h('b', {}, p.name), h('small', {}, zusatz)), symbol('rechts')));
  // Was bald ansteht, zuerst. Ohne Termin danach, das Neueste oben.
  const rang = (p) => p.event?.date || '9999';
  zustand.neuZeichnen = () => {
    const listen = packListen().sort((a, b) => rang(a).localeCompare(rang(b)) || b.id - a.id);
    ersetze(alle,
      listen.length ? h('ul', { class: 'zeilen' }, listen.map((p) => zeile(p, satz([packStand(p), p.event && tagText(p.event.date)]))))
        : h('p', { class: 'leise' }, 'Noch keine Packliste. Lege oben mit „Neu“ die erste an.'),
      h('section', { class: 'gruppe' }, h('h2', {}, 'Vorlagen'),
        vorlagen().length ? h('ul', { class: 'zeilen' }, vorlagen().map((p) => zeile(p, teileText(p.items.length))))
          : h('p', { class: 'leise' }, 'Eine Vorlage ist eine Liste, die ihr immer wieder braucht, zum Beispiel fürs Schwimmbad.'),
        istErwachsen() && h('button', { class: 'knopf breit', type: 'button', id: 'neue-vorlage', onclick: () => packDialog(null, { vorlage: true }) }, 'Vorlage anlegen')));
  };
  zustand.neuZeichnen();
  return [kopf('Listen', kopfKnopf('Neu', aktivePack() ? '' : 'haupt', () => packDialog()), 'h-packlisten'), einkaufWahl(), alle];
}

function ansichtPack() {
  const titel = h('h1', {});
  const oben = h('div', { class: 'stapel' });
  const eintraege = h('div', { class: 'stapel' });
  const darf = !aktivePack().template || istErwachsen();
  const fuer = h('select', { name: 'fuer', 'aria-label': 'Für wen?' },
    [['', 'Gemeinsam'], ...zustand.members.map((m) => [m.id, m.name]), ['alle', 'Alle einzeln']].map(([wert, text]) => h('option', { value: wert, selected: String(wert) === (zustand.packFuer || '') }, text)));
  fuer.addEventListener('change', () => { zustand.packFuer = fuer.value; });
  const eingabe = darf && formular([h('div', {},
    h('input', { name: 'text', 'aria-label': 'Eintrag', placeholder: 'Was muss mit?', maxlength: 120, required: true, autocomplete: 'off', enterkeyhint: 'done' }), fuer,
    h('button', { class: 'knopf haupt', type: 'submit', 'aria-label': 'Eintrag hinzufügen' }, symbol('plus')))], null,
  async (d) => {
    const liste = aktivePack();
    const { ids } = await api('POST', `packs/${liste.id}/items`, { text: d.text, members: d.fuer === 'alle' ? zustand.members.map((m) => m.id) : d.fuer ? [Number(d.fuer)] : [] });
    // reset() statt leeren, sonst gilt das Pflichtfeld sofort als falsch ausgefuellt.
    eingabe.reset();
    fuer.value = zustand.packFuer || '';
    eingabe.elements.text.focus();
    if (hatVorlage(liste)) melde('Hinzugefügt.', () => inVorlage(ids), 'Auch in die Vorlage');
    await lade('packs');
  });
  eingabe && eingabe.classList.add('schnell', 'packneu');

  const offen = () => aktivePack().items.filter((i) => !i.done).length;
  const allesGepackt = h('button', { class: 'knopf breit', type: 'button', id: 'alles-gepackt', onclick: async () => {
    const { id } = aktivePack();
    const n = offen();
    if (!confirm(`Ist wirklich alles gepackt? ${n === 1 ? '1 Eintrag ist noch offen und wird' : `${n} Einträge sind noch offen und werden`} für alle abgehakt.`)) return;
    try {
      const { ids } = await api('PUT', `packs/${id}/done`, { done: true });
      melde('Alles gepackt.', async () => {
        try { await api('PUT', `packs/${id}/done`, { done: false, ids }); } catch (err) { melde(err.message); }
        await lade('packs');
      });
    } catch (err) { melde(err.message); }
    await lade('packs');
  } }, symbol('aufgaben'), 'Alles gepackt!');

  const zeile = (i) => hakenzeile({ id: `teil-${i.id}`, done: i.done, titel: i.text, umschalten: (an) => haken('packs', i, `packs/items/${i.id}`, an), bearbeiten: () => teilDialog(i) });
  const vorlageZeile = (i) => h('li', {}, darf ? h('button', { class: 'liste', type: 'button', id: `teil-${i.id}`, onclick: () => teilDialog(i) }, h('span', { class: 'eintrag' }, i.text), symbol('mehr')) : h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, i.text)));
  zustand.neuZeichnen = () => {
    const p = aktivePack();
    // Jemand anderes hat die Liste geloescht
    if (!p) return oeffnePack(null);
    titel.textContent = p.name;
    ersetze(oben,
      p.template ? h('p', { class: 'leise' }, `Vorlage mit ${p.items.length === 1 ? '1 Eintrag' : `${p.items.length} Einträgen`}. „Packen starten“ macht daraus eine neue Liste.`) : h('p', { class: 'leise', role: 'status' }, packStand(p)),
      p.template && h('button', { class: 'knopf breit', type: 'button', id: 'packen-starten', onclick: () => packDialog(null, { von: p.id }) }, 'Packen starten'),
      p.event && h('ul', { class: 'zeilen' }, h('li', {}, h('button', { class: 'liste', type: 'button', id: 'pack-termin', onclick: () => wechsleZu('kalender', p.event.date) }, symbol('kalender'),
        h('span', { class: 'eintrag' }, h('b', {}, p.event.title), h('small', {}, satz([tagTitel(p.event.date), p.event.series && 'Gilt für jeden Termin', p.remind && 'Erinnerung am Vorabend']))), symbol('rechts')))));
    const ich = zustand.me.id;
    const gruppen = [ich, null, ...zustand.members.map((m) => m.id).filter((id) => id !== ich)];
    ersetze(eintraege, !p.items.length && h('p', { class: 'leise' }, darf ? 'Noch nichts eingetragen. Wähle neben dem Feld, wer es einpackt.' : 'Noch nichts eingetragen.'),
      gruppen.map((id) => {
        const teile = p.items.filter((i) => i.member === id).sort((a, b) => a.done - b.done);
        if (!teile.length) return null;
        const [m] = personen([id]);
        const stand = !p.template && `${teile.filter((i) => i.done).length} von ${teile.length}`;
        return h('section', { class: 'gruppe', id: `pack-fuer-${id ?? 'alle'}` },
          h('h2', { class: 'mitkreis' }, m && kreis(m), h('span', { 'aria-hidden': m ? 'true' : null }, id === null ? 'Gemeinsam' : id === ich ? 'Für dich' : m.name), stand && h('small', {}, stand)),
          h('ul', { class: 'zeilen' }, teile.map(p.template ? vorlageZeile : zeile)));
      }), !p.template && offen() > 0 && allesGepackt, h('div', { class: 'platz' }));
  };
  zustand.neuZeichnen();
  return [
    h('button', { class: 'zurueck nurschmal', type: 'button', onclick: () => oeffnePack(null) }, symbol('links'), 'Alle Packlisten'),
    h('header', { class: 'kopf' }, mitHilfe(titel, 'h-packlisten'), darf && h('button', { class: 'knopf', type: 'button', onclick: () => packDialog(aktivePack()) }, 'Bearbeiten')),
    oben, eintraege, eingabe].filter(Boolean);
}

const hatVorlage = (p) => istErwachsen() && !p.template && zustand.packs.some((v) => v.id === p.templateId);
async function inVorlage(ids) {
  try { for (const id of ids) await api('POST', `packs/items/${id}/template`); melde('Steht jetzt auch in der Vorlage.'); } catch (err) { melde(err.message); }
  await lade('packs');
}

function teilDialog(i) {
  const liste = zustand.packs.find((p) => p.items.some((x) => x.id === i.id));
  const d = dialog('Eintrag bearbeiten', [
    formular([
      feld('Was?', { name: 'text', required: true, maxlength: 120, autocomplete: 'off', value: i.text }),
      h('label', { class: 'feld' }, feldName('Wer packt es ein?'), h('select', { name: 'member' }, [['', 'Gemeinsam'], ...zustand.members.map((m) => [m.id, m.name])].map(([wert, text]) => h('option', { value: wert, selected: wert === (i.member ?? '') }, text)))),
    ], senden('Speichern'), async (f) => {
      await api('PUT', `packs/items/${i.id}`, { text: f.text, member: Number(f.member) || null });
      d.close();
      await lade('packs');
    }),
    liste && hatVorlage(liste) && h('button', { class: 'knopf breit', type: 'button', onclick: () => { d.close(); inVorlage([i.id]); } }, 'Auch in die Vorlage'),
    loeschKnopf('Eintrag löschen', `„${i.text}“ löschen?`, `packs/items/${i.id}`, 'packs', () => d),
  ].filter(Boolean));
}

// Zeigt zuerst die naechsten vier Wochen, mit Suchwort alle kommenden Termine.
function terminWaehlen(beiWahl) {
  const liste = h('div', { class: 'stapel' });
  let nr = 0;
  let uhr;
  const zeichne = (events, leerText) => ersetze(liste, events.length ? h('ul', { class: 'zeilen' }, events.map((e) => h('li', {}, h('button', { class: 'liste', type: 'button', onclick: () => { d.close(); beiWahl({ id: e.id, title: e.title, date: e.start, series: Boolean(e.repeat) }); } },
    h('span', { class: 'eintrag' }, h('b', {}, e.title), h('small', {}, satz([tagTitel(e.start), e.repeat && 'Serie', personen(e.members).map((m) => m.name).join(', ')])))))))
    : h('p', { class: 'leise' }, leerText));
  async function frage() {
    const ich = ++nr;
    const q = eingabe.value.trim();
    const heute = alsTag(new Date());
    try {
      const events = q.length < 2 ? (await api('GET', `events?from=${heute}&to=${plusTage(heute, 28)}`)).events.filter((e) => e.start >= heute) : (await api('POST', 'events/search', { q })).upcoming;
      // Von einer Serie nur der naechste Termin, die Liste gilt fuer alle.
      if (ich === nr) zeichne(events.filter((e, i) => !e.birthday && events.findIndex((x) => x.id === e.id) === i).slice(0, 20), q.length < 2 ? 'In den nächsten vier Wochen steht nichts an. Suche oben nach dem Termin.' : 'Nichts gefunden.');
    } catch (err) { if (ich === nr) ersetze(liste, h('p', { class: 'meldung fehler', role: 'alert' }, err.message)); }
  }
  const eingabe = h('input', { type: 'search', 'aria-label': 'Termin suchen', placeholder: 'Termin suchen', maxlength: 100, autocomplete: 'off', oninput: () => { clearTimeout(uhr); uhr = setTimeout(frage, 250); } });
  const d = dialog('Termin auswählen', [h('div', { class: 'suchzeile' }, symbol('suche'), eingabe), liste], 'Schließen');
  frage();
}

// "vorgabe": { vorlage } legt eine Vorlage an, { von } startet aus einer, { event } haengt die Liste an einen Termin.
function packDialog(p, vorgabe = {}) {
  const alsVorlage = p ? p.template : Boolean(vorgabe.vorlage);
  let termin = p ? p.event : vorgabe.event || null;
  let geaendert = false;
  const name = feld('Name', { name: 'name', required: true, maxlength: 40, autocomplete: 'off', autofocus: !p && !vorgabe.von && !vorgabe.event, value: p?.name || '', placeholder: 'z. B. Schwimmbad' });
  const nameFeld = name.querySelector('input');
  // Der Name der Vorlage wird vorgeschlagen, solange niemand selbst etwas eingetragen hat.
  let vorschlag = '';
  const schlageVor = () => {
    if (nameFeld.value !== vorschlag) return;
    vorschlag = vorlagen().find((v) => v.id === Number(von.value))?.name || '';
    nameFeld.value = vorschlag;
  };
  const von = h('select', { name: 'from', onchange: schlageVor }, [['', 'Keine, leer anfangen'], ...vorlagen().map((v) => [v.id, `${v.name} (${teileText(v.items.length)})`])].map(([wert, text]) => h('option', { value: wert, selected: wert === vorgabe.von }, text)));
  if (!p && !alsVorlage) schlageVor();

  const erinnern = schalterzeile({ name: 'remind', checked: p?.event ? p.remind : true }, 'Am Vorabend erinnern', 'Um 18 Uhr, wenn noch etwas fehlt. Nur wer beim Termin eingetragen ist.');
  const karte = h('div', { class: 'karte zugang' }, erinnern);
  const auswahl = h('div', { class: 'stapel' });
  const setze = (t) => { termin = t; geaendert = true; zeichne(); };
  function zeichne() {
    karte.hidden = !termin;
    ersetze(auswahl, termin && h('p', {}, h('b', {}, termin.title), h('br'), termin.series ? 'Gilt für jeden Termin der Serie' : tagTitel(termin.date)),
      h('button', { class: 'knopf breit', type: 'button', id: 'termin-waehlen', onclick: () => terminWaehlen(setze) }, termin ? 'Anderen Termin auswählen' : 'Termin auswählen'),
      termin && h('button', { class: 'knopf text breit', type: 'button', onclick: () => setze(null) }, 'Vom Termin lösen'));
  }
  zeichne();
  const d = dialog(p ? (alsVorlage ? 'Vorlage bearbeiten' : 'Packliste bearbeiten') : alsVorlage ? 'Neue Vorlage' : 'Neue Packliste', [
    formular([
      !p && !alsVorlage && vorlagen().length > 0 && h('label', { class: 'feld' }, feldName('Vorlage'), von), name,
      !alsVorlage && h('div', { class: 'feld' }, feldName('Termin (freiwillig)'), auswahl), !alsVorlage && karte,
    ].filter(Boolean), senden(p ? 'Speichern' : alsVorlage ? 'Vorlage anlegen' : 'Packliste anlegen'), async (f) => {
      // Nur schicken, was hier geaendert wurde: Einen Termin, den man nicht sehen darf, soll niemand aus Versehen loesen.
      const daten = { name: f.name, ...(!alsVorlage && (!p || geaendert) && { event: termin && { id: termin.id } }), ...(!alsVorlage && termin && { remind: Boolean(f.remind) }) };
      const antwort = await api(p ? 'PUT' : 'POST', p ? `packs/${p.id}` : 'packs', p ? daten : { ...daten, remind: Boolean(daten.remind), template: alsVorlage, from: Number(f.from) || null });
      d.close();
      await lade('packs');
      if (!p) oeffnePack(antwort.id);
    }),
    p && !alsVorlage && istErwachsen() && !hatVorlage(p) && p.items.length > 0 && h('button', { class: 'knopf breit', type: 'button', onclick: async () => {
      try { await api('POST', 'packs', { name: p.name, template: true, from: p.id }); d.close(); melde('Als Vorlage gespeichert.'); await lade('packs'); } catch (err) { melde(err.message); }
    } }, 'Als Vorlage speichern'),
    p?.canDelete && loeschKnopf(alsVorlage ? 'Vorlage löschen' : 'Packliste löschen', `„${p.name}“ mit allen Einträgen löschen? Das lässt sich nicht rückgängig machen.`, `packs/${p.id}`, 'packs', () => d),
  ].filter(Boolean), undefined, 'h-packlisten');
}

// ---------- Am Termin ----------
// Bei einer Serie gilt eine Liste fuer jeden Termin. Haken auf Packlisten zaehlen nur fuer den, der gerade dran ist (p.event.date).
// Einkaufslisten sind dieselben wie unter "Listen" und duerfen an mehreren Terminen haengen.
const packsAm = (e) => (e.birthday ? [] : (zustand.packs || []).filter((p) => p.event?.id === e.id));
const einkaufAm = (e) => (e.birthday ? [] : (zustand.lists || []).filter((l) => l.events?.some((x) => x.id === e.id)));
const packStandAm = (p, e) => (p.event.date === e.start ? packStand(p) : p.name);
const einkaufStand = (l) => { const n = l.items.filter((i) => !i.done).length; return n ? `Noch ${n} Artikel` : l.items.length ? 'Alles im Wagen' : 'Leer'; };
const listenText = (e) => (e.repeat && e.end < alsTag(new Date()) ? '' : [...packsAm(e).map((p) => `Packliste: ${packStandAm(p, e)}`), ...einkaufAm(e).map((l) => `Einkauf: ${l.name}`)].join(' · '));
const oeffneEinkauf = (id) => { Object.assign(zustand, { ansicht: 'einkauf', einkaufArt: null }); oeffneListe(id); };

// Alle Listen eines Termins zum Oeffnen.
function listenBlock(e, schliesse) {
  const zeile = (name, zusatz, ziel) => h('li', {}, h('button', { class: 'liste', type: 'button', onclick: () => { schliesse(); ziel(); } }, h('span', { class: 'eintrag' }, h('b', {}, `„${name}“ öffnen`), h('small', {}, zusatz)), symbol('rechts')));
  const zeilen = [...packsAm(e).map((p) => zeile(p.name, satz(['Packliste', p.event.date === e.start && packStand(p)]), () => oeffnePack(p.id))),
    ...einkaufAm(e).map((l) => zeile(l.name, satz(['Einkaufsliste', einkaufStand(l)]), () => oeffneEinkauf(l.id)))];
  return zeilen.length > 0 && h('div', { class: 'anhaenge' }, h('p', { class: 'name' }, 'Listen'), h('ul', { class: 'zeilen' }, zeilen));
}

// Pack- und Einkaufslisten im Termin zuordnen, beliebig viele. "e" fehlt bei einem neuen Termin.
// "titel" liefert den Namen fuer neue Listen.
function listenFeld(e, { titel, beiWahl = () => {} }) {
  const alte = e ? [...packsAm(e).map((p) => ({ art: 'pack', id: p.id, name: p.name, remind: p.remind, warRemind: p.remind, war: true })),
    ...einkaufAm(e).map((l) => { const remind = l.events.find((x) => x.id === e.id).remind; return { art: 'einkauf', id: l.id, name: l.name, remind, warRemind: remind, war: true }; })] : [];
  if (e && !e.repeat && !alte.length && e.end < alsTag(new Date())) return null;
  let zeilen = alte.map((z) => ({ ...z }));
  let lage = { serie: Boolean(e?.repeat), nurEiner: false, folgende: false };
  const liste = h('ul', { class: 'zeilen terminlisten' });
  const hinweis = h('small', { role: 'status' });
  const hat = (art, id) => zeilen.some((z) => z.art === art && z.id === id);
  const wahl = h('select', { name: 'listeDazu', 'aria-label': 'Liste hinzufügen', onchange: () => {
    const [art, id] = wahl.value.split('-');
    const nr = Number(id);
    const neu = { vorlage: () => ({ art: 'pack', vorlage: nr, name: vorlagen().find((v) => v.id === nr).name, remind: true }), leer: () => ({ art: 'pack', name: 'Neue Packliste', remind: true }),
      pack: () => ({ art: 'pack', id: nr, name: zustand.packs.find((p) => p.id === nr).name, remind: true }), einkauf: () => ({ art: 'einkauf', id: nr, name: zustand.lists.find((l) => l.id === nr).name, remind: false }),
      einkaufneu: () => ({ art: 'einkauf', name: 'Neue Einkaufsliste', remind: false }) }[art]?.();
    if (!neu) return;
    // Wieder hinzugefuegt, was eben noch da war: Dann gilt der alte Eintrag.
    zeilen.push((neu.id && alte.find((z) => z.art === neu.art && z.id === neu.id && { ...z })) || neu);
    zeichne();
    beiWahl();
  } });
  const packFrei = () => packListen().filter((p) => !hat('pack', p.id)).sort((a, b) => b.id - a.id);
  function zeichne() {
    const option = ([wert, text]) => h('option', { value: wert }, text);
    const gruppe = (label, werte) => werte.length > 0 && h('optgroup', { label }, werte.map(option));
    wahl.replaceChildren(...[option(['', zeilen.length ? 'Weitere hinzufügen …' : 'Hinzufügen …']),
      gruppe('Einkaufslisten', [...zustand.lists.filter((l) => !hat('einkauf', l.id)).map((l) => [`einkauf-${l.id}`, l.name]), ['einkaufneu', 'Neue Einkaufsliste']]),
      gruppe('Packliste neu anlegen', [...vorlagen().map((v) => [`vorlage-${v.id}`, `Aus Vorlage: ${v.name}`]), ['leer', 'Neue, leere Packliste']]),
      gruppe('Vorhandene Packlisten', packFrei().map((p) => [`pack-${p.id}`, p.event && p.event.id !== e?.id ? `${p.name}, ${tagText(p.event.date)}` : p.name]))].filter(Boolean));
    liste.hidden = !zeilen.length;
    liste.replaceChildren(...zeilen.map((z) => {
      const woanders = z.art === 'pack' && z.id && !z.war && zustand.packs.find((p) => p.id === z.id)?.event;
      const zusatz = [z.art === 'pack' ? 'Packliste' : 'Einkaufsliste', !z.id && (z.vorlage ? 'neu aus der Vorlage' : 'heißt dann wie der Termin'), woanders && `hängt gerade an „${woanders.title}“ und zieht hierher um`].filter(Boolean).join(', ');
      return h('li', {}, h('div', { class: 'anhang' }, h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, z.name), h('small', {}, zusatz))),
        h('button', { class: 'mehr', type: 'button', 'aria-label': `${z.name} vom Termin entfernen`, onclick: () => { zeilen = zeilen.filter((x) => x !== z); zeichne(); wahl.focus(); beiWahl(); } }, symbol('weg'))),
      schalterzeile({ checked: z.remind, onchange: (ev) => { z.remind = ev.target.checked; beiWahl(); } }, 'Am Vorabend erinnern'));
    }));
    stelleEin();
  }
  const geaendert = () => zeilen.length !== alte.length || zeilen.some((z) => !z.war || z.remind !== z.warRemind);
  function stelleEin(neu = {}) {
    lage = { ...lage, ...neu };
    const weg = alte.some((z) => !hat(z.art, z.id));
    hinweis.textContent = [zeilen.some((z) => z.remind) && 'Erinnert wird um 18 Uhr, wenn noch etwas fehlt, und nur wer beim Termin eingetragen ist.',
      lage.nurEiner ? (zeilen.some((z) => z.art === 'pack') && 'Packlisten bekommt dieser Termin als eigene Kopie.') : lage.folgende ? zeilen.length > 0 && 'Gilt für diesen und alle folgenden Termine.' : lage.serie && zeilen.length > 0 && 'Gilt für jeden Termin der Serie.',
      weg && (lage.nurEiner ? 'Die anderen Termine behalten ihre Listen.' : lage.folgende ? 'Frühere Termine behalten ihre Listen.' : 'Entfernte Listen bleiben unter „Listen“ erhalten.')].filter(Boolean).join(' ');
    hinweis.hidden = !hinweis.textContent;
  }
  // Nach dem Speichern des Termins. Ein geloester Einzeltermin oder eine neue Serie hat die genannten Packlisten schon bekommen (kopien()).
  async function speichere(id, geloest) {
    // Neue Listen heissen wie der Termin, eine zweite derselben Art wie ihre Vorlage, sonst mit Nummer.
    const namen = new Set();
    const neuerName = (art, sonst) => {
      const [erster, ...weitere] = [titel(), sonst].filter(Boolean).map((x) => x.slice(0, 37).trim());
      let name = [erster, ...weitere].find((x) => !namen.has(art + x));
      for (let i = 2; !name; i++) if (!namen.has(`${art}${erster} ${i}`)) name = `${erster} ${i}`;
      namen.add(art + name);
      return name;
    };
    const angelegt = [];
    if (!geloest) for (const z of alte) if (z.art === 'pack' && !hat('pack', z.id)) await api('PUT', `packs/${z.id}`, { name: z.name, event: null });
    const add = [];
    for (const z of zeilen) {
      if (z.war && z.remind === z.warRemind) continue;
      if (z.art === 'pack') {
        if (z.war) { if (!geloest) await api('PUT', `packs/${z.id}`, { name: z.name, remind: z.remind }); }
        else if (z.id) await api('PUT', `packs/${z.id}`, { name: z.name, event: { id }, remind: z.remind });
        else angelegt.push((await api('POST', 'packs', { name: neuerName('pack', z.vorlage ? z.name : 'Packliste'), template: false, from: z.vorlage || null, event: { id }, remind: z.remind })).id && 'pack');
      } else add.push({ id: z.id || (angelegt.push('einkauf'), (await api('POST', 'shopping/lists', { name: neuerName('einkauf', 'Einkaufsliste') })).id), remind: z.remind });
    }
    const remove = alte.filter((z) => z.art === 'einkauf' && !hat('einkauf', z.id)).map((z) => z.id);
    if (add.length || remove.length) await api('PUT', `events/${id}/lists`, { add, remove });
    if (angelegt.length) melde(angelegt.length === 1 ? (angelegt[0] === 'pack' ? 'Packliste angelegt.' : 'Einkaufsliste angelegt.') : `${angelegt.length} Listen angelegt.`);
  }
  zeichne();
  return { feld: h('div', { class: 'feld' }, feldName('Listen'), liste, wahl, hinweis), stelleEin, speichere, geaendert, anzahl: () => zeilen.length,
    kopien: () => zeilen.filter((z) => z.art === 'pack' && z.war).map((z) => ({ id: z.id, remind: z.remind })) };
}
const ladeListen = () => Promise.all([lade('packs'), lade('shopping')]);

// Fuer Termine, die man nur lesen darf: Listen ordnen trotzdem alle zu.
function listenZuordnen(e, schliesse) {
  const f = listenFeld(e, { titel: () => (e.private ? '' : e.title), beiWahl: () => { f.stelleEin(); knopf.hidden = !f.geaendert(); } });
  const knopf = h('button', { class: 'knopf breit', type: 'button', hidden: true, onclick: async () => {
    knopf.disabled = true;
    try { await f.speichere(e.id, false); schliesse(); } catch (err) { knopf.disabled = false; melde(err.message); }
    await ladeListen();
  } }, 'Listen speichern');
  return f && h('div', { class: 'stapel' }, listenBlock(e, schliesse), f.feld, knopf);
}
