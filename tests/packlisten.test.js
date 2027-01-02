'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { packRouten } = require('../server/packlisten.js');
const { neueErinnerungen } = require('../server/erinnerung.js');
const { zeitpunkt } = require('../server/zeit.js');
const { aufbau, MAMA, PAPA, OPA, LENA, BEN } = require('./hilfe.js');

function packen(t) {
  const a = aufbau(t); // heute ist Montag, der 4. Januar 2027
  const r = packRouten({ db: a.db, live: { melde() {} } });
  const ruf = (name, wer, daten = {}, id = null) => r[name].lauf({ daten, id, sitzung: { member: a.person(wer) } });
  const post = [];
  // Ben hat kein Konto, Opa keine Benachrichtigungen
  const push = { bereit: true, abosVon: (p) => ([MAMA, PAPA, LENA].includes(p) ? [p] : []), async senden([p], i) { post.push([p, i.title, i.body, i.pfad]); return { erfolgreich: 1 }; } };
  const erinnerungen = neueErinnerungen({ db: a.db, push });
  return {
    ...a, ruf,
    termin: (wer, d) => a.neu(wer, { private: false, remind: null, ...d }),
    liste: (wer, d = {}) => ruf('POST /api/packs', wer, { name: 'Schwimmbad', template: false, from: null, event: null, remind: false, ...d }).id,
    teil: (wer, id, text, members = []) => ruf('POST /api/packs/:id/items', wer, { text, members }, id).ids,
    pack: (wer, id) => ruf('GET /api/packs', wer).packs.find((p) => p.id === id),
    async um(tag, zeit) { t.mock.timers.setTime(zeitpunkt(tag, zeit)); await erinnerungen.takt(Date.now()); return post.splice(0).sort((x, y) => x[0] - y[0]); },
  };
}
const status = (n) => (f) => f.status === n;
const kurz = (p) => p.items.map((i) => [i.text, i.member, i.done]);

test('Packliste: eintragen, je Person ein Teil, abhaken, Vorlage bleibt unberuehrt', (t) => {
  const a = packen(t);
  const vorlage = a.liste(MAMA, { template: true, event: { id: 1 }, remind: true });
  a.teil(MAMA, vorlage, 'Handtuch', [LENA, BEN, LENA]);
  a.teil(OPA, vorlage, 'Sonnencreme');
  assert.deepEqual([a.pack(LENA, vorlage).event, a.pack(LENA, vorlage).remind, a.pack(LENA, vorlage).canDelete], [null, false, false]);
  const l = a.liste(LENA, { from: vorlage, name: 'Heute' });
  const [handtuch] = a.pack(LENA, l).items;
  a.ruf('PUT /api/packs/items/:id/done', LENA, { done: true }, handtuch.id);
  a.ruf('PUT /api/packs/items/:id/done', OPA, { done: true }, handtuch.id); // zweimal bleibt abgehakt
  assert.deepEqual(kurz(a.pack(MAMA, l)), [['Handtuch', LENA, true], ['Handtuch', BEN, false], ['Sonnencreme', null, false]]);
  assert.deepEqual(kurz(a.pack(MAMA, vorlage)).map((x) => x[2]), [false, false, false]);
  // Neu starten kopiert keine Haken, Eingefallenes kommt einmal in die Vorlage
  const [brille] = a.teil(LENA, l, 'Taucherbrille', [LENA]);
  assert.throws(() => a.ruf('POST /api/packs/items/:id/template', LENA, {}, brille), status(403));
  for (let i = 0; i < 2; i++) a.ruf('POST /api/packs/items/:id/template', MAMA, {}, brille);
  const nochmal = a.liste(MAMA, { from: vorlage });
  assert.deepEqual(kurz(a.pack(MAMA, nochmal)), [['Handtuch', LENA, false], ['Handtuch', BEN, false], ['Sonnencreme', null, false], ['Taucherbrille', LENA, false]]);
  a.ruf('DELETE /api/packs/:id', MAMA, {}, vorlage);
  assert.equal(a.pack(MAMA, l).templateId, null);
  assert.throws(() => a.ruf('POST /api/packs/items/:id/template', MAMA, {}, brille), status(409));
  const neu = a.liste(MAMA, { from: l, template: true });
  assert.deepEqual([a.pack(MAMA, l).templateId, kurz(a.pack(MAMA, neu))[0][2]], [neu, false]);
});

test('Packliste: Kinder packen mit, Vorlagen und fremde Listen loeschen nur Erwachsene', (t) => {
  const a = packen(t);
  const v = a.liste(OPA, { template: true });
  const [x] = a.teil(OPA, v, 'X');
  const l = a.liste(MAMA);
  const eigene = a.liste(LENA);
  for (const f of [() => a.liste(LENA, { template: true }), () => a.teil(LENA, v, 'Y'), () => a.ruf('PUT /api/packs/:id', LENA, { name: 'Z' }, v), () => a.ruf('PUT /api/packs/items/:id', LENA, { text: 'Z', member: null }, x), () => a.ruf('DELETE /api/packs/items/:id', LENA, {}, x),
    () => a.ruf('DELETE /api/packs/:id', LENA, {}, v), () => a.ruf('DELETE /api/packs/:id', LENA, {}, l)]) assert.throws(f, status(403));
  assert.deepEqual([a.pack(LENA, l).canDelete, a.pack(LENA, eigene).canDelete], [false, true]);
  const [y] = a.teil(LENA, l, 'Y', [LENA]);
  a.ruf('PUT /api/packs/items/:id', LENA, { text: 'Ball', member: BEN }, y);
  assert.deepEqual(kurz(a.pack(MAMA, l)), [['Ball', BEN, false]]);
  a.ruf('DELETE /api/packs/items/:id', LENA, {}, y);
  a.ruf('DELETE /api/packs/:id', LENA, {}, eigene);
  assert.throws(() => a.ruf('PUT /api/packs/items/:id/done', MAMA, { done: true }, x), status(400));
  assert.throws(() => a.ruf('DELETE /api/packs/:id', MAMA, {}, eigene), status(404));
  for (const d of [{ text: '', members: [] }, { text: 'A' }, { text: 'A', members: [99] }, { text: 'A', members: [null] }, { text: 'A', members: ['1'] }]) assert.throws(() => a.ruf('POST /api/packs/:id/items', MAMA, d, l), status(400), JSON.stringify(d));
  for (const d of [{ name: '' }, { name: 'x'.repeat(41) }]) assert.throws(() => a.liste(MAMA, d), status(400));
  assert.throws(() => a.liste(MAMA, { from: 999 }), status(404));
  for (let i = 0; i < 60; i++) a.teil(MAMA, l, `T${i}`, [1, 2, 3, 4, 5]);
  assert.throws(() => a.teil(MAMA, l, 'zu viel'), status(400));
  a.db.prepare('DELETE FROM members WHERE id = ?').run(BEN);
  assert.equal(a.pack(MAMA, l).items.length, 240);
});

test('Packliste am Termin: Privates bleibt verborgen und laesst sich nicht aus Versehen loesen', (t) => {
  const a = packen(t);
  const geheim = a.termin(MAMA, { title: 'Ueberraschung', start: '2027-01-09', members: [MAMA], private: true });
  const l = a.liste(MAMA, { event: { id: geheim, date: '2027-01-09' }, remind: true });
  assert.deepEqual(a.pack(MAMA, l).event, { id: geheim, title: 'Ueberraschung', date: '2027-01-09', series: false });
  for (const wer of [PAPA, OPA, LENA]) assert.equal(a.pack(wer, l).event, null);
  for (const d of [{ name: 'Neu' }, { name: 'Neu', event: null }]) a.ruf('PUT /api/packs/:id', PAPA, d, l);
  assert.equal(a.pack(MAMA, l).event.id, geheim);
  assert.throws(() => a.liste(PAPA, { event: { id: geheim, date: '2027-01-09' } }), status(409));
  assert.deepEqual([a.pack(MAMA, l).name, a.pack(MAMA, l).remind], ['Neu', true]);
  // Verschoben zieht der Tag mit, geloescht bleibt die Liste
  a.aendere(MAMA, geheim, { title: 'Ueberraschung', start: '2027-01-12', startTime: '10:00', members: [MAMA], private: true });
  assert.equal(a.pack(MAMA, l).event.date, '2027-01-12');
  a.loesche(MAMA, geheim);
  assert.equal(a.pack(MAMA, l).event, null);
  const geburtstag = a.db.prepare("SELECT id FROM event_categories WHERE fixed = 'birthday'").get().id;
  const g = a.neu(MAMA, { category: geburtstag, title: 'Oma', birthDate: '1950-01-20', members: [MAMA] });
  assert.throws(() => a.liste(MAMA, { event: { id: g, date: '2027-01-20' } }), status(409));
});

const woche = (days, x = {}) => ({ unit: 'week', every: 1, days, until: null, ...x });
const anSerie = (a, d, x = {}) => {
  const serie = a.termin(MAMA, { title: 'Schwimmkurs', members: [LENA, MAMA], ...d });
  const l = a.liste(MAMA, { event: { id: serie }, remind: true, ...x });
  return { serie, l, stand: () => { const p = a.pack(MAMA, l); return [p.event?.date ?? null, p.items.map((i) => i.done)]; } };
};

test('Packliste an einer Serie gilt fuer jeden Termin, die Haken nur bis zum naechsten', async (t) => {
  const a = packen(t);
  const { serie, l, stand } = anSerie(a, { start: '2027-01-05', startTime: '16:00', repeat: woche([2]) });
  const [x] = a.teil(MAMA, l, 'Badehose', [LENA]);
  a.teil(MAMA, l, 'Handtuch', [LENA]);
  const pack = (id = x, done = true) => a.ruf('PUT /api/packs/items/:id/done', LENA, { done }, id);
  const uhr = (tag, zeit) => t.mock.timers.setTime(zeitpunkt(tag, zeit));
  pack();
  assert.deepEqual([a.pack(MAMA, l).event.series, stand()], [true, ['2027-01-05', [true, false]]]);
  assert.equal((await a.um('2027-01-04', '18:00')).length, 1);
  uhr('2027-01-05', '23:59'); assert.deepEqual(stand(), ['2027-01-05', [true, false]]);
  uhr('2027-01-06', '00:00'); assert.deepEqual(stand(), ['2027-01-12', [false, false]]);
  // Erinnert jede Woche, auch wenn letzte Woche alles gepackt war
  assert.deepEqual((await a.um('2027-01-11', '18:00')).map((p) => p[2]), ['Es fehlt noch: Du: Badehose, Handtuch']);
  pack();
  assert.deepEqual(stand(), ['2027-01-12', [true, false]]);
  // Der naechste entfaellt, der Stand springt weiter
  a.loesche(MAMA, serie, { scope: 'one', occurrence: '2027-01-19' });
  uhr('2027-01-13', '08:00'); assert.deepEqual(stand(), ['2027-01-26', [false, false]]);
  pack();
  uhr('2027-01-20', '08:00'); assert.deepEqual(stand(), ['2027-01-26', [true, false]]);
  assert.deepEqual(await a.um('2027-01-18', '18:00'), []);
});

test('Packliste an dichten, mehrtaegigen und beendeten Serien', (t) => {
  const a = packen(t);
  const uhr = (tag, zeit) => t.mock.timers.setTime(zeitpunkt(tag, zeit));
  // Taeglich um 8: nach dem Ende von heute wird fuer morgen gepackt
  const kita = anSerie(a, { start: '2027-01-04', startTime: '08:00', endTime: '12:00', repeat: { unit: 'day', every: 1, days: [], until: '2027-01-06' } });
  const [x] = a.teil(MAMA, kita.l, 'Brot');
  const pack = () => a.ruf('PUT /api/packs/items/:id/done', MAMA, { done: true }, x);
  uhr('2027-01-04', '07:00'); pack(); assert.deepEqual(kita.stand(), ['2027-01-04', [true]]);
  uhr('2027-01-04', '12:00'); assert.deepEqual(kita.stand(), ['2027-01-05', [false]]);
  pack();
  uhr('2027-01-05', '07:00'); assert.deepEqual(kita.stand(), ['2027-01-05', [true]]);
  // Vorbei: bleibt am letzten Termin stehen
  uhr('2027-01-05', '13:00'); pack();
  uhr('2027-02-01', '13:00'); assert.deepEqual(kita.stand(), ['2027-01-06', [true]]);
  // Freitag bis Sonntag, alle zwei Wochen
  const papa = anSerie(a, { start: '2027-02-05', end: '2027-02-07', repeat: woche([5], { every: 2 }) });
  const [y] = a.teil(MAMA, papa.l, 'Kuscheltier');
  a.ruf('PUT /api/packs/items/:id/done', MAMA, { done: true }, y);
  uhr('2027-02-07', '20:00'); assert.deepEqual(papa.stand(), ['2027-02-05', [true]]);
  uhr('2027-02-08', '00:00'); assert.deepEqual(papa.stand(), ['2027-02-19', [false]]);
  a.loesche(MAMA, papa.serie, { scope: 'all', occurrence: '2027-02-19' });
  assert.equal(a.pack(MAMA, papa.l).event, null);
});

test('Ein geloester Einzeltermin bekommt seine eigene Kopie der Packliste', (t) => {
  const a = packen(t);
  const { serie, l } = anSerie(a, { start: '2027-01-05', repeat: woche([2]) });
  const [x] = a.teil(MAMA, l, 'Badehose', [LENA]);
  a.ruf('PUT /api/packs/items/:id/done', LENA, { done: true }, x);
  const loese = (occurrence, z = {}) => a.aendere(MAMA, serie, { title: 'Kurs verlegt', start: occurrence, startTime: '10:00', members: [LENA, MAMA], private: false, scope: 'one', occurrence, ...z });
  const an = (tag) => a.ruf('GET /api/packs', MAMA).packs.filter((p) => p.event && !p.event.series && p.event.date === tag);
  loese('2027-01-05'); // gerade dran: Haken wandern mit
  loese('2027-01-12');
  assert.deepEqual(['2027-01-05', '2027-01-12'].map((tag) => an(tag).map((p) => [p.name, p.remind, kurz(p)])), [[['Schwimmbad', true, [['Badehose', LENA, true]]]], [['Schwimmbad', true, [['Badehose', LENA, false]]]]]);
  assert.deepEqual([a.pack(MAMA, l).event.id, a.pack(MAMA, l).event.date], [serie, '2027-01-19']);
  loese('2027-01-19', { copyPacks: false });
  assert.deepEqual(an('2027-01-19'), []);
  a.teil(MAMA, an('2027-01-12')[0].id, 'Schnorchel');
  assert.equal(a.pack(MAMA, l).items.length, 1);
});

test('Neue Serie ab einem Termin: Die Packliste zieht um oder wird kopiert, wenn vorher noch etwas ansteht', (t) => {
  const a = packen(t);
  const { serie, l } = anSerie(a, { start: '2027-01-05', repeat: woche([2]) });
  const [x] = a.teil(MAMA, l, 'Badehose', [LENA]);
  a.ruf('PUT /api/packs/items/:id/done', LENA, { done: true }, x);
  const teile = (id, occurrence) => a.aendere(MAMA, id, { title: 'Kurs', start: occurrence, startTime: '12:00', members: [LENA, MAMA], private: false, repeat: woche([2]), scope: 'following', occurrence }).id;
  // Der 5. und der 12. stehen noch aus: Die alte Serie behaelt ihre Liste samt Haken
  const zwei = teile(serie, '2027-01-19');
  const an = (id) => a.ruf('GET /api/packs', MAMA).packs.filter((p) => p.event?.id === id).map((p) => [p.id === l, p.event.date, kurz(p)]);
  assert.deepEqual([an(serie), an(zwei)], [[[true, '2027-01-05', [['Badehose', LENA, true]]]], [[false, '2027-01-19', [['Badehose', LENA, false]]]]]);
  // Alles davor ist vorbei: dieselbe Liste, und der alte Haken gilt nicht wieder
  t.mock.timers.setTime(zeitpunkt('2027-01-18', '09:00'));
  const [kopie] = a.ruf('GET /api/packs', MAMA).packs.filter((p) => p.event?.id === zwei);
  a.ruf('PUT /api/packs/items/:id/done', LENA, { done: true }, kopie.items[0].id);
  assert.equal(an(zwei)[0][2][0][2], true);
  t.mock.timers.setTime(zeitpunkt('2027-01-27', '09:00'));
  const drei = teile(zwei, '2027-02-02');
  assert.deepEqual([an(zwei), an(drei)], [[], [[false, '2027-02-02', [['Badehose', LENA, false]]]]]);
  assert.equal(a.ruf('GET /api/packs', MAMA).packs.find((p) => p.event?.id === drei).id, kopie.id);
  assert.equal(a.db.prepare('SELECT done_at FROM pack_items WHERE list_id = ?').get(kopie.id).done_at, null);
});

test('"Alles gepackt" hakt das Offene fuer alle ab und laesst sich genau so zuruecknehmen', async (t) => {
  const a = packen(t);
  const { l, stand } = anSerie(a, { start: '2027-01-05', repeat: woche([2]) });
  const [x] = a.teil(MAMA, l, 'Badehose', [LENA]);
  const rest = a.teil(MAMA, l, 'Handtuch', [LENA, BEN]);
  a.ruf('PUT /api/packs/items/:id/done', LENA, { done: true }, x);
  const alles = (d, id = l) => a.ruf('PUT /api/packs/:id/done', LENA, d, id);
  assert.deepEqual(alles({ done: true }), { ids: rest });
  assert.deepEqual([stand()[1], alles({ done: true })], [[true, true, true], { ids: [] }]);
  assert.deepEqual(await a.um('2027-01-04', '18:00'), []);
  alles({ done: false, ids: rest });
  assert.deepEqual(stand()[1], [true, false, false]);
  // Naechste Woche ist wieder alles offen, auch was vom letzten Mal noch einen Haken traegt
  t.mock.timers.setTime(zeitpunkt('2027-01-06', '09:00'));
  assert.deepEqual(alles({ done: true }).ids.length, 3);
  const v = a.liste(MAMA, { template: true });
  assert.throws(() => alles({ done: true }, v), status(400));
  assert.throws(() => alles({ done: false }), status(400));
  assert.throws(() => alles({ done: true }, 999), status(404));
});

test('Erinnerung am Vorabend: nur Eingetragene, nur was fehlt, Kleines bei den Erwachsenen', async (t) => {
  const a = packen(t);
  const e = a.termin(MAMA, { title: 'Bad', start: '2027-01-06', members: [MAMA, LENA, BEN] });
  const l = a.liste(MAMA, { event: { id: e, date: '2027-01-06' }, remind: true });
  a.teil(MAMA, l, 'Handtuch', [MAMA, LENA, BEN, PAPA]);
  for (const x of ['A', 'B', 'C', 'D', 'E']) a.teil(MAMA, l, x);
  const [brille] = a.teil(MAMA, l, 'Brille', [LENA]);
  a.ruf('PUT /api/packs/items/:id/done', LENA, { done: true }, brille);
  assert.deepEqual(await a.um('2027-01-05', '17:59'), []);
  const titel = 'Packliste „Schwimmbad“ für morgen';
  const pfad = `/?ansicht=einkauf&packliste=${l}`;
  assert.deepEqual(await a.um('2027-01-05', '18:00'), [
    [MAMA, titel, 'Es fehlt noch: Du: Handtuch · Gemeinsam: A, B, C, D und 1 weitere · Ben: noch 1 · Papa: noch 1', pfad],
    [LENA, titel, 'Es fehlt noch: Du: Handtuch', pfad],
  ]);
  assert.deepEqual(await a.um('2027-01-05', '18:01'), []);
  // Alles gepackt, ausgeschaltet oder zu spaet verbunden: still
  const zweiter = a.termin(MAMA, { title: 'Zoo', start: '2027-01-09', members: [MAMA] });
  const fertig = a.liste(MAMA, { event: { id: zweiter, date: '2027-01-09' }, remind: true });
  const [x] = a.teil(MAMA, fertig, 'X');
  a.ruf('PUT /api/packs/items/:id/done', MAMA, { done: true }, x);
  const aus = a.liste(MAMA, { event: { id: zweiter, date: '2027-01-09' }, remind: false });
  a.teil(MAMA, aus, 'Y');
  assert.deepEqual(await a.um('2027-01-08', '18:00'), []);
  a.ruf('PUT /api/packs/:id', MAMA, { name: 'Spaet', remind: true }, aus);
  assert.deepEqual((await a.um('2027-01-08', '18:05')).length, 1); // in derselben Minute eingeschaltet
});
