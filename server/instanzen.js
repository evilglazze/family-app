'use strict';
// Verzeichnis der Instanzen fuer Freunde und Familie. Jede hat unter instanzen/KENNUNG einen eigenen Ordner
// mit config.json, data, backup, protokoll und steuerung. Das Programm teilen sich alle.
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { ApiFehler } = require('./pruefe.js');
const { pruefePort, pruefeUrl, pruefeProxy } = require('./config.js');
const { neuerBetreuer } = require('./betreuer.js');
const { neuerFern, pruefeSperre } = require('./fern.js');
const { NAME: LAEUFER } = require('./laeufer.js');
const sicherung = require('./sicherung.js');
const { schreibeSicher } = require('./tresor.js');
const { lies: liesBackups } = require('./backup.js');
const { abVersion } = require('./schutz.js');
const { neueProgramme } = require('./programme.js');
const { OHNE, summenVon, unterschiede, kopiereGeprueft } = require('./umzug.js');

const VERWALTUNG_PORT = 8099;
const ERSTER_PORT = 8101;
const GROESSE_MS = 60000;
const ZEILEN = 300;
const TAG_MS = 24 * 3600 * 1000;
const RUECKWEG_TAGE = 14;
const GELOESCHT_TAGE = 30;
const START_MS = 60000;
const KONTO_AB = '0.47.0';
const NACHT = /^\d{4}-\d\d-\d\d$/;
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));

const verbindet = (port) => new Promise((ok) => {
  const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); });
  s.on('error', () => ok(false));
});
const lauschbar = (port) => new Promise((ok) => {
  const s = net.createServer().once('error', () => ok(false));
  s.listen(port, '0.0.0.0', () => s.close(() => ok(true)));
});
// Beides, weil Windows einen Port doppelt vergeben kann, wenn das andere Programm nur auf 127.0.0.1 lauscht.
// Eine App, die gerade beendet wird, braucht dafuer einen Moment. Liefert, ob der Port in der Zeit frei wird.
async function wirdFrei(port, ms = 15000) {
  if (!await verbindet(port)) return true;
  for (const bis = Date.now() + ms; Date.now() < bis;) {
    await new Promise((ok) => setTimeout(ok, 250));
    // Nach dem Port schliesst sie noch ihre Dateien.
    if (!await verbindet(port)) { await new Promise((ok) => setTimeout(ok, 1000)); return true; }
  }
  return false;
}
const istFrei = async (port) => !await verbindet(port) && await lauschbar(port);

async function groesseVon(ordner) {
  let summe = 0;
  for (const e of await fs.promises.readdir(ordner, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(ordner, e.name);
    if (e.isDirectory()) summe += await groesseVon(p);
    else if (e.isFile()) summe += (await fs.promises.stat(p).catch(() => ({ size: 0 }))).size;
  }
  return summe;
}

function lies(ordner) {
  const datei = path.join(ordner, 'verwaltung.json');
  const daten = fs.existsSync(datei) ? JSON.parse(fs.readFileSync(datei, 'utf8').replace(/^\uFEFF/, '')) : { port: VERWALTUNG_PORT, instanzen: [] };
  daten.port = pruefePort(daten.port ?? VERWALTUNG_PORT);
  if (!daten.port || !Array.isArray(daten.instanzen)) throw new Error(`${datei} ist ungueltig.`);
  return daten;
}
const portAus = (ordner) => lies(ordner).port;

// "tresor" bewahrt die Schluessel ausserhalb dieses Prozesses auf: { lies(id), merke(id, wert) }
function neueInstanzen({ ordner, eigenes, wurzel = path.join(__dirname, '..'), tresor = null }) {
  const datei = path.join(ordner, 'verwaltung.json');
  fs.mkdirSync(ordner, { recursive: true });
  const daten = lies(ordner);
  const speichere = () => schreibeSicher(datei, `${JSON.stringify(daten, null, 2)}\n`);

  const programme = neueProgramme({ ordner, wurzel });
  const papierkorb = path.join(ordner, 'geloescht');
  daten.geloescht ??= [];
  for (const i of daten.instanzen) i.programm ??= programme.eigene;
  speichere();

  const betreuer = new Map();
  const groessen = new Map();
  const homeVon = (i) => path.join(ordner, i.id);
  const hole = (id) => {
    const i = daten.instanzen.find((x) => x.id === id);
    if (!i) throw new ApiFehler(404, 'Diese Instanz gibt es nicht mehr.');
    return i;
  };
  // Die eigene App im selben Programmordner gehoert nicht dazu, ihr Port und ihre Adresse sind aber vergeben.
  // Nach der Uebernahme gilt sie als gewoehnliche Instanz.
  const eigene = () => { if (daten.uebernommen) return null; try { return JSON.parse(fs.readFileSync(path.join(eigenes, 'config.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };

  const nichtImUmzug = () => { if (daten.umzug) throw new ApiFehler(409, 'Der Umzug ist vorbereitet. Beende ihn zuerst.'); };

  function betreue(i) {
    let b = betreuer.get(i.id);
    if (b) return b;
    // PORT gilt nur fuer die eigene App, jede Instanz liest ihren aus der eigenen config.json.
    // Wo die anderen Ordner liegen, geht sie nichts an.
    const { PORT, FAMILY_INSTANZEN, FAMILY_WURZEL, ...env } = process.env;
    i.kennung ??= crypto.randomBytes(12).toString('hex');
    const beiStatus = (s) => {
      if (!s.eingerichtet || !i.code) return;
      delete i.code; // Die Familie hat ihr erstes Konto, die Einladung ist verbraucht.
      i.eingerichtet = Date.now();
      speichere();
    };
    if (i.konto) {
      speichere(); // die Kennung muss einen Neustart der Verwaltung ueberstehen
      b = neuerFern({ beiStatus, standFuer: () => ({ soll: daten.umzug ? 'gestoppt' : i.soll, programm: i.programm, kennung: i.kennung, code: i.code, config: { port: i.port, publicUrl: i.url, ...proxyWerte() } }) });
      betreuer.set(i.id, b);
      return b;
    }
    b = neuerBetreuer({ home: homeVon(i), programm: () => programme.ort(i.programm), schutz: () => abVersion(i.programm) || `Version ${i.programm} lässt sich nicht auf den eigenen Ordner beschränken und startet deshalb nicht. Bitte aktualisieren.`, tresor: tresor && { lies: () => tresor.lies(i.id), merke: (wert) => tresor.merke(i.id, wert) },
      env: { ...env, FAMILY_HOME: homeVon(i), FAMILY_KENNUNG: i.kennung, ...(i.code && { FAMILY_CODE: i.code }) }, beiStatus });
    betreuer.set(i.id, b);
    return b;
  }

  async function pruefePortFuer(wert, id) {
    const port = pruefePort(wert);
    if (!port) throw new ApiFehler(400, 'Bitte einen Port von 1 bis 65535 eingeben.');
    if (port < 1024) throw new ApiFehler(400, 'Bitte einen Port ab 1024 wählen.');
    const belegt = daten.instanzen.find((x) => x.port === port && x.id !== id);
    if (belegt) throw new ApiFehler(409, `Port ${port} gehört schon zu „${belegt.name}“.`);
    if (port === daten.port) throw new ApiFehler(409, `Port ${port} benutzt diese Verwaltung.`);
    if (port === eigene()?.port) throw new ApiFehler(409, `Port ${port} benutzt deine eigene Family App.`);
    if (daten.instanzen.some((x) => x.id === id && x.port === port)) return port;
    if (!await istFrei(port)) throw new ApiFehler(409, `Port ${port} benutzt gerade ein anderes Programm.`);
    return port;
  }
  function pruefeName(wert, id) {
    const name = typeof wert === 'string' ? wert.trim() : '';
    if (!name || name.length > 40) throw new ApiFehler(400, 'Bitte einen Namen mit höchstens 40 Zeichen eingeben.');
    if (daten.instanzen.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new ApiFehler(409, 'Diesen Namen gibt es schon.');
    return name;
  }
  function pruefeAdresse(wert, id) {
    const url = pruefeUrl(wert);
    if (!url || !url.startsWith('https://') || !new URL(url).hostname.includes('.')) throw new ApiFehler(400, 'Bitte eine Subdomain eingeben, zum Beispiel mueller.example.de.');
    if (new URL(url).port) throw new ApiFehler(400, 'Bitte die Subdomain ohne Port eingeben. Den Port trägst du daneben ein.');
    const belegt = daten.instanzen.find((x) => x.url === url && x.id !== id);
    if (belegt) throw new ApiFehler(409, `Diese Subdomain gehört schon zu „${belegt.name}“.`);
    if (url === pruefeUrl(eigene()?.publicUrl)) throw new ApiFehler(409, 'Diese Subdomain benutzt deine eigene Family App.');
    return url;
  }
  function neueKennung(name) {
    const basis = name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'familie';
    // Die Endung verhindert Zusammenstoesse mit alten Ordnern und mit Namen, die Windows nicht erlaubt.
    for (;;) { const id = `${basis}-${crypto.randomBytes(2).toString('hex')}`; if (!fs.existsSync(path.join(ordner, id))) return id; }
  }
  const proxyWerte = () => (daten.proxy !== undefined ? { proxy: daten.proxy, proxyOnly: Boolean(daten.nurProxy) } : {});
  const schreibeConfig = (i) => {
    // Im Ordner einer Instanz mit eigenem Konto schreibt nur ihr Laeufer.
    if (i.konto) return betreue(i).config({ port: i.port, publicUrl: i.url, ...proxyWerte() });
    const p = path.join(homeVon(i), 'config.json');
    let alt = { host: '0.0.0.0' };
    if (fs.existsSync(p)) alt = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
    schreibeSicher(p, `${JSON.stringify({ ...alt, port: i.port, publicUrl: i.url, encrypted: !i.klartext, ...proxyWerte() }, null, 2)}\n`);
  };

  function groesse(i) {
    const g = groessen.get(i.id);
    if (!g || g.zeit < Date.now() - GROESSE_MS) {
      groessen.set(i.id, { zeit: Date.now(), wert: g?.wert ?? null });
      groesseVon(homeVon(i)).then((wert) => { if (groessen.has(i.id)) groessen.set(i.id, { zeit: Date.now(), wert }); });
    }
    return g?.wert ?? null;
  }
  function ausgabe(i) {
    const b = betreuer.get(i.id);
    const s = b?.status() ?? { zustand: 'gestoppt' };
    let backup = null;
    try { backup = liesBackups(homeVon(i))[0]?.erstellt ?? null; } catch { /* noch keins */ }
    const uebergang = !daten.umzug && (b?.wartet() || (i.soll === 'laeuft' && s.zustand === 'gestoppt'));
    const zurueck = rueckweg(i);
    const neueste = programme.neueste();
    const sperre = s.zustand === 'laeuft' && s.gesperrt ? pruefeSperre(s.sperre) : null;
    return { id: i.id, name: i.name, url: i.url, port: i.port, createdAt: i.angelegt, setUpAt: i.eingerichtet ?? null, code: i.code ?? null, encrypted: !i.klartext, own: Boolean(i.eigene), account: Boolean(i.konto), user: s.benutzer ?? null, lock: sperre && { since: sperre.seit, askedAt: sperre.um, reached: sperre.erreicht, devices: sperre.geraete },
      state: arbeit.has(i.id) ? 'arbeit' : uebergang ? 'wartet' : s.zustand === 'laeuft' && s.oeffnenFehlt ? 'defekt' : s.zustand === 'laeuft' && s.gesperrt ? 'gesperrt' : s.zustand, version: s.version ?? i.programm, confined: s.zustand === 'laeuft' ? s.beschraenkt === true : null, error: s.zustand === 'fehler' ? s.fehler : null, size: groesse(i), backupAt: backup,
      updateTo: programme.vergleiche(neueste, i.programm) > 0 ? neueste : null, back: zurueck && { version: zurueck.version, at: zurueck.zeit } };
  }

  // ---------- Aktualisieren ----------
  const arbeit = new Set(); // Kennungen, an denen gerade etwas laeuft
  const rueckweg = (i) => sicherung.rueckweg(homeVon(i));
  const weg = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 5 });
  // Liefert null, wenn die Instanz mit ihrer Version laeuft, sonst den Grund.
  async function startet(i) {
    const b = betreue(i);
    try { await b.befehl('start'); } catch (fehler) { return fehler.message; }
    for (const bis = Date.now() + START_MS; Date.now() < bis; await warte(100)) {
      const s = b.status();
      if (s.zustand === 'fehler') return s.fehler;
      if (s.zustand !== 'laeuft' || s.version !== i.programm) continue;
      if (s.oeffnenFehlt) return 'Die Daten lassen sich nicht oeffnen.';
      if (!s.gesperrt || !b.hatSchluessel()) return null;
    }
    return 'Die App antwortet nicht.';
  }
  async function stelleZurueck(i) {
    const b = betreue(i);
    await b.halteFest();
    const merke = (version) => { i.programm = version; speichere(); };
    if (!i.konto) return void sicherung.stelleZurueck(homeVon(i), merke);
    const version = await b.stelleZurueck();
    if (!programme.liste().includes(version)) throw new Error('Die vorige Version fehlt.');
    merke(version);
  }

  // Anlegen und Aendern nacheinander, sonst koennten zwei denselben Port bekommen.
  let reihe = Promise.resolve();
  const nacheinander = (auftrag) => { const p = reihe.then(() => { nichtImUmzug(); return auftrag(); }); reihe = p.catch(() => {}); return p; };

  const anInstanz = (id, auftrag) => nacheinander(async () => {
    const i = hole(id);
    arbeit.add(id);
    try { return await auftrag(i); } finally { arbeit.delete(id); }
  });
  // Ein vergebener Port soll das Zurueckholen nicht verhindern.
  const freierPort = async (port) => { try { return await pruefePortFuer(port); } catch { return vorschlag(); } };
  async function vorschlag() { for (let p = ERSTER_PORT; p < 65535; p++) try { return await pruefePortFuer(p); } catch { /* naechster */ } return null; }
  function starteAlle() {
    // Laeufer verbinden sich selbst, auch wenn ihre Instanz gestoppt ist.
    for (const i of daten.instanzen) if (i.konto) betreue(i).starte(); else if (!daten.umzug && i.soll === 'laeuft') betreue(i).starte();
  }

  function raeumeAuf() {
    if (daten.umzug) return;
    for (const g of daten.geloescht) if (!g.endgueltig && g.geloescht < Date.now() - GELOESCHT_TAGE * TAG_MS) loescheEndgueltig(g);
    for (const i of daten.instanzen) { const z = rueckweg(i); if (z && z.zeit < Date.now() - RUECKWEG_TAGE * TAG_MS) sicherung.entferne(homeVon(i)); }
    programme.raeumeAuf(new Set([daten.dienst, daten.dienstVorher, ...[...daten.instanzen, ...daten.geloescht].map((i) => i.programm), ...daten.instanzen.map((i) => rueckweg(i)?.version)]));
  }
  // Der Vermerk bleibt ohne Namen stehen, damit die naechste Kopie auch auf dem NAS loescht.
  function loescheEndgueltig(g) {
    weg(path.join(papierkorb, g.id));
    daten.geloescht = daten.geloescht.map((x) => (x === g ? { id: g.id, endgueltig: Date.now(), ...(g.nas && { nas: g.nas }) } : x)).filter((x) => !x.endgueltig || x.endgueltig > Date.now() - 400 * TAG_MS);
    speichere();
  }
  const imPapierkorb = (id) => { const g = daten.geloescht.find((x) => x.id === id && !x.endgueltig); if (!g) throw new ApiFehler(404, 'Diese Instanz ist schon endgültig gelöscht.'); return g; };

  return {
    port: daten.port, raeumeAuf, starteAlle, vorschlag,
    stand: () => ({
      proxy: daten.proxy || null, proxyOnly: Boolean(daten.nurProxy),
      newest: programme.neueste(), updates: programme.dateien(), updateFolder: path.join(ordner, 'updates'),
      deleted: daten.geloescht.filter((g) => !g.endgueltig).map((g) => ({ id: g.id, name: g.name, url: g.url, deletedAt: g.geloescht, until: g.geloescht + GELOESCHT_TAGE * TAG_MS })),
      move: daten.umzug ? { at: daten.umzug.zeit, host: daten.umzug.rechner, ready: Boolean(daten.umzug.fertig) } : null, serviceError: daten.dienstFehler ?? null, takenOver: Boolean(daten.uebernommen),
    }),
    eigenerPort: () => eigene()?.port ?? null,
    liste: () => daten.instanzen.map(ausgabe),
    pruefePort: pruefePortFuer,
    anlegen: (d) => nacheinander(async () => {
      const i = { id: null, name: pruefeName(d.name), url: pruefeAdresse(d.url), port: await pruefePortFuer(d.port), soll: 'laeuft', angelegt: Date.now(), programm: programme.neueste(), code: String(crypto.randomInt(0, 1e8)).padStart(8, '0') };
      i.id = neueKennung(i.name);
      fs.mkdirSync(homeVon(i), { mode: 0o700 });
      schreibeConfig(i);
      daten.instanzen.push(i);
      speichere();
      betreue(i).starte();
      return ausgabe(i);
    }),
    aendern: (id, d) => nacheinander(async () => {
      const i = hole(id);
      const neu = { name: pruefeName(d.name, id), url: pruefeAdresse(d.url, id), port: await pruefePortFuer(d.port, id) };
      const neustart = neu.url !== i.url || neu.port !== i.port;
      if (neustart && i.konto && !betreue(i).verbunden()) throw new ApiFehler(409, 'Der eigene Dienst dieser Instanz ist nicht verbunden. Port und Subdomain lassen sich gerade nicht ändern.');
      Object.assign(i, neu);
      speichere();
      if (neustart) { await schreibeConfig(i); if (i.soll === 'laeuft') await betreue(i).befehl('neustart'); }
      return ausgabe(i);
    }),
    async steuere(id, was) {
      nichtImUmzug();
      const i = hole(id);
      if (arbeit.has(id)) throw new ApiFehler(409, 'An dieser Instanz wird gerade gearbeitet. Bitte einen Moment warten.');
      const b = betreue(i);
      if (b.wartet()) throw new ApiFehler(409, 'Die Instanz hält gerade an. Bitte einen Moment warten.');
      if (b.fern && !b.verbunden()) throw new ApiFehler(409, 'Der eigene Dienst dieser Instanz ist nicht verbunden. Prüfe in der Aufgabenplanung, ob ihre Aufgabe läuft.');
      i.soll = was === 'stopp' ? 'gestoppt' : 'laeuft';
      speichere();
      await b.befehl(was);
      return ausgabe(i);
    },
    // Nur solange noch niemand ein Konto hat. Dann gibt es dort keine Daten.
    entfernen: (id) => nacheinander(async () => {
      const i = hole(id);
      const pruefeLeer = () => { if (!i.code || fs.existsSync(path.join(homeVon(i), 'data', 'stand.bin'))) throw new ApiFehler(409, 'Hier gibt es schon Daten einer Familie. Entfernen geht deshalb nicht.'); };
      pruefeLeer();
      if (i.konto) await betreue(i).halteFest();
      await betreuer.get(id)?.beende();
      betreuer.delete(id);
      // Hat sich in diesem Moment doch jemand eingerichtet, bleibt alles stehen.
      try { pruefeLeer(); } catch (fehler) { if (i.soll === 'laeuft') betreue(i).starte(); throw fehler; }
      daten.instanzen = daten.instanzen.filter((x) => x !== i);
      speichere();
      groessen.delete(id);
      fs.rmSync(homeVon(i), { recursive: true, force: true, maxRetries: 5 });
      return {};
    }),
    protokoll(id) {
      const p = path.join(homeVon(hole(id)), 'protokoll', 'app.log');
      try { return fs.readFileSync(p, 'utf8').trimEnd().split('\n').slice(-ZEILEN); } catch { return []; }
    },

    // ---------- Versionen ----------
    bereite: (datei) => nacheinander(async () => ({ version: await programme.bereite(datei) })),
    neueste: () => programme.neueste(), vergleiche: programme.vergleiche,
    aktualisiere: (id) => anInstanz(id, async (i) => {
      const neu = programme.neueste();
      const alt = i.programm;
      if (programme.vergleiche(neu, alt) <= 0) throw new ApiFehler(409, 'Diese Instanz hat schon die neueste Version.');
      const b = betreue(i);
      try {
        await b.halteFest();
        if (i.konto) await b.sichere(alt); else sicherung.lege(homeVon(i), alt);
      } catch (fehler) {
        if (fehler instanceof ApiFehler) throw fehler;
        if (i.soll === 'laeuft') b.starte();
        console.error(`[Update] ${i.id}: ${fehler.message}`);
        throw new ApiFehler(500, 'Die Sicherung vor dem Update hat nicht geklappt. Es wurde nichts geändert.');
      }
      i.programm = neu;
      speichere();
      if (i.soll !== 'laeuft') return ausgabe(i);
      const grund = await startet(i);
      if (!grund) return ausgabe(i);
      console.error(`[Update] ${i.id}: ${grund}`);
      await stelleZurueck(i);
      const auch = await startet(i);
      throw new ApiFehler(409, `Version ${neu} startet bei „${i.name}“ nicht. ${auch ? 'Auch die vorige Version startet nicht mehr. Bitte das Protokoll ansehen.' : `Sie läuft wieder mit ${alt}, es ging nichts verloren.`}`);
    }),
    zurueck: (id) => anInstanz(id, async (i) => {
      if (!rueckweg(i)) throw new ApiFehler(409, 'Dafür gibt es keine Sicherung mehr.');
      await stelleZurueck(i);
      const grund = i.soll === 'laeuft' ? await startet(i) : null;
      if (grund) throw new ApiFehler(409, 'Der alte Stand ist zurück, startet aber nicht. Bitte das Protokoll ansehen.');
      return ausgabe(i);
    }),
    // Die Verwaltung selbst: Der Traeger startet sie danach aus dem neuen Programmordner.
    aktualisiereDienst() {
      nichtImUmzug();
      daten.dienstVorher = daten.dienst ?? null;
      daten.dienst = programme.neueste();
      delete daten.dienstFehler;
      speichere();
    },
    dienstLaeuft() { if ('dienstVorher' in daten) { delete daten.dienstVorher; speichere(); } },

    // ---------- Subdomain pruefen ----------
    async pruefeSubdomain(id) {
      const i = hole(id);
      const b = betreuer.get(id);
      if (b?.status().zustand !== 'laeuft') return { ok: false, reason: 'Die Instanz läuft nicht.' };
      let r;
      const probe = crypto.randomBytes(12).toString('hex');
      const meldung = b.warteAuf((m) => m?.probe === probe, 9000);
      try { r = await fetch(`${i.url}/api/kennung?probe=${probe}`, { redirect: 'manual', signal: AbortSignal.timeout(8000) }); } catch (fehler) {
        const code = String(fehler.cause?.code || fehler.name);
        if (/ENOTFOUND|EAI_AGAIN/.test(code)) return { ok: false, reason: 'Die Subdomain gibt es im DNS noch nicht.' };
        if (/CERT|SSL|TLS|SELF_SIGNED|ALTNAME/.test(code)) return { ok: false, reason: 'Das Zertifikat passt nicht. Fordere es im Nginx Proxy Manager unter „SSL“ an.' };
        return { ok: false, unsure: true, reason: 'Von diesem Rechner aus nicht erreichbar. Manche Router lassen das nicht zu, prüfe es dann am Handy über das Mobilfunknetz.' };
      }
      const antwort = await r.json().catch(() => null);
      if (antwort?.id === i.kennung) {
        // Aeltere Versionen melden die Adresse nicht.
        const von = (await Promise.race([meldung, warte(500)]))?.von;
        if (von && daten.proxy && !pruefeProxy(daten.proxy).includes(von)) return { ok: false, proxy: von, reason: `Die Subdomain stimmt, aber der Proxy hat die Adresse ${von}. Eingetragen ist ${daten.proxy}. Ändere sie unten auf der Übersicht.` };
        return { ok: true, ...(von && { proxy: von }) };
      }
      if ([502, 503, 504].includes(r.status)) return { ok: false, reason: `Der Proxy antwortet, erreicht aber Port ${i.port} nicht. Prüfe IP, Port und Firewall.` };
      return { ok: false, reason: 'Unter dieser Subdomain antwortet etwas anderes. Prüfe den Eintrag im Nginx Proxy Manager.' };
    },

    // Nur dieser Adresse glauben die Instanzen, von wo ein Besucher kommt. Gilt sofort, ohne Neustart.
    // Mit "nur" weisen sie alles ab, was nicht vom Proxy kommt. Eine falsche Adresse sperrte dann alle aus, deshalb die Probe vorher.
    async setzeProxy(wert, nur = daten.nurProxy === true, trotzdem = false) {
      nichtImUmzug();
      const liste = pruefeProxy(wert);
      if (!liste) throw new ApiFehler(400, 'Bitte eine IP-Adresse eingeben, zum Beispiel 192.168.0.10.');
      if (!liste.length) nur = false;
      if (nur && !trotzdem && daten.instanzen.length) {
        const echt = await this.findeProxy().then((r) => r.proxy, () => null);
        if (echt && !liste.includes(echt)) throw new ApiFehler(409, `Dein Proxy hat die Adresse ${echt}. Mit ${liste.join(', ')} käme keine Familie mehr in ihre App. Es wurde nichts geändert.`);
        if (!echt) return { unsure: true };
      }
      nichtImUmzug();
      daten.nurProxy = nur;
      daten.proxy = liste.join(', ');
      speichere();
      for (const i of daten.instanzen) {
        // Ein Laeufer gibt es selbst weiter. Ist er gerade nicht verbunden, bekommt er es beim naechsten Mal.
        if (i.konto) { if (betreue(i).verbunden()) await schreibeConfig(i).catch((fehler) => console.error(`[Proxy] ${i.id}: ${fehler.message}`)); continue; }
        schreibeConfig(i);
        betreuer.get(i.id)?.sende({ proxy: daten.proxy, proxyOnly: nur });
      }
      return { proxy: daten.proxy, proxyOnly: nur };
    },
    async findeProxy() {
      for (const i of daten.instanzen) { const { proxy } = await this.pruefeSubdomain(i.id); if (proxy) return { proxy }; }
      throw new ApiFehler(409, 'Die Adresse ließ sich nicht ermitteln. Dafür muss eine Instanz ab Version 0.42.0 laufen und ihre Subdomain von diesem Rechner aus erreichbar sein.');
    },
    // Setzt nur Zaehler zurueck. An Passwoerter und Daten kommt die Verwaltung nicht.
    async entsperre(id) {
      const i = hole(id);
      const b = betreuer.get(id);
      if (b?.status().zustand !== 'laeuft') throw new ApiFehler(409, 'Die Instanz läuft nicht. Nach dem Start gibt es keine Sperren mehr.');
      const nr = crypto.randomBytes(6).toString('hex');
      const antwort = b.warteAuf((m) => m?.entsperrt === nr, 3000);
      b.sende({ entsperren: nr });
      if (!await antwort) throw new ApiFehler(409, `Das geht erst ab Version 0.42.0. „${i.name}“ hat ${b.status().version}.`);
      return {};
    },

    // Bittet die Familie per Nachricht, ihre gesperrte App zu oeffnen. Die Nachricht liegt dort schon fertig verschluesselt.
    async wecke(id) {
      const i = hole(id);
      const b = betreuer.get(id);
      const s = b?.status();
      if (s?.zustand !== 'laeuft' || !s.gesperrt) throw new ApiFehler(409, 'Die Instanz ist nicht gesperrt.');
      const nr = crypto.randomBytes(6).toString('hex');
      const antwort = b.warteAuf((m) => m?.geweckt === nr, 25000);
      b.sende({ wecken: nr });
      const a = await antwort;
      if (!a) throw new ApiFehler(409, `Keine Antwort von „${i.name}“. Das geht ab Version 0.51.0 und erst, wenn der Rechner nach dem Update einmal neu gestartet wurde.`);
      if (a.erreicht) return { reached: a.erreicht };
      throw new ApiFehler(409, { offen: 'Die App ist inzwischen offen.', keine: 'Kein Gerät dieser Familie hat Benachrichtigungen eingeschaltet. Bitte schreib ihr selbst.', frueh: 'In der letzten Stunde ging schon eine Nachricht raus. Bitte warte etwas.' }[a.grund] || 'Die Nachricht ließ sich nicht verschicken. Kommt dieser Rechner ins Internet?');
    },

    // ---------- Eigenes Konto ----------
    // Auch im Papierkorb behaelt eine Instanz ihr Konto, sonst liesse sie sich nicht zurueckholen.
    mitKonto: () => [...daten.instanzen, ...daten.geloescht.filter((g) => !g.endgueltig)].filter((i) => i.konto).map((i) => i.id),
    // Wo die Aufgabe fuer das NAS ihr Ergebnis ablegt: neben der eigenen App oder, wenn es keine gibt oder sie uebernommen ist, hier. Es gilt das neuere.
    nasStatus() {
      const alter = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
      return [path.join(ordner, 'nas.json'), path.join(eigenes, 'steuerung', 'nas.json')].sort((a, b) => alter(b) - alter(a))[0];
    },
    hatBackup: () => [...daten.instanzen.map(homeVon), ...(daten.uebernommen ? [] : [eigenes])].some((o) => { try { return liesBackups(o).some((b) => NACHT.test(b.name)); } catch { return false; } }),
    geheimVon: (id) => daten.instanzen.find((x) => x.id === id)?.konto?.geheim ?? null,
    verbinde(id, kanal) { betreue(hole(id)).verbinde(kanal); },
    // Aufgerufen vom Einrichtungsskript. Es setzt danach die Rechte am Ordner und startet die Aufgabe unter dem neuen Konto.
    kontoAn: (id) => anInstanz(id, async (i) => {
      if (i.konto) throw new ApiFehler(409, 'Diese Instanz hat schon ein eigenes Konto.');
      if (programme.vergleiche(i.programm, KONTO_AB) < 0) throw new ApiFehler(409, `Das geht erst ab Version ${KONTO_AB}. Bitte zuerst aktualisieren.`);
      const b = betreue(i);
      await b.halteFest();
      await b.beende();
      betreuer.delete(id);
      const geheim = crypto.randomBytes(32).toString('base64url');
      schreibeSicher(path.join(homeVon(i), LAEUFER), `${JSON.stringify({ id, port: daten.port, geheim, soll: 'gestoppt', programm: i.programm, kennung: i.kennung }, null, 2)}\n`);
      i.konto = { geheim, seit: Date.now() };
      speichere();
      tresor?.merke(id, null); // den Schluessel kennt ab jetzt nur der Laeufer
      betreue(i);
      return { id, home: homeVon(i) };
    }),
    kontoAus: (id) => anInstanz(id, async (i) => {
      if (!i.konto) throw new ApiFehler(409, 'Diese Instanz hat kein eigenes Konto.');
      const b = betreue(i);
      let steht = false;
      // Wurde die Aufgabe gerade beendet, bricht die Verbindung vielleicht mittendrin ab. Dann zaehlt, ob der Port frei wird.
      if (b.verbunden()) try { await b.halteFest(); steht = true; } catch (fehler) { if (b.verbunden()) throw fehler; }
      if (!steht && !await wirdFrei(i.port)) throw new ApiFehler(409, 'Die Instanz läuft noch unter ihrem Konto. Beende zuerst ihre Aufgabe.');
      await b.beende();
      betreuer.delete(id);
      delete i.konto;
      speichere();
      weg(path.join(homeVon(i), LAEUFER));
      if (i.soll === 'laeuft') betreue(i).starte();
      return { home: homeVon(i) };
    }),

    // ---------- Loeschen ----------
    loesche: (id, name) => anInstanz(id, async (i) => {
      if (String(name || '').trim() !== i.name) throw new ApiFehler(400, 'Der Name stimmt nicht.');
      await betreue(i).halteFest();
      await betreuer.get(id).beende();
      betreuer.delete(id);
      fs.mkdirSync(papierkorb, { recursive: true });
      try { fs.renameSync(homeVon(i), path.join(papierkorb, id)); } catch (fehler) {
        if (i.soll === 'laeuft') betreue(i).starte();
        console.error(`[Loeschen] ${id}: ${fehler.message}`);
        throw new ApiFehler(500, 'Der Ordner lässt sich nicht verschieben. Ist er noch irgendwo geöffnet? Es wurde nichts gelöscht.');
      }
      daten.instanzen = daten.instanzen.filter((x) => x !== i);
      daten.geloescht.push({ ...i, geloescht: Date.now() });
      speichere();
      groessen.delete(id);
      tresor?.merke(id, null);
      return {};
    }),
    holeZurueck: (id) => nacheinander(async () => {
      const { geloescht, ...i } = imPapierkorb(id);
      const port = await freierPort(i.port);
      if (daten.instanzen.some((x) => x.name === i.name || x.url === i.url)) throw new ApiFehler(409, 'Name oder Subdomain sind inzwischen neu vergeben. Ändere zuerst die andere Instanz.');
      fs.renameSync(path.join(papierkorb, id), homeVon(i));
      daten.geloescht = daten.geloescht.filter((x) => x.id !== id);
      const neuerPort = port !== i.port;
      i.port = port;
      daten.instanzen.push(i);
      speichere();
      if (neuerPort && !i.konto) schreibeConfig(i); // ein Laeufer bekommt ihn beim Verbinden
      if (i.soll === 'laeuft') betreue(i).starte();
      return { instance: ausgabe(i), newPort: neuerPort ? port : null };
    }),
    loescheEndgueltig: (id) => nacheinander(async () => { loescheEndgueltig(imPapierkorb(id)); return {}; }),

    // ---------- Eigene App uebernehmen ----------
    // Kopiert statt zu verschieben: Der bisherige Ordner bleibt unberuehrt und ist der Weg zurueck.
    uebernimm: (d) => nacheinander(async () => {
      const alt = eigene();
      if (!alt || !fs.existsSync(path.join(eigenes, 'data', 'family.db'))) throw new ApiFehler(409, 'Hier gibt es keine eigene App, die sich übernehmen lässt.');
      const name = pruefeName(d.name);
      const port = pruefePort(alt.port);
      const url = pruefeUrl(alt.publicUrl);
      if (!port || !url) throw new ApiFehler(409, 'In config.json der eigenen App fehlt eine gültige Subdomain oder ein gültiger Port.');
      const befehl = (text) => fs.writeFileSync(path.join(eigenes, 'steuerung', 'befehl.txt'), text);
      const lief = await verbindet(port);
      if (lief) {
        befehl('stopp');
        for (let n = 0; n < 40 && await verbindet(port); n++) await warte(500);
        await warte(1000);
        if (await verbindet(port)) { weg(path.join(eigenes, 'steuerung', 'befehl.txt')); throw new ApiFehler(409, 'Deine App lässt sich nicht anhalten. Es wurde nichts geändert.'); }
      }
      const i = { id: neueKennung(name), name, url, port, soll: 'laeuft', angelegt: Date.now(), eingerichtet: Date.now(), klartext: true, eigene: true, nas: 'family-app', programm: programme.neueste() };
      const home = homeVon(i);
      try {
        fs.mkdirSync(home, { mode: 0o700 });
        for (const o of ['data', 'backup']) if (fs.existsSync(path.join(eigenes, o))) await kopiereGeprueft(path.join(eigenes, o), path.join(home, o));
        const nas = path.join(eigenes, 'steuerung', 'nas.json');
        if (fs.existsSync(nas)) { fs.mkdirSync(path.join(home, 'steuerung'), { recursive: true }); fs.copyFileSync(nas, path.join(home, 'steuerung', 'nas.json')); }
        fs.copyFileSync(path.join(eigenes, 'config.json'), path.join(home, 'config.json'));
        schreibeConfig(i);
        daten.instanzen.push(i);
        daten.uebernommen = Date.now();
        speichere();
        const grund = await startet(i);
        if (grund) throw new Error(grund);
      } catch (fehler) {
        console.error(`[Uebernahme] ${fehler.message}`);
        await betreuer.get(i.id)?.beende();
        betreuer.delete(i.id);
        daten.instanzen = daten.instanzen.filter((x) => x !== i);
        delete daten.uebernommen;
        speichere();
        weg(home);
        if (lief) befehl('start');
        throw new ApiFehler(500, 'Die Übernahme hat nicht geklappt. Deine App läuft weiter wie bisher.');
      }
      return ausgabe(i);
    }),

    // ---------- Umzug ----------
    bereiteUmzug: () => nacheinander(async () => {
      const fertig = { zeit: Date.now(), rechner: os.hostname() };
      daten.umzug = fertig;
      speichere();
      try {
        await Promise.all([...betreuer.values()].map((b) => b.halteFest()));
        const dateien = await summenVon(ordner, OHNE);
        schreibeSicher(path.join(ordner, 'umzug.json'), JSON.stringify({ zeit: fertig.zeit, instanzen: daten.instanzen.map((i) => i.id), dateien }));
        fertig.fertig = true;
        speichere();
        return { files: Object.keys(dateien).length };
      } catch (fehler) {
        delete daten.umzug;
        speichere();
        starteAlle();
        console.error(`[Umzug] ${fehler.message}`);
        throw new ApiFehler(500, 'Die Vorbereitung hat nicht geklappt. Alle Instanzen laufen wieder.');
      }
    }),
    // Bleibt hier: Der alte Rechner macht weiter, als waere nichts gewesen.
    brichUmzugAb() {
      if (!daten.umzug) throw new ApiFehler(409, 'Es ist kein Umzug vorbereitet.');
      delete daten.umzug;
      speichere();
      weg(path.join(ordner, 'umzug.json'));
      starteAlle();
      return {};
    },
    async schliesseUmzugAb() {
      if (!daten.umzug?.fertig) throw new ApiFehler(409, 'Es ist kein Umzug vorbereitet.');
      const { dateien } = JSON.parse(fs.readFileSync(path.join(ordner, 'umzug.json'), 'utf8'));
      const falsch = unterschiede(dateien, await summenVon(ordner, OHNE));
      if (falsch.length) return { ok: false, wrong: falsch.length, examples: falsch.slice(0, 5) };
      const belegt = [];
      for (const i of daten.instanzen) if (!await istFrei(i.port)) belegt.push(`${i.name} (Port ${i.port})`);
      if (belegt.length) return { ok: false, ports: belegt };
      // Eigene Konten ziehen nicht mit um. Hier laeuft alles zunaechst ohne, bis sie neu eingerichtet sind.
      if (daten.umzug.rechner !== os.hostname()) for (const i of daten.instanzen) if (i.konto) { betreuer.get(i.id)?.trenne?.(); betreuer.delete(i.id); delete i.konto; }
      this.brichUmzugAb();
      return { ok: true, files: Object.keys(dateien).length, instances: daten.instanzen.length };
    },

    // ---------- Aus der Kopie auf dem NAS ----------
    liesEin: (d) => nacheinander(async () => {
      const von = String(d.path || '').trim().replace(/^"|"$/g, '');
      let verzeichnis;
      try { verzeichnis = JSON.parse(fs.readFileSync(path.join(von, 'instanzen', 'verwaltung.json'), 'utf8')); } catch { throw new ApiFehler(400, 'Dort liegt keine Kopie. Gesucht wird ein Ordner, in dem „instanzen“ liegt.'); }
      const bericht = [];
      for (const x of verzeichnis.instanzen) {
        if (!/^[a-z0-9-]{1,40}$/.test(x.id)) continue;
        const melde = (ok, text) => bericht.push({ name: x.name, ok, text });
        if (daten.instanzen.some((i) => i.id === x.id) || fs.existsSync(path.join(ordner, x.id))) { melde(false, 'gibt es hier schon, nicht angefasst'); continue; }
        const quelle = x.nas === 'family-app' ? path.join(von, 'family-app') : path.join(von, 'instanzen', x.id);
        let naechte = [];
        try { naechte = fs.readdirSync(quelle).filter((n) => NACHT.test(n) && fs.existsSync(path.join(quelle, n, 'inhalt.json'))).sort(); } catch { /* unten */ }
        const nacht = naechte.at(-1);
        if (!nacht) { melde(false, 'kein Backup in der Kopie'); continue; }
        const { konto, ...rest } = x; // eigene Konten gelten nur auf dem Rechner, auf dem sie eingerichtet wurden
        const i = { ...rest, soll: 'laeuft', programm: programme.neueste() };
        const home = homeVon(i);
        try {
          i.port = await freierPort(x.port);
          i.name = pruefeName(x.name); i.url = pruefeAdresse(x.url);
          const o = path.join(quelle, nacht);
          const inhalt = JSON.parse(fs.readFileSync(path.join(o, 'inhalt.json'), 'utf8'));
          fs.mkdirSync(path.join(home, 'data', 'anhaenge'), { recursive: true, mode: 0o700 });
          fs.mkdirSync(path.join(home, 'backup', 'anhaenge'), { recursive: true, mode: 0o700 });
          for (const n of fs.readdirSync(o)) {
            if (!['stand.bin', 'schluessel.json', 'family.db', 'config.json', 'inhalt.json'].includes(n)) continue;
            fs.mkdirSync(path.join(home, 'backup', nacht), { recursive: true });
            fs.copyFileSync(path.join(o, n), path.join(home, 'backup', nacht, n));
            if (['stand.bin', 'schluessel.json', 'family.db'].includes(n)) fs.copyFileSync(path.join(o, n), path.join(home, 'data', n));
          }
          let fehlend = 0;
          for (const a of inhalt.anhaenge) {
            if (!/^[\w-]+$/.test(a)) continue;
            try { for (const z of ['data', 'backup']) fs.copyFileSync(path.join(quelle, 'anhaenge', a), path.join(home, z, 'anhaenge', a)); } catch { fehlend++; }
          }
          if (fs.existsSync(path.join(o, 'config.json'))) fs.copyFileSync(path.join(o, 'config.json'), path.join(home, 'config.json'));
          schreibeConfig(i);
          daten.instanzen.push(i);
          if (i.eigene) daten.uebernommen = Date.now();
          speichere();
          betreue(i).starte();
          melde(true, [`Stand vom ${new Date(inhalt.erstellt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })}`, i.port !== x.port && `neuer Port ${i.port}`, fehlend && `${fehlend} Anhänge fehlen`].filter(Boolean).join(', '));
        } catch (fehler) {
          if (!daten.instanzen.includes(i)) weg(home);
          melde(false, fehler instanceof ApiFehler ? fehler.message : 'ließ sich nicht einlesen');
          if (!(fehler instanceof ApiFehler)) console.error(`[Einlesen] ${x.id}: ${fehler.message}`);
        }
      }
      return { report: bericht };
    }),
    beendeAlle: () => Promise.all([...betreuer.values()].map((b) => b.beende())),
  };
}

module.exports = { neueInstanzen, portAus, wirdFrei };
