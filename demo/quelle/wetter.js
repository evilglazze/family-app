'use strict';
// Erfundenes Wetter im Format von Open-Meteo. Die Demo ruft keine fremden Server auf.
const { ortszeit, plusTage } = require('FAMILIE/zeit.js');
const TAGE = [[6, 15, 2, 10], [7, 17, 1, 5], [8, 14, 61, 70], [5, 12, 3, 25], [6, 16, 0, 0], [9, 18, 2, 10], [8, 13, 80, 60], [6, 15, 1, 5]];
async function hole(url) {
  const u = new URL(url);
  if (u.pathname.endsWith('/search')) { const name = u.searchParams.get('name'); return { results: [{ name, latitude: 50, longitude: 10, country_code: 'DE', population: 1, admin1: 'Demoland', country: 'Deutschland', feature_code: 'PPL' }] }; }
  const { tag, uhrzeit } = ortszeit(Date.now()); const stunde = Number(uhrzeit.slice(0, 2));
  const temp = (t, h) => Math.round(t[0] + (t[1] - t[0]) * Math.max(0, Math.sin(((h - 5) / 18) * Math.PI)));
  if (u.searchParams.has('current')) { const t = TAGE[0]; return { current: { temperature_2m: temp(t, stunde), weather_code: t[2], is_day: stunde > 6 && stunde < 20 ? 1 : 0 }, daily: { temperature_2m_max: [t[1]], temperature_2m_min: [t[0]], precipitation_probability_max: [t[3]] } }; }
  const std = TAGE.flatMap((t, i) => [...Array(24)].map((_, h) => [`${plusTage(tag, i)}T${String(h).padStart(2, '0')}:00`, temp(t, h), t[2], t[3], h > 6 && h < 20 ? 1 : 0]));
  const sp = (n) => std.map((s) => s[n]);
  if (url.includes('apparent_temperature')) return { hourly: { time: sp(0), temperature_2m: sp(1), apparent_temperature: sp(1).map((x) => x - 2), weather_code: std.map((s, i) => (i % 24 > 9 && i % 24 < 15 ? s[2] : Math.min(s[2], 3))), precipitation_probability: std.map((s, i) => Math.round(s[3] * [.2, .4, .8, 1, .5, .3][Math.floor((i % 24) / 4)] / 5) * 5), precipitation: std.map((s, i) => (s[3] < 50 ? 0 : [.1, .4, 1.2, 2.3, .6, 0][Math.floor((i % 24) / 4)])), wind_speed_10m: std.map((_, i) => 8 + (i * 7) % 11), is_day: sp(4) },
    daily: { time: TAGE.map((_, i) => plusTage(tag, i)), temperature_2m_min: TAGE.map((t) => t[0]), temperature_2m_max: TAGE.map((t) => t[1]), weather_code: TAGE.map((t) => t[2]), precipitation_probability_max: TAGE.map((t) => t[3]), precipitation_sum: TAGE.map((t) => t[3] / 20), wind_speed_10m_max: TAGE.map((_, i) => 18 + i), sunrise: TAGE.map((_, i) => `${plusTage(tag, i)}T08:2${i}`), sunset: TAGE.map((_, i) => `${plusTage(tag, i)}T16:3${i}`) } };
  return { hourly: { time: sp(0), temperature_2m: sp(1), weather_code: sp(2), precipitation_probability: sp(3), is_day: sp(4) }, daily: { time: TAGE.map((_, i) => plusTage(tag, i)), temperature_2m_min: TAGE.map((t) => t[0]), temperature_2m_max: TAGE.map((t) => t[1]), weather_code: TAGE.map((t) => t[2]), precipitation_probability_max: TAGE.map((t) => t[3]) } };
}
// Eine erfundene Warnung, damit man das Ausrufezeichen sieht. Sie gilt immer ab jetzt fuer ein paar Stunden.
async function holeWarnungen() {
  const stunde = Math.floor(Date.now() / 3600000) * 3600000;
  return { alerts: [{ status: 'actual', severity: 'minor', event_de: 'WINDBÖEN', onset: new Date(stunde).toISOString(), expires: new Date(stunde + 5 * 3600000).toISOString(),
    description_de: 'Es treten Windböen mit Geschwindigkeiten um 55 km/h aus westlicher Richtung auf.', instruction_de: 'Sichert lose Gegenstände auf Balkon und Terrasse.' }] };
}
module.exports = { hole, holeWarnungen };
