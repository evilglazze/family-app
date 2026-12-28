'use strict';
// Backups herunterladen und zurueckspielen. Ordner und ZIP-Dateien liest die App auf dem Geraet und
// schickt nur das ausgewaehlte Backup zum Server, in Stuecken.
const STUECK = 900 * 1024;
const kannOrdnerWaehlen = () => 'webkitdirectory' in document.createElement('input');
const kannOrdnerSchreiben = () => typeof window.showDirectoryPicker === 'function';
const backupArt = (x) => (x.manual ? 'Von Hand erstellt' : x.beforeCleanup ? 'Vor dem Aufräumen, bleibt 7 Tage' : x.beforeRestore ? 'Vor dem Zurückspielen, bleibt 7 Tage' : 'Automatisch');

// ---------- ZIP lesen ----------
// Liefert { pfad, hole() } je Datei. Gelesen wird nur, was gebraucht wird.
async function liesZip(datei) {
  const unlesbar = () => new Error('Diese ZIP-Datei lässt sich nicht lesen.');
  const sicht = async (von, bis) => new DataView(await datei.slice(von, bis).arrayBuffer());
  const ab = Math.max(0, datei.size - 65557);
  const ende = await sicht(ab, datei.size);
  let e = ende.byteLength - 22;
  while (e >= 0 && ende.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw unlesbar();
  const [laenge, ort] = [ende.getUint32(e + 12, true), ende.getUint32(e + 16, true)];
  if (ort + laenge > ab + e) throw unlesbar();
  const v = await sicht(ort, ort + laenge);
  const liste = [];
  for (let p = 0; p + 46 <= v.byteLength;) {
    if (v.getUint32(p, true) !== 0x02014b50) throw unlesbar();
    const [art, gepackt, n, x, k, kopf] = [v.getUint16(p + 10, true), v.getUint32(p + 20, true), v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true), v.getUint32(p + 42, true)];
    const pfad = new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, n)).replaceAll('\\', '/');
    p += 46 + n + x + k;
    if (pfad.endsWith('/')) continue;
    liste.push({ pfad, async hole() {
      const h2 = await sicht(kopf, kopf + 30);
      if (h2.byteLength < 30 || h2.getUint32(0, true) !== 0x04034b50) throw unlesbar();
      const start = kopf + 30 + h2.getUint16(26, true) + h2.getUint16(28, true);
      const roh = datei.slice(start, start + gepackt);
      if (art === 0) return roh;
      if (art !== 8 || typeof DecompressionStream !== 'function') throw unlesbar();
      return new Response(roh.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob().catch(() => { throw unlesbar(); });
    } });
  }
  return liste;
}

// Sucht in einer Dateiliste nach Backups. Aufbau wie auf dem Server: Ordner mit inhalt.json und family.db (verschluesselt: stand.bin), daneben "anhaenge".
async function findeBackups(dateien) {
  const nach = new Map(dateien.map((d) => [d.pfad, d]));
  const gefunden = [];
  for (const d of dateien) {
    const m = /^(.*\/)?inhalt\.json$/.exec(d.pfad);
    const ordner = m?.[1] || '';
    const datenbank = m && ['stand.bin', 'family.db'].map((n) => nach.get(ordner + n)).find(Boolean);
    if (!datenbank) continue;
    let inhalt;
    try { inhalt = JSON.parse(await (await d.hole()).text()); } catch { continue; }
    const darueber = ordner.replace(/[^/]+\/$/, '');
    const name = ordner.split('/').at(-2) || '';
    gefunden.push({ createdAt: Number(inhalt?.erstellt) || null, manual: name === 'manuell', beforeCleanup: name === 'vor-aufraeumen', beforeRestore: name === 'vor-wiederherstellung',
      datenbank, schluessel: nach.get(`${ordner}schluessel.json`), anhang: (n) => nach.get(`${darueber}anhaenge/${n}`) || nach.get(`${ordner}anhaenge/${n}`) });
  }
  return gefunden.sort((a, b) => b.createdAt - a.createdAt);
}

// ---------- Zurueckspielen ----------
async function schickeHoch(token, name, blob, stand, pfad = 'backup/upload/part') {
  for (let ab = 0; ab < blob.size || ab === 0; ab += STUECK) {
    stand(ab / (blob.size || 1));
    await api('POST', pfad, blob.slice(ab, ab + STUECK, 'application/octet-stream'), { 'X-Token': token, 'X-Datei': name, 'X-Position': String(ab) });
  }
}

const VERGLEICH_TEXTE = [['events', 'Termin', 'Termine'], ['todos', 'Aufgabe', 'Aufgaben'], ['shopping_items', 'Artikel auf Einkaufslisten', 'Artikel auf Einkaufslisten'], ['pack_items', 'Eintrag auf Packlisten', 'Einträge auf Packlisten'],
  ['notes', 'Zettel', 'Zettel'], ['contacts', 'Kontakt', 'Kontakte'], ['clothing_sizes', 'Größe', 'Größen'], ['upkeep', 'Wartung', 'Wartungen'], ['timetables', 'Stundenplan', 'Stundenpläne'], ['members', 'Mitglied', 'Mitglieder'], ['files', 'Anhang', 'Anhänge'], ['safe_docs', 'Dokument im Safe', 'Dokumente im Safe']];

// "x" ist ein Backup vom Server ({ name }) oder von diesem Geraet ({ datenbank, anhang }).
function einspielDialog(x, titel = 'Backup zurückspielen') {
  const inhalt = h('div', { class: 'stapel' });
  const stand = h('p', { class: 'leise', role: 'status' }, 'Das Backup wird geprüft …');
  ersetze(inhalt, stand);
  let zu = false;
  let token = null;
  let fertig = false;
  const d = dialog(titel, inhalt, 'Abbrechen', 'h-backup');
  d.addEventListener('close', () => {
    zu = true;
    if (fertig) return location.reload();
    if (token) api('POST', 'backup/cancel', { token }).catch(() => {});
  });
  // Waehrend ueberschrieben wird, laesst sich der Dialog nicht wegtippen.
  let sperre = false;
  d.addEventListener('cancel', (e) => { if (sperre) e.preventDefault(); });

  async function pruefe() {
    if (x.name) return (await api('POST', 'backup/check', { name: x.name })).preview;
    ({ token } = await api('POST', 'backup/upload', { createdAt: x.createdAt }));
    const zeige = (text) => (anteil) => { if (zu) throw new Error('Abgebrochen.'); stand.textContent = `${text} (${Math.round(anteil * 100)} %)`; };
    await schickeHoch(token, x.datenbank.pfad.split('/').at(-1), await x.datenbank.hole(), zeige('Backup wird hochgeladen'));
    stand.textContent = 'Das Backup wird geprüft …';
    const { preview } = await api('POST', 'backup/check', { token });
    // Was der Server schon hat, muss nicht noch einmal hoch.
    const da = preview.missing.map((n) => [n, x.anhang(n)]).filter(([, f]) => f);
    if (!da.length) return preview;
    for (const [i, [n, f]] of da.entries()) await schickeHoch(token, n, await f.hole(), zeige(`Anhang ${i + 1} von ${da.length} wird hochgeladen`));
    return (await api('POST', 'backup/check', { token })).preview;
  }

  function zeigeVergleich(v) {
    token = v.token;
    const zaehle = (zahlen) => VERGLEICH_TEXTE.filter(([k]) => zahlen[k]).map(([k, eins, viele]) => h('li', {}, anzahlText(zahlen[k], eins, viele)));
    const block = (name, id, zahlen) => { const zeilen = zaehle(zahlen); return zeilen.length > 0 && h('section', { class: 'gruppe', id }, h('h2', {}, name), h('ul', { class: 'punkte' }, zeilen)); };
    const passwort = passwortFeld();
    const knopf = h('button', { class: 'knopf alarm breit', type: 'submit' }, 'Alles überschreiben');
    const pruefeKnopf = () => { knopf.disabled = !passwort.fertig(); };
    passwort.addEventListener('input', pruefeKnopf);
    const gleich = !v.changed && !Object.values(v.lost).some(Boolean) && !Object.values(v.back).some(Boolean);
    const form = formular([
      h('p', {}, 'Stand des Backups: ', h('b', {}, v.createdAt ? zeitpunktText(v.createdAt) : 'unbekannt')),
      h('p', { class: 'meldung warnung' }, h('b', {}, 'Alles wird überschrieben, für die ganze Familie.'), ' Auch Konten, Passwörter und Passkeys gelten danach wieder wie im Backup.'),
      gleich && h('p', { class: 'leise' }, 'Einträge sind seitdem weder dazugekommen noch gelöscht oder geändert worden.'),
      block('Das geht verloren', 'verloren', v.lost),
      block('Das kommt zurück', 'zurueck', v.back),
      v.changed > 0 && h('p', { class: 'leise' }, `${anzahlText(v.changed, 'Eintrag wurde', 'Einträge wurden')} seitdem geändert und ${v.changed === 1 ? 'bekommt' : 'bekommen'} den alten Inhalt.`),
      v.missing.length > 0 && h('p', { class: 'meldung warnung' }, `${anzahlText(v.missing.length, 'Anhang fehlt', 'Anhänge fehlen')} in diesem Backup und ${v.missing.length === 1 ? 'lässt' : 'lassen'} sich danach nicht mehr öffnen.`),
      v.safe && h('p', { class: 'meldung' }, 'Für den Dokumentensafe gelten danach die Safe-Passwörter, Zugänge und der Notfallcode aus dem Backup.'),
      v.account === 'missing' && h('p', { class: 'meldung warnung' }, 'Dein Konto gibt es in diesem Backup nicht. Danach brauchst du eine Anmeldung, die im Backup enthalten ist.'),
      v.account === 'member' && h('p', { class: 'meldung warnung' }, 'In diesem Backup darfst du die Familie nicht verwalten. Rückgängig machen kann es dann nur, wer das darf.'),
      h('p', { class: 'leise' }, 'Der jetzige Stand wird direkt vorher gesichert. Sieben Tage lang kannst du das Zurückspielen rückgängig machen.'),
      passwort,
    ].filter(Boolean), knopf, async () => {
      sperre = true;
      const zuKnopf = d.querySelector('.kopf .knopf.text');
      zuKnopf.disabled = true;
      try {
        await api('POST', 'backup/restore', { token, ...passwort.nimm() });
        token = null;
        fertig = true;
        // Alte Daten dieses Geraets sollen nicht als "zuletzt geladen" auftauchen.
        await Promise.resolve(vergiss()).catch(() => {});
        ersetze(inhalt, h('p', { class: 'meldung', role: 'status' }, `Fertig. Stand der App: ${v.createdAt ? zeitpunktText(v.createdAt) : 'wie im Backup'}`),
          h('button', { class: 'knopf haupt breit', type: 'button', id: 'neu-laden', onclick: () => d.close() }, 'App neu laden'));
        d.querySelector('#neu-laden').focus();
      } finally { sperre = false; zuKnopf.disabled = false; if (!fertig) { passwort.leere(); setTimeout(pruefeKnopf); } }
    });
    pruefeKnopf();
    ersetze(inhalt, form);
  }

  pruefe().then((v) => { if (!zu) zeigeVergleich(v); else api('POST', 'backup/cancel', { token: v.token }).catch(() => {}); })
    .catch((err) => { if (!zu) ersetze(inhalt, h('p', { class: 'meldung fehler', role: 'alert' }, err.message)); });
}

// ---------- Herunterladen ----------
// Startet den Download einer ZIP-Datei. "hole" bestaetigt mit Passwort oder Passkey und liefert { token, file }.
async function ladeZip(d, form, erfolg, hole, adresse, bereit) {
  const { token, file } = await hole();
  form.reset();
  if (!istIos) {
    const link = h('a', { href: adresse(token), download: file });
    document.body.append(link);
    link.click();
    link.remove();
    d.close();
    return melde('Der Download beginnt.');
  }
  // Das iPhone sichert Dateien aus der installierten App nur ueber "Teilen", und das nur direkt nach dem Antippen.
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const { knopf, blob } = ladeAnhang({ url: adresse(token), name: file, type: 'application/zip' }, fehler, { class: 'knopf haupt breit' }, 'Teilen oder sichern');
  // Erst zeigen, wenn die Datei da ist, sonst erscheint die Schaltflaeche kurz gesperrt.
  erfolg.textContent = 'Die Datei wird geladen …';
  try { await blob; } catch { throw new Error('Der Download hat nicht geklappt. Prüfe deine Verbindung und versuche es noch einmal.'); } finally { erfolg.textContent = ''; }
  ersetze(d.querySelector('.stapel'), h('p', {}, `${bereit} Mit „In Dateien sichern“ legst du die Datei auf dem Gerät ab.`), knopf, fehler);
}

function ladeDialog(x) {
  const erfolg = h('p', { class: 'meldung', role: 'status' });
  const knopfZip = h('button', { class: 'knopf haupt breit', type: 'submit', value: 'zip' }, 'Als ZIP herunterladen');
  const knopfOrdner = kannOrdnerSchreiben() && h('button', { class: 'knopf breit', type: 'button', id: 'als-ordner', onclick: () => alsOrdner() }, 'Als Ordner speichern');
  const passwort = passwortFeld();
  let lesbar = false;
  const hole = () => api('POST', 'backup/download', { name: x.name, readable: lesbar, ...passwort.nimm() });
  const adresse = (t) => `/api/backup/file?token=${t}`;
  const hinweis = h('div', { class: 'stapel' });
  const zeigeHinweis = () => ersetze(hinweis,
    lesbar ? h('p', { class: 'leise' }, 'Eine Übersicht für den Browser, die Termine als Kalenderdatei, Kontakte, Bilder und PDF. Zurückspielen lässt sich diese Fassung nicht. Dokumente aus dem Safe fehlen.')
      : h('p', { class: 'leise' }, zustand.encrypted ? 'Die Datei ist verschlüsselt. Damit stellst du diese App wieder her oder richtest eine neue ein. Dazu brauchst du ein Passwort von heute oder den Notfallcode.' : 'Damit stellst du diese App wieder her oder richtest eine neue ein.'),
    (lesbar || !zustand.encrypted) && h('p', { class: 'meldung warnung' }, 'Die Datei ist nicht verschlüsselt. Wer sie hat, kann alles lesen, auch die privaten Termine aller. Bewahre sie sicher auf.'));
  zeigeHinweis();
  const form = formular([
    h('fieldset', { class: 'gruppe' }, h('legend', { class: 'feldname' }, 'Wofür?'), h('div', { class: 'auswahl' }, waehle('radio', 'art', [['zurueck', 'Zum Zurückspielen'], ['lesbar', 'Zum Lesen']], (w) => w === 'zurueck', (w) => { lesbar = w === 'lesbar'; zeigeHinweis(); }))),
    hinweis, passwort,
  ], [knopfZip, knopfOrdner].filter(Boolean), () => ladeZip(d, form, erfolg, hole, adresse, 'Das Backup liegt bereit.'));
  async function alsOrdner() {
    if (!form.reportValidity()) return;
    const fehler = form.querySelector('.fuss .fehler');
    fehler.textContent = '';
    let ziel;
    try { ziel = await window.showDirectoryPicker({ id: 'family-app-backup', mode: 'readwrite' }); } catch (err) { if (err.name !== 'AbortError') fehler.textContent = 'Der Ordner lässt sich nicht öffnen.'; return; }
    knopfZip.disabled = knopfOrdner.disabled = true;
    try {
      const { token, file } = await hole();
      form.reset();
      erfolg.textContent = 'Wird gespeichert …';
      const r = await fetch(adresse(token));
      if (!r.ok) throw new Error('Der Download hat nicht geklappt.');
      const dateien = await liesZip(await r.blob());
      for (const f of dateien) {
        const teile = f.pfad.split('/');
        let ordner = ziel;
        for (const t of teile.slice(0, -1)) ordner = await ordner.getDirectoryHandle(t, { create: true });
        const aus = await (await ordner.getFileHandle(teile.at(-1), { create: true })).createWritable();
        await aus.write(await f.hole());
        await aus.close();
      }
      erfolg.textContent = `Gespeichert im Ordner „${file.replace(/\.zip$/, '')}“.`;
    } catch (err) { erfolg.textContent = ''; fehler.textContent = err.name === 'QuotaExceededError' ? 'Dort ist nicht genug Platz.' : err.message; }
    finally { knopfZip.disabled = knopfOrdner.disabled = false; }
  }
  const d = dialog('Backup herunterladen', [h('p', {}, h('b', {}, zeitpunktText(x.createdAt)), `, ${groesse(x.size)}`), form, erfolg], 'Schließen', 'h-backup');
}

// ---------- Unter "Ich" ----------
function meineDatenDialog() {
  const erfolg = h('p', { class: 'meldung', role: 'status' });
  const passwort = passwortFeld();
  const form = formular([
    h('p', {}, 'Du bekommst eine ZIP-Datei mit allem, was dich betrifft: deine Termine, Aufgaben, Zettel, Größen und Stundenpläne, samt Bildern und PDF.'),
    h('p', { class: 'leise' }, 'Privates anderer, gemeinsame Einkaufslisten, Kontakte und der Safe sind nicht dabei.'),
    h('p', { class: 'meldung warnung' }, 'Die Datei ist nicht verschlüsselt. Bewahre sie sicher auf.'), passwort,
  ], senden('Als ZIP herunterladen'), () => ladeZip(d, form, erfolg, () => api('POST', 'me/export', passwort.nimm()), (t) => `/api/me/export/file?token=${t}`, 'Deine Daten liegen bereit.'));
  const d = dialog('Meine Daten herunterladen', [form, erfolg], 'Schließen', 'h-meine-daten');
}
const bereichMeineDaten = () => h('section', { class: 'gruppe' }, mitHilfe(h('h2', {}, 'Meine Daten'), 'h-meine-daten'), h('div', { class: 'karte' }, h('div', { class: 'stapel' },
  h('p', {}, 'Alles, was dich betrifft, zum Lesen und Mitnehmen.'), h('button', { class: 'knopf breit', type: 'button', onclick: meineDatenDialog }, 'Meine Daten herunterladen'))));

// ---------- In "Verwaltung", "Backup" ----------
function backupDialog(x) {
  const d = dialog(zeitpunktText(x.createdAt), [
    h('p', { class: 'leise' }, `${backupArt(x)}, ${groesse(x.size)}`),
    h('button', { class: 'knopf breit', type: 'button', onclick: () => { d.close(); ladeDialog(x); } }, 'Herunterladen'),
    h('button', { class: 'knopf breit', type: 'button', onclick: () => { d.close(); einspielDialog(x); } }, 'Zurückspielen'),
    h('p', { class: 'leise' }, 'Vor dem Zurückspielen siehst du zuerst, was sich ändern würde.'),
  ], 'Schließen', 'h-backup');
}

// Nach dem Zurueckspielen: der Stand davor, sieben Tage lang.
function rueckweg(b) {
  const x = b.list.find((y) => y.beforeRestore);
  return x && h('section', { class: 'gruppe', id: 'rueckweg' }, h('h2', {}, 'Backup zurückgespielt'),
    h('p', { class: 'leise' }, `${zeitpunktText(x.createdAt)}. Der Stand direkt davor ist gesichert.`),
    h('button', { class: 'knopf breit', type: 'button', id: 'rueckgaengig', onclick: () => einspielDialog(x, 'Zurückspielen rückgängig machen') }, 'Zurückspielen rückgängig machen'));
}

// Knoepfe zum Auswaehlen von Ordner oder ZIP. "weiter" bekommt das gewaehlte Backup.
function backupWahl(weiter) {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  async function waehleAus(dateien) {
    const gefunden = await findeBackups(await dateien);
    if (!gefunden.length) throw new Error('Darin liegt kein Backup der Family App. Wähle den Ordner, der den Unterordner „anhaenge“ und die Ordner mit dem Datum enthält.');
    if (gefunden.length === 1) return weiter(gefunden[0]);
    const d = dialog('Backup auswählen', h('ul', { class: 'zeilen' }, gefunden.map((x) => h('li', {}, h('button', { class: 'liste', type: 'button', onclick: () => { d.close(); weiter(x); } },
      h('span', { class: 'eintrag' }, h('b', {}, x.createdAt ? zeitpunktText(x.createdAt) : 'Unbekannter Zeitpunkt'), h('small', {}, backupArt(x))), symbol('rechts'))))), 'Abbrechen', 'h-backup');
  }
  const wahl = (text, id, attribute, lies) => {
    const el = h('input', { type: 'file', class: 'verdeckt', id, 'aria-label': text, ...attribute, onchange: async () => {
      const dateien = [...el.files];
      el.value = '';
      fehler.textContent = '';
      if (!dateien.length) return;
      try { await waehleAus(lies(dateien)); } catch (err) { fehler.textContent = err.message; }
    } });
    return h('label', { class: 'knopf breit datei' }, el, text);
  };
  return [fehler,
    kannOrdnerWaehlen() && wahl('Ordner auswählen', 'backup-ordner', { webkitdirectory: true }, (l) => l.map((f) => ({ pfad: f.webkitRelativePath || f.name, hole: async () => f }))),
    wahl('ZIP-Datei auswählen', 'backup-zip', { accept: '.zip,application/zip,application/x-zip-compressed' }, ([f]) => liesZip(f))].filter(Boolean);
}
const backupVomGeraet = () => h('section', { class: 'gruppe', id: 'vom-geraet' }, h('h2', {}, 'Backup von diesem Gerät'),
  h('p', { class: 'leise' }, 'Zum Beispiel eine heruntergeladene ZIP-Datei oder der Ordner auf dem NAS.'), backupWahl(einspielDialog));
