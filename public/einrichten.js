'use strict';
// Eine neue, leere App aus einem Backup einrichten, statt ein erstes Konto anzulegen.
function einrichtenAusBackup(code = '') {
  const inhalt = h('div', { class: 'stapel' });
  const d = dialog('Aus einem Backup einrichten', inhalt, 'Abbrechen', 'h-einrichten');
  let token = null;
  let zu = false;
  let sperre = false;
  d.addEventListener('cancel', (e) => { if (sperre) e.preventDefault(); });
  d.addEventListener('close', () => { zu = true; if (token) api('POST', 'setup/backup/cancel', { token }).catch(() => {}); });
  const stand = h('p', { class: 'leise', role: 'status' });
  const zeige = (text) => (anteil) => { if (zu) throw new Error('Abgebrochen.'); stand.textContent = `${text} (${Math.round(anteil * 100)} %)`; };
  const setzeFokus = () => inhalt.querySelector('input:not(.verdeckt), select, button')?.focus();

  const feldCode = feld('Einrichtungscode', { name: 'code', inputmode: 'numeric', autocomplete: 'off', required: true, value: code }, code ? 'Aus deiner Einladung übernommen.' : 'Acht Ziffern aus deiner Einladung oder aus dem Fenster des Servers.');
  function start(fehler) {
    ersetze(inhalt, h('p', {}, 'Danach ist alles aus dem Backup da: Termine, Listen, Bilder, Mitglieder und ihre Passwörter.'),
      h('p', { class: 'leise' }, 'Du brauchst die ZIP-Datei oder den Ordner und ein Konto von damals, das die Familie verwalten durfte.'),
      fehler && h('p', { class: 'meldung fehler', role: 'alert' }, fehler), feldCode, backupWahl(ladeHoch));
  }
  async function ladeHoch(x) {
    const eingabe = feldCode.querySelector('input');
    if (!eingabe.reportValidity()) return;
    ersetze(inhalt, stand);
    stand.textContent = 'Das Backup wird hochgeladen …';
    try {
      ({ token } = await api('POST', 'setup/backup', { code: eingabe.value, createdAt: x.createdAt }));
      const name = x.datenbank.pfad.split('/').at(-1);
      if (x.schluessel) await schickeHoch(token, 'schluessel.json', await x.schluessel.hole(), () => {}, 'setup/backup/part');
      await schickeHoch(token, name, await x.datenbank.hole(), zeige('Backup wird hochgeladen'), 'setup/backup/part');
      if (!zu) anmelden(x, name === 'stand.bin');
    } catch (err) { if (!zu) start(err.message); }
  }

  function anmelden(x, verschluesselt) {
    ersetze(inhalt, h('p', {}, 'Stand des Backups: ', h('b', {}, x.createdAt ? zeitpunktText(x.createdAt) : 'unbekannt')),
      h('p', { class: 'leise' }, verschluesselt ? 'Das Backup ist verschlüsselt. Dein Passwort von damals öffnet es.' : 'Melde dich mit deinem Konto von damals an.'),
      formular([feld('Benutzername', { ...FELD_BENUTZER, required: true }), feld('Passwort', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }, 'Beides so, wie es zur Zeit des Backups war.')],
        senden('Backup öffnen'), async (f) => bilder(x, (await api('POST', 'setup/backup/open', { token, ...f })).preview)),
      verschluesselt && h('button', { class: 'knopf text breit', type: 'button', onclick: () => mitCode(x) }, 'Stattdessen Notfallcode benutzen'));
    setzeFokus();
  }
  function mitCode(x) {
    ersetze(inhalt, h('p', { class: 'leise' }, 'Der Notfallcode der App, der zur Zeit des Backups galt. Nicht der für den Dokumentensafe.'),
      formular([codeFeld('Notfallcode')], senden('Code prüfen'), async (f) => {
        const { members } = await api('POST', 'setup/backup/open', { token, recoveryCode: f.code });
        const auswahl = h('select', { name: 'id' }, members.map((k) => h('option', { value: k.id }, `${k.name} (${k.username})`)));
        ersetze(inhalt, h('p', { class: 'leise' }, 'Der Code stimmt. Wähle ein neues Passwort für dein Konto.'),
          formular([h('label', { class: 'feld' }, feldName('Konto'), auswahl), feld('Neues Passwort', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10, required: true }, 'Mindestens 10 Zeichen.')],
            senden('Backup öffnen'), async (g) => bilder(x, (await api('POST', 'setup/backup/open', { token, recoveryCode: f.code, id: Number(g.id), password: g.password })).preview)));
        setzeFokus();
      }), h('button', { class: 'knopf text breit', type: 'button', onclick: () => anmelden(x, true) }, 'Doch mit Passwort'));
    setzeFokus();
  }

  // Welche Anhaenge dazugehoeren, weiss der Server erst, wenn das Backup offen ist.
  async function bilder(x, v) {
    const da = v.missing.map((n) => [n, x.anhang(n)]).filter(([, f]) => f);
    ersetze(inhalt, stand);
    try {
      for (const [i, [n, f]] of da.entries()) await schickeHoch(token, n, await f.hole(), zeige(`Anhang ${i + 1} von ${da.length} wird hochgeladen`), 'setup/backup/part');
      if (!zu) pruefen(v, v.missing.length - da.length);
    } catch (err) { if (!zu) ersetze(inhalt, h('p', { class: 'meldung fehler', role: 'alert' }, err.message), h('button', { class: 'knopf breit', type: 'button', onclick: () => bilder(x, v) }, 'Noch einmal versuchen')); }
  }
  function pruefen(v, fehlen) {
    const zeilen = VERGLEICH_TEXTE.filter(([k]) => k !== 'members' && v.counts[k]).map(([k, eins, viele]) => h('li', {}, anzahlText(v.counts[k], eins, viele)));
    ersetze(inhalt, h('p', {}, 'Stand des Backups: ', h('b', {}, v.createdAt ? zeitpunktText(v.createdAt) : 'unbekannt')),
      h('section', { class: 'gruppe' }, h('h2', {}, 'Das steckt darin'), h('ul', { class: 'punkte' }, h('li', {}, `${anzahlText(v.members.length, 'Mitglied', 'Mitglieder')}: ${v.members.join(', ')}`), zeilen)),
      fehlen > 0 && h('p', { class: 'meldung warnung' }, `${anzahlText(fehlen, 'Anhang fehlt', 'Anhänge fehlen')} in diesem Backup und ${fehlen === 1 ? 'lässt' : 'lassen'} sich danach nicht öffnen.`),
      v.safe && h('p', { class: 'meldung' }, 'Für den Dokumentensafe gelten weiter die Safe-Passwörter und der Safe-Notfallcode von damals.'),
      h('p', { class: 'leise' }, 'Die anderen melden sich danach mit ihrem bisherigen Passwort neu an und schalten die Benachrichtigungen wieder ein. Läuft die alte App noch, stoppe sie, sonst kommen Erinnerungen doppelt.'),
      formular([], senden('App mit diesem Backup einrichten'), async () => {
        sperre = true;
        try {
          const { recoveryCode } = await api('POST', 'setup/backup/finish', { token });
          token = null;
          if (location.hash) history.replaceState(null, '', '/');
          d.close();
          await starte();
          if (recoveryCode) appCodeDialog(recoveryCode); else melde('Die App ist eingerichtet.');
        } finally { sperre = false; }
      }));
    setzeFokus();
  }
  start();
}
