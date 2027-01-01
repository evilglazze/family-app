'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { ladeConfig, anzeigeFehler, pruefeProxy } = require('./config.js');
const { oeffneDb, migriere } = require('./db.js');
const { hashPasswort, neueSperre } = require('./auth.js');
const { PORT_BELEGT } = require('./waechter.js');
const { neuerPush } = require('./push.js');
const { neueErinnerungen } = require('./erinnerung.js');
const { neueAnhaenge } = require('./anhaenge.js');
const { neuePinnwand } = require('./pinnwand.js');
const { neuesBackup } = require('./backup.js');
const { neueFerien } = require('./ferien.js');
const { neuesWetter, holeAusNetz } = require('./wetter.js');
const { neueWarnungen } = require('./warnungen.js');
const { neuesLive } = require('./live.js');
const { neueApp, neueAuslieferung } = require('./app.js');
const { oeffneTresor, orte } = require('./tresor.js');
const { selbsttest } = require('./schutz.js');
const { neuesSchloss } = require('./schloss.js');
const { darfHerein } = require('./herkunft.js');
const { neuerVorrat, neuerNotversand } = require('./vorrat.js');

async function passwortZuruecksetzen(db, benutzer) {
  const name = String(benutzer || '').trim().toLowerCase();
  const person = db.prepare('SELECT id, name FROM members WHERE username = ?').get(name);
  if (!person) throw anzeigeFehler(`Benutzername "${name}" gibt es nicht.`);
  const passwort = crypto.randomBytes(9).toString('base64url');
  const hash = await hashPasswort(passwort);
  db.transaktion(() => {
    db.prepare('UPDATE members SET password = ? WHERE id = ?').run(hash, person.id);
    db.prepare('DELETE FROM sessions WHERE member_id = ?').run(person.id);
    db.prepare('DELETE FROM passkeys WHERE member_id = ?').run(person.id);
  });
  console.log(`\nNeues Passwort fuer ${person.name}: ${passwort}\nBitte nach dem Anmelden aendern.`);
}

// Alles, was eine geoeffnete Datenbank braucht. "hoch" nimmt die Live-Verbindungen an.
function baueApp({ db, config, setupCode, sperre }) {
  const push = neuerPush(db, config);
  const live = neuesLive({ db, config });
  const ferien = neueFerien({ db, live });
  const wetter = neuesWetter({ db, live, warnungen: neueWarnungen({ db, hole: holeAusNetz }) });
  const anhaenge = neueAnhaenge({ db, home: config.home });
  const pinnwand = neuePinnwand({ db, live, push, anhaenge });
  const backup = neuesBackup({ db, home: config.home, live, push });
  const lauf = neueApp({ db, push, live, config, setupCode, ferien, wetter, anhaenge, pinnwand, backup, sperre });
  const erinnerungen = neueErinnerungen({ db, push });
  const vorrat = db.tresor && neuerVorrat({ db, home: config.home, push, erinnerungen, config });
  let hoch;
  live.anhaengen({ on: (_, f) => { hoch = f; } });
  return {
    db, push, lauf, api: lauf.api, hoch,
    starten() {
      vorrat?.uebernimm();
      for (const t of [erinnerungen, ferien, wetter, anhaenge, pinnwand, backup, vorrat]) t?.starten();
    },
    beenden() { for (const t of [erinnerungen, ferien, anhaenge, pinnwand, backup, live]) t.beenden(); },
    schliesse() { vorrat?.beenden(); db.close(); },
  };
}

// Der Schalter "encrypted" gilt ab dem ersten Start. Spaeter umstellen wuerde Daten im Klartext liegen lassen.
function pruefeSchalter(config) {
  const klar = fs.existsSync(path.join(config.home, 'data', 'family.db'));
  const o = orte(config.home);
  const [stand, schluessel] = [fs.existsSync(o.stand), fs.existsSync(o.schluessel)];
  if (config.encrypted && klar) throw anzeigeFehler('"encrypted" laesst sich nicht nachtraeglich einschalten: In data/ liegt schon eine unverschluesselte Datenbank.');
  if (!config.encrypted && (stand || schluessel)) throw anzeigeFehler('Diese Instanz ist verschluesselt. In config.json muss "encrypted": true stehen.');
  if (stand !== schluessel) throw anzeigeFehler(`In data/ fehlt ${stand ? 'schluessel.json' : 'stand.bin'}. Bitte ein Backup zurueckspielen.`);
  return stand;
}

async function main(argumente) {
  selbsttest(process.env.FAMILY_HOME || path.join(__dirname, '..'));
  const config = await ladeConfig();
  const eingerichtet = pruefeSchalter(config);

  if (argumente[0] === '--passwort') {
    if (config.encrypted) throw anzeigeFehler('Bei einer verschluesselten Instanz geht das nur mit dem Notfallcode, auf der Anmeldeseite der App.');
    const db = oeffneDb(config.home);
    await passwortZuruecksetzen(db, argumente[1]);
    db.close();
    return;
  }

  const { version } = JSON.parse(fs.readFileSync(`${__dirname}/../package.json`, 'utf8'));
  // Von der Verwaltung kommt ein fester Code, damit die Einladung einen Neustart uebersteht.
  const fester = /^\d{8}$/.test(process.env.FAMILY_CODE || '') ? process.env.FAMILY_CODE : null;
  const setupCode = fester || String(crypto.randomInt(0, 1e8)).padStart(8, '0');
  const sperre = neueSperre(); // gilt auch ueber das Aufschliessen hinweg
  let app = null;
  let schloss = null;
  let notversand = null;
  const melde = () => process.send?.({ laeuft: version, beschraenkt: Boolean(process.permission), ...(config.encrypted && { gesperrt: !app, eingerichtet: !app || app.db.tresor.aktiv, ...(!app && notversand && { sperre: notversand.stand() }) }) });
  // Der Waechter behaelt den Schluessel im Arbeitsspeicher, damit ein Update oder Absturz die Familie nicht aussperrt.
  const uebergib = () => process.send?.({ schluessel: app.db.tresor.schluessel.toString('base64') });
  function oeffne(schluessel) {
    let neu;
    try { neu = baueApp({ db: oeffneTresor(config.home, schluessel, crypto.randomUUID(), migriere), config, setupCode, sperre }); } catch (fehler) {
      process.send?.({ laeuft: version, beschraenkt: Boolean(process.permission), gesperrt: true, eingerichtet: true, oeffnenFehlt: true }); // sonst saehe die Verwaltung nur "gesperrt"
      throw fehler;
    }
    app = neu;
    notversand?.beenden();
    notversand = null;
    app.starten();
    uebergib();
    melde();
    console.log('[Tresor] Aufgeschlossen');
    return app;
  }
  if (!config.encrypted) app = baueApp({ db: oeffneDb(config.home), config, setupCode, sperre });
  else if (!eingerichtet) {
    app = baueApp({ db: oeffneTresor(config.home, crypto.randomBytes(32), crypto.randomUUID(), migriere), config, setupCode, sperre });
    let gesagt = false;
    app.db.tresor.beiAenderung(() => { if (!gesagt) { gesagt = true; uebergib(); melde(); } });
  } else {
    schloss = neuesSchloss({ home: config.home, config, oeffne, sperre });
    notversand = neuerNotversand({ home: config.home, beiWecken: () => { if (!app) melde(); } });
  }
  const server = http.createServer(schloss ? neueAuslieferung({ config, api: schloss.api }) : app.lauf);
  const hoch = schloss ? schloss.hoch : app.hoch;
  server.on('upgrade', (req, socket, kopf) => (darfHerein(req, config) ? hoch(req, socket, kopf) : socket.on('error', () => socket.destroy()).end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')));
  // Ein Anhang ueber eine langsame Leitung braucht laenger, der Kopf der Anfrage nicht.
  server.requestTimeout = 5 * 60 * 1000;
  server.headersTimeout = 30000;

  await new Promise((fertig, abbruch) => {
    server.once('error', (fehler) => {
      if (fehler.code === 'EADDRINUSE') {
        abbruch(Object.assign(anzeigeFehler(`Port ${config.port} ist schon belegt. Entweder laeuft die App bereits (Autostart), `
          + `oder ein anderes Programm nutzt ihn. Aendern laesst er sich in ${config.datei}.`), { exitCode: PORT_BELEGT }));
      } else if (fehler.code === 'EACCES') {
        abbruch(anzeigeFehler(`Port ${config.port} darf nicht geoeffnet werden. Bitte einen Port ueber 1024 waehlen.`));
      } else abbruch(fehler);
    });
    server.listen(config.port, config.host, fertig);
  });

  const netz = Object.values(os.networkInterfaces()).flat()
    .filter((n) => n.family === 'IPv4' && !n.internal).map((n) => n.address);
  console.log(`\nFamily App ${version} laeuft.`);
  console.log(`  Auf diesem Rechner: http://localhost:${config.port}`);
  if (config.host === '0.0.0.0') for (const ip of netz) console.log(`  Im Netzwerk:        http://${ip}:${config.port}`);
  console.log(`  Subdomain:          ${config.publicUrl || '(noch nicht eingetragen: publicUrl in config.json)'}`);
  if (!config.publicUrl.startsWith('https://')) console.log('  Benachrichtigungen brauchen eine https-Adresse in publicUrl.');
  if (!app) console.log('  Verschluesselt und noch gesperrt. Das erste angemeldete Geraet schliesst auf.');
  else if (!app.db.prepare('SELECT 1 FROM members LIMIT 1').get()) {
    console.log(fester ? '\n  Noch kein Konto. Der Einrichtungscode steht in der Verwaltung.' : `\n  >>> Einrichtungscode fuer das erste Konto: ${setupCode} <<<`);
  }
  console.log('\nZum Beenden Strg+C druecken.\n');

  // Nach dem Aufschliessen startet "oeffne" sie selbst.
  if (!schloss) app.starten();
  notversand?.starten();

  let amEnde = false;
  const ende = () => {
    if (amEnde) return;
    amEnde = true;
    server.close(() => { app?.schliesse(); process.exit(0); });
    app?.beenden();
    notversand?.beenden();
    server.closeAllConnections();
  };
  process.on('SIGINT', ende);
  process.on('SIGTERM', ende);
  process.on('SIGHUP', ende);
  // Vom Waechter: Unter Windows gibt es kein sanftes SIGTERM, daher als Nachricht.
  // Verschwindet der Waechter, beendet sich auch die App.
  if (process.send) {
    process.on('message', (m) => {
      if (m === 'beenden') return ende();
      if (m?.entsperren) { sperre.leere(); return void process.send?.({ entsperrt: m.entsperren }); }
      if (m?.wecken) return void (async () => { const r = app || !notversand ? { grund: 'offen' } : await notversand.jetztBitten(); process.send?.({ geweckt: m.wecken, ...r }); })().catch((fehler) => console.error(`[Vorrat] ${fehler.message}`));
      if (m && 'proxy' in Object(m)) { config.proxy = pruefeProxy(m.proxy) ?? config.proxy; config.proxyOnly = m.proxyOnly === true; }
      if (m?.schluessel && schloss && !app) try { schloss.schliesseAuf(Buffer.from(m.schluessel, 'base64')); } catch { /* schon gemeldet, bleibt gesperrt */ }
    });
    process.on('disconnect', ende);
    melde();
  }
}

module.exports = { main };
