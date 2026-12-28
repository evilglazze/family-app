'use strict';
// Anhaenge an Terminen: auswaehlen, verkleinern, hochladen, ansehen.

const BILD_KANTE = 2000;
const BILD_GUETE = 0.8;
const DATEI_MAX = 15 * 1024 * 1024;
const ANHAENGE_MAX = 10;
const groesse = (b) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1000))} KB` : `${(b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`);
const istBild = (f) => f.type === 'image/jpeg';

// Verkleinert ein Bild und speichert es neu als JPEG. Dabei entfallen Aufnahmeort und andere Zusatzdaten.
async function verkleinere(datei) {
  const url = URL.createObjectURL(datei);
  try {
    const bild = new Image();
    bild.src = url;
    await bild.decode();
    const faktor = Math.min(1, BILD_KANTE / Math.max(bild.naturalWidth, bild.naturalHeight));
    const flaeche = document.createElement('canvas');
    flaeche.width = Math.max(1, Math.round(bild.naturalWidth * faktor));
    flaeche.height = Math.max(1, Math.round(bild.naturalHeight * faktor));
    const stift = flaeche.getContext('2d');
    stift.fillStyle = 'white'; // durchsichtige Stellen waeren in JPEG schwarz
    stift.fillRect(0, 0, flaeche.width, flaeche.height);
    stift.drawImage(bild, 0, 0, flaeche.width, flaeche.height);
    const blob = await new Promise((ok) => flaeche.toBlob(ok, 'image/jpeg', BILD_GUETE));
    flaeche.width = 0; // gibt auf dem iPhone den Speicher sofort frei
    if (!blob) throw new Error();
    return blob;
  } catch {
    throw new Error(`„${datei.name}“ lässt sich nicht als Bild öffnen.`);
  } finally { URL.revokeObjectURL(url); }
}

async function bereiteVor(datei) {
  if (datei.type === 'application/pdf' || /\.pdf$/i.test(datei.name)) {
    if (datei.size > DATEI_MAX) throw new Error(`„${datei.name}“ ist zu groß. Möglich sind höchstens 15 MB.`);
    return { blob: new Blob([datei], { type: 'application/pdf' }), name: datei.name };
  }
  if (datei.type && !datei.type.startsWith('image/')) throw new Error(`„${datei.name}“ geht nicht. Möglich sind Bilder und PDF.`);
  return { blob: await verkleinere(datei), name: `${datei.name.replace(/\.[^.]*$/, '') || 'Bild'}.jpg` };
}

function anhangZeile(f, entferne) {
  const oeffne = h('button', { class: 'liste', type: 'button', onclick: () => (f.oeffne || (() => zeigeAnhang(f)))() },
    istBild(f) && (f.url || !f.oeffne) && (f.url || !offline.an) ? h('img', { class: 'vorschau', src: f.url || `/api/files/${f.id}`, alt: '', loading: 'lazy' }) : h('span', { class: 'vorschau' }, symbol('dokument')),
    h('span', { class: 'eintrag' }, h('b', {}, f.name), h('small', {}, `${istBild(f) ? 'Bild' : 'PDF'}, ${groesse(f.size)}`)));
  return h('li', { class: 'anhang' }, oeffne, entferne && h('button', { class: 'mehr', type: 'button', 'aria-label': `${f.name} entfernen`, onclick: entferne }, symbol('weg')));
}

// Feld im Termindialog. Hochgeladen wird erst beim Speichern, werte() liefert dann die Nummern.
// Mit "lade" (Safe) laedt der Aufrufer selbst hoch, werte() liefert dann die Dateien.
function anhangFeld(vorhanden, { titel = 'Anhänge', lade: ladeHoch = null, beiAuswahl = null } = {}) {
  const dateien = [...vorhanden];
  const liste = h('ul', { class: 'zeilen' });
  const stand = h('small', { role: 'status' });
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const hinweis = h('small', {});
  const wahl = h('input', { type: 'file', multiple: true, accept: 'image/*,application/pdf', class: 'verdeckt', 'aria-label': 'Foto oder PDF hinzufügen', onclick: beiAuswahl, onchange: async () => {
    const neue = [...wahl.files];
    wahl.value = '';
    fehler.textContent = '';
    wahl.disabled = true;
    const probleme = [];
    for (const datei of neue) {
      if (dateien.length >= ANHAENGE_MAX) { probleme.push(`Höchstens ${ANHAENGE_MAX} Anhänge sind möglich.`); break; }
      stand.textContent = 'Wird vorbereitet …';
      try {
        const { blob, name } = await bereiteVor(datei);
        dateien.push({ blob, name, type: blob.type, size: blob.size, url: URL.createObjectURL(blob) });
      } catch (err) { probleme.push(err.message); }
      zeichne();
    }
    fehler.textContent = probleme.join(' ');
    stand.textContent = '';
    wahl.disabled = false;
  } });
  const knopf = h('label', { class: 'knopf breit datei' }, symbol('klammer'), 'Foto oder PDF hinzufügen', wahl);
  function zeichne() {
    liste.hidden = !dateien.length;
    knopf.hidden = dateien.length >= ANHAENGE_MAX;
    ersetze(liste, dateien.map((f) => anhangZeile(f, () => { dateien.splice(dateien.indexOf(f), 1); if (f.url) URL.revokeObjectURL(f.url); zeichne(); })));
  }
  zeichne();
  return {
    feld: h('fieldset', { class: 'anhaenge' }, h('legend', {}, titel), liste, knopf, stand, hinweis, fehler),
    hinweis: (text) => { hinweis.textContent = text; },
    raeumeAuf: () => { for (const f of dateien) if (f.url) URL.revokeObjectURL(f.url); },
    async werte() {
      if (wahl.disabled) throw new Error('Die Anhänge werden noch vorbereitet. Bitte gleich noch einmal speichern.');
      const offen = dateien.filter((f) => !f.id);
      try {
        for (const [n, f] of offen.entries()) {
          stand.textContent = offen.length === 1 ? 'Anhang wird hochgeladen …' : `Anhang ${n + 1} von ${offen.length} wird hochgeladen …`;
          // Klappt das Speichern danach nicht, muss diese Datei nicht noch einmal hoch.
          if (ladeHoch) await ladeHoch(f);
          else f.id = (await api('POST', 'files', f.blob, { 'X-Dateiname': encodeURIComponent(f.name) })).id;
        }
      } finally { stand.textContent = ''; }
      return ladeHoch ? dateien : dateien.map((f) => f.id);
    },
  };
}

// Laedt die Datei vorab: Das iPhone erlaubt Teilen nur unmittelbar nach dem Antippen.
// Liefert die Datei und einen Knopf, der je nach Geraet teilt oder herunterlaedt.
function ladeAnhang(f, fehler, attribute, ...inhalt) {
  let datei = null;
  const sichern = h('a', { href: f.url || `/api/files/${f.id}`, download: f.name });
  const knopf = h('button', { type: 'button', disabled: true, ...attribute, onclick: async () => {
    if (!navigator.canShare?.({ files: [datei] })) return sichern.click();
    try { await navigator.share({ files: [datei] }); } catch (err) { if (err.name !== 'AbortError') fehler.textContent = 'Teilen hat nicht geklappt.'; }
  } }, inhalt);
  const blob = (async () => {
    const b = f.blob || await fetch(f.url || `/api/files/${f.id}`).then((r) => { if (!r.ok) throw new Error(); return r.blob(); });
    datei = new File([b], f.name, { type: f.type });
    knopf.disabled = false;
    return b;
  })();
  blob.catch(() => { fehler.textContent = 'Der Anhang konnte nicht geladen werden. Prüfe deine Verbindung.'; });
  return { knopf, blob };
}

function zeigeAnhang(f) {
  if (offline.an && !f.blob) return melde('Anhänge lassen sich nur mit Verbindung öffnen.');
  if (!istBild(f)) return zeigePdf(f);
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const { knopf } = ladeAnhang(f, fehler, { class: 'knopf breit' }, 'Teilen oder sichern');
  dialog(f.name, [h('img', { class: 'grossbild', src: f.url || `/api/files/${f.id}`, alt: f.name }), knopf, fehler], 'Schließen');
}

// ---------- PDF ----------
// Eigene Anzeige mit PDF.js. Die des Systems hat in der installierten App keinen Weg zurueck.
const PDFJS = '/pdfjs/';
const STUFEN = [1, 1.5, 2, 3];
const FLAECHE_MAX = 8e6; // Pixel je Seite, mehr verkraften aeltere Geraete nicht

async function zeigePdf(f) {
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const stand = h('span', { role: 'status' }, 'Wird geladen …');
  const { knopf: teilen, blob } = ladeAnhang(f, fehler, { class: 'mehr', 'aria-label': 'Teilen oder sichern' }, symbol('teilen'));
  let stufe = 0;
  const zoom = (n) => { stufe += n; stelleEin(); };
  const kleiner = h('button', { class: 'mehr', type: 'button', 'aria-label': 'Verkleinern', disabled: true, onclick: () => zoom(-1) }, symbol('minus'));
  const groesser = h('button', { class: 'mehr', type: 'button', 'aria-label': 'Vergrößern', disabled: true, onclick: () => zoom(1) }, symbol('plus'));
  const blatt = h('div', { class: 'pdfseiten' });
  const d = dialog(f.name, [fehler, blatt], 'Schließen');
  d.classList.add('ganz');
  d.querySelector('.kopf').append(h('div', { class: 'pdfleiste' }, kleiner, stand, groesser, teilen));

  let auftrag = null;
  let zu = false;
  const seiten = [];
  // Gezeichnet wird nur, was in der Naehe des sichtbaren Bereichs liegt. Der Rest gibt seinen Speicher frei.
  const nah = new IntersectionObserver((liste) => { for (const e of liste) { const s = seiten[e.target.dataset.nr - 1]; s.nah = e.isIntersecting; zeichne(s); } }, { root: d, rootMargin: '100% 0px' });
  d.addEventListener('close', () => { zu = true; nah.disconnect(); for (const s of seiten) { s.arbeit?.cancel(); s.flaeche.width = 0; } auftrag?.destroy(); });

  async function zeichne(s) {
    const breite = s.nah && !zu ? s.rahmen.clientWidth : 0;
    if (breite === s.gezeichnet) return;
    s.gezeichnet = breite;
    s.arbeit?.cancel();
    if (!breite) { s.flaeche.width = s.flaeche.height = 0; return; }
    const seite = await s.seite();
    if (s.gezeichnet !== breite) return;
    const eins = seite.getViewport({ scale: 1 });
    const genau = breite / eins.width * Math.min(devicePixelRatio || 1, 2);
    const viewport = seite.getViewport({ scale: Math.min(genau, Math.sqrt(FLAECHE_MAX / (eins.width * eins.height))) });
    // Erst fertig zeichnen, dann austauschen, sonst blitzt die Seite beim Vergroessern weiss auf.
    const neu = h('canvas', { width: Math.floor(viewport.width), height: Math.floor(viewport.height), role: 'img', 'aria-label': `Seite ${s.nr}` });
    s.arbeit = seite.render({ canvas: neu, viewport });
    try {
      await s.arbeit.promise;
      s.flaeche.replaceWith(neu);
      s.flaeche.width = 0;
      s.flaeche = neu;
    } catch (err) { if (err.name !== 'RenderingCancelledException') fehler.textContent = `Seite ${s.nr} lässt sich nicht anzeigen.`; }
  }
  function stelleEin() {
    const vorher = blatt.scrollHeight;
    const oben = d.scrollTop;
    for (const s of seiten) s.rahmen.style.width = `${STUFEN[stufe] * 100}%`;
    kleiner.disabled = stufe === 0;
    groesser.disabled = stufe === STUFEN.length - 1;
    d.scrollTop = oben * blatt.scrollHeight / vorher;
    for (const s of seiten) zeichne(s);
  }
  const zaehle = () => {
    const mitte = d.getBoundingClientRect().top + d.clientHeight / 2;
    const s = seiten.find((x) => x.rahmen.getBoundingClientRect().bottom >= mitte) || seiten.at(-1);
    const text = `Seite ${s.nr} von ${seiten.length}`;
    if (stand.textContent !== text) stand.textContent = text;
  };

  let daten;
  try { daten = await (await blob).arrayBuffer(); } catch { stand.textContent = ''; return; }
  try {
    const pdfjs = await import(`${PDFJS}pdf.min.mjs`);
    if (zu) return;
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`;
    auftrag = pdfjs.getDocument({ data: daten, cMapUrl: `${PDFJS}cmaps/`, cMapPacked: true, standardFontDataUrl: `${PDFJS}standard_fonts/`, wasmUrl: `${PDFJS}wasm/`, isEvalSupported: false });
    const pdf = await auftrag.promise;
    const erste = (await pdf.getPage(1)).getViewport({ scale: 1 });
    if (zu) return;
    for (let nr = 1; nr <= pdf.numPages; nr++) {
      const flaeche = h('canvas', { width: 0, height: 0 });
      const rahmen = h('div', { class: 'pdfseite', 'data-nr': nr }, flaeche);
      rahmen.style.aspectRatio = `${erste.width} / ${erste.height}`;
      const s = { nr, rahmen, flaeche, nah: false, gezeichnet: 0, seite: async () => {
        const seite = await pdf.getPage(nr);
        const v = seite.getViewport({ scale: 1 });
        rahmen.style.aspectRatio = `${v.width} / ${v.height}`;
        return seite;
      } };
      seiten.push(s);
      blatt.append(rahmen);
      nah.observe(rahmen);
    }
    d.addEventListener('scroll', zaehle, { passive: true });
    zaehle();
    stelleEin();
  } catch (err) {
    if (zu) return;
    stand.textContent = '';
    fehler.textContent = err.name === 'PasswordException' ? 'Dieses PDF ist mit einem Passwort geschützt. Über das Teilen-Symbol oben kannst du es in einer anderen App öffnen.'
      : 'Dieses PDF lässt sich hier nicht anzeigen. Über das Teilen-Symbol oben kannst du es in einer anderen App öffnen.';
  }
}
