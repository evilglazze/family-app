'use strict';
// Begruessung auf "Heute" und auf der Familientafel. Rechnet nur mit dem, was die Ansicht ohnehin zeigt.
// Ablauf: Festtage und besondere Tage gehen vor, der erste passende gewinnt. Sonst waehlt der Tag aus den
// Themen, die gerade passen (Wochentag, Wetter, Schule, Termine, Jahreszeit, Allgemeines), eines aus.
// Kein Zufall und kein Merken: Gleicher Tag, gleiche Tageszeit und gleiche Lage ergeben denselben Satz.

// Ostersonntag, dieselbe Formel wie in server/feiertage.js. Der Ostergruss soll auch erscheinen,
// wenn jemand Feiertage ausgeblendet hat.
function ostersonntag(j) {
  const a = j % 19; const b = Math.floor(j / 100); const c = j % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return `${j}-${String(Math.floor(f / 31)).padStart(2, '0')}-${String((f % 31) + 1).padStart(2, '0')}`;
}
const familienName = (name) => (name ? `Familie ${name}` : '');
const aufzaehlung = (namen) => (namen.length < 2 ? namen.join('') : `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)}`);
const tageszeit = (jetzt) => { const s = jetzt.getHours(); return s < 5 || s >= 23 ? 'nacht' : s < 11 ? 'morgen' : s < 14 ? 'mittag' : s < 18 ? 'nachmittag' : 'abend'; };
const ZEITEN = ['morgen', 'mittag', 'nachmittag', 'abend', 'nacht'];
const ANREDEN = { morgen: 'Guten Morgen', mittag: 'Guten Tag', nachmittag: 'Guten Tag', abend: 'Guten Abend', nacht: 'Hallo' };

// Ein Satz gilt fuer beide oder steht als [fuer eine Person, fuer die Familie].
// ---------- Besondere Tage ----------
// [Bedingung, Anrede statt "Guten Morgen" oder null, Saetze]. l ist die Lage aus lageVon().
const BESONDERES = [
  [(l) => l.geburtstag.length > 0, (l, name) => `Alles Gute zum Geburtstag, ${l.wir ? aufzaehlung(l.geburtstag) : name}!`, [['Lass dich heute feiern.', 'Heute wird gefeiert.'], ['Heute dreht sich alles um dich.', 'Kuchen zum Frühstück ist heute erlaubt.']]],
  [(l) => l.andere.length > 0, null, [(l) => `${aufzaehlung(l.andere)} ${l.andere.length > 1 ? 'haben' : 'hat'} heute Geburtstag. Schon gratuliert?`]],
  [(l) => l.ostern === 0 || l.ostern === 1, (l, name) => `Frohe Ostern, ${name}!`, ['Viel Spaß beim Eiersuchen.', ['Hoffentlich findest du alle Eier.', 'Hoffentlich findet ihr alle Eier.']]],
  [(l) => l.md === '12-24', (l, name) => `Frohe Weihnachten, ${name}!`, [['Genieß die Zeit mit deinen Lieben.', 'Genießt die Zeit miteinander.'], ['Einen schönen Heiligabend dir!', 'Einen schönen Heiligabend euch allen!']]],
  [(l) => l.md === '12-25' || l.md === '12-26', (l, name) => `Frohe Weihnachten, ${name}!`, [['Genieß die Zeit mit deinen Lieben.', 'Genießt die Zeit miteinander.'], ['Heute darf es gemütlich sein.', 'Heute darf es gemütlich sein.']]],
  [(l) => l.md === '12-31', null, [['Komm gut rüber!', 'Kommt gut rüber!'], 'Der letzte Tag des Jahres. Was für ein Jahr!']],
  [(l) => l.md === '01-01', (l, name) => `Frohes neues Jahr, ${name}!`, [['Auf ein gutes Jahr für dich.', 'Auf ein gutes Jahr für euch alle.'], 'Alles auf Anfang.']],
  [(l) => l.md === '12-06', null, ['Schon in die Stiefel geschaut?', ['Warst du auch brav?', 'Wart ihr auch alle brav?']]],
  [(l) => l.advent > 0, null, [['Einen schönen {advent}. Advent dir!', 'Einen schönen {advent}. Advent euch allen!'], 'Heute brennt Kerze Nummer {advent}.']],
  [(l) => l.md === '02-14', null, ['Heute ist Valentinstag. Ein liebes Wort kostet nichts.', 'Ein guter Tag, um jemandem eine Freude zu machen.']],
  [(l) => l.ostern === -52 || l.ostern === -48 || l.ostern === -47, null, ['Die Jecken sind los!', ['Schon verkleidet?', 'Seid ihr schon verkleidet?']]],
  [(l) => l.md === '04-01', null, [['Glaub heute nicht alles.', 'Glaubt heute nicht alles.'], 'Vorsicht, heute wird geflunkert.']],
  [(l) => l.muttertag, null, ['Heute ist Muttertag.', ['Schon an Mama gedacht?', 'Schon an Mama gedacht?']]],
  [(l) => l.ostern === 39, null, ['Heute ist Vatertag.', 'Schon an Papa gedacht?']],
  [(l) => l.md === '10-31', null, ['Süßes oder Saures?', 'Heute Abend könnte es spuken.']],
  [(l) => l.md === '11-11', null, ['Ist die Laterne schon startklar?', 'Heute zieht Sankt Martin durch die Straßen.']],
  [(l) => l.umstellung === 'vor', null, ['Die Uhr ist vorgestellt, abends bleibt es länger hell.', 'Heute Nacht fehlte eine Stunde. Kaffee hilft.']],
  [(l) => l.umstellung === 'zurueck', null, ['Eine Stunde geschenkt! Die Uhr ist zurückgestellt.', 'Heute gab es eine Stunde Schlaf extra.']],
  [(l) => l.letzterSchultag && l.zeit !== 'morgen', null, [['Geschafft! Jetzt sind Ferien.', 'Geschafft! Jetzt sind Ferien.'], ['Schulranzen in die Ecke, du hast Ferien!', 'Schulranzen in die Ecke, es sind Ferien!']]],
  [(l) => l.letzterSchultag, null, ['Heute noch, dann sind Ferien!', 'Letzter Schultag. Endspurt!']],
  [(l) => l.schuleWieder && ['nachmittag', 'abend'].includes(l.zeit), null, [['Morgen beginnt die Schule wieder. Alles gepackt?', 'Morgen beginnt die Schule wieder. Ist alles gepackt?'], 'Die Ferien gehen zu Ende. Heute lieber früh ins Bett.']],
  [(l) => l.ersterFerientag, null, ['Erster Ferientag. Ausschlafen!', ['Ferien! Was hast du vor?', 'Ferien! Was habt ihr vor?']]],
  [(l) => l.feiertag, null, [(l) => `Heute ist ${l.feiertag}.`, ['Heute ist Feiertag. Mach es dir schön.', 'Heute ist Feiertag. Macht es euch schön.']]],
];

// ---------- Alltag ----------
// Thema: [Bedingung, Saetze]. Je Thema zaehlt der erste passende Eintrag.
const am = (tag, ...zeiten) => (l) => l.wochentag === tag && zeiten.includes(l.zeit);
const THEMEN = {
  woche: [
    [am(1, 'morgen'), ['Neue Woche, neues Glück.', ['Komm gut in die Woche.', 'Kommt gut in die Woche.'], 'Montag. Erst mal Kaffee oder Kakao.', ['Auf eine gute Woche für dich!', 'Auf eine gute Woche für euch!']]],
    [am(1, 'nachmittag', 'abend'), ['Der Montag ist fast geschafft.', 'Der Anfang der Woche ist gemacht.']],
    [am(3, 'morgen', 'mittag'), ['Bergfest! Die halbe Woche ist geschafft.', 'Mittwoch. Ab jetzt geht es bergab Richtung Wochenende.']],
    [am(4, 'nachmittag', 'abend'), ['Nur noch einmal schlafen, dann ist Freitag.', 'Morgen ist schon Freitag.']],
    [am(5, 'morgen'), ['Endlich Freitag!', 'Freitag. Noch einmal, dann ist Wochenende.']],
    [am(5, 'mittag', 'nachmittag'), ['Das Wochenende steht schon vor der Tür.', 'Gleich ist Wochenende.']],
    [am(5, 'abend'), ['Hoch die Füße, Wochenende!', ['Starte gut ins Wochenende.', 'Startet gut ins Wochenende.'], 'Klingt nach einem Filmabend.']],
    [am(6, 'morgen'), ['Samstag! Frische Brötchen wären jetzt etwas.', ['Hab ein schönes Wochenende.', 'Habt ein schönes Wochenende.'], 'Wochenende. Heute hetzt niemand.']],
    [am(6, 'abend'), ['Zeit für einen gemütlichen Samstagabend.', 'Wie wäre es mit einem Spieleabend?']],
    [am(0, 'morgen', 'mittag'), ['Sonntag. Heute zählt nur Gemütlichkeit.', ['Hab einen ruhigen Sonntag.', 'Habt einen ruhigen Sonntag.'], 'Klingt nach einem langen Frühstück.']],
    [am(0, 'nachmittag'), ['Zeit für Kaffee und Kuchen.', 'Ein Spaziergang tut jetzt gut.']],
    [am(0, 'abend'), [['Lass das Wochenende gemütlich ausklingen.', 'Lasst das Wochenende gemütlich ausklingen.'], ['Morgen startet die neue Woche. Ruh dich aus.', 'Morgen startet die neue Woche. Ruht euch aus.']]],
  ],
  schule: [
    [(l) => l.schule && l.zeit === 'morgen', ['Ranzen gepackt? Dann kann es losgehen.', ['Pausenbrot nicht vergessen!', 'Pausenbrote nicht vergessen!'], ['Viel Spaß in der Schule!', 'Viel Spaß in der Schule!'], ['Hast du alles für die Schule?', 'Habt ihr alles für die Schule?']]],
    [(l) => l.schuleMorgen && l.zeit === 'abend', ['Ist der Ranzen für morgen schon gepackt?', ['Morgen ist Schule. Schlaf später gut.', 'Morgen ist Schule. Heute lieber nicht zu spät ins Bett.'], 'Hausaufgaben fertig? Dann ist jetzt Feierabend.']],
    [(l) => l.ferien && ['morgen', 'mittag'].includes(l.zeit), [['Es sind Ferien. Genieß den Tag.', 'Es sind Ferien. Genießt den Tag.'], 'Kein Wecker, keine Schule.', ['Ferienzeit! Worauf hast du Lust?', 'Ferienzeit! Worauf habt ihr Lust?']]],
  ],
  wetter: [
    [(l) => l.wetter?.gewitter, ['Heute kann es krachen. Drinnen ist es am schönsten.', 'Gewitter möglich. Fenster zu nicht vergessen.']],
    [(l) => l.wetter?.schnee, ['Es wird weiß! Handschuhe nicht vergessen.', 'Schnee! Wer baut den ersten Schneemann?', 'Heute lieber etwas mehr Zeit einplanen, es schneit.']],
    [(l) => l.wetter?.regen, ['Heute lieber mit Schirm.', 'Regenjacke nicht vergessen.', 'Gummistiefelwetter!', ['Mach es dir drinnen gemütlich, draußen wird es nass.', 'Macht es euch drinnen gemütlich, draußen wird es nass.']]],
    [(l) => l.wetter?.heiss, ['Es wird heiß. Viel trinken!', 'Wie wäre es heute mit einem Eis?', 'Sonnencreme nicht vergessen.']],
    [(l) => l.wetter?.frost && l.zeit === 'morgen', ['Es ist frostig. Mütze auf!', 'Vorsicht, draußen kann es glatt sein.', 'Eiskratzer bereithalten.']],
    [(l) => l.wetter?.nebel && l.zeit === 'morgen', [['Es ist neblig. Fahr vorsichtig.', 'Es ist neblig. Fahrt vorsichtig.']]],
    [(l) => l.wetter?.sonne && ['mittag', 'nachmittag'].includes(l.zeit), ['Die Sonne scheint. Nichts wie raus!', 'Bestes Wetter für eine Runde draußen.']],
    [(l) => l.wetter?.sonne && l.zeit === 'morgen', ['Die Sonne ist schon da. Was für ein Start!', 'Heute wird es sonnig.']],
  ],
  plan: [
    [(l) => l.termine >= (l.wir ? 5 : 4) && ['morgen', 'mittag'].includes(l.zeit), ['Heute ist einiges los. Eins nach dem anderen.', ['Ein voller Tag. Du schaffst das!', 'Ein voller Tag. Ihr schafft das!'], 'Viel vor heute. Eine Pause muss trotzdem sein.']],
    [(l) => l.termine >= (l.wir ? 5 : 4) && l.zeit === 'abend', [['Das war ein voller Tag. Ruh dich aus.', 'Das war ein voller Tag. Ruht euch aus.']]],
    [(l) => l.termine === 0 && l.aufgaben === 0 && !l.schule && ['morgen', 'mittag'].includes(l.zeit), [['Heute steht nichts an. Genieß es.', 'Heute steht nichts an. Genießt es.'], ['Ein Tag ganz ohne Termine. Herrlich!', 'Ein Tag ganz ohne Termine. Herrlich!'], ['Freie Bahn: Der Tag gehört dir.', 'Freie Bahn: Der Tag gehört euch.']]],
    [(l) => l.aufgaben >= 4 && l.zeit !== 'abend' && l.zeit !== 'nacht', ['Es gibt ein paar Aufgaben. Die kleinste zuerst?', ['Ein paar Aufgaben warten auf dich.', 'Zusammen sind die Aufgaben schnell erledigt.']]],
  ],
  jahreszeit: [
    [(l) => l.monat === 12 && l.md < '12-24', ['Riecht es hier schon nach Plätzchen?', 'Zeit für Kerzen und Kakao.', (l) => (l.bisHeiligabend === 1 ? 'Morgen ist Heiligabend!' : `Noch ${l.bisHeiligabend}-mal schlafen bis Heiligabend.`)]],
    [(l) => l.md > '12-26', ['Die ruhigen Tage zwischen den Jahren.', 'Sind noch Plätzchen übrig?']],
    [(l) => [1, 2].includes(l.monat), ['Jeden Tag bleibt es ein bisschen länger hell.', 'Tee, Decke, Sofa. Der Winter hat auch gute Seiten.']],
    [(l) => [3, 4, 5].includes(l.monat), ['Der Frühling ist da. Fenster auf!', 'Draußen wird es bunt.']],
    [(l) => [6, 7, 8].includes(l.monat), ['Sommer! Die Tage sind lang.', 'Ein Abend auf dem Balkon oder im Garten wäre jetzt etwas.']],
    [(l) => [9, 10, 11].includes(l.monat), ['Es wird Herbst. Zeit für Kastanien und bunte Blätter.', 'Früher dunkel, dafür gemütlich.']],
  ],
  immer: [
    [(l) => l.zeit === 'morgen', [['Hab einen guten Start in den Tag.', 'Habt einen guten Start in den Tag.'], ['Schön, dass du da bist.', 'Schön, dass ihr da seid.'], 'Auf einen schönen Tag!', ['Gut geschlafen?', 'Gut geschlafen?'], 'Erst frühstücken, dann die Welt retten.', ['Heute wird ein guter Tag für dich.', 'Heute wird ein guter Tag für euch.']]],
    [(l) => l.zeit === 'mittag', [['Hier ist dein Überblick für heute.', 'Das steht heute bei euch an.'], 'Mahlzeit!', 'Die erste Hälfte ist geschafft.', ['Schön, dass du vorbeischaust.', 'Schön, dass ihr vorbeischaut.']]],
    [(l) => l.zeit === 'nachmittag', [['Weiterhin einen guten Tag!', 'Habt noch einen guten Tag!'], ['Zeit für eine kleine Pause?', 'Zeit für eine kleine Pause?'], ['Schön, dass du vorbeischaust.', 'Schön, dass ihr vorbeischaut.'], 'Der Tag ist noch jung genug für etwas Schönes.']],
    [(l) => l.zeit === 'abend', [['Lass den Tag gemütlich ausklingen.', 'Lasst den Tag gemütlich ausklingen.'], ['Einen schönen Abend dir!', 'Einen schönen Abend euch allen!'], ['Schön, dass du noch vorbeischaust.', 'Schön, dass ihr zu Hause seid.'], ['Was war heute dein schönster Moment?', 'Was war heute euer schönster Moment?'], 'Feierabend! Der Rest kann bis morgen warten.']],
    [() => true, ['Morgen ist auch noch ein Tag.', ['Schlaf nachher gut.', 'Schlaft nachher gut.'], 'Psst, es ist schon spät.', ['Noch wach?', 'Noch jemand wach?'], ['Träum später etwas Schönes.', 'Träumt später etwas Schönes.']]],
  ],
};

// ---------- Auswahl ----------
const zweiter = (n) => String(n).padStart(2, '0');
const werktagNach = (tag) => { let t = plusTage(tag, 1); while ([0, 6].includes(alsDatum(t).getDay())) t = plusTage(t, 1); return t; };
const werktagVor = (tag) => { let t = plusTage(tag, -1); while ([0, 6].includes(alsDatum(t).getDay())) t = plusTage(t, -1); return t; };
// Aus dem, was die Ansicht kennt. Fehlt etwas, faellt das Thema weg.
// ferienAm und schuleAm sind Funktionen je Tag, schueler sagt, ob es ueberhaupt jemanden mit Stundenplan gibt.
function lageVon({ jetzt, wir = false, geburtstag = [], andere = [], feiertag = null, ferien = () => null, schule = () => false, schueler = false, termine = null, aufgaben = null, wetter = null }) {
  const tag = alsTag(jetzt);
  const [j, m, t] = tag.split('-').map(Number);
  const nr = (x) => Math.round(Date.UTC(...x.split('-').map((z, i) => Number(z) - (i === 1 ? 1 : 0))) / 864e5);
  const heute = nr(tag);
  const wochentag = jetzt.getDay();
  const heiligabend = nr(`${j}-12-24`);
  const vierter = heiligabend - alsDatum(`${j}-12-24`).getDay(); // vierter Advent, faellt fruehestens auf den 18.
  const advent = wochentag === 0 && heute <= vierter && heute > vierter - 28 ? 4 - (vierter - heute) / 7 : 0;
  const letzterSonntag = wochentag === 0 && t > 24;
  const frei = schueler && Boolean(ferien(tag));
  const danach = werktagNach(tag);
  const morgen = plusTage(tag, 1);
  const c = wetter?.code;
  const nass = (c >= 51 && c <= 67) || (c >= 80 && c <= 82);
  return {
    wir, geburtstag, andere, feiertag, termine, aufgaben, wochentag, monat: m, nr: heute, zeit: tageszeit(jetzt), md: `${zweiter(m)}-${zweiter(t)}`,
    ostern: heute - nr(ostersonntag(j)), advent, bisHeiligabend: heiligabend - heute, muttertag: m === 5 && wochentag === 0 && t > 7 && t < 15,
    umstellung: letzterSonntag && m === 3 ? 'vor' : letzterSonntag && m === 10 ? 'zurueck' : null,
    schule: schule(tag), schuleMorgen: schule(morgen), ferien: frei,
    letzterSchultag: schueler && !frei && schule(tag) && Boolean(ferien(danach)),
    ersterFerientag: frei && !ferien(werktagVor(tag)) && ![0, 6].includes(wochentag),
    schuleWieder: schueler && schule(morgen) && !ferien(morgen) && Boolean(ferien(werktagVor(morgen))),
    wetter: wetter && { gewitter: c >= 95, schnee: (c >= 71 && c <= 77) || c === 85 || c === 86, regen: nass || (wetter.rain ?? 0) >= 70, heiss: wetter.max >= 28, frost: wetter.min <= 0, nebel: c === 45 || c === 48, sonne: c <= 1 && wetter.day },
  };
}
const satzAus = (l, saetze, n) => {
  const s = saetze[n % saetze.length];
  const text = typeof s === 'function' ? s(l) : Array.isArray(s) ? s[l.wir ? 1 : 0] : s;
  return text.replace('{advent}', l.advent);
};
// Liefert Anrede und Satz. "name" ist der Vorname oder "Familie Sommer", bei leerem Familiennamen leer.
function begruesse(name, l) {
  const anrede = name ? `${ANREDEN[l.zeit]}, ${name}` : ANREDEN[l.zeit];
  const lauf = l.nr + ZEITEN.indexOf(l.zeit);
  const besonders = BESONDERES.find(([passt]) => passt(l));
  if (besonders) return [besonders[1]?.(l, name || 'ihr Lieben') ?? anrede, satzAus(l, besonders[2], lauf)];
  // Jeden Tag und zu jeder Tageszeit eine andere Reihenfolge der Themen, das erste passende gilt.
  const themen = Object.keys(THEMEN);
  const rang = (i) => ((l.nr * 5 + ZEITEN.indexOf(l.zeit)) * 37 + i * 53) % 101;
  // Nachts nur Ruhiges.
  const folge = l.zeit === 'nacht' ? ['immer'] : themen.map((t, i) => [rang(i), t]).sort((a, b) => a[0] - b[0]).map(([, t]) => t);
  for (const t of folge) {
    const treffer = THEMEN[t].find(([passt]) => passt(l));
    if (treffer) return [anrede, satzAus(l, treffer[1], t === 'woche' ? Math.floor(l.nr / 7) : l.nr)];
  }
  return [anrede, ''];
}
