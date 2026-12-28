'use strict';
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const readline = require('node:readline/promises');

const HOME = process.env.FAMILY_HOME || path.join(__dirname, '..');
const DATEI = path.join(HOME, 'config.json');
const STANDARD = { port: 8090, host: '0.0.0.0', publicUrl: '' };

function anzeigeFehler(text) {
  return Object.assign(new Error(text), { anzeige: text });
}

function pruefePort(wert) {
  const text = String(wert).trim();
  const port = Number(text);
  return /^\d+$/.test(text) && port >= 1 && port <= 65535 ? port : null;
}

function pruefeUrl(wert) {
  let text = String(wert || '').trim();
  if (!text) return '';
  if (!/^[a-z]+:\/\//i.test(text)) text = 'https://' + text;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return url.origin;
  } catch {
    return null;
  }
}

// Adressen des Proxys, als Text mit Komma oder als Liste. null: ungueltig.
function pruefeProxy(wert) {
  const liste = (Array.isArray(wert) ? wert : String(wert ?? '').split(/[\s,]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  return liste.length <= 5 && liste.every((x) => net.isIP(x)) ? liste : null;
}

async function einrichten() {
  const config = { ...STANDARD };
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    console.log('\nErster Start - zwei kurze Fragen (spaeter in config.json aenderbar).\n');
    for (;;) {
      const port = pruefePort((await rl.question(`Port [${STANDARD.port}]: `)) || STANDARD.port);
      if (port) { config.port = port; break; }
      console.log('Bitte eine Zahl von 1 bis 65535 eingeben.');
    }
    for (;;) {
      const url = pruefeUrl(await rl.question('Subdomain, z. B. familie.example.de (leer = spaeter): '));
      if (url !== null) { config.publicUrl = url; break; }
      console.log('Das ist keine gueltige Adresse.');
    }
    rl.close();
  }
  fs.writeFileSync(DATEI, JSON.stringify(config, null, 2) + '\n');
  return config;
}

async function ladeConfig() {
  fs.mkdirSync(HOME, { recursive: true });
  let roh;
  if (fs.existsSync(DATEI)) {
    try {
      // Der Windows-Editor kann ein BOM voranstellen.
      roh = JSON.parse(fs.readFileSync(DATEI, 'utf8').replace(/^\uFEFF/, ''));
    } catch (fehler) {
      throw anzeigeFehler('config.json ist kein gueltiges JSON: ' + fehler.message);
    }
  } else {
    roh = await einrichten();
  }
  const port = pruefePort(process.env.PORT || (roh.port ?? STANDARD.port));
  if (!port) throw anzeigeFehler('Der Port in config.json ist ungueltig. Erlaubt ist 1 bis 65535.');
  const publicUrl = pruefeUrl(roh.publicUrl);
  if (publicUrl === null) throw anzeigeFehler('publicUrl in config.json ist keine gueltige Adresse.');
  const proxy = pruefeProxy(roh.proxy);
  if (!proxy) throw anzeigeFehler('"proxy" in config.json ist keine gueltige IP-Adresse.');
  return { port, proxy, proxyOnly: roh.proxyOnly === true, host: roh.host || STANDARD.host, publicUrl, encrypted: roh.encrypted === true, home: HOME, datei: DATEI };
}

module.exports = { ladeConfig, anzeigeFehler, pruefePort, pruefeUrl, pruefeProxy };
