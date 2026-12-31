'use strict';
// Einfuehrung: fuehrt durch die echten Seiten und hebt eine Stelle nach der anderen hervor.
// Sie liegt als Dialog ueber der App, darunter laesst sich nichts bedienen. Angelegt oder geaendert wird nichts.

const istKind = () => zustand.me.role === 'child';
const neuWort = () => (desktop.matches ? '„Neu“' : 'dem Plus');
// "ziel" sucht die Stelle bei jedem Ausrichten neu, weil die Seiten sich waehrenddessen neu zeichnen koennen.
const SCHRITTE = [
  { ansicht: 'heute', ziel: () => app.querySelector('nav button'), titel: 'Heute', text: () => ['Hier beginnt dein Tag: deine Termine, Aufgaben, Schule, Wetter und ein Blick auf morgen.', desktop.matches ? 'Etwas suchen? Das geht über „Suche“ links.' : 'Etwas suchen? Das geht auf „Heute“ über die Lupe oben.', !desktop.matches && 'Mit dem Plus oben rechts trägst du etwas ein.', 'Tippe auf „Weiter“ oder auf die markierte Stelle.'].filter(Boolean) },
  { ansicht: 'kalender', ziel: () => (desktop.matches ? app.querySelector('.kalenderleiste .auswahl') : document.getElementById('kalender-art')), titel: 'Kalender', text: () => [`${desktop.matches ? 'Wechsle' : 'Mit diesem Knopf wechselst du'} zwischen Monat, Woche, Liste und Stundenplan. Tippe im Monat auf einen Tag, um seine Termine zu sehen.`, istKind() ? 'Ein Tipp auf einen Termin zeigt alles dazu. Deine eigenen änderst du dort über „Bearbeiten“.' : 'Ein Tipp auf einen Termin zeigt alles dazu, ändern kannst du ihn dort über „Bearbeiten“. Mit „Termin teilen“ schickst du ihn an Menschen ohne die App.', !desktop.matches && 'Den Monat wechselst du mit einem Wisch nach links oder rechts.'].filter(Boolean) },
  { ansicht: 'kalender', ziel: () => app.querySelector('.kopfknoepfe .haupt') || document.getElementById('termin-neu'), titel: 'Neuer Termin', text: () => (istKind()
    ? [`Mit ${neuWort()} trägst du einen Termin ein. Bei „Für wen?“ wählst du, wer dabei ist.`, 'Deine Eltern können deine Termine immer sehen.']
    : [`Mit ${neuWort()} trägst du einen Termin ein. Alle, die du bei „Für wen?“ auswählst, sehen ihn und werden erinnert.`, 'Wer die Familie verwaltet, sieht ihn auch. Mit „Privat“ unter „Mehr Angaben“ sehen ihn nur die Ausgewählten.']) },
  { ansicht: 'todos', ziel: () => app.querySelector('.kopf .haupt'), titel: 'Aufgaben', text: () => ['Der Kreis hakt eine Aufgabe ab, ein Tipp auf den Text öffnet sie. Mit „Neu“ legst du eine an und wählst, wer sie erledigt.', 'Aufgaben können sich wiederholen und dabei reihum wechseln.'] },
  { ansicht: 'einkauf', ziel: () => app.querySelector('.zeilen') || app.querySelector('.kopf .knopf'), titel: 'Listen', text: () => ['Öffne eine Einkaufsliste, trage Artikel ein und hake sie im Laden ab. Das Abhaken klappt auch ohne Empfang.', 'Unter „Packlisten“ hakt ihr ab, was in den Koffer muss. Beide Arten könnt ihr an Termine hängen, Einkaufslisten auch an Aufgaben.', 'Alle in der Familie sehen dieselben Listen.'] },
  { ansicht: 'mehr', ansichtBreit: 'heute', ziel: () => (desktop.matches ? document.getElementById('zur-pinnwand')?.closest('section') : document.getElementById('mehr-pinnwand')?.closest('ul')), titel: 'Pinnwand, Infos und mehr', text: () => [
    desktop.matches ? 'Hier und links unter „Pinnwand“ findest du Zettel, Fotos und Abstimmungen.' : 'Unter „Mehr“ findest du die Pinnwand für Zettel, Fotos und Abstimmungen.',
    `${desktop.matches ? 'Links unter „Infos“' : 'Darunter'} stehen die Familien-Infos${istKind() ? ', zum Beispiel wichtige Telefonnummern.' : ' mit Kontakten, Größen und Wartung.'}`,
    (tresor.info || zustand.me.role === 'admin') && `${desktop.matches ? 'Links unter „Safe“' : 'Im „Safe“'} liegen Ausweise und Verträge, verschlüsselt.`].filter(Boolean) },
  { ansicht: 'ich', ziel: () => app.querySelector('.gruppe .karte'), titel: 'Benachrichtigungen', text: () => [
    istIos && !istInstalliert ? 'Damit dich die App erinnern kann, muss sie auf den Home-Bildschirm. Wie das geht, steht hier unter „Ich“.' : 'Schalte hier unter „Ich“ die Benachrichtigungen ein, dann erinnert dich die App an Termine und Aufgaben. Das machst du auf jedem Gerät einmal.',
    kannPasskey() && `Weiter unten kannst du die Anmeldung mit ${istAndroid ? 'Fingerabdruck oder Gesicht' : 'Face ID oder Fingerabdruck'} einrichten.`,
    !desktop.matches ? '„Ich“ öffnest du unten über „Mehr“.' : 'Auch Hell oder Dunkel stellst du hier ein.'].filter(Boolean) },
  { ansicht: 'verwaltung', wenn: () => zustand.me.role === 'admin', ziel: () => app.querySelector('.zeilen'), titel: 'Verwaltung', text: () => ['Das sehen nur du und andere, die die Familie verwalten: Mitglieder, Stundenpläne, Ferien, Backup und mehr.'] },
  { ansicht: 'heute', ziel: () => app.querySelector('.hilfeknopf'), titel: 'Hilfe', text: () => [`Das „?“ öffnet die Hilfe an der passenden Stelle.${desktop.matches ? '' : ' Im Kalender steht sie im Menü oben.'} Tippe es an, um sie gleich zu lesen.`, 'Diese Einführung findest du jederzeit unter „Ich“.'], letzter: true },
];

function starteEinfuehrung() {
  const schritte = SCHRITTE.filter((s) => !s.wenn || s.wenn());
  const vorher = zustand.ansicht;
  let nr = 0;
  let ansicht = null;
  let seit = 0;

  const rahmen = h('div', { class: 'tourrahmen', 'aria-hidden': 'true' });
  const zaehler = h('small', {});
  const titel = h('h2', { tabindex: -1, id: 'tourtitel' });
  const text = h('div', { class: 'stapel tourtext' });
  const zurueck = h('button', { class: 'knopf text', type: 'button', onclick: () => gehe(-1) }, 'Zurück');
  const weiter = h('button', { class: 'knopf haupt', type: 'button', onclick: () => gehe(1) });
  const karte = h('div', { class: 'tourkarte' },
    h('div', { class: 'tourkopf' }, zaehler, h('button', { class: 'knopf text', type: 'button', onclick: () => d.close() }, 'Beenden')), titel, text, h('div', { class: 'tourfuss' }, zurueck, weiter));
  const d = h('dialog', { class: 'tour', 'aria-labelledby': 'tourtitel', onclick: (e) => { if (!karte.contains(e.target) && imZiel(e)) angetippt(); } }, rahmen, karte);

  const flaeche = () => {
    const el = schritte[nr].ziel();
    const r = el?.getBoundingClientRect();
    return r?.width ? { el, r } : null;
  };
  const imZiel = (e) => { const f = flaeche(); return f && e.clientX >= f.r.left && e.clientX <= f.r.right && e.clientY >= f.r.top && e.clientY <= f.r.bottom; };
  const px = (n) => `${Math.round(n)}px`;
  // Rollt so, dass Stelle und Karte nebeneinander Platz haben. Genau einmal und an eine ausgerechnete Position: Mehrere
  // Bewegungen hintereinander zeigt das iPhone anders an, als es sie meldet, dann lag die Karte falsch und sprang.
  let stand = '';
  function rolle({ el, r }, grenze, muss) {
    const seite = document.scrollingElement;
    const jetzt = `${schritte[nr].titel}|${seite.scrollHeight}|${Math.round(r.height)}`;
    if (!muss && jetzt === stand && r.bottom >= 0 && r.top <= innerHeight) return false;
    stand = jetzt;
    const rand = 16 + parseFloat(getComputedStyle(d).paddingTop); // samt Statusleiste
    const bedarf = karte.offsetHeight + 16;
    const ganz = seite.scrollHeight - innerHeight;
    const ziele = [(innerHeight - r.height) / 2, grenze - 8 - r.height, rand].map((oben) => Math.min(Math.max(scrollY + r.top - oben, 0), ganz));
    const passt = (y) => { const oben = r.top + scrollY - y; return oben - bedarf >= rand || innerHeight - oben - r.height - bedarf >= 16; };
    const y = ziele.find(passt) ?? ziele[2];
    if (Math.abs(y - scrollY) < 2) return false;
    scrollTo(0, y);
    return true;
  }
  function richteAus(rollen) {
    let f = flaeche();
    // Unter der Leiste am unteren Rand ist nichts zu sehen.
    const leiste = !f || f.el.closest('nav') ? null : app.querySelector('nav').getBoundingClientRect();
    const grenze = leiste && leiste.top > 0 ? leiste.top : innerHeight;
    if (f && !f.el.closest('nav') && rolle(f, grenze, rollen)) f = flaeche();
    rahmen.hidden = !f;
    d.classList.toggle('ohneziel', !f);
    const breit = karte.offsetWidth;
    const hoch = karte.offsetHeight;
    let oben = (innerHeight - hoch) / 2;
    let links = (innerWidth - breit) / 2;
    if (f) {
      // Der Rahmen bleibt im Fenster, auch wenn die Stelle groesser ist.
      const box = { oben: Math.max(f.r.top - 4, 4), unten: Math.min(f.r.bottom + 4, grenze - 4), links: Math.max(f.r.left - 4, 4), rechts: Math.min(f.r.right + 4, innerWidth - 4) };
      Object.assign(rahmen.style, { top: px(box.oben), left: px(box.links), width: px(box.rechts - box.links), height: px(box.unten - box.oben) });
      links = Math.min(Math.max((box.links + box.rechts - breit) / 2, 16), innerWidth - breit - 16);
      oben = box.unten + 12 + hoch <= innerHeight - 16 ? box.unten + 12 : box.oben - 12 - hoch >= 8 ? box.oben - 12 - hoch : innerHeight - hoch - 16;
    }
    Object.assign(karte.style, { top: px(Math.max(oben, 8)), left: px(Math.max(links, 0)) });
  }
  function zeigeSchritt() {
    const s = schritte[nr];
    const seite = (desktop.matches && s.ansichtBreit) || s.ansicht;
    if (ansicht !== seite) {
      ansicht = seite;
      wechsleSeite(ansicht);
    }
    zaehler.textContent = `Schritt ${nr + 1} von ${schritte.length}`;
    titel.textContent = s.titel;
    text.replaceChildren(...s.text().map((t) => h('p', {}, t)), ...(s.letzter ? [h('div', { class: 'karte zugang' }, einstellung('tour', 'Einführung nach jeder Anmeldung anbieten'))] : []));
    zurueck.hidden = nr === 0;
    weiter.textContent = s.letzter ? 'Fertig' : 'Weiter';
    seit = Date.now();
    richteAus(true);
    titel.focus({ preventScroll: true });
  }
  const wechsleSeite = (ziel) => { Object.assign(zustand, { ansicht: ziel, listeId: null, bereich: null, planId: null }); zeige(); scrollTo(0, 0); };
  function gehe(n) {
    if (nr + n >= schritte.length) return d.close();
    nr += n;
    zeigeSchritt();
  }
  function angetippt() {
    if (!schritte[nr].letzter) return gehe(1);
    d.close();
    zeigeHilfe('h-heute');
  }

  merkeWechsel(1);
  document.body.append(d);
  d.showModal();
  zeigeSchritt();
  // Die Seiten laden nach und verschieben sich dabei, deshalb anfangs noch nachrollen.
  const uhr = setInterval(() => richteAus(Date.now() - seit < 2000), 200);
  const neu = () => richteAus();
  addEventListener('resize', neu);
  d.addEventListener('close', () => {
    clearInterval(uhr);
    removeEventListener('resize', neu);
    d.remove();
    // Nach einer abgelaufenen Anmeldung steht hier schon die Anmeldeseite.
    if (zustand.me && zustand.ansicht !== vorher) wechsleSeite(vorher);
  });
}

// Nach dem Anmelden mit Benutzername und Passwort, nicht beim normalen Oeffnen.
function bieteEinfuehrungAn() {
  if (!zustand.me?.settings.tour || document.querySelector('dialog[open]')) return;
  const d = dialog(`Willkommen, ${zustand.me.name}!`, [
    h('p', {}, 'Möchtest du eine kurze Einführung? Sie zeigt dir in etwa zwei Minuten die wichtigsten Stellen der App.'),
    h('button', { class: 'knopf haupt breit', type: 'button', onclick: () => { d.close(); starteEinfuehrung(); } }, 'Einführung starten'),
    h('button', { class: 'knopf text breit', type: 'button', onclick: async (e) => {
      e.target.disabled = true;
      try {
        await api('PUT', 'me/settings', { ...zustand.me.settings, tour: false });
        zustand.me.settings = { ...zustand.me.settings, tour: false };
        d.close();
        melde('Wird nicht mehr angeboten. Du findest sie unter „Ich“.');
      } catch (err) { e.target.disabled = false; fehler.textContent = err.message; }
    } }, 'Nicht mehr anbieten'),
    h('small', { class: 'leise' }, 'Überspringst du sie, fragt die App beim nächsten Anmelden wieder.'),
  ], 'Überspringen');
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  d.querySelector('.stapel').append(fehler);
}

function bereichEinfuehrung() {
  return h('section', { class: 'gruppe' }, mitHilfe(h('h2', {}, 'Einführung'), 'h-einfuehrung'),
    h('div', { class: 'karte zugang' }, einstellung('tour', 'Einführung nach jeder Anmeldung anbieten', 'Gilt für dein Konto auf allen Geräten')),
    h('div', { class: 'reihe' }, h('button', { class: 'knopf', type: 'button', onclick: starteEinfuehrung }, 'Einführung starten')));
}
