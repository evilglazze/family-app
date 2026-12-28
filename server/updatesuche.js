'use strict';
// Sucht auf GitHub nach einer neuen Version und laedt sie auf Wunsch. Eingespielt wird hier nichts.
// Uebertragen wird nur die Anfrage selbst, GitHub sieht also die Internetadresse dieses Rechners.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ApiFehler } = require('./pruefe.js');

const PROJEKT = 'evilglazze/family-app';
const STUNDE_MS = 3600 * 1000;
const TAG_MS = 24 * STUNDE_MS;
const NOCHMAL_MS = 6 * STUNDE_MS;
const MAX = 100 * 1024 * 1024;
const VERSION = /^v(\d{1,4}\.\d{1,4}\.\d{1,4})$/;

// Nur fuer Tests, und nur auf diesem Rechner: ein nachgestelltes GitHub
const testnetz = () => (/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.UPDATE_URL || '') ? process.env.UPDATE_URL : null);

async function lies(antwort, hoechstens) {
  const teile = [];
  let gross = 0;
  for await (const t of antwort.body) {
    gross += t.length;
    if (gross > hoechstens) throw new Error('zu gross');
    teile.push(t);
  }
  return Buffer.concat(teile);
}

function neueUpdatesuche({ ordner, neueste, vergleiche, bereite }) {
  const updates = path.join(ordner, 'updates');
  const datei = path.join(updates, 'suche.json');
  const test = testnetz();
  const api = test ? `${test}/api` : `https://api.github.com/repos/${PROJEKT}/releases/latest`;
  const seite = test ? test : `https://github.com/${PROJEKT}/releases`;
  let stand = { auto: true, at: null, version: null, error: null, errorAt: null };
  try {
    const d = JSON.parse(fs.readFileSync(datei, 'utf8'));
    const zeit = (z) => (Number.isFinite(z) ? z : null);
    stand = { auto: d.auto !== false, at: zeit(d.at), version: VERSION.test(`v${d.version}`) ? d.version : null, error: typeof d.error === 'string' ? d.error : null, errorAt: zeit(d.errorAt) };
  } catch { /* noch nie gesucht */ }
  const merke = (neu) => {
    stand = { ...stand, ...neu };
    fs.mkdirSync(updates, { recursive: true });
    fs.writeFileSync(`${datei}.neu`, JSON.stringify(stand));
    fs.renameSync(`${datei}.neu`, datei);
  };
  const hole = async (url, ms, mehr = {}) => {
    let r;
    try { r = await fetch(url, { ...mehr, headers: { 'user-agent': 'family-app', ...mehr.headers }, signal: AbortSignal.timeout(ms) }); } catch (fehler) {
      console.error(`[Updates] ${fehler.message}${fehler.cause?.code ? ` (${fehler.cause.code})` : ''}`);
      throw new ApiFehler(502, 'GitHub ist gerade nicht erreichbar. Prüfe die Internetverbindung dieses Rechners und versuche es später noch einmal.');
    }
    if (r.ok) return r;
    await r.body?.cancel();
    if (r.status === 403 || r.status === 429) throw new ApiFehler(502, 'GitHub nimmt gerade keine weiteren Anfragen an. Versuche es in einer Stunde noch einmal.');
    throw Object.assign(new ApiFehler(502, `GitHub antwortet nicht wie erwartet (${r.status}). Versuche es später noch einmal.`), { antwort: r.status });
  };
  const neuer = () => (stand.version && vergleiche(stand.version, neueste()) > 0 ? stand.version : null);

  let laufend = null;
  async function frage() {
    try {
      let neu = null;
      try {
        const r = await hole(api, 20000, { headers: { accept: 'application/vnd.github+json' }, redirect: 'error' });
        const j = await lies(r, 2 * 1024 * 1024).then((b) => JSON.parse(b)).catch(() => null);
        const version = VERSION.exec(j?.tag_name)?.[1];
        if (!version) throw new ApiFehler(502, 'GitHub antwortet nicht wie erwartet. Versuche es später noch einmal.');
        const paket = Array.isArray(j.assets) ? j.assets.find((a) => a?.name === `update-${version}.zip`) : null;
        neu = { version, summe: /^sha256:([0-9a-f]{64})$/.exec(paket?.digest)?.[1] ?? null };
      } catch (fehler) { if (fehler.antwort !== 404) throw fehler; /* noch nichts veroeffentlicht */ }
      merke({ at: Date.now(), version: neu?.version ?? null, error: null, errorAt: null });
      return neu;
    } catch (fehler) { merke({ error: fehler.message, errorAt: Date.now() }); throw fehler; }
  }
  const suche = () => (laufend ||= frage().finally(() => { laufend = null; }));

  let laedt = null;
  async function lade() {
    // Frisch nachfragen: Version, Datei und Pruefsumme muessen aus derselben Antwort stammen.
    const neu = await suche();
    const v = neuer();
    if (!v) throw new ApiFehler(409, 'Es gibt keine neuere Version.');
    if (!neu.summe) throw new ApiFehler(422, `Zu Version ${v} gibt es auf GitHub kein vollständiges Paket. Versuche es später noch einmal.`);
    const name = `update-${v}.zip`;
    let zip;
    try { zip = await lies(await hole(`${seite}/download/v${v}/${name}`, 10 * 60 * 1000), MAX); } catch (fehler) {
      throw fehler instanceof ApiFehler ? fehler : new ApiFehler(502, 'Der Download ist abgebrochen. Versuche es noch einmal.');
    }
    if (crypto.createHash('sha256').update(zip).digest('hex') !== neu.summe) throw new ApiFehler(422, 'Die geladene Datei passt nicht zur Prüfsumme auf GitHub und wurde verworfen. Versuche es noch einmal.');
    const ziel = path.join(updates, name);
    fs.writeFileSync(`${ziel}.neu`, zip);
    fs.renameSync(`${ziel}.neu`, ziel);
    console.log(`[Updates] ${v} geladen, Pruefsumme stimmt`);
    return bereite(name);
  }

  const faellig = (jetzt = Date.now()) => stand.auto && process.env.UPDATE_URL !== '' && jetzt - (stand.at ?? 0) > TAG_MS && jetzt - (stand.errorAt ?? 0) > NOCHMAL_MS;
  const takt = () => { if (faellig()) suche().catch(() => {}); };
  return {
    suche, faellig,
    lade: () => (laedt ||= lade().finally(() => { laedt = null; })),
    setzeAuto(an) { merke({ auto: an }); if (an) takt(); },
    // Zeigt auch, ob die letzte Suche geklappt hat.
    stand: () => ({ auto: stand.auto, at: stand.at, error: stand.error, available: neuer(), notes: neuer() && `${seite}/tag/v${neuer()}` }),
    starte() { setTimeout(takt, 60000).unref(); setInterval(takt, STUNDE_MS).unref(); },
  };
}

module.exports = { neueUpdatesuche };
