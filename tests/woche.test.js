'use strict';
// Rechnet mit den echten Funktionen aus public/woche.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const lies = (n) => fs.readFileSync(path.join(__dirname, '../public', n), 'utf8');
const zeile = (n, anfang) => lies(n).split('\n').find((z) => z.startsWith(anfang));
const W = vm.runInNewContext([zeile('regeln.js', 'const alsTag ='), zeile('regeln.js', 'const plusTage ='), zeile('kalender.js', 'const monatVon ='), zeile('kalender.js', 'const alsDatum ='), zeile('stundenplan.js', 'const montagVon ='), lies('stundenplan.js').match(/^function schultagDaneben[\s\S]*?^}/m)[0], lies('woche.js'),
  '({ schultagDaneben, wochenTage, wochenName, nebeneinander, kopfZeilen, stundenVon, imKopf, monatVon, plusTage })'].join('\n'), { Intl, Date });
const kopie = (x) => JSON.parse(JSON.stringify(x));
const t = (id, startTime, endTime) => ({ id, start: '2026-12-31', end: '2026-12-31', startTime, endTime });

test('Woche: Montag bis Sonntag, auch ueber den Jahreswechsel', () => {
  assert.deepEqual(kopie(W.wochenTage('2027-01-03')), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  assert.equal(W.wochenName('2027-03-09'), '8. bis 14. März');
  assert.equal(W.wochenName('2027-03-09', true), '8. bis 14. März 2027');
  assert.equal(W.wochenName('2026-12-31'), '28.12. bis 3.1.');
  assert.equal(W.wochenName('2026-12-31', true), '28.12. bis 3.1.2027');
  assert.equal(W.wochenName('2027-09-22', true), '20. bis 26. September 2027');
});

test('Woche: Die Daten des Monats, in dem der Montag liegt, reichen bis zum Sonntag', () => {
  // Der Server liefert der Tafel vom Ersten minus 6 bis plus 36 Tage.
  for (let montag = '2026-01-05'; montag < '2028-12-31'; montag = W.plusTage(montag, 7)) assert.ok(W.plusTage(montag, 6) <= W.plusTage(`${W.monatVon(montag)}-01`, 36), montag);
});

test('Woche: Ueberschneidungen stehen nebeneinander, was danach kommt wieder allein', () => {
  const lage = kopie(W.nebeneinander([t(1, '10:00', '12:00'), t(2, '11:00', '13:00'), t(3, '12:00', '12:30'), t(4, '15:00', '16:00')]).map((x) => [x.e.id, x.platz, x.breite]));
  assert.deepEqual(lage, [[1, 0, 2], [2, 1, 2], [3, 0, 2], [4, 0, 1]]);
  // Am Handy ueberlappen sie versetzt, aber nur, wenn sie mindestens 45 Minuten auseinander beginnen.
  assert.deepEqual(kopie(W.nebeneinander([t(1, '18:00', '20:15'), t(2, '20:00', '21:30')]).map((x) => x.versetzt)), [true, true]);
  assert.deepEqual(kopie(W.nebeneinander([t(1, '18:00', '20:15'), t(2, '18:30', '21:30')]).map((x) => x.versetzt)), [false, false]);
  // Ohne Ende gilt eine Stunde, sehr kurze zaehlen als halbe.
  assert.deepEqual(kopie(W.nebeneinander([t(1, '08:00', null), t(2, '08:59', '09:10')]).map((x) => [x.bis - x.von, x.breite])), [[60, 2], [30, 2]]);
  assert.deepEqual(kopie(W.nebeneinander([])), []);
});

test('Woche: Ganztaegiges und Mehrtaegiges steht im Kopf, das Raster waechst nur bei Bedarf', () => {
  const lang = { id: 5, start: '2026-12-31', end: '2027-01-01', startTime: '20:00', endTime: '01:00' };
  assert.equal(W.imKopf(lang), true);
  assert.equal(W.imKopf(t(1, null, null)), true);
  assert.equal(W.imKopf(t(1, '10:00', null)), false);
  const tage = W.wochenTage('2026-12-31');
  const zeilen = kopie(W.kopfZeilen([lang, { id: 6, start: '2026-12-20', end: '2027-01-10' }, { id: 7, start: '2027-01-02', end: '2027-01-02' }], tage).map((x) => [x.e.id, x.von, x.bis, x.zeile]));
  assert.deepEqual(zeilen, [[6, 0, 6, 0], [5, 3, 4, 1], [7, 5, 5, 1]]);
  assert.deepEqual(kopie(W.stundenVon([])), [7, 21]);
  assert.deepEqual(kopie(W.stundenVon([t(1, '05:30', '06:00'), t(2, '23:30', null)])), [5, 24]);
});

test('Termin ueber Mitternacht: Die Endzeit steht am ersten und am letzten Tag', () => {
  const k = lies('kalender.js');
  const bis = (anfang, ende) => k.slice(k.indexOf(anfang), k.indexOf(ende, k.indexOf(anfang)) + ende.length);
  const Z = vm.runInNewContext([zeile('regeln.js', 'const alsTag ='), zeile('regeln.js', 'const plusTage ='), zeile('kalender.js', 'const alsDatum ='), zeile('kalender.js', 'const tagKurz ='),
    bis('const endeText =', ';\n'), bis('function zeitraum(', '\n}'), 'zeitraum'].join('\n'), { Intl, Date });
  const z = (e, tag) => kopie(Z(e, tag));
  const nacht = { start: '2026-12-31', startTime: '18:00', end: '2027-01-01', endTime: '01:00' };
  assert.deepEqual(z(nacht, '2026-12-31'), ['18:00', 'bis 01:00']);
  assert.deepEqual(z(nacht, '2027-01-01'), ['bis 01:00']);
  const reise = { start: '2027-01-01', startTime: '09:00', end: '2027-01-03', endTime: '14:00' };
  assert.deepEqual(z(reise, '2027-01-01'), ['09:00', 'bis 3.1., 14:00']);
  assert.deepEqual(z(reise, '2027-01-02'), ['Ganztägig', 'bis 3.1., 14:00']);
  assert.deepEqual(z(reise, '2027-01-03'), ['bis 14:00']);
  assert.deepEqual(z({ ...reise, end: '2027-01-02' }, '2027-01-01'), ['09:00', 'bis 2.1., 14:00']);
  const frei = { start: '2027-01-01', startTime: null, end: '2027-01-03', endTime: null };
  assert.deepEqual(z(frei, '2027-01-01'), ['Ganztägig', 'bis 3.1.']);
  assert.deepEqual(z(frei, '2027-01-03'), ['Ganztägig', 'letzter Tag']);
});

test('Woche: Der Name der Ferien steht einmal je zusammenhaengendem Block', () => {
  const k = lies('woche.js');
  const F = vm.runInNewContext(`${k.slice(k.indexOf('function ferienBloecke('), k.indexOf('\n}', k.indexOf('function ferienBloecke(')) + 2)}\nferienBloecke`, {});
  const tage = kopie(W.wochenTage('2026-12-21'));
  const f = { name: 'Weihnachtsferien' };
  const b = (frei) => kopie(F(tage, (tag) => [undefined, frei(tag)])).map((x) => [x.ferien.name, x.von, x.bis]);
  assert.deepEqual(b((tag) => (tag >= '2026-12-23' ? f : undefined)), [['Weihnachtsferien', 2, 6]]);
  assert.deepEqual(b(() => undefined), []);
  assert.deepEqual(b((tag) => (tag === tage[0] || tag === tage[4] ? f : undefined)), [['Weihnachtsferien', 0, 0], ['Weihnachtsferien', 4, 4]]);
});

test('Woche auf der Tafel: kurze Termine zaehlen so lange, wie sie gezeichnet werden', () => {
  const lage = (...x) => kopie(W.nebeneinander(...x)).map((y) => [y.e.id, y.breite, y.bis - y.von]);
  const zwei = [t(1, '09:20', '09:50'), t(2, '10:00', '12:20')];
  assert.deepEqual(lage(zwei, 40), [[1, 1, 40], [2, 1, 140]]);
  const dicht = [t(1, '10:00', '10:30'), t(2, '10:30', '11:00')];
  assert.deepEqual(lage(dicht), [[1, 1, 30], [2, 1, 30]]);
  assert.deepEqual(lage(dicht, 40), [[1, 2, 40], [2, 2, 40]]);
});

test('Stundenplan: Wischen am Handy ueberspringt das Wochenende', () => {
  assert.equal(W.schultagDaneben('2027-03-10', 1), '2027-03-11');
  assert.equal(W.schultagDaneben('2027-03-12', 1), '2027-03-15', 'Freitag vor');
  assert.equal(W.schultagDaneben('2027-03-15', -1), '2027-03-12', 'Montag zurueck');
  assert.equal(W.schultagDaneben('2027-01-01', 1), '2027-01-04', 'Jahreswechsel');
  assert.equal(W.schultagDaneben('2027-03-29', -1), '2027-03-26', 'Zeitumstellung');
});

test('Monat am Handy: bis zu fuenf Termine je Tag, ruhige Wochen bleiben niedrig', () => {
  const kal = lies('kalender.js');
  const stueck = (name) => kal.match(new RegExp(`^function ${name}\\([\\s\\S]*?^}`, 'm'))[0];
  const element = () => { const werte = {}; return { werte, style: { setProperty: (n, w) => { werte[n] = w; } } }; };
  const h = (_, a, ...kinder) => Object.assign(element(), { klasse: a.class, text: kinder.filter(Boolean).join('') });
  const { monatsBalken, ferienNamen, monatsRaster } = vm.runInNewContext([zeile('regeln.js', 'const alsTag ='), zeile('regeln.js', 'const plusTage ='), zeile('kalender.js', 'const alsDatum ='), stueck('monatsRaster'), stueck('setze'), stueck('legeAuf'), stueck('ferienNamen'), lies('woche.js').match(/^function ferienBloecke[\s\S]*?^}/m)[0], stueck('monatsBalken'), '({ monatsBalken, ferienNamen, monatsRaster })'].join('\n'), { Date, Map, h, farbeVon: () => 'rose', ferienAm: () => null });
  const am = (tag, n) => Array.from({ length: n }, (_, i) => ({ title: `T${i}`, start: tag, end: tag, startTime: `1${i}:00` }));
  const zellen = Array.from({ length: 35 }, element);
  const balken = monatsBalken(0, zellen, { monat: '2027-01', events: [...am('2027-01-06', 5), ...am('2027-01-13', 6), ...am('2027-01-20', 1)] });
  const inZeile = (r) => kopie(balken.filter((b) => b.style.gridRow === r).map((b) => b.text));
  assert.deepEqual(inZeile(3), ['T0', 'T1', 'T2', 'T3', 'T4'], 'fuenf passen ganz');
  assert.deepEqual(inZeile(4), ['T0', 'T1', 'T2', 'T3', '+2'], 'ab sechs steht die Zahl der uebrigen');
  assert.deepEqual([0, 7, 14, 21, 28].map((i) => zellen[i].werte['--zeilen']), [0, 5, 5, 1, 0]);

  // Der Name der Ferien steht in jedem Monat, den sie beruehren, genau einmal.
  const ferien = (name, start, end) => (tag) => (tag >= start && tag <= end ? { name, start, end } : null);
  const namen = (monat, f) => kopie(ferienNamen(monatsRaster(monat), f));
  const winter = ferien('Weihnachtsferien', '2026-12-23', '2027-01-08');
  assert.deepEqual(namen('2026-12', winter), [{ name: 'Weihnachtsferien', w: 3, von: 2, n: 5 }]);
  assert.deepEqual(namen('2027-01', winter), [{ name: 'Weihnachtsferien', w: 0, von: 0, n: 7 }]);
  assert.deepEqual(namen('2027-02', winter), []);
  assert.deepEqual(namen('2027-05', ferien('Pfingstferien', '2027-05-16', '2027-05-21')), [{ name: 'Pfingstferien', w: 3, von: 0, n: 5 }], 'nicht am einzelnen Sonntag');
  // Auf der Tafel verdraengt der Name keinen Termin.
  const tafel = (n, start = '2027-01-06', end = start) => {
    const tage = Array.from({ length: 35 }, (_, i) => Object.assign(element(), { dazu: [], classList: { contains: (k) => k === 'feiertag' && i === 7 }, append(x) { this.dazu.push(x.text); } }));
    const teile = monatsBalken(0, tage, { monat: '2027-01', events: am(start, n).map((e) => ({ ...e, end })), spuren: 2, passen: 2, ferienVon: ferien('Ferien', '2027-01-04', '2027-01-08') });
    return kopie([teile.map((b) => b.text), tage.flatMap((z, i) => z.dazu.map((x) => [i, x]))]);
  };
  assert.deepEqual(tafel(1), [['T0', 'Ferien'], []], 'unten ist frei');
  assert.deepEqual(tafel(2), [['T0', 'T1', 'Ferien'], []], 'unter Montag und Dienstag ist noch frei');
  assert.deepEqual(tafel(2, '2027-01-05', '2027-01-07'), [['T0', 'T1'], [[8, 'Ferien']]], 'sonst neben der Zahl, nicht am Feiertag');
});
