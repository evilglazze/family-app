'use strict';
// Startet alle Tests zweimal: gewoehnlich und mit TRESOR=1 auf verschluesselten Instanzen.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const IMMER = ['api', 'todos', 'termine', 'geburtstage', 'anhaenge', 'stundenplan', 'backup', 'einspielen', 'aufraeumen', 'pinnwand', 'infos', 'import', 'suche', 'packlisten', 'safe', 'passkeys', 'rechte', 'anmeldung', 'schutz', 'einrichten', 'export'];
const NUR_EINMAL = ['bausteine', 'nas', 'wetter', 'hilfe', 'tresor', 'verwaltung', 'updatesuche', 'laeufer'];
const lauf = (namen, mehr) => spawnSync(process.execPath, ['--test', ...namen.map((n) => path.join(__dirname, `${n}.test.js`))], { stdio: 'inherit', env: { ...process.env, ...mehr } }).status;
console.log('Gewoehnliche Instanz');
const eins = lauf([...IMMER, ...NUR_EINMAL], { TRESOR: '' });
console.log('Verschluesselte Instanz');
process.exit(lauf(IMMER, { TRESOR: '1' }) || eins || 0);
