'use strict';
// Versionen des Programms unter instanzen/programme/VERSION. So kann eine Instanz schon mit der neuen Version laufen,
// waehrend die anderen noch warten, und es gibt einen Weg zurueck.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { schutzArgumente, abVersion } = require('./schutz.js');
const zlib = require('node:zlib');
const { ApiFehler } = require('./pruefe.js');

const TEILE = ['server', 'public', 'verwaltung', 'werkzeuge', 'node_modules', 'package.json'];
const VERSION = /^\d+\.\d+\.\d+$/;
const PROBE_MS = 20000;
const vergleiche = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
const versionIn = (ordner) => JSON.parse(fs.readFileSync(path.join(ordner, 'package.json'), 'utf8')).version;

// Liest ein ZIP und liefert [Name, Inhalt]. Prueft Pruefsummen und laesst keine Pfade nach draussen zu.
function liesZip(datei) {
  const b = fs.readFileSync(datei);
  const kaputt = () => new ApiFehler(422, 'Diese Datei lässt sich nicht lesen.');
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw kaputt();
  const liste = [];
  try {
    let p = b.readUInt32LE(e + 16);
    for (let n = b.readUInt16LE(e + 10); n > 0; n--) {
      if (b.readUInt32LE(p) !== 0x02014b50) throw kaputt();
      const [art, crc, gepackt, gross, l, x, k, ort] = [b.readUInt16LE(p + 10), b.readUInt32LE(p + 16), b.readUInt32LE(p + 20), b.readUInt32LE(p + 24), b.readUInt16LE(p + 28), b.readUInt16LE(p + 30), b.readUInt16LE(p + 32), b.readUInt32LE(p + 42)];
      const name = b.toString('utf8', p + 46, p + 46 + l);
      p += 46 + l + x + k;
      if (name.endsWith('/')) continue;
      if (/^[/\\]|\\|:|\0/.test(name) || name.split('/').some((t) => t === '..' || t === '.' || !t)) throw kaputt();
      const ab = ort + 30 + b.readUInt16LE(ort + 26) + b.readUInt16LE(ort + 28);
      const roh = b.subarray(ab, ab + gepackt);
      const inhalt = art === 0 ? roh : art === 8 ? zlib.inflateRawSync(roh, { maxOutputLength: Math.max(gross, 1) }) : null;
      if (!inhalt || inhalt.length !== gross || zlib.crc32(inhalt) !== crc) throw kaputt();
      liste.push([name, inhalt]);
    }
  } catch (fehler) { throw fehler instanceof ApiFehler ? fehler : kaputt(); }
  return liste;
}

// Startet die Version mit leerem Datenordner auf einem freien Port. Erst wenn sie antwortet, wird sie angeboten.
async function probelauf(programm) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'family-probe-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ port: 1, host: '127.0.0.1', encrypted: true }));
  const frei = await new Promise((ok) => { const s = require('node:net').createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
  const kind = spawn(process.execPath, [...schutzArgumente(programm, home), path.join(programm, 'server', 'start.js'), '--direkt'], { env: { ...process.env, FAMILY_HOME: home, PORT: String(frei), FAMILY_CODE: '00000000', FERIEN_URL: '', WETTER_URL: '' }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let text = '';
  let zu = false;
  const ende = new Promise((ok) => kind.on('close', () => { zu = true; ok(); }));
  kind.on('error', () => {});
  kind.stderr.on('data', (d) => { text += d; });
  try {
    for (const bis = Date.now() + PROBE_MS; Date.now() < bis && !zu;) {
      const ok = await fetch(`http://127.0.0.1:${frei}/api/state`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok && r.json(), () => null);
      if (ok?.setup === true) return true;
      await new Promise((w) => setTimeout(w, 200));
    }
    if (text) console.error(`[Probelauf] ${text.trim()}`);
    return false;
  } finally {
    if (!zu) kind.kill();
    await ende;
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
}

// Wie im Betrieb: auf den eigenen Ordner beschraenkt.
async function pruefeStart(programm, version) {
  if (!abVersion(version) || !await probelauf(programm)) throw new ApiFehler(422, 'Diese Version startet hier nicht. Es wurde nichts geändert.');
}

function neueProgramme({ ordner, wurzel }) {
  const programme = path.join(ordner, 'programme');
  const updates = path.join(ordner, 'updates');
  for (const o of [programme, updates]) fs.mkdirSync(o, { recursive: true });
  const ort = (v) => path.join(programme, v);
  const kopiere = (von, nach) => { for (const t of TEILE) if (fs.existsSync(path.join(von, t))) fs.cpSync(path.join(von, t), path.join(nach, t), { recursive: true }); };
  const lege = (v, fuelle) => {
    const neu = `${ort(v)}.neu`;
    fs.rmSync(neu, { recursive: true, force: true });
    fs.mkdirSync(neu);
    fuelle(neu);
    return neu;
  };
  const liste = () => fs.readdirSync(programme).filter((v) => VERSION.test(v)).sort(vergleiche);
  // Was im App-Ordner liegt, ist die erste Version. Wird dort von Hand aktualisiert, kommt sie beim naechsten Start dazu.
  const eigene = versionIn(wurzel);
  if (!fs.existsSync(ort(eigene))) fs.renameSync(lege(eigene, (neu) => kopiere(wurzel, neu)), ort(eigene));

  return {
    ort, liste, eigene, vergleiche, neueste: () => liste().at(-1),
    // Update-Dateien im Ordner updates, die neuer sind als alles Vorhandene
    dateien() {
      const gefunden = [];
      for (const d of fs.readdirSync(updates).filter((n) => /^[\w.-]+\.zip$/i.test(n))) {
        const m = /(\d+\.\d+\.\d+)\.zip$/i.exec(d);
        if (m && vergleiche(m[1], liste().at(-1)) > 0) gefunden.push({ file: d, version: m[1] });
      }
      return gefunden.sort((a, b) => vergleiche(a.version, b.version));
    },
    async bereite(datei) {
      const eintrag = this.dateien().find((d) => d.file === datei);
      if (!eintrag) throw new ApiFehler(404, 'Diese Update-Datei gibt es nicht mehr.');
      const inhalt = liesZip(path.join(updates, datei)).filter(([n]) => TEILE.includes(n.split('/')[0]));
      const paket = inhalt.find(([n]) => n === 'package.json');
      let v = null;
      try { v = JSON.parse(paket[1]).version; } catch { /* unten */ }
      if (v !== eintrag.version || !inhalt.some(([n]) => n === 'server/start.js')) throw new ApiFehler(422, 'Das ist kein Update der Family App.');
      const basis = ort(liste().at(-1));
      const neu = lege(v, (o) => { kopiere(basis, o); for (const [n, x] of inhalt) { fs.mkdirSync(path.dirname(path.join(o, n)), { recursive: true }); fs.writeFileSync(path.join(o, n), x); } });
      try { await pruefeStart(neu, v); } catch (fehler) { fs.rmSync(neu, { recursive: true, force: true, maxRetries: 5 }); throw fehler; }
      fs.renameSync(neu, ort(v));
      return v;
    },
    // Behalten wird, was jemand benutzt oder fuer den Rueckweg braucht, und immer die neueste.
    raeumeAuf(gebraucht) { for (const v of liste().slice(0, -1)) if (!gebraucht.has(v) && v !== eigene) fs.rmSync(ort(v), { recursive: true, force: true, maxRetries: 5 }); },
  };
}

module.exports = { neueProgramme, liesZip, versionIn };
