'use strict';
const { ApiFehler, datum } = require('./pruefe.js');
const { plusTage, tageZwischen, ortszeit } = require('./zeit.js');
const { LAENDER } = require('./feiertage.js');

// Quelle der Schulferien. Daten unter ODbL 1.0, die App nennt die Quelle in der Verwaltung.
const QUELLE = 'https://openholidaysapi.org/SchoolHolidays';
const STUNDE_MS = 3600 * 1000;
const FRISCH_MS = 30 * 24 * STUNDE_MS;
const NOCHMAL_MS = 6 * STUNDE_MS;

async function holeAusNetz(land, von, bis) {
  const url = process.env.FERIEN_URL ?? QUELLE;
  const antwort = await fetch(`${url}?countryIsoCode=DE&subdivisionCode=${land}&languageIsoCode=DE&validFrom=${von}&validTo=${bis}`,
    { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!antwort.ok) throw new Error(`Status ${antwort.status}`);
  return antwort.json();
}

// Fremde Daten: nur uebernehmen, was genau so aussieht wie erwartet.
function pruefeAntwort(liste) {
  if (!Array.isArray(liste) || !liste.length || liste.length > 200) throw new Error('unerwartete Antwort');
  return liste.map((f) => {
    const name = f?.name?.find?.((n) => n?.language === 'DE')?.text;
    const [start, ende] = [datum(f?.startDate), datum(f?.endDate)];
    if (typeof name !== 'string' || !name || name.length > 80 || !start || !ende || ende < start || tageZwischen(start, ende) > 100) throw new Error('unerwarteter Eintrag');
    return { name, start, ende };
  });
}

function neueFerien({ db, live, hole = holeAusNetz }) {
  const lies = (k) => db.prepare('SELECT wert FROM meta WHERE schluessel = ?').get(k)?.wert ?? null;
  const setze = (k, wert) => (wert === null ? db.prepare('DELETE FROM meta WHERE schluessel = ?').run(k)
    : db.prepare('INSERT INTO meta (schluessel, wert) VALUES (?, ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert').run(k, String(wert)));
  // null, solange keins gewaehlt ist. Aeltere Apps hatten eine Voreinstellung und haben sie nur beim Laden vermerkt.
  const land = () => [lies('land'), lies('ferien_land')].find((l) => Object.hasOwn(LAENDER, l)) ?? null;
  let laufend = null;
  let uhr;

  async function lade() {
    const fuer = land();
    if (!fuer) return;
    // Ab Januar dieses Jahres, die Quelle erlaubt hoechstens drei Jahre je Abfrage.
    const von = `${ortszeit(Date.now()).tag.slice(0, 4)}-01-01`;
    try {
      const liste = pruefeAntwort(await hole(fuer, von, plusTage(von, 1094)));
      if (fuer !== land()) return; // inzwischen umgestellt, der naechste Abruf holt das Richtige
      db.transaktion(() => {
        db.prepare('DELETE FROM school_vacations WHERE region = ? AND end_date >= ?').run(fuer, von);
        const neu = db.prepare('INSERT OR IGNORE INTO school_vacations (region, start_date, end_date, name) VALUES (?, ?, ?, ?)');
        for (const f of liste) neu.run(fuer, f.start, f.ende, f.name);
        setze('ferien_stand', Date.now());
        setze('ferien_land', fuer);
        setze('ferien_fehler', null);
      });
      console.log(`[Ferien] ${liste.length} Ferientermine fuer ${fuer} geladen`);
      live.melde('events');
      live.melde('timetable');
    } catch (fehler) {
      if (fuer !== land()) return;
      // Gespeicherte Ferien bleiben stehen.
      setze('ferien_fehler', Date.now());
      console.error(`[Ferien] Abruf fehlgeschlagen: ${fehler.message}${fehler.cause?.code ? ` (${fehler.cause.code})` : ''}`);
    }
    live.melde('settings');
  }
  const ladeEinmal = () => (laufend ||= lade().finally(() => { laufend = null; }));

  function istFaellig(jetzt = Date.now()) {
    if (process.env.FERIEN_URL === '') return false; // fuer Tests ohne Internet
    if (!land()) return false;
    const fehler = Number(lies('ferien_fehler'));
    if (fehler && jetzt - fehler < NOCHMAL_MS) return false;
    return lies('ferien_land') !== land() || jetzt - Number(lies('ferien_stand')) > FRISCH_MS;
  }
  const takt = () => { if (istFaellig()) ladeEinmal(); };

  return {
    land, istFaellig, laden: ladeEinmal,
    zwischen: (von, bis) => db.prepare(`SELECT start_date AS start, end_date AS end, name FROM school_vacations
      WHERE region = ? AND start_date <= ? AND end_date >= ? ORDER BY start_date`).all(land(), bis, von).map((z) => ({ ...z })),
    starten() { takt(); uhr = setInterval(takt, STUNDE_MS); },
    beenden() { clearInterval(uhr); },
    routen: {
      'GET /api/settings': { admin: true, lauf: () => ({ settings: {
        region: land(),
        regions: Object.entries(LAENDER).map(([id, name]) => ({ id, name })),
        vacationsUntil: db.prepare('SELECT max(end_date) AS bis FROM school_vacations WHERE region = ?').get(land()).bis,
        vacationsAt: lies('ferien_land') === land() ? Number(lies('ferien_stand')) : null,
        vacationsFailed: Boolean(lies('ferien_fehler')),
      } }) },
      'PUT /api/settings': { admin: true, async lauf(ctx) {
        const neu = ctx.daten.region;
        if (typeof neu !== 'string' || !Object.hasOwn(LAENDER, neu)) throw new ApiFehler(400, 'Bitte ein Bundesland wählen.');
        if (neu === land()) return {};
        setze('land', neu);
        setze('ferien_fehler', null);
        live.melde('events');
        live.melde('timetable');
        live.melde('settings');
        if (laufend) await laufend;
        takt();
        return {};
      } },
      'POST /api/settings/vacations': { admin: true, async lauf() {
        await ladeEinmal();
        if (lies('ferien_fehler')) throw new ApiFehler(502, 'Die Ferien konnten nicht geladen werden. Der Server versucht es später noch einmal.');
        return {};
      } },
    },
  };
}

module.exports = { neueFerien };
