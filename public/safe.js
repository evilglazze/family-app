'use strict';
// Dokumentensafe, eine eigene Seite. Ver- und entschluesselt wird nur hier auf dem Geraet, mit der Web Crypto API.
// Der Schluessel liegt nur im Arbeitsspeicher und nie in "zustand", damit er nicht im Offline-Vorrat landet.
const SAFE_RUNDEN = 600000;
const SAFE_ZU_MS = 3 * 60 * 1000;
const SAFE_HINTERGRUND_MS = 60 * 1000;
const SAFE_AUSWAHL_MS = 5 * 60 * 1000; // Foto aufnehmen oder Datei suchen kann laenger dauern
const SAFE_PASSWORT_MIN = 12;
const SAFE_KATEGORIEN = [['ausweise', 'Ausweise'], ['versicherungen', 'Versicherungen'], ['vertraege', 'Verträge'], ['gesundheit', 'Gesundheit'], ['schule', 'Schule'], ['wohnen', 'Wohnen'], ['sonstiges', 'Sonstiges']];
// Ohne 0, 1, I, L, O und U, die man leicht verwechselt.
const SAFE_ZEICHEN = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

const SAFE_ERINNERUNGEN = [['3,1', '3 Monate und 1 Monat vorher'], ['1', '1 Monat vorher'], ['', 'Keine']];

const tresor = { info: null, geladen: false, key: null, proof: null, docs: [], docId: null, suche: '', uhr: 0, seit: 0, wegSeit: 0, auswahl: false, arbeitet: 0, dialoge: new Set() };

// ---------- Verschluesselung ----------
const bytesVon = (text) => new TextEncoder().encode(text);
const zufall = (n) => crypto.getRandomValues(new Uint8Array(n));
const hexVon = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
function zuBase64(bytes) { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s); }
const vonBase64 = (text) => Uint8Array.from(atob(text), (z) => z.charCodeAt(0));

// "zweck" ist mit abgesichert: Ein Teil laesst sich nicht unbemerkt an die Stelle eines anderen setzen.
async function verschluessle(key, bytes, zweck) {
  const iv = zufall(12);
  const daten = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytesVon(zweck) }, key, bytes);
  const ganz = new Uint8Array(12 + daten.byteLength);
  ganz.set(iv);
  ganz.set(new Uint8Array(daten), 12);
  return ganz;
}
const entschluessle = (key, daten, zweck) => { const b = new Uint8Array(daten); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: bytesVon(zweck) }, key, b.subarray(12)); };

async function ausPasswort(geheim, salt, rounds) {
  const roh = await crypto.subtle.importKey('raw', bytesVon(geheim.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, roh, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function verpacke(roh, geheim, art) {
  const salt = zufall(16);
  return { salt: zuBase64(salt), rounds: SAFE_RUNDEN, data: zuBase64(await verschluessle(await ausPasswort(geheim, salt, SAFE_RUNDEN), roh, `safe-key:${art}`)) };
}
// Holt das Paket vom Server und oeffnet es. Falsches Geheimnis heisst: Entschluesseln scheitert.
async function packeAus(art, geheim, falsch) {
  const { key } = await api('GET', `safe/key?kind=${art}`);
  const schluessel = await ausPasswort(geheim, vonBase64(key.salt), key.rounds);
  try { return new Uint8Array(await entschluessle(schluessel, vonBase64(key.data), `safe-key:${art}`)); } catch { throw new Error(falsch); }
}
async function nachweisVon(roh) {
  const k = await crypto.subtle.importKey('raw', roh, 'HKDF', false, ['deriveBits']);
  return zuBase64(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: bytesVon('safe-proof') }, k, 256));
}
// Der Passkey rechnet auf dem Geraet aus einem festen Text ein Geheimnis (WebAuthn-Erweiterung "prf"). Es geht nie zum Server,
// deshalb genuegt hier ein eigener Zufallswert: Wer das Geheimnis nicht hat, kann das Paket nicht oeffnen.
const SAFE_PRF = 'family-app:safe:1';
async function passkeyGeheimnis(ids) {
  const c = await passkeyAufruf('get', { challenge: zufall(32), userVerification: 'required', timeout: 120000, allowCredentials: passkeyIds(ids), extensions: { prf: { eval: { first: bytesVon(SAFE_PRF) } } } });
  const geheim = c.getClientExtensionResults().prf?.results?.first;
  if (!geheim) throw new Error('Dieser Passkey kann den Safe hier nicht öffnen. Lösche ihn unter „Ich“, richte ihn neu ein und versuche es noch einmal. Klappt es dann auch nicht, nimm auf diesem Gerät das Safe-Passwort.');
  return { id: b64(c.rawId), geheim };
}
async function ausGeheimnis(geheim, salt) {
  const k = await crypto.subtle.importKey('raw', geheim, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: bytesVon('safe-passkey') }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function mitPasskeyOeffnen() {
  const { passkeys } = await api('GET', 'safe/passkeys');
  const bereit = passkeys.filter((p) => p.key);
  if (!bereit.length) { await ladeSafe(); zeigeSafe(); throw new Error('Für den Safe ist kein Passkey mehr eingerichtet. Nimm dein Safe-Passwort.'); }
  const { id, geheim } = await passkeyGeheimnis(bereit.map((p) => p.id));
  const { key } = bereit.find((p) => p.id === id);
  let roh;
  try { roh = new Uint8Array(await entschluessle(await ausGeheimnis(geheim, vonBase64(key.salt)), vonBase64(key.data), 'safe-key:passkey')); } catch { throw new Error('Der Safe ließ sich mit diesem Passkey nicht öffnen. Nimm dein Safe-Passwort.'); }
  await oeffneSafe(roh);
}
function neuerCode(laenge) {
  let code = '';
  // Gleichmaessig ziehen: Werte ueber dem letzten Vielfachen fallen weg.
  while (code.length < laenge) for (const b of zufall(64)) if (b < 240 && code.length < laenge) code += SAFE_ZEICHEN[b % SAFE_ZEICHEN.length];
  return code;
}
const codeText = (code) => code.match(/.{4}/g).join(' ');
const leseCode = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------- Oeffnen und Schliessen ----------
const safeApi = (methode, pfad, daten) => api(methode, `safe/${pfad}`, daten, { 'X-Safe': tresor.proof }).catch((err) => { if (err.status === 409 && /nicht mehr offen/.test(err.message)) schliesseSafe(); throw err; });

async function oeffneSafe(roh) {
  tresor.proof = await nachweisVon(roh);
  tresor.key = await crypto.subtle.importKey('raw', roh, 'AES-GCM', false, ['encrypt', 'decrypt']);
  tresor.docs = [];
  beruehrt();
  await ladeDokumente();
  zeigeSafe();
}
function zeigeSafe() { if (zustand.ansicht === 'safe') zeige(); }
// Den Weg zum Safe sieht nur, wer ihn benutzen darf. Das steht erst nach der ersten Antwort fest.
const zeigeSafeWege = () => { for (const el of document.querySelectorAll('.nurmitsafe')) el.hidden = !tresor.info; };

// Nur der geoeffnete Safe hat am Desktop einen zweiten Teil.
function ansichtSafe() {
  if (!tresor.key) return ansichtSafeListe();
  const offen = Boolean(tresor.docs.find((d) => d.id === tresor.docId));
  return zweiTeile(offen, ansichtSafeListe, offen ? safeDokument : () => [h('p', { class: 'leise' }, tresor.docs.length ? 'Wähle links ein Dokument.' : '')]);
}
function ansichtSafeListe() {
  const inhalt = h('div', { class: 'stapel' });
  let gezeigt = '';
  let safeTeil = null;
  zustand.neuZeichnen = () => {
    // Offline ist unbekannt, ob es den Safe fuer diese Person noch gibt.
    if (!tresor.info && tresor.geladen && !offline.an) return wechsleZu(desktop.matches ? 'heute' : 'mehr');
    // Nur bei anderem Stand neu bauen, sonst verschwaende ein halb getipptes Passwort oder Suchwort.
    const stand = JSON.stringify([Boolean(tresor.key), offline.an, tresor.info]);
    if (stand === gezeigt) return safeTeil?.zeichne();
    gezeigt = stand;
    safeTeil = tresor.key ? safeListe() : null;
    ersetze(inhalt, offline.an && !tresor.key ? h('p', { class: 'leise' }, 'Der Safe öffnet sich nur mit Verbindung.') : !tresor.info ? h('p', { class: 'leise' }, 'Wird geladen …') : safeTeil ? safeTeil.teile : safeZu());
  };
  // Der Wechsel zu einer anderen Seite geht erst, wenn diese steht.
  if (tresor.info || !tresor.geladen || offline.an) zustand.neuZeichnen(); else setTimeout(() => { if (zustand.ansicht === 'safe') zustand.neuZeichnen(); });
  return [zurueckKnopf(), kopf('Safe', tresor.key && kopfKnopf('Neu', tresor.docId ? '' : 'haupt', () => dokumentDialog()), 'h-safe'), inhalt];
}

function schliesseSafe(text) {
  if (!tresor.key) return;
  clearTimeout(tresor.uhr);
  Object.assign(tresor, { key: null, proof: null, docs: [], docId: null, suche: '', auswahl: false });
  for (const d of tresor.dialoge) d.close();
  tresor.dialoge.clear();
  zeigeSafe();
  if (text) melde(text);
}
// Dialoge mit Inhalten aus dem Safe gehen mit ihm zu.
function safeDialog(d) {
  tresor.dialoge.add(d);
  d.addEventListener('close', () => tresor.dialoge.delete(d));
  return d;
}

function beruehrt() {
  if (!tresor.key) return;
  tresor.seit = Date.now();
  clearTimeout(tresor.uhr);
  tresor.uhr = setTimeout(pruefeZeit, SAFE_ZU_MS);
}
function pruefeZeit() {
  if (!tresor.key) return;
  // Ein laufendes Speichern soll nicht mittendrin abbrechen.
  if (tresor.arbeitet) { tresor.uhr = setTimeout(pruefeZeit, 5000); return; }
  const weg = document.hidden ? Date.now() - tresor.wegSeit : 0;
  if (Date.now() - tresor.seit >= SAFE_ZU_MS - 50 && !(document.hidden && tresor.auswahl && weg < SAFE_AUSWAHL_MS)) return schliesseSafe('Der Safe hat sich geschlossen.');
  if (document.hidden && weg >= (tresor.auswahl ? SAFE_AUSWAHL_MS : SAFE_HINTERGRUND_MS) - 50) return schliesseSafe();
  tresor.uhr = setTimeout(pruefeZeit, 1000);
}
for (const art of ['pointerdown', 'keydown', 'input']) addEventListener(art, beruehrt, { capture: true, passive: true });
// iOS haelt Zeitgeber im Hintergrund an, daher zaehlt bei der Rueckkehr die vergangene Zeit.
document.addEventListener('visibilitychange', () => {
  if (!tresor.key) return;
  if (document.hidden) {
    tresor.wegSeit = Date.now();
    clearTimeout(tresor.uhr);
    tresor.uhr = setTimeout(pruefeZeit, tresor.auswahl ? SAFE_AUSWAHL_MS : SAFE_HINTERGRUND_MS);
    return;
  }
  const weg = Date.now() - tresor.wegSeit;
  if (!tresor.arbeitet && weg >= (tresor.auswahl ? SAFE_AUSWAHL_MS : SAFE_HINTERGRUND_MS)) return schliesseSafe('Der Safe hat sich geschlossen.');
  tresor.auswahl = false;
  beruehrt();
});
async function waehrend(arbeit) {
  tresor.arbeitet += 1;
  try { return await arbeit(); } finally { tresor.arbeitet -= 1; }
}

// ---------- Daten ----------
async function ladeSafe() {
  tresor.info = (await api('GET', 'safe')).safe;
  tresor.geladen = true;
  zeigeSafeWege();
  if (tresor.key && !tresor.info?.access) return schliesseSafe('Der Safe ist für dich nicht mehr offen.');
  if (tresor.key) await ladeDokumente();
}
async function ladeDokumente() {
  const { key } = tresor;
  const { docs } = await safeApi('GET', 'docs');
  const liste = await Promise.all(docs.map(async (d) => {
    const da = tresor.docs.find((x) => x.id === d.id && x.version === d.version);
    if (da) return da;
    const kern = { id: d.id, uid: d.uid, version: d.version };
    try { return { ...kern, ...JSON.parse(new TextDecoder().decode(await entschluessle(key, vonBase64(d.data), `safe-doc:${d.uid}`))) }; }
    catch { return { ...kern, title: 'Nicht lesbares Dokument', category: 'sonstiges', member: null, note: '', files: [], kaputt: true }; }
  }));
  // Inzwischen geschlossen oder neu geoeffnet
  if (tresor.key === key) tresor.docs = liste;
}
async function holeSafeDatei(dok, f) {
  const { key } = tresor;
  const r = await fetch(`/api/safe/files/${f.id}`, { headers: { 'X-Safe': tresor.proof } }).catch(() => null);
  if (!r?.ok) throw new Error('Die Datei konnte nicht geladen werden. Prüfe deine Verbindung.');
  try { return new Blob([await entschluessle(key, await r.arrayBuffer(), `safe-file:${dok.uid}:${f.fid}`)], { type: f.type }); }
  catch { throw new Error('Diese Datei lässt sich nicht entschlüsseln.'); }
}
async function zeigeSafeDatei(dok, f) {
  if (f.blob) return safeDialogVon(() => zeigeAnhang(f));
  melde('Wird entschlüsselt …');
  try {
    const { key } = tresor;
    const blob = await holeSafeDatei(dok, f);
    if (!tresor.key || tresor.key !== key) return;
    const url = URL.createObjectURL(blob);
    safeDialogVon(() => zeigeAnhang({ name: f.name, type: f.type, size: f.size, blob, url }))?.addEventListener('close', () => URL.revokeObjectURL(url));
    document.getElementById('toast').hidden = true;
  } catch (err) { melde(err.message); }
}
function safeDialogVon(oeffne) {
  const vorher = new Set(document.querySelectorAll('dialog'));
  oeffne();
  const d = [...document.querySelectorAll('dialog')].find((x) => !vorher.has(x));
  return d && safeDialog(d);
}

// ---------- Bausteine ----------
// Der eigene Benutzername haelt im Passwortmanager den Eintrag fuer den Safe von dem fuer die Anmeldung getrennt.
const safeName = () => h('input', { class: 'verdeckt-text', type: 'text', autocomplete: 'username', value: `${zustand.me.username} (Safe)`, readonly: true, tabindex: -1, 'aria-hidden': 'true' });
const safePasswort = (text = 'Safe-Passwort') => feld(text, { name: 'safe', type: 'password', autocomplete: 'current-password', required: true, maxlength: 200 });
const neuesSafePasswort = () => [
  feld('Neues Safe-Passwort', { name: 'neu', type: 'password', autocomplete: 'new-password', required: true, minlength: SAFE_PASSWORT_MIN, maxlength: 200 }, `Mindestens ${SAFE_PASSWORT_MIN} Zeichen, am besten vier Wörter. Nimm nicht dein Anmeldepasswort.`),
  feld('Safe-Passwort wiederholen', { name: 'neu2', type: 'password', autocomplete: 'new-password', required: true, maxlength: 200 }),
];
function pruefeNeues(f) {
  if ([...f.neu].length < SAFE_PASSWORT_MIN) throw new Error(`Das Safe-Passwort braucht mindestens ${SAFE_PASSWORT_MIN} Zeichen.`);
  if (f.neu !== f.neu2) throw new Error('Die beiden Eingaben sind nicht gleich.');
}
const codeFeld = (text) => feld(text, { name: 'code', required: true, maxlength: 60, autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false' });
const rohSchluessel = (passwort) => packeAus('member', passwort, 'Das Safe-Passwort stimmt nicht.');

const codeAnzeige = (code) => h('div', { class: 'safecode', 'aria-label': 'Code' }, code.match(/.{4}/g).map((t) => h('span', {}, t)));
const kopierKnopf = (code) => h('button', { class: 'knopf breit', type: 'button', onclick: async () => {
  try { await navigator.clipboard.writeText(codeText(code)); melde('Code kopiert.'); } catch { melde('Kopieren hat nicht geklappt.'); }
} }, 'Code kopieren');
function druckeCode(code, titel = 'Family App: Notfallcode für den Safe', text = 'Damit lässt sich der Safe öffnen, wenn ein Safe-Passwort vergessen wurde.') {
  const blatt = h('div', { id: 'druck' }, h('h1', {}, titel), h('p', { class: 'safecode' }, code.match(/.{4}/g).map((t) => h('span', {}, t))),
    h('p', {}, `Erstellt am ${vollesDatum(alsTag(new Date()))}. ${text} Bewahre dieses Blatt sicher auf.`));
  document.body.append(blatt);
  addEventListener('afterprint', () => blatt.remove(), { once: true });
  print();
  setTimeout(() => blatt.remove(), 60000);
}
// Der Code gilt erst, wenn jemand bestaetigt hat, dass er verwahrt ist. Vorher ist nichts gespeichert.
function notfallDialog(titel, knopf, speichere) {
  const code = neuerCode(32);
  const d = dialog(titel, [
    h('p', {}, 'Damit kommst du in den Safe, wenn du dein Safe-Passwort vergisst.'), codeAnzeige(code),
    h('p', { class: 'meldung warnung' }, h('b', {}, 'Diesen Code zeigt die App nur jetzt.'), ' Ohne Safe-Passwort und ohne Code sind die Dokumente für immer verloren. Niemand kann sie dann noch öffnen.'),
    h('button', { class: 'knopf breit', type: 'button', onclick: () => druckeCode(code) }, 'Drucken'), kopierKnopf(code),
    formular([h('div', { class: 'karte zugang' }, schalterzeile({ name: 'verwahrt', required: true }, 'Der Code liegt an einem sicheren Ort', 'Auf Papier, nicht als Foto auf dem Handy'))], senden(knopf), async () => { await speichere(code); d.close(); }),
  ], 'Abbrechen', 'h-safe');
  return d;
}

// ---------- Geschlossen ----------
function einrichten() {
  const d = dialog('Safe einrichten', [h('p', { class: 'leise' }, 'Zuerst wählst du dein eigenes Safe-Passwort. Danach bekommst du einen Notfallcode.'),
    formular([safeName(), ...neuesSafePasswort()], senden('Weiter zum Notfallcode'), async (f) => {
      pruefeNeues(f);
      d.close();
      notfallDialog('Notfallcode', 'Einrichtung abschließen', async (code) => {
        const roh = zufall(32);
        const [key, recovery, proof] = await Promise.all([verpacke(roh, f.neu, 'member'), verpacke(roh, code, 'recovery'), nachweisVon(roh)]);
        await api('POST', 'safe', { key, recovery, proof });
        await ladeSafe();
        await oeffneSafe(roh);
        melde('Der Safe ist eingerichtet.');
      });
    })], 'Abbrechen', 'h-safe');
}
// Mit Einladung oder Notfallcode ein eigenes Safe-Passwort setzen.
async function setzeZugang(art, f, falsch) {
  pruefeNeues(f);
  const roh = await packeAus(art, leseCode(f.code), falsch);
  await api('PUT', 'safe/key', { key: await verpacke(roh, f.neu, 'member') }, { 'X-Safe': await nachweisVon(roh) });
  await ladeSafe();
  await oeffneSafe(roh);
}
function notfallOeffnen() {
  const d = dialog('Mit Notfallcode öffnen', [
    h('p', { class: 'leise' }, 'Gib den Code vom Ausdruck ein und wähle ein neues Safe-Passwort. Die Dokumente bleiben erhalten.'),
    formular([codeFeld('Notfallcode'), safeName(), ...neuesSafePasswort()], senden('Safe öffnen'), async (f) => { await setzeZugang('recovery', f, 'Der Notfallcode stimmt nicht.'); d.close(); }),
    zustand.me.role === 'admin' && h('button', { class: 'knopf gefahr breit', type: 'button', onclick: () => { d.close(); safeLoeschen(); } }, 'Code auch verloren?'),
  ].filter(Boolean), 'Abbrechen', 'h-safe');
}
function safeLoeschen() {
  const passwort = passwortFeld();
  const d = dialog('Safe löschen', [
    h('p', { class: 'meldung warnung' }, h('b', {}, 'Alle Dokumente im Safe werden gelöscht, für alle.'), ' Lesen kann sie ohne Safe-Passwort und ohne Notfallcode ohnehin niemand mehr. Frag vorher alle, die Zugang haben: Kommt noch jemand hinein, ist nichts verloren.'),
    formular([passwort], h('button', { class: 'knopf alarm breit', type: 'submit' }, 'Safe endgültig löschen'), async () => {
      await api('POST', 'safe/reset', passwort.nimm());
      d.close();
      await ladeSafe();
      zeigeSafe();
      melde('Der Safe ist gelöscht.');
    }),
  ], 'Abbrechen', 'h-safe');
}

function safeZu() {
  const { exists, access, invited } = tresor.info;
  const oben = (titel, text) => h('div', { class: 'safezu' }, symbol('schloss'), h('h2', {}, titel), h('p', { class: 'leise' }, text));
  const notfall = h('button', { class: 'knopf text breit', type: 'button', onclick: notfallOeffnen }, 'Mit Notfallcode öffnen');
  // Ohne HTTPS gibt der Browser die Verschluesselung nicht frei, etwa bei http://192.168…
  if (!window.crypto?.subtle) return [oben('Dokumentensafe', 'Der Safe funktioniert nur über die Adresse, die mit https:// beginnt.')];
  if (!exists) {
    return [oben('Dokumentensafe', 'Für Ausweise, Verträge und andere wichtige Unterlagen. Sie werden auf deinem Gerät verschlüsselt, auch der Server kann sie nicht lesen.'),
      h('button', { class: 'knopf haupt breit', type: 'button', id: 'safe-einrichten', onclick: einrichten }, 'Safe einrichten')];
  }
  if (access) {
    const mitPasskey = tresor.info.passkey && kannPasskey();
    const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
    const knopf = mitPasskey && h('button', { class: 'knopf haupt breit', type: 'button', id: 'safe-passkey', onclick: async () => {
      fehler.textContent = '';
      knopf.disabled = true;
      try { await mitPasskeyOeffnen(); } catch (err) { fehler.textContent = err.message; } finally { knopf.disabled = false; }
    } }, 'Mit Passkey öffnen');
    return [oben('Der Safe ist geschlossen', `Die Dokumente sind verschlüsselt. Nur ${mitPasskey ? 'dein Passkey oder dein Safe-Passwort öffnet' : 'dein Safe-Passwort öffnet'} sie.`), knopf, mitPasskey && fehler,
      formular([safeName(), safePasswort()], mitPasskey ? h('button', { class: 'knopf breit', type: 'submit' }, 'Mit Safe-Passwort öffnen') : senden('Safe öffnen'), async (f) => oeffneSafe(await rohSchluessel(f.safe))), notfall];
  }
  if (invited) {
    return [oben('Du bist eingeladen', 'Gib den Einladungscode ein und wähle dein eigenes Safe-Passwort.'),
      formular([codeFeld('Einladungscode'), safeName(), ...neuesSafePasswort()], senden('Safe öffnen'), (f) => setzeZugang('invite', f, 'Der Einladungscode stimmt nicht.'))];
  }
  return [oben('Du hast noch keinen Zugang', 'Lass dich von jemandem einladen, der den Safe öffnen kann.'), notfall];
}

// ---------- Offen ----------
const fuerText = (dok) => (dok.member === 'alle' ? 'Ganze Familie' : personen([dok.member])[0]?.name || '');
function monateSpaeter(tag, n) {
  const [j, m, t] = tag.split('-').map(Number);
  return alsTag(new Date(j, m - 1 + n, Math.min(t, new Date(j, m + n, 0).getDate())));
}
// { text, bald } zum Ablaufdatum. "bald" sind die letzten drei Monate und alles Abgelaufene.
function ablauf(dok) {
  if (!dok.expires) return null;
  const heute = alsTag(new Date());
  if (dok.expires < heute) return { text: `abgelaufen seit ${vollesDatum(dok.expires)}`, bald: true };
  if (dok.expires > monateSpaeter(heute, 3)) return { text: `gültig bis ${vollesDatum(dok.expires)}`, bald: false };
  const tage = Math.round((alsDatum(dok.expires) - alsDatum(heute)) / 864e5);
  return { text: `läuft ${tage === 0 ? 'heute' : tage === 1 ? 'morgen' : tage < 14 ? `in ${tage} Tagen` : `in ${Math.round(tage / 7)} Wochen`} ab`, bald: true };
}
const kategorieText = (id) => SAFE_KATEGORIEN.find(([k]) => k === id)?.[1] || 'Sonstiges';

function safeListe() {
  const liste = h('div', { class: 'stapel' });
  const suche = h('input', { type: 'search', 'aria-label': 'Im Safe suchen', placeholder: 'Im Safe suchen', maxlength: 100, autocomplete: 'off', value: tresor.suche, oninput: () => { tresor.suche = suche.value; zeichne(); } });
  function zeichne() {
    const worte = falte(tresor.suche).split(/\s+/).filter(Boolean);
    const treffer = tresor.docs.filter((d) => { const text = falte([d.title, d.note, kategorieText(d.category), fuerText(d), ...d.files.map((f) => f.name)].join(' ')); return worte.every((w) => text.includes(w)); });
    ersetze(liste, !tresor.docs.length ? h('p', { class: 'leise' }, 'Der Safe ist leer. Lege oben mit „Neu“ das erste Dokument hinein.') : !treffer.length ? h('p', { class: 'leise' }, 'Nichts gefunden.')
      : SAFE_KATEGORIEN.map(([id, name]) => {
        const teile = treffer.filter((d) => d.category === id || (id === 'sonstiges' && !SAFE_KATEGORIEN.some(([k]) => k === d.category))).sort((a, b) => a.title.localeCompare(b.title, 'de'));
        return teile.length > 0 && h('section', { class: 'gruppe' }, h('h2', {}, name), h('ul', { class: 'zeilen' }, teile.map((d) => h('li', {}, h('button', { class: 'liste', type: 'button', id: `safe-${d.id}`, 'aria-current': d.id === tresor.docId && 'true', onclick: () => oeffneDokument(d.id) },
          h('span', { class: 'eintrag' }, h('b', {}, d.title), h('small', { class: ablauf(d)?.bald ? 'ueberfaellig' : null }, satz([fuerText(d), ablauf(d)?.text || (d.files.length > 0 && anzahlText(d.files.length, 'Datei', 'Dateien'))]))), symbol('rechts'))))));
      }));
  }
  zeichne();
  return { zeichne, teile: [
    h('div', { class: 'safeoffen' }, h('span', {}, 'Offen. Schließt sich nach 3 Minuten ohne Tippen.'), h('button', { class: 'knopf text', type: 'button', id: 'safe-schliessen', onclick: () => schliesseSafe() }, 'Safe schließen')),
    h('div', { class: 'suchzeile' }, symbol('suche'), suche), liste,
    !tresor.info?.passkey && kannPasskey() && h('button', { class: 'knopf breit', type: 'button', id: 'safe-passkey-ein', onclick: passkeyFuerSafe }, symbol('schloss'), 'Künftig mit Passkey öffnen'),
    h('button', { class: 'knopf text breit', type: 'button', onclick: zugangDialog }, 'Zugang verwalten')] };
}
function oeffneDokument(id) {
  tresor.docId = id;
  zeige();
  scrollTo(0, 0);
  fokusLinks(id && `safe-${id}`);
}

function safeDokument() {
  const titel = h('h1', {});
  const inhalt = h('div', { class: 'stapel' });
  const dok = () => tresor.docs.find((d) => d.id === tresor.docId);
  zustand.neuZeichnen = () => {
    const d = dok();
    if (!d) return tresor.docId && oeffneDokument(null);
    titel.textContent = d.title;
    ersetze(inhalt, d.kaputt && h('p', { class: 'meldung warnung' }, 'Dieses Dokument lässt sich nicht entschlüsseln. Vielleicht ist es beschädigt.'),
      angabe('Kategorie', kategorieText(d.category)), angabe('Für', fuerText(d)),
      d.expires && h('div', {}, h('p', { class: 'name' }, 'Gültig bis'), h('p', { class: ablauf(d).bald ? 'ueberfaellig' : null }, satz([vollesDatum(d.expires), ablauf(d).bald && !ablauf(d).text.startsWith('abgelaufen') && ablauf(d).text, ablauf(d).text.startsWith('abgelaufen') && 'abgelaufen']))),
      d.expires && angabe('Erinnerung', SAFE_ERINNERUNGEN.find(([w]) => w === (d.remind || ''))?.[1]), angabe('Notiz', d.note),
      d.files.length > 0 && h('section', { class: 'gruppe' }, h('h2', {}, 'Dateien'), h('ul', { class: 'zeilen' }, d.files.map((f) => anhangZeile({ ...f, oeffne: () => zeigeSafeDatei(d, f) }))),
        h('p', { class: 'leise' }, 'Beim Teilen oder Sichern entsteht eine unverschlüsselte Kopie außerhalb des Safes.')),
      h('button', { class: 'knopf breit nurschmal', type: 'button', onclick: () => schliesseSafe() }, 'Safe schließen'));
  };
  zustand.neuZeichnen();
  return [h('button', { class: 'zurueck nurschmal', type: 'button', onclick: () => oeffneDokument(null) }, symbol('links'), 'Safe'),
    h('header', { class: 'kopf' }, mitHilfe(titel, 'h-safe'), h('button', { class: 'knopf', type: 'button', onclick: () => dokumentDialog(dok()) }, 'Bearbeiten')), inhalt];
}

function dokumentDialog(dok) {
  const uid = dok?.uid || hexVon(zufall(16));
  const dateien = anhangFeld((dok?.files || []).map((f) => ({ ...f, oeffne: () => zeigeSafeDatei({ uid }, f) })), {
    titel: 'Dateien', beiAuswahl: () => { tresor.auswahl = true; },
    async lade(f) {
      f.fid ||= hexVon(zufall(16));
      const daten = await verschluessle(tresor.key, await f.blob.arrayBuffer(), `safe-file:${uid}:${f.fid}`);
      f.id = (await safeApi('POST', 'files', new Blob([daten], { type: 'application/octet-stream' }))).id;
    },
  });
  const auswahl = (text, name, werte, wert) => h('label', { class: 'feld' }, feldName(text), h('select', { name }, werte.map(([id, t]) => h('option', { value: id, selected: String(id) === String(wert) }, t))));
  const erinnerung = auswahl('Erinnerung', 'remind', SAFE_ERINNERUNGEN, dok?.expires ? dok.remind || '' : '3,1');
  const erinnerungHinweis = h('small', { role: 'status' });
  erinnerung.append(erinnerungHinweis);
  const bis = mitLeeren(feld('Gültig bis (freiwillig)', { name: 'expires', type: 'date', value: dok?.expires || '', onchange: () => stelleEin() }));
  function stelleEin() {
    const tag = bis.querySelector('input').value;
    const monate = erinnerung.querySelector('select').value;
    erinnerung.hidden = !tag;
    if (!tag) return;
    const vorbei = monate && monate.split(',').every((n) => monateSpaeter(tag, -Number(n)) <= alsTag(new Date()));
    erinnerungHinweis.textContent = !monate ? '' : vorbei ? 'Dieser Zeitpunkt ist schon vorbei, es kommt keine Nachricht mehr.' : 'Um 8 Uhr an alle mit Zugang. Die Nachricht nennt das Dokument nicht. Der Server kennt nur das Datum.';
  }
  erinnerung.querySelector('select').addEventListener('change', stelleEin);
  stelleEin();
  const d = safeDialog(dialog(dok ? 'Dokument bearbeiten' : 'Neues Dokument', [
    formular([
      feld('Titel', { name: 'title', required: true, maxlength: 80, autocomplete: 'off', autofocus: !dok && desktop.matches, value: dok?.title || '', placeholder: 'z. B. Reisepass' }),
      auswahl('Kategorie', 'category', SAFE_KATEGORIEN, dok?.category || 'ausweise'),
      auswahl('Für wen?', 'member', [['', 'Niemand bestimmtes'], ['alle', 'Ganze Familie'], ...zustand.members.map((m) => [m.id, m.name])], dok?.member ?? ''), bis, erinnerung,
      h('label', { class: 'feld' }, feldName('Notiz'), h('textarea', { name: 'note', rows: 3, maxlength: 2000 }, dok?.note || '')), dateien.feld,
    ], senden('Verschlüsselt speichern'), (f) => waehrend(async () => {
      const { key } = tresor;
      const files = (await dateien.werte()).map(({ id, fid, name, type, size }) => ({ id, fid, name, type, size }));
      const angaben = { title: f.title.trim(), category: f.category, member: f.member === 'alle' ? 'alle' : Number(f.member) || null, note: f.note.trim(), expires: f.expires || null, remind: (f.expires && f.remind) || null, files };
      const data = zuBase64(await verschluessle(key, bytesVon(JSON.stringify(angaben)), `safe-doc:${uid}`));
      const daten = { data, expires: angaben.expires, remind: angaben.remind, files: files.map((x) => x.id), ...(dok ? { version: dok.version } : { uid }) };
      const antwort = await safeApi(dok ? 'PUT' : 'POST', dok ? `docs/${dok.id}` : 'docs', daten);
      d.close();
      await ladeDokumente();
      melde('Verschlüsselt gespeichert.');
      if (dok) zustand.neuZeichnen(); else oeffneDokument(antwort.id);
    })),
    dok && h('button', { class: 'knopf gefahr breit', type: 'button', onclick: async () => {
      if (!confirm(`„${dok.title}“ mit allen Dateien aus dem Safe löschen? Das lässt sich nicht rückgängig machen.`)) return;
      try { await safeApi('DELETE', `docs/${dok.id}`); d.close(); await ladeDokumente(); oeffneDokument(null); melde('Gelöscht.'); } catch (err) { melde(err.message); }
    } }, 'Dokument löschen'),
  ].filter(Boolean), 'Abbrechen', 'h-safe'));
  d.addEventListener('close', dateien.raeumeAuf);
}

// ---------- Zugang ----------
async function zugangDialog() {
  const inhalt = h('div', { class: 'stapel' }, h('p', { class: 'leise' }, 'Wird geladen …'));
  const d = safeDialog(dialog('Zugang zum Safe', [inhalt,
    kannPasskey() && h('button', { class: 'knopf breit', type: 'button', onclick: () => { d.close(); passkeyFuerSafe(); } }, tresor.info.passkey ? 'Weiteren Passkey zum Öffnen einrichten' : 'Künftig mit Passkey öffnen'),
    tresor.info.passkey && h('button', { class: 'knopf breit', type: 'button', onclick: async () => {
      if (!confirm('Den Safe auf allen deinen Geräten nicht mehr mit Passkey öffnen? Dein Safe-Passwort gilt weiter.')) return;
      try { await safeApi('DELETE', 'passkeys'); d.close(); await ladeSafe(); zeigeSafe(); melde('Der Safe öffnet sich nur noch mit dem Safe-Passwort.'); } catch (err) { melde(err.message); }
    } }, 'Öffnen mit Passkey ausschalten'),
    h('button', { class: 'knopf breit', type: 'button', onclick: passwortAendern }, 'Safe-Passwort ändern'),
    h('button', { class: 'knopf breit', type: 'button', onclick: neuerNotfallcode }, 'Neuen Notfallcode erstellen'),
    h('p', { class: 'leise' }, 'Zugang gibt, wer den Safe selbst öffnen kann. Kinder können keinen bekommen.')], 'Schließen', 'h-safe'));
  const TEXTE = { member: 'Hat Zugang', invited: 'Eingeladen, noch nicht eingerichtet', none: 'Kein Zugang' };
  async function zeichne() {
    try {
      const { access } = await safeApi('GET', 'access');
      ersetze(inhalt, h('ul', { class: 'zeilen' }, access.map(({ id, state }) => {
        const [m] = personen([id]);
        const ich = id === zustand.me.id;
        return m && h('li', { class: 'anhang wartung' }, h('div', { class: 'liste' }, kreis(m), h('span', { class: 'eintrag' }, h('b', {}, m.name), h('small', {}, ich ? 'Du, eigenes Safe-Passwort' : TEXTE[state]))),
          !ich && (state === 'member' ? h('button', { class: 'knopf', type: 'button', onclick: () => entziehe(m, 'Zugang entziehen? Was schon gesichert oder geteilt wurde, bleibt.') }, 'Entziehen')
            : h('button', { class: 'knopf', type: 'button', onclick: () => ladeEin(m) }, state === 'invited' ? 'Neuer Code' : 'Einladen')));
      })));
    } catch (err) { ersetze(inhalt, h('p', { class: 'meldung fehler', role: 'alert' }, err.message)); }
  }
  async function entziehe(m, frage) {
    if (!confirm(`${m.name} den ${frage}`)) return;
    try { await safeApi('DELETE', `access/${m.id}`); melde('Zugang entzogen.'); } catch (err) { melde(err.message); }
    await zeichne();
  }
  function ladeEin(m) {
    const inhaltEin = h('div', { class: 'stapel' });
    ersetze(inhaltEin, h('p', { class: 'leise' }, `${m.name} bekommt einen Code von dir und wählt damit ein eigenes Safe-Passwort.`),
      formular([safeName(), safePasswort('Dein Safe-Passwort')], senden('Einladungscode erstellen'), async (f) => {
        const code = neuerCode(16);
        await safeApi('POST', 'access', { memberId: m.id, key: await verpacke(await rohSchluessel(f.safe), code, 'invite') });
        ersetze(inhaltEin, h('p', {}, `Einladungscode für ${m.name}`), codeAnzeige(code), kopierKnopf(code),
          h('p', { class: 'leise' }, `Gilt 24 Stunden und einmal. Gib ihn am besten persönlich weiter. ${m.name} öffnet damit „Safe“, am Handy unter „Mehr“.`));
        await zeichne();
      }));
    safeDialog(dialog(`${m.name} einladen`, inhaltEin, 'Schließen', 'h-safe'));
  }
  zeichne();
  return d;
}
function passkeyFuerSafe() {
  if (!zustand.me.hasPasskey) return passkeyEinrichten(() => { if (tresor.key) passkeyFuerSafe(); });
  const d = safeDialog(dialog('Safe mit Passkey öffnen', [
    h('p', { class: 'leise' }, `Danach öffnest du den Safe mit ${biometrie()}. Safe-Passwort und Notfallcode gelten weiter.`),
    h('p', { class: 'meldung warnung' }, h('b', {}, 'Wer den Code deines Geräts kennt, kann dann auch den Safe öffnen.'), ' Kennen ihn zum Beispiel deine Kinder, bleib besser beim Safe-Passwort.'),
    formular([safeName(), safePasswort('Dein Safe-Passwort')], senden('Mit Passkey einrichten'), async (f) => {
      const roh = await rohSchluessel(f.safe);
      const { passkeys } = await api('GET', 'safe/passkeys');
      if (!passkeys.length) throw new Error('Du hast noch keinen Passkey. Richte ihn unter „Ich“ ein.');
      const { id, geheim } = await passkeyGeheimnis(passkeys.map((p) => p.id));
      const salt = zufall(16);
      await safeApi('POST', 'passkeys', { id, key: { salt: zuBase64(salt), data: zuBase64(await verschluessle(await ausGeheimnis(geheim, salt), roh, 'safe-key:passkey')) } });
      d.close();
      await ladeSafe();
      zeigeSafe();
      melde('Der Safe öffnet sich jetzt mit Passkey.');
    })], 'Abbrechen', 'h-safe'));
}
function passwortAendern() {
  const d = safeDialog(dialog('Safe-Passwort ändern', formular([safeName(), safePasswort('Bisheriges Safe-Passwort'), ...neuesSafePasswort()], senden('Safe-Passwort ändern'), async (f) => {
    pruefeNeues(f);
    await safeApi('PUT', 'key', { key: await verpacke(await rohSchluessel(f.safe), f.neu, 'member') });
    d.close();
    melde('Safe-Passwort geändert.');
  }), 'Abbrechen', 'h-safe'));
}
function neuerNotfallcode() {
  const d = safeDialog(dialog('Neuer Notfallcode', [h('p', { class: 'leise' }, 'Der bisherige Code gilt danach nicht mehr.'),
    formular([safeName(), safePasswort('Dein Safe-Passwort')], senden('Weiter'), async (f) => {
      const roh = await rohSchluessel(f.safe);
      d.close();
      safeDialog(notfallDialog('Neuer Notfallcode', 'Neuen Code aktivieren', async (code) => {
        await safeApi('PUT', 'recovery', { key: await verpacke(roh, code, 'recovery') });
        melde('Der neue Notfallcode gilt.');
      }));
    })], 'Abbrechen', 'h-safe'));
}
