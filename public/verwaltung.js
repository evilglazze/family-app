'use strict';
// Ansicht Verwaltung, nur fuer Mitglieder mit "Darf die Familie verwalten".

function oeffneBereich(name) {
  zustand.bereich = name;
  zustand.planId = null;
  zeige();
  scrollTo(0, 0);
  fokusLinks(name && `bereich-${name}`);
}
// Verwalten geht nur mit Verbindung. Danach erscheint der Bereich von selbst.
function ansichtVerwaltungOffline() {
  zustand.neuZeichnen = () => { if (!offline.an) zeige(); };
  return [zurueckKnopf(), kopf('Verwaltung', null, 'h-offline'), h('p', { class: 'leise' }, 'Verwalten geht nur mit Verbindung.')];
}
const BEREICHE = { familie: ansichtFamilie, kategorien: ansichtKategorien, stundenplaene: ansichtStundenplaene, ferien: ansichtFerien, wetter: ansichtWetter, backup: ansichtBackup, aufraeumen: ansichtAufraeumen, import: ansichtImport, tafeln: ansichtTafeln, gemeinsam: ansichtGemeinsam, name: ansichtFamilienname, schutz: ansichtSchutz };
function ansichtVerwaltung() {
  if (offline.an) return ansichtVerwaltungOffline();
  if (desktop.matches) zustand.bereich ||= 'familie';
  const bereich = BEREICHE[zustand.bereich];
  return zweiTeile(Boolean(bereich), ansichtBereiche, bereich || (() => [h('p', { class: 'leise' }, 'Wähle links einen Bereich.')]));
}
const zurVerwaltung = () => h('button', { class: 'zurueck nurschmal', type: 'button', onclick: () => oeffneBereich(null) }, symbol('links'), 'Verwaltung');

function ansichtBereiche() {
  const liste = h('div', { class: 'stapel' });
  zustand.neuZeichnen = () => {
    const eigene = zustand.categories.filter((k) => !k.fixed).length;
    const anzahl = zustand.members.length;
    const gruppen = [['Familie', [
      ['familie', 'Mitglieder', anzahl === 1 ? '1 Person' : `${anzahl} Personen`],
      ['name', 'Familienname', zustand.familyName ? `Familie ${zustand.familyName}` : 'Für die Begrüßung auf der Familientafel'],
      ['stundenplaene', 'Stundenpläne', zustand.plaene ? (zustand.plaene.length === 1 ? '1 Plan' : `${zustand.plaene.length} Pläne`) : ''],
      ['tafeln', 'Familientafeln', zustand.boards?.length ? (zustand.boards.length === 1 ? '1 Tafel' : `${zustand.boards.length} Tafeln`) : 'Tagesübersicht auf einem Tablet'],
    ]], ['Kalender', [
      ['kategorien', 'Kategorien', eigene === 1 ? '1 eigene' : `${eigene} eigene`],
      ['gemeinsam', 'Gemeinsame Termine', `Farbe: ${gemeinsamName()}`],
      ['ferien', 'Feiertage und Ferien', landName()],
      ['import', 'Termine importieren', 'Müllkalender, Schule, FamilyWall'],
    ]], ['App', [
      ['wetter', 'Wetter', zustand.settings?.weatherPlace?.name || 'Heimatort'],
      ['backup', 'Backup', backupStand()],
      zustand.encrypted && ['schutz', 'Verschlüsselung', zustand.recoveryOpen ? 'Notfallcode noch nicht bestätigt' : 'Notfallcode der App'],
      ['aufraeumen', 'Aufräumen', 'Alte Termine und Anhänge löschen'],
    ].filter(Boolean)]];
    ersetze(liste, gruppen.map(([name, zeilen]) => h('section', { class: 'gruppe' }, h('h2', {}, name), h('ul', { class: 'zeilen' }, zeilen.map(([id, titel, zusatz]) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `bereich-${id}`, 'aria-current': id === zustand.bereich && 'true', onclick: () => oeffneBereich(id) },
      h('span', { class: 'eintrag' }, h('b', {}, titel), h('small', {}, zusatz)), symbol('rechts'))))))));
  };
  zustand.neuZeichnen();
  lade('settings');
  lade('timetable');
  lade('backup');
  lade('boards');
  return [zurueckKnopf(), kopf('Verwaltung', null, 'h-verwaltung'), liste];
}

// ---------- Familienname ----------
function ansichtFamilienname() {
  const probe = h('b', {});
  const zeigeProbe = (name) => { probe.textContent = begruesse(familienName(name.trim().replace(/\s+/g, ' ').replace(/^familie(\s+|$)/i, '')), lageVon({ jetzt: new Date(), wir: true }))[0]; };
  const el = feld('Familienname', { name: 'name', maxlength: 40, autocomplete: 'off', placeholder: 'z. B. Sommer', value: zustand.familyName || '', oninput: (e) => zeigeProbe(e.target.value) }, 'Ohne „Familie“ davor. Leer erscheint die Begrüßung ohne Namen.');
  zustand.neuZeichnen = () => {};
  zeigeProbe(zustand.familyName || '');
  return [zurVerwaltung(), kopf('Familienname', null, 'h-familienname'),
    h('p', { class: 'leise' }, 'Damit begrüßt euch die Familientafel. Den Namen kann nur ändern, wer die Familie verwaltet.'),
    formular([el, h('p', { class: 'karte' }, h('small', {}, 'So sieht es gerade aus'), probe)], senden('Speichern'), async (f) => {
      zustand.familyName = (await api('PUT', 'family-name', { name: f.name })).familyName;
      el.querySelector('input').value = zustand.familyName;
      zeigeProbe(zustand.familyName);
      melde('Gespeichert.');
    })];
}

// ---------- Gemeinsame Termine ----------
const gemeinsamName = () => (zustand.sharedColor === 'none' ? 'Keine' : TERMINFARBEN.find(([f]) => f === zustand.sharedColor)?.[1] || 'Hellblau');
function ansichtGemeinsam() {
  const beispiel = h('div', {});
  const feldEl = h('div', {});
  let gezeigt;
  zustand.neuZeichnen = () => {
    // Nur bei einer Aenderung neu bauen, sonst verloere das Feld beim Laden den Fokus.
    const stand = JSON.stringify([zustand.sharedColor, zustand.members]);
    if (stand === gezeigt) return;
    gezeigt = stand;
    const zwei = zustand.members.slice(0, 2);
    const e = { members: zwei.map((m) => m.id), color: zwei.length > 1 ? null : zustand.sharedColor };
    const farbe = farbeVon(e);
    ersetze(beispiel, h('div', { class: `termin${farbe ? '' : ' neutral'}`, 'data-farbe': farbe }, h('span', { class: 'zeit' }, '15:00'),
      h('span', { class: 'eintrag' }, h('b', {}, 'So sieht es aus'), h('small', {}, zwei.map((m) => m.name).join(', '))), h('span', { class: 'personen' }, zwei.map(kreis))));
    ersetze(feldEl, farbFeld({ bisher: zustand.sharedColor || 'hellblau', fest: [['none', 'Keine Farbe']], zusatz: (f) => farbeGehoert(f), beiWahl: async (color) => {
      try { await api('PUT', 'shared-color', { color }); zustand.sharedColor = color; melde('Gespeichert.'); } catch (err) { gezeigt = ''; melde(err.message); }
      zustand.neuZeichnen();
      feldEl.querySelector('button').focus();
    } }).feld);
  };
  zustand.neuZeichnen();
  return [zurVerwaltung(), kopf('Gemeinsame Termine', null, 'h-gemeinsam'),
    h('p', { class: 'leise' }, 'Diese Farbe bekommen alle Termine mit mehreren Personen, deren Farbe auf „Automatisch“ steht. Sie gilt sofort für die ganze Familie.'), feldEl, beispiel];
}

// ---------- Backup ----------
const zeitpunktText = (ms) => { const d = new Date(ms); return `${tagText(alsTag(d))}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} Uhr`; };
function backupStand() {
  const b = zustand.backup;
  if (!b) return '';
  return b.problem ? 'Letzter Versuch hat nicht geklappt' : b.nas?.problem ? 'Kopie aufs NAS klappt nicht' : b.list.length ? `Zuletzt ${zeitpunktText(b.list[0].createdAt)}` : 'Noch keins';
}

function ansichtBackup() {
  const inhalt = h('div', { class: 'stapel' });
  const vomGeraet = backupVomGeraet();
  let laeuft = false;
  zustand.neuZeichnen = () => {
    const b = zustand.backup;
    if (!b) return ersetze(inhalt, h('p', { class: 'leise' }, 'Wird geladen …'));
    ersetze(inhalt,
      b.problem && h('p', { class: 'meldung warnung', role: 'status' }, b.problem),
      rueckweg(b),
      h('button', { class: 'knopf breit', type: 'button', id: 'jetzt-sichern', disabled: laeuft, onclick: async () => {
        laeuft = true;
        zustand.neuZeichnen();
        try { await api('POST', 'backup'); melde('Backup erstellt.'); } catch (err) { melde(err.message); }
        laeuft = false;
        await lade('backup');
      } }, 'Jetzt sichern'),
      h('section', { class: 'gruppe' }, h('h2', {}, 'Vorhandene Backups'), b.list.length
        ? h('ul', { class: 'zeilen' }, b.list.map((x) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `backup-${x.name}`, onclick: () => backupDialog(x) }, h('span', { class: 'eintrag' }, h('b', {}, zeitpunktText(x.createdAt)),
          h('small', {}, `${backupArt(x)}, ${groesse(x.size)}`)), symbol('rechts')))))
        : h('p', { class: 'leise' }, 'Noch kein Backup.'),
        b.list.length > 0 && h('p', { class: 'leise' }, 'Tippe ein Backup an, um es herunterzuladen oder zurückzuspielen.')),
      vomGeraet,
      b.nas && h('section', { class: 'gruppe', id: 'nas' }, h('h2', {}, 'Kopie auf dem NAS'),
        b.nas.problem && h('p', { class: 'meldung warnung', role: 'status' }, b.nas.problem),
        b.nas.active
          ? h('ul', { class: 'zeilen' }, h('li', {}, h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, b.nas.copiedAt ? `Zuletzt ${zeitpunktText(b.nas.copiedAt)}` : 'Noch keine Kopie'),
            h('small', {}, `${b.nas.count} ${b.nas.count === 1 ? 'Backup' : 'Backups'} auf dem NAS`)))))
          : h('p', { class: 'leise' }, 'Noch nicht eingerichtet. Starte dafür auf dem Server „nas-einrichten-windows.cmd“ im App-Ordner.'),
        b.nas.active && h('p', { class: 'leise' }, 'Kopiert wird jede Nacht um 3:30 Uhr. Dort bleiben 14 Nächte und je ein Backup aus sechs Monaten.')),
      h('p', { class: 'leise' }, 'Jede Nacht kurz nach 3 Uhr entsteht ein Backup mit allen Daten und Anhängen. Aufgehoben werden die letzten drei Nächte, das letzte von Sonntag auf Montag und das letzte von Hand erstellte. Die Backups vor dem Aufräumen und vor dem Zurückspielen bleiben sieben Tage.'),
      !b.nas?.active && h('p', { class: 'leise' }, 'Die Backups liegen auf dem Server auf derselben Festplatte wie die App.'));
  };
  zustand.neuZeichnen();
  lade('backup');
  return [zurVerwaltung(), kopf('Backup', null, 'h-backup'), inhalt];
}

// ---------- Aufraeumen ----------
function ansichtAufraeumen() {
  const gestern = plusTage(alsTag(new Date()), -1);
  const vorJahr = `${Number(gestern.slice(0, 4)) - 1}${gestern.slice(4).replace('-02-29', '-02-28')}`;
  let art = 'files';
  let zahlen = null;
  let anfrage = 0;
  const bis = h('input', { type: 'date', required: true, max: gestern, value: vorJahr, onchange: () => pruefe() });
  const vorschau = h('p', { class: 'meldung', role: 'status' });
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const mz = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const anhaenge = () => `${mz(zahlen.files, 'Anhang', 'Anhänge')} (${groesse(zahlen.bytes)})`;
  const was = () => (art === 'files' ? anhaenge() : zahlen.files ? `${mz(zahlen.events, 'Termin', 'Termine')} und ${anhaenge()}` : mz(zahlen.events, 'Termin', 'Termine'));
  const nichts = () => (art === 'files' ? !zahlen.files : !zahlen.events);
  const knopf = h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
    if (!confirm(`${was()} bis ${vollesDatum(bis.value)} endgültig löschen? Das betrifft auch private Termine der anderen.`)) return;
    knopf.disabled = true;
    try { await api('POST', 'cleanup', { until: bis.value, mode: art, events: zahlen.events, files: zahlen.files }); melde('Aufgeräumt.'); await pruefe(); }
    catch (err) { await pruefe(); fehler.textContent = err.message; }
  } });
  const zeichne = () => {
    knopf.textContent = art === 'files' ? 'Anhänge löschen' : 'Termine und Anhänge löschen';
    knopf.disabled = !zahlen || nichts();
    vorschau.textContent = !zahlen ? '' : nichts() ? (art === 'files' ? 'Bis zu diesem Tag gibt es keine Anhänge.' : 'Bis zu diesem Tag gibt es keine Termine.') : `Betroffen: ${was()}`;
  };
  async function pruefe() {
    const nr = ++anfrage;
    zahlen = null;
    fehler.textContent = '';
    zeichne();
    if (!bis.value) return;
    try { const { cleanup } = await api('GET', `cleanup?until=${bis.value}`); if (nr === anfrage) zahlen = cleanup; }
    catch (err) { if (nr === anfrage) fehler.textContent = err.message; }
    zeichne();
  }
  pruefe();
  return [zurVerwaltung(), kopf('Aufräumen', null, 'h-aufraeumen'), h('div', { class: 'stapel' },
    h('label', { class: 'feld' }, feldName('Bis einschließlich'), bis),
    h('fieldset', {}, h('legend', {}, 'Was soll weg?'), h('div', { class: 'auswahl' }, waehle('radio', 'art', [['files', 'Nur Anhänge'], ['events', 'Termine und Anhänge']], (w) => w === art, (w) => { art = w; zeichne(); }))),
    vorschau, fehler, knopf,
    h('p', { class: 'leise' }, 'Gezählt werden Termine, die bis zu diesem Tag zu Ende sind, auch private der anderen. Laufende Serien und Geburtstage bleiben stehen.'),
    h('p', { class: 'leise' }, 'Direkt vorher entsteht ein Backup, das sieben Tage aufgehoben wird.'))];
}

// ---------- Import ----------
function ansichtImport() {
  const inhalt = h('div', { class: 'stapel' });
  const bisher = h('div', { class: 'stapel' });
  const link = h('input', { name: 'url', type: 'url', required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'https://api.familywall.com/ical/…' });
  const anfang = () => { ersetze(inhalt, laden); zeigeBisher(); };
  const zeigeVorschau = (felder) => { ersetze(inhalt, felder); ersetze(bisher); scrollTo(0, 0); };
  const ausLink = formular([
    h('p', { class: 'leise' }, 'In FamilyWall: Kalender, Zahnrad oben rechts, den Kalender eurer Familie antippen, „iCal-Link erstellen“ und kopieren.'),
    h('label', { class: 'feld' }, feldName('Link aus FamilyWall'), link, h('small', {}, 'Behandle ihn wie ein Passwort. Die App speichert ihn nicht.')),
  ], senden('Kalender laden'), async () => zeigeVorschau(importVorschau(await api('POST', 'import/preview', { url: link.value }), anfang)));
  // Eine Datei wird gleich nach dem Auswaehlen gelesen.
  const dateiFehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const wahl = h('input', { type: 'file', accept: '.ics,.ical,text/calendar', class: 'verdeckt', 'aria-label': 'Kalenderdatei auswählen', onchange: async () => {
    const [datei] = wahl.files;
    wahl.value = '';
    dateiFehler.textContent = '';
    if (!datei) return;
    wahl.disabled = true;
    try { zeigeVorschau(dateiVorschau(await api('POST', 'import/file', new Blob([await datei.arrayBuffer()], { type: 'text/calendar' })), anfang)); }
    catch (err) { dateiFehler.textContent = err.message; }
    finally { wahl.disabled = false; }
  } });
  const ausDatei = h('div', { class: 'stapel' },
    h('p', { class: 'leise' }, 'Viele Kalender lassen sich als Datei speichern, etwa der Müllkalender eurer Stadt. Sie endet auf .ics.'),
    dateiFehler, h('label', { class: 'knopf haupt breit datei' }, wahl, 'Kalenderdatei auswählen'),
    h('p', { class: 'leise' }, 'Danach siehst du zuerst eine Vorschau.'));
  const stelle = (art) => { ausDatei.hidden = art !== 'datei'; ausLink.hidden = art !== 'link'; };
  const laden = h('div', { class: 'stapel' }, h('fieldset', {}, h('legend', {}, 'Woher?'),
    h('div', { class: 'auswahl' }, waehle('radio', 'quelle', [['datei', 'Kalenderdatei'], ['link', 'FamilyWall-Link']], (w) => w === 'datei', stelle))), ausDatei, ausLink);
  stelle('datei');
  async function zeigeBisher() {
    const { imports } = await api('GET', 'import').catch(() => ({ imports: [] }));
    ersetze(bisher, imports.length > 0 && h('section', { class: 'gruppe' }, h('h2', {}, 'Bisherige Importe'), h('ul', { class: 'zeilen' }, imports.map((i) => h('li', { class: 'anhang wartung' },
      h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, i.calendar || 'Kalender ohne Namen'), h('small', {}, `${zeitpunktText(i.createdAt)}, ${anzahlText(i.events, 'Termin', 'Termine')}`))),
      h('button', { class: 'knopf', type: 'button', 'aria-label': `Import vom ${zeitpunktText(i.createdAt)} entfernen`, onclick: async () => {
        if (!confirm(`${anzahlText(i.events, 'Termin', 'Termine')} aus diesem Import löschen? Auch die, die ihr danach geändert habt.`)) return;
        try { const { events } = await api('DELETE', `import/${i.id}`); melde(`${anzahlText(events, 'Termin', 'Termine')} gelöscht.`); } catch (err) { melde(err.message); }
        await zeigeBisher();
      } }, 'Entfernen'))))));
  }
  ersetze(inhalt, laden);
  zeigeBisher();
  return [zurVerwaltung(), kopf('Termine importieren', null, 'h-import'), inhalt, bisher];
}
const anzahlText = (n, eins, viele) => `${new Intl.NumberFormat('de-DE').format(n)} ${n === 1 ? eins : viele}`;

function importVorschau({ token, preview: v }, fertig) {
  let zeitraum = 'all';
  const erinnerung = h('select', { name: 'remind' }, [['', 'Keine'], ...MIT_UHRZEIT].map(([id, text]) => h('option', { value: id, selected: id === 'm30' }, id === 'm0' ? 'Zu Beginn' : text)));
  const auswahl = Object.fromEntries(v.yearly.map((y) => [y.uid, !y.birthday ? 'event' : y.exists ? 'skip' : 'birthday']));
  const stand = h('p', { class: 'meldung', role: 'status' });
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const knopf = h('button', { class: 'knopf haupt breit', type: 'button', onclick: async () => {
    knopf.disabled = true;
    fehler.textContent = '';
    try {
      const { events } = await api('POST', 'import', { token, range: zeitraum, yearly: auswahl, remind: erinnerung.value || null });
      melde(`${anzahlText(events, 'Termin', 'Termine')} übernommen.`);
      fertig();
      scrollTo(0, 0);
    } catch (err) { fehler.textContent = err.message; knopf.disabled = false; }
  } });
  const jaehrlich = () => Object.values(auswahl).filter((x) => x !== 'skip').length;
  const zeichne = () => {
    const z = v[zeitraum];
    const summe = z.events + jaehrlich();
    stand.textContent = !z.events ? 'In diesem Zeitraum gibt es keine neuen Termine.' : `${anzahlText(z.events, 'Termin', 'Termine')}${z.series ? `, davon ${anzahlText(z.series, 'Serie', 'Serien')}` : ''}, vom ${vollesDatum(z.first)} bis ${vollesDatum(z.last)}.`;
    knopf.textContent = summe ? `${anzahlText(summe, 'Termin', 'Termine')} übernehmen` : 'Nichts zu übernehmen';
    knopf.disabled = !summe;
  };
  const eltern = new Intl.ListFormat('de').format(zustand.members.filter((m) => m.role === 'admin').map((m) => m.name));
  const einstellung = (y) => h('select', { 'aria-label': `${y.title} übernehmen als`, onchange: (e) => { auswahl[y.uid] = e.target.value; zeichne(); } },
    [['birthday', 'Geburtstag'], ['event', 'Normaler Termin'], ['skip', 'Nicht übernehmen']].map(([id, text]) => h('option', { value: id, selected: id === auswahl[y.uid] }, text)));
  const tagMonat = (d) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' }).format(alsDatum(`2000-${d}`));
  zeichne();
  return [
    h('p', {}, `Kalender „${v.calendar || 'ohne Namen'}“ geladen. Noch ist nichts übernommen.`),
    v.known > 0 && h('p', { class: 'leise' }, `${anzahlText(v.known, 'Termin ist', 'Termine sind')} schon aus einem früheren Import da und ${v.known === 1 ? 'wird' : 'werden'} ausgelassen.`),
    h('fieldset', {}, h('legend', {}, 'Welche Termine?'), h('div', { class: 'auswahl' }, waehle('radio', 'range', [['all', 'Alle'], ['future', 'Nur ab heute']], (w) => w === zeitraum, (w) => { zeitraum = w; zeichne(); }))),
    stand,
    h('label', { class: 'feld' }, feldName('Erinnerung'), erinnerung, h('small', {}, 'Für kommende Termine mit Uhrzeit. Ganztägige bekommen keine.')),
    v.yearly.length > 0 && h('section', { class: 'gruppe' }, h('h2', {}, 'Jährliche Termine'), h('p', { class: 'leise' }, 'Als Geburtstag erinnert die App am Vorabend und am Tag. Das Geburtsjahr steht nicht in FamilyWall, du kannst es später eintragen.'),
      h('ul', { class: 'zeilen' }, v.yearly.map((y) => h('li', { class: 'anhang jaehrlich' }, h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, y.birthday ? y.name : y.title), h('small', {}, satz([tagMonat(y.date), y.exists && 'schon vorhanden'])))), einstellung(y))))),
    h('section', { class: 'gruppe' }, h('h2', {}, 'Personen'), h('ul', { class: 'zeilen' }, [
      ...v.people.map((p) => [p.name, p.memberId ? `zugeordnet zu ${personen([p.memberId])[0]?.name || 'einem Mitglied'}` : 'gibt es hier nicht, wird ausgelassen', p.events]),
      ...(v.nobody ? [['Ohne Person', `bekommt ${eltern}`, v.nobody]] : []),
    ].map(([name, text, n]) => h('li', {}, h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, name), h('small', {}, text)), anzahlText(n, 'Termin', 'Termine')))))),
    v.skipped.length > 0 && nichtMoeglich(v.skipped),
    h('p', { class: 'leise' }, 'Übernommene Termine sind nicht privat. Über den Import selbst bekommt niemand eine Nachricht. Den ganzen Import kannst du danach wieder entfernen.'),
    fehler, knopf, h('button', { class: 'knopf text breit', type: 'button', onclick: fertig }, 'Abbrechen'),
  ];
}

// Vorschau einer Kalenderdatei: je Titel eine Zeile mit Schalter und Farbe, alles andere gilt fuer alle.
function dateiVorschau({ token, preview: v }, fertig) {
  const eigene = zustand.categories.filter((k) => !k.birthday && !k.fixed);
  const muellId = v.waste && eigene.find((k) => /müll|abfall|abfuhr/i.test(k.name))?.id;
  let gruppe = zustand.members.filter((m) => m.role === 'admin').map((m) => m.id);
  let zeitraum = 'future';
  let ersetzen = false;
  const arten = v.kinds.map((a) => ({ ...a, an: a.selected }));
  const anzahl = (a) => (ersetzen ? a.replacing : a.fresh)[zeitraum];

  const neuerName = h('input', { name: 'newCategory', maxlength: 30, value: v.waste ? 'Müllabfuhr' : '' });
  const neuFeld = h('label', { class: 'feld' }, feldName('Name der neuen Kategorie'), neuerName);
  const kategorie = h('select', { name: 'category', onchange: () => { neuFeld.hidden = kategorie.value !== 'neu'; } },
    [['', 'Standard'], ...eigene.map((k) => [k.id, k.name]), ['neu', 'Neue Kategorie anlegen']].map(([id, text]) => h('option', { value: id, selected: id === (v.waste ? muellId || 'neu' : '') }, text)));
  neuFeld.hidden = kategorie.value !== 'neu';
  const erinnern = (name, titel, werte, vorgabe, zusatz) => {
    const el = h('select', { name }, [['', 'Keine'], ...werte].map(([id, text]) => h('option', { value: id, selected: id === vorgabe }, id === 'm0' ? 'Zu Beginn' : text)));
    return { el, feld: h('label', { class: 'feld' }, feldName(titel), el, zusatz && h('small', {}, zusatz)) };
  };
  const ganztags = erinnern('remindDay', v.timed ? 'Erinnerung an ganztägige Termine' : 'Erinnerung', OHNE_UHRZEIT, v.waste ? 'd1-18:00' : '', 'Fallen mehrere auf einen Tag, kommt eine gemeinsame Nachricht.');
  const mitUhr = erinnern('remind', v.allDay ? 'Erinnerung an Termine mit Uhrzeit' : 'Erinnerung', MIT_UHRZEIT, 'm30');
  const ort = h('input', { type: 'checkbox', role: 'switch', class: 'schieber', checked: !v.waste });

  const stand = h('p', { class: 'meldung', role: 'status' });
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const knopf = h('button', { class: 'knopf haupt breit', type: 'button', onclick: async () => {
    knopf.disabled = true;
    fehler.textContent = '';
    try {
      const { events } = await api('POST', 'import/calendar', {
        token, range: zeitraum, replace: ersetzen, place: ort.checked, members: gruppe, kinds: arten.filter((a) => a.an).map((a) => ({ id: a.id, color: a.farbe.wert() })),
        category: Number(kategorie.value) || null, newCategory: kategorie.value === 'neu' ? neuerName.value.trim() || ' ' : null,
        remind: (v.timed && mitUhr.el.value) || null, remindDay: (v.allDay && ganztags.el.value) || null,
      });
      melde(`${anzahlText(events, 'Termin', 'Termine')} übernommen.`);
      fertig();
      scrollTo(0, 0);
    } catch (err) { fehler.textContent = err.message; knopf.disabled = false; }
  } });
  const zeichne = () => {
    const summe = arten.filter((a) => a.an).reduce((n, a) => n + anzahl(a), 0);
    for (const a of arten) {
      a.zahl.textContent = anzahl(a) ? anzahlText(anzahl(a), 'Termin', 'Termine') : 'Nichts Neues';
      a.farbzeile.hidden = !a.an;
    }
    bekannt.hidden = !v.known || ersetzen;
    stand.textContent = !summe ? (arten.some((a) => a.an) ? 'Hier gibt es keine neuen Termine.' : 'Du hast nichts ausgewählt.')
      : ersetzen ? `${anzahlText(summe, 'Termin', 'Termine')} kommen dazu, ${anzahlText(v.replaceable, 'bisheriger wird', 'bisherige werden')} gelöscht.` : `${anzahlText(summe, 'Termin', 'Termine')} ausgewählt.`;
    knopf.textContent = !summe ? 'Nichts zu übernehmen' : ersetzen ? `Durch ${anzahlText(summe, 'Termin', 'Termine')} ersetzen` : `${anzahlText(summe, 'Termin', 'Termine')} übernehmen`;
    knopf.disabled = !summe || !gruppe.length;
  };
  const bekannt = h('p', { class: 'leise' }, `${anzahlText(v.known, 'Termin ist', 'Termine sind')} schon aus einem früheren Import da und ${v.known === 1 ? 'wird' : 'werden'} ausgelassen.`);
  for (const a of arten) {
    a.titel = a.title || 'Alle Termine';
    a.farbe = farbFeld({ name: `Farbe für ${a.titel}`, bisher: a.color, fest: [[null, 'Automatisch', 'Farbe der Person, bei mehreren die gemeinsame'], ['none', 'Keine Farbe']], bild: (w) => farbeVon({ members: gruppe, color: w }), zusatz: (f) => farbeGehoert(f, true) });
    a.zahl = h('small', {});
    a.farbzeile = h('div', { class: 'artfarbe' }, a.farbe.feld.querySelector('button'));
    a.zeile = h('li', { class: 'art' }, h('label', { class: 'schalterzeile' }, h('span', {}, a.titel, a.zahl),
      h('input', { type: 'checkbox', role: 'switch', class: 'schieber', checked: a.an, 'aria-label': `${a.titel} übernehmen`, onchange: (e) => { a.an = e.target.checked; zeichne(); } })), a.farbzeile);
  }
  const wer = personenWahl('Für wen?', gruppe, (id, an) => { gruppe = an ? [...gruppe, id] : gruppe.filter((x) => x !== id); for (const a of arten) a.farbe.zeichne(); zeichne(); });
  zeichne();
  return [
    h('p', {}, `Kalender „${v.calendar || 'ohne Namen'}“ gelesen, ${vollesDatum(arten.reduce((x, a) => (x < a.first ? x : a.first), '9999'))} bis ${vollesDatum(arten.reduce((x, a) => (x > a.last ? x : a.last), ''))}. Noch ist nichts übernommen.`),
    v.replaceable > 0 && h('div', { class: 'karte zugang' }, schalterzeile({ name: 'replace', onchange: (e) => { ersetzen = e.target.checked; zeichne(); } }, 'Bisherige Termine ersetzen',
      `Löscht ${anzahlText(v.replaceable, 'kommenden Termin', 'kommende Termine')} aus früheren Importen dieses Kalenders, auch von euch geänderte. Sinnvoll, wenn sich etwas verschoben hat.`)),
    bekannt,
    v.past > 0 && h('fieldset', {}, h('legend', {}, 'Welche Termine?'), h('div', { class: 'auswahl' }, waehle('radio', 'range', [['future', 'Nur ab heute'], ['all', 'Alle']], (w) => w === zeitraum, (w) => { zeitraum = w; zeichne(); }))),
    h('section', { class: 'gruppe' }, h('h2', {}, 'Was übernehmen?'), h('ul', { class: 'zeilen' }, arten.map((a) => a.zeile))),
    wer,
    h('label', { class: 'feld' }, feldName('Kategorie'), kategorie), neuFeld,
    v.allDay && ganztags.feld, v.timed && mitUhr.feld,
    v.place && h('div', { class: 'karte zugang' }, h('label', { class: 'schalterzeile' }, h('span', {}, 'Ort übernehmen', h('small', {}, `Zum Beispiel „${v.place}“. Mit Ort zeigt die App auch das Wetter.`)), ort)),
    v.skipped.length > 0 && nichtMoeglich(v.skipped),
    h('p', { class: 'leise' }, 'Übernommene Termine sind nicht privat. Über den Import selbst bekommt niemand eine Nachricht. Den ganzen Import kannst du danach wieder entfernen.'),
    stand, fehler, knopf, h('button', { class: 'knopf text breit', type: 'button', onclick: fertig }, 'Abbrechen'),
  ];
}
const nichtMoeglich = (liste) => h('section', { class: 'gruppe' }, h('h2', {}, 'Geht nicht zu übernehmen'), h('ul', { class: 'zeilen' }, liste.map((s) => h('li', {}, h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, s.title), h('small', {}, satz([s.date && vollesDatum(s.date), s.reason]))))))));

// ---------- Feiertage und Ferien ----------
const landName = () => zustand.settings?.regions.find((l) => l.id === zustand.settings.region)?.name || 'Bundesland';

function ansichtFerien() {
  const wahl = h('select', { name: 'region', onchange: async () => {
    try { await api('PUT', 'settings', { region: wahl.value }); melde('Gespeichert.'); } catch (err) { melde(err.message); }
    await lade('settings');
  } });
  const stand = h('p', { class: 'leise', role: 'status' });
  const fehler = h('p', { class: 'meldung warnung', role: 'status' });
  const laden = h('button', { class: 'knopf breit', type: 'button', onclick: async () => {
    laden.disabled = true;
    try { await api('POST', 'settings/vacations'); melde('Ferien geladen.'); } catch (err) { melde(err.message); }
    laden.disabled = false;
    await lade('settings');
  } }, 'Ferien jetzt neu laden');
  const inhalt = h('div', { class: 'stapel' },
    h('label', { class: 'feld' }, feldName('Bundesland'), wahl, h('small', {}, 'Gilt für die ganze Familie. Ausblenden kann jeder für sich unter „Ich“.')),
    h('section', { class: 'gruppe' }, h('h2', {}, 'Schulferien'), stand, fehler, laden,
      h('p', { class: 'leise' }, 'Bewegliche Ferientage legt eure Schule fest. Trage sie als Termin ein.'),
      h('p', { class: 'leise' }, 'Daten: ', h('a', { href: 'https://www.openholidaysapi.org', target: '_blank', rel: 'noopener' }, 'OpenHolidays API'), ', Lizenz ',
        h('a', { href: 'https://opendatacommons.org/licenses/odbl/1-0/', target: '_blank', rel: 'noopener' }, 'ODbL 1.0'))));
  zustand.neuZeichnen = () => {
    const s = zustand.settings;
    inhalt.hidden = !s;
    if (!s) return;
    if (!wahl.options.length) wahl.append(...(s.region ? [] : [h('option', { value: '' }, 'Bitte wählen')]), ...s.regions.map((l) => h('option', { value: l.id }, l.name)));
    if (s.region) wahl.querySelector('option[value=""]')?.remove();
    if (wahl.value !== (s.region || '')) wahl.value = s.region || '';
    laden.hidden = !s.region;
    const tag = (d) => new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
    stand.textContent = s.vacationsUntil ? `Geladen bis ${tag(alsDatum(s.vacationsUntil))}${s.vacationsAt ? `, Stand ${tag(s.vacationsAt)}` : ''}.` : 'Noch keine Ferien geladen.';
    fehler.textContent = s.vacationsFailed ? `Der letzte Abruf hat nicht geklappt. Der Server versucht es von selbst wieder.${s.vacationsUntil ? ' Die geladenen Ferien bleiben sichtbar.' : ''}` : '';
  };
  zustand.neuZeichnen();
  lade('settings');
  return [zurVerwaltung(), kopf('Feiertage und Ferien', null, 'h-ferien'), inhalt];
}

// ---------- Kategorien ----------
function ansichtKategorien() {
  const liste = h('ul', { class: 'zeilen' });
  zustand.neuZeichnen = () => ersetze(liste, zustand.categories.map((k) => h('li', {}, k.fixed
    ? h('div', { class: 'liste' }, h('span', { class: 'eintrag' }, h('b', {}, k.name), h('small', {}, k.birthday ? 'Fest eingebaut, fragt nach dem Geburtsdatum' : 'Fest eingebaut, gilt ohne andere Auswahl')))
    : h('button', { class: 'liste', type: 'button', id: `kategorie-${k.id}`, onclick: () => kategorieDialog(k) }, h('span', { class: 'eintrag' }, h('b', {}, k.name)), symbol('rechts')))));
  zustand.neuZeichnen();
  return [zurVerwaltung(), kopf('Kategorien', kopfKnopf('Neu', 'haupt', () => kategorieDialog()), 'h-kategorien'), liste];
}

function kategorieDialog(k) {
  const d = dialog(k ? 'Kategorie bearbeiten' : 'Neue Kategorie', [
    formular([feld('Name', { name: 'name', required: true, maxlength: 30, autocomplete: 'off', autofocus: !k, value: k?.name || '' })],
      senden(k ? 'Speichern' : 'Kategorie anlegen'), async (f) => {
        await api(k ? 'PUT' : 'POST', k ? `categories/${k.id}` : 'categories', f);
        d.close();
        await lade('categories');
      }),
    k && loeschKnopf('Kategorie löschen', `„${k.name}“ löschen? Die Termine bleiben erhalten und werden zu „Standard“.`, `categories/${k.id}`, 'categories', () => d),
  ].filter(Boolean));
}

// ---------- Familie ----------
function ansichtFamilie() {
  const liste = h('div', { class: 'familie' });
  const neu = kopfKnopf('Neu', 'haupt', () => bearbeite());
  neu.setAttribute('aria-label', 'Familienmitglied hinzufügen');
  const zusatz = (m) => (m.id === zustand.me.id ? 'Du' : m.role === 'child' ? (m.username ? 'Kind' : 'Kind, ohne Anmeldung') : !m.username ? 'Ohne Anmeldung' : m.role === 'admin' ? 'Verwaltet die Familie' : 'Hat ein Konto');
  zustand.neuZeichnen = () => ersetze(liste, zustand.members.map((m) => h('button', { class: 'mitglied', type: 'button', 'data-farbe': m.color, id: `mitglied-${m.id}`, onclick: () => bearbeite(m) },
    h('span', { class: 'person', 'aria-hidden': 'true' }, anfang(m)),
    h('span', {}, m.name, h('small', {}, zusatz(m))))));
  zustand.neuZeichnen();
  return [zurVerwaltung(), kopf('Mitglieder', neu, 'h-mitglieder'), liste];
}

function bearbeite(m) {
  const [frei] = [...SANFT, ...KRAEFTIG].find(([f]) => !zustand.members.some((x) => x.color === f)) || SANFT[0];
  const benutzer = feld('Benutzername', { ...FELD_BENUTZER, autocomplete: 'off', value: m?.username || '' });
  const passwort = feld(m?.username ? 'Neues Passwort' : 'Passwort',
    { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10 },
    m?.username ? 'Leer lassen, um das bisherige zu behalten.' : 'Mindestens 10 Zeichen.');
  const rolle = schalterzeile({ name: 'admin', checked: m?.role === 'admin' }, 'Darf die Familie verwalten', 'Sieht und ändert alle Termine außer privaten. Verwaltet Mitglieder, Kategorien und Backups');
  const kindZeile = schalterzeile({ name: 'kind', checked: m?.role === 'child', onchange: () => stelleEin() }, 'Ist ein Kind', 'Ändert nur selbst angelegte Termine');
  const kind = kindZeile.querySelector('input');
  const zugang = h('div', { class: 'stapel' }, benutzer, passwort, rolle);
  const anmeldung = schalterzeile({ name: 'login', checked: m ? Boolean(m.username) : true, onchange: () => stelleEin() }, 'Kann sich anmelden', 'Eigenes Konto für Handy oder PC');
  const schalter = anmeldung.querySelector('input');
  const namensfeld = feld('Name', { name: 'name', required: true, maxlength: 40, autocomplete: 'off', autofocus: !m, value: m?.name || '' });
  const geburtstag = mitLeeren(feld('Geburtsdatum', { name: 'birthDate', type: 'date', min: '1900-01-01', max: alsTag(new Date()), value: m?.birthDate || '' },
    'Kann leer bleiben. Sonst steht der Geburtstag mit Alter für alle im Kalender.'));
  const stelleEin = () => {
    zugang.hidden = !schalter.checked;
    benutzer.querySelector('input').required = schalter.checked;
    passwort.querySelector('input').required = schalter.checked && !m?.username;
    // Ausgeblendete Felder duerfen das Absenden nicht blockieren.
    for (const el of zugang.querySelectorAll('input')) el.disabled = !schalter.checked;
    rolle.hidden = kind.checked;
  };
  stelleEin();

  const d = dialog(m ? m.name : 'Familienmitglied hinzufügen', [
    formular([
      namensfeld,
      mitgliedFarbe(m?.color || frei, m?.id),
      geburtstag,
      h('div', { class: 'karte zugang' }, kindZeile),
      h('div', { class: 'karte zugang' }, anmeldung, zugang),
    ], senden(m ? 'Speichern' : 'Hinzufügen'),
    async (f) => {
      const daten = {
        name: f.name, color: f.color, birthDate: f.birthDate, role: f.kind ? 'child' : f.login && f.admin ? 'admin' : 'member',
        username: f.login ? f.username : '', password: f.login ? f.password : '',
      };
      await api(m ? 'PUT' : 'POST', m ? `members/${m.id}` : 'members', daten);
      d.close();
      await starte();
      melde(m ? 'Gespeichert.' : `${f.name} ist jetzt dabei.`);
    }),
    m && m.id !== zustand.me.id && h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
      if (!confirm(`${m.name} wirklich entfernen? Termine, die nur ${m.name} betreffen, werden mitgelöscht. Das lässt sich nicht rückgängig machen.`)) return;
      try { await api('DELETE', `members/${m.id}`); d.close(); await starte(); melde(`${m.name} wurde entfernt.`); }
      catch (err) { melde(err.message); }
    } }, `${m.name} entfernen`),
  ].filter(Boolean), undefined, 'h-mitglieder');
}
