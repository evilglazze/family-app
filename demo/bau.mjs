// Baut die Website mit Demo aus dem Quelltext der Family App. Aufruf: node bau.mjs PFAD_ZUR_APP
import fs from 'node:fs'; import path from 'node:path'; import { build } from 'esbuild';
const APP = path.resolve(process.argv[2] || '../family-app'); const HIER = import.meta.dirname; const ZIEL = path.join(HIER, 'bau');
fs.rmSync(ZIEL, { recursive: true, force: true }); fs.cpSync(path.join(HIER, 'seite'), ZIEL, { recursive: true });
// Impressum und Datenschutz gehoeren zur Person, die die Website betreibt. Sie liegen in "recht" und werden nicht eingecheckt.
for (const n of ['impressum.html', 'datenschutz.html']) {
  if (fs.existsSync(path.join(HIER, 'recht', n))) fs.copyFileSync(path.join(HIER, 'recht', n), path.join(ZIEL, n));
  else console.warn(`ACHTUNG: recht/${n} fehlt, der Link in der Fusszeile fuehrt ins Leere.`);
}
const E = (n) => path.join(HIER, 'ersatz', n);
const NODE = { crypto: 'crypto.js', fs: 'fs.js', path: 'path.js', util: 'util.js', net: 'net.js' };
const MODUL = { 'push.js': 'push.js', 'backup.js': 'backup.js', 'einspielen.js': 'einspielen.js', 'einrichten.js': 'einrichten.js' };
await build({
  entryPoints: [path.join(HIER, 'quelle/familie.js')], bundle: true, minify: true, format: 'iife', target: 'es2022', outfile: path.join(ZIEL, 'demo/familie.js'),
  inject: [E('puffer.js')], loader: { '.pdf': 'binary', '.jpg': 'binary' }, nodePaths: [path.join(HIER, 'node_modules')], legalComments: 'none', logLevel: 'warning',
  plugins: [{ name: 'ersatz', setup(b) {
    b.onResolve({ filter: /^FAMILIE\// }, (a) => ({ path: path.join(APP, 'server', a.path.slice(8)) }));
    b.onResolve({ filter: /^node:/ }, (a) => ({ path: E(NODE[a.path.slice(5)] || 'leer.js') }));
    b.onResolve({ filter: /^\.\/[\w-]+\.js$/ }, (a) => (a.resolveDir === path.join(APP, 'server') && MODUL[a.path.slice(2)] ? { path: E(MODUL[a.path.slice(2)]) } : null));
    b.onLoad({ filter: /server\/app\.js$/ }, (a) => ({ contents: tausche(fs.readFileSync(a.path, 'utf8'), [['__dirname', "'/app'"]]) }));
  } }],
});
// Jede Stelle muss es geben. Aendert sich die App, faellt es hier auf und nicht erst in der Demo.
function tausche(text, paare) { for (const [a, b] of paare) { if (!text.includes(a)) throw new Error(`Nicht gefunden: ${a}`); text = text.replaceAll(a, b); } return text; }
const D = path.join(ZIEL, 'demo/app');
fs.cpSync(path.join(APP, 'public'), D, { recursive: true }); fs.rmSync(path.join(D, 'sw.js')); fs.rmSync(path.join(D, 'app.webmanifest')); fs.rmSync(path.join(D, 'icons/symbol.svg'), { force: true });
const aendere = (n, paare) => { const p = path.join(D, n); fs.writeFileSync(p, tausche(fs.readFileSync(p, 'utf8'), paare)); };
aendere('index.html', [['  <link rel="manifest" href="/app.webmanifest">\n', ''], ['href="/', 'href="'], ['src="/', 'src="'], ['<title>Family App', '<meta name="robots" content="noindex">\n  <title>Family App'], ['  <script src="modus.js">', '  <script src="geraet.js"></script>\n  <script src="modus.js">']]);
aendere('app.css', [['url(/schrift/', 'url(schrift/']]);
fs.appendFileSync(path.join(D, 'app.css'), fs.readFileSync(path.join(HIER, 'quelle/geraet.css')));
fs.copyFileSync(path.join(HIER, 'quelle/geraet.js'), path.join(D, 'geraet.js'));
aendere('app.js', [
  ["history.replaceState(null, '', '/')", "history.replaceState(null, '', DEMO_ADRESSE)"], ['location.replace(`/?ansicht=', 'location.replace(`?ansicht='],
  ["if (suche.has('safe')) zustand.ansicht = 'safe';", "if (suche.has('safe')) zustand.ansicht = 'safe';\n  if (suche.has('liste')) zustand.listeId = Number(suche.get('liste'));"],
  ["h('h1', {}, 'Family App'),\n    sperrHinweis(),", "h('h1', {}, 'Family App'),\n    h('p', { class: 'karte' }, 'Demo: Melde dich als julia, markus oder lena an. Das Passwort ist immer demo.'),"],
  // Passkeys brauchen eine echte Adresse, Downloads gibt es hier nicht.
  ["    bereichPasskeys(),\n    bereichMeineDaten(),\n", ''],
]);
aendere('anhaenge.js', [['`/api/files/${f.id}`', 'demoDatei(f.id)'], ["const PDFJS = '/pdfjs/'", "const PDFJS = new URL('pdfjs/', document.baseURI).href"]]);
// Der Verlauf des Browsers gehoert der Website, mehrere Rahmen wuerden sich darin verheddern.
aendere('zurueck.js', [['function lege(soll) {', 'function lege(soll) { verlauf.pos = soll; return;'], ['function richteVerlauf() {', 'function richteVerlauf() { return;']]);
aendere('passkeys.js', [['const kannPasskey = () => isSecureContext && Boolean(window.PublicKeyCredential);', 'const kannPasskey = () => false;']]);
// Was die Hilfe zu Passkeys und "Meine Daten" sagt, gibt es in der Demo nicht.
aendere('hilfe.js', [
  [' Dann hilft „Mit Passkey anmelden“, oder die Verwaltung gibt dir ein neues Passwort.', ' Dann gibt dir die Verwaltung ein neues Passwort.'],
  [' Deine anderen Geräte werden dabei abgemeldet, deine Passkeys gelten weiter.', ' Deine anderen Geräte werden dabei abgemeldet.'],
  ['Benachrichtigungen, Wetter, Einführung, Passkeys, „Meine Daten“ und dein Passwort.', 'Benachrichtigungen, Wetter, Einführung und dein Passwort.'],
  [' Die Person wird auf ihren Geräten abgemeldet, und ihre Passkeys gelten nicht mehr. Sie richtet sie danach neu ein.', ' Die Person wird auf ihren Geräten abgemeldet.'],
  ['deinem Passwort oder Passkey bestätigen', 'deinem Passwort bestätigen'],
  ['die Passwörter und Passkeys aus dem Backup, später eingerichtete Passkeys fehlen.', 'die Passwörter aus dem Backup.'],
  ["'Die Zurück-Taste oder Zurück-Geste deines Handys schließt", "'In der Demo verlässt die Zurück-Taste die Seite, in der echten App ist das anders: Sie schließt"],
]);
aendere('hilfe.js', [["const hilfeTitel = ", "for (const abschnitt of HILFE) abschnitt[1] = abschnitt[1].filter(([id]) => !['h-einrichten', 'h-passkey', 'h-meine-daten'].includes(id)).map((t) => t.map((x) => (Array.isArray(x) ? x.filter((z) => !/Passkey/.test(JSON.stringify(z))) : x))); // gibt es in der Demo nicht\nconst hilfeTitel = "]]);
aendere('pinnwand.js', [['`/api/files/${f.id}`', 'demoDatei(f.id)']]);
// Die Demo laedt nichts von fremden Servern, die Route oeffnet sich dort in einem neuen Tab.
for (const n of ['karte.html', 'karte.js', 'karte.css']) fs.rmSync(path.join(D, n));
aendere('tafel.js', [['const KARTE_IM_FENSTER = true', 'const KARTE_IM_FENSTER = false'], ['`/api/board/files/${f.id}`', 'demoDatei(f.id)'], ['Auf dem Tablet ${location.host} öffnen.', 'Auf dem Tablet die Adresse eurer Family App öffnen.']]);
aendere('wetter.js', [["h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Daten: Open-Meteo')", "'In der Demo ist das Wetter erfunden'"], ["h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, h('span', { class: 'nurbreittext' }, 'Daten: '), 'Open-Meteo')", "'(erfunden)'"]]);
aendere('warnungen.js', [["'Warnungen: ', DWD(), ` über Bright Sky. Stand ", "`In der Demo ist die Warnung erfunden. Stand "]]);
aendere('wetterfenster.js', [["h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Daten: Open-Meteo')", "'In der Demo ist das Wetter erfunden'"]]);
fs.copyFileSync(path.join(HIER, 'node_modules/sql.js/dist/sql-wasm-inline.js'), path.join(ZIEL, 'demo/sql.js'));
// Eigene Namen, Orte und Adressen, je Zeile ein Suchmuster. Die Datei bleibt auf dem eigenen Rechner.
const LISTE = path.join(HIER, 'privat.txt');
const PRIVAT = fs.existsSync(LISTE) ? fs.readFileSync(LISTE, 'utf8').split('\n').map((z) => z.trim()).filter(Boolean).map((z) => new RegExp(z, 'i')) : [];
const alle = fs.readdirSync(ZIEL, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
// Impressum und Datenschutz muessen Name und Anschrift nennen, alles andere nie.
const RECHT = ['impressum.html', 'datenschutz.html'].map((n) => path.join(ZIEL, n));
for (const p of alle) if (/\.(js|html|css|txt)$/.test(p) && !RECHT.includes(p)) { const t = fs.readFileSync(p, 'utf8'); for (const w of PRIVAT) if (w.test(t)) throw new Error(`Privates in ${p}`); }
for (const n of ['hilfe.js', 'einfuehrung.js']) { const t = fs.readFileSync(path.join(D, n), 'utf8'); console.log(n, 'nennt noch Passkeys:', (t.match(/[^\n]*Passkey[^\n]*/g) || []).map((z) => z.trim().slice(0, 60))); }
console.log(alle.length, 'Dateien', (alle.reduce((s, p) => s + fs.statSync(p).size, 0) / 1e6).toFixed(1), 'MB');
