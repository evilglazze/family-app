'use strict';
// Eigene Windows-Konten der Instanzen und die Firewall-Regel, von der Verwaltung aus. Was Administratorrechte braucht, erledigt der Helfer.
const net = require('node:net');
const { ApiFehler } = require('./pruefe.js');

const START_MS = 90000;
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));

function neueKonten({ helfer, instanzen, startMs = START_MS, ruheMs = 3000 }) {
  const arbeit = new Set();
  const fehler = new Map(); // Kennung -> warum das Einrichten nicht geklappt hat
  let firewallFehler = null; let abgelehnt = null; let uhr = null;
  // Eins nach dem anderen, auch die Firewall.
  let reihe = Promise.resolve();
  const nacheinander = (auftrag) => { const p = reihe.then(auftrag); reihe = p.catch(() => {}); return p; };
  const hole = (id) => { const i = instanzen.liste().find((x) => x.id === id); if (!i) throw new ApiFehler(404, 'Diese Instanz gibt es nicht mehr.'); return i; };
  const still = (p) => p.catch((f) => console.error(`[Konten] ${f.message}`));

  function an(id, auftrag) {
    if (arbeit.has(id)) throw new ApiFehler(409, 'An dieser Instanz wird gerade gearbeitet. Bitte einen Moment warten.');
    arbeit.add(id);
    fehler.delete(id);
    return nacheinander(auftrag).catch((f) => { fehler.set(id, f.message); throw f; }).finally(() => arbeit.delete(id));
  }

  // Nur was beim Umstellen selbst schiefgeht, bleibt auf der Seite stehen.
  const mitKonto = (id, soll) => { if (hole(id).account !== soll) throw new ApiFehler(409, soll ? 'Diese Instanz hat kein eigenes Konto.' : 'Diese Instanz hat schon ein eigenes Konto.'); };

  const einrichten = async (id) => { mitKonto(id, false); return an(id, async () => {
    const { sid, name } = await helfer.ruf('konto-an', { id });
    let home = null;
    try {
      ({ home } = await instanzen.kontoAn(id));
      await helfer.rechte(home, sid, true);
      await helfer.ruf('konto-start', { id });
      let s;
      for (const bis = Date.now() + startMs; Date.now() < bis; await warte(500)) { s = hole(id); if (['laeuft', 'gesperrt', 'gestoppt', 'fehler'].includes(s.state)) break; }
      if (s.state === 'fehler') throw new ApiFehler(409, `Die App startet unter dem neuen Konto nicht: ${s.error}`);
      if (!['laeuft', 'gesperrt', 'gestoppt'].includes(s.state)) throw new ApiFehler(409, 'Der eigene Dienst der Instanz meldet sich nicht. Einzelheiten stehen im Protokoll.');
      if (s.user !== name) throw new ApiFehler(409, `Die App läuft als „${s.user}“ statt unter ihrem Konto.`);
    } catch (f) {
      console.error(`[Konten] ${id}: ${f.message}`);
      if (home) {
        await still(helfer.ruf('konto-stopp', { id }));
        await still(instanzen.kontoAus(id));
        await still(Promise.resolve().then(() => helfer.rechte(home, sid, false)));
      }
      await still(helfer.ruf('konto-weg', { id }));
      throw f;
    }
    return {};
  }); };

  const entfernen = async (id) => { mitKonto(id, true); return an(id, async () => {
    // Meldet sich der Laeufer nicht, wird zuerst seine Aufgabe beendet, damit nichts doppelt laeuft.
    if (hole(id).state === 'getrennt') { await helfer.ruf('konto-stopp', { id }); await warte(2000); }
    const { home } = await instanzen.kontoAus(id);
    const { sid } = await helfer.ruf('konto-weg', { id });
    if (sid) await still(Promise.resolve().then(() => helfer.rechte(home, sid, false)));
    return {};
  }); };

  const ziel = () => {
    const { proxy, proxyOnly } = instanzen.stand();
    const ports = instanzen.liste().map((i) => i.port).sort((a, b) => a - b);
    return proxyOnly && net.isIPv4(proxy) && ports.length ? { proxy, ports } : null;
  };
  const gleich = (a, b) => JSON.stringify(a && [a.proxy, [...a.ports].sort((x, y) => x - y)]) === JSON.stringify(b && [b.proxy, [...b.ports].sort((x, y) => x - y)]);
  const erreichbar = async (id) => { try { return (await instanzen.pruefeSubdomain(id)).ok === true; } catch { return false; } };
  // Eine falsche Regel sperrte die Familien aus. Deshalb wird vorher und nachher ueber die Subdomains geprueft.
  const firewall = () => nacheinander(async () => {
    const soll = ziel();
    if (!helfer.da() || gleich(soll, helfer.stand().firewall ?? null) || (soll && gleich(soll, abgelehnt))) return;
    if (!soll) { await helfer.ruf('firewall', { ports: [] }); firewallFehler = null; return; }
    const vorher = [];
    for (const i of instanzen.liste()) if (['laeuft', 'gesperrt'].includes(i.state) && await erreichbar(i.id)) vorher.push(i);
    await helfer.ruf('firewall', soll);
    for (const i of vorher) {
      if (await erreichbar(i.id) || await warte(2000).then(() => erreichbar(i.id))) continue;
      abgelehnt = soll;
      await helfer.ruf('firewall', { ports: [] });
      throw new Error(`Danach war „${i.name}“ nicht mehr erreichbar. Die Regel ist wieder weg.`);
    }
    abgelehnt = null;
    firewallFehler = null;
  }).catch((f) => { firewallFehler = f.message; console.error(`[Firewall] ${f.message}`); });

  return {
    einrichten, entfernen, firewall, firewallNochmal: () => { abgelehnt = null; return firewall(); }, raeumeAuf: () => nacheinander(async () => { if (helfer.da()) await still(helfer.ruf('aufraeumen', { ids: instanzen.mitKonto() })); }),
    // Mehrere Aenderungen kurz nacheinander ergeben einen Lauf.
    firewallBald() { clearTimeout(uhr); uhr = setTimeout(firewall, ruheMs); uhr.unref(); },
    // Fuer die Seite
    ergaenze: (i) => ({ ...i, ...(arbeit.has(i.id) && { state: 'arbeit' }), accountError: fehler.get(i.id) ?? null }),
    stand: () => ({ firewall: Boolean(helfer.stand()?.firewall), firewallError: firewallFehler }),
    vergiss: (id) => fehler.delete(id),
  };
}

module.exports = { neueKonten };
