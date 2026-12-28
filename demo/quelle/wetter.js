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
  return { hourly: { time: sp(0), temperature_2m: sp(1), weather_code: sp(2), precipitation_probability: sp(3), is_day: sp(4) }, daily: { time: TAGE.map((_, i) => plusTage(tag, i)), temperature_2m_min: TAGE.map((t) => t[0]), temperature_2m_max: TAGE.map((t) => t[1]), weather_code: TAGE.map((t) => t[2]), precipitation_probability_max: TAGE.map((t) => t[3]) } };
}
module.exports = { hole };
