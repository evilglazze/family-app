'use strict';
// Startet alle Tests zweimal: gewoehnlich und mit TRESOR=1 auf verschluesselten Instanzen.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const IMMER = ['api', 'todos', 'termine', 'geburtstage', 'anhaenge', 'stundenplan', 'backup', 'einspielen', 'aufraeumen', 'pinnwand', 'infos', 'import', 'suche', 'packlisten', 'terminlisten', 'aufgabenlisten', 'safe', 'passkeys', 'rechte', 'anmeldung', 'schutz', 'einrichten', 'export'];
const NUR_EINMAL = ['bausteine', 'nas', 'wetter', 'woche', 'hilfe', 'tresor', 'verwaltung', 'updatesuche', 'laeufer', 'gruss', 'helfer'];
// Eine vergessene Datei liefe sonst nie mit.
const fehlt = fs.readdirSync(__dirname).filter((n) => n.endsWith('.test.js')).map((n) => n.slice(0, -8)).filter((n) => ![...IMMER, ...NUR_EINMAL].includes(n));
if (fehlt.length) { console.error(`In tests/alle.js fehlt: ${fehlt.join(', ')}`); process.exit(1); }
const lauf = (namen, mehr) => spawnSync(process.execPath, ['--test', ...namen.map((n) => path.join(__dirname, `${n}.test.js`))], { stdio: 'inherit', env: { ...process.env, ...mehr } }).status;
console.log('Gewoehnliche Instanz');
const eins = lauf([...IMMER, ...NUR_EINMAL], { TRESOR: '' });
console.log('Verschluesselte Instanz');
process.exit(lauf(IMMER, { TRESOR: '1' }) || eins || 0);
