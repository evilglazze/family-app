'use strict';
// Begruessungen: laufen im Browser, hier mit den Datumshelfern der Oberflaeche.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const lies = (n) => fs.readFileSync(path.join(__dirname, '../public', n), 'utf8');
const zeile = (n, anfang) => lies(n).split('\n').find((z) => z.startsWith(anfang));
const G = vm.runInNewContext([zeile('regeln.js', 'const alsTag ='), zeile('regeln.js', 'const plusTage ='), zeile('kalender.js', 'const alsDatum ='), lies('gruss.js'),
  '({ begruesse, lageVon, BESONDERES, THEMEN, familienName })'].join('\n'), { Date, Math });
const um = (tag, uhr = '08:00') => new Date(`${tag}T${uhr}:00`);
const gruss = (tag, uhr, mehr = {}, name = mehr.wir ? 'Familie Sommer' : 'Julia') => G.begruesse(name, G.lageVon({ jetzt: um(tag, uhr), ...mehr })).join(' | ');

test('Begruessung: besondere Tage, der wichtigste gewinnt', () => {
  assert.match(gruss('2027-12-24', '09:00', { geburtstag: ['Julia'] }), /^Alles Gute zum Geburtstag, Julia!/);
  assert.match(gruss('2027-06-08', '09:00', { wir: true, geburtstag: ['Ben', 'Lena', 'Oma'] }), /^Alles Gute zum Geburtstag, Ben, Lena und Oma!/);
  assert.match(gruss('2027-06-08', '09:00', { andere: ['Ben'] }), /^Guten Morgen, Julia \| Ben hat heute Geburtstag\. Schon gratuliert\?$/);
  for (const [tag, muster] of [['2027-03-28', /^Frohe Ostern, Julia!/], ['2027-03-29', /^Frohe Ostern/], ['2027-12-24', /^Frohe Weihnachten/], ['2027-12-26', /^Frohe Weihnachten/], ['2027-12-31', /rüber|letzte Tag des Jahres/], ['2028-01-01', /^Frohes neues Jahr/],
    ['2027-11-28', /1\. Advent|Kerze Nummer 1/], ['2027-12-05', /2\. Advent|Nummer 2/], ['2027-12-19', /4\. Advent|Nummer 4/], ['2028-12-24', /^Frohe Weihnachten/], ['2028-12-03', /1\. Advent|Nummer 1/],
    ['2027-12-06', /Stiefel|brav/], ['2027-02-04', /Jecken|verkleidet/], ['2027-02-08', /Jecken|verkleidet/], ['2027-05-09', /Mutter|Mama/], ['2027-05-06', /Vater|Papa/], ['2027-10-31', /Saures|spuken/], ['2027-10-31', /Saures|spuken/], ['2026-10-25', /geschenkt|extra/], ['2026-03-29', /vorgestellt|fehlte/]]) assert.match(gruss(tag, '09:00'), muster, tag);
  assert.doesNotMatch(gruss('2027-11-21', '09:00'), /Advent|Kerze/);
  assert.match(gruss('2027-10-04', '09:00', { feiertag: 'Testfeiertag' }), /Testfeiertag|Heute ist Feiertag/);
  assert.match(gruss('2027-06-08', '09:00', { wir: true }, ''), /^Guten Morgen \| /);
  assert.equal(G.familienName(''), '');
});

test('Begruessung: Ferien und Schule, auch ueber das Wochenende', () => {
  // Ferien von Montag, 12. bis Freitag, 23. Juli
  const ferien = (t) => (t >= '2027-07-12' && t <= '2027-07-23' ? { name: 'x' } : null);
  const schule = (t) => !ferien(t) && ![0, 6].includes(um(t).getDay());
  const g = (tag, uhr, mehr) => gruss(tag, uhr, { wir: true, ferien, schule, schueler: true, ...mehr });
  assert.match(g('2027-07-09', '07:00'), /dann sind Ferien|Letzter Schultag/);
  assert.match(g('2027-07-09', '15:00'), /Jetzt sind Ferien|es sind Ferien/);
  assert.match(g('2027-07-12', '09:00'), /Erster Ferientag|Ferien!/);
  assert.match(g('2027-07-25', '18:30'), /beginnt die Schule wieder|gehen zu Ende/);
  assert.doesNotMatch(g('2027-07-18', '18:30'), /beginnt die Schule|gehen zu Ende/);
  // Wer nicht zur Schule geht, hoert davon nichts.
  for (const tag of ['2027-07-09', '2027-07-12', '2027-07-25']) for (const uhr of ['07:00', '12:00', '18:30']) assert.doesNotMatch(gruss(tag, uhr, { ferien }), /Schul|Ferien|Ranzen/);
});

test('Begruessung: zu jeder Lage ein passender Satz, ohne Wiederholung am naechsten Tag', () => {
  const verschiedene = new Set();
  const wetter = [null, { code: 61, max: 8, min: 3, rain: 80, day: true }, { code: 73, max: 0, min: -4, rain: 60, day: true }, { code: 0, max: 31, min: 17, rain: 0, day: true }, { code: 96, max: 25, min: 15, rain: 90, day: true }, { code: 45, max: 9, min: 4, rain: 5, day: true }, { code: 1, max: 18, min: 7, rain: 0, day: true }];
  for (const wir of [false, true]) {
    for (let n = 0; n < 800; n++) {
      const d = new Date(2026, 11, 28 + n, 12);
      const tag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      for (const uhr of ['02:00', '07:30', '12:00', '15:00', '20:00']) {
        for (const w of [wetter[n % wetter.length], null]) {
          const schule = (t) => ![0, 6].includes(um(t).getDay()) && n % 3 > 0;
          const l = G.lageVon({ jetzt: um(tag, uhr), wir, schule, schueler: true, ferien: () => null, termine: n % 7, aufgaben: n % 6, wetter: w });
          const [anrede, satz] = G.begruesse(wir ? 'Familie Sommer' : 'Julia', l);
          assert.ok(satz.length > 5 && satz.length < 75, `${tag} ${uhr} ${satz}`);
          assert.doesNotMatch(anrede + satz, /undefined|null|NaN|\{|\[/);
          if (wir) assert.doesNotMatch(satz, /\b(du|dich|dir|dein|deine|deinen)\b/i, satz); else assert.doesNotMatch(satz, /\b(ihr|euch|euer|eure|eurem)\b/i, satz);
          if (uhr === '02:00') assert.doesNotMatch(satz, /Sonne scheint|Ranzen|Pausenbrot/);
          verschiedene.add(satz);
          // Gleiche Lage, gleicher Satz: Die Tafel zeichnet jede Minute neu.
          assert.equal(G.begruesse('x', l)[1], satz);
        }
      }
    }
  }
  assert.ok(verschiedene.size > 130, String(verschiedene.size));
  // Am naechsten Tag zur selben Zeit steht etwas anderes da.
  let gleich = 0;
  for (let n = 0; n < 300; n++) {
    const [a, b] = [n, n + 1].map((x) => { const d = new Date(2027, 0, 7 + x, 20); return G.begruesse('x', G.lageVon({ jetzt: d }))[1]; });
    gleich += a === b;
  }
  assert.ok(gleich < 3, String(gleich));
});

test('Feuerwerk: nur am 1. Januar von 0:00 bis 1:00 Uhr', () => {
  const bis = vm.runInNewContext(`${lies('feuerwerk.js')}\nfeuerwerkBis`, { Date });
  const ende = um('2027-01-01', '01:00').getTime();
  assert.equal(bis(um('2027-01-01', '00:00')), ende);
  assert.equal(bis(um('2027-01-01', '00:59')), ende);
  for (const [tag, uhr] of [['2026-12-31', '23:59'], ['2027-01-01', '01:00'], ['2027-01-01', '12:05'], ['2027-01-02', '00:05'], ['2027-02-01', '00:05']]) assert.equal(bis(um(tag, uhr)), 0, `${tag} ${uhr}`);
});
