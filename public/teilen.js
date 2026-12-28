'use strict';
// Einen Termin an Menschen ohne die App weitergeben: als Kalenderdatei oder als Text. Sie bekommen keinen Zugang.

// Nicht jeder Browser reicht Kalenderdateien weiter, Chrome auf Android zum Beispiel nicht. Dort wird heruntergeladen.
const kannDateiTeilen = () => { try { return Boolean(navigator.canShare?.({ files: [new File(['x'], 'Termin.ics', { type: 'text/calendar' })] })); } catch { return false; } };

function teilenDialog(e) {
  const mitDatei = kannDateiTeilen();
  const mitText = Boolean(navigator.share);
  let umfang = e.repeat ? 'one' : 'all';
  let notiz = false;
  let datei = null;
  let lauf = 0;
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const vorschau = h('div', { class: 'karte teilvorschau' });
  const jahr = (tag) => `${langerTag(tag)} ${tag.slice(0, 4)}`;
  const zeit = (tag, uhr) => [jahr(tag), uhr && `${uhr} Uhr`].filter(Boolean).join(', ');
  const wann = () => (e.end !== e.start ? `${zeit(e.start, e.startTime)} bis ${zeit(e.end, e.endTime)}`
    : !e.startTime ? `${jahr(e.start)}, ganztägig` : `${jahr(e.start)}, ${e.endTime && e.endTime !== e.startTime ? `${e.startTime} bis ${e.endTime}` : e.startTime} Uhr`);
  const zeilen = () => [e.title, wann(), umfang === 'all' && e.repeat && satz([wiederholungText(e.repeat)]), e.place, notiz && e.note].filter(Boolean);

  const teile = (was) => navigator.share(was).then(() => d.close(), (err) => { if (err.name !== 'AbortError') fehler.textContent = 'Teilen hat nicht geklappt.'; });
  const dateiKnopf = h('button', { class: 'knopf haupt breit', type: 'button', id: 'teilen-datei', disabled: true, onclick: () => {
    if (mitDatei) return teile({ files: [datei] });
    const url = URL.createObjectURL(datei);
    h('a', { href: url, download: datei.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    melde('Kalenderdatei heruntergeladen.');
  } }, mitDatei ? 'Kalenderdatei teilen' : 'Kalenderdatei herunterladen');
  const textKnopf = h('button', { class: 'knopf breit', type: 'button', id: 'teilen-text', onclick: async () => {
    const text = zeilen().join('\n');
    if (mitText) return teile({ text });
    try { await navigator.clipboard.writeText(text); melde('Text kopiert.'); } catch { fehler.textContent = 'Kopieren hat nicht geklappt.'; }
  } }, mitText ? 'Als Text teilen' : 'Text kopieren');

  // Vorab laden: Das iPhone erlaubt Teilen nur unmittelbar nach dem Antippen.
  async function lade() {
    const nr = ++lauf;
    datei = null;
    dateiKnopf.disabled = true;
    fehler.textContent = '';
    ersetze(vorschau, zeilen().map((z, n) => h(n ? 'span' : 'b', {}, z)));
    try {
      const { name, ical } = await api('POST', `events/${e.id}/share`, { scope: umfang, occurrence: e.start, note: notiz });
      if (nr !== lauf) return;
      datei = new File([ical], name, { type: 'text/calendar' });
      dateiKnopf.disabled = false;
    } catch (err) { if (nr === lauf) fehler.textContent = err.message; }
  }
  const d = dialog('Termin teilen', [
    vorschau,
    e.repeat && h('fieldset', {}, h('legend', {}, 'Was teilen?'),
      h('div', { class: 'auswahl' }, waehle('radio', 'umfang', [['one', 'Nur diesen Termin'], ['all', 'Alle Termine']], (x) => x === umfang, (x) => { umfang = x; lade(); }))),
    e.note && h('div', { class: 'karte zugang' }, schalterzeile({ name: 'mitNotiz', onchange: (ev) => { notiz = ev.target.checked; lade(); } }, 'Notiz mitschicken')),
    e.private && h('p', { class: 'meldung warnung' }, 'Dieser Termin ist privat. Wer ihn bekommt, kann ihn lesen.'),
    fehler, dateiKnopf, textKnopf,
    h('p', { class: 'leise klein' }, `${mitDatei ? 'Die Kalenderdatei öffnet sich beim Empfänger im Kalender' : 'Hänge die Kalenderdatei an eine E-Mail oder Nachricht an. Sie öffnet sich beim Empfänger im Kalender'}. Mitgeschickt wird nur, was oben steht, ohne Namen, Anhänge und Zugang zur App. Änderst du den Termin später, teile ihn noch einmal.`),
  ].filter(Boolean), 'Schließen', 'h-teilen');
  lade();
}
