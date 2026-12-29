'use strict';
// Pinnwand: Zettel und Abstimmungen fuer die ganze Familie, dazu die Vorschau auf "Heute".

const ANTWORTEN_MAX = 10;
const sichtbareZettel = () => { const heute = alsTag(new Date()); return zustand.notes.filter((z) => !z.expires || z.expires >= heute); };
const autorVon = (z) => personen([z.author])[0] || { name: 'Ehemaliges Mitglied', color: null };
const autorKreis = (m) => (m.color ? kreis(m) : h('span', { class: 'person', 'aria-hidden': 'true' }, '?'));
const stimmenText = (n) => (n === 1 ? '1 Stimme' : `${n} Stimmen`);

function ansichtPinnwand() {
  const liste = h('div', { class: 'zettelwand' });
  // Bilder bleiben beim Neuzeichnen dieselben Elemente, sonst wuerden sie jedes Mal neu geladen.
  const bilder = new Map();
  zustand.neuZeichnen = () => {
    const zettel = sichtbareZettel();
    ersetze(liste, zettel.length ? zettel.map((z) => zettelKarte(z, bilder)) : h('p', { class: 'leise' }, 'Noch nichts angepinnt. Schreibe oben mit „Neu“ den ersten Zettel.'));
  };
  zustand.neuZeichnen();
  return [zurueckKnopf(),
    kopf('Pinnwand', kopfKnopf('Neu', 'haupt', () => zettelDialog()), 'h-pinnwand'), liste];
}

function zettelKarte(z, bilder) {
  const autor = autorVon(z);
  const bild = (f) => {
    if (!bilder.has(f.id)) bilder.set(f.id, h('button', { class: 'zettelbild', type: 'button', 'aria-label': `${f.name} ansehen`, onclick: () => zeigeAnhang(f) }, h('img', { src: `/api/files/${f.id}`, alt: '', loading: 'lazy' })));
    return bilder.get(f.id);
  };
  const fotos = offline.an ? [] : z.files.filter(istBild);
  const andere = z.files.filter((f) => !fotos.includes(f));
  const angaben = satz([zeitpunktText(z.createdAt), z.changedAt && 'geändert', z.expires && `bis ${tagKurz(z.expires)}`]);
  return h('article', { class: 'zettel', id: `wand-${z.id}`, tabindex: -1, 'data-farbe': autor.color },
    h('header', {}, autorKreis(autor),
      h('div', { class: 'eintrag' }, z.pinned && h('small', { class: 'angeheftet' }, symbol('nadel'), 'Angeheftet'), h('b', {}, autor.name), h('small', {}, angaben)),
      z.canDelete && h('button', { class: 'mehr', type: 'button', id: `zettel-${z.id}`, 'aria-label': `Zettel von ${autor.name} ${z.canEdit ? 'bearbeiten' : 'löschen'}`, onclick: () => (z.canEdit ? zettelDialog(z) : zettelLoeschDialog(z)) }, symbol('mehr'))),
    h('p', { class: `notiz${z.poll ? ' frage' : ''}` }, z.text),
    z.poll && abstimmung(z),
    fotos.length > 0 && h('div', { class: `zettelbilder${fotos.length === 1 ? ' eins' : ''}` }, fotos.map(bild)),
    andere.length > 0 && h('ul', { class: 'zeilen' }, andere.map((f) => anhangZeile(f))));
}

function abstimmung(z) {
  const ich = zustand.me.id;
  const stimme = async (o, an) => {
    const vorher = z.poll.options.map((x) => x.votes);
    for (const x of z.poll.options) {
      const dabei = x === o ? an : z.poll.multiple && x.votes.includes(ich);
      x.votes = dabei ? [...new Set([...x.votes, ich])] : x.votes.filter((id) => id !== ich);
    }
    zustand.neuZeichnen();
    try { await api('PUT', `notes/${z.id}/vote`, { options: z.poll.options.filter((x) => x.votes.includes(ich)).map((x) => x.id) }); }
    catch (err) {
      z.poll.options.forEach((x, i) => { x.votes = vorher[i]; });
      zustand.neuZeichnen();
      melde(err.message);
    }
    await lade('notes');
  };
  const abgegeben = new Set(z.poll.options.flatMap((o) => o.votes)).size;
  return h('fieldset', { class: 'abstimmung' }, h('legend', { class: 'verdeckt-text' }, z.text),
    h('ul', { class: 'zeilen' }, z.poll.options.map((o) => {
      const leute = personen(o.votes);
      return h('li', { class: 'zeile' }, h('label', {},
        h('input', { type: 'checkbox', class: 'kreis', id: `stimme-${o.id}`, checked: o.votes.includes(ich), onchange: (e) => stimme(o, e.target.checked) }),
        h('span', { class: 'eintrag' }, o.text, leute.length > 0 && h('small', {}, leute.map((m) => m.name).join(', '))),
        h('span', { class: 'anzahl', 'aria-label': stimmenText(o.votes.length) }, String(o.votes.length))));
    })),
    h('small', {}, satz([z.poll.multiple ? 'Mehrere Antworten möglich' : 'Eine Antwort möglich', abgegeben === 1 ? '1 Person hat abgestimmt' : `${abgegeben} Personen haben abgestimmt`])));
}

const zettelLoeschen = (z, d) => loeschKnopf(z.poll ? 'Abstimmung löschen' : 'Zettel löschen', z.poll ? 'Abstimmung mit allen Stimmen löschen?' : 'Zettel löschen?', `notes/${z.id}`, 'notes', d);
// Wer die Familie verwaltet, darf fremde Zettel entfernen, aber nicht umschreiben.
function zettelLoeschDialog(z) {
  const d = dialog(`Zettel von ${autorVon(z).name}`, [h('p', { class: 'notiz' }, z.text), h('p', { class: 'meldung' }, 'Ändern kann diesen Zettel nur, wer ihn geschrieben hat.'), zettelLoeschen(z, () => d)], 'Schließen');
}

function zettelDialog(z) {
  let art = z?.poll ? 'poll' : 'note';
  const gestimmt = Boolean(z?.poll?.options.some((o) => o.votes.length));
  const textName = feldName('');
  const text = h('textarea', { name: 'text', rows: 4, maxlength: 1000, required: true, autofocus: !z }, z?.text || '');

  const felder = h('div', { class: 'stapel antworten' });
  const antworten = (z?.poll?.options || [{ text: '' }, { text: '' }]).map((o) => ({ ...o }));
  const mehr = h('button', { class: 'knopf breit', type: 'button', onclick: () => { antworten.push({ text: '' }); zeichneAntworten(); felder.querySelector('.antwort:last-child input').focus(); } }, symbol('plus'), 'Weitere Antwort');
  function zeichneAntworten() {
    mehr.hidden = antworten.length >= ANTWORTEN_MAX;
    felder.replaceChildren(...antworten.map((o, i) => {
      const fest = gestimmt && o.id;
      return h('div', { class: 'antwort' },
        h('input', { 'aria-label': `Antwort ${i + 1}`, placeholder: `Antwort ${i + 1}`, maxlength: 80, required: art === 'poll', autocomplete: 'off', value: o.text, readonly: Boolean(fest), oninput: (e) => { o.text = e.target.value; } }),
        !fest && antworten.length > 2 && h('button', { class: 'mehr', type: 'button', 'aria-label': `Antwort ${i + 1} entfernen`, onclick: () => { antworten.splice(i, 1); zeichneAntworten(); } }, symbol('weg')));
    }));
  }
  const mehrere = schalterzeile({ name: 'multiple', checked: Boolean(z?.poll?.multiple) }, 'Mehrere Antworten möglich');
  const abstimmfeld = h('fieldset', { class: 'stapel' }, h('legend', {}, 'Antworten'),
    gestimmt && h('p', { class: 'meldung' }, 'Es wurde schon abgestimmt. Du kannst nur noch Antworten ergänzen.'), felder, mehr, !gestimmt && h('div', { class: 'karte zugang' }, mehrere));

  const anhaenge = anhangFeld(z?.files || []);
  const stelleEin = () => {
    textName.textContent = art === 'poll' ? 'Frage' : 'Text';
    abstimmfeld.hidden = art !== 'poll';
    zeichneAntworten();
  };
  stelleEin();

  const d = dialog(z ? (z.poll ? 'Abstimmung bearbeiten' : 'Zettel bearbeiten') : 'Neuer Zettel', [
    formular([
      !z && h('div', { class: 'auswahl', role: 'radiogroup', 'aria-label': 'Art' }, waehle('radio', 'art', [['note', 'Zettel'], ['poll', 'Abstimmung']], (w) => w === art, (w) => { art = w; d.querySelector('h2').textContent = w === 'poll' ? 'Neue Abstimmung' : 'Neuer Zettel'; stelleEin(); })),
      h('label', { class: 'feld' }, textName, text), abstimmfeld, anhaenge.feld,
      h('div', { class: 'karte zugang' },
        schalterzeile({ name: 'pinned', checked: Boolean(z?.pinned) }, 'Oben anheften'),
        !z && schalterzeile({ name: 'notify', checked: false }, 'Alle benachrichtigen', 'Schickt eine Nachricht aufs Handy')),
      mitLeeren(feld('Sichtbar bis', { name: 'expires', type: 'date', min: alsTag(new Date()), value: z?.expires || '' }, 'Kann leer bleiben. Sonst wird der Zettel nach diesem Tag gelöscht.')),
    ].filter(Boolean), senden(z ? 'Speichern' : 'Anpinnen'), async (f) => {
      const files = await anhaenge.werte();
      await api(z ? 'PUT' : 'POST', z ? `notes/${z.id}` : 'notes', {
        text: f.text, files, pinned: Boolean(f.pinned), expires: f.expires, ...(!z && { notify: Boolean(f.notify) }),
        ...(art === 'poll' && { poll: { multiple: gestimmt ? z.poll.multiple : Boolean(f.multiple), options: antworten.map(({ id, text: t }) => ({ id, text: t })) } }),
      });
      d.close();
      melde(z ? 'Gespeichert.' : 'Angepinnt.');
      await lade('notes');
    }),
    z && zettelLoeschen(z, () => d),
  ].filter(Boolean), undefined, 'h-pinnwand');
  d.addEventListener('close', anhaenge.raeumeAuf);
}

// ---------- Baustein fuer "Heute" ----------
// Auch leer sichtbar, denn auf dem Handy fuehrt nur dieser Weg zur Pinnwand.
function pinnwandHeute() {
  const zettel = sichtbareZettel();
  if (!zettel.length && !desktop.matches) return null;
  const zeile = (id, inhalt) => h('li', {}, h('button', { class: 'liste', type: 'button', id, onclick: () => wechsleZu('pinnwand') }, inhalt, symbol('rechts')));
  return h('section', { class: 'gruppe' }, h('h2', {}, 'Pinnwand'), h('ul', { class: 'zeilen' },
    zettel.slice(0, 3).map((z) => {
      const autor = autorVon(z);
      const offen = z.poll && !z.poll.options.some((o) => o.votes.includes(zustand.me.id));
      return zeile(`heute-zettel-${z.id}`, [autorKreis(autor), h('span', { class: 'eintrag' }, h('b', { class: 'zweizeilig' }, z.text),
        h('small', {}, satz([z.pinned && 'Angeheftet', z.poll && (offen ? 'Abstimmung, du fehlst noch' : 'Abstimmung'), z.files.length > 0 && (z.files.length === 1 ? '1 Anhang' : `${z.files.length} Anhänge`)])))]);
    }),
    zeile('zur-pinnwand', h('span', { class: 'eintrag' }, zettel.length > 3 ? `Alle ${zettel.length} Zettel` : zettel.length ? 'Zur Pinnwand' : 'Noch leer. Ersten Zettel schreiben'))));
}
