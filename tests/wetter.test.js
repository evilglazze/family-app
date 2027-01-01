'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { neuesWetter, ortsname, waehleOrt } = require('../server/wetter.js');
const { aufbau, MAMA, PAPA, OPA } = require('./hilfe.js');

const ANTWORT = () => ({ current: { temperature_2m: 3.4, weather_code: 61, is_day: 1 }, daily: { temperature_2m_max: [6.2], temperature_2m_min: [-0.8], precipitation_probability_max: [40] } });
function bau(t, ohneOrt = false) {
  const a = aufbau(t);
  const { db } = a;
  const s = { jetzt: Date.parse('2027-01-04T10:00:00Z'), urls: [], antwort: ANTWORT, db, a };
  s.w = neuesWetter({ db, live: { melde() {} }, uhr: () => s.jetzt, hole: async (url) => { s.urls.push(url); return s.antwort(); } });
  s.ruf = (name, daten = {}) => s.w.routen[name].lauf({ daten });
  if (!ohneOrt) s.ruf('PUT /api/weather/place', { name: 'Lindau', lat: 47.55, lon: 9.68 });
  return s;
}
test.before((t) => { console.error = () => {}; console.log = () => {}; });

test('Wetter: ohne Heimatort kein Abruf, sondern ein Vermerk', async (t) => {
  const s = bau(t, true);
  assert.equal(s.w.ort(), null);
  await s.w.starten();
  assert.deepEqual(await s.ruf('GET /api/weather'), { place: null, weather: null, unset: true, alerts: null });
  assert.deepEqual(await s.ruf('GET /api/weather/forecast'), { place: null, forecast: null });
  assert.equal(s.urls.length, 0);
});

test('Wetter: Heimatort, Zwischenspeicher, gemeinsame Abfrage', async (t) => {
  const s = bau(t);
  const [a, b] = await Promise.all([s.ruf('GET /api/weather'), s.ruf('GET /api/weather')]);
  assert.deepEqual(a, { place: 'Lindau', weather: { temp: 3.4, code: 61, day: true, max: 6.2, min: -0.8, rain: 40, at: s.jetzt }, alerts: null });
  assert.deepEqual(a, b);
  s.jetzt += 14 * 60000;
  await s.ruf('GET /api/weather');
  assert.equal(s.urls.length, 1);
  s.jetzt += 2 * 60000;
  await s.ruf('GET /api/weather');
  assert.equal(s.urls.length, 2);
});

test('Wetter: Stoerung zeigt kurz den letzten Stand, dann nichts', async (t) => {
  const s = bau(t);
  await s.ruf('GET /api/weather');
  s.antwort = () => { throw new Error('weg'); };
  s.jetzt += 3600000;
  assert.equal((await s.ruf('GET /api/weather')).weather.temp, 3.4);
  await s.ruf('GET /api/weather');
  assert.equal(s.urls.length, 2); // nicht sofort noch einmal
  s.jetzt += 2 * 3600000;
  assert.equal((await s.ruf('GET /api/weather')).weather, null);
  for (const falsch of [null, {}, { current: { temperature_2m: 'x' } }, { ...ANTWORT(), daily: {} }]) {
    s.antwort = () => falsch;
    s.jetzt += 5 * 60000;
    assert.equal((await s.ruf('GET /api/weather')).weather, null);
  }
  s.antwort = () => ({ ...ANTWORT(), daily: { ...ANTWORT().daily, precipitation_probability_max: [null] } });
  s.jetzt += 5 * 60000;
  assert.equal((await s.ruf('GET /api/weather')).weather.rain, null);
});

test('Wetter: Standort wird gerundet und nicht gespeichert', async (t) => {
  const s = bau(t);
  const r = await s.ruf('POST /api/weather', { lat: 50.123456, lon: 7.987654 });
  assert.equal(r.place, null);
  assert.match(s.urls[0], /latitude=50\.12&longitude=7\.99&/);
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM meta WHERE wert LIKE '%50.12%'").get().n, 0);
  for (const d of [{}, { lat: '50', lon: 7 }, { lat: 91, lon: 7 }, { lat: 50, lon: 181 }, { lat: NaN, lon: 1 }]) await assert.rejects(s.ruf('POST /api/weather', d), { status: 400 });
});

test('Wetter: Ort suchen und einstellen', async (t) => {
  const s = bau(t);
  s.antwort = () => ({ results: [{ name: 'Köln', admin1: 'Nordrhein-Westfalen', country: 'Deutschland', latitude: 50.93333, longitude: 6.95 }, { name: 'kaputt' }] });
  assert.deepEqual(await s.ruf('POST /api/weather/search', { name: ' Köln & Umgebung ' }), { places: [{ name: 'Köln', region: 'Nordrhein-Westfalen, Deutschland', lat: 50.93333, lon: 6.95 }] });
  assert.match(s.urls[0], /name=K%C3%B6ln%20%26%20Umgebung&/);
  s.antwort = () => ({});
  assert.deepEqual(await s.ruf('POST /api/weather/search', { name: '88131' }), { places: [] });
  s.antwort = () => { throw new Error('weg'); };
  await assert.rejects(s.ruf('POST /api/weather/search', { name: 'Bonn' }), { status: 422 });
  await assert.rejects(s.ruf('POST /api/weather/search', { name: ' ' }), { status: 400 });
  s.ruf('PUT /api/weather/place', { name: 'Köln', lat: 50.93333, lon: 6.95 });
  assert.deepEqual(s.w.ort(), { name: 'Köln', lat: 50.93, lon: 6.95 });
  assert.throws(() => s.ruf('PUT /api/weather/place', { name: '', lat: 1, lon: 1 }), { status: 400 });
});

test('Ortsname aus dem Ortsfeld: nie Strasse, im Zweifel nichts', () => {
  for (const [text, name] of [
    ['Musterweg 14, Oberdorf, 24937 Flensburg, Deutschland', 'Flensburg'], ['Am Ring 3, 88131 Lindau', 'Lindau'], ['Weg 1, 60311 Frankfurt am Main', 'Frankfurt am Main'], ['Weg 1, 88131 Lindau Deutschland', 'Lindau'],
    ['Bamberg', 'Bamberg'], ['Bad Tölz', 'Bad Tölz'], ['Reithof, Celle', 'Celle'], ['Musterdorf-Weiler', 'Musterdorf-Weiler'], ['Gasse 2, 1010 Wien', 'Wien'],
    ['R. 103', null], ['Raum 405', null], ['104', null], ['Seniorenheim St. Martin', null], ['Praxis Dr. Muster', null], ['Musterstraße 12', null], ['Musterstraße', null], ['Bahnhofstr. 3', null],
    ['Mannheim', 'Mannheim'], ['Hildesheim', 'Hildesheim'], ['Germering', 'Germering'], ['Vereinsheim', null], ['Pflegeheim', null], ['Halle', null], ['Turnhalle', null], ['Musikschule', null], ['', null], ['bei Oma', null], ['Köln ⏩ Bonn', null],
  ]) assert.equal(ortsname(text), name, text);
  const o = (name, country_code, population, latitude = 1) => ({ name, country_code, population, latitude, longitude: 7, feature_code: 'PPL' });
  assert.equal(waehleOrt([o('Flensburg', 'AT', 98), o('Flensburg', 'DE', 18749, 50.301)], 'Flensburg').lat, 50.3);
  assert.equal(waehleOrt([o('Rothenburg', 'DE'), o('Rothenburg ob der Tauber', 'DE', 33820), o('Rothenburgsort', 'DE', 99999)], 'rothenburg').name, 'Rothenburg ob der Tauber');
  assert.equal(waehleOrt([o('Lindauenthal', 'DE', 5)], 'Lindau'), null);
});

const TAGE = Array.from({ length: 8 }, (_, i) => `2027-01-${String(4 + i).padStart(2, '0')}`);
const VORSCHAU = () => {
  const time = TAGE.flatMap((t) => Array.from({ length: 24 }, (_, n) => `${t}T${String(n).padStart(2, '0')}:00`));
  const f = (fn) => time.map((_, i) => fn(i % 24, Math.floor(i / 24)));
  return { hourly: { time, temperature_2m: f((n, d) => n + d), weather_code: f((n) => (n === 11 ? 61 : 3)), precipitation_probability: f((n) => n * 2), is_day: f((n) => (n > 7 && n < 17 ? 1 : 0)) },
    daily: { time: TAGE, temperature_2m_min: TAGE.map((_, i) => i), temperature_2m_max: TAGE.map((_, i) => 23 + i), weather_code: TAGE.map(() => 61), precipitation_probability_max: TAGE.map((_, i) => (i === 7 ? null : 46)) } };
};
test('Wetter an Terminen: Zeitraum, Sichtbarkeit, Abrufe', async (t) => {
  const s = bau(t);
  const gefragt = [];
  s.w = neuesWetter({ db: s.db, live: { melde() {} }, uhr: () => s.jetzt, hole: async (url) => {
    gefragt.push(decodeURIComponent(url));
    if (s.kaputt) throw new Error('weg');
    if (!url.includes('geocoding')) return VORSCHAU();
    return url.includes('Nirgendwo') ? {} : { results: [{ name: 'Flensburg', country_code: 'DE', population: 1, latitude: 50.3, longitude: 7.61 }] };
  } });
  const route = s.w.terminRoute({ lauf: ({ query, sitzung }) => ({ events: s.a.liste(sitzung.member.id, query.get('from'), query.get('to')) }) });
  const ruf = async (wer) => (await route.lauf({ sitzung: { member: s.a.person(wer) } })).events;
  assert.deepEqual(await ruf(MAMA), []);
  assert.equal(gefragt.length, 0);
  const ort = 'Geheimweg 14, 24937 Flensburg';
  const id = s.a.neu(MAMA, { title: 'Friseur', place: ort, start: '2027-01-05', startTime: '10:30', end: '2027-01-05', endTime: '12:00', private: true });
  s.a.neu(MAMA, { place: ort, start: '2027-01-06', startTime: '', end: '2027-01-08' });
  s.a.neu(MAMA, { place: ort, start: '2027-01-11', startTime: '09:00', end: '2027-01-14', endTime: '10:00' });
  s.a.neu(MAMA, { place: ort, start: '2027-01-12' });
  s.a.neu(MAMA, { place: 'R. 103' });
  s.a.neu(MAMA, { place: '12345 Nirgendwo' });
  s.a.neu(MAMA, { place: ort, start: '2027-01-07', startTime: '20:00', end: '2027-01-08', endTime: '01:00' });
  const e = await ruf(MAMA);
  assert.deepEqual(e.find((x) => x.id === id), { id, start: '2027-01-05', for: ort, place: 'Flensburg', days: [{ date: '2027-01-05', min: 11, max: 12, code: 61, rain: 24, day: true }] });
  assert.deepEqual(e.map((x) => [x.start, x.days.map((d) => `${d.date.slice(8)} ${d.min}-${d.max} ${d.rain}`)]), [
    ['2027-01-05', ['05 11-12 24']], ['2027-01-06', ['06 2-25 46', '07 3-26 46', '08 4-27 46']], ['2027-01-07', ['07 23-26 46', '08 4-4 2']], ['2027-01-11', ['11 16-30 46']]]);
  assert.equal(gefragt.length, 3); // zwei Orte gesucht, eine Vorhersage
  assert.ok(gefragt.every((u) => !/Geheimweg|Friseur|24937|103/.test(u)));
  // Andere sehen nur, was sie sehen duerfen
  assert.equal((await ruf(PAPA)).some((x) => x.id === id), false);
  assert.deepEqual(await ruf(OPA), []);
  assert.equal(gefragt.length, 3);
  // Stoerung: der letzte Stand gilt weiter, spaeter nichts mehr
  s.kaputt = true;
  s.jetzt += 2 * 3600000;
  assert.equal((await ruf(MAMA)).length, 4);
  s.jetzt += 11 * 3600000;
  assert.deepEqual(await ruf(MAMA), []);
});

const AUSSICHT = () => {
  const v = VORSCHAU();
  const h = v.hourly.time;
  return { hourly: { ...v.hourly, apparent_temperature: h.map((_, i) => i % 24 - 3), precipitation: h.map((_, i) => (i % 24) / 10), wind_speed_10m: h.map(() => 12.4) },
    daily: { ...v.daily, precipitation_sum: TAGE.map(() => 1.2), wind_speed_10m_max: TAGE.map(() => 30), sunrise: TAGE.map((t) => `${t}T08:21`), sunset: TAGE.map((t, i) => (i === 7 ? null : `${t}T16:40`)) } };
};
test('Ausfuehrliche Vorhersage: Stunden, Tage, Zwischenspeicher, Stoerung', async (t) => {
  const s = bau(t);
  s.antwort = AUSSICHT;
  const [a] = await Promise.all([s.ruf('GET /api/weather/forecast'), s.ruf('GET /api/weather/forecast')]);
  assert.equal(s.urls.length, 1);
  assert.equal(a.place, 'Lindau');
  assert.deepEqual([a.forecast.hours.length, a.forecast.days.length, a.forecast.at], [192, 8, s.jetzt]);
  assert.deepEqual(a.forecast.hours[11], { time: '2027-01-04T11:00', temp: 11, feels: 8, code: 61, rain: 24, mm: 1.2, wind: 12.4, day: true });
  assert.deepEqual(a.forecast.days[0], { date: '2027-01-04', min: 0, max: 23, code: 61, rain: 46, sum: 1.2, wind: 30, sunrise: '08:21', sunset: '16:40' });
  assert.deepEqual([a.forecast.days[7].rain, a.forecast.days[7].sunset], [null, null]);
  s.jetzt += 31 * 60000;
  await s.ruf('GET /api/weather/forecast');
  assert.equal(s.urls.length, 2);
  // Standort: gerundet, ohne Namen und nie gespeichert
  assert.equal((await s.ruf('POST /api/weather/forecast', { lat: 50.123456, lon: 7.987654 })).place, null);
  assert.match(s.urls[2], /latitude=50\.12&longitude=7\.99&/);
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM meta WHERE wert LIKE '%50.12%'").get().n, 0);
  await assert.rejects(s.ruf('POST /api/weather/forecast', { lat: 91, lon: 7 }), { status: 400 });
  // Letzter Stand gilt weiter, irgendwann nicht mehr
  s.antwort = () => { throw new Error('weg'); };
  s.jetzt += 3 * 3600000;
  assert.equal((await s.ruf('GET /api/weather/forecast')).forecast.days.length, 8);
  s.jetzt += 12 * 3600000;
  assert.equal((await s.ruf('GET /api/weather/forecast')).forecast, null);
  for (const kaputt of [null, {}, VORSCHAU(), { ...AUSSICHT(), hourly: { ...AUSSICHT().hourly, time: ['<b>'] } }, { ...AUSSICHT(), daily: { ...AUSSICHT().daily, sunrise: 'x', temperature_2m_max: TAGE.map(() => '<img>') } }]) {
    s.antwort = () => kaputt;
    s.jetzt += 5 * 60000;
    assert.equal((await s.ruf('GET /api/weather/forecast')).forecast, null);
  }
  // Fehlende Stunden am Ende fallen weg, eine unbrauchbare Sonnenzeit bleibt leer
  const luecke = AUSSICHT(); luecke.hourly.temperature_2m[191] = null; luecke.daily.sunrise[0] = '<script>';
  s.antwort = () => luecke;
  s.jetzt += 5 * 60000;
  const { forecast } = await s.ruf('GET /api/weather/forecast');
  assert.deepEqual([forecast.hours.length, forecast.days[0].sunrise], [191, null]);
});

// ---------- Amtliche Warnungen ----------
const { neueWarnungen, pruefeWarnungen } = require('../server/warnungen.js');
const W = (mehr = {}) => ({ id: 1, status: 'actual', effective: '2027-01-04T08:00:00+00:00', onset: '2027-01-04T13:00:00+00:00', expires: '2027-01-04T19:00:00+00:00', severity: 'moderate', event_de: 'SCHWERE STURMBÖEN', description_de: 'Es treten Böen auf.', instruction_de: 'Gegenstände sichern.', ...mehr });
function bauMitWarnungen(t) {
  const a = aufbau(t);
  const s = { jetzt: Date.parse('2027-01-04T10:00:00Z'), urls: [], alerts: () => ({ alerts: [W()] }), wetterUrls: [] };
  const warnungen = neueWarnungen({ db: a.db, uhr: () => s.jetzt, warte: 50, hole: async (url) => { s.urls.push(url); return s.alerts(); } });
  s.w = neuesWetter({ db: a.db, live: { melde() {} }, warnungen, uhr: () => s.jetzt, hole: async (url) => { s.wetterUrls.push(url); return ANTWORT(); } });
  s.ruf = (name, daten = {}) => s.w.routen[name].lauf({ daten });
  return s;
}

test('Warnungen: lesbarer Titel, hoechste Stufe zuerst, doppelte einmal', () => {
  const l = pruefeWarnungen({ alerts: [W({ severity: 'minor', event_de: 'GLÄTTE' }), W(), W({ id: 2 }), W({ severity: 'extreme', event_de: 'SCHWERES GEWITTER mit ORKANBÖEN und HAGEL', expires: null }), W({ severity: 'neu', event_de: 'ERHÖHTE UV-INTENSITÄT' }), W({ status: 'test' })] });
  assert.deepEqual(l.map((w) => [w.level, w.title]), [[4, 'Schweres Gewitter mit Orkanböen und Hagel'], [2, 'Schwere Sturmböen'], [1, 'Glätte'], [1, 'Erhöhte UV-Intensität']]);
  assert.equal(l[0].until, null);
  for (const falsch of [null, {}, { alerts: 'x' }, { alerts: [W({ onset: 'bald' })] }, { alerts: [W({ expires: 5 })] }]) assert.throws(() => pruefeWarnungen(falsch));
});

test('Warnungen: nur fuer den Heimatort, nie mit dem Standort, zwischengespeichert', async (t) => {
  const s = bauMitWarnungen(t);
  assert.equal((await s.ruf('GET /api/weather')).alerts, null);
  assert.equal(s.urls.length, 0);
  s.ruf('PUT /api/weather/place', { name: 'Lindau', lat: 47.5512, lon: 9.6834 });
  const { alerts } = await s.ruf('GET /api/weather');
  assert.deepEqual(alerts, { place: 'Lindau', failed: false, outside: false, at: s.jetzt, list: [{ level: 2, title: 'Schwere Sturmböen', from: Date.parse('2027-01-04T13:00:00Z'), until: Date.parse('2027-01-04T19:00:00Z'), text: 'Es treten Böen auf.', advice: 'Gegenstände sichern.' }] });
  const mobil = await s.ruf('POST /api/weather', { lat: 50.12, lon: 7.99 });
  assert.equal(mobil.place, null);
  assert.equal(mobil.alerts.place, 'Lindau');
  assert.equal(s.urls.length, 1);
  assert.match(s.urls[0], /\?lat=47\.55&lon=9\.68$/);
  s.jetzt += 11 * 60000;
  await s.ruf('GET /api/weather');
  assert.equal(s.urls.length, 2);
  s.jetzt = Date.parse('2027-01-04T19:00:01Z'); // abgelaufen
  assert.deepEqual((await s.ruf('GET /api/weather')).alerts.list, []);
});

test('Warnungen: Stoerung ist keine Entwarnung und haelt das Wetter nicht auf', async (t) => {
  const s = bauMitWarnungen(t);
  s.ruf('PUT /api/weather/place', { name: 'Lindau', lat: 47.55, lon: 9.68 });
  await s.ruf('GET /api/weather');
  s.alerts = () => { throw new Error('weg'); };
  s.jetzt += 30 * 60000;
  assert.equal((await s.ruf('GET /api/weather')).alerts.list.length, 1);
  s.jetzt += 31 * 60000;
  const weg = await s.ruf('GET /api/weather');
  assert.deepEqual([weg.alerts.failed, weg.alerts.list, weg.weather.temp], [true, [], 3.4]);
  s.alerts = () => new Promise(() => {}); // antwortet nie
  s.jetzt += 3 * 60000;
  assert.equal((await s.ruf('GET /api/weather')).alerts.failed, true);
});

test('Warnungen: Orte im Ausland, Ausschalten', async (t) => {
  const b = bauMitWarnungen(t);
  b.ruf('PUT /api/weather/place', { name: 'Bregenz', lat: 47.5, lon: 9.75 });
  b.alerts = () => { throw new Error('Status 404'); };
  const aus = (await b.ruf('GET /api/weather')).alerts;
  assert.deepEqual([aus.outside, aus.failed, aus.list], [true, false, []]);
  assert.throws(() => b.ruf('PUT /api/weather/alerts', { on: 'ja' }), { status: 400 });
  b.ruf('PUT /api/weather/alerts', { on: false });
  assert.equal(b.w.warnungenAn(), false);
  assert.equal((await b.ruf('GET /api/weather')).alerts, null);
  b.ruf('PUT /api/weather/alerts', { on: true });
  assert.equal(b.w.warnungenAn(), true);
});
