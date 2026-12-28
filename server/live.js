'use strict';
const { WebSocketServer } = require('ws');
const { leseSitzung } = require('./auth.js');
const { leseTafel, merkeGesehen } = require('./tafel.js');
const { herkunftOk, pruefeProtokoll } = require('./herkunft.js');

const PFAD = '/api/live';
const PRUEFUNG_MS = 30000;
// Was auf der Familientafel steht. Sie erfaehrt nur, dass sich etwas geaendert hat.
const TAFEL_BEREICHE = new Set(['events', 'todos', 'notes', 'timetable', 'members', 'settings', 'shopping', 'infos', 'boards']);

// Verschickt nur, WELCHER Bereich sich geaendert hat, nie Inhalte. Die Geraete laden
// danach ueber die normale API nach, dort gelten die Rechte der jeweiligen Person.
function neuesLive({ db, config }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const sitzung = db.prepare('SELECT 1 FROM sessions WHERE id = ? AND expires_at > ?');
  const tafelGilt = db.prepare('SELECT id, last_seen FROM boards WHERE id = ? AND token_hash IS NOT NULL');
  const gilt = (ws) => (ws.tafelId ? tafelGilt.get(ws.tafelId) : sitzung.get(ws.sitzungId, Date.now()));

  // Haelt die Verbindung durch NGINX offen und trennt Tote und Abgemeldete.
  const uhr = setInterval(() => {
    for (const ws of wss.clients) {
      const stand = ws.lebt && gilt(ws);
      if (!stand) { ws.terminate(); continue; }
      if (ws.tafelId) merkeGesehen(db, stand);
      ws.lebt = false;
      ws.ping();
    }
  }, PRUEFUNG_MS);
  uhr.unref();

  return {
    anhaengen(server) {
      server.on('upgrade', (req, socket, kopf) => {
        socket.on('error', () => socket.destroy());
        pruefeProtokoll(req, config.proxy);
        const erlaubt = req.url.split('?')[0] === PFAD && herkunftOk(req, config.publicUrl);
        const person = erlaubt && leseSitzung(db, req);
        const tafel = erlaubt && !person && leseTafel(db, req);
        if (!person && !tafel) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        wss.handleUpgrade(req, socket, kopf, (ws) => {
          if (tafel) ws.tafelId = tafel.id;
          else Object.assign(ws, { sitzungId: person.sessionId, personId: person.member.id });
          ws.lebt = true;
          ws.on('pong', () => { ws.lebt = true; });
          ws.on('error', () => ws.terminate());
        });
      });
    },
    // Mit "nurAn" erfahren nur diese Personen, dass sich etwas geaendert hat.
    melde(bereich, nurAn) {
      const text = JSON.stringify({ changed: bereich });
      for (const ws of wss.clients) {
        if (!gilt(ws)) ws.terminate();
        else if (ws.tafelId) { if (TAFEL_BEREICHE.has(bereich) && ws.readyState === ws.OPEN) ws.send('{"changed":"board"}'); } else if ((!nurAn || nurAn.includes(ws.personId)) && ws.readyState === ws.OPEN) ws.send(text);
      }
    },
    tafelnOnline: () => new Set([...wss.clients].filter((ws) => ws.tafelId && ws.readyState === ws.OPEN).map((ws) => ws.tafelId)),
    // Das Geraet fragt danach nach und zeigt wieder die Anmeldung.
    trenneTafel(id) { for (const ws of wss.clients) if (ws.tafelId === id) ws.close(4001); },
    beenden() {
      clearInterval(uhr);
      for (const ws of wss.clients) ws.terminate();
    },
  };
}

module.exports = { neuesLive };
