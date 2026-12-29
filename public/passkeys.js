'use strict';
// Passkeys: anmelden und bestaetigen mit Face ID, Fingerabdruck oder Geraetecode.

const kannPasskey = () => isSecureContext && Boolean(window.PublicKeyCredential);
const passkeyGeraet = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : istIos ? 'iPad' : istAndroid ? 'Android' : /Mac/.test(navigator.platform) ? 'Mac' : /Win/.test(navigator.platform) ? 'Windows' : 'Dieses Gerät');

// Solange das Fenster des Geraets offen ist, wartet die App auf einen Menschen, nicht auf das Netz.
const amGeraet = { an: false, bis: 0 };
async function passkeyAufruf(art, optionen) {
  amGeraet.an = true;
  try { return await navigator.credentials[art]({ publicKey: optionen }); } catch (err) {
    if (err.name === 'InvalidStateError') throw new Error('Auf diesem Gerät gibt es schon einen Passkey für dich.');
    if (err.name === 'NotAllowedError' || err.name === 'AbortError') throw new Error('Abgebrochen oder nicht erkannt. Es wurde nichts geändert.');
    if (['NotReadableError', 'TimeoutError', 'UnknownError', 'OperationError'].includes(err.name)) throw new Error('Das Gerät hat nicht rechtzeitig geantwortet. Es wurde nichts geändert, versuche es noch einmal.');
    throw new Error(`Dieses Gerät kann hier keinen Passkey benutzen (${err.name}).`);
  } finally { Object.assign(amGeraet, { an: false, bis: Date.now() }); }
}
const passkeyIds = (ids) => ids.map((id) => ({ type: 'public-key', id: bytes(id) }));

// Passkeys, die auf diesem Geraet entstanden sind. Solche "nur auf diesem Geraet" findet Android nur, wenn die App ihre Nummer nennt.
// Die Nummer ist kein Geheimnis, ohne das Geraet nuetzt sie nichts.
const lokalePasskeys = () => { try { const l = JSON.parse(localStorage.getItem('passkeys-hier')); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const merkePasskeys = (liste) => { try { if (liste.length) localStorage.setItem('passkeys-hier', JSON.stringify(liste.slice(-10))); else localStorage.removeItem('passkeys-hier'); } catch { /* dann ohne */ } };
let ohneListe = false; // nach einem Fehlschlag darf das Geraet beim naechsten Mal selbst suchen

// Android kennt kein Face ID.
const biometrie = () => (istAndroid ? 'Fingerabdruck, Gesicht oder Gerätecode' : 'Face ID, Fingerabdruck oder Gerätecode');

// Laesst das Geraet unterschreiben. "login" oder "confirm".
async function unterschreibe(zweck) {
  const { challenge, ids = [] } = await api('POST', 'passkeys/options', { purpose: zweck });
  const hier = zweck === 'login' && !ohneListe ? lokalePasskeys() : [];
  let c;
  try { c = await passkeyAufruf('get', { challenge: bytes(challenge), userVerification: 'required', timeout: 120000, allowCredentials: passkeyIds(ids.length ? ids : hier) }); } catch (err) {
    ohneListe = hier.length > 0;
    throw err;
  }
  return { id: b64(c.rawId), clientData: b64(c.response.clientDataJSON), authData: b64(c.response.authenticatorData), signature: b64(c.response.signature) };
}
// Sagt dem Geraet, dass die App diesen Passkey nicht mehr kennt. Nicht jeder Browser kann das.
const vergissPasskey = (credentialId) => {
  merkePasskeys(lokalePasskeys().filter((id) => id !== credentialId));
  window.PublicKeyCredential?.signalUnknownCredential?.({ rpId: location.hostname, credentialId })?.catch(() => {});
};

async function anmeldenMitPasskey() {
  const credential = await unterschreibe('login');
  try { await api('POST', 'passkeys/login', { credential }); } catch (err) {
    if (err.status === 404) vergissPasskey(credential.id);
    throw err;
  }
}
// Steht unter der Anmeldung, sobald es in der Familie einen Passkey gibt.
function passkeyAnmeldung() {
  if (!zustand.passkeys || !kannPasskey()) return null;
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const knopf = h('button', { class: 'knopf breit', type: 'button', id: 'mit-passkey', onclick: async () => {
    fehler.textContent = '';
    knopf.disabled = true;
    try { await anmeldenMitPasskey(); await starte(); bieteEinfuehrungAn(); } catch (err) { fehler.textContent = err.message; } finally { knopf.disabled = false; }
  } }, symbol('schloss'), 'Mit Passkey anmelden');
  return h('div', { class: 'gruppe' }, knopf, h('small', {}, `Mit ${biometrie()}.`), fehler);
}

// Feld fuer das eigene Passwort. Wer einen Passkey hat, kann stattdessen damit bestaetigen.
// nimm() liefert, was der Server braucht, und verbraucht die Bestaetigung: Sie gilt nur einmal.
function passwortFeld() {
  const label = feld('Dein Passwort', { name: 'password', type: 'password', autocomplete: 'current-password', required: true, maxlength: 200 });
  const eingabe = label.querySelector('input');
  const el = h('div', { class: 'stapel' }, label);
  let bestaetigung = null;
  el.fertig = () => Boolean(bestaetigung || eingabe.value);
  el.nimm = () => { const d = bestaetigung ? { passkey: bestaetigung } : { password: eingabe.value }; if (bestaetigung) setze(null); return d; };
  el.leere = () => { eingabe.value = ''; setze(null); };
  let setze = () => {};
  if (!zustand.me.hasPasskey || !kannPasskey()) return el;
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const stand = h('p', { class: 'meldung', role: 'status' });
  const knopf = h('button', { class: 'knopf breit', type: 'button', onclick: async () => {
    fehler.textContent = '';
    knopf.disabled = true;
    try { setze(await unterschreibe('confirm')); } catch (err) { fehler.textContent = err.message; } finally { knopf.disabled = false; }
  } }, symbol('schloss'), 'Statt Passwort: Passkey benutzen');
  setze = (neu) => {
    bestaetigung = neu;
    label.hidden = knopf.hidden = Boolean(neu);
    eingabe.disabled = Boolean(neu);
    stand.textContent = neu ? 'Mit Passkey bestätigt. Gilt fünf Minuten.' : '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  el.append(knopf, stand, fehler);
  return el;
}

// ---------- Unter "Ich" ----------
function passkeyEinrichten(danach) {
  const passwort = passwortFeld();
  // Ohne Google- oder Samsung-Konto bietet Android sonst nur einen Sicherheitsschluessel ueber NFC oder USB an.
  const nurHier = istAndroid && h('div', { class: 'karte zugang' }, schalterzeile({ name: 'local' }, 'Nur auf diesem Gerät speichern', 'Einschalten, wenn das Handy nach einem Sicherheitsschlüssel fragt. Geht ohne Google- oder Samsung-Konto. Auf einem neuen Handy richtest du den Passkey neu ein.'));
  const d = dialog('Passkey einrichten', formular([
    h('p', { class: 'leise' }, `Danach meldest du dich mit ${biometrie()} an. Dein Passwort gilt weiter.`),
    h('p', { class: 'meldung warnung' }, 'Wer den Code deines Geräts kennt, kommt damit auch in dein Konto.'), passwort, nurHier,
  ].filter(Boolean), senden('Passkey einrichten'), async (f) => {
    const { challenge, ids, user } = await api('POST', 'passkeys/options', { purpose: 'register', ...passwort.nimm() });
    const c = await passkeyAufruf('create', {
      challenge: bytes(challenge), rp: { name: 'Family App' }, user: { ...user, id: bytes(user.id) }, timeout: 120000, attestation: 'none', extensions: { prf: {} },
      pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: 'public-key', alg })), excludeCredentials: passkeyIds(ids),
      authenticatorSelection: f.local ? { authenticatorAttachment: 'platform', residentKey: 'discouraged', requireResidentKey: false, userVerification: 'required' }
        : { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    });
    const r = c.response;
    await api('POST', 'passkeys', { name: passkeyGeraet(), credential: { id: b64(c.rawId), clientData: b64(r.clientDataJSON), attestation: b64(r.attestationObject) } });
    if (f.local) merkePasskeys([...lokalePasskeys(), b64(c.rawId)]);
    zustand.me.hasPasskey = true;
    d.close();
    melde('Passkey eingerichtet.');
    danach();
  }), 'Abbrechen', 'h-passkey');
}

function bereichPasskeys() {
  const inhalt = h('div', { class: 'stapel' }, h('p', { class: 'leise' }, 'Wird geladen …'));
  const datum = (ms) => vollesDatum(alsTag(new Date(ms)));
  async function zeichne() {
    let liste;
    try { liste = (await api('GET', 'passkeys')).passkeys; } catch (err) { return ersetze(inhalt, h('p', { class: 'leise' }, err.message), h('button', { class: 'knopf breit', type: 'button', onclick: () => { ersetze(inhalt, h('p', { class: 'leise' }, 'Wird geladen …')); zeichne(); } }, 'Noch einmal versuchen')); }
    zustand.me.hasPasskey = liste.length > 0;
    if (liste.length) zustand.passkeys = true;
    const loesche = async (p) => {
      if (!confirm(`Passkey „${p.name}“ löschen? Damit kann sich dann niemand mehr anmelden oder den Safe öffnen. Deine Passwörter gelten weiter.`)) return;
      try { vergissPasskey((await api('DELETE', `passkeys/${p.id}`)).credentialId); melde('Passkey gelöscht.'); } catch (err) { melde(err.message); }
      zeichne();
    };
    ersetze(inhalt,
      liste.length > 0 ? h('ul', { class: 'zeilen' }, liste.map((p) => h('li', { class: 'anhang' },
        h('div', { class: 'liste' }, symbol('schloss'), h('span', { class: 'eintrag' }, h('b', {}, p.name), h('small', {}, p.lastUsed ? `Zuletzt benutzt: ${datum(p.lastUsed)}` : `Eingerichtet: ${datum(p.createdAt)}`))),
        h('button', { class: 'mehr', type: 'button', 'aria-label': `Passkey ${p.name} löschen`, onclick: () => loesche(p) }, symbol('weg')))))
        : h('p', {}, `Melde dich mit ${biometrie()} an, ohne dein Passwort zu tippen.`),
      kannPasskey() ? h('button', { class: 'knopf breit', type: 'button', id: 'passkey-neu', onclick: () => passkeyEinrichten(zeichne) }, 'Passkey einrichten')
        : h('p', { class: 'leise' }, 'Auf diesem Gerät oder ohne HTTPS geht das nicht.'));
  }
  zeichne();
  return h('section', { class: 'gruppe', id: 'passkeys' }, mitHilfe(h('h2', {}, 'Passkeys'), 'h-passkey'), h('div', { class: 'karte' }, inhalt));
}
