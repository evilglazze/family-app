'use strict';
// Beschraenkt eine Instanz mit dem Rechtemodell von Node.js auf ihren eigenen Ordner. Sie liest zusaetzlich nur das Programm
// und startet nichts anderes. Kein Ersatz fuer getrennte Benutzerkonten: Netz, process.kill und fremde SQLite-Dateien bleiben offen.
const fs = require('node:fs');
const path = require('node:path');

const AB_VERSION = '0.43.0'; // aeltere bringen den Selbsttest nicht mit
const TEILE = ['server', 'public', 'node_modules', 'package.json'];

const abVersion = (v) => { const [a, b] = [v, AB_VERSION].map((x) => String(x).split('.').map(Number)); return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0; };
// Windows kennt fuer denselben Ordner einen kurzen und einen langen Namen, macOS Verweise. Erlaubt sind beide Schreibweisen.
const wege = (p) => { try { return [...new Set([p, fs.realpathSync.native(p)])]; } catch { return [p]; } };

function schutzArgumente(programm, home) {
  const eigene = wege(path.resolve(home));
  return ['--permission', '--disable-warning=ExperimentalWarning',
    // Ab Node.js 25 sperrt das Rechtemodell auch das Netz. Aeltere kennen den Schalter nicht.
    ...(process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net'] : []),
    ...[...TEILE.flatMap((t) => wege(path.join(path.resolve(programm), t))), ...eigene].map((p) => `--allow-fs-read=${p}`),
    ...eigene.map((p) => `--allow-fs-write=${p}`)];
}
const istGesperrt = (text) => /ERR_ACCESS_DENIED|Access to this API has been restricted/.test(text);

// Gleich beim Start alles einmal tun, was die App mit Dateien macht. Sonst fiele eine Luecke erst nachts beim Backup auf.
function selbsttest(home) {
  if (!process.permission) return;
  const { schreibeSicher } = require('./tresor.js');
  const o = path.join(home, '.schutztest');
  try {
    fs.rmSync(o, { recursive: true, force: true });
    fs.mkdirSync(path.join(o, 'a', 'b'), { recursive: true });
    const [x, y] = [path.join(o, 'a', 'x'), path.join(o, 'a', 'b', 'y')];
    fs.writeFileSync(x, 'x');
    fs.appendFileSync(x, 'y');
    fs.copyFileSync(x, y);
    fs.renameSync(y, `${y}.neu`);
    schreibeSicher(path.join(o, 'z'), 'z'); // wie die verschluesselten Dateien
    fs.truncateSync(path.join(o, 'z'), 0);
    if (fs.readdirSync(path.join(o, 'a')).length !== 2 || fs.readFileSync(`${y}.neu`, 'utf8') !== 'xy' || fs.statSync(x).size !== 2) throw new Error('Selbsttest des Zugriffsschutzes passt nicht');
    fs.unlinkSync(x);
    fs.accessSync(path.join(__dirname, '..', 'public', 'index.html'));
  } finally { fs.rmSync(o, { recursive: true, force: true }); }
}

module.exports = { schutzArgumente, selbsttest, istGesperrt, abVersion };
