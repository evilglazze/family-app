'use strict';
// Stundenplaene: Ansicht im Kalender, Zusammenfassung fuer "Heute", Pflege in der Verwaltung.

const SCHULTAGE = TAGE.slice(0, 5);
const montagVon = (tag) => plusTage(tag, -((alsDatum(tag).getDay() + 6) % 7));
const breiterSchirm = matchMedia('(min-width: 48rem)');
breiterSchirm.addEventListener('change', () => { if (zustand.me && zustand.ansicht === 'kalender' && zustand.alsPlan) zustand.neuZeichnen(); });

// Am Wochenende ist die kommende Woche gemeint.
function planTag() {
  if (zustand.planTag) return zustand.planTag;
  const heute = alsTag(new Date());
  const wochentag = new Date().getDay();
  return wochentag === 6 ? plusTage(heute, 2) : wochentag === 0 ? plusTage(heute, 1) : heute;
}
function schulZeitraum() {
  if (zustand.ansicht === 'heute') { const heute = alsTag(new Date()); return [heute, plusTage(heute, 1)]; }
  const montag = montagVon(planTag());
  return [montag, plusTage(montag, 4)];
}
const schuleBereit = () => { const [von, bis] = schulZeitraum(); return zustand.school?.from === von && zustand.school.to === bis; };
const schultag = (mitglied, tag) => zustand.school.days.find((d) => d.memberId === mitglied && d.date === tag);
const darfAendern = (mitglied) => zustand.me?.role === 'admin' || zustand.me?.id === mitglied; // auf der Familientafel niemand
const aenderungText = (s) => (s.change.kind === 'cancelled' ? 'Entfällt' : 'Vertretung') + (s.change.text ? `: ${s.change.text}` : '');

function oeffnePlan(person, tag) {
  Object.assign(zustand, { ansicht: 'kalender', alsPlan: true, planPerson: person, planTag: tag });
  zeige();
  scrollTo(0, 0);
}

// Montag bis Freitag am Stueck: nach dem Freitag kommt der naechste Montag, vor dem Montag der vorige Freitag.
function schultagDaneben(tag, n) {
  const ziel = plusTage(tag, n);
  const wochentag = alsDatum(ziel).getDay();
  return plusTage(ziel, wochentag === 6 ? (n > 0 ? 2 : -1) : wochentag === 0 ? (n > 0 ? 1 : -2) : 0);
}

// ---------- Ansicht ----------
function stundeZeile(s, mitglied, tag, mitZeit = true) {
  const art = s.change?.kind || '';
  const zusatz = satz([s.room && `Raum ${s.room}`, s.teacher, s.bring && `Mitbringen: ${s.bring}`]);
  const inhalt = [mitZeit && h('span', { class: 'zeit' }, s.start, h('small', {}, s.end)),
    h('span', { class: 'eintrag' }, h('b', {}, s.subject), s.change && h('small', { class: 'aenderung' }, aenderungText(s)), zusatz && h('small', {}, zusatz))];
  const klasse = `stunde ${art}`;
  return darfAendern(mitglied) ? h('button', { class: klasse, type: 'button', id: `stunde-${mitglied}-${tag}-${s.period}`, onclick: () => stundeDialog(s, mitglied, tag) }, inhalt) : h('div', { class: klasse }, inhalt);
}

// Mitglieder mit Unterricht an diesem Tag, fuer die man den Tag streichen darf.
const mitUnterricht = (tag) => personen(zustand.school.members).filter((m) => darfAendern(m.id) && schultag(m.id, tag)?.lessons.length);
const faelltAus = (d) => d.lessons.length > 0 && d.lessons.every((s) => s.change?.kind === 'cancelled');

function tagDialog(mitglied, tag) {
  const weg = faelltAus(schultag(mitglied, tag));
  const [m] = personen([mitglied]);
  const andere = mitUnterricht(tag).filter((x) => x.id !== mitglied && faelltAus(schultag(x.id, tag)) === weg);
  const alle = andere.length > 0 && h('div', { class: 'karte zugang' }, schalterzeile({ name: 'alle', checked: false }, `Auch für ${new Intl.ListFormat('de').format(andere.map((x) => x.name))}`));
  const d = dialog(tagTitel(tag), formular([
    h('p', {}, weg ? `Für ${m.name} ist der ganze Tag gestrichen. Soll der Unterricht doch stattfinden?` : `Alle Stunden von ${m.name} entfallen an diesem Tag.`),
    !weg && feld('Grund', { name: 'text', maxlength: 60, autocomplete: 'off', placeholder: 'z. B. Beweglicher Ferientag' }, 'Kann leer bleiben.'),
    alle,
  ].filter(Boolean), senden(weg ? 'Unterricht findet statt' : 'Ganzer Tag entfällt'), async (f) => {
    await api('PUT', 'timetable/day', { memberIds: [mitglied, ...(f.alle ? andere.map((x) => x.id) : [])], date: tag, cancelled: !weg, text: f.text || '' });
    d.close();
    await lade('timetable');
  }));
}

function stundenplanAnsicht() {
  const bereit = schuleBereit();
  const mitPlan = personen(zustand.school?.members || []);
  if (bereit && !mitPlan.length) {
    return h('p', { class: 'leise' }, zustand.me.role === 'admin' ? 'Noch kein Stundenplan. Lege ihn unter „Verwaltung“, „Stundenpläne“ an.' : 'Noch kein Stundenplan. Anlegen kann ihn, wer die Familie verwaltet.');
  }
  if (!mitPlan.some((m) => m.id === zustand.planPerson)) zustand.planPerson = (mitPlan.find((m) => m.id === zustand.me.id) || mitPlan[0])?.id;
  const tag = planTag();
  const montag = montagVon(tag);
  const heute = alsTag(new Date());
  const gehe = (ziel) => { zustand.planTag = ziel; zustand.neuZeichnen(); if (!schuleBereit()) lade('timetable'); };
  const tage = SCHULTAGE.map((_, i) => plusTage(montag, i));
  const aktiv = tage.includes(tag) ? tag : tage[0];
  const kurz = (t) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' }).format(alsDatum(t));
  const leiste = h('div', { class: 'monatsleiste' },
    h('button', { class: 'mehr', type: 'button', id: 'woche-vor', 'aria-label': 'Vorige Woche', onclick: () => gehe(plusTage(aktiv, -7)) }, symbol('links')),
    h('h2', { 'aria-live': 'polite' }, `${kurz(tage[0])} bis ${kurz(tage[4])}`, mitWochen() && h('small', {}, `Kalenderwoche ${kalenderwoche(tage[0])}`)),
    h('button', { class: 'mehr', type: 'button', id: 'woche-nach', 'aria-label': 'Nächste Woche', onclick: () => gehe(plusTage(aktiv, 7)) }, symbol('rechts')));
  const wahl = mitPlan.length > 1 && h('div', { class: 'auswahl', role: 'group', 'aria-label': 'Stundenplan von' }, mitPlan.map((m) =>
    h('button', { class: 'chip', type: 'button', id: `plan-${m.id}`, 'aria-pressed': String(m.id === zustand.planPerson), onclick: () => { zustand.planPerson = m.id; zustand.neuZeichnen(); } }, m.name)));
  const wischbar = (...teile) => mitWischen(h('div', { class: 'stapel planflaeche' }, teile), (n) => gehe(breiterSchirm.matches ? plusTage(aktiv, 7 * n) : schultagDaneben(aktiv, n)), () => app.querySelector('.planflaeche > :is(.gruppe, .woche)'));
  if (!bereit) return [wahl, leiste, wischbar(laedt('Stundenplan wird'))];
  const hole = (t) => schultag(zustand.planPerson, t);
  const darf = darfAendern(zustand.planPerson);
  const hinweis = darf && tage.some((t) => hole(t).lessons.length) && h('p', { class: 'leise klein' }, `Tippe eine Stunde an, wenn sie an diesem Tag entfällt oder vertreten wird.${breiterSchirm.matches ? ' Für den ganzen Tag tippe auf den Wochentag.' : ''}`);

  if (breiterSchirm.matches) {
    const nummern = [...new Set(tage.flatMap((t) => hole(t).lessons.map((s) => s.period)))].sort((a, b) => a - b);
    const zeit = (n) => tage.flatMap((t) => hole(t).lessons).find((s) => s.period === n);
    return [wahl, leiste, wischbar(h('div', { class: 'woche' }, h('span', {}),
      tage.map((t, i) => {
        const inhalt = [SCHULTAGE[i], h('small', {}, hole(t).free || kurz(t))];
        const klasse = `wochenkopf${t === heute ? ' heute' : ''}`;
        return darf && hole(t).lessons.length ? h('button', { class: klasse, type: 'button', id: `ganzertag-${t}`, onclick: () => tagDialog(zustand.planPerson, t) }, inhalt) : h('span', { class: klasse }, inhalt);
      }),
      nummern.map((n) => [h('span', { class: 'zeit' }, zeit(n).start, h('small', {}, zeit(n).end)),
        tage.map((t) => { const s = hole(t).lessons.find((x) => x.period === n); return s ? stundeZeile(s, zustand.planPerson, t, false) : h('span', { class: 'leer' }); })])),
    !nummern.length && h('p', { class: 'leise' }, 'In dieser Woche ist kein Unterricht.'), hinweis)];
  }
  const d = hole(aktiv);
  return [wahl, leiste, wischbar(h('div', { class: 'wochentage fuenf' }, tage.map((t, i) => h('button', { class: 'chip', type: 'button', id: `plantag-${i}`, 'aria-pressed': String(t === aktiv), 'aria-label': `${SCHULTAGE[i]}, ${kurz(t)}`, onclick: () => gehe(t) }, SCHULTAGE[i].slice(0, 2)))),
    h('section', { class: 'gruppe' }, h('h2', {}, tagTitel(aktiv)),
      d.free ? h('p', { class: 'leise' }, `${d.free}, kein Unterricht.`) : d.lessons.length ? h('div', { class: 'stunden' }, d.lessons.map((s) => stundeZeile(s, zustand.planPerson, aktiv)))
        : h('p', { class: 'leise' }, 'An diesem Tag ist kein Unterricht.')),
    darf && d.lessons.length > 0 && h('button', { class: 'knopf breit', type: 'button', id: 'ganzer-tag', onclick: () => tagDialog(zustand.planPerson, aktiv) }, faelltAus(d) ? 'Unterricht findet doch statt' : 'Ganzer Tag entfällt'),
    hinweis)];
}

function stundeDialog(s, mitglied, tag) {
  let art = s.change?.kind || '';
  const text = feld('Was ist anders?', { name: 'text', maxlength: 60, autocomplete: 'off', placeholder: 'z. B. Frau Klein, Raum 5', value: s.change?.text || '' });
  const stelleEin = () => { text.hidden = !art; text.querySelector('input').required = art === 'changed'; };
  stelleEin();
  const d = dialog(s.subject, formular([
    h('p', { class: 'leise' }, `${langerTag(tag)}, ${s.start} bis ${s.end}. Gilt nur für diesen Tag.`),
    h('fieldset', {}, h('legend', {}, 'Diese Stunde'), h('div', { class: 'auswahl' },
      waehle('radio', 'art', [['', 'Findet statt'], ['cancelled', 'Entfällt'], ['changed', 'Vertretung']], (w) => w === art, (w) => { art = w; stelleEin(); }))),
    text,
  ], senden('Speichern'), async (f) => {
    await api('PUT', 'timetable/change', { memberId: mitglied, date: tag, period: s.period, kind: art || null, text: art ? f.text : '' });
    d.close();
    await lade('timetable');
  }));
}

// ---------- Bausteine fuer "Heute" ----------
// Kinder sehen nur ihren eigenen Tag, Erwachsene den aller mit Stundenplan.
const schulPersonen = () => personen(zustand.school?.members || []).filter((m) => zustand.me.role !== 'child' || m.id === zustand.me.id);
function schulInfo(m, tag) {
  const { lessons } = schultag(m.id, tag);
  if (!lessons.length) return null;
  const dran = lessons.filter((s) => s.change?.kind !== 'cancelled');
  return {
    zeit: dran.length ? `${dran[0].start} bis ${dran.at(-1).end} Uhr` : 'Kein Unterricht, alles entfällt',
    // Faellt alles aus, genuegt der Grund.
    anders: !dran.length ? lessons[0].change.text : lessons.filter((s) => s.change).map((s) => (s.change.kind === 'cancelled' ? `${s.subject} entfällt` : `${s.subject}: ${s.change.text}`)).join(', '),
    bring: [...new Set(dran.map((s) => s.bring).filter(Boolean))].join(', '),
  };
}
function schuleHeute(tag) {
  if (!schuleBereit()) return false;
  const teile = schulPersonen().map((m) => [m, schulInfo(m, tag)]).filter(([, i]) => i);
  if (!teile.length) return false;
  const eigene = teile.find(([m]) => m.id === zustand.me.id);
  const andere = teile.filter((t) => t !== eigene);
  return h('section', { class: 'gruppe' }, h('h2', {}, 'Schule'),
    eigene && h('div', { class: 'stunden' }, schultag(zustand.me.id, tag).lessons.map((s) => stundeZeile(s, zustand.me.id, tag))),
    andere.length > 0 && h('ul', { class: 'zeilen' }, andere.map(([m, i]) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `schule-${m.id}`, onclick: () => oeffnePlan(m.id, tag) },
      kreis(m), h('span', { class: 'eintrag' }, h('b', {}, `${m.name}: ${i.zeit}`), i.anders && h('small', { class: 'aenderung' }, i.anders)), symbol('rechts'))))));
}
const schuleMorgen = (tag) => (!schuleBereit() ? [] : schulPersonen().map((m) => [m, schulInfo(m, tag)]).filter(([, i]) => i).map(([m, i]) => ({
  id: `s${m.id}`, wann: 'Schule', titel: m.id === zustand.me.id ? i.zeit : `${m.name}: ${i.zeit}`,
  zusatz: satz([i.bring && `Mitbringen: ${i.bring}`, i.anders]), ziel: () => oeffnePlan(m.id, tag),
})));

// ---------- Verwaltung ----------
const STANDARDZEITEN = [['08:00', '08:45'], ['08:45', '09:30'], ['09:50', '10:35'], ['10:35', '11:20'], ['11:35', '12:20'], ['12:20', '13:05']].map(([start, end]) => ({ start, end }));
const vollesDatum = (tag) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(alsDatum(tag));

const ansichtStundenplaene = () => (zustand.planId === 'faecher' ? ansichtFaecher() : zustand.plaene?.some((p) => p.id === zustand.planId) ? ansichtPlanBearbeiten() : ansichtPlanliste());
function oeffneBearbeiten(id) { zustand.planId = id; zeige(); scrollTo(0, 0); }

function ansichtPlanliste() {
  const inhalt = h('div', { class: 'stapel' });
  zustand.neuZeichnen = () => {
    const heute = alsTag(new Date());
    const plaene = zustand.plaene;
    const stand = (p) => {
      if (p.validFrom > heute) return `Gilt ab ${vollesDatum(p.validFrom)}`;
      const aktuell = plaene.filter((x) => x.memberId === p.memberId && x.validFrom <= heute)[0]; // absteigend sortiert
      return aktuell === p ? `Gilt seit ${vollesDatum(p.validFrom)}` : `Abgelöst, galt ab ${vollesDatum(p.validFrom)}`;
    };
    ersetze(inhalt, !plaene ? h('p', { class: 'leise' }, 'Wird geladen …') : [plaene.length
      ? h('ul', { class: 'zeilen' }, plaene.map((p) => { const [m] = personen([p.memberId]); return m && h('li', {}, h('button', { class: 'liste', type: 'button', id: `stundenplan-${p.id}`, onclick: () => oeffneBearbeiten(p.id) },
        kreis(m), h('span', { class: 'eintrag' }, h('b', {}, m.name), h('small', {}, stand(p))), symbol('rechts'))); }).filter(Boolean))
      : h('p', { class: 'leise' }, 'Noch kein Stundenplan. Lege oben mit „Neu“ den ersten an.'),
    h('section', { class: 'gruppe' }, h('h2', {}, 'Für alle Pläne'), h('ul', { class: 'zeilen' }, h('li', {}, h('button', { class: 'liste', type: 'button', id: 'plan-faecher', onclick: () => oeffneBearbeiten('faecher') },
      h('span', { class: 'eintrag' }, h('b', {}, 'Fächer'), h('small', {}, `${zustand.faecher.length} Vorschläge beim Eintragen`)), symbol('rechts')))))]);
  };
  zustand.neuZeichnen();
  lade('timetable');
  return [zurVerwaltung(), kopf('Stundenpläne', kopfKnopf('Neu', 'haupt', () => neuerPlanDialog()), 'h-plaene'), inhalt];
}

// ---------- Faecher ----------
const gleichesFach = (a, b) => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');
function ansichtFaecher() {
  const liste = h('ul', { class: 'zeilen' });
  zustand.neuZeichnen = () => ersetze(liste, (zustand.faecher || []).map((name, i) => {
    const n = zustand.plaene.filter((p) => p.lessons.some((l) => gleichesFach(l.subject, name))).length;
    return h('li', {}, h('button', { class: 'liste', type: 'button', id: `fachname-${i}`, onclick: () => fachnameDialog(name, n) },
      h('span', { class: 'eintrag' }, h('b', {}, name), n > 0 && h('small', {}, n === 1 ? 'In 1 Plan' : `In ${n} Plänen`)), symbol('rechts')));
  }));
  zustand.neuZeichnen();
  return [h('button', { class: 'zurueck', type: 'button', onclick: () => oeffneBearbeiten(null) }, symbol('links'), 'Stundenpläne'), kopf('Fächer', kopfKnopf('Neu', 'haupt', () => fachnameDialog()), 'h-faecher'), liste];
}
function fachnameDialog(name, plaene) {
  const d = dialog(name ? 'Fach bearbeiten' : 'Neues Fach', [
    formular([feld('Name', { name: 'name', required: true, maxlength: 40, autocomplete: 'off', autofocus: !name, value: name || '' }, plaene > 0 && 'Der neue Name gilt auch in den Stundenplänen.')],
      senden(name ? 'Speichern' : 'Fach anlegen'), async (f) => {
        await api(name ? 'PUT' : 'POST', 'subjects', name ? { from: name, name: f.name } : f);
        d.close();
        await lade('timetable');
      }),
    name && h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
      if (!confirm(`„${name}“ aus der Liste löschen?${plaene > 0 ? ' In den Stundenplänen bleibt es stehen.' : ''}`)) return;
      try { await api('DELETE', 'subjects', { name }); d.close(); melde('Gelöscht.'); } catch (err) { melde(err.message); }
      await lade('timetable');
    } }, 'Fach löschen'),
  ].filter(Boolean));
}

function neuerPlanDialog() {
  const plaene = zustand.plaene || [];
  const wer = h('select', { name: 'memberId' }, [...zustand.members].sort((a, b) => (b.role === 'child') - (a.role === 'child')).map((m) => h('option', { value: m.id }, m.name)));
  const vorlage = h('select', { name: 'vorlage' }, h('option', { value: '' }, 'Leerer Plan'), plaene.map((p) => { const [m] = personen([p.memberId]); return m && h('option', { value: p.id }, `${m.name}, ab ${vollesDatum(p.validFrom)}`); }).filter(Boolean));
  const d = dialog('Neuer Stundenplan', formular([
    h('label', { class: 'feld' }, feldName('Für wen?'), wer),
    feld('Gilt ab', { name: 'validFrom', type: 'date', required: true, value: alsTag(new Date()) }, 'Ein früherer Plan gilt bis zu diesem Tag weiter.'),
    plaene.length > 0 && h('label', { class: 'feld' }, feldName('Übernehmen von'), vorlage),
  ].filter(Boolean), senden('Plan anlegen'), async (f) => {
    const alt = plaene.find((p) => p.id === Number(f.vorlage));
    const { id } = await api('POST', 'timetables', { memberId: Number(f.memberId), validFrom: f.validFrom, periods: alt?.periods || STANDARDZEITEN, lessons: alt?.lessons || [] });
    d.close();
    await lade('timetable');
    oeffneBearbeiten(id);
  }));
}

const planVon = (id) => zustand.plaene.find((p) => p.id === id);
async function speicherePlan(plan, neu) {
  await api('PUT', `timetables/${plan.id}`, { validFrom: plan.validFrom, periods: plan.periods, lessons: plan.lessons, ...neu });
  await lade('timetable');
}

function ansichtPlanBearbeiten() {
  const { id } = planVon(zustand.planId);
  const inhalt = h('div', { class: 'stapel' });
  const titel = h('h1', {});
  zustand.neuZeichnen = () => {
    const plan = planVon(id);
    const [m] = plan ? personen([plan.memberId]) : [];
    if (!m) return oeffneBearbeiten(null); // inzwischen geloescht
    titel.textContent = m.name;
    const tag = zustand.bearbeitungstag || 1;
    ersetze(inhalt,
      h('p', { class: 'leise' }, `Gilt ab ${vollesDatum(plan.validFrom)}`),
      h('div', { class: 'reihe' }, h('button', { class: 'knopf', type: 'button', id: 'plan-datum', onclick: () => datumDialog(planVon(id)) }, 'Datum ändern'),
        h('button', { class: 'knopf', type: 'button', id: 'plan-zeiten', onclick: () => zeitenDialog(planVon(id)) }, 'Schulzeiten ändern')),
      h('div', { class: 'wochentage fuenf' }, SCHULTAGE.map((t, i) => h('button', { class: 'chip', type: 'button', id: `btag-${i}`, 'aria-label': t, 'aria-pressed': String(i + 1 === tag), onclick: () => { zustand.bearbeitungstag = i + 1; zustand.neuZeichnen(); } }, t.slice(0, 2)))),
      h('section', { class: 'gruppe' }, h('h2', {}, SCHULTAGE[tag - 1]), h('ul', { class: 'zeilen' }, plan.periods.map((z, i) => {
        const l = plan.lessons.find((x) => x.day === tag && x.period === i + 1);
        const zusatz = l && satz([l.room && `Raum ${l.room}`, l.teacher, l.bring && `Mitbringen: ${l.bring}`]);
        return h('li', {}, h('button', { class: 'liste', type: 'button', id: `fach-${i}`, 'aria-label': `${i + 1}. Stunde, ${l ? l.subject : 'frei, Fach eintragen'}`, onclick: () => fachDialog(planVon(id), tag, i + 1) },
          h('span', { class: 'zeit' }, `${i + 1}. Stunde`, h('small', {}, `${z.start} bis ${z.end}`)),
          h('span', { class: 'eintrag' }, l ? h('b', {}, l.subject) : h('span', { class: 'leise' }, 'Frei'), zusatz && h('small', {}, zusatz)), symbol(l ? 'rechts' : 'plus')));
      }))),
      h('button', { class: 'knopf gefahr breit', type: 'button', id: 'plan-loeschen', onclick: async () => {
        if (!confirm(`Diesen Stundenplan von ${m.name} löschen? Das lässt sich nicht rückgängig machen.`)) return;
        try { await api('DELETE', `timetables/${id}`); melde('Gelöscht.'); } catch (err) { melde(err.message); }
        await lade('timetable');
      } }, 'Stundenplan löschen'));
  };
  zustand.neuZeichnen();
  return [h('button', { class: 'zurueck', type: 'button', onclick: () => oeffneBearbeiten(null) }, symbol('links'), 'Stundenpläne'), h('header', { class: 'kopf' }, titel), inhalt];
}

function datumDialog(plan) {
  const d = dialog('Datum ändern', formular([feld('Gilt ab', { name: 'validFrom', type: 'date', required: true, value: plan.validFrom })], senden('Speichern'),
    async (f) => { await speicherePlan(plan, { validFrom: f.validFrom }); d.close(); }));
}

function fachDialog(plan, tag, nr) {
  const l = plan.lessons.find((x) => x.day === tag && x.period === nr);
  const bekannt = [...new Set([...zustand.plaene.flatMap((p) => p.lessons.map((x) => x.subject)), ...zustand.faecher])].sort((a, b) => a.localeCompare(b, 'de'));
  const fach = feld('Fach', { name: 'subject', required: true, maxlength: 40, autocomplete: 'off', autofocus: !l, list: 'faecher', value: l?.subject || '' });
  const mehr = [feld('Raum', { name: 'room', maxlength: 20, autocomplete: 'off', value: l?.room || '' }), feld('Lehrkraft', { name: 'teacher', maxlength: 40, autocomplete: 'off', value: l?.teacher || '' }),
    feld('Mitbringen', { name: 'bring', maxlength: 60, autocomplete: 'off', placeholder: 'z. B. Sportbeutel', value: l?.bring || '' }, 'Steht am Vortag auf der „Heute“-Seite.')];
  // Gibt es das Fach im Plan schon, werden leere Felder von dort uebernommen.
  fach.querySelector('input').addEventListener('change', (e) => {
    const vorlage = plan.lessons.find((x) => x.subject.toLowerCase() === e.target.value.trim().toLowerCase());
    if (!vorlage) return;
    e.target.value = vorlage.subject;
    for (const [i, k] of ['room', 'teacher', 'bring'].entries()) { const el = mehr[i].querySelector('input'); el.value ||= vorlage[k]; }
  });
  const ohne = (nummern) => plan.lessons.filter((x) => x.day !== tag || !nummern.includes(x.period));
  const naechste = plan.lessons.find((x) => x.day === tag && x.period === nr + 1);
  const d = dialog(`${SCHULTAGE[tag - 1]}, ${nr}. Stunde`, [
    formular([fach, h('datalist', { id: 'faecher' }, bekannt.map((x) => h('option', { value: x }))), mehr,
      nr < plan.periods.length && h('div', { class: 'karte zugang' }, schalterzeile({ name: 'doppelt', checked: Boolean(l && naechste?.subject === l.subject) }, 'Doppelstunde', naechste && naechste.subject !== l?.subject ? `Ersetzt „${naechste.subject}“ in der ${nr + 1}. Stunde` : `Gilt auch für die ${nr + 1}. Stunde`)),
    ].filter(Boolean), senden('Speichern'), async (f) => {
      const eintrag = { day: tag, subject: f.subject, room: f.room, teacher: f.teacher, bring: f.bring };
      const nummern = f.doppelt ? [nr, nr + 1] : [nr];
      await speicherePlan(plan, { lessons: [...ohne(nummern), ...nummern.map((period) => ({ ...eintrag, period }))] });
      d.close();
    }),
    l && h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
      try { await speicherePlan(plan, { lessons: ohne([nr]) }); d.close(); } catch (err) { melde(err.message); }
    } }, 'Stunde leeren'),
  ].filter(Boolean));
}

function zeitenDialog(plan) {
  const zeilen = h('div', { class: 'stapel' });
  const mehr = h('button', { class: 'knopf', type: 'button', onclick: () => { neueZeile({ start: zeilen.lastChild.querySelectorAll('input')[1].value, end: '' }); } }, 'Stunde hinzufügen');
  const weniger = h('button', { class: 'knopf', type: 'button', onclick: () => { zeilen.lastChild.remove(); pruefe(); } }, 'Letzte entfernen');
  const pruefe = () => { mehr.disabled = zeilen.children.length >= 12; weniger.disabled = zeilen.children.length <= 1; };
  function neueZeile(z) {
    const n = zeilen.children.length + 1;
    const uhr = (was, wert) => h('input', { type: 'time', required: true, 'aria-label': `${n}. Stunde ${was}`, value: wert });
    zeilen.append(h('div', { class: 'schulzeit' }, h('span', {}, `${n}.`), uhr('Beginn', z.start), h('span', {}, 'bis'), uhr('Ende', z.end)));
    pruefe();
  }
  for (const z of plan.periods) neueZeile(z);
  const d = dialog('Schulzeiten', formular([zeilen, h('div', { class: 'reihe' }, mehr, weniger)], senden('Speichern'), async () => {
    const periods = [...zeilen.children].map((r) => { const [a, b] = r.querySelectorAll('input'); return { start: a.value, end: b.value }; });
    const bleibt = plan.lessons.filter((l) => l.period <= periods.length);
    const weg = plan.lessons.length - bleibt.length;
    if (weg && !confirm(weg === 1 ? 'Ein eingetragenes Fach in den entfernten Stunden geht verloren. Trotzdem speichern?' : `${weg} eingetragene Fächer in den entfernten Stunden gehen verloren. Trotzdem speichern?`)) return;
    await speicherePlan(plan, { periods, lessons: bleibt });
    d.close();
  }));
}
