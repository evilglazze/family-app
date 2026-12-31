'use strict';
// Ansicht Aufgaben (in API und Datenbank: todos) mit Wiederholung, Wechsel und Erinnerung.

const FILTER = [['alle', 'Alle'], ['meine', 'Meine'], ['erledigt', 'Erledigt']];

function ansichtTodos() {
  const eintraege = h('div', { class: 'stapel spalten' });
  const auswahl = h('div', { class: 'auswahl', role: 'radiogroup', 'aria-label': 'Anzeigen' },
    waehle('radio', 'filter', FILTER, (w) => w === (zustand.filter || 'alle'), (w) => { zustand.filter = w; zustand.neuZeichnen(); }));
  zustand.neuZeichnen = () => {
    const filter = zustand.filter || 'alle';
    if (filter === 'erledigt') {
      const fertig = zustand.todos.filter((t) => t.done);
      return ersetze(eintraege, fertig.length
        ? abschnitt('Letzte 14 Tage', fertig.map((t) => todoZeile(t, 'erledigt')))
        : h('p', { class: 'leise' }, 'In den letzten 14 Tagen wurde nichts abgehakt.'));
    }
    const heute = alsTag(new Date());
    const sonntag = plusTage(heute, (7 - new Date().getDay()) % 7);
    // Heute Abgehaktes bleibt unter "Heute" stehen, der Rest steht im Filter "Erledigt".
    const gruppe = (t) => (t.done ? (alsTag(new Date(t.doneAt)) === heute ? 'heute' : null)
      : istUeberfaellig(t) ? 'ueberfaellig' : !t.due ? 'ohne' : t.due === heute ? 'heute' : t.due <= sonntag ? 'woche' : 'spaeter');
    const sichtbar = zustand.todos.filter((t) => filter === 'alle' || t.assignees.includes(zustand.me.id));
    const zeilen = (g) => sichtbar.filter((t) => gruppe(t) === g).map((t) => todoZeile(t, g));
    const teil = (titel, g) => abschnitt(titel, zeilen(g), g === 'ueberfaellig' && g);
    const leer = !sichtbar.some((t) => !t.done) && h('p', { class: 'leise' }, filter === 'meine' ? 'Für dich ist nichts offen.'
        : zustand.todos.length ? 'Alles erledigt.' : 'Noch keine Aufgaben. Lege oben mit „Neu“ die erste an.');
    const jetzt = [teil('Überfällig', 'ueberfaellig'), teil('Heute', 'heute')];
    const danach = [teil('Diese Woche', 'woche'), teil('Später', 'spaeter'), teil('Ohne Datum', 'ohne')];
    if (!desktop.matches || leer) return ersetze(eintraege, leer, jetzt, danach);
    const spalte = (teile, sonst) => h('div', { class: 'stapel' }, teile.some(Boolean) ? teile : h('p', { class: 'leise' }, sonst));
    ersetze(eintraege, spalte(jetzt, 'Für heute ist nichts offen.'), spalte(danach, 'Danach steht nichts an.'));
  };
  zustand.neuZeichnen();
  return [kopf('Aufgaben', kopfKnopf('Neu', 'haupt', () => todoDialog()), 'h-aufgaben'), auswahl, eintraege];
}

// Ohne Uhrzeit gilt der ganze Tag, mit Uhrzeit die Minute danach.
function istUeberfaellig(t) {
  if (!t.due) return false;
  const jetzt = new Date();
  const heute = alsTag(jetzt);
  const zeit = `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}`;
  return t.due < heute || (t.due === heute && Boolean(t.dueTime) && t.dueTime < zeit);
}
// Haelt "Heute" und "Ueberfaellig" auf der Startseite, in Aufgaben und Kalender aktuell.
setInterval(() => { if (!document.hidden && zustand.me && ['heute', 'todos', 'kalender'].includes(zustand.ansicht)) zustand.neuZeichnen(); }, 60000);

const satz = (teile) => { const t = teile.filter(Boolean).join(' · '); return t && t[0].toUpperCase() + t.slice(1); };

function todoZeile(t, gruppe, oeffne = () => todoDialog(t)) {
  const leute = personen(t.assignees);
  const sichtbareLeute = leute.length > 3 ? leute.slice(0, 2) : leute;
  const [fertigVon] = t.done ? personen([t.doneBy]) : [];
  const heute = alsTag(new Date());
  let wann = t.due && [gruppe === 'heute' && t.due === heute ? '' : tagText(t.due), t.dueTime].filter(Boolean).join(', ');
  if (gruppe === 'ueberfaellig') {
    const tag = tagText(t.due);
    wann = `Überfällig seit ${t.due === heute ? t.dueTime : tag === 'Gestern' ? 'gestern' : tag}`;
  }
  if (t.done) wann = fertigVon ? `Erledigt von ${fertigVon.name}` : 'Erledigt';
  const zusatz = satz([wann, !t.done && t.repeat && wiederholungText(t.repeat, t.rotate)]);
  const zeile = hakenzeile({
    id: `todo-${t.id}-${t.repeat ? t.due : ''}`, done: t.done, titel: t.title, hoch: Boolean(zusatz),
    zusatz: [
      zusatz && h('small', { class: gruppe === 'ueberfaellig' ? 'ueberfaellig' : null }, zusatz),
      !t.done && t.remind && h('small', {}, `Erinnerung: ${erinnerungText(t)}`),
      t.note && h('small', { class: 'notiz' }, t.note),
    ],
    rechts: leute.length > 0 && h('span', { class: 'personen' }, sichtbareLeute.map(kreis),
      leute.length > sichtbareLeute.length && h('span', { class: 'weitere' }, `+${leute.length - sichtbareLeute.length}`)),
    umschalten: (an) => haken('todos', t, `todos/${t.id}`, an, t.repeat ? { date: t.due } : {}),
    bearbeiten: oeffne, nurKreis: true,
  });
  // Eigene Zeile je Einkaufsliste, damit ein Tipp gleich in die Liste fuehrt.
  return t.done ? zeile : [zeile, listenDer(t).map((l) => h('li', { class: 'anliste' }, h('button', { type: 'button', id: `todo-${t.id}-liste-${l.id}`, 'aria-label': `Einkaufsliste ${l.name} öffnen, ${einkaufStand(l)}`, onclick: () => oeffneEinkauf(l.id) },
    symbol('einkauf'), h('span', { class: 'eintrag' }, l.name, h('small', {}, einkaufStand(l))), symbol('rechts'))))];
}

// ---------- Einkaufslisten an Aufgaben ----------
const listenDer = (t) => zustand.lists.filter((l) => t.lists?.includes(l.id));
// Von einer Serie nur die Zeile, die gerade offen ist.
const aufgabenDer = (l) => zustand.todos.filter((t) => !t.done && t.lists?.includes(l.id));

// Hoechstens 40 Zeichen, moeglichst an einer Wortgrenze.
const listenName = (t) => (t.length <= 40 ? t : (t.slice(0, 41).replace(/\s+\S*$/, '') || t).slice(0, 40).trim());

// Zuordnen im Dialog. Gespeichert wird zusammen mit der Aufgabe.
function aufgabenListen(t) {
  const alte = t ? listenDer(t) : [];
  let zeilen = [...alte];
  const NEU = { id: 0, name: 'Neue Einkaufsliste' };
  const liste = h('ul', { class: 'zeilen terminlisten' });
  const hinweis = h('small', { role: 'status' });
  const wahl = h('select', { name: 'listeDazu', 'aria-label': 'Einkaufsliste hinzufügen', onchange: () => {
    const dazu = wahl.value === 'neu' ? NEU : zustand.lists.find((l) => l.id === Number(wahl.value));
    if (!dazu) return;
    zeilen.push(dazu);
    zeichne();
  } });
  const hat = (l) => zeilen.some((z) => z.id === l.id);
  function zeichne() {
    wahl.replaceChildren(...[['', zeilen.length ? 'Weitere hinzufügen …' : 'Hinzufügen …'], ...zustand.lists.filter((l) => !hat(l)).map((l) => [l.id, l.name]), !hat(NEU) && ['neu', NEU.name]]
      .filter(Boolean).map(([wert, text]) => h('option', { value: wert }, text)));
    liste.hidden = !zeilen.length;
    liste.replaceChildren(...zeilen.map((z) => h('li', {}, h('div', { class: 'anhang' }, h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, z.name), h('small', {}, z === NEU ? 'heißt dann wie die Aufgabe' : einkaufStand(z)))),
      h('button', { class: 'mehr', type: 'button', 'aria-label': `${z.name} von der Aufgabe entfernen`, onclick: () => { zeilen = zeilen.filter((x) => x !== z); zeichne(); wahl.focus(); } }, symbol('weg'))))));
    hinweis.textContent = alte.some((l) => !hat(l)) ? 'Entfernte Listen bleiben unter „Listen“ erhalten.' : '';
    hinweis.hidden = !hinweis.textContent;
  }
  zeichne();
  return { feld: h('div', { class: 'feld' }, feldName('Einkaufslisten'), liste, wahl, hinweis),
    werte: (titel) => ({ add: zeilen.filter((z) => z !== NEU && !alte.includes(z)).map((z) => z.id), remove: alte.filter((l) => !hat(l)).map((l) => l.id), create: hat(NEU) ? [listenName(titel.trim())] : [] }) };
}

// Von der Liste aus: eine offene Aufgabe aussuchen.
function aufgabeWaehlen(liste, beiWahl) {
  const offen = zustand.todos.filter((t) => !t.done && !t.lists?.includes(liste.id));
  const d = dialog('Aufgabe auswählen', [offen.length
    ? h('ul', { class: 'zeilen' }, offen.map((t) => h('li', {}, h('button', { class: 'liste', type: 'button', onclick: () => { d.close(); beiWahl(t); } },
      h('span', { class: 'eintrag' }, h('b', {}, t.title), h('small', {}, satz([t.due ? tagText(t.due) : 'Ohne Datum', t.dueTime, t.repeat && 'Wiederholt sich', personen(t.assignees).map((m) => m.name).join(', ')])))))))
    : h('p', { class: 'leise' }, 'Es gibt keine weitere offene Aufgabe.')], 'Schließen');
}

// ---------- Dialog ----------
function todoDialog(t) {
  const w = t?.repeat;
  const due = h('input', { name: 'due', type: 'date', value: (w ? t.seriesDue : t?.due) || '' });
  const dueTime = h('input', { name: 'dueTime', type: 'time', value: t?.dueTime || '' });
  const datumName = feldName('');

  // Zustaendige: Reihenfolge des Antippens ist die Reihenfolge im Wechsel.
  let gruppe = [...(w ? t.group : t?.assignees || [])];
  let wechsel = t?.rotate ? '1' : '';
  const personenFeld = personenWahl('Wer ist dran?', gruppe, (id, an) => { gruppe = an ? [...gruppe, id] : gruppe.filter((x) => x !== id); stelleEin(); });
  const reihenfolge = h('ol', { class: 'reihenfolge' });
  const wechselFeld = h('fieldset', { class: 'gruppe' }, h('legend', {}, 'Aufteilung'),
    h('div', { class: 'auswahl' }, waehle('radio', 'rotate', [['', 'Alle zusammen'], ['1', 'Im Wechsel']], (x) => x === wechsel, (x) => { wechsel = x; stelleEin(); })), reihenfolge);

  const wiederholung = wiederholungWahl(w, () => due.value, () => stelleEin());
  const erinnerung = erinnerungWahl(t, () => stelleEin());
  const listen = aufgabenListen(t);
  const tafelZeile = schalterzeile({ name: 'hideOnBoard', checked: Boolean(t?.hideOnBoard) }, 'Nicht auf der Familientafel zeigen', 'Sonst steht sie auf dem Tablet im Haus');

  function stelleEin() {
    wiederholung.stelleEin();
    const serie = wiederholung.serie();
    datumName.textContent = w ? 'Nächster Termin' : serie ? 'Ab' : 'Fällig am';
    due.required = Boolean(serie);
    wechselFeld.hidden = !serie || gruppe.length < 2;
    reihenfolge.hidden = wechsel !== '1';
    ersetze(reihenfolge, personen(gruppe).map((m, i) => h('li', {}, kreis(m), h('span', { 'aria-hidden': 'true' }, m.name),
      i > 0 && h('button', { type: 'button', class: 'mehr', id: `vor-${m.id}`, 'aria-label': `${m.name} nach vorn`,
        onclick: () => { [gruppe[i - 1], gruppe[i]] = [gruppe[i], gruppe[i - 1]]; stelleEin(); } }, symbol('hoch')))));
    erinnerung.stelleEin({ tag: due.value, zeit: dueTime.value, serie, gruppe });
  }
  for (const el of [due, dueTime]) el.addEventListener('change', stelleEin);
  stelleEin();

  const d = dialog(t ? 'Aufgabe bearbeiten' : 'Neue Aufgabe', [
    formular([
      feld('Aufgabe', { name: 'title', required: true, maxlength: 120, autocomplete: 'off', autofocus: !t, value: t?.title || '' }),
      h('div', { class: 'zwei' },
        h('label', { class: 'feld' }, datumName, due), h('label', { class: 'feld' }, feldName('Uhrzeit'), dueTime),
        h('small', {}, w ? 'Ein anderes Datum startet die Wiederholung dort neu.' : 'Die Uhrzeit kann leer bleiben, ohne Wiederholung auch das Datum.')), datumLeeren(due),
      wiederholung.feld, wiederholung.mehr, personenFeld, wechselFeld, erinnerung.felder, listen.feld,
      h('label', { class: 'feld' }, feldName('Notiz'), h('textarea', { name: 'note', rows: 3, maxlength: 1000 }, t?.note || '')),
      (zustand.hasBoards || t?.hideOnBoard) && h('div', { class: 'karte zugang' }, tafelZeile),
    ].filter(Boolean), senden('Speichern'), async (f) => {
      const lists = listen.werte(f.title);
      await api(t ? 'PUT' : 'POST', t ? `todos/${t.id}` : 'todos', {
        title: f.title, note: f.note, due: f.due, dueTime: f.dueTime, assignees: gruppe,
        repeat: wiederholung.werte(), rotate: wechsel === '1', ...erinnerung.werte(), lists, hideOnBoard: tafelZeile.querySelector('input').checked,
      });
      d.close();
      await Promise.all([lade('todos'), lists.create.length > 0 && lade('shopping')]);
    }),
    t && loeschKnopf(w ? 'Aufgabe mit allen Wiederholungen löschen' : 'Aufgabe löschen', w ? `„${t.title}“ mit allen Wiederholungen löschen?` : `„${t.title}“ löschen?`, `todos/${t.id}`, 'todos', () => d),
  ].filter(Boolean), undefined, 'h-aufgabe-serie');
}
