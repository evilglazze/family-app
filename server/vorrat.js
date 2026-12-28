'use strict';
// Erinnerungen einer verschluesselten Instanz, solange sie nach einem Neustart noch gesperrt ist.
// data/vorrat.json enthaelt die naechsten zwei Wochen, jede Nachricht schon fertig fuer das jeweilige Geraet verschluesselt.
// Lesbar sind darin nur Zeitpunkt, Push-Adresse, ob ein Geraet jemandem gehoert, der verwaltet, und der Absenderschluessel, nie Titel oder Personen.
const fs = require('node:fs');
const path = require('node:path');
const webpush = require('web-push');
const { nachricht, endpointErlaubt } = require('./push.js');
const { schreibeSicher } = require('./tresor.js');
const { NACHHOLEN_MS } = require('./erinnerung.js');
const { ortszeit } = require('./zeit.js');

const VORAUS_MS = 14 * 24 * 3600 * 1000;
const HOECHSTENS = 3000;
const TAKT_MS = 20000;
const RUHE_MS = 2000;
const STUFE = 1024; // Nachrichten werden aufgefuellt, damit ihre Laenge nichts verraet
const GROESSTE = 3 * STUFE;
// Bitte, die App zu oeffnen: zuerst an alle, die die Familie verwalten, einen Tag spaeter an alle, dann nicht mehr.
const WECKEN = { nachMs: 5 * 60 * 1000, danachMs: 24 * 3600 * 1000, abstandMs: 3600 * 1000, nochmalMs: 10 * 60 * 1000, von: '08:00', bis: '21:00' };
const WECKTEXT = { title: 'Bitte einmal öffnen', body: 'Der Server wurde neu gestartet. Tippe hier, damit wieder alles läuft.' };

const ort = (home) => path.join(home, 'data', 'vorrat.json');
const lies = (home) => { try { return JSON.parse(fs.readFileSync(ort(home), 'utf8')); } catch { return null; } };
const fuelleAuf = (text) => { const n = Buffer.byteLength(text); return text + ' '.repeat(Math.max(0, Math.min(Math.ceil(n / STUFE) * STUFE, GROESSTE) - n)); };

// Offene Instanz: haelt den Vorrat auf Stand.
function neuerVorrat({ db, home, push, erinnerungen, config }) {
  let fertig = new Map(); // schon verschluesselt, damit nicht jede Aenderung alles neu rechnet
  let zuletzt = '';
  let ruhe; let stunde; let laeuft = false; let nochmal = false; let zu = false;

  function ordne(alle) {
    const liste = [];
    let n = 0;
    for (const v of alle.sort((a, b) => a.zeit - b.zeit)) {
      if ((n += v.abos.length) > HOECHSTENS) break;
      const text = fuelleAuf(nachricht({ ...v.inhalt, url: config.publicUrl + (v.inhalt.pfad || '/') }));
      liste.push({ zeit: v.zeit, marke: JSON.stringify([v.quelle, v.marken]), sendungen: v.abos.map((abo) => ({ abo, text, k: JSON.stringify([v.zeit, abo.endpoint, abo.p256dh, text]) })) });
    }
    return liste;
  }
  // Zwei Listen je Geraet, ohne Namen: wer verwaltet und alle uebrigen.
  function ordneWecken() {
    const text = fuelleAuf(nachricht({ ...WECKTEXT, url: `${config.publicUrl}/`, wecken: true }));
    const zeilen = db.prepare(`SELECT p.endpoint, p.p256dh, p.auth, m.role FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id
      JOIN members m ON m.id = s.member_id WHERE s.expires_at > ? ORDER BY p.endpoint`).all(Date.now());
    const von = (admin) => zeilen.filter((z) => (z.role === 'admin') === admin).map((abo) => ({ abo, text, k: JSON.stringify(['wecken', abo.endpoint, abo.p256dh, text]) }));
    return { verwalter: von(true), andere: von(false) };
  }
  const schritte = () => erinnerungen.voraus(Date.now() + VORAUS_MS);
  const rechne = ({ abo, text }) => webpush.encrypt(abo.p256dh, abo.auth, text, 'aes128gcm').cipherText.toString('base64');
  function schreibe(liste) {
    const w = ordneWecken();
    const stand = JSON.stringify([liste.map((e) => [e.marke, e.sendungen.map((s) => s.k)]), w.verwalter.map((s) => s.k), w.andere.map((s) => s.k)]);
    if (stand === zuletzt) return;
    const neu = new Map();
    const packe = (sendungen) => sendungen.map((s) => { const inhalt = fertig.get(s.k) ?? rechne(s); neu.set(s.k, inhalt); return { endpoint: s.abo.endpoint, inhalt }; });
    const eintraege = liste.map((e) => ({ zeit: e.zeit, marke: db.tresor.verschluessle(e.marke, 'vorrat').toString('base64'), sendungen: packe(e.sendungen) }));
    const wecken = { verwalter: packe(w.verwalter), andere: packe(w.andere) };
    fertig = neu;
    schreibeSicher(ort(home), JSON.stringify({ absender: { subject: config.publicUrl, ...push.vapid }, eintraege, wecken }));
    zuletzt = stand;
  }
  async function plane() {
    if (zu || !db.tresor.aktiv) return;
    if (laeuft) { nochmal = true; return; }
    laeuft = true;
    try {
      const alle = [];
      for (const teil of schritte()) { alle.push(...teil); await new Promise((ok) => setImmediate(ok)); }
      const liste = ordne(alle);
      let n = 0;
      for (const s of liste.flatMap((e) => e.sendungen)) if (!fertig.has(s.k)) { fertig.set(s.k, rechne(s)); if (++n % 50 === 0) await new Promise((ok) => setImmediate(ok)); }
      if (!zu) schreibe(liste);
    } catch (fehler) { console.error(`[Vorrat] ${fehler.message}`); } finally { laeuft = false; if (nochmal) { nochmal = false; bald(); } }
  }
  const bald = () => { if (!zu) { clearTimeout(ruhe); ruhe = setTimeout(plane, RUHE_MS); ruhe.unref(); } };

  return {
    plane,
    // Was waehrend der Sperre verschickt wurde, gilt als erledigt und kommt nicht noch einmal.
    uebernimm() {
      for (const e of lies(home)?.eintraege || []) if (e.gesendet) {
        try { erinnerungen.vermerke(...JSON.parse(db.tresor.entschluessle(Buffer.from(e.marke, 'base64'), 'vorrat'))); } catch (fehler) { console.error(`[Vorrat] ${fehler.message}`); }
      }
    },
    starten() { if (!push.bereit) return; db.tresor.beiAenderung(bald); stunde = setInterval(plane, 3600 * 1000); stunde.unref(); bald(); },
    beenden() {
      if (zu) return;
      clearTimeout(ruhe); clearInterval(stunde);
      zu = true;
      if (push.bereit && db.tresor.aktiv) try { schreibe(ordne([...schritte()].flat())); } catch (fehler) { console.error(`[Vorrat] ${fehler.message}`); }
    },
  };
}

// Liefert, ob der Push-Dienst die Nachricht angenommen hat und ob sich ein neuer Versuch lohnt.
async function schicke(absender, { endpoint, inhalt }, ttl = 3600) {
  if (!endpointErlaubt(endpoint)) return { ok: false, nochmal: false };
  const kopf = webpush.getVapidHeaders(new URL(endpoint).origin, absender.subject, absender.publicKey, absender.privateKey, 'aes128gcm');
  try {
    const r = await fetch(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), body: Buffer.from(inhalt, 'base64'),
      headers: { TTL: String(ttl), Urgency: 'high', 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', Authorization: kopf.Authorization } });
    await r.arrayBuffer().catch(() => {});
    if (!r.ok) console.error(`[Vorrat] ${new URL(endpoint).hostname}: ${r.status}`);
    // Nur Stoerungen sind einen neuen Versuch wert.
    return { ok: r.ok, nochmal: r.status === 429 || r.status >= 500 };
  } catch (fehler) { console.error(`[Vorrat] ${new URL(endpoint).hostname}: ${fehler.cause?.code || fehler.name}`); return { ok: false, nochmal: true }; }
}
const sendeFertig = async (absender, s) => !(await schicke(absender, s)).nochmal;

// Gesperrte Instanz: verschickt aus dem Vorrat, was faellig ist.
function neuerNotversand({ home, sende = sendeFertig, weckruf = (absender, s) => schicke(absender, s, 12 * 3600), beiWecken = () => {}, jetzt: beginn = Date.now() }) {
  const vorrat = lies(home);
  // Uebersteht Neustarts in der Sperre, damit niemand doppelt gebeten wird. Nach dem Aufschliessen entsteht die Datei neu und ohne ihn.
  const sperre = { seit: beginn, stufe: 0, um: null, erreicht: 0, ...vorrat?.sperre };
  const an = { verwalter: vorrat?.wecken?.verwalter ?? [], andere: vorrat?.wecken?.andere ?? [] };
  const alle = [...an.verwalter, ...an.andere];
  let pauseBis = 0;
  let uhr; let beschaeftigt = false; let zu = false;
  const merke = () => { if (!zu) schreibeSicher(ort(home), JSON.stringify(vorrat)); };
  async function takt(jetzt = Date.now()) {
    if (beschaeftigt || zu || !vorrat) return;
    beschaeftigt = true;
    try {
      // Beim allerersten Mal noch nicht: Meist schliesst gleich jemand auf.
      if (!vorrat.sperre && jetzt - beginn > 1000) { vorrat.sperre = sperre; merke(); }
      await erinnere(jetzt);
      await bitte(jetzt);
    } catch (fehler) { console.error(`[Vorrat] ${fehler.message}`); } finally { beschaeftigt = false; }
  }
  async function erinnere(jetzt) {
    const dran = vorrat.eintraege.filter((e) => !e.gesendet && e.zeit <= jetzt && e.zeit > jetzt - NACHHOLEN_MS);
    if (!dran.length) return;
    // Erst vermerken, dann senden: So kommt nach einem Absturz nichts doppelt.
    for (const e of dran) e.gesendet = true;
    merke();
    const ok = await Promise.all(dran.map(async (e) => (await Promise.all(e.sendungen.map((s) => sende(vorrat.absender, s)))).some(Boolean) || !e.sendungen.length));
    // Inzwischen aufgeschlossen: Dann sind die Vermerke schon uebernommen.
    if (ok.includes(false)) { dran.forEach((e, i) => { if (!ok[i]) e.gesendet = false; }); merke(); }
    console.log(`[Vorrat] ${ok.filter(Boolean).length} verschickt, die App ist noch gesperrt`);
  }
  // Auch hier erst vermerken, dann senden. Kam nirgends etwas an, zaehlt es nicht.
  async function wecke(wen, stufe, jetzt) {
    const vorher = { ...sperre };
    Object.assign(sperre, { stufe, um: jetzt });
    vorrat.sperre = sperre;
    merke();
    const r = await Promise.all(wen.map((s) => weckruf(vorrat.absender, s)));
    const erreicht = r.filter((x) => x.ok).length;
    const stoerung = !erreicht && r.some((x) => x.nochmal);
    if (erreicht) sperre.erreicht = erreicht; else Object.assign(sperre, vorher, stoerung ? {} : { stufe });
    merke();
    console.log(`[Vorrat] Bitte zum Oeffnen an ${erreicht} von ${wen.length} Geraeten verschickt`);
    beiWecken();
    return { erreicht, stoerung };
  }
  async function bitte(jetzt) {
    if (!alle.length || sperre.stufe > 1 || jetzt < pauseBis) return;
    const { uhrzeit } = ortszeit(jetzt);
    if (uhrzeit < WECKEN.von || uhrzeit >= WECKEN.bis) return;
    const zuerst = sperre.stufe === 0 && an.verwalter.length > 0;
    if (jetzt - sperre.seit < WECKEN.nachMs || (sperre.stufe === 1 && sperre.um && jetzt - sperre.um < WECKEN.danachMs)) return;
    if ((await wecke(zuerst ? an.verwalter : alle, zuerst ? 1 : 2, jetzt)).stoerung) pauseBis = jetzt + WECKEN.nochmalMs;
  }
  // Auf Knopfdruck in der Verwaltung: sofort an alle Geraete.
  async function jetztBitten(jetzt = Date.now()) {
    for (let n = 0; beschaeftigt && n < 100; n++) await new Promise((ok) => setTimeout(ok, 100));
    if (zu) return { grund: 'offen' };
    if (!alle.length) return { grund: 'keine' };
    if (sperre.um && jetzt - sperre.um < WECKEN.abstandMs) return { grund: 'frueh' };
    if (beschaeftigt) return { grund: 'dienst' };
    beschaeftigt = true;
    try { const { erreicht } = await wecke(alle, 2, jetzt); return erreicht ? { erreicht } : { grund: 'dienst' }; } finally { beschaeftigt = false; }
  }
  return { jetztBitten, stand: () => (vorrat?.wecken ? { seit: sperre.seit, um: sperre.um, erreicht: sperre.erreicht, geraete: alle.length } : null), takt, starten() { uhr = setInterval(takt, TAKT_MS); takt(); }, beenden() { zu = true; clearInterval(uhr); } };
}

module.exports = { neuerVorrat, neuerNotversand, sendeFertig };
