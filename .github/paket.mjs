// Baut paket/update-VERSION.zip samt Pruefsumme. Dasselbe Paket dient zum Einrichten und zum Aktualisieren ueber die Verwaltung.
// Aufruf nach "npm ci --omit=dev": node .github/paket.mjs VERSION. Braucht das Programm zip, damit die Startskripte ausfuehrbar bleiben.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WURZEL = path.join(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(WURZEL, 'package.json'), 'utf8'));
if (process.argv[2] && process.argv[2] !== version) throw new Error(`Der Tag nennt ${process.argv[2]}, package.json ${version}`);

const einzeln = ['package.json', 'package-lock.json', 'README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE'];
const oben = fs.readdirSync(WURZEL).filter((n) => /\.(cmd|sh|command)$/.test(n) || einzeln.includes(n));
const name = `update-${version}.zip`;
fs.rmSync(path.join(WURZEL, 'paket'), { recursive: true, force: true });
fs.mkdirSync(path.join(WURZEL, 'paket'));
execFileSync('zip', ['-qrX', `paket/${name}`, ...oben, 'server', 'public', 'verwaltung', 'werkzeuge', 'docs', 'node_modules', '-x', 'node_modules/.bin/*', 'node_modules/.package-lock.json'], { cwd: WURZEL, stdio: 'inherit' });
const zip = fs.readFileSync(path.join(WURZEL, 'paket', name));
const summe = crypto.createHash('sha256').update(zip).digest('hex');
fs.writeFileSync(path.join(WURZEL, 'paket', `${name}.sha256`), `${summe}  ${name}\n`);
console.log(`${name}: ${(zip.length / 1e6).toFixed(1)} MB, ${summe}`);
