'use strict';
// Hilfe der Verwaltung. Inhalt und Anzeige, geladen vor seite.js, das h(), dialog() und werte() liefert.
// Bloecke: 'Absatz', { liste }, { schritte }, { werte: [[Begriff, Text]] }, { warnung }, { befehl }.
// Jedes Skript im App-Ordner muss in SKRIPTE stehen, tests/bausteine.test.js prueft das.
const ADMIN = 'Ja, Windows fragt nach';
const SKRIPTE = [
  ['Diese brauchst du', [
    ['verwaltung-windows.cmd', { zweck: 'Öffnet diese Seite im Browser und bringt den Zugang gleich mit. Läuft die Verwaltung noch nicht, startet es sie.', wann: 'Immer wenn du hierher willst, besonders in einem neuen Browser.', admin: 'Nein', zurueck: 'Nichts nötig. Startet das Skript die Verwaltung selbst, endet sie samt Instanzen ohne eigenes Konto, wenn du das Fenster schließt.' }],
    ['verwaltung-autostart-einrichten-windows.cmd', { zweck: 'Lässt die Verwaltung mit Windows starten, ohne Fenster und ohne Anmeldung am Rechner.', wann: 'Einmal je Rechner. Der Knopf „Autostart einrichten“ auf dieser Seite macht dasselbe.', admin: ADMIN, zurueck: 'verwaltung-autostart-entfernen-windows.cmd' }],
    ['helfer-einrichten-windows.cmd', { zweck: 'Richtet den Helfer ein. Er legt Windows-Konten an, setzt die Firewall und kümmert sich um die Kopie auf das NAS. Außerdem sichert das Skript den App-Ordner gegen andere Windows-Benutzer ab.', wann: 'Einmal je Rechner und wenn diese Seite nach einer neuen Fassung fragt. Die Verwaltung muss dabei laufen.', admin: ADMIN, zurueck: 'helfer-entfernen-windows.cmd' }],
    ['wiederherstellen-windows.cmd', { zweck: 'Spielt ein Backup von diesem Rechner in eine Instanz zurück. Das Skript fragt, in welche und welches.', wann: 'Nur wenn die Familie nicht mehr in ihre App kommt. Sonst geht es bequemer in der App unter „Verwaltung“, „Backup“. Stoppe die Instanz vorher hier und starte sie danach wieder.', admin: ADMIN, zurueck: 'Der Stand von vorher liegt im Ordner der Instanz unter „sicherung“.' }],
  ]],
  ['Zum Rückgängigmachen', [
    ['verwaltung-autostart-entfernen-windows.cmd', { zweck: 'Beendet die Verwaltung und nimmt sie aus dem Start von Windows.', wann: 'Wenn dieser Rechner keine Instanzen mehr betreiben soll.', admin: ADMIN, zurueck: 'verwaltung-autostart-einrichten-windows.cmd' }],
    ['helfer-entfernen-windows.cmd', { zweck: 'Entfernt nur den Helfer. Eigene Konten, Firewall-Regeln und die nächtliche Kopie bleiben bestehen.', wann: 'Selten. Willst du auch Konten und Kopie loswerden, entferne sie vorher auf dieser Seite. Die Firewall-Regeln verschwinden, wenn du „Nur über den Proxy erreichbar“ ausschaltest.', admin: ADMIN, zurueck: 'helfer-einrichten-windows.cmd' }],
  ]],
  ['Nur ohne Verwaltung', [
    ['start-windows.cmd', { zweck: 'Startet eine einzelne App direkt aus dem App-Ordner.', wann: 'Mit der Verwaltung nicht mehr nötig. Hast du deine eigene App übernommen, starte sie nicht mehr so, sonst öffnet sich der alte Stand.', admin: 'Nein', zurueck: 'Fenster schließen.' }],
    ['autostart-einrichten-windows.cmd', { zweck: 'Lässt diese einzelne App mit Windows starten.', wann: 'Mit der Verwaltung nicht mehr nötig. Nach einer Übernahme verweigert das Skript die Arbeit.', admin: ADMIN, zurueck: 'autostart-entfernen-windows.cmd' }],
    ['autostart-entfernen-windows.cmd', { zweck: 'Nimmt die einzelne App wieder aus dem Start von Windows.', wann: 'Mit der Verwaltung nicht mehr nötig.', admin: ADMIN, zurueck: 'autostart-einrichten-windows.cmd' }],
    ['nas-einrichten-windows.cmd', { zweck: 'Richtet die nächtliche Kopie auf das NAS in einem Fenster ein.', wann: 'Nur ohne Helfer. Mit Helfer nimm „Kopie auf dem NAS“ auf dieser Seite, es ist dieselbe Einrichtung.', admin: ADMIN, zurueck: 'nas-entfernen-windows.cmd' }],
    ['nas-entfernen-windows.cmd', { zweck: 'Schaltet die nächtliche Kopie ab und löscht den Zugang. Backups auf dem NAS bleiben.', wann: 'Nur ohne Helfer.', admin: ADMIN, zurueck: 'nas-einrichten-windows.cmd' }],
  ]],
  ['Linux und macOS', [
    ['verwaltung-linux.sh', { zweck: 'Wie „verwaltung-windows.cmd“, für Linux. Helfer, eigene Konten, Firewall und NAS-Kopie gibt es nur unter Windows.' }],
    ['verwaltung-macos.command', { zweck: 'Wie „verwaltung-windows.cmd“, für macOS.' }],
    ['wiederherstellen-linux.sh', { zweck: 'Wie „wiederherstellen-windows.cmd“, für Linux.' }],
    ['wiederherstellen-macos.command', { zweck: 'Wie „wiederherstellen-windows.cmd“, für macOS.' }],
    ['start-linux.sh', { zweck: 'Startet eine einzelne App ohne Verwaltung, für Linux.' }],
    ['start-macos.command', { zweck: 'Startet eine einzelne App ohne Verwaltung, für macOS.' }],
  ]],
];

// [Kennung, Titel, ...Bloecke]
const HILFE = [
  ['Überblick', [
    ['teile', 'Wie alles zusammenhängt',
      { werte: [['Instanz', 'Die Family App einer Familie, mit eigener Subdomain, eigenem Port und eigenen Daten.'], ['Verwaltung', 'Diese Seite. Sie startet und überwacht alle Instanzen. Sie ist nur an diesem Rechner erreichbar.'], ['Nginx Proxy Manager', 'Nimmt Aufrufe aus dem Internet an, kümmert sich um HTTPS und leitet sie an den Port der Instanz weiter.'], ['Helfer', 'Erledigt unter Windows, wofür Administratorrechte nötig sind: Konten, Firewall, Kopie auf das NAS. Er kennt nur wenige feste Aufträge.'], ['Eigenes Konto', 'Jede Instanz läuft unter ihrem eigenen Windows-Konto und kommt nur an ihren eigenen Ordner.']] },
      { warnung: 'Veröffentliche diese Seite nie über den Proxy oder die IIS. Wer sie öffnen kann, kann alle Instanzen löschen.' }],
    ['regelmaessig', 'Was du regelmäßig tun solltest',
      { liste: ['Ab und zu hier hereinschauen: Rote Hinweise oben brauchen deine Aufmerksamkeit.', 'Beim NAS prüfen, ob „Letzte Kopie“ von heute ist.', 'Updates zuerst an einer Instanz ausprobieren, dann an den übrigen.', 'Windows und Node.js aktuell halten. Nach einem Neustart sind verschlüsselte Instanzen gesperrt, bis ein Gerät der Familie sie öffnet. Das geschieht beim Öffnen der App von selbst.'] }],
    ['zustaende', 'Was die Zustände bedeuten',
      { werte: [['Läuft', 'Alles in Ordnung.'], ['Einladung offen', 'Die App läuft, aber noch hat niemand das erste Konto angelegt.'], ['Läuft, gesperrt', 'Normal nach einem Neustart. Die Daten sind verschlüsselt, bis ein angemeldetes Gerät die App öffnet oder sich jemand mit Passwort anmeldet. Erinnerungen der nächsten 14 Tage kommen trotzdem. Mehr unter „Gesperrt nach einem Neustart“.'], ['Gestoppt', 'Du hast sie angehalten. Die Familie kommt nicht hinein.'], ['Einen Moment, Wird bearbeitet', 'Sie startet gerade oder wird umgestellt. Dauert meist unter einer Minute.'], ['Startet nicht', 'Der Grund steht, wenn du die Instanz antippst.'], ['Nicht verbunden', 'Der Dienst der Instanz meldet sich nicht bei der Verwaltung. Die App kann trotzdem laufen.'], ['Daten nicht lesbar', 'Nach einem Update oder Schaden ließ sich die Datenbank nicht öffnen. Gehe auf die vorige Version zurück oder spiele ein Backup zurück.']] }],
  ]],
  ['Instanzen', [
    ['anlegen', 'Neue Instanz anlegen',
      { schritte: ['„Neue Instanz“ antippen, Name, Subdomain und Port eintragen. Der vorgeschlagene Port ist frei.', 'Die Subdomain beim Anbieter deiner Domain auf deinen Anschluss zeigen lassen.', 'Im Nginx Proxy Manager einen Eintrag mit den Werten anlegen, die bei der Instanz stehen, samt SSL-Zertifikat.', '„Subdomain prüfen“ antippen.', 'Einladung kopieren und verschicken. Sie erscheint, sobald die Instanz ihr eigenes Konto hat.'] },
      'Der Link in der Einladung gilt nur für das erste Konto. Dieses Konto verwaltet die Familie und legt alle anderen an.'],
    ['steuern', 'Starten, stoppen, ändern',
      { liste: ['„Neu starten“ und „Stoppen“ wirken nur auf diese Instanz. Eine gestoppte bleibt auch nach einem Neustart des Rechners gestoppt.', 'Ein neuer Port startet die Instanz neu. Ändere ihn danach auch im Proxy. Die Firewall passt sich mit Helfer selbst an.', 'Bei einer neuen Subdomain müssen sich alle neu anmelden, Passkeys neu einrichten und die App neu auf den Home-Bildschirm legen.'] }],
    ['gesperrt', 'Gesperrt nach einem Neustart',
      'Nach einem Neustart des Rechners fehlt der Schlüssel zu den verschlüsselten Daten. Der Server hat ihn absichtlich nicht, sonst könntest du mitlesen. Du kannst eine Instanz deshalb nicht selbst entsperren.',
      { liste: ['Sobald ein angemeldetes Gerät die App öffnet, ist sie für alle offen. Eine verbundene Familientafel erledigt das von selbst.', 'Ist sie nach 5 Minuten noch gesperrt, bekommen alle eine Nachricht, die die Familie verwalten. Nachts wartet sie bis 8 Uhr. Einen Tag später bekommen sie alle anderen auch, danach ist Schluss.', '„Familie benachrichtigen“ schickt sie sofort an alle Geräte, höchstens einmal pro Stunde.', 'Auf manchen Geräten öffnet schon die ankommende Nachricht die App im Hintergrund. Sonst genügt ein Tipp darauf.', 'Hat niemand Benachrichtigungen eingeschaltet, schreib der Familie selbst.'] },
      'Ein Neustart der Verwaltung sperrt nur Instanzen ohne eigenes Konto.'],
    ['loeschen', 'Löschen und zurückholen',
      'Eine gelöschte Instanz bleibt 30 Tage unter „Gelöscht“ stehen und lässt sich dort zurückholen. Danach verschwinden Daten, Backups und ihr Windows-Konto endgültig, auf dem NAS mit der nächsten Kopie. Solange noch niemand ein Konto angelegt hat, wird sie sofort entfernt.'],
    ['passwort', 'Jemand kommt nicht mehr hinein',
      { liste: ['Zu oft falsch eingegeben: Instanz antippen, „Anmeldesperren aufheben“.', 'Passwort vergessen: Am einfachsten vergibt jemand, der die Familie verwaltet, in der App ein neues.', 'Kommt niemand mehr hinein, der verwaltet, hilft bei verschlüsselten Instanzen nur der Notfallcode. Unter „Passwort vergessen?“ steht ein Text zum Weitergeben.', 'Bei einer unverschlüsselten Instanz kannst du das Passwort an diesem Rechner neu setzen. Öffne im App-Ordner eine Eingabeaufforderung als Administrator:'] },
      { befehl: 'node server/start.js --passwort BENUTZERNAME' }],
    ['uebernahme', 'Eigene App übernehmen',
      'Läuft deine eigene App noch getrennt, bietet diese Seite an, sie zu übernehmen. Daten und Backups werden kopiert, Port, Anmeldungen und Passkeys bleiben. Sie bleibt dabei unverschlüsselt. Der alte Ordner „data“ im App-Ordner bleibt als Sicherung liegen und wird nicht mehr benutzt.'],
  ]],
  ['Proxy und Firewall', [
    ['proxy', 'Eintrag im Nginx Proxy Manager',
      'Tippe eine Instanz an, dort stehen alle Werte. Wichtig sind „Websockets Support“ an, „Cache Assets“ aus und unter SSL ein eigenes Zertifikat mit „Force SSL“.',
      '„Subdomain prüfen“ ruft die Adresse von hier aus auf und stellt fest, ob sie wirklich bei dieser Instanz landet. Bleibt das Ergebnis unklar, lässt dein Router den Umweg über die eigene Adresse nicht zu. Probiere sie dann am Handy ohne WLAN.'],
    ['firewall', '„Nur über den Proxy erreichbar“ und Firewall',
      'Unter „Adresse des Proxys und Zugriff“ steht die IP-Adresse deines Proxys. Mit dem Schalter „Nur über den Proxy erreichbar“ lehnen alle Instanzen andere Aufrufe ab, auch aus deinem Heimnetz.',
      'Mit Helfer sperrt zusätzlich die Windows-Firewall die Ports. Die zwei Regeln heißen „Family App - Proxy zu den Instanzen“ und „Family App - Instanzen nur ueber den Proxy“. Sie folgen jeder Änderung von selbst. Ist danach eine Subdomain nicht mehr erreichbar, die es vorher war, werden sie zurückgenommen.',
      { warnung: 'Bekommt der Proxy eine neue IP-Adresse, trage sie hier ein. Sonst kommt keine Familie mehr in ihre App. Am besten gibst du ihm im Router eine feste.' }],
  ]],
  ['Updates', [
    ['updates', 'Eine neue Version einspielen',
      'Unten auf dieser Seite sucht „Jetzt nach Updates suchen“ bei GitHub nach einer neuen Version. Mit „Jeden Tag von selbst suchen“ geschieht das täglich. Eingespielt wird nie etwas von selbst.',
      { schritte: ['Oben „Herunterladen und prüfen“ antippen. Die neue Version startet kurz mit leeren Daten, die Instanzen laufen weiter.', 'Eine Instanz antippen und aktualisieren. Vorher werden ihre Daten gesichert.', 'Läuft sie gut, „Alle aktualisieren“.', 'Zuletzt „Verwaltung aktualisieren“.'] },
      'Von Hand geht es auch: „update-VERSION.zip“ von GitHub laden und in den Ordner „instanzen/updates“ legen, dann „Version prüfen“ antippen.',
      { warnung: 'Lege dort nur Dateien ab, die du selbst von GitHub geladen hast. Ein verändertes Update könnte alle Instanzen auf diesem Rechner angreifen.' },
      'Startet die neue Version bei einer Instanz nicht, kommt die alte samt Daten von selbst zurück. In der Liste siehst du, welche Version jede Instanz hat.'],
    ['rueckweg', 'Zurück auf die vorige Version',
      'Bis 14 Tage nach einem Update steht bei der Instanz „Zurück auf …“.',
      { warnung: 'Alles, was die Familie seit dem Update eingetragen hat, geht dabei verloren.' }],
    ['apporder', 'Wann der App-Ordner dran ist',
      'Ein Update über diese Seite ändert die Skripte und den Ordner „werkzeuge“ im App-Ordner nicht. Ist dort etwas neu, steht es in der Beschreibung des Updates. Ersetze dann nur die genannten Dateien.',
      'Fragt diese Seite nach einer neuen Fassung des Helfers, lege die neuen Dateien ab und starte „helfer-einrichten-windows.cmd“ noch einmal.'],
  ]],
  ['Backup und NAS', [
    ['backup', 'Was wann gesichert wird',
      { werte: [['Jede Nacht ab 3 Uhr', 'Meist bis 3:10 Uhr, denn jede App sieht alle 10 Minuten nach, was ansteht. Jede Instanz sichert sich in ihren Ordner „backup“. Behalten werden die letzten drei Nächte und die jüngste Nacht von Sonntag auf Montag.'], ['Jede Nacht um 3:30 Uhr', 'Alle Backups gehen zusätzlich auf dein NAS, wenn du das eingerichtet hast. Dort bleiben 14 Nächte und je ein Backup der letzten sechs Monate.'], ['Vor jedem Update', 'Die Daten der Instanz, 14 Tage lang.']] },
      'Backups verschlüsselter Instanzen sind auch auf dem NAS verschlüsselt. Backups unverschlüsselter Instanzen kann dort jeder lesen, der in den Ordner darf.'],
    ['nas', 'Kopie auf das NAS einrichten',
      { schritte: ['Auf dem NAS einen eigenen freigegebenen Ordner und einen eigenen Benutzer anlegen, der nur dort schreiben darf. SMB muss an sein.', 'Hier „Kopie auf dem NAS“ öffnen und Ordner, Benutzer und Passwort eintragen.', '„Speichern und Probekopie starten“ antippen. Klappt sie nicht, gilt weiter die vorige Einrichtung.'] },
      'Das Passwort verschlüsselt dein Browser, lesen kann es nur der Helfer. Hast du es am NAS geändert, trage es hier neu ein.',
      'Klappt eine nächtliche Kopie nicht, folgen Versuche nach 10 und nach weiteren 50 Minuten. Lehnt das NAS die Anmeldung ab, nicht, damit es den Zugang nicht sperrt.'],
    ['zurueckspielen', 'Ein Backup zurückspielen',
      { liste: ['Die Familie kommt noch in ihre App: dort „Verwaltung“, „Backup“. Die App zeigt vorher, was sich ändert.', 'Sie kommt nicht mehr hinein: Instanz hier stoppen, „wiederherstellen-windows.cmd“ starten, Instanz wieder starten.', 'Dieser Rechner ist ausgefallen: siehe „Rechner ausgefallen“.'] },
      { warnung: 'Alles, was nach dem Backup eingetragen wurde, geht verloren.' }],
  ]],
  ['Sicherheit', [
    ['konto', 'Eigene Windows-Konten',
      'Mit eigenem Konto kommt eine Instanz auch dann nicht an die Daten der anderen, wenn jemand in sie einbricht. Neue Instanzen bekommen es mit Helfer von selbst. Bei bestehenden tippst du „Eigenes Konto einrichten“ an.',
      'Die Konten heißen „fam-…“ und stehen in der Gruppe „Family App Instanzen“. Niemand kann sich damit am Bildschirm anmelden, das Passwort kennt niemand. Lösche oder ändere sie nicht von Hand.',
      'Solche Instanzen laufen weiter, wenn die Verwaltung neu startet. „Eigenes Konto entfernen“ stellt den vorigen Betrieb wieder her, die Daten bleiben.'],
    ['einsicht', 'Was du bei den Familien sehen kannst',
      'Neue Instanzen sind verschlüsselt. In Dateien, Backups und Protokollen stehen keine Inhalte und keine Namen. Du siehst nur Größe, Zeitpunkt des Backups, Zustand und Version.',
      'Deshalb kannst du dort auch kein Passwort zurücksetzen. Sind alle Passwörter, alle angemeldeten Geräte und der Notfallcode verloren, sind es auch die Daten.',
      'Ein ehrlicher Hinweis: Wer diesen Rechner verwaltet, könnte das Programm verändern oder den Arbeitsspeicher auslesen. Dagegen schützt die Verschlüsselung nicht.'],
    ['zugang', 'Zugang zu dieser Seite',
      'Der Browser merkt sich einen Zugangsschlüssel. Fehlt er, starte „verwaltung-windows.cmd“ oder gib ihn von Hand ein. Er steht in „instanzen/zugang.txt“. Behandle ihn wie ein Passwort.',
      'Einen neuen Schlüssel bekommst du, wenn du die Datei löschst und die Verwaltung neu startest.'],
  ]],
  ['Anderer Rechner', [
    ['umzug', 'Auf einen anderen Rechner umziehen',
      { schritte: ['Hier „Auf anderen Rechner umziehen“ antippen und vorbereiten. Ab dann sind alle Instanzen aus.', 'Den ganzen App-Ordner kopieren. Auf dem neuen Rechner Node.js für alle Benutzer installieren, ab Version 22.13.', 'Dort „verwaltung-windows.cmd“ starten und „Prüfen und hier starten“ wählen. Jede Datei wird verglichen.', 'Autostart und Helfer einrichten, danach jeder Instanz ihr eigenes Konto geben und die Kopie auf das NAS neu eintragen.', 'Im Nginx Proxy Manager die neue IP-Adresse eintragen und je Instanz die Subdomain prüfen.'] },
      { warnung: 'Starte die Instanzen nie auf beiden Rechnern gleichzeitig.' }],
    ['ausfall', 'Rechner ausgefallen',
      { schritte: ['Auf dem neuen Rechner Node.js und die Family App ablegen und „verwaltung-windows.cmd“ starten.', 'Den Ordner vom NAS auf diesen Rechner kopieren.', '„Aus NAS-Kopie wiederherstellen“ antippen und den Ordner angeben. Jede Instanz bekommt ihr letztes nächtliches Backup.', 'Weiter wie beim Umzug: Autostart, Helfer, Konten, NAS und Proxy.'] },
      'Verschlüsselte Instanzen öffnet das erste Gerät der Familie, das beim Backup schon angemeldet war, oder ein Passwort von damals.'],
  ]],
  ['Skripte', SKRIPTE.map(([titel, liste], n) => [`skripte-${n + 1}`, titel, ...(n === 0 ? ['Alle liegen im App-Ordner und starten mit Doppelklick. Mehrmals starten schadet nicht.'] : []), ...liste.map(([name, s]) => ({ skript: name, ...s }))])],
  ['Technik', [
    ['aufgaben', 'Aufgaben in Windows',
      'In der Aufgabenplanung stehen je nach Einrichtung:',
      { werte: [['Family App Verwaltung', 'Startet die Verwaltung mit Windows.'], ['Family App Helfer', 'Läuft nur, wenn die Verwaltung einen Auftrag hat.'], ['Family App Instanz …', 'Je Instanz mit eigenem Konto eine. Sie startet mit Windows.'], ['Family App NAS', 'Die Kopie um 3:30 Uhr.'], ['Family App', 'Eine einzelne App ohne Verwaltung. Nach der Übernahme gibt es sie nicht mehr.']] },
      'Lösche sie nicht von Hand, sondern über diese Seite oder das passende Skript.'],
    ['ordner', 'Wo was liegt',
      { werte: [['instanzen', 'Alles, was die Verwaltung braucht. Je Instanz ein Ordner mit „data“, „backup“ und „protokoll“.'], ['instanzen/verwaltung.json', 'Verzeichnis aller Instanzen und der Port dieser Seite.'], ['instanzen/updates', 'Hier legst du Updates ab.'], ['instanzen/programme', 'Die Versionen der App, aus denen die Instanzen laufen.'], ['instanzen/geloescht', 'Gelöschte Instanzen, 30 Tage lang.'], ['werkzeuge', 'Was die Skripte aufrufen. Nichts zum Doppelklicken.'], ['C:\\ProgramData\\FamilyAppHelfer', 'Der Helfer, sein Protokoll heißt „helfer.log“. Nur Administratoren kommen hinein.'], ['C:\\ProgramData\\FamilyAppNAS', 'Der verschlüsselte Zugang zum NAS.']] },
      { warnung: 'Lösche, verschiebe oder ändere in „instanzen“ nichts von Hand, solange die Instanzen laufen.' }],
    ['port', 'Port dieser Seite ändern',
      { schritte: ['Eigene Konten aller Instanzen hier entfernen.', 'In „instanzen/verwaltung.json“ den obersten Eintrag „port“ ändern.', 'Die Aufgabe „Family App Verwaltung“ neu starten.', 'Über „verwaltung-windows.cmd“ öffnen und die eigenen Konten wieder einrichten.'] },
      'Die eigenen Konten merken sich den Port, deshalb der Umweg.'],
  ]],
  ['Wenn etwas nicht geht', [
    ['nicht-erreichbar', 'Eine App ist nicht erreichbar',
      { schritte: ['Steht hier „Läuft“ oder „Läuft, gesperrt“? Sonst starten und den Grund lesen.', '„Subdomain prüfen“ antippen, die Meldung nennt meist die Ursache.', 'Steht im Proxy die richtige IP-Adresse und derselbe Port wie hier?', 'Hat der Proxy eine neue Adresse? Dann unter „Adresse des Proxys und Zugriff“ ändern.', 'Zeigt die Subdomain noch auf deinen Anschluss, und ist das Zertifikat gültig?'] }],
    ['startet-nicht', 'Eine Instanz startet nicht',
      { liste: ['Port belegt: Ein anderes Programm benutzt ihn. Unter „Angaben ändern“ einen anderen wählen und im Proxy nachtragen.', 'Nach einem Update: „Zurück auf …“ antippen.', 'Nach einer neuen Version von Node.js: die vorige wieder installieren.', 'Sonst hilft „Protokoll ansehen“. Inhalte der Familie stehen dort nicht, du kannst es also weitergeben.'] }],
    ['nicht-verbunden', '„Nicht verbunden“',
      { schritte: ['Eine Minute warten, nach einem Neustart dauert es etwas.', 'In der Aufgabenplanung die Aufgabe „Family App Instanz …“ suchen und starten.', 'Hilft das nicht: Instanz antippen, „Eigenes Konto entfernen“, danach neu einrichten.'] }],
    ['helfer', 'Der Helfer antwortet nicht',
      'Starte „helfer-einrichten-windows.cmd“ noch einmal. Das Skript prüft das Zusammenspiel und sagt, woran es liegt. Die Instanzen laufen auch ohne Helfer weiter.'],
    ['nas-fehler', 'Die Kopie auf das NAS klappt nicht',
      { werte: [['Benutzer oder Passwort abgelehnt', 'Zugang unter „Kopie auf dem NAS“ neu eintragen. Darf der Benutzer in den Ordner?'], ['Nicht erreichbar', 'Ist das NAS an, stimmt die Adresse, ist SMB eingeschaltet?'], ['Kein Platz', 'Auf dem NAS Platz schaffen.'], ['Darf nicht schreiben', 'Dem Benutzer am NAS Schreibrechte geben.']] },
      'Danach „Jetzt kopieren“ antippen. Fehlende Nächte werden nachgeholt, solange es sie auf diesem Rechner noch gibt.'],
    ['seite-weg', 'Diese Seite öffnet sich nicht',
      { schritte: ['„verwaltung-windows.cmd“ starten.', 'In der Aufgabenplanung nachsehen, ob „Family App Verwaltung“ läuft.', 'Rechner neu starten. Instanzen mit eigenem Konto laufen auch ohne diese Seite.'] }],
  ]],
];

/* global h, dialog, werte */
function hilfeBlock(b) {
  if (typeof b === 'string') return h('p', {}, b);
  if (b.liste) return h('ul', { class: 'punkte' }, b.liste.map((x) => h('li', {}, x)));
  if (b.schritte) return h('ol', { class: 'punkte' }, b.schritte.map((x) => h('li', {}, x)));
  if (b.werte) return werte(b.werte);
  if (b.warnung) return h('p', { class: 'meldung warnung' }, b.warnung);
  if (b.befehl) return h('pre', { class: 'protokoll' }, b.befehl);
  return h('section', { class: 'skript' }, h('h4', {}, b.skript), h('p', {}, b.zweck), b.wann && werte([['Wann', b.wann], ['Administratorrechte', b.admin], ['Rückgängig', b.zurueck]]));
}
// Ohne Ziel sind alle Themen zu, mit Ziel ist genau dieses offen.
function zeigeHilfe(ziel) {
  const leer = h('p', { class: 'leise', role: 'status' });
  const gruppen = HILFE.map(([titel, themen]) => h('section', { class: 'gruppe' }, h('h2', {}, titel), h('div', { class: 'themen' }, themen.map(([kennung, name, ...bloecke]) => h('details', { id: `hilfe-${kennung}`, open: kennung === ziel }, h('summary', {}, name), h('div', { class: 'stapel' }, bloecke.map(hilfeBlock)))))));
  const suche = h('input', { type: 'search', autocomplete: 'off', 'aria-label': 'Hilfe durchsuchen', placeholder: 'Hilfe durchsuchen', oninput: () => {
    const woerter = suche.value.toLowerCase().split(/\s+/).filter(Boolean);
    let treffer = 0;
    for (const g of gruppen) {
      let hier = 0;
      for (const d of g.querySelectorAll('details')) {
        const text = d.textContent.toLowerCase();
        d.hidden = !woerter.every((w) => text.includes(w));
        if (!d.hidden) hier++;
      }
      g.hidden = !hier;
      treffer += hier;
    }
    // Wenige Treffer stehen gleich offen da.
    for (const g of gruppen) for (const d of g.querySelectorAll('details')) d.open = woerter.length > 0 && !d.hidden && treffer <= 3;
    leer.textContent = woerter.length ? (treffer ? `${treffer} ${treffer === 1 ? 'Thema' : 'Themen'}` : 'Dazu gibt es hier nichts. Versuche ein anderes Wort.') : '';
  } });
  const d = dialog('Hilfe zur Verwaltung', [suche, leer, ...gruppen]);
  d.classList.add('hilfedialog');
  const da = ziel && d.querySelector(`#hilfe-${ziel}`);
  if (da) { da.scrollIntoView({ block: 'start' }); da.querySelector('summary').focus({ preventScroll: true }); }
}
const hilfeZu = (ziel, was) => h('button', { class: 'hilfeknopf', type: 'button', 'aria-label': `Hilfe: ${was}`, title: 'Hilfe', onclick: () => zeigeHilfe(ziel) }, h('span', { 'aria-hidden': 'true' }, '?'));

if (typeof module !== 'undefined') module.exports = { HILFE, SKRIPTE };
