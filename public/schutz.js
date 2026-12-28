'use strict';
// Verschluesselte Instanz: Hinweis auf der Anmeldung, Notfallcode der App und der Bereich in der Verwaltung.
// Der Notfallcode des Dokumentensafes ist ein eigener, siehe safe.js.
const sperrHinweis = () => zustand.locked && h('p', { class: 'meldung', role: 'status', id: 'gesperrt' }, h('b', {}, 'Die App ist gesperrt.'), ' Der Server wurde neu gestartet. Melde dich mit deinem Passwort an, dann geht es für alle weiter.');
const notfallAnmeldung = () => zustand.encrypted && h('button', { class: 'knopf text breit', type: 'button', id: 'notfall-anmelden', onclick: notfallAnmelden }, 'Mit Notfallcode anmelden');

function notfallAnmelden() {
  const inhalt = h('div', { class: 'stapel' });
  const d = dialog('Mit Notfallcode anmelden', inhalt, 'Abbrechen', 'h-schutz');
  const waehle = (code, konten) => {
    const auswahl = h('select', { name: 'id' }, konten.map((k) => h('option', { value: k.id }, `${k.name} (${k.username})`)));
    const benutzer = h('input', { class: 'verdeckt-text', type: 'text', autocomplete: 'username', value: konten[0].username, readonly: true, tabindex: -1, 'aria-hidden': 'true' });
    auswahl.addEventListener('change', () => { benutzer.value = konten.find((k) => k.id === Number(auswahl.value)).username; });
    ersetze(inhalt, h('p', { class: 'leise' }, 'Der Code stimmt. Wähle ein neues Passwort. Bisherige Anmeldungen und Passkeys dieses Kontos gelten danach nicht mehr.'),
      formular([h('label', { class: 'feld' }, feldName('Konto'), auswahl), benutzer,
        feld('Neues Passwort', { name: 'password', type: 'password', autocomplete: 'new-password', minlength: 10, required: true }, 'Mindestens 10 Zeichen.')],
      senden('Passwort setzen und anmelden'), async (f) => {
        await api('POST', 'emergency', { code, id: Number(f.id), password: f.password });
        d.close();
        await starte();
      }));
    inhalt.querySelector('select').focus();
  };
  ersetze(inhalt, h('p', { class: 'leise' }, 'Gib den Notfallcode der App vom Ausdruck ein, nicht den für den Dokumentensafe.'),
    formular([codeFeld('Notfallcode')], senden('Code prüfen'), async (f) => { waehle(f.code, (await api('POST', 'emergency', { code: f.code })).members); }));
}

// Zeigt einen Code, der schon gilt. "danach" laeuft, sobald der Dialog zu ist.
function appCodeDialog(code, danach = () => {}) {
  const d = dialog('Notfallcode der App', [
    h('p', {}, 'Eure Daten liegen verschlüsselt auf dem Server. Mit diesem Code kommst du wieder hinein, wenn niemand mehr ein Passwort weiß.'), codeAnzeige(code),
    h('p', { class: 'meldung warnung' }, h('b', {}, 'Diesen Code zeigt die App nur jetzt.'), ' Ohne Passwort, angemeldetes Gerät und Code sind alle Daten für immer verloren. Auch wer den Server betreibt, kann dann nicht helfen.'),
    h('button', { class: 'knopf breit', type: 'button', onclick: () => druckeCode(code, 'Family App: Notfallcode der App', 'Damit lässt sich die App öffnen, wenn niemand mehr ein Passwort weiß.') }, 'Drucken'), kopierKnopf(code),
    formular([h('div', { class: 'karte zugang' }, schalterzeile({ name: 'verwahrt', required: true }, 'Der Code liegt an einem sicheren Ort', 'Auf Papier, nicht als Foto auf dem Handy'))], senden('Fertig'), async () => {
      await api('POST', 'recovery/confirm', { code });
      zustand.recoveryOpen = false;
      d.close();
      zustand.neuZeichnen();
    }),
  ], 'Später', 'h-schutz');
  d.addEventListener('close', danach);
}

const codeHinweis = () => zustand.recoveryOpen && h('section', { class: 'meldung warnung stapel', id: 'code-offen' }, h('p', {}, h('b', {}, 'Der Notfallcode der App ist noch nicht verwahrt.'), ' Ohne ihn können eure Daten verloren gehen.'),
  h('button', { class: 'knopf breit', type: 'button', onclick: neuerAppCode }, 'Neuen Notfallcode erstellen'));

function neuerAppCode() {
  const passwort = passwortFeld();
  const d = dialog('Neuer Notfallcode der App', formular([h('p', { class: 'leise' }, 'Der bisherige Code gilt danach nicht mehr.'), passwort], senden('Neuen Notfallcode erstellen'), async () => {
    const { recoveryCode } = await api('POST', 'recovery', passwort.nimm());
    zustand.recoveryOpen = true;
    d.close();
    zustand.neuZeichnen();
    appCodeDialog(recoveryCode);
  }), 'Abbrechen', 'h-schutz');
}

function ansichtSchutz() {
  const inhalt = h('div', { class: 'stapel' });
  zustand.neuZeichnen = () => ersetze(inhalt,
    h('p', {}, 'Alle Daten, Anhänge und Backups liegen verschlüsselt auf dem Server. Aufschließen können sie nur eure Passwörter, eure angemeldeten Geräte und der Notfallcode.'),
    h('p', { class: 'leise' }, 'Startet der Server neu, ist die App gesperrt, bis jemand von euch sie öffnet. Erinnerungen für die nächsten 14 Tage kommen trotzdem.'),
    codeHinweis() || h('section', { class: 'gruppe' }, h('h2', {}, 'Notfallcode der App'), h('p', { class: 'leise' }, 'Er liegt auf Papier an einem sicheren Ort. Findest du ihn nicht mehr, erstelle einen neuen.'),
      h('button', { class: 'knopf breit', type: 'button', id: 'neuer-app-code', onclick: neuerAppCode }, 'Neuen Notfallcode erstellen')));
  zustand.neuZeichnen();
  return [zurVerwaltung(), kopf('Verschlüsselung', null, 'h-schutz'), inhalt];
}
