'use strict';
// Betreut eine Instanz: startet die App als Unterprozess, nach einem Absturz neu, schreibt Protokoll und Status
// und nimmt Befehle ueber die Datei steuerung/befehl.txt an (stopp, start, neustart).
const { fork } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { schutzArgumente, istGesperrt } = require('./schutz.js');

const PORT_BELEGT = 3;
const PROTOKOLL_MAX = 1024 * 1024;

// "beiStatus" bekommt jeden Wechsel. "beiBelegt" gilt nur, wenn die App noch nie lief, sonst wird weiter versucht.
// "schutz" sagt, ob die App auf ihren Ordner beschraenkt startet. Klappt das nicht, startet sie gar nicht. Ein Text nennt, was dagegen spricht.
// "programm" liefert den Programmordner, aus dem die App gestartet wird. "tresor" bewahrt den Schluessel ausserhalb auf.
function neuerBetreuer({ home, env = process.env, laut = false, beiStatus = () => {}, beiBelegt = null, programm = () => path.join(__dirname, '..'), tresor = null, schutz = () => false, beiNachricht = () => {} }) {
  const steuerung = path.join(home, 'steuerung');
  const befehlDatei = path.join(steuerung, 'befehl.txt');
  const protokoll = path.join(home, 'protokoll', 'app.log');
  fs.mkdirSync(steuerung, { recursive: true });
  fs.mkdirSync(path.dirname(protokoll), { recursive: true });

  function schreibe(text) {
    try {
      if (fs.existsSync(protokoll) && fs.statSync(protokoll).size > PROTOKOLL_MAX) fs.renameSync(protokoll, `${protokoll}.alt`);
      const zeit = new Date().toISOString();
      fs.appendFileSync(protokoll, String(text).split(/\r?\n/).filter((z) => z.trim()).map((z) => `${zeit} ${z}\n`).join(''));
    } catch { /* Ein volles oder gesperrtes Protokoll darf die App nicht anhalten. */ }
  }
  function sage(text) { if (laut) console.log(text); schreibe(text); }
  let letzter = { zustand: 'gestoppt' };
  function status(zustand, mehr = {}) {
    letzter = { zustand, ...mehr };
    try {
      fs.writeFileSync(path.join(steuerung, 'status.json'), `${JSON.stringify({ zustand, zeit: new Date().toISOString(), ...mehr }, null, 2)}\n`);
    } catch (fehler) { schreibe(`Status nicht schreibbar: ${fehler.message}`); }
    beiStatus(letzter);
  }

  let kind = null;
  const wartende = new Set();
  // Nur verschluesselte Instanzen: im Arbeitsspeicher, nie auf der Platte oder im Protokoll.
  let schluessel = tresor?.lies() ?? null;
  let soll = 'laeuft';
  let jeGelaufen = false;
  let pause = 1000;
  let uhr;
  let amEnde = null;

  function starte() {
    clearTimeout(uhr);
    if (kind) return;
    let seit = null;
    let letzterFehler = '';
    let verweigert = false;
    const geschuetzt = schutz();
    if (typeof geschuetzt === 'string') { status('fehler', { fehler: geschuetzt }); return sage('[Schutz] Diese Version laesst sich nicht auf den eigenen Ordner beschraenken und startet deshalb nicht.'); }
    const k = fork(path.join(programm(), 'server', 'start.js'), ['--direkt'], { silent: true, env: typeof env === 'function' ? env() : env, execArgv: geschuetzt ? schutzArgumente(programm(), home) : [] });
    kind = k;
    k.stdout.on('data', (d) => { if (laut) process.stdout.write(d); schreibe(d); });
    k.stderr.on('data', (d) => { if (laut) process.stderr.write(d); schreibe(d); letzterFehler = String(d).trim().slice(0, 1000); if (istGesperrt(String(d))) verweigert = true; });
    k.on('error', (fehler) => schreibe(`[Waechter] ${fehler.message}`));
    if (schluessel) k.send({ schluessel }, () => {});
    k.on('message', (m) => {
      for (const w of wartende) w(m);
      beiNachricht(m);
      if (m?.schluessel) { schluessel = m.schluessel; tresor?.merke(schluessel); }
      if (m?.laeuft) {
        jeGelaufen = true;
        seit ??= Date.now();
        status('laeuft', { version: m.laeuft, pid: k.pid, beschraenkt: m.beschraenkt === true, ...('gesperrt' in m && { gesperrt: m.gesperrt, eingerichtet: m.eingerichtet, ...(m.gesperrt && m.sperre && { sperre: m.sperre }), ...(m.oeffnenFehlt && { oeffnenFehlt: true }) }) });
      }
    });
    // "close" statt "exit", damit die letzte Fehlermeldung sicher angekommen ist.
    k.on('close', (code) => {
      kind = null;
      if (soll === 'ende') return beendet();
      if (soll === 'gestoppt') { status('gestoppt'); return sage('App ist gestoppt.'); }
      if (soll === 'neustart') { soll = 'laeuft'; return starte(); }
      if (geschuetzt && !seit && verweigert) {
        letzterFehler = 'Die Beschränkung auf den eigenen Ordner klappt hier nicht, ohne sie startet die App nicht. Wurde Node.js gerade aktualisiert, installiere die vorige Version wieder.';
        sage('[Schutz] Die Beschraenkung auf den eigenen Ordner klappt hier nicht. Ohne sie startet die App nicht.');
      }
      if (code === PORT_BELEGT && !jeGelaufen && beiBelegt) return beiBelegt();
      if (seit && Date.now() - seit > 60000) pause = 1000;
      status('fehler', { fehler: letzterFehler || `Beendet mit Code ${code}` });
      sage(`App wurde unerwartet beendet (Code ${code}). Neuer Versuch in ${pause / 1000} s.`);
      uhr = setTimeout(starte, pause);
      pause = Math.min(pause * 2, 60000);
    });
  }

  function halteAn(danach) {
    soll = danach;
    clearTimeout(uhr);
    if (!kind) {
      if (danach === 'ende') return beendet();
      if (danach === 'neustart') { soll = 'laeuft'; return starte(); }
      status('gestoppt');
      return sage('App ist gestoppt.');
    }
    const k = kind;
    if (k.connected) k.send('beenden', () => {});
    setTimeout(() => k.kill('SIGKILL'), 10000).unref();
  }

  function beendet() {
    clearInterval(takt);
    status('beendet');
    amEnde?.();
  }

  const befehle = {
    stopp: () => halteAn('gestoppt'),
    start: () => { soll = 'laeuft'; pause = 1000; starte(); },
    neustart: () => { pause = 1000; halteAn('neustart'); },
  };
  // Waehrend die App gerade anhaelt, bleibt ein neuer Befehl liegen.
  const wartet = () => Boolean(kind) && soll !== 'laeuft';
  const takt = setInterval(() => {
    if (wartet()) return;
    let text;
    try { text = fs.readFileSync(befehlDatei, 'utf8').replace(/^\uFEFF/, '').trim().toLowerCase(); } catch { return; }
    if (!text) return;
    try { fs.unlinkSync(befehlDatei); } catch (fehler) { return schreibe(`Befehl nicht loeschbar: ${fehler.message}`); }
    if (!Object.hasOwn(befehle, text)) return sage(`Unbekannter Befehl: ${text.slice(0, 40)}`);
    befehl(text);
  }, 1000);
  function befehl(text) { sage(`Befehl: ${text}`); befehle[text](); }

  return {
    starte() { soll = 'laeuft'; starte(); }, befehl, wartet,
    // Haelt an und wartet, bis der Unterprozess wirklich weg ist und seine Dateien frei sind.
    async halteFest() {
      if (soll !== 'gestoppt' || kind) befehl('stopp');
      for (let i = 0; i < 150 && kind; i++) await new Promise((ok) => setTimeout(ok, 100));
      if (kind) throw new Error('Die App haelt nicht an.');
    },
    status: () => letzter,
    // Schickt der laufenden App etwas. "antwort" waehlt die Nachricht aus, auf die gewartet wird, nach "ms" kommt null.
    sende(m) { if (kind?.connected) kind.send(m, () => {}); },
    warteAuf: (antwort, ms) => new Promise((ok) => {
      const fertig = (m) => { clearTimeout(zeit); wartende.delete(pruefe); ok(m); };
      const pruefe = (m) => { if (antwort(m)) fertig(m); };
      const zeit = setTimeout(() => fertig(null), ms);
      wartende.add(pruefe);
    }),
    hatSchluessel: () => Boolean(schluessel),
    beende: () => new Promise((ok) => { amEnde = ok; halteAn('ende'); }),
  };
}

module.exports = { neuerBetreuer, PORT_BELEGT };
