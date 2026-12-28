'use strict';
// Was die Verwaltung von einer Instanz mit eigenem Konto sieht. Nach aussen wie betreuer.js, die Arbeit macht der Laeufer.
// Alles, was von dort kommt, koennte eine uebernommene Instanz geschickt haben und wird deshalb nur geprueft uebernommen.
const net = require('node:net');
const { ApiFehler } = require('./pruefe.js');

const ZUSTAENDE = new Set(['laeuft', 'gestoppt', 'fehler', 'beendet']);
const text = (x, max) => (typeof x === 'string' ? x.slice(0, max) : undefined);
const zahl = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : null);
// Seit wann gesperrt ist, wann zuletzt gebeten wurde, sie zu oeffnen, wie viele Geraete das erreichte und wie viele es gibt.
const pruefeSperre = (x) => (x && zahl(x.seit) ? { seit: zahl(x.seit), um: zahl(x.um), erreicht: zahl(x.erreicht) ?? 0, geraete: zahl(x.geraete) ?? 0 } : null);
const GRUENDE = ['offen', 'keine', 'frueh', 'dienst'];
function pruefeStatus(s) {
  if (!s || !ZUSTAENDE.has(s.zustand)) return null;
  const bool = (k) => (typeof s[k] === 'boolean' ? { [k]: s[k] } : {});
  return { zustand: s.zustand, ...(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(s.version) && { version: s.version }), ...(typeof s.benutzer === 'string' && /^[\w.-]{1,40}$/.test(s.benutzer) && { benutzer: s.benutzer }), ...(s.gesperrt === true && pruefeSperre(s.sperre) && { sperre: pruefeSperre(s.sperre) }), ...(s.zustand === 'fehler' && { fehler: text(s.fehler, 1000) || 'Unbekannter Fehler' }),
    ...['beschraenkt', 'gesperrt', 'eingerichtet', 'oeffnenFehlt', 'wartet', 'schluessel'].reduce((o, k) => ({ ...o, ...bool(k) }), {}) };
}

// "standFuer" liefert, was gerade gelten soll: { soll, programm, kennung, code, config }
function neuerFern({ standFuer, beiStatus }) {
  let kanal = null;
  let letzter = null;
  let nr = 0;
  const offen = new Map();
  const wartende = new Set();
  const da = () => { if (!kanal) throw new ApiFehler(409, 'Der eigene Dienst dieser Instanz ist nicht verbunden. Prüfe in der Aufgabenplanung, ob ihre Aufgabe läuft.'); };
  const verwerfe = () => { for (const f of offen.values()) f({ ok: false, fehler: 'Verbindung unterbrochen' }); offen.clear(); };
  async function frage(tu, daten = {}, ms = 30000) {
    da();
    const n = ++nr;
    const antwort = new Promise((ok) => offen.set(n, ok));
    const uhr = setTimeout(() => { offen.get(n)?.({ ok: false, fehler: 'Keine Antwort' }); offen.delete(n); }, ms);
    kanal.sende({ tu, daten, nr: n });
    const a = await antwort;
    clearTimeout(uhr);
    if (!a.ok) throw new Error(text(a.fehler, 300) || 'Der Befehl hat nicht geklappt.');
    return a.wert;
  }
  return {
    fern: true, verbunden: () => Boolean(kanal),
    verbinde(k) {
      kanal?.schliesse();
      verwerfe();
      letzter = null;
      kanal = k;
      k.beiEnde = () => { if (kanal !== k) return; kanal = null; verwerfe(); };
      k.bei((m) => {
        if (kanal !== k) return;
        if (m.nr) { const f = offen.get(m.nr); offen.delete(m.nr); return void f?.(m); }
        const s = pruefeStatus(m.status);
        if (s) { letzter = s; beiStatus(s); }
        const a = m.app && (/^[0-9a-f]{24}$/.test(m.app.probe) && net.isIP(m.app.von) ? { probe: m.app.probe, von: m.app.von } : /^[0-9a-f]{12}$/.test(m.app.entsperrt) ? { entsperrt: m.app.entsperrt }
          : /^[0-9a-f]{12}$/.test(m.app.geweckt) ? { geweckt: m.app.geweckt, ...(zahl(m.app.erreicht) && { erreicht: zahl(m.app.erreicht) }), ...(GRUENDE.includes(m.app.grund) && { grund: m.app.grund }) } : null);
        if (a) for (const w of wartende) w(a);
      });
      k.sende({ tu: 'stand', daten: standFuer() });
    },
    trenne() { const k = kanal; kanal = null; k?.schliesse(); verwerfe(); },
    status: () => (kanal ? letzter ?? { zustand: 'gestoppt', wartet: true } : { zustand: 'getrennt' }),
    wartet: () => Boolean(kanal) && (!letzter || letzter.wartet === true),
    // Ist er noch nicht verbunden, bekommt er beim Verbinden ohnehin gesagt, was gilt.
    starte() { if (kanal) kanal.sende({ tu: 'stand', daten: standFuer() }); },
    befehl: (was) => frage('befehl', { was, stand: standFuer() }),
    halteFest: () => frage('halteFest'),
    sichere: (version) => frage('sichere', { version }, 15 * 60 * 1000),
    stelleZurueck: () => frage('stelleZurueck', {}, 5 * 60 * 1000),
    config: (d) => frage('config', d),
    sende(m) { kanal?.sende({ tu: 'app', daten: m }); },
    warteAuf: (antwort, ms) => new Promise((ok) => {
      const fertig = (m) => { clearTimeout(zeit); wartende.delete(pruefe); ok(m); };
      const pruefe = (m) => { if (antwort(m)) fertig(m); };
      const zeit = setTimeout(() => fertig(null), ms);
      wartende.add(pruefe);
    }),
    hatSchluessel: () => letzter?.schluessel === true,
    // Laeuft unabhaengig weiter, die Verwaltung legt nur auf.
    async beende() { this.trenne(); },
  };
}

module.exports = { neuerFern, pruefeSperre };
