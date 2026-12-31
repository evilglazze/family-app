'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUBLIC = path.join(__dirname, '..', 'public');
const lies = (n) => fs.readFileSync(path.join(PUBLIC, n), 'utf8');
const HILFE = vm.runInNewContext(`${lies('hilfe.js')};HILFE`);
const abschnitte = HILFE.flatMap(([, teile]) => [...teile]);
const text = (b) => (typeof b === 'string' ? b : b.schritte ? b.schritte.map(text).join(' ') : [...b].map(text).join(' '));

test('Hilfe: jedes Fragezeichen fuehrt zu einem Abschnitt, jede Seite hat eins', () => {
  const ids = abschnitte.map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  for (const [id, titel, ...inhalt] of abschnitte) assert.ok(/^h-[a-z-]+$/.test(id) && titel && inhalt.length, id);
  const quellen = Object.fromEntries(fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.js') && n !== 'hilfe.js').map((n) => [n, lies(n)]));
  const verweise = Object.values(quellen).flatMap((q) => [...q.matchAll(/'(h-[a-z-]+)'/g)].map((m) => m[1]));
  for (const id of verweise) assert.ok(ids.includes(id), `Abschnitt fehlt: ${id}`);
  for (const id of ['h-anmelden', 'h-heute', 'h-kalender', 'h-stundenplan', 'h-aufgaben', 'h-einkauf', 'h-pinnwand', 'h-kontakte', 'h-verwaltung', 'h-ich', 'h-tafel']) assert.ok(verweise.includes(id), `Kein Knopf fuehrt zu ${id}`);
  // Jede Seite mit Ueberschrift hat ein Fragezeichen.
  for (const [n, q] of Object.entries(quellen)) for (const m of q.matchAll(/[ [(]kopf\('([^']+)'.*$/gm)) assert.match(m[0], /'h-|INFO_HILFE/, `${n}: ${m[1]}`);
});

test('Hilfe: genannte Schaltflaechen gibt es wirklich', () => {
  const app = fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.js') && n !== 'hilfe.js').map(lies).join('\n');
  // Begriffe aus dem Handy oder aus dem Alltag, nicht aus der App
  const fremd = ['Teilen', 'Zum Home-Bildschirm', 'Mehr anzeigen', 'Hinzufügen', 'Als Web-App öffnen', '⋮', 'Installieren und Verknüpfung erstellen', 'Installieren', 'App installieren', 'Zum Startbildschirm hinzufügen', '⋯', 'Nicht stören', 'Raum 5', 'wiederherstellen', 'Individuell', '+2', 'Apps', 'Chrome', 'Akku', 'Nicht eingeschränkt'];
  for (const [id, , ...inhalt] of abschnitte) for (const [, wort] of text([...inhalt]).matchAll(/„([^“]+)“/g)) assert.ok(fremd.includes(wort) || app.includes(wort), `${id}: „${wort}“ steht nirgends in der App`);
});

test('Hilfe: die genannte Sperre je Konto entspricht dem Server', () => {
  const versuche = /^const KONTO_VERSUCHE = (\d+);$/m.exec(fs.readFileSync(path.join(__dirname, '../server/app.js'), 'utf8'))[1];
  assert.match(text([...abschnitte.find(([id]) => id === 'h-anmelden')].slice(2)), new RegExp(`Nach ${versuche} Fehlversuchen in 24 Stunden`));
});

test('Einfuehrung: genannte Schaltflaechen gibt es, jeder Schritt gehoert zu einer Seite', () => {
  const q = lies('einfuehrung.js');
  const app = fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.js') && !['hilfe.js', 'einfuehrung.js'].includes(n)).map(lies).join('\n');
  const schritte = q.slice(q.indexOf('const SCHRITTE'), q.indexOf('function starteEinfuehrung'));
  for (const [, wort] of schritte.matchAll(/„([^“]+)“/g)) assert.ok(['Weiter', '?'].includes(wort) || app.includes(wort), wort);
  const seiten = [...schritte.matchAll(/ansicht: '(\w+)'/g)].map((m) => m[1]);
  // Mehrere Rollbewegungen hintereinander liessen die Karte auf dem iPhone springen (0.44.2).
  assert.equal([...q.matchAll(/scrollTo\(0, y\)/g)].length, 1);
  assert.doesNotMatch(q, /scrollBy\(|scrollIntoView\(/);
  assert.equal(seiten.length, 9);
  const bekannt = /const ANSICHTEN = \{([^}]+)\}/.exec(app)[1];
  for (const s of seiten) assert.match(bekannt, new RegExp(`\\b${s}:`));
});

test('Die Version unter "Ich" ist die aus package.json', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  assert.equal(/^const VERSION = '([\d.]+)';$/m.exec(app)?.[1], require('../package.json').version);
});

test('Einladung: Link mit Code und Anleitung mit Bildern, gleiche Menuenamen wie in der Hilfe', () => {
  const q = fs.readFileSync(path.join(__dirname, '../verwaltung/seite.js'), 'utf8');
  const anfang = q.indexOf('const ANLEITUNG'), brief = q.slice(anfang, q.indexOf('`;', anfang) + 2);
  const ergebnis = new Function(`${brief} return einladung({ url: 'https://familie.example.org', code: '12345678' });`)();
  assert.match(ergebnis, /^https:\/\/familie\.example\.org\/#code=12345678$/m);
  assert.match(ergebnis, /^https:\/\/familyapp\.pro\/anleitung\.html$/m);
  const hilfe = text([...abschnitte.find(([id]) => id === 'h-installieren')].slice(2));
  const ich = lies('app.js');
  for (const wort of ['Teilen', 'Mehr anzeigen', 'Zum Home-Bildschirm', 'Hinzufügen', 'Installieren und Verknüpfung erstellen', 'Installieren']) {
    for (const [wo, inhalt] of Object.entries({ ergebnis, hilfe, ich })) assert.ok(inhalt.includes(`„${wort}“`), `${wo}: „${wort}“`);
  }
});

test('Kalender am Handy: eine Kopfzeile, Darstellungen und Hilfe im Menue', () => {
  const q = lies('kalender.js');
  for (const [id, name] of [['art-monat', 'Monat'], ['art-liste', 'Liste'], ['art-plan', 'Stundenplan']]) assert.match(q, new RegExp(`\\['${id}', '${name}', '\\w+',`));
  assert.match(q, /zeile\('hilfe', 'Hilfe', 'hilfe', null, \(\) => zeigeHilfe\(hilfe\)\)/);
  assert.match(q, /merkeWechsel\(1\);\s+document\.body\.append\(d\);\s+d\.showModal\(\)/); // Zurueck schliesst das Menue
  // Die Einfuehrung zeigt auf Knoepfe, die es am Handy gibt.
  const tour = lies('einfuehrung.js');
  for (const id of ['kalender-art', 'termin-neu']) { assert.ok(tour.includes(`getElementById('${id}')`)); assert.ok(q.includes(`rund('${id}'`)); }
});
