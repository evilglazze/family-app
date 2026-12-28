#!/usr/bin/env node
'use strict';
// Spielt in Tests den Helfer nach (werkzeuge/helfer.ps1): "starte" arbeitet den Eingang ab, "rechte" vermerkt nur den Aufruf.
// Was er tut, steht danach in welt.json. Steuern laesst er sich ueber die Datei stoerung.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ablage = path.join(process.env.ProgramData, 'FamilyAppHelfer');
const lies = (n, sonst) => { try { return JSON.parse(fs.readFileSync(path.join(ablage, n), 'utf8')); } catch { return sonst; } };
const schreibe = (n, x) => { const f = path.join(ablage, n); fs.writeFileSync(`${f}.${process.pid}`, JSON.stringify(x)); fs.renameSync(`${f}.${process.pid}`, f); };
const welt = lies('welt.json', { konten: {}, firewall: null, nas: null, alt: null, log: [] });
const stoerung = (() => { try { return fs.readFileSync(path.join(ablage, 'stoerung'), 'utf8'); } catch { return ''; } })();
const [was, ...rest] = process.argv.slice(2);
const beende = (id) => { const k = welt.konten[id]; if (k?.pid) { try { process.kill(k.pid); } catch { /* schon weg */ } k.pid = null; } };
const status = (fehler) => fs.writeFileSync(path.join(process.env.FAMILY_INSTANZEN, 'nas.json'), JSON.stringify({ erfolg: fehler ? null : Date.now(), anzahl: 3, fehler, text: '', lauf: Date.now() + 5 }));

const AUFTRAEGE = {
  probe: () => ({}),
  'konto-an': ({ id }) => { welt.konten[id] = { pid: null }; return { sid: `S-1-5-21-${id}`, name: stoerung === 'name' ? 'jemand' : require('node:os').userInfo().username }; },
  'konto-start': ({ id }) => {
    if (stoerung === 'start') throw new Error('Aufgabe startet nicht');
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'werkzeuge', 'laeufer-start.js'), path.join(process.env.FAMILY_INSTANZEN, id)], { detached: true, stdio: 'ignore' });
    p.unref();
    welt.konten[id].pid = p.pid;
    return {};
  },
  'konto-stopp': ({ id }) => { beende(id); return {}; },
  'konto-weg': ({ id }) => { beende(id); delete welt.konten[id]; return { sid: `S-1-5-21-${id}` }; },
  aufraeumen: ({ ids }) => { for (const id of Object.keys(welt.konten)) if (!ids.includes(id)) { beende(id); delete welt.konten[id]; } return {}; },
  firewall: ({ ports, proxy }) => { welt.firewall = ports.length ? { ports, proxy } : null; return {}; },
  'nas-einrichten': ({ folder, user }) => { welt.alt = welt.nas; welt.nas = { folder, user }; status(stoerung === 'nas' ? 'anmeldung' : null); return {}; },
  'nas-bestaetigen': () => { welt.alt = null; return {}; },
  'nas-verwerfen': () => { welt.nas = welt.alt; welt.alt = null; return {}; },
  'nas-start': () => { status(null); return {}; },
  'nas-entfernen': () => { welt.nas = null; return {}; },
};

if (was === 'rechte') { welt.log.push(['rechte', path.basename(rest[0]), rest[2]]); schreibe('welt.json', welt); }
if (was === 'starte' && stoerung !== 'stumm') {
  for (const n of fs.readdirSync(path.join(ablage, 'eingang')).filter((x) => /^[0-9a-f]{24}\.json$/.test(x))) {
    const { auftrag, daten } = lies(path.join('eingang', n));
    fs.rmSync(path.join(ablage, 'eingang', n));
    let antwort;
    try { antwort = { ok: true, wert: AUFTRAEGE[auftrag](daten) }; } catch (f) { antwort = { ok: false, fehler: f.message }; }
    welt.log.push([auftrag, daten]);
    schreibe('welt.json', welt);
    schreibe('ausgang/stand.json', { fassung: 1, schluessel: { n: 'x', e: 'AQAB' }, nas: welt.nas, firewall: welt.firewall });
    schreibe(`ausgang/${n}`, antwort);
  }
}
