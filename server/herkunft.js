'use strict';
const net = require('node:net');

const privat = new net.BlockList();
privat.addSubnet('127.0.0.0', 8); privat.addSubnet('10.0.0.0', 8);
privat.addSubnet('172.16.0.0', 12); privat.addSubnet('192.168.0.0', 16);
privat.addAddress('::1', 'ipv6'); privat.addSubnet('fc00::', 7, 'ipv6');

const absender = (req) => (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
// Angaben eines Proxys (X-Forwarded-...) gelten nur, wenn die Verbindung vom eingetragenen Proxy kommt ("proxy" in config.json).
// Ohne Eintrag genuegt eine Adresse aus dem eigenen Netz.
function vomProxy(req, proxy = []) {
  const ip = absender(req);
  return Boolean(net.isIP(ip)) && (proxy.length ? proxy.includes(ip) : privat.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4'));
}
// Vor jeder Anfrage: Wer nicht der Proxy ist, kann nicht behaupten, ueber HTTPS zu kommen. Davon haengen Name und Schutz der Cookies ab.
function pruefeProtokoll(req, proxy) {
  if ('x-forwarded-proto' in req.headers && !vomProxy(req, proxy)) delete req.headers['x-forwarded-proto'];
}

// "proxyOnly" in config.json: Herein kommt nur, wer ueber den eingetragenen Proxy oder von diesem Rechner selbst kommt.
function darfHerein(req, { proxyOnly, proxy = [] }) {
  if (!proxyOnly || !proxy.length) return true;
  const ip = absender(req);
  return proxy.includes(ip) || ip === '::1' || /^127\./.test(ip) || (Boolean(ip) && ip === (req.socket.localAddress || '').replace(/^::ffff:/, ''));
}

// Schreibende Anfragen und Live-Verbindungen muessen von der eigenen Seite kommen.
// Unter der Subdomain zaehlt auch das Protokoll, http:// genuegt bei einer https-Adresse nicht. Direkt am Server geht weiter die eigene Adresse.
function herkunftOk(req, publicUrl) {
  try {
    const herkunft = new URL(req.headers.origin);
    const eigene = publicUrl ? new URL(publicUrl) : null;
    return eigene?.host === herkunft.host ? eigene.origin === herkunft.origin : herkunft.host === req.headers.host;
  } catch {
    return false;
  }
}

module.exports = { darfHerein, herkunftOk, absender, vomProxy, pruefeProtokoll };
