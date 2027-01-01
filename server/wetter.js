'use strict';
const { ApiFehler } = require('./pruefe.js');
const { ortszeit, plusTage } = require('./zeit.js');

// Wetter von Open-Meteo, Daten unter CC BY 4.0. Die App nennt die Quelle bei der Anzeige.
// Nach draussen gehen nur gerundete Koordinaten oder der gesuchte Ortsname, nie wer fragt.
const VORHERSAGE = 'https://api.open-meteo.com/v1/forecast';
const ORTE = 'https://geocoding-api.open-meteo.com/v1/search';
const FRISCH_MS = 15 * 60 * 1000;
const NOTFALLS_MS = 2 * 3600 * 1000;
const PAUSE_MS = 2 * 60 * 1000;
const HOECHSTENS_ORTE = 50;
const VORSCHAU_TAGE = 8;
const VORSCHAU_FRISCH_MS = 60 * 60 * 1000;
const AUSSICHT_FRISCH_MS = 30 * 60 * 1000;
const VORSCHAU_NOTFALLS_MS = 12 * 3600 * 1000;
const ABRUFE_JE_TAG = 2000; // Open-Meteo erlaubt 10000

async function holeAusNetz(url) {
  const antwort = await fetch(url, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!antwort.ok) throw new Error(`Status ${antwort.status}`);
  return antwort.json();
}

const zahl = (w, von, bis) => { if (typeof w !== 'number' || !(w >= von && w <= bis)) throw new Error('unerwartete Antwort'); return w; };
// Fremde Daten: nur uebernehmen, was genau so aussieht wie erwartet.
function pruefeWetter(a) {
  const { current: c, daily: d } = a || {};
  const regen = d?.precipitation_probability_max?.[0];
  return {
    temp: zahl(c?.temperature_2m, -90, 70), code: zahl(c?.weather_code, 0, 99), day: c.is_day !== 0,
    max: zahl(d?.temperature_2m_max?.[0], -90, 70), min: zahl(d?.temperature_2m_min?.[0], -90, 70),
    rain: regen == null ? null : zahl(regen, 0, 100),
  };
}

// ---------- Ort aus dem Ortsfeld ----------
// Heraus kommt hoechstens ein Ortsname, nie Strasse oder Hausnummer. Im Zweifel null, dann gibt es kein Wetter.
const KEIN_ORT = new Set(['deutschland', 'schule', 'grundschule', 'kita', 'kindergarten', 'halle', 'turnhalle', 'sporthalle', 'büro', 'arbeit', 'zuhause', 'daheim', 'online', 'praxis',
  'kirche', 'garten', 'hof', 'oma', 'opa', 'schwimmbad', 'hallenbad', 'freibad', 'sportplatz', 'spielplatz', 'bahnhof', 'rathaus', 'krankenhaus', 'raum', 'saal']);
const ORTSNAME = /^(?:(?:Bad|Sankt|St\.) )?\p{Lu}[\p{L}]+(?:-\p{L}+)*(?: (?:am|an der|an dem|bei|im|in der|ob der|vor der|a\. ?d\.) \p{Lu}[\p{L}]+| \(\p{L}+\))?$/u;
function ortsname(text) {
  const plz = /(?:^|[^\p{L}\d])\d{4,5}\s+(\p{Lu}[^,;\d]*)/u.exec(text);
  if (plz) return plz[1].replace(/\s+(Deutschland|Germany)\s*$/i, '').trim().slice(0, 60) || null;
  const teile = text.split(/[,;]/).map((t) => t.trim()).filter((t) => t && !/^(deutschland|germany)$/i.test(t));
  const letzter = teile.at(-1) || '';
  if (!ORTSNAME.test(letzter) || KEIN_ORT.has(letzter.toLowerCase()) || /(stra(ss|ß)e|str|weg|platz|allee|gasse|halle|schule|haus|zentrum|(alten|pflege|senioren|vereins|jugend|wohn|tier|kinder|pfarr|schützen)heim)$/i.test(letzter.replace(/ .*/, ''))) return null;
  return letzter;
}
// Mehrere Orte heissen gleich: genauer Name oder Name mit Zusatz ("Limburg an der Lahn"), Deutschland vor
// dem Rest, dann der mit den meisten Einwohnern. Den gewaehlten Ort zeigt die App an.
function waehleOrt(liste, name) {
  const klein = name.toLocaleLowerCase('de');
  const passend = liste.filter((o) => {
    const n = typeof o?.name === 'string' ? o.name.toLocaleLowerCase('de') : '';
    return (n === klein || n.startsWith(`${klein} `)) && Number.isFinite(o.latitude) && Number.isFinite(o.longitude) && /^PPL/.test(o.feature_code ?? 'PPL');
  });
  const rang = (o) => [o.country_code === 'DE' ? 1 : 0, Number(o.population) || 0];
  const bester = passend.sort((a, b) => rang(b)[0] - rang(a)[0] || rang(b)[1] - rang(a)[1])[0];
  return bester ? { name: bester.name.slice(0, 80), ...rundePunkt(bester.latitude, bester.longitude) } : null;
}

// ---------- Vorhersage ----------
function pruefeVorhersage(a) {
  const { hourly: s, daily: d } = a || {};
  const liste = (l, n, von, bis, leer) => { if (!Array.isArray(l) || l.length < n) throw new Error('unerwartete Antwort'); return l.map((w) => (w === null && leer ? null : zahl(w, von, bis))); };
  if (!Array.isArray(d?.time) || !d.time.length || !d.time.every((t) => /^\d{4}-\d\d-\d\d$/.test(t)) || !Array.isArray(s?.time)) throw new Error('unerwartete Antwort');
  // Am Ende der Vorhersage koennen einzelne Werte fehlen.
  const stunden = [s.temperature_2m, s.weather_code, s.precipitation_probability, s.is_day].map((l, i) => liste(l, s.time.length, ...[[-90, 70], [0, 99], [0, 100], [0, 1]][i], true));
  const tage = [d.temperature_2m_min, d.temperature_2m_max, d.weather_code, d.precipitation_probability_max].map((l, i) => liste(l, d.time.length, ...[[-90, 70], [-90, 70], [0, 99], [0, 100]][i], true));
  return { stelle: new Map(s.time.map((t, i) => [t, i])), stunden, tage: new Map(d.time.map((t, i) => [t, tage.map((l) => l[i])])) };
}
// Fuer das Fenster mit der ausfuehrlichen Vorhersage: jede Stunde und jeder Tag einzeln.
function pruefeAussicht(a) {
  const { hourly: s, daily: d } = a || {};
  const zeiten = (l, muster) => { if (!Array.isArray(l) || !l.length || l.length > 400 || !l.every((t) => typeof t === 'string' && muster.test(t))) throw new Error('unerwartete Antwort'); return l; };
  const liste = (l, n, von, bis) => { if (!Array.isArray(l) || l.length < n) throw new Error('unerwartete Antwort'); return l.map((w) => (w === null ? null : zahl(w, von, bis))); };
  const stunden = zeiten(s?.time, /^\d{4}-\d\d-\d\dT\d\d:00$/);
  const tage = zeiten(d?.time, /^\d{4}-\d\d-\d\d$/);
  const [temp, feels, code, rain, mm, wind, hell] = [['temperature_2m', -90, 70], ['apparent_temperature', -120, 90], ['weather_code', 0, 99], ['precipitation_probability', 0, 100], ['precipitation', 0, 500], ['wind_speed_10m', 0, 500], ['is_day', 0, 1]].map(([k, von, bis]) => liste(s[k], stunden.length, von, bis));
  const [min, max, tcode, train, sum, twind] = [['temperature_2m_min', -90, 70], ['temperature_2m_max', -90, 70], ['weather_code', 0, 99], ['precipitation_probability_max', 0, 100], ['precipitation_sum', 0, 2000], ['wind_speed_10m_max', 0, 500]].map(([k, von, bis]) => liste(d[k], tage.length, von, bis));
  // Im hohen Norden geht die Sonne an manchen Tagen nicht auf, dann fehlt die Zeit.
  const uhrzeit = (l, i) => /T(\d\d:\d\d)$/.exec(typeof l?.[i] === 'string' ? l[i] : '')?.[1] ?? null;
  return {
    // Niederschlag meldet Open-Meteo fuer die Stunde davor. Was ab 15 Uhr faellt, steht also bei 16 Uhr.
    // Am Ende der Vorhersage koennen Werte fehlen. Ohne Temperatur oder Wetterlage ist die Stunde oder der Tag nichts wert.
    hours: stunden.map((time, i) => ({ time, temp: temp[i], feels: feels[i], code: code[i], rain: rain[i + 1] ?? null, mm: mm[i + 1] ?? null, wind: wind[i], day: hell[i] !== 0 })).filter((h) => h.temp !== null && h.code !== null),
    days: tage.map((date, i) => ({ date, min: min[i], max: max[i], code: tcode[i], rain: train[i], sum: sum[i], wind: twind[i], sunrise: uhrzeit(d.sunrise, i), sunset: uhrzeit(d.sunset, i) })).filter((t) => t.min !== null && t.max !== null && t.code !== null),
  };
}
function zusammen(v, tag, von, bis) {
  if (von === null) {
    const t = v.tage.get(tag);
    return !t || t.slice(0, 3).includes(null) ? null : { min: t[0], max: t[1], code: t[2], rain: t[3], day: true };
  }
  // Volle Stunden vom Beginn bis zum Ende. Ohne Ende zaehlt die Stunde des Beginns.
  const letzte = bis && bis > von ? Number(bis.slice(0, 2)) - (bis.endsWith(':00') ? 1 : 0) : 0;
  const i = [];
  for (let n = Number(von.slice(0, 2)); n <= Math.max(letzte, Number(von.slice(0, 2))); n++) {
    const s = v.stelle.get(`${tag}T${String(n).padStart(2, '0')}:00`);
    if (s === undefined || v.stunden[0][s] === null || v.stunden[1][s] === null) return null;
    i.push(s);
  }
  const werte = (k, versatz = 0) => i.map((s) => v.stunden[k][s + versatz] ?? null).filter((w) => w !== null);
  const regen = werte(2, 1); // gilt fuer die Stunde davor
  // Hoehere Codes stehen fuer das unangenehmere Wetter.
  return { min: Math.min(...werte(0)), max: Math.max(...werte(0)), code: Math.max(...werte(1)), rain: regen.length ? Math.max(...regen) : null, day: v.stunden[3][i[0]] !== 0 };
}

const rundePunkt = (lat, lon) => ({ lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 });
function lesePunkt(d) {
  const { lat, lon } = d;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new ApiFehler(400, 'Ungültige Daten.');
  // Zwei Nachkommastellen sind rund ein Kilometer, genauer braucht es das Wetter nicht.
  return rundePunkt(lat, lon);
}

function neuesWetter({ db, live, warnungen, hole = holeAusNetz, uhr = Date.now }) {
  const vorrat = new Map(); // "lat,lon" -> { daten, geholt, versucht, laufend }
  let gestoert = null; // zuletzt gemeldeter Zustand, damit das Protokoll nur Wechsel zeigt
  let zaehler = { tag: '', n: 0 };

  // null, solange in der Verwaltung noch kein Heimatort gewaehlt ist.
  function ort() {
    try { return JSON.parse(db.prepare("SELECT wert FROM meta WHERE schluessel = 'wetter_ort'").get().wert); } catch { return null; }
  }
  function verbrauche() {
    const { tag } = ortszeit(uhr());
    if (zaehler.tag !== tag) zaehler = { tag, n: 0 };
    if (zaehler.n >= ABRUFE_JE_TAG) throw new Error('Tagesgrenze erreicht');
    zaehler.n += 1;
  }

  // Warnungen gelten immer fuer den Heimatort, auch wenn das Wetter vom Standort kommt.
  const mitWarnungen = async (arbeit) => { const [antwort, alerts] = await Promise.all([arbeit, warnungen?.fuer(ort()) ?? null]); return { ...antwort, alerts }; };

  async function lade(e, lat, lon) {
    e.versucht = uhr();
    try {
      const url = process.env.WETTER_URL ?? VORHERSAGE;
      if (!url) return;
      verbrauche();
      e.daten = pruefeWetter(await hole(`${url}?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day`
        + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1'));
      e.geholt = uhr();
      if (gestoert !== false) console.log('[Wetter] Abruf klappt');
      gestoert = false;
    } catch (fehler) {
      // Ohne Koordinaten, das Protokoll soll keine Standorte enthalten.
      if (!gestoert) console.error(`[Wetter] Abruf fehlgeschlagen: ${fehler.message}${fehler.cause?.code ? ` (${fehler.cause.code})` : ''}`);
      gestoert = true;
    }
  }
  async function wetterFuer({ lat, lon }) {
    const schluessel = `${lat},${lon}`;
    const e = vorrat.get(schluessel) || { daten: null, geholt: 0, versucht: 0, laufend: null };
    vorrat.delete(schluessel); // wieder hinten einreihen, vorne faellt das Aelteste heraus
    vorrat.set(schluessel, e);
    if (vorrat.size > HOECHSTENS_ORTE) vorrat.delete(vorrat.keys().next().value);
    if (uhr() - e.geholt > FRISCH_MS && (e.laufend || uhr() - e.versucht > PAUSE_MS)) await (e.laufend ||= lade(e, lat, lon).finally(() => { e.laufend = null; }));
    // Klappt der Abruf gerade nicht, gilt der letzte Stand noch kurz, aber nicht ueber Mitternacht.
    return e.daten && uhr() - e.geholt < NOTFALLS_MS && ortszeit(e.geholt).tag === ortszeit(uhr()).tag ? { ...e.daten, at: e.geholt } : null;
  }

  // ---------- Vorhersage an Terminen ----------
  const orte = new Map(); // Ortsname -> { wert, geholt, versucht, laufend }, wert null heisst: gibt es nicht
  const vorhersagen = new Map(); // "lat,lon" -> dasselbe
  // Holt einen Wert hoechstens einmal je "frisch" und nach einem Fehler fruehestens nach der Pause.
  async function gehalten(speicher, schluessel, frisch, arbeit) {
    const e = speicher.get(schluessel) || { wert: null, geholt: 0, versucht: 0, laufend: null };
    speicher.delete(schluessel);
    speicher.set(schluessel, e);
    if (speicher.size > 300) speicher.delete(speicher.keys().next().value);
    if (e.laufend || (uhr() - e.geholt > frisch && uhr() - e.versucht > PAUSE_MS)) {
      await (e.laufend ||= (async () => {
        e.versucht = uhr();
        try { e.wert = await arbeit(); e.geholt = uhr(); } catch (fehler) { console.error(`[Wetter] Vorhersage fehlgeschlagen: ${fehler.message}`); }
      })().finally(() => { e.laufend = null; }));
    }
    return e;
  }
  const suche = async (name) => {
    verbrauche();
    const { results = [] } = await hole(`${process.env.WETTER_ORTE_URL ?? ORTE}?name=${encodeURIComponent(name)}&count=10&language=de&format=json`);
    if (!Array.isArray(results)) throw new Error('unerwartete Antwort');
    return waehleOrt(results, name);
  };
  async function vorhersage(name) {
    const punkt = (await gehalten(orte, name.toLocaleLowerCase('de'), 30 * 24 * 3600 * 1000, async () => {
      // "Musterdorf-Weiler" steht nicht in jedem Verzeichnis, der vordere Teil oft schon.
      return await suche(name) ?? (name.includes('-') ? await suche(name.split('-')[0]) : null);
    })).wert;
    if (!punkt) return null;
    const e = await gehalten(vorhersagen, `${punkt.lat},${punkt.lon}`, VORSCHAU_FRISCH_MS, async () => {
      verbrauche();
      return pruefeVorhersage(await hole(`${process.env.WETTER_URL ?? VORHERSAGE}?latitude=${punkt.lat}&longitude=${punkt.lon}&hourly=temperature_2m,weather_code,precipitation_probability,is_day`
        + `&daily=temperature_2m_min,temperature_2m_max,weather_code,precipitation_probability_max&timezone=Europe%2FBerlin&forecast_days=${VORSCHAU_TAGE}`));
    });
    return e.wert && uhr() - e.geholt < VORSCHAU_NOTFALLS_MS ? { name: punkt.name, v: e.wert } : null;
  }
  const aussichten = new Map(); // "lat,lon" -> dasselbe
  async function aussicht({ lat, lon }) {
    if (process.env.WETTER_URL === '') return null;
    const e = await gehalten(aussichten, `${lat},${lon}`, AUSSICHT_FRISCH_MS, async () => {
      verbrauche();
      return pruefeAussicht(await hole(`${process.env.WETTER_URL ?? VORHERSAGE}?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,apparent_temperature,weather_code,precipitation_probability,precipitation,wind_speed_10m,is_day`
        + `&daily=temperature_2m_min,temperature_2m_max,weather_code,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,sunrise,sunset&timezone=auto&forecast_days=${VORSCHAU_TAGE}`));
    });
    return e.wert && uhr() - e.geholt < VORSCHAU_NOTFALLS_MS ? { ...e.wert, at: e.geholt } : null;
  }
  // "liste" sind Termine, die die Person sehen darf. Je Termin und Tag kommt eine kurze Zusammenfassung.
  async function anTerminen(liste) {
    if (process.env.WETTER_URL === '') return [];
    const heute = ortszeit(uhr()).tag;
    const bis = plusTage(heute, VORSCHAU_TAGE - 1);
    const passend = liste.filter((e) => e.place && !e.birthday && e.start <= bis && e.end >= heute).map((e) => ({ e, name: ortsname(e.place) })).filter((x) => x.name);
    const namen = [...new Set(passend.map((x) => x.name))].slice(0, 25);
    const stand = new Map(await Promise.all(namen.map(async (n) => [n, await vorhersage(n)])));
    return passend.flatMap(({ e, name }) => {
      const s = stand.get(name);
      if (!s) return [];
      const days = [];
      for (let tag = e.start < heute ? heute : e.start; tag <= e.end && tag <= bis; tag = plusTage(tag, 1)) {
        const von = !e.startTime ? null : tag === e.start ? e.startTime : tag === e.end && e.endTime ? '00:00' : null;
        const w = zusammen(s.v, tag, von, tag === e.end ? e.endTime : '24:00');
        if (w) days.push({ date: tag, ...w });
      }
      return days.length ? [{ id: e.id, start: e.start, for: e.place, place: s.name, days }] : [];
    });
  }
  // Die Termine selbst liefert der Kalender, damit nur eine Stelle ueber die Sichtbarkeit entscheidet.
  const terminRoute = (termine) => ({ async lauf(ctx) {
    const heute = ortszeit(uhr()).tag;
    const query = new URLSearchParams({ from: heute, to: plusTage(heute, VORSCHAU_TAGE - 1) });
    return { events: await anTerminen(termine.lauf({ ...ctx, query }).events) };
  } });

  return {
    ort, terminRoute, warnungenAn: () => Boolean(warnungen?.an()),
    // Gleich nach dem Start einmal laden. So steht im Protokoll, ob der Server die Quelle erreicht.
    async starten() {
      if (!ort()) return;
      await Promise.all([wetterFuer(ort()), warnungen?.fuer(ort())]);
      if (process.env.WETTER_URL !== '' && await vorhersage(ort().name)) console.log('[Wetter] Vorhersage klappt');
    },
    // Ohne Ergebnis kommt weather: null statt eines Fehlers, das Wetter ist nur eine Zugabe.
    routen: {
      'GET /api/weather': { async lauf() { const o = ort(); return o ? mitWarnungen((async () => ({ place: o.name, weather: await wetterFuer(o) }))()) : { place: null, weather: null, unset: true, alerts: null }; } },
      // POST, damit der Standort nicht in Adressen und damit in Protokollen landet. Gespeichert wird er nicht.
      'POST /api/weather': { async lauf(ctx) { const punkt = lesePunkt(ctx.daten); return mitWarnungen((async () => ({ place: null, weather: await wetterFuer(punkt) }))()); } },
      // Ausfuehrlich, wenn jemand das Wetter antippt: Stunden und die naechsten Tage.
      'GET /api/weather/forecast': { async lauf() { const o = ort(); return { place: o?.name ?? null, forecast: o && await aussicht(o) }; } },
      'POST /api/weather/forecast': { async lauf(ctx) { return { place: null, forecast: await aussicht(lesePunkt(ctx.daten)) }; } },
      'POST /api/weather/search': { admin: true, async lauf(ctx) {
        const name = typeof ctx.daten.name === 'string' ? ctx.daten.name.trim() : '';
        if (name.length < 2 || name.length > 80) throw new ApiFehler(400, 'Bitte einen Ortsnamen eingeben.');
        let liste;
        try {
          verbrauche();
          liste = (await hole(`${process.env.WETTER_ORTE_URL ?? ORTE}?name=${encodeURIComponent(name)}&count=8&language=de&format=json`)).results ?? [];
          if (!Array.isArray(liste)) throw new Error('unerwartete Antwort');
        } catch (fehler) {
          console.error(`[Wetter] Ortssuche fehlgeschlagen: ${fehler.message}`);
          throw new ApiFehler(422, 'Die Ortssuche ist gerade nicht erreichbar. Bitte später noch einmal versuchen.');
        }
        const text = (w) => (typeof w === 'string' ? w.slice(0, 80) : '');
        return { places: liste.filter((o) => text(o?.name) && Number.isFinite(o.latitude) && Number.isFinite(o.longitude))
          .map((o) => ({ name: text(o.name), region: [...new Set([text(o.admin3), text(o.admin1), text(o.country)])].filter((t) => t && t !== o.name).join(', '), lat: o.latitude, lon: o.longitude })) };
      } },
      'PUT /api/weather/alerts': { admin: true, lauf(ctx) {
        if (typeof ctx.daten.on !== 'boolean') throw new ApiFehler(400, 'Ungültige Daten.');
        warnungen?.setze(ctx.daten.on);
        live.melde('settings');
        return {};
      } },
      'PUT /api/weather/place': { admin: true, lauf(ctx) {
        const name = typeof ctx.daten.name === 'string' ? ctx.daten.name.trim() : '';
        if (!name || name.length > 80) throw new ApiFehler(400, 'Ungültige Daten.');
        db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('wetter_ort', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(JSON.stringify({ name, ...lesePunkt(ctx.daten) }));
        live.melde('settings');
        return {};
      } },
    },
  };
}

module.exports = { neuesWetter, holeAusNetz, ortsname, waehleOrt, pruefeAussicht };
