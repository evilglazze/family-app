'use strict';
// Laeuft in der App-Ansicht vor allem anderen. Verbindet sie mit dem Server der Demo im Fenster darueber
// und haelt sie von echtem Speicher, Netz und Benachrichtigungen fern.
const demo = parent !== window && parent.Familie;
if (!demo) location.replace('../../demo.html');
const GERAET = window.name || 'geraet';
const DEMO_ADRESSE = location.pathname;
const demoDatei = (() => { const merke = new Map(); return (id) => { if (!merke.has(id)) merke.set(id, demo.datei(id)); return merke.get(id); }; })();

const ersetzeFenster = (name, value) => Object.defineProperty(window, name, { value, configurable: true });
{
  const werte = (parent.demoSpeicher ||= {})[GERAET] ||= new Map();
  ersetzeFenster('localStorage', { getItem: (k) => werte.get(k) ?? null, setItem: (k, w) => { werte.set(k, String(w)); }, removeItem: (k) => { werte.delete(k); } });
  ersetzeFenster('caches', undefined);
  let abo = null;
  const reg = { update: async () => {}, pushManager: { getSubscription: async () => abo, subscribe: async (o) => (abo = { options: { applicationServerKey: o.applicationServerKey.buffer }, unsubscribe: async () => { abo = null; }, toJSON: () => ({ endpoint: `demo:${GERAET}`, keys: { p256dh: b64(new Uint8Array(65)), auth: b64(new Uint8Array(16)) } }) }) } };
  Object.defineProperty(navigator, 'serviceWorker', { value: { controller: null, addEventListener() {}, register: async () => reg, getRegistration: async () => reg, ready: Promise.resolve(reg) } });
  if (!window.PushManager) ersetzeFenster('PushManager', function PushManager() {});
  ersetzeFenster('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
  Object.defineProperty(navigator, 'standalone', { value: true });

  const netz = window.fetch.bind(window);
  window.fetch = async (url, o = {}) => {
    if (!String(url).startsWith('/api/')) return netz(url, o);
    const koerper = o.body == null ? null : new Uint8Array(typeof o.body === 'string' ? new TextEncoder().encode(o.body) : await o.body.arrayBuffer());
    const a = await demo.anfrage(GERAET, o.method || 'GET', url, o.headers, koerper);
    return new Response(a.inhalt, { status: a.status, headers: a.kopf });
  };
  window.WebSocket = class {
    static OPEN = 1;
    constructor() {
      this.readyState = 0;
      setTimeout(() => {
        if (this.readyState === 3) return;
        this.trenne = demo.verbinde(GERAET, (data) => setTimeout(() => this.onmessage?.({ data })), () => this.close());
        if (!this.trenne) return this.close();
        this.readyState = 1; this.onopen?.();
      });
    }
    close() { if (this.readyState === 3) return; this.readyState = 3; this.trenne?.(); setTimeout(() => this.onclose?.({})); }
  };
  addEventListener('pagehide', () => { for (const t of offen) t(); });
}
const offen = [];

// So sieht eine Benachrichtigung aus, die sonst das iPhone oder Android anzeigt.
let demoMeldungUhr;
offen.push(demo.beiNachricht((wer, n) => {
  if (demo.person(GERAET) !== wer || !document.body) return;
  document.getElementById('demomeldung')?.remove();
  const el = h('button', { id: 'demomeldung', type: 'button', onclick: () => { el.remove(); const z = new URLSearchParams((n.pfad || '').split('?')[1]); if (z.get('ansicht') in ANSICHTEN) { zustand.ansicht = z.get('ansicht'); if (z.get('tag')) { zustand.tag = z.get('tag'); zustand.monat = null; } zeige(); } } },
    h('img', { src: 'icons/icon-192.png', alt: '' }), h('span', {}, h('b', {}, n.title || 'Family App'), h('span', {}, n.body || '')));
  document.body.append(el);
  clearTimeout(demoMeldungUhr);
  demoMeldungUhr = setTimeout(() => el.remove(), 7000);
}));
