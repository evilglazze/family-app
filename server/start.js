'use strict';
// Gemeinsamer Einstieg aller Startskripte. Bewusst in altem JavaScript gehalten,
// damit auch eine zu alte Node-Version noch eine verstaendliche Meldung ausgibt.
var teile = process.versions.node.split('.').map(Number);
if (teile[0] < 22 || (teile[0] === 22 && teile[1] < 13)) {
  console.error('\n[FEHLER] Node.js ' + process.versions.node + ' ist zu alt. Benoetigt wird 22.13 oder neuer (https://nodejs.org).');
  process.exit(1);
}

// Node 22 meldet das eingebaute SQLite als "experimentell". Nur diese eine Meldung ausblenden.
var original = process.emitWarning;
process.emitWarning = function (warnung) {
  if (String(warnung && warnung.message || warnung).indexOf('SQLite') !== -1) return;
  return original.apply(process, arguments);
};

// Ohne Angabe laeuft der Waechter, er startet die App als Unterprozess mit --direkt.
var argumente = process.argv.slice(2);
// Liegen alle Instanzen in der Verwaltung, fragen Wiederherstellen und Passwort-Notfall zuerst, um welche es geht.
var mitAuswahl = argumente[0] === '--passwort' || argumente[0] === '--wiederherstellen';
var start = mitAuswahl ? require('./auswahl.js').mitInstanz(argumente)
  : argumente[0] === '--direkt'
  ? require('./main.js').main(argumente)
  : argumente[0] === '--verwaltung' ? require('./traeger.js').traeger(argumente)
  : argumente[0] === '--laeufer' ? require('./laeufer.js').laeufer(argumente)
  : argumente[0] === '--dienst' ? require('./verwaltung.js').verwaltung(argumente)
  : require('./waechter.js').waechter();
start.catch(function (fehler) {
  console.error('\n[FEHLER] ' + (fehler.anzeige || fehler.stack || fehler));
  process.exit(fehler.exitCode || 1);
});
