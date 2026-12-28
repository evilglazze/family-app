'use strict';
const webpush = require('web-push');

// Nur die Push-Dienste der Browserhersteller, damit der Server sich nicht auf
// beliebige (interne) Adressen schicken laesst.
const DIENSTE = [
  /(^|\.)push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

function endpointErlaubt(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && DIENSTE.some((d) => d.test(url.hostname));
  } catch {
    return false;
  }
}

// "web_push: 8030" ist Apples deklaratives Format: iOS ab 18.4 zeigt die Nachricht
// selbst an. Alle anderen Browser reichen dieselben Daten an sw.js weiter.
// "wecken": sw.js ruft dabei den Server auf, was eine gesperrte Instanz schon oeffnen kann. "mutable" erlaubt das auch auf dem iPhone.
function nachricht({ title, body, url, wecken }) {
  return JSON.stringify({ web_push: 8030, ...(wecken && { mutable: true, wecken: true }), notification: { title, body, lang: 'de', navigate: url } });
}

function neuerPush(db, config) {
  const lies = (k) => db.prepare('SELECT wert FROM meta WHERE schluessel = ?').get(k)?.wert;
  if (!lies('vapid')) {
    db.prepare('INSERT INTO meta (schluessel, wert) VALUES (?, ?)')
      .run('vapid', JSON.stringify(webpush.generateVAPIDKeys()));
  }
  const vapid = JSON.parse(lies('vapid'));
  const bereit = config.publicUrl.startsWith('https://');

  async function senden(abos, inhalt) {
    const payload = nachricht({ ...inhalt, url: config.publicUrl + (inhalt.pfad || '/') });
    let erfolgreich = 0;
    let fehler = null;
    let voruebergehend = false;
    await Promise.all(abos.map(async (abo) => {
      try {
        await webpush.sendNotification(
          { endpoint: abo.endpoint, keys: { p256dh: abo.p256dh, auth: abo.auth } },
          payload,
          {
            vapidDetails: { subject: config.publicUrl, ...vapid },
            TTL: 3600, urgency: 'high', timeout: 10000,
          },
        );
        erfolgreich++;
      } catch (e) {
        if (!e.statusCode || e.statusCode === 429 || e.statusCode >= 500) voruebergehend = true;
        if (e.statusCode === 404 || e.statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(abo.endpoint);
          fehler = 'Dieses Gerät ist beim Push-Dienst abgemeldet. Bitte Benachrichtigungen neu einschalten.';
        } else {
          fehler = e.statusCode
            ? `Der Push-Dienst hat abgelehnt (Status ${e.statusCode}).`
            : 'Der Server erreicht den Push-Dienst nicht. Bitte ausgehende Verbindungen prüfen.';
        }
        console.error(`[Push] ${new URL(abo.endpoint).hostname}: ${e.statusCode || e.code || ''} ${e.body || e.message}`);
      }
    }));
    return { erfolgreich, fehler, voruebergehend };
  }

  const abosVon = (person) => db.prepare(`SELECT p.* FROM push_subscriptions p JOIN sessions s ON s.id = p.session_id
    WHERE s.member_id = ? AND s.expires_at > ?`).all(person, Date.now());

  return {
    publicKey: vapid.publicKey, vapid, bereit, senden, abosVon,
    // Ohne auf das Ergebnis zu warten, Fehler landen im Protokoll.
    anPerson(person, inhalt) {
      const abos = bereit ? abosVon(person) : [];
      if (abos.length) senden(abos, inhalt).catch((fehler) => console.error('[Push]', fehler));
    },
  };
}

module.exports = { neuerPush, endpointErlaubt, nachricht };
