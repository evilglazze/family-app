'use strict';
// Betreut eine Instanz unter ihrem eigenen Benutzerkonto. Laeuft unabhaengig von der Verwaltung, startet mit dem Rechner und behaelt
// den Schluessel der Instanz im Arbeitsspeicher. Die Verwaltung gibt nur Befehle, den Schluessel bekommt sie nie.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { neuerBetreuer } = require('./betreuer.js');
const { abVersion } = require('./schutz.js');
const { schreibeSicher } = require('./tresor.js');
const { verbinde } = require('./leitung.js');
const sicherung = require('./sicherung.js');

const NAME = 'laeufer.json';
const VERSION = /^\d+\.\d+\.\d+$/;
const FELDER = ['port', 'publicUrl', 'proxy', 'proxyOnly'];
const liesJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));

async function laeufer(argumente) {
  const home = path.resolve(argumente[1]);
  const datei = path.join(home, NAME);
  const programme = path.join(path.dirname(home), 'programme');
  const stand = liesJson(datei);
  const merke = () => { try { schreibeSicher(datei, `${JSON.stringify(stand, null, 2)}\n`); } catch (fehler) { console.error(`[Laeufer] ${fehler.message}`); } };
  const { PORT, FAMILY_INSTANZEN, FAMILY_WURZEL, ...env } = process.env;
  let leitung = null;
  let benutzer = '';
  try { benutzer = os.userInfo().username; } catch { /* unbekannt */ }
  const melde = () => leitung?.sende({ status: { ...b.status(), benutzer, wartet: b.wartet(), schluessel: b.hatSchluessel() } });

  const b = neuerBetreuer({
    home, programm: () => path.join(programme, stand.programm),
    schutz: () => (VERSION.test(stand.programm) && abVersion(stand.programm)) || `Version ${stand.programm} startet hier nicht. Bitte aktualisieren.`,
    env: () => ({ ...env, FAMILY_HOME: home, FAMILY_KENNUNG: stand.kennung, ...(stand.code && { FAMILY_CODE: stand.code }) }),
    beiStatus(s) {
      if (s.eingerichtet && stand.code) { delete stand.code; merke(); }
      melde();
    },
    // Nur diese Antworten gehen weiter, niemals der Schluessel.
    beiNachricht(m) { if (m?.probe) leitung?.sende({ app: { probe: m.probe, von: m.von } }); else if (m?.entsperrt) leitung?.sende({ app: { entsperrt: m.entsperrt } }); else if (m?.geweckt) leitung?.sende({ app: { geweckt: m.geweckt, erreicht: m.erreicht, grund: m.grund } }); },
  });

  // Uebernimmt Port, Adresse und Proxy. Liefert, ob die App dafuer neu starten muss.
  function setzeConfig(neu) {
    const p = path.join(home, 'config.json');
    let alt = {};
    try { alt = liesJson(p); } catch { /* wird neu geschrieben */ }
    const ziel = { ...alt };
    for (const f of FELDER) if (neu?.[f] !== undefined) ziel[f] = neu[f];
    if (JSON.stringify(ziel) !== JSON.stringify(alt)) schreibeSicher(p, `${JSON.stringify(ziel, null, 2)}\n`);
    if (ziel.proxy !== undefined) b.sende({ proxy: ziel.proxy, proxyOnly: ziel.proxyOnly === true });
    return ziel.port !== alt.port || ziel.publicUrl !== alt.publicUrl;
  }
  const steht = () => ['gestoppt', 'beendet'].includes(b.status().zustand);
  function setzeStand(s) {
    for (const f of ['programm', 'kennung', 'code']) if (typeof s[f] === 'string') stand[f] = s[f]; else if (f === 'code') delete stand.code;
    if (s.soll) stand.soll = s.soll === 'laeuft' ? 'laeuft' : 'gestoppt';
    merke();
  }
  // Haelt die App gerade an, wird es gleich noch einmal versucht.
  let spaeter = null;
  function gleicheAn(neustart = false) {
    clearTimeout(spaeter);
    if (b.wartet()) { spaeter = setTimeout(gleicheAn, 300, neustart); return; }
    if (stand.soll !== 'laeuft') { if (!steht()) b.befehl('stopp'); } else if (steht()) b.befehl('start'); else if (neustart) b.befehl('neustart');
  }
  const befehle = {
    // Gleich nach dem Verbinden: Was gilt, bestimmt die Verwaltung.
    stand(s) {
      const neustart = setzeConfig(s.config);
      setzeStand(s);
      gleicheAn(neustart);
    },
    befehl(d) {
      setzeStand({ ...d.stand, soll: d.was === 'stopp' ? 'gestoppt' : 'laeuft' });
      if (!['start', 'stopp', 'neustart'].includes(d.was)) throw new Error('Unbekannter Befehl');
      b.befehl(d.was);
    },
    // Auch nach einem Neustart des Rechners bleibt die App dann aus, bis die Verwaltung etwas anderes sagt.
    async halteFest() { stand.soll = 'gestoppt'; merke(); await b.halteFest(); },
    config(d) { setzeConfig(d); },
    sichere(d) { sicherung.lege(home, d.version); },
    stelleZurueck() { return sicherung.stelleZurueck(home, (v) => { stand.programm = v; merke(); }); },
    app(d) { b.sende(d); },
  };
  leitung = verbinde({ port: stand.port, id: stand.id, geheim: stand.geheim, async bei(m) {
    if (!Object.hasOwn(befehle, m.tu)) return;
    let antwort;
    try { antwort = { ok: true, wert: await befehle[m.tu](m.daten || {}) }; } catch (fehler) { console.error(`[Laeufer] ${m.tu}: ${fehler.message}`); antwort = { ok: false, fehler: String(fehler.message).slice(0, 300) }; }
    melde();
    if (m.nr) leitung.sende({ nr: m.nr, ...antwort });
  }, beiVerbunden: melde });

  const ende = () => { leitung.schliesse(); b.beende().then(() => process.exit(0)); };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, ende);
  // Ohne Verwaltung gilt der letzte bekannte Stand, zum Beispiel gleich nach dem Start des Rechners.
  if (stand.soll === 'laeuft') b.starte();
}

module.exports = { laeufer, NAME };
