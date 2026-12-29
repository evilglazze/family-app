'use strict';
// Gemeinsames fuer Aufgaben und Termine: Tage, Personenwahl, Wiederholung, Erinnerung.

const alsTag = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function tagText(tag) {
  const heute = new Date();
  const abstand = (n) => alsTag(new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() + n));
  if (tag === abstand(0)) return 'Heute';
  if (tag === abstand(1)) return 'Morgen';
  if (tag === abstand(-1)) return 'Gestern';
  const [j, m, t] = tag.split('-').map(Number);
  return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(j !== heute.getFullYear() && { year: 'numeric' }) })
    .format(new Date(j, m - 1, t));
}

const plusTage = (tag, n) => { const [j, m, t] = tag.split('-').map(Number); return alsTag(new Date(j, m - 1, t + n)); };
const personen = (ids) => ids.map((id) => zustand.members.find((m) => m.id === id)).filter(Boolean);
const TAGE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

function wiederholungText({ unit, every, days, until }, wechsel) {
  const einzahl = { day: 'täglich', week: days.length === 1 ? `jeden ${TAGE[days[0] - 1]}` : 'jede Woche', month: 'jeden Monat', year: 'jedes Jahr' }[unit];
  const mehrzahl = { day: 'Tage', week: 'Wochen', month: 'Monate', year: 'Jahre' }[unit];
  return (every === 1 ? einzahl : `alle ${every} ${mehrzahl}`)
    + (unit === 'week' && (every > 1 || days.length > 1) ? ` (${days.map((t) => TAGE[t - 1].slice(0, 2)).join(', ')})` : '')
    + (wechsel ? ' im Wechsel' : '') + (until ? `, bis ${tagText(until)}` : '');
}

function personenWahl(titel, aktive, beiWahl) {
  return h('fieldset', {}, h('legend', {}, titel),
    h('div', { class: 'auswahl paare' }, waehle('checkbox', 'person', zustand.members.map((m) => [m.id, h('span', { class: 'person', 'data-farbe': m.color, 'aria-hidden': 'true' }, anfang(m)), h('span', {}, m.name)]),
      (id) => aktive.includes(id), beiWahl)));
}

// Felder fuer eine Wiederholung. "w" ist die bisherige Regel, "datum" liefert den Starttag.
function wiederholungWahl(w, datum, beiAenderung) {
  let serie = w?.unit || '';
  let tage = w?.days?.length ? [...w.days] : null;
  const wahl = h('select', { name: 'unit', onchange: () => { serie = wahl.value; beiAenderung(); } },
    [['', 'Nie'], ['day', 'Täglich'], ['week', 'Wöchentlich'], ['month', 'Monatlich'], ['year', 'Jährlich']].map(([wert, text]) => h('option', { value: wert, selected: wert === serie }, text)));
  const feld = h('label', { class: 'feld' }, feldName('Wiederholen'), wahl);
  const abstand = h('input', { name: 'every', type: 'number', inputmode: 'numeric', min: 1, max: 99, required: true, value: w?.every || 1, oninput: beiAenderung });
  const abstandText = h('span', {});
  const wochentage = h('div', { class: 'wochentage' });
  const wochenFeld = h('fieldset', {}, h('legend', {}, 'An diesen Tagen'), wochentage);
  const bis = h('input', { name: 'until', type: 'date', value: w?.until || '' });
  const mehr = h('div', { class: 'stapel' },
    h('label', { class: 'feld' }, feldName('Abstand'), h('span', { class: 'abstand' }, h('span', {}, 'Alle'), abstand, abstandText)),
    wochenFeld,
    mitLeeren(h('label', { class: 'feld' }, feldName('Endet am'), bis, h('small', {}, 'Leer lassen für „ohne Ende“.')), 'Ohne Ende'));
  return {
    feld, mehr, serie: () => serie,
    werte: () => (serie ? { unit: serie, every: Number(abstand.value), days: serie === 'week' ? tage : [], until: bis.value } : null),
    // Aus: Felder verschwinden und duerfen das Absenden nicht blockieren.
    stelleEin(aus = false) {
      const an = Boolean(serie) && !aus;
      feld.hidden = aus;
      mehr.hidden = !an;
      abstand.disabled = !an;
      if (serie === 'week' && !tage) {
        const [j, m, d] = (datum() || alsTag(new Date())).split('-').map(Number);
        tage = [((new Date(j, m - 1, d).getDay() + 6) % 7) + 1];
      }
      wochenFeld.hidden = serie !== 'week';
      const eins = Number(abstand.value) === 1;
      abstandText.textContent = { day: eins ? 'Tag' : 'Tage', week: eins ? 'Woche' : 'Wochen', month: eins ? 'Monat' : 'Monate', year: eins ? 'Jahr' : 'Jahre' }[serie] || '';
      ersetze(wochentage, TAGE.map((tag, i) => h('button', { type: 'button', class: 'chip', id: `tag-${i}`, 'aria-label': tag, 'aria-pressed': String(Boolean(tage?.includes(i + 1))),
        onclick: () => { tage = tage.includes(i + 1) ? tage.filter((x) => x !== i + 1) : [...tage, i + 1].sort(); beiAenderung(); } }, tag.slice(0, 2))));
    },
  };
}

// ---------- Erinnerung ----------
const MIT_UHRZEIT = [['m0', 'Zur Fälligkeit'], ['m15', '15 Minuten vorher'], ['m30', '30 Minuten vorher'], ['m60', '1 Stunde vorher'], ['m1440', '1 Tag vorher']];
const OHNE_UHRZEIT = [['d0-08:00', 'Am selben Tag um 08:00'], ['d1-18:00', 'Am Vorabend um 18:00']];

function erinnerungText(t) {
  const fertig = [...MIT_UHRZEIT, ...OHNE_UHRZEIT].find(([code]) => code === t.remind);
  if (fertig) return fertig[1];
  const { tag, zeit } = eigenerZeitpunkt(t);
  if (!t.repeat) return `${tagText(tag)}, ${zeit}`;
  const tage = Number(/^d(\d+)/.exec(t.remind)[1]);
  return `${tage === 0 ? 'Am selben Tag' : tage === 1 ? '1 Tag vorher' : `${tage} Tage vorher`} um ${zeit}`;
}

// Zerlegt eine individuelle Erinnerung in Datum und Uhrzeit fuer die Auswahlfelder.
function eigenerZeitpunkt(t) {
  const fest = /^a-(.+)T(.+)$/.exec(t.remind);
  if (fest) return { tag: fest[1], zeit: fest[2] };
  const [, tage, zeit] = /^d(\d+)-(.+)$/.exec(t.remind);
  return { tag: plusTage(t.repeat ? t.seriesDue : t.due, -Number(tage)), zeit };
}

function liegtZurueck(code, due, dueTime, eigenTag, eigenZeit) {
  const zeit = (tag, uhrzeit) => { const [j, m, d] = tag.split('-').map(Number); const [s, n] = uhrzeit.split(':').map(Number); return new Date(j, m - 1, d, s, n); };
  let z;
  if (code === 'custom') { if (!eigenTag || !eigenZeit) return false; z = zeit(eigenTag, eigenZeit); }
  else if (code[0] === 'd') z = zeit(plusTage(due, -Number(code[1])), code.slice(3));
  else z = code === 'm1440' ? zeit(plusTage(due, -1), dueTime) : new Date(zeit(due, dueTime) - Number(code.slice(1)) * 60000);
  return z < Date.now() - 60000;
}

// Die Datumsauswahl von Android kennt kein Leeren. Darum steht dort ein eigener Knopf, solange das Feld leer sein darf.
function datumLeeren(eingabe, text = 'Datum entfernen') {
  if (!istAndroid) return null;
  const knopf = h('button', { class: 'knopf text datumleeren', type: 'button', onclick: () => { eingabe.value = ''; eingabe.dispatchEvent(new Event('input', { bubbles: true })); eingabe.dispatchEvent(new Event('change', { bubbles: true })); } }, text);
  const stelleEin = () => { knopf.hidden = !eingabe.value || eingabe.required; };
  for (const art of ['input', 'change']) eingabe.addEventListener(art, () => setTimeout(stelleEin));
  new MutationObserver(stelleEin).observe(eingabe, { attributes: true, attributeFilter: ['required'] });
  stelleEin();
  return knopf;
}
const mitLeeren = (el, text) => { const knopf = datumLeeren(el.querySelector('input'), text); return knopf ? h('div', { class: 'gruppe' }, el, knopf) : el; };

// Felder fuer eine Erinnerung. "t" liefert remind, repeat, due und seriesDue des bisherigen Eintrags.
// "standard" nennt die Vorgabe mit und ohne Uhrzeit, wenn die bisherige nicht mehr passt.
function erinnerungWahl(t, beiAenderung, { standard = { mit: 'm0', ohne: 'd0-08:00' }, nullText = 'Zur Fälligkeit' } = {}) {
  const vorgabe = t?.remind && [...MIT_UHRZEIT, ...OHNE_UHRZEIT].some(([c]) => c === t.remind);
  let erinnerung = !t?.remind ? '' : vorgabe ? t.remind : 'custom';
  const eigen = erinnerung === 'custom' ? eigenerZeitpunkt(t) : { tag: '', zeit: '' };
  const wahl = h('select', { name: 'remind', onchange: () => { erinnerung = wahl.value; beiAenderung(); } });
  const eTag = h('input', { name: 'remindDate', type: 'date', value: eigen.tag, onchange: beiAenderung });
  const eZeit = h('input', { name: 'remindTime', type: 'time', value: eigen.zeit, onchange: beiAenderung });
  const eigenFelder = h('div', { class: 'zwei' }, h('label', { class: 'feld' }, feldName('Erinnern am'), eTag), h('label', { class: 'feld' }, feldName('Um'), eZeit));
  const hinweis = h('p', { class: 'meldung', role: 'status' });
  const warnung = h('p', { class: 'meldung warnung', role: 'status' });
  return {
    felder: [h('label', { class: 'feld' }, feldName('Erinnerung'), wahl), eigenFelder, hinweis, warnung],
    werte: () => ({ remind: erinnerung, remindDate: eTag.value, remindTime: eZeit.value }),
    stelleEin({ tag, zeit, serie, gruppe }) {
      const moeglich = tag ? (zeit ? MIT_UHRZEIT : OHNE_UHRZEIT) : [];
      if (erinnerung && erinnerung !== 'custom' && !moeglich.some(([c]) => c === erinnerung)) erinnerung = tag ? (zeit ? standard.mit : standard.ohne) : '';
      ersetze(wahl, [['', 'Keine'], ...moeglich, ['custom', 'Individuell …']].map(([wert, text]) =>
        h('option', { value: wert, selected: wert === erinnerung }, wert === 'm0' ? nullText : text)));
      eigenFelder.hidden = erinnerung !== 'custom';
      if (erinnerung === 'custom' && !eTag.value) eTag.value = tag || alsTag(new Date());

      hinweis.textContent = serie && erinnerung === 'custom' ? 'Gilt mit demselben Abstand für jede Wiederholung.' : '';
      const texte = [];
      if (erinnerung) {
        if (liegtZurueck(erinnerung, tag, zeit, eTag.value, eZeit.value)) {
          texte.push(serie ? 'Der erste Zeitpunkt ist schon vorbei, erinnert wird ab der nächsten Wiederholung.' : 'Dieser Zeitpunkt ist schon vorbei, es kommt keine Erinnerung.');
        }
        if (!gruppe.length) texte.push('Wähle oben aus, wer erinnert werden soll.');
        const ohne = personen(gruppe).filter((x) => !x.reachable);
        for (const [leute, was] of [[ohne.filter((m) => m.username), 'keine Benachrichtigungen eingeschaltet'], [ohne.filter((m) => !m.username), 'keine Anmeldung']]) {
          if (!leute.length) continue;
          const namen = new Intl.ListFormat('de').format(leute.map((m) => m.name));
          texte.push(leute.length === 1 ? `${namen} hat ${was} und bekommt keine Erinnerung.` : `${namen} haben ${was} und bekommen keine Erinnerung.`);
        }
      }
      warnung.textContent = texte.join(' ');
    },
  };
}
