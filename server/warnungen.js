'use strict';
// Amtliche Warnungen des Deutschen Wetterdienstes fuer den Heimatort, ueber Bright Sky. Nur fuer Deutschland.
// Nach draussen gehen nur die gerundeten Koordinaten des Heimatorts, nie ein Standort vom Handy.
const QUELLE = 'https://api.brightsky.dev/alerts';
const FRISCH_MS = 10 * 60 * 1000;
const PAUSE_MS = 2 * 60 * 1000;
const NOTFALLS_MS = 60 * 60 * 1000;
const WARTE_MS = 4000; // laenger haelt eine langsame Antwort das Wetter nicht auf
const HOECHSTENS = 10;
const STUFEN = { minor: 1, moderate: 2, severe: 3, extreme: 4 };

const kurz = (w, n) => (typeof w === 'string' ? w.trim().slice(0, n) : '');
// "SCHWERE STURMBÖEN" wird "Schwere Sturmböen", kurze Woerter wie "UV" bleiben.
const normal = (text) => text.replace(/\p{Lu}{3,}/gu, (w) => w[0] + w.slice(1).toLocaleLowerCase('de'));
function zeitpunkt(w) {
  const ms = typeof w === 'string' ? Date.parse(w) : NaN;
  if (Number.isNaN(ms)) throw new Error('unerwartete Antwort');
  return ms;
}
// Fremde Daten: Passt etwas nicht, gilt der Abruf als gescheitert. Eine Warnung still wegzulassen waere schlimmer.
function pruefeWarnungen(a) {
  if (!Array.isArray(a?.alerts)) throw new Error('unerwartete Antwort');
  const gesehen = new Set();
  return a.alerts.filter((w) => w?.status === 'actual').map((w) => ({
    level: STUFEN[w.severity] ?? 1,
    title: normal(kurz(w.event_de, 120)) || 'Wetterwarnung',
    from: zeitpunkt(w.onset ?? w.effective), until: w.expires === null || w.expires === undefined ? null : zeitpunkt(w.expires),
    text: kurz(w.description_de, 3000), advice: kurz(w.instruction_de, 3000),
  })).sort((x, y) => y.level - x.level || x.from - y.from).filter((w) => {
    const s = JSON.stringify(w);
    return !gesehen.has(s) && gesehen.add(s);
  });
}

function neueWarnungen({ db, hole, uhr = Date.now, warte = WARTE_MS }) {
  let e = { ort: '', liste: null, geholt: 0, versucht: 0, laufend: null, ausserhalb: false };
  let gestoert = null;
  const an = () => db.prepare("SELECT wert FROM meta WHERE schluessel = 'wetter_warnungen'").get()?.wert !== '0';

  async function lade(s, o) {
    s.versucht = uhr();
    try {
      const url = process.env.WARNUNG_URL ?? QUELLE;
      try { s.liste = pruefeWarnungen(await hole(`${url}?lat=${o.lat}&lon=${o.lon}`)); s.ausserhalb = false; } catch (fehler) {
        // Fuer Orte ausserhalb Deutschlands kennt der Dienst kein Warngebiet.
        if (fehler.message !== 'Status 404') throw fehler;
        Object.assign(s, { liste: [], ausserhalb: true });
      }
      s.geholt = uhr();
      if (gestoert !== false) console.log('[Wetter] Abruf der Warnungen klappt');
      gestoert = false;
    } catch (fehler) {
      if (!gestoert) console.error(`[Wetter] Abruf der Warnungen fehlgeschlagen: ${fehler.message}${fehler.cause?.code ? ` (${fehler.cause.code})` : ''}`);
      gestoert = true;
    }
  }

  return {
    an,
    setze(wert) { db.prepare("INSERT INTO meta (schluessel, wert) VALUES ('wetter_warnungen', ?) ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert").run(wert ? '1' : '0'); },
    // null: ausgeschaltet oder kein Heimatort. failed und outside sagen, warum die Liste leer ist.
    async fuer(o) {
      if (!o || !an() || process.env.WETTER_URL === '' || process.env.WARNUNG_URL === '') return null;
      const ort = `${o.lat},${o.lon}`;
      if (e.ort !== ort) e = { ort, liste: null, geholt: 0, versucht: 0, laufend: null, ausserhalb: false };
      const s = e;
      if (uhr() - s.geholt > FRISCH_MS && (s.laufend || uhr() - s.versucht > PAUSE_MS)) {
        s.laufend ||= lade(s, o).finally(() => { s.laufend = null; });
        let frist;
        await Promise.race([s.laufend, new Promise((ok) => { frist = setTimeout(ok, warte); })]);
        clearTimeout(frist);
      }
      const jetzt = uhr();
      if (!s.liste || jetzt - s.geholt > NOTFALLS_MS) return { place: o.name, failed: true, outside: false, at: null, list: [] };
      return { place: o.name, failed: false, outside: s.ausserhalb, at: s.geholt, list: s.liste.filter((w) => w.until === null || w.until > jetzt).slice(0, HOECHSTENS) };
    },
  };
}

module.exports = { neueWarnungen, pruefeWarnungen };
