'use strict';
// Verwaltung der Instanzen: ein Dienst, der alle betreut, und eine Seite dazu.
// Sie lauscht nur auf 127.0.0.1. Damit kein anderes Programm auf diesem Rechner sie bedienen kann, auch keine Instanz, braucht
// jede Anfrage den Schluessel aus zugang.js. Host und Herkunft werden geprueft, damit keine fremde Website Befehle schicken kann.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { anzeigeFehler } = require('./config.js');
const { ApiFehler } = require('./pruefe.js');
const { leseJson } = require('./app.js');
const { neueInstanzen, portAus } = require('./instanzen.js');
const { NEUSTART } = require('./traeger.js');
const { neuerHelfer } = require('./helfer.js');
const { neueKonten } = require('./konten.js');
const { neuesNas } = require('./nas.js');
const { neueUpdatesuche } = require('./updatesuche.js');
const { neueLeitung } = require('./leitung.js');
const { neuerZugang, liesZugang, zugangDatei } = require('./zugang.js');

const WURZEL = path.join(__dirname, '..');
const KENNUNG = 'family-app-verwaltung';
const DATEIEN = {
  '/': ['verwaltung/index.html', 'text/html; charset=utf-8'], '/seite.js': ['verwaltung/seite.js', 'text/javascript; charset=utf-8'], '/hilfe.js': ['verwaltung/hilfe.js', 'text/javascript; charset=utf-8'], '/seite.css': ['verwaltung/seite.css', 'text/css; charset=utf-8'],
  '/app.css': ['public/app.css', 'text/css; charset=utf-8'], '/modus.js': ['public/modus.js', 'text/javascript; charset=utf-8'], '/icon.png': ['public/icons/icon-192.png', 'image/png'],
  '/schrift/inter-latin.woff2': ['public/schrift/inter-latin.woff2', 'font/woff2'], '/schrift/inter-latin-ext.woff2': ['public/schrift/inter-latin-ext.woff2', 'font/woff2'],
};
const KOPF = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'X-Dienst': KENNUNG,
};

function neueVerwaltung({ windows = false, helferSkript = false, helfer, konten, nas, suche, zugang, instanzen, port, version, beende, autostart }) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const netz = () => Object.values(os.networkInterfaces()).flat().filter((n) => n.family === 'IPv4' && !n.internal).map((n) => n.address);
  const routen = {
    'GET /api/instanzen': () => ({ version, addresses: netz(), ownPort: instanzen.eigenerPort(), helper: windows ? { ready: helfer.da(), outdated: helfer.veraltet(), script: helferSkript, key: helfer.stand()?.schluessel ?? null, ...konten.stand() } : null, nas: windows ? nas.stand() : null, autostart: autostart.stand(), search: suche.stand(), ...instanzen.stand(), instances: instanzen.liste().map(konten.ergaenze) }),
    'GET /api/port': async (d, id, q) => {
      if (!q.has('port')) return { suggestion: await instanzen.vorschlag() };
      try { return { ok: true, port: await instanzen.pruefePort(q.get('port'), q.get('id') || undefined) }; } catch (fehler) { if (fehler instanceof ApiFehler) return { ok: false, reason: fehler.message }; throw fehler; }
    },
    'POST /api/instanzen': async (d) => {
      const instance = await instanzen.anlegen(d);
      // Mit Helfer bekommt eine neue Instanz ihr Konto gleich mit. Ein Fehler steht danach auf der Seite.
      if (helfer.da()) konten.einrichten(instance.id).catch(() => {});
      return { instance };
    },
    'PUT /api/instanzen/:id': async (d, id) => ({ instance: await instanzen.aendern(id, d) }),
    'DELETE /api/instanzen/:id': (d, id) => instanzen.entfernen(id),
    'POST /api/instanzen/:id/start': async (d, id) => ({ instance: await instanzen.steuere(id, 'start') }),
    'POST /api/instanzen/:id/stopp': async (d, id) => ({ instance: await instanzen.steuere(id, 'stopp') }),
    'POST /api/instanzen/:id/neustart': async (d, id) => ({ instance: await instanzen.steuere(id, 'neustart') }),
    'POST /api/instanzen/:id/update': async (d, id) => ({ instance: await instanzen.aktualisiere(id) }),
    'POST /api/instanzen/:id/zurueck': async (d, id) => ({ instance: await instanzen.zurueck(id) }),
    'POST /api/instanzen/:id/loeschen': (d, id) => instanzen.loesche(id, d.name),
    'POST /api/instanzen/:id/zurueckholen': (d, id) => instanzen.holeZurueck(id),
    'POST /api/instanzen/:id/endgueltig': (d, id) => instanzen.loescheEndgueltig(id),
    'POST /api/instanzen/:id/subdomain': (d, id) => instanzen.pruefeSubdomain(id),
    'POST /api/instanzen/:id/wecken': (d, id) => instanzen.wecke(id),
    'POST /api/instanzen/:id/entsperren': (d, id) => instanzen.entsperre(id),
    // Eigenes Konto. Ohne Helfer stellt das nur die Verwaltung um, Konto und Aufgabe legt dann jemand anderes an.
    'POST /api/instanzen/:id/konto': (d, id) => {
      if (helfer.da()) return d.on === true ? konten.einrichten(id) : konten.entfernen(id);
      if (windows) throw new ApiFehler(409, 'Der Helfer ist noch nicht eingerichtet oder braucht eine neue Fassung.');
      return d.on === true ? instanzen.kontoAn(id) : instanzen.kontoAus(id);
    },
    'POST /api/helfer/probe': async () => { await helfer.ruf('probe', {}, 100000); konten.firewallBald(); return { ok: true }; },
    'POST /api/firewall': async () => { await konten.firewallNochmal(); return {}; },
    'POST /api/nas': (d) => nas.einrichten(d),
    'POST /api/nas/jetzt': () => nas.jetzt(),
    'POST /api/nas/entfernen': () => nas.entfernen(),
    'POST /api/proxy/finden': () => instanzen.findeProxy(),
    'PUT /api/proxy': (d) => instanzen.setzeProxy(d.proxy, typeof d.only === 'boolean' ? d.only : undefined, d.force === true),
    // Fuer das Startskript, wenn die Verwaltung schon laeuft
    'POST /api/zugang/code': () => ({ code: zugang.neuerCode() }),
    'POST /api/updates': (d) => instanzen.bereite(String(d.file || '')),
    'POST /api/updates/suche': async () => { await suche.suche(); return suche.stand(); },
    'POST /api/updates/laden': () => suche.lade(),
    'PUT /api/updates/suche': (d) => { if (typeof d.auto !== 'boolean') throw new ApiFehler(400, 'Angabe fehlt.'); suche.setzeAuto(d.auto); return suche.stand(); },
    'POST /api/dienst/update': () => { instanzen.aktualisiereDienst(); setTimeout(() => beende(NEUSTART), 200); return {}; },
    // Fuer das Autostart-Skript: Es braucht den Port und startet die Verwaltung danach selbst.
    'POST /api/dienst/beenden': () => { setTimeout(() => beende(0), 200); return {}; },
    'POST /api/autostart': () => { autostart.richteEin(); return {}; },
    'POST /api/uebernahme': async (d) => {
      // Sonst kaeme die eigene App nach dem naechsten Neustart von Windows nicht wieder.
      if (autostart.stand() === 'aus') throw new ApiFehler(409, 'Richte zuerst den Autostart der Verwaltung ein. Sonst startet deine App nicht mehr mit Windows.');
      return { instance: await instanzen.uebernimm(d) };
    },
    'POST /api/umzug': () => instanzen.bereiteUmzug(),
    'POST /api/umzug/abbrechen': () => instanzen.brichUmzugAb(),
    'POST /api/umzug/abschliessen': () => instanzen.schliesseUmzugAb(),
    'POST /api/einlesen': (d) => instanzen.liesEin(d),
    'GET /api/instanzen/:id/protokoll': (d, id) => ({ lines: instanzen.protokoll(id) }),
  };
  return async (req, res) => {
    for (const [name, wert] of Object.entries(KOPF)) res.setHeader(name, wert);
    const json = (status, daten) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(daten)); };
    const [pfad, suche] = req.url.split('?');
    try {
      // Ein weiterleitender Webserver auf demselben Rechner wuerde die Seite sonst oeffentlich machen.
      if (!hosts.has(req.headers.host) || ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'via'].some((k) => k in req.headers)) throw new ApiFehler(403, 'Die Verwaltung lässt sich nur direkt an diesem Rechner öffnen.');
      if (!pfad.startsWith('/api/')) {
        const d = Object.hasOwn(DATEIEN, pfad) && req.method === 'GET' ? DATEIEN[pfad] : null;
        if (!d) throw new ApiFehler(404, 'Nicht gefunden.');
        const inhalt = await fs.promises.readFile(path.join(WURZEL, d[0]));
        res.writeHead(200, { 'Content-Type': d[1], 'Content-Length': inhalt.length });
        return res.end(inhalt);
      }
      if (req.method !== 'GET' && req.headers.origin !== `http://${req.headers.host}`) throw new ApiFehler(403, 'Anfrage von fremder Adresse abgelehnt.');
      if (`${req.method} ${pfad}` === 'POST /api/zugang') {
        const key = zugang.loeseEin(String((await leseJson(req)).code || ''));
        if (!key) throw new ApiFehler(401, 'Dieser Zugang gilt nicht mehr.');
        return json(200, { key });
      }
      if (!zugang.gilt(req.headers['x-zugang'])) throw new ApiFehler(401, 'Diese Seite braucht den Zugangsschlüssel.');
      const mitId = /^\/api\/instanzen\/([a-z0-9-]{1,40})(?=\/|$)/.exec(pfad);
      const name = `${req.method} ${mitId ? pfad.replace(mitId[0], '/api/instanzen/:id') : pfad}`;
      if (!Object.hasOwn(routen, name)) throw new ApiFehler(404, 'Nicht gefunden.');
      const antwort = await routen[name](req.method === 'GET' ? {} : await leseJson(req), mitId?.[1], new URLSearchParams(suche));
      json(200, antwort);
      // Ports, Proxy oder die Zahl der Instanzen koennen sich geaendert haben.
      if (req.method !== 'GET') konten.firewallBald();
      if (['DELETE /api/instanzen/:id', 'POST /api/instanzen/:id/endgueltig'].includes(name)) konten.raeumeAuf();
    } catch (fehler) {
      if (res.headersSent) return res.destroy();
      if (fehler instanceof ApiFehler) return json(fehler.status, { error: fehler.message });
      console.error(`[Fehler] ${req.method} ${pfad}:`, fehler);
      json(500, { error: 'Unerwarteter Fehler. Einzelheiten stehen im Fenster der Verwaltung.' });
    }
  };
}

// Was hinter # steht, schickt der Browser nicht mit und die Seite entfernt es sofort.
const seiteMit = (adresse, code) => (code ? `${adresse}/#zugang=${code}` : adresse);
function oeffneBrowser(adresse) {
  const [befehl, ...rest] = process.platform === 'win32' ? ['cmd', '/c', 'start', '', adresse] : process.platform === 'darwin' ? ['open', adresse] : ['xdg-open', adresse];
  if (befehl === 'xdg-open' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return;
  spawn(befehl, rest, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

// Nur Windows. Laeuft die Verwaltung schon ueber die Aufgabe, uebergibt diese "--autostart".
function neuerAutostart({ wurzel, argumente, system = process.platform }) {
  let stand = system !== 'win32' ? null : argumente.includes('--autostart') ? 'an' : 'aus';
  const pruefe = () => execFile('schtasks', ['/query', '/tn', 'Family App Verwaltung'], { windowsHide: true }, (fehler) => { stand = fehler ? 'aus' : 'an'; });
  if (stand === 'aus') { pruefe(); setInterval(pruefe, 15000).unref(); }
  return {
    stand: () => stand,
    richteEin() {
      if (stand !== 'aus') throw new ApiFehler(409, 'Hier gibt es nichts einzurichten.');
      spawn('cmd', ['/c', 'start', '', path.join(wurzel, 'verwaltung-autostart-einrichten-windows.cmd')], { cwd: wurzel, stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    },
  };
}

async function verwaltung(argumente) {
  const { version } = JSON.parse(fs.readFileSync(path.join(WURZEL, 'package.json'), 'utf8'));
  const ordner = process.env.FAMILY_INSTANZEN || path.join(WURZEL, 'instanzen');
  const wurzel = process.env.FAMILY_WURZEL || WURZEL;
  // Die Schluessel liegen beim Traeger, nur im Arbeitsspeicher.
  let schluessel = {};
  if (process.send) await new Promise((ok) => process.once('message', (m) => { schluessel = m?.alle || {}; ok(); }));
  const tresor = { lies: (id) => schluessel[id] ?? null, merke(id, wert) { schluessel[id] = wert; process.send?.({ schluessel: { id, wert } }); } };
  // Erst den Port belegen, dann das Verzeichnis anfassen: Ein zweiter Start darf dem ersten nichts ueberschreiben.
  const port = portAus(ordner);
  let bedient = (req, res) => { res.writeHead(503); res.end(); };
  let amEnde = false;
  const adresse = `http://127.0.0.1:${port}`;
  const oeffnen = argumente.includes('--oeffnen');
  const server = http.createServer((req, res) => bedient(req, res));
  const belegt = await new Promise((ok, nein) => {
    server.once('error', (fehler) => (['EADDRINUSE', 'EACCES'].includes(fehler.code) ? ok(fehler.code) : nein(fehler)));
    server.listen(port, '127.0.0.1', () => ok(false));
  });
  if (belegt) {
    const da = await fetch(`${adresse}/api/instanzen`, { signal: AbortSignal.timeout(3000) }).then((r) => r.headers.get('x-dienst') === KENNUNG, () => false);
    // EACCES meldet Windows, wenn es den Port reserviert hat oder ein anderes Programm ihn allein beansprucht.
    if (!da) {
      const datei = path.join(ordner, 'verwaltung.json');
      if (!fs.existsSync(datei)) { fs.mkdirSync(ordner, { recursive: true }); fs.writeFileSync(datei, `${JSON.stringify({ port, instanzen: [] }, null, 2)}\n`); }
      throw anzeigeFehler(`Port ${port} ist ${belegt === 'EACCES' ? 'von Windows gesperrt oder vergeben' : 'belegt'}. Bitte in ${datei} hinter "port" einen anderen eintragen, zum Beispiel 9080, und noch einmal starten.`);
    }
    console.log(`\nDie Verwaltung laeuft schon: ${adresse}`);
    if (oeffnen) {
      // Eine aeltere Verwaltung kennt den Zugang noch nicht, dann geht es ohne.
      const code = await fetch(`${adresse}/api/zugang/code`, { method: 'POST', headers: { origin: adresse, 'content-type': 'application/json', 'x-zugang': liesZugang(ordner) || '-' }, body: '{}', signal: AbortSignal.timeout(3000) }).then((r) => r.json(), () => ({})).then((j) => j.code);
      if (!code) console.log(`Fragt die Seite nach dem Zugangsschluessel, steht er in ${zugangDatei(ordner)}`);
      oeffneBrowser(seiteMit(adresse, code));
      await new Promise((ok) => setTimeout(ok, 500)); // sonst endet das Fenster vor dem Browser
    }
    process.exit(0);
  }
  const zugang = neuerZugang({ ordner });
  const instanzen = neueInstanzen({ ordner, eigenes: process.env.FAMILY_HOME || wurzel, wurzel, tresor });
  // Eigene Konten, Firewall und NAS gibt es hier nur unter Windows. Der Ersatz spielt den Helfer in Tests nach.
  const ersatz = process.platform !== 'win32' && process.env.FAMILY_HELFER_ERSATZ ? process.env.FAMILY_HELFER_ERSATZ : null;
  const windows = process.platform === 'win32' || Boolean(ersatz);
  const helfer = neuerHelfer({ ordner: windows ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'FamilyAppHelfer') : null, ersatz });
  const konten = neueKonten({ helfer, instanzen });
  const nas = neuesNas({ helfer, statusDatei: instanzen.nasStatus, hatBackup: instanzen.hatBackup });
  const suche = neueUpdatesuche({ ordner, neueste: instanzen.neueste, vergleiche: instanzen.vergleiche, bereite: instanzen.bereite });
  bedient = neueVerwaltung({ windows, helferSkript: fs.existsSync(path.join(wurzel, 'helfer-einrichten-windows.cmd')), helfer, konten, nas, suche, zugang, instanzen, port, version, beende: (code) => ende(code), autostart: neuerAutostart({ wurzel, argumente }) });
  const leitung = neueLeitung({ geheimVon: instanzen.geheimVon, beiVerbunden: instanzen.verbinde });
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  server.on('upgrade', (req, socket, kopf) => (hosts.includes(req.headers.host) ? leitung.hoch(req, socket, kopf) : socket.destroy()));
  instanzen.starteAlle();
  instanzen.dienstLaeuft();
  instanzen.raeumeAuf();
  konten.firewallBald();
  suche.starte();
  setInterval(() => konten.raeumeAuf(), 24 * 3600 * 1000).unref();
  setInterval(() => { try { instanzen.raeumeAuf(); } catch (fehler) { console.error(`[Aufraeumen] ${fehler.message}`); } }, 3600 * 1000).unref();
  process.send?.({ bereit: true });
  console.log(`\nFamily App Verwaltung ${version} laeuft.\n  Nur an diesem Rechner: ${adresse}\n  Zugangsschluessel fuer den Browser: ${zugangDatei(ordner)}\n\nZum Beenden Strg+C druecken. Dabei werden auch alle Instanzen beendet.\n`);
  if (oeffnen) oeffneBrowser(seiteMit(adresse, zugang.neuerCode()));
  function ende(code) {
    if (amEnde) return;
    amEnde = true;
    server.close();
    server.closeAllConnections();
    instanzen.beendeAlle().then(() => process.exit(code));
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => ende(0));
  process.on('message', (m) => { if (m === 'beenden') ende(0); });
  // Verschwindet der Traeger, enden Verwaltung und Instanzen mit.
  process.on('disconnect', () => ende(0));
}

module.exports = { verwaltung };
