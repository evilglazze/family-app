'use strict';
// Verbindung zwischen dem Laeufer einer Instanz und der Verwaltung, nur innerhalb dieses Rechners.
// Beide beweisen einander, dass sie das gemeinsame Geheimnis kennen, ohne es zu schicken. Sonst koennte eine uebernommene Instanz
// den Port der Verwaltung besetzen, solange diese nicht laeuft, und den anderen Befehle geben.
const crypto = require('node:crypto');
const { WebSocket, WebSocketServer } = require('ws');

const PFAD = '/laeufer';
const PRUEFUNG_MS = 5000;
const NOCHMAL_MS = 2000;
const WARTENDE_MAX = 20;
const zufall = () => crypto.randomBytes(24).toString('base64url');
const siegel = (geheim, rolle, id, a, b) => crypto.createHmac('sha256', geheim).update([rolle, id, a, b].join('|')).digest('base64url');
const gleich = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const lies = (roh) => { try { const m = JSON.parse(roh); return m && typeof m === 'object' ? m : {}; } catch { return {}; } };

// Seite der Verwaltung. "geheimVon" liefert das Geheimnis einer Instanz mit eigenem Konto, "beiVerbunden" bekommt { sende, schliesse, bei }.
function neueLeitung({ geheimVon, beiVerbunden }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  let wartende = 0;
  return {
    pfad: PFAD,
    hoch(req, socket, kopf) {
      socket.on('error', () => socket.destroy());
      // Browser nennen immer ihre Herkunft. Hier hat keiner etwas zu suchen.
      if (req.url !== PFAD || 'origin' in req.headers || wartende >= WARTENDE_MAX) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      wss.handleUpgrade(req, socket, kopf, (ws) => {
        wartende++;
        let id = null; let geheim = null; let [a, b] = ['', '']; let fertig = false; let bei = () => {};
        const uhr = setTimeout(() => ws.terminate(), PRUEFUNG_MS);
        const genug = () => { if (!fertig) wartende--; fertig = true; clearTimeout(uhr); };
        const kanal = { sende: (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }, schliesse: () => ws.terminate(), bei(f) { bei = f; }, beiEnde() {} };
        ws.on('error', () => ws.terminate());
        ws.on('close', () => { const drin = fertig; genug(); if (drin) kanal.beiEnde(); });
        let aus = false; // nach einer Ablehnung koennen noch Nachrichten unterwegs sein
        const nein = () => { aus = true; ws.terminate(); };
        ws.on('message', (roh) => {
          if (aus) return;
          const m = lies(roh);
          if (fertig) return bei(m);
          if (!id) {
            [id, a, b] = [String(m.id), String(m.zufall), zufall()];
            geheim = a.length >= 24 && a.length < 100 ? geheimVon(id) : null;
            if (!geheim) return nein();
            return ws.send(JSON.stringify({ zufall: b, siegel: siegel(geheim, 'verwaltung', id, a, b) }));
          }
          if (!gleich(m.siegel, siegel(geheim, 'laeufer', id, a, b))) return nein();
          genug();
          beiVerbunden(id, kanal);
        });
      });
    },
    schliesse() { for (const ws of wss.clients) ws.terminate(); },
  };
}

// Seite des Laeufers. Verbindet sich immer wieder. "bei" bekommt jede Nachricht, "beiVerbunden" jede neue Verbindung.
function verbinde({ port, id, geheim, bei, beiVerbunden = () => {} }) {
  let ws = null; let uhr = null; let zu = false; let bereit = false;
  function los() {
    if (zu) return;
    bereit = false;
    const a = zufall();
    const w = ws = new WebSocket(`ws://127.0.0.1:${port}${PFAD}`, { handshakeTimeout: PRUEFUNG_MS, maxPayload: 64 * 1024 });
    w.on('open', () => w.send(JSON.stringify({ id, zufall: a })));
    w.on('message', (roh) => {
      const m = lies(roh);
      if (bereit) return bei(m);
      const b = String(m.zufall);
      if (!gleich(m.siegel, siegel(geheim, 'verwaltung', id, a, b))) return w.terminate();
      w.send(JSON.stringify({ siegel: siegel(geheim, 'laeufer', id, a, b) }));
      bereit = true;
      beiVerbunden();
    });
    w.on('error', () => {});
    w.on('close', () => { bereit = false; if (!zu) uhr = setTimeout(los, NOCHMAL_MS); });
  }
  los();
  return { sende: (m) => { if (bereit && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }, schliesse() { zu = true; clearTimeout(uhr); ws?.terminate(); } };
}

module.exports = { neueLeitung, verbinde, siegel, PFAD };
