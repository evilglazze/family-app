'use strict';
// Seite der Verwaltung. Fragt alle drei Sekunden den Stand ab und zeichnet nur bei Aenderungen neu.
const TAKT_MS = 3000;
const seite = document.getElementById('seite');
let daten = null;
let offen = null; // Kennung der Instanz im Dialog
let getrennt = false;
let ohneZugang = false;
// Der Browser merkt sich den Schluessel nur fuer genau diese Adresse samt Port.
const zugang = { lies: () => { try { return localStorage.getItem('zugang') || ''; } catch { return zugang.wert || ''; } }, setze(wert) { zugang.wert = wert; try { if (wert) localStorage.setItem('zugang', wert); else localStorage.removeItem('zugang'); } catch { /* gilt dann bis zum Neuladen */ } } };

function h(tag, attribute = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [name, wert] of Object.entries(attribute)) {
    if (wert === false || wert == null) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), wert);
    else el.setAttribute(name, wert === true ? '' : wert);
  }
  el.append(...kinder.flat(3).filter((k) => k != null && k !== false && k !== ''));
  return el;
}
async function api(methode, pfad, inhalt) {
  let r;
  try { r = await fetch(`/api/${pfad}`, { method: methode, headers: { 'X-Zugang': zugang.lies(), ...(methode !== 'GET' && { 'Content-Type': 'application/json' }) }, ...(methode !== 'GET' && { body: JSON.stringify(inhalt || {}) }) }); } catch { throw Object.assign(new Error('Die Verwaltung antwortet nicht.'), { getrennt: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Fehler ${r.status}`), { status: r.status });
  return j;
}
let beschaeftigt = 0;
const vergleiche = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
let meldeUhr;
function melde(text) {
  const el = document.getElementById('toast');
  clearTimeout(meldeUhr);
  el.textContent = text;
  el.hidden = false;
  // Ueber einem offenen Dialog waere es sonst verdeckt.
  if (el.showPopover) { el.popover = 'manual'; try { el.hidePopover(); } catch { /* war zu */ } el.showPopover(); }
  meldeUhr = setTimeout(() => { el.hidden = true; }, 6000);
}
const ansage = (text) => { document.getElementById('ansage').textContent = text; };
const zeit = (ms) => new Date(ms).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const groesse = (b) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1000))} KB` : b < 1e9 ? `${(b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : `${(b / 1e9).toLocaleString('de-DE', { maximumFractionDigits: 1 })} GB`);
const domain = (i) => new URL(i.url).hostname;

// Was die Zeile zeigt: [Art fuer die Farbe, Kurztext, Erklaerung]
function lage(i) {
  if (i.state === 'fehler') return ['fehler', 'Startet nicht', ''];
  if (i.state === 'getrennt') return ['fehler', 'Nicht verbunden', 'Der eigene Dienst dieser Instanz meldet sich nicht. Prüfe in der Aufgabenplanung, ob ihre Aufgabe läuft'];
  if (i.state === 'arbeit') return ['wartet', 'Wird bearbeitet …', 'Das kann eine Minute dauern'];
  if (i.state === 'defekt') return ['fehler', 'Daten nicht lesbar', 'Einzelheiten stehen im Protokoll'];
  if (i.state === 'wartet') return ['wartet', 'Einen Moment …', ''];
  if (i.state === 'gestoppt' || i.state === 'beendet') return ['gestoppt', 'Gestoppt', 'Für die Familie nicht erreichbar'];
  if (i.code) return ['einladung', 'Einladung offen', 'Noch hat niemand ein Konto angelegt'];
  if (i.state === 'gesperrt') return ['gesperrt', 'Läuft, gesperrt', !i.lock ? 'Öffnet sich, sobald jemand aus der Familie die App benutzt' : `Seit ${zeit(i.lock.since)}. ${i.lock.askedAt ? 'Familie ist benachrichtigt' : 'Öffnet sich, sobald jemand die App benutzt'}`];
  return ['laeuft', 'Läuft', ''];
}

// ---------- Bausteine ----------
function feld(name, attribute, hinweis) { return h('label', { class: 'feld' }, h('span', { class: 'name' }, name), h('input', attribute), hinweis && h('small', {}, hinweis)); }
function dialog(titel, inhalt, zu = 'Schließen') {
  const d = h('dialog', { 'aria-labelledby': 'titel', onclose: () => { d.remove(); if (!document.querySelector('dialog')) offen = null; } },
    h('header', { class: 'kopf' }, h('h2', { id: 'titel', tabindex: -1 }, titel), h('button', { class: 'knopf text', type: 'button', onclick: () => d.close() }, zu)), h('div', { class: 'stapel' }, inhalt));
  document.body.append(d);
  d.showModal();
  (d.querySelector('[autofocus]') || d.querySelector('h2')).focus();
  return d;
}
function formular(felder, text, absenden) {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const knopf = h('button', { class: 'knopf haupt', type: 'submit' }, text);
  return h('form', { onsubmit: async (e) => {
    e.preventDefault();
    knopf.disabled = true;
    fehler.textContent = '';
    try { await absenden(Object.fromEntries(new FormData(e.target))); } catch (err) { fehler.textContent = err.message; } finally { knopf.disabled = false; }
  } }, felder, h('div', { class: 'fuss' }, fehler, knopf));
}
function kopierKnopf(text, was) {
  const k = h('button', { class: 'knopf breit', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text()); k.textContent = 'Kopiert'; ansage('Kopiert'); } catch { k.textContent = 'Kopieren hat nicht geklappt'; }
    setTimeout(() => { k.textContent = was; }, 2000);
  } }, was);
  return k;
}
const werte = (liste) => h('dl', { class: 'werte' }, liste.map(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
const gruppeMitHilfe = (ziel, titel, ...inhalt) => h('section', { class: 'gruppe' }, h('div', { class: 'titelzeile' }, h('h2', {}, titel), hilfeZu(ziel, titel)), inhalt);
const gruppe = (titel, ...inhalt) => h('section', { class: 'gruppe' }, h('h2', {}, titel), inhalt);

// ---------- Anlegen und Aendern ----------
function angaben(i, vorschlag) {
  const hinweis = h('small', { role: 'status' }, i ? '' : 'Vorschlag, frei änderbar.');
  let nr = 0;
  const port = h('input', { name: 'port', inputmode: 'numeric', pattern: '[0-9]{4,5}', title: 'Vier oder fünf Ziffern', maxlength: 5, required: true, autocomplete: 'off', value: i?.port ?? vorschlag, oninput: async () => {
    const n = ++nr;
    hinweis.textContent = '';
    if (!/^\d{4,5}$/.test(port.value)) return;
    await new Promise((ok) => setTimeout(ok, 300));
    if (n !== nr) return;
    const r = await api('GET', `port?port=${port.value}${i ? `&id=${i.id}` : ''}`).catch(() => null);
    if (n === nr && r) hinweis.textContent = r.ok ? 'Dieser Port ist frei.' : r.reason;
  } });
  return [
    feld('Name', { name: 'name', required: true, maxlength: 40, autocomplete: 'off', autofocus: true, value: i?.name }, 'Zum Beispiel „Familie Müller“. Den Namen siehst nur du.'),
    h('div', { class: 'zwei' }, feld('Subdomain', { name: 'url', required: true, maxlength: 200, autocomplete: 'off', spellcheck: 'false', placeholder: 'mueller.example.de', value: i && domain(i) }, 'Unter dieser Adresse öffnet die Familie ihre App.'),
      h('label', { class: 'feld' }, h('span', { class: 'name' }, 'Port'), port, hinweis)),
  ];
}
async function anlegen() {
  const { suggestion } = await api('GET', 'port').catch(() => ({}));
  const d = dialog('Neue Instanz', formular([...angaben(null, suggestion), h('p', { class: 'leise' }, 'Alle Daten dieser Familie werden verschlüsselt gespeichert. Das erste Konto legt sie selbst an.')], 'Instanz anlegen', async (f) => {
    const { instance } = await api('POST', 'instanzen', f);
    d.close();
    await hole();
    zeigeInstanz(instance.id);
  }), 'Abbrechen');
}
function aendern(i) {
  const d = dialog('Angaben ändern', formular([...angaben(i), h('p', { class: 'leise' }, 'Ein neuer Port oder eine neue Subdomain startet die Instanz neu. Trage beides danach auch im Nginx Proxy Manager ein.')], 'Änderungen speichern', async (f) => {
    if (!i.code && f.url.replace(/^https?:\/\//, '').replace(/\/$/, '') !== domain(i) && !confirm('Mit einer neuen Subdomain müssen sich alle neu anmelden, Passkeys neu einrichten und die App neu auf den Home-Bildschirm legen. Trotzdem ändern?')) return;
    await api('PUT', `instanzen/${i.id}`, f);
    d.close();
    await hole();
  }), 'Abbrechen');
}

// ---------- Eine Instanz ----------
// Oeffentliche Anleitung mit Bildern. Sie kennt weder Link noch Code der Familie.
const ANLEITUNG = 'https://familyapp.pro/anleitung.html';
const einladung = (i) => `Hallo,

ich habe euch eine eigene Family App eingerichtet: Kalender, Aufgaben, Einkaufslisten und mehr für eure Familie.

1. Diesen Link in Safari (iPhone) oder Chrome (Android) öffnen und dein Konto anlegen:
${i.url}/#code=${i.code}

2. Danach zeigt die App einmal einen Notfallcode. Bitte ausdrucken oder aufschreiben und gut aufbewahren.

3. Die App auf den Home-Bildschirm legen. iPhone: „Teilen“, „Mehr anzeigen“, „Zum Home-Bildschirm“, „Hinzufügen“. Android: „⋮“, „Installieren und Verknüpfung erstellen“, „Installieren“. Dort noch einmal anmelden und unter „Ich“ die Benachrichtigungen einschalten.

4. Unter „Verwaltung“, „Mitglieder“ legst du die anderen an. Am Handy findest du „Verwaltung“ und „Ich“ unten unter „Mehr“.

Jeden Schritt mit Bildern zeigt diese Anleitung:
${ANLEITUNG}

Eure Daten liegen verschlüsselt auf meinem Server. In den gespeicherten Dateien und Backups kann ich nichts lesen. Geht alles verloren, also Passwörter, angemeldete Geräte und Notfallcode, kann ich euch deshalb auch nicht helfen.

Gib den Einladungslink aus Schritt 1 nur an die Person weiter, die eure Familie verwalten soll. Er gilt für das erste Konto.`;

// Fuehrt etwas Laengeres aus. Die Schaltflaeche zeigt, dass es laeuft, Fehler stehen darunter.
function auftrag(text, laeuft, arbeit, { klasse = 'knopf', frage } = {}) {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const knopf = h('button', { class: klasse, type: 'button', onclick: async () => {
    if (frage && !confirm(frage)) return;
    knopf.disabled = true; knopf.textContent = laeuft; fehler.textContent = ''; beschaeftigt++;
    try { await arbeit(); } catch (err) { fehler.textContent = err.message; } finally { beschaeftigt--; knopf.disabled = false; knopf.textContent = text; }
    if (!fehler.textContent) await hole();
  } }, text);
  return h('div', { class: 'auftrag' }, knopf, fehler);
}
const steuerung = (i, was, text, frage) => h('button', { class: 'knopf', type: 'button', disabled: ['wartet', 'arbeit'].includes(i.state), onclick: async (e) => {
  if (frage && !confirm(frage)) return;
  e.target.disabled = true;
  try { await api('POST', `instanzen/${i.id}/${was}`); } catch (err) { alert(err.message); }
  await hole();
} }, text);

const helferDa = () => Boolean(daten.helper?.ready);
const kannKonto = (i) => helferDa() && vergleiche(i.version, '0.47.0') >= 0;
// Mit Helfer gibt es die Einladung erst, wenn die Instanz ihr eigenes Konto hat.
const ohneKonto = (i) => kannKonto(i) && !i.account;
function gesperrtGruppe(i) {
  const { lock } = i;
  const geraete = (n) => (n === 1 ? 'ein Gerät' : `${n} Geräte`);
  return gruppeMitHilfe('gesperrt', 'Gesperrt nach Neustart', h('p', { class: 'leise' }, 'Die Daten sind verschlüsselt, den Schlüssel hat nur die Familie. Es genügt, wenn jemand die App einmal öffnet.'),
    lock.devices ? h('p', {}, lock.askedAt ? `Am ${zeit(lock.askedAt)} ging eine Nachricht an ${geraete(lock.reached)}.` : 'Die Familie bekommt von selbst eine Nachricht, zwischen 8 und 21 Uhr und frühestens 5 Minuten nach dem Neustart.')
      : h('p', { class: 'meldung warnung' }, 'Kein Gerät dieser Familie hat Benachrichtigungen eingeschaltet. Bitte schreib ihr, dass sie die App einmal öffnen soll.'),
    lock.devices > 0 && auftrag('Familie benachrichtigen', 'Wird verschickt …', async () => { const r = await api('POST', `instanzen/${i.id}/wecken`); melde(`Die Nachricht ging an ${geraete(r.reached)}.`); }, { frage: `Jetzt eine Nachricht an alle Geräte von „${i.name}“ schicken, auch an die der Kinder?` }));
}
async function stelleUm(i, on) {
  await api('POST', `instanzen/${i.id}/konto`, { on });
  melde(on ? `„${i.name}“ hat jetzt ihr eigenes Konto.` : `„${i.name}“ läuft wieder unter dem gemeinsamen Konto.`);
}
function inhaltVon(i) {
  const [art, kurz, lang] = lage(i);
  if (i.state === 'arbeit') return [h('div', {}, h('p', { class: 'zustand', 'data-art': art }, kurz), h('small', {}, 'Die Instanz wird auf ihr eigenes Konto oder zurück umgestellt. Das dauert etwa eine Minute, du kannst das Fenster schließen.'))];
  const steht = ['gestoppt', 'beendet'].includes(i.state);
  const adressen = daten.addresses;
  const text = i.code && !ohneKonto(i) && h('textarea', { class: 'einladung', 'aria-label': 'Einladung', spellcheck: 'false' });
  if (text) text.value = einladung(i);
  return [
    h('div', {}, h('p', { class: 'zustand', 'data-art': art }, kurz), lang && h('small', {}, lang)),
    i.state === 'fehler' && h('p', { class: 'meldung fehler' }, i.error?.replace('[FEHLER] ', '') || 'Einzelheiten stehen im Protokoll.'),
    h('div', { class: 'reihe' }, steht ? steuerung(i, 'start', 'Starten') : [steuerung(i, 'neustart', 'Neu starten'), steuerung(i, 'stopp', 'Stoppen', i.code ? null : 'Die Familie kommt dann nicht mehr in ihre App und bekommt keine Erinnerungen. Stoppen?')]),
    i.state === 'gesperrt' && i.lock && gesperrtGruppe(i),
    gruppeMitHilfe('proxy', 'Eintrag im Nginx Proxy Manager', h('div', { class: 'karte stapel' }, werte([['Domain Names', domain(i)], ['Scheme', 'http'], ['Forward Hostname / IP', adressen.length ? adressen.join(' oder ') : 'IP dieses Rechners'], ['Forward Port', String(i.port)], ['Websockets Support', 'an'], ['Cache Assets', 'aus'], ['SSL', 'Let’s-Encrypt-Zertifikat, Force SSL an']]),
      h('p', { class: 'leise' }, `Die Subdomain muss im DNS auf deinen Anschluss zeigen. ${daten.helper?.firewall ? 'Die Firewall dieses Rechners lässt den Proxy schon durch.' : `Die Firewall dieses Rechners muss Port ${i.port} für den Proxy erlauben.`}`))),
    h('div', {}, auftrag('Subdomain prüfen', 'Wird geprüft …', async () => {
      const r = await api('POST', `instanzen/${i.id}/subdomain`);
      if (!r.ok) throw new Error(r.reason);
      melde(`${domain(i)} landet bei dieser Instanz.`);
    })),
    (i.updateTo || i.back) && gruppeMitHilfe('updates', 'Version', h('p', {}, `Diese Instanz hat Version ${i.version}.`),
      i.updateTo && auftrag(`Auf ${i.updateTo} aktualisieren`, 'Wird aktualisiert …', async () => { await api('POST', `instanzen/${i.id}/update`); melde(`„${i.name}“ hat jetzt Version ${i.updateTo}.`); }, { klasse: 'knopf haupt' }),
      i.back && h('p', { class: 'leise' }, `Vor dem Update am ${zeit(i.back.at)} wurde der Stand gesichert. Er bleibt 14 Tage.`),
      i.back && auftrag(`Zurück auf ${i.back.version}`, 'Wird zurückgesetzt …', () => api('POST', `instanzen/${i.id}/zurueck`), { klasse: 'knopf gefahr', frage: `„${i.name}“ auf Version ${i.back.version} zurücksetzen? Alles, was seit ${zeit(i.back.at)} eingetragen wurde, geht verloren.` })),
    i.code && ohneKonto(i) && gruppe('Einladung', h('p', { class: 'leise' }, 'Sie steht hier, sobald die Instanz ihr eigenes Windows-Konto hat.')),
    text && gruppe('Einladung', h('p', { class: 'leise' }, 'Du kannst den Text vor dem Kopieren anpassen. Verschicke ihn erst, wenn die Subdomain erreichbar ist.'), text, kopierKnopf(() => text.value, 'Einladung kopieren')),
    !i.code && gruppeMitHilfe('passwort', 'Hilfe bei der Anmeldung', h('p', { class: 'leise' }, 'Nach 20 falschen Passwörtern in 24 Stunden ist ein Konto gesperrt, bis die Versuche verfallen. Hier hebst du alle Sperren dieser Instanz auf.'),
      h('div', { class: 'reihe hilfe' }, auftrag('Anmeldesperren aufheben', 'Wird aufgehoben …', async () => { await api('POST', `instanzen/${i.id}/entsperren`); melde(`Bei „${i.name}“ ist die Anmeldung mit Passwort wieder frei.`); }),
        h('button', { class: 'knopf', type: 'button', onclick: () => passwortHilfe(i) }, 'Passwort vergessen?'))),
    kannKonto(i) && gruppeMitHilfe('konto', 'Eigenes Windows-Konto', h('p', { class: 'leise' }, i.account ? 'Diese Instanz läuft unter ihrem eigenen Konto. Bricht jemand in sie ein, kommt er damit nicht an die Daten der anderen.' : 'Mit eigenem Konto kommt eine Instanz auch dann nicht an die Daten der anderen, wenn jemand in sie einbricht. Sie ist beim Einrichten etwa eine Minute nicht erreichbar.'),
      i.accountError && h('p', { class: 'meldung fehler' }, `Das hat zuletzt nicht geklappt: ${i.accountError} ${i.account ? '' : 'Die Instanz läuft wie vorher.'}`),
      i.account ? auftrag('Eigenes Konto entfernen', 'Wird umgestellt …', () => stelleUm(i, false), { frage: `„${i.name}“ wieder zusammen mit den anderen unter einem gemeinsamen Konto betreiben? ${i.encrypted ? 'Danach öffnet sie das erste angemeldete Gerät der Familie.' : ''}` })
        : auftrag('Eigenes Konto einrichten', 'Wird eingerichtet …', () => stelleUm(i, true), { klasse: 'knopf haupt', frage: i.encrypted && !i.code ? `„${i.name}“ jetzt umstellen? Danach öffnet sie das erste angemeldete Gerät der Familie.` : null })),
    gruppe('Angaben', h('div', { class: 'karte' }, werte([['Adresse', h('a', { href: i.url, target: '_blank', rel: 'noreferrer' }, domain(i))], ['Port', String(i.port)], ['Version', i.version || 'läuft nicht'], ['Speicherplatz', i.size == null ? 'wird berechnet' : groesse(i.size)], ['Letztes Backup', i.backupAt ? zeit(i.backupAt) : 'noch keins'],
      ['Angelegt', zeit(i.createdAt)], ['Erstes Konto', i.setUpAt ? zeit(i.setUpAt) : 'noch keins'], ['Ordner', `instanzen/${i.id}`], ['Verschlüsselt', i.encrypted ? 'ja' : 'nein'], ['Eigenes Konto', i.account ? 'ja' : 'nein'], ['Auf eigenen Ordner beschränkt', i.confined == null ? 'läuft nicht' : i.confined ? 'ja' : 'nein'], ['Nur über den Proxy erreichbar', daten.proxyOnly && vergleiche(i.version, '0.46.0') >= 0 ? (daten.helper?.firewall ? 'ja, auch in der Firewall' : 'ja') : 'nein']])),
    h('div', { class: 'reihe' }, h('button', { class: 'knopf', type: 'button', onclick: () => aendern(i) }, 'Angaben ändern'), h('button', { class: 'knopf', type: 'button', onclick: () => protokoll(i) }, 'Protokoll ansehen'))),
    !i.code && h('button', { class: 'knopf gefahr breit', type: 'button', onclick: () => loeschen(i) }, 'Instanz löschen'),
    i.code && h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
      if (!confirm(`„${i.name}“ entfernen? Der Einladungslink geht dann nicht mehr. Daten gibt es dort noch keine.`)) return;
      try { await api('DELETE', `instanzen/${i.id}`); document.querySelector('dialog')?.close(); } catch (err) { alert(err.message); }
      await hole();
    } }, 'Instanz entfernen'),
  ].filter(Boolean);
}
const passwortText = (i) => (i.encrypted ? `So kommst du wieder in eure Family App (${i.url}):

1. Hast du einen Passkey eingerichtet? Dann tippe auf „Mit Passkey anmelden“.

2. Sonst bitte jemanden, der eure Familie verwaltet: „Verwaltung“ (am Handy unter „Mehr“), „Mitglieder“, deinen Namen antippen und ein neues Passwort festlegen.

3. Kommt niemand mehr hinein, der verwaltet, hilft der Notfallcode von der Einrichtung. Auf der Anmeldeseite auf „Mit Notfallcode anmelden“ tippen und ein neues Passwort festlegen.

Bitte melde kein Gerät ab, das noch angemeldet ist. Es kann eure Daten öffnen.` : '');
function passwortHilfe(i) {
  if (!i.encrypted) {
    return void dialog('Passwort vergessen', [h('p', {}, 'Am einfachsten vergibt ein anderer Verwalter in der App ein neues: „Verwaltung“, „Mitglieder“, Name antippen.'), h('p', {}, 'Geht das nicht, öffne auf diesem Rechner im App-Ordner eine Eingabeaufforderung und gib ein:'), h('pre', { class: 'protokoll' }, 'node server/start.js --passwort BENUTZERNAME'),
      h('p', { class: 'leise' }, 'Die Instanz muss dafür nicht gestoppt werden. War das Konto gesperrt, tippe danach auf „Anmeldesperren aufheben“.')]);
  }
  const text = h('textarea', { class: 'einladung', 'aria-label': 'Hilfe zum Weitergeben', spellcheck: 'false' });
  text.value = passwortText(i);
  dialog('Passwort vergessen', [h('p', {}, 'Du kannst hier kein Passwort zurücksetzen. Sonst könntest du dich anmelden und die Daten dieser Familie lesen. Sie kann sich aber selbst helfen:'), text, kopierKnopf(() => text.value, 'Hilfe kopieren'),
    h('p', { class: 'meldung warnung' }, 'Sind alle Passwörter, der Notfallcode und alle angemeldeten Geräte weg, kommt niemand mehr an die Daten.')]);
}
function loeschen(i) {
  const d = dialog('Instanz löschen', formular([
    h('p', { class: 'meldung warnung' }, h('b', {}, 'Die Familie kommt danach nicht mehr in ihre App.'), ` ${i.own ? 'Das ist deine eigene App. ' : ''}30 Tage lang kannst du sie hier zurückholen, dann werden Daten und Backups endgültig gelöscht.`),
    !i.own && h('p', { class: 'leise' }, 'Auf dem NAS verschwinden ihre Backups mit der ersten Kopie nach dem endgültigen Löschen.'),
    feld(`Zum Bestätigen „${i.name}“ eingeben`, { name: 'name', required: true, autocomplete: 'off', autofocus: true })].filter(Boolean), 'Instanz löschen', async (f) => {
    await api('POST', `instanzen/${i.id}/loeschen`, f);
    document.querySelectorAll('dialog').forEach((x) => x.close());
    await hole();
  }), 'Abbrechen');
  d.querySelector('[type=submit]').classList.replace('haupt', 'alarm');
}
function zeigeInstanz(id) {
  const i = daten.instances.find((x) => x.id === id);
  if (!i) return;
  const d = dialog(i.name, inhaltVon(i));
  d.classList.add('instanzdialog');
  offen = id;
  d.dataset.stand = JSON.stringify(i);
}
async function protokoll(i) {
  const block = h('pre', { class: 'protokoll', tabindex: 0 }, 'Wird geladen …');
  dialog(`Protokoll: ${i.name}`, [h('p', { class: 'leise' }, 'Technische Meldungen, die neuesten unten. Zeiten in UTC. Inhalte der Familie stehen hier nicht.'), block]);
  try { block.textContent = (await api('GET', `instanzen/${i.id}/protokoll`)).lines.join('\n') || 'Noch keine Meldungen.'; } catch (err) { block.textContent = err.message; }
  block.scrollTop = block.scrollHeight;
}

// ---------- Hinweise und seltene Aufgaben ----------
const hinweis = (titel, text, ...mehr) => h('section', { class: 'karte hinweiskarte' }, h('div', {}, h('h2', {}, titel), h('p', { class: 'leise' }, text)), mehr);
function proxyAdresse() {
  const eingabe = h('input', { name: 'proxy', autocomplete: 'off', spellcheck: 'false', maxlength: 200, placeholder: '192.168.0.10', value: daten.proxy });
  const d = dialog('Adresse des Nginx Proxy Managers', [
    h('div', { class: 'titelzeile' }, h('b', {}, 'Wozu das gut ist'), hilfeZu('firewall', 'Proxy und Firewall')),
    h('p', {}, 'Alle Instanzen glauben dann nur noch ihm, von welcher Adresse ein Besucher kommt. Sonst könnte ein Gerät in deinem Heimnetz die Bremse gegen Passwortraten umgehen.'),
    auftrag('Adresse ermitteln', 'Subdomain wird aufgerufen …', async () => { eingabe.value = (await api('POST', 'proxy/finden')).proxy; }),
    formular([h('label', { class: 'feld' }, h('span', { class: 'name' }, 'IP-Adresse'), eingabe, h('small', {}, 'Ändert sie sich später, trage sie hier neu ein. Leer gilt wieder jedes Gerät im Heimnetz als Proxy.')),
      h('label', { class: 'schalterzeile' }, h('span', {}, 'Nur über den Proxy erreichbar', h('small', {}, 'Gilt sofort für alle Instanzen ab Version 0.46.0, auch für neue und geänderte Ports. Über die IP-Adresse dieses Rechners öffnet sich die App dann nur noch hier.')), h('input', { type: 'checkbox', role: 'switch', class: 'schieber', name: 'only', checked: daten.proxyOnly || !daten.proxy }))], 'Speichern', async (f) => {
      const wunsch = { proxy: f.proxy, only: f.only === 'on' };
      let r = await api('PUT', 'proxy', wunsch);
      if (r.unsure) {
        if (!confirm(`Ob dein Proxy wirklich die Adresse ${f.proxy} hat, ließ sich gerade nicht prüfen. Stimmt sie nicht, kommt keine Familie mehr in ihre App, bis du sie hier änderst. Trotzdem speichern?`)) return;
        r = await api('PUT', 'proxy', { ...wunsch, force: true });
      }
      d.close();
      melde(!r.proxy ? 'Die Adresse ist entfernt.' : r.proxyOnly ? `Alle Instanzen nehmen nur noch Anfragen von ${r.proxy} an.` : `Nur noch ${r.proxy} gilt als Proxy.`);
      await hole();
    })], 'Abbrechen');
}
async function alleAktualisieren() {
  const dran = daten.instances.filter((i) => i.updateTo);
  // Nacheinander. Klappt eine nicht, bleiben die uebrigen auf der bisherigen Version.
  for (const [n, i] of dran.entries()) { ansage(`${n + 1} von ${dran.length}: ${i.name}`); try { await api('POST', `instanzen/${i.id}/update`); } catch (err) { return alert(`${err.message} Die übrigen Instanzen bleiben auf ihrer Version.`); } }
  melde(`${dran.length === 1 ? 'Eine Instanz' : `${dran.length} Instanzen`} aktualisiert.`);
}
// ---------- Helfer und NAS ----------
function helferHinweise() {
  const { helper } = daten;
  if (!helper) return [];
  const fehlt = daten.instances.filter(ohneKonto);
  const SKRIPT = 'Starte dafür auf diesem Rechner im App-Ordner „helfer-einrichten-windows.cmd“. Windows fragt einmal nach Administratorrechten.';
  return [
    !helper.ready && helper.script && hinweis(helper.outdated ? 'Der Helfer braucht eine neue Fassung' : 'Helfer einrichten', helper.outdated ? `Konten, Firewall und NAS lassen sich hier erst danach wieder ändern. Was eingerichtet ist, läuft weiter. ${SKRIPT}` : `Danach gibst du hier jeder Instanz ihr eigenes Windows-Konto, die Firewall passt sich selbst an und die Kopie auf das NAS richtest du auf dieser Seite ein. ${SKRIPT}`, hilfeZu('teile', 'Helfer')),
    fehlt.length > 0 && hinweis(fehlt.length === 1 ? `„${fehlt[0].name}“ hat noch kein eigenes Konto` : `${fehlt.length} Instanzen haben noch kein eigenes Konto`, 'Mit eigenem Windows-Konto kommt eine Instanz auch dann nicht an die Daten der anderen, wenn jemand in sie einbricht. Instanz antippen, dann „Eigenes Konto einrichten“.'),
    helper.firewallError && h('div', { class: 'meldung fehler' }, h('p', {}, `Firewall: ${helper.firewallError}`), auftrag('Regel noch einmal setzen', 'Wird geprüft …', () => api('POST', 'firewall'))),
    daten.nas?.error && h('p', { class: 'meldung fehler' }, `Kopie auf dem NAS: ${daten.nas.error}`),
    daten.nas?.target && !daten.nas.error && daten.nas.last?.error && h('p', { class: 'meldung fehler' }, `Kopie auf dem NAS: ${daten.nas.last.error}`),
  ];
}
// Lesen kann das Passwort danach nur der Helfer, die Verwaltung reicht es weiter.
async function verschliesse(passwort) {
  const klar = new TextEncoder().encode(passwort);
  if (klar.length > 200) throw new Error('Das Passwort ist zu lang.');
  const schluessel = await crypto.subtle.importKey('jwk', { kty: 'RSA', alg: 'RSA-OAEP', ext: true, ...daten.helper.key }, { name: 'RSA-OAEP', hash: 'SHA-1' }, false, ['encrypt']);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.encrypt('RSA-OAEP', schluessel, klar))));
}
function nasInhalt() {
  const n = daten.nas;
  const BUSY = { probe: 'Die Probekopie läuft. Das kann einige Minuten dauern, du kannst das Fenster schließen.', kopie: 'Die Kopie läuft. Das kann einige Minuten dauern, du kannst das Fenster schließen.', entfernen: 'Wird entfernt …' };
  const passwort = h('input', { name: 'password', type: 'password', autocomplete: 'off', maxlength: 200, required: !n.target });
  return [
    n.target ? h('div', { class: 'karte' }, werte([['Ordner', n.target.folder], ['Benutzer', n.target.user], ['Letzte Kopie', n.last?.okAt ? zeit(n.last.okAt) : 'noch keine'], ['Backups auf dem NAS', n.last?.count ? String(n.last.count) : 'noch keine'], ['Nächste Kopie', 'jede Nacht um 3:30 Uhr']]))
      : h('p', {}, 'Jede Nacht um 3:30 Uhr werden die Backups aller Instanzen zusätzlich auf dein NAS kopiert. Lege dort vorher einen eigenen Ordner und einen eigenen Benutzer an, der nur in diesen Ordner darf.'),
    n.busy && h('p', { class: 'meldung warnung', role: 'status' }, BUSY[n.busy]),
    n.error && h('p', { class: 'meldung fehler' }, n.error),
    !n.error && n.last?.error && h('p', { class: 'meldung fehler' }, `${n.last.error}${n.last.details ? ` Einzelheiten: ${n.last.details}` : ''}`),
    n.target && !n.busy && auftrag('Jetzt kopieren', 'Wird gestartet …', () => api('POST', 'nas/jetzt'), { klasse: 'knopf breit' }),
    !n.busy && gruppeMitHilfe('nas', n.target ? 'Zugang ändern' : 'Zugang', formular([
      feld('Ordner auf dem NAS', { name: 'folder', required: true, autocomplete: 'off', spellcheck: 'false', maxlength: 200, placeholder: '\\\\192.168.0.10\\family-app-backup', value: n.target?.folder }, 'Adresse und Name des Ordners, ohne Unterordner.'),
      feld('Benutzer auf dem NAS', { name: 'user', required: true, autocomplete: 'off', spellcheck: 'false', maxlength: 100, value: n.target?.user }),
      h('label', { class: 'feld' }, h('span', { class: 'name' }, 'Passwort'), passwort, h('small', {}, n.target ? 'Leer bleibt das bisherige. Für ein anderes NAS oder einen anderen Benutzer brauchst du es neu.' : 'Dein Browser verschlüsselt es sofort. Lesen kann es nur der Helfer.'))], 'Speichern und Probekopie starten', async (f) => {
      await api('POST', 'nas', { folder: f.folder, user: f.user, ...(f.password ? { secret: await verschliesse(f.password) } : { keep: true }) });
      await hole();
    })),
    n.target && !n.busy && auftrag('Kopie auf das NAS abschalten', 'Wird entfernt …', () => api('POST', 'nas/entfernen'), { klasse: 'knopf gefahr breit', frage: 'Die nächtliche Kopie abschalten und den Zugang löschen? Backups, die schon auf dem NAS liegen, bleiben dort.' }),
  ].filter(Boolean);
}
function nasDialog() {
  const d = dialog('Kopie auf dem NAS', nasInhalt());
  d.classList.add('nasdialog');
  d.dataset.stand = JSON.stringify(daten.nas);
}
function hinweise() {
  const offeneUpdates = daten.instances.filter((i) => i.updateTo);
  const datei = daten.updates.at(-1);
  // Liegt dieselbe Version schon im Ordner, muss sie nicht noch einmal geladen werden.
  const neu = daten.search.available && !(datei && vergleiche(datei.version, daten.search.available) >= 0) ? daten.search.available : null;
  const alt = daten.version !== daten.newest && vergleiche(daten.newest, daten.version) > 0;
  return [
    daten.autostart === 'aus' && hinweis('Startet noch nicht mit Windows', 'Einmal einrichten genügt, auch für spätere Instanzen. Windows fragt nach Administratorrechten. Die Verwaltung startet dabei neu, eingerichtete Instanzen öffnet danach das erste Gerät der Familie.',
      auftrag('Autostart einrichten', 'Fenster ist offen …', () => api('POST', 'autostart'))),
    daten.serviceError && h('p', { class: 'meldung fehler' }, `Version ${daten.serviceError} der Verwaltung startet hier nicht, es läuft weiter die vorige.`),
    neu && hinweis(`Version ${neu} ist verfügbar`, 'Nach dem Laden wird sie geprüft und startet kurz mit leeren Daten. Die Instanzen laufen so lange unverändert weiter.',
      auftrag('Herunterladen und prüfen', 'Wird geladen und geprüft …', () => api('POST', 'updates/laden')), h('a', { class: 'knopf text', href: daten.search.notes, target: '_blank', rel: 'noopener noreferrer' }, 'Neuerungen auf GitHub ansehen')),
    datei && hinweis(`Version ${datei.version} liegt bereit`, 'Beim Prüfen startet sie kurz mit leeren Daten. Die Instanzen laufen so lange unverändert weiter.', auftrag('Version prüfen', 'Wird geprüft …', () => api('POST', 'updates', { file: datei.file }))),
    offeneUpdates.length > 0 && hinweis(`Version ${daten.newest} ist geprüft`, `${offeneUpdates.length === 1 ? 'Eine Instanz hat' : `${offeneUpdates.length} Instanzen haben`} noch eine ältere. Probiere sie zuerst an einer aus: Instanz antippen, dann „Auf ${daten.newest} aktualisieren“. Vorher wird jeweils gesichert.`,
      auftrag('Alle aktualisieren', 'Wird aktualisiert …', alleAktualisieren)),
    alt && !offeneUpdates.length && hinweis('Verwaltung aktualisieren', `Diese Seite läuft noch mit ${daten.version}. ${daten.instances.every((i) => i.account) ? 'Die Instanzen laufen dabei weiter.' : 'Instanzen ohne eigenes Konto starten dabei kurz neu, bleiben aber geöffnet.'}`, auftrag(`Verwaltung auf ${daten.newest} aktualisieren`, 'Startet neu …', async () => { await api('POST', 'dienst/update'); await new Promise((ok) => setTimeout(ok, 4000)); location.reload(); })),
    daten.proxy && !daten.proxyOnly && hinweis('Instanzen sind im Heimnetz direkt erreichbar', 'Jedes Gerät in deinem Netz kann die Ports am Proxy vorbei aufrufen. Lass nur noch den Proxy zu.', h('button', { class: 'knopf', type: 'button', onclick: proxyAdresse }, 'Zugriff einschränken')),
    ...helferHinweise(),
    !daten.proxy && daten.instances.some((i) => !i.code) && hinweis('Adresse des Proxys fehlt noch', 'Trage einmal die IP-Adresse des Nginx Proxy Managers ein. Das macht die Bremse gegen Passwortraten zuverlässiger.', h('button', { class: 'knopf', type: 'button', onclick: proxyAdresse }, 'Adresse eintragen')),
    daten.ownPort && hinweis('Deine eigene Family App', `Sie läuft auf Port ${daten.ownPort} noch getrennt. Du kannst sie in die Verwaltung übernehmen.`, h('button', { class: 'knopf', type: 'button', onclick: uebernehmen }, 'Übernehmen')),
  ];
}
function uebernehmen() {
  const d = dialog('Eigene App übernehmen', formular([
    h('p', {}, 'Deine App wird angehalten, samt Backups kopiert und hier wieder gestartet. Das dauert meist unter einer Minute. Port, Subdomain, Anmeldungen und Passkeys bleiben.'),
    h('ul', { class: 'punkte' }, h('li', {}, 'Sie wird dabei nicht verschlüsselt.'), h('li', {}, 'Klappt etwas nicht, läuft sie weiter wie bisher.'), h('li', {}, 'Der alte Ordner bleibt als Sicherung liegen.'), h('li', {}, 'Kopierst du Backups auf ein NAS, öffne danach einmal „Kopie auf dem NAS“ und speichere die Angaben neu. Das Passwort kannst du leer lassen.')),
    feld('Name in der Verwaltung', { name: 'name', required: true, maxlength: 40, autocomplete: 'off', value: 'Meine Familie' })], 'Anhalten und übernehmen', async (f) => {
    beschaeftigt++;
    try { await api('POST', 'uebernahme', f); } finally { beschaeftigt--; }
    d.close();
    melde('Deine App läuft jetzt in der Verwaltung.');
    await hole();
  }), 'Abbrechen');
}
function umziehen() {
  const d = dialog('Auf einen anderen Rechner umziehen', [
    h('div', { class: 'titelzeile' }, h('b', {}, 'Ablauf'), hilfeZu('umzug', 'Umzug')),
    h('ol', {}, ['Hier „Alles anhalten und Umzug vorbereiten“ antippen. Ab dann sind alle Instanzen nicht erreichbar.', 'Den ganzen App-Ordner auf den neuen Rechner kopieren. Dort Node.js installieren.', 'Dort die Verwaltung starten. Sie vergleicht jede Datei und startet erst, wenn alles vollständig ist.', 'Im Nginx Proxy Manager die IP bei jeder Subdomain ändern, danach hier je Instanz „Subdomain prüfen“.', 'Auf dem neuen Rechner Autostart, Helfer, eigene Konten und NAS-Kopie einrichten.'].map((x) => h('li', {}, x))),
    h('p', { class: 'leise' }, 'Subdomains und Anmeldungen bleiben. Gestartet wird immer nur auf einem der beiden Rechner. Du kannst hier jederzeit abbrechen und weitermachen.'),
    daten.ownPort && h('p', { class: 'meldung warnung' }, 'Deine eigene App gehört noch nicht zur Verwaltung. Übernimm sie zuerst, sonst wird sie nicht mit geprüft.'),
    auftrag('Alles anhalten und Umzug vorbereiten', 'Prüfsummen werden erstellt …', async () => { await api('POST', 'umzug'); d.close(); }, { klasse: 'knopf haupt breit' })].filter(Boolean));
}
function einlesen() {
  const inhalt = h('div', { class: 'stapel' });
  dialog('Aus der NAS-Kopie wiederherstellen', inhalt);
  inhalt.append(h('p', {}, 'Für den Fall, dass der alte Rechner ausgefallen ist. Kopiere den Ordner vom NAS zuerst auf diesen Rechner. Jede Instanz bekommt den Stand ihres letzten Backups.'),
    h('p', { class: 'leise' }, 'Was es hier schon gibt, wird nicht angefasst. Verschlüsselte Instanzen öffnet das erste Gerät der Familie, das beim Backup schon angemeldet war.'),
    formular([feld('Ordner', { name: 'path', required: true, autocomplete: 'off', placeholder: 'D:\\nas-kopie', autofocus: true }, 'Darin liegt der Ordner „instanzen“.')], 'Instanzen wiederherstellen', async (f) => {
      const { report } = await api('POST', 'einlesen', f);
      inhalt.replaceChildren(h('ul', { class: 'punkte' }, report.map((r) => h('li', {}, h('b', {}, r.name), r.ok ? ` wiederhergestellt, ${r.text}` : `: ${r.text}`))), h('p', { class: 'leise' }, 'Läuft der alte Rechner doch noch, dürfen die Instanzen dort nicht mehr starten.'));
      await hole();
    }));
}
function updates() {
  const { search } = daten;
  const text = search.error ? `Die letzte Suche hat nicht geklappt. ${search.error}` : !search.at ? 'Bisher wurde noch nicht gesucht.' : `Zuletzt gesucht: ${zeit(search.at)}. ${search.available ? `Version ${search.available} ist verfügbar.` : 'Es gibt nichts Neues.'}`;
  return gruppeMitHilfe('updates', 'Updates', h('p', { class: 'leise' }, text),
    auftrag('Jetzt nach Updates suchen', 'Wird gesucht …', async () => { const r = await api('POST', 'updates/suche'); melde(r.available ? `Version ${r.available} ist verfügbar.` : 'Es gibt keine neuere Version.'); }),
    h('label', { class: 'schalterzeile' }, h('span', {}, 'Jeden Tag von selbst suchen', h('small', {}, 'Fragt bei GitHub nach. Übertragen wird dabei nur die Internetadresse dieses Rechners. Eingespielt wird nie etwas von selbst.')),
      h('input', { type: 'checkbox', role: 'switch', class: 'schieber', id: 'autosuche', checked: search.auto, onchange: async (e) => { try { await api('PUT', 'updates/suche', { auto: e.target.checked }); } catch (err) { alert(err.message); } await hole(); } })));
}
function geloeschte() {
  return daten.deleted.length > 0 && gruppeMitHilfe('loeschen', 'Gelöscht', h('ul', { class: 'instanzen' }, daten.deleted.map((g) => h('li', { class: 'geloescht' }, h('span', {}, h('b', {}, g.name), h('small', {}, `Wird am ${zeit(g.until).slice(0, 10)} endgültig gelöscht`)),
    auftrag('Zurückholen', 'Wird geholt …', async () => { const r = await api('POST', `instanzen/${g.id}/zurueckholen`); melde(r.newPort ? `Zurück, aber mit neuem Port ${r.newPort}. Ändere ihn auch im Proxy.` : `„${g.name}“ ist wieder da.`); }),
    auftrag('Jetzt endgültig löschen', 'Wird gelöscht …', () => api('POST', `instanzen/${g.id}/endgueltig`), { klasse: 'knopf gefahr', frage: `Alle Daten und Backups von „${g.name}“ auf diesem Rechner endgültig löschen? Das lässt sich nicht rückgängig machen.` })))));
}
// Waehrend eines Umzugs zeigt die Seite nur noch diese Entscheidung.
function umzugSeite() {
  const m = daten.move;
  if (!m.ready) return [h('h1', {}, 'Umzug wird vorbereitet'), h('p', { class: 'leise' }, 'Alle Instanzen werden angehalten und jede Datei bekommt eine Prüfsumme.')];
  return [h('div', {}, h('h1', {}, 'Umzug vorbereitet'), h('p', { class: 'leise' }, `Am ${zeit(m.at)} auf „${m.host}“. ${daten.instances.length === 1 ? 'Eine Instanz ist' : `${daten.instances.length} Instanzen sind`} angehalten.`)),
    h('section', { class: 'karte stapel' }, h('h2', {}, 'Das hier ist der neue Rechner'), h('p', {}, 'Die Verwaltung vergleicht jede Datei mit dem alten Rechner und startet dann alle Instanzen.'), auftrag('Prüfen und hier starten', 'Dateien werden verglichen …', async () => {
      const r = await api('POST', 'umzug/abschliessen');
      if (r.ports) throw new Error(`Diese Ports sind hier belegt: ${r.ports.join(', ')}. Es wurde nichts gestartet.`);
      if (!r.ok) throw new Error(`${r.wrong} ${r.wrong === 1 ? 'Datei fehlt oder ist' : 'Dateien fehlen oder sind'} anders, zum Beispiel ${r.examples[0]}. Kopiere den Ordner noch einmal. Es wurde nichts gestartet.`);
      melde(`Alle ${r.files} Dateien stimmen. Prüfe jetzt je Instanz die Subdomain.`);
    }, { klasse: 'knopf haupt', frage: 'Ist das wirklich der neue Rechner? Auf dem alten dürfen die Instanzen danach nicht mehr starten.' })),
    h('section', { class: 'karte stapel' }, h('h2', {}, 'Das hier ist der alte Rechner'), h('p', {}, 'Lass alles angehalten, solange du kopierst und wenn der Umzug geklappt hat. Nur wenn du doch nicht umziehst, geht es hier weiter.'),
      auftrag('Umzug abbrechen und hier weitermachen', 'Wird gestartet …', () => api('POST', 'umzug/abbrechen'), { klasse: 'knopf gefahr', frage: 'Hier wieder alles starten? Das darfst du nur, wenn die Instanzen auf keinem anderen Rechner laufen.' }))];
}

// Steht statt der Uebersicht da, solange der Schluessel fehlt oder nicht mehr gilt.
function zugangSeite() {
  return [h('div', {}, h('h1', {}, 'Verwaltung öffnen'), h('p', { class: 'leise' }, 'Dieser Browser hat noch keinen Zugang.')),
    h('section', { class: 'karte stapel' }, h('h2', {}, 'Am einfachsten über das Startskript'), h('p', {}, 'Starte im App-Ordner „verwaltung-windows.cmd“ (Linux „verwaltung-linux.sh“, macOS „verwaltung-macos.command“). Es öffnet diese Seite mit Zugang. Die Instanzen laufen dabei weiter, dieser Browser merkt sich den Zugang.')),
    h('section', { class: 'karte stapel' }, h('h2', {}, 'Oder den Schlüssel eingeben'), formular([feld('Zugangsschlüssel', { name: 'key', type: 'password', required: true, autocomplete: 'off', spellcheck: 'false', maxlength: 60, id: 'schluessel' }, 'Er steht auf dem Rechner der Verwaltung in der Datei „instanzen/zugang.txt“.')], 'Verwaltung öffnen', async (f) => {
      zugang.setze(f.key.trim());
      try { await api('GET', 'instanzen'); } catch (err) { if (err.status !== 401) throw err; zugang.setze(''); throw new Error('Dieser Schlüssel stimmt nicht.'); }
      await hole();
    }))];
}

// ---------- Uebersicht ----------
function zeichne() {
  if (ohneZugang) return seite.replaceChildren(...zugangSeite());
  if (daten?.move) return seite.replaceChildren(...umzugSeite());
  const fokus = document.activeElement?.id;
  const n = daten?.instances.length;
  const laufen = daten?.instances.filter((i) => ['laeuft', 'gesperrt'].includes(i.state)).length;
  seite.replaceChildren(...[
    h('header', { class: 'kopf' }, h('div', {}, h('h1', {}, 'Instanzen'), h('p', { class: 'leise' }, n ? `${n === 1 ? 'Eine Familie' : `${n} Familien`}, ${laufen === n ? (n === 1 ? 'läuft' : 'alle laufen') : `${laufen} davon ${laufen === 1 ? 'läuft' : 'laufen'}`}` : 'Family Apps für Freunde und Familie')),
      daten && h('div', { class: 'reihe oben' }, h('button', { class: 'knopf', type: 'button', id: 'hilfe', onclick: () => zeigeHilfe() }, 'Hilfe'), n > 0 && h('button', { class: 'knopf haupt', type: 'button', id: 'neu', onclick: anlegen }, 'Neue Instanz'))),
    getrennt && h('p', { class: 'meldung fehler', role: 'alert' }, 'Die Verwaltung antwortet nicht. Läuft sie noch? Alle Angaben hier können veraltet sein.'),
    daten && hinweise(),
    n > 0 && h('ul', { class: 'instanzen' }, daten.instances.map((i) => {
      const [art, kurz, lang] = lage(i);
      return h('li', {}, h('button', { class: 'instanz', type: 'button', id: `i-${i.id}`, onclick: () => zeigeInstanz(i.id) },
        h('span', {}, h('b', {}, i.name), h('small', {}, `${domain(i)}, Port ${i.port}`), h('small', {}, i.version ? `Version ${i.version}` : 'Version unbekannt', i.updateTo && h('span', { class: 'neuer' }, `Update auf ${i.updateTo} möglich`))),
        h('span', {}, h('span', { class: 'zustand', 'data-art': art }, kurz), h('small', {}, lang)),
        h('small', {}, i.backupAt ? `Backup ${zeit(i.backupAt)}` : 'Noch kein Backup', i.size != null && h('br'), i.size != null && groesse(i.size))));
    })),
    n === 0 && h('section', { class: 'karte stapel' }, h('h2', {}, 'Noch keine Instanz'), h('p', {}, 'Jede Familie bekommt ihre eigene App mit eigener Subdomain. Ihre Daten liegen verschlüsselt auf diesem Rechner, du kannst sie hier nicht einsehen.'),
      h('div', {}, h('button', { class: 'knopf haupt', type: 'button', id: 'neu', onclick: anlegen }, 'Erste Instanz anlegen'))),
    daten && geloeschte(),
    daten && updates(),
    daten && h('div', { class: 'reihe links' }, n > 0 && h('button', { class: 'knopf text', type: 'button', onclick: umziehen }, 'Auf anderen Rechner umziehen'), h('button', { class: 'knopf text', type: 'button', onclick: einlesen }, 'Aus NAS-Kopie wiederherstellen'), helferDa() && h('button', { class: 'knopf text', type: 'button', id: 'nas', onclick: nasDialog }, 'Kopie auf dem NAS'), daten.proxy && h('button', { class: 'knopf text', type: 'button', onclick: proxyAdresse }, 'Adresse des Proxys und Zugriff')),
    daten && h('p', { class: 'leise' }, `Diese Seite ist nur an diesem Rechner erreichbar. Version ${daten.version}.`),
  ].flat().filter(Boolean));
  if (fokus) document.getElementById(fokus)?.focus({ preventScroll: true });
}
let gezeigt = '';
async function hole() {
  // Solange etwas laeuft, bleibt die Anzeige samt Schaltflaeche und Fehlertext stehen.
  if (beschaeftigt) return;
  try { daten = await api('GET', 'instanzen'); getrennt = ohneZugang = false; } catch (err) {
    ohneZugang = err.status === 401;
    getrennt = !ohneZugang;
    if (ohneZugang) { daten = null; document.querySelectorAll('dialog').forEach((x) => x.close()); }
  }
  const jetzt = JSON.stringify([daten, getrennt, ohneZugang]);
  if (jetzt !== gezeigt) { gezeigt = jetzt; zeichne(); }
  // Waehrend der Probekopie aendert sich der Stand. Halb ausgefuellte Felder bleiben stehen, solange sich nichts tut.
  const nd = document.querySelector('dialog.nasdialog');
  if (nd && daten?.nas && nd.dataset.stand !== JSON.stringify(daten.nas)) { nd.dataset.stand = JSON.stringify(daten.nas); nd.querySelector('.stapel').replaceChildren(...nasInhalt()); }
  const d = document.querySelector('dialog.instanzdialog');
  const i = offen && daten?.instances.find((x) => x.id === offen);
  if (!d || !i || d.dataset.stand === JSON.stringify(i)) return;
  // Eine schon angepasste Einladung bleibt beim Neuzeichnen stehen.
  const text = d.querySelector('.einladung')?.value;
  const alt = JSON.parse(d.dataset.stand);
  const eigener = text !== undefined && text !== einladung(alt);
  const rollen = d.scrollTop;
  d.dataset.stand = JSON.stringify(i);
  d.querySelector('h2').textContent = i.name;
  d.querySelector('.stapel').replaceChildren(...inhaltVon(i));
  if (eigener && i.code && d.querySelector('.einladung')) d.querySelector('.einladung').value = text;
  d.scrollTop = rollen;
}
// Vom Startskript: ein Code, der einmal gilt. Er verschwindet gleich aus der Adresse.
async function loeseCodeEin() {
  const code = /^#zugang=([\w-]+)$/.exec(location.hash)?.[1];
  if (!code) return;
  history.replaceState(null, '', '/');
  try { zugang.setze((await api('POST', 'zugang', { code })).key); } catch { /* dann gilt der gemerkte oder die Seite fragt */ }
}
loeseCodeEin().then(hole);
window.addEventListener('hashchange', () => loeseCodeEin().then(hole));
setInterval(() => { if (!document.hidden) hole(); }, TAKT_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) hole(); });
