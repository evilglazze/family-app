'use strict';
// Kontakte aus dem Telefonbuch uebernehmen. Gelesen wird nur auf dem Geraet, der Server bekommt erst,
// was jemand speichert. Android (Chrome) zeigt das Telefonbuch direkt. Das iPhone erlaubt das Web-Apps
// nicht, dort geht es ueber eine Kontaktdatei (.vcf). Kann ein Browser es spaeter doch, erscheint der andere Knopf von selbst.
const KONTAKTE_JE_IMPORT = 100;
const kannTelefonbuch = () => 'contacts' in navigator && typeof navigator.contacts?.select === 'function';

// ---------- Lesen ----------
const einzeilig = (t, trenner = ', ') => String(t || '').split(/\s*[\r\n]+\s*/).map((x) => x.trim()).filter(Boolean).join(trenner);
// Ein Kontakt, wie ihn das Formular braucht. "mehr" zaehlt Nummern, fuer die kein Feld mehr da ist.
function alsKontakt({ name, tel, email, address, url = [] }) {
  const nummern = [];
  for (const t of tel.map((x) => einzeilig(x, ' ')).filter(Boolean)) if (!nummern.some((x) => x.replace(/[^\d+]/g, '') === t.replace(/[^\d+]/g, ''))) nummern.push(t);
  return {
    name: einzeilig(name, ' ').slice(0, 80), phone: (nummern[0] || '').slice(0, 40), phone2: (nummern[1] || '').slice(0, 40), mehr: Math.max(0, nummern.length - 2),
    email: email.map((x) => einzeilig(x, '')).find((x) => x.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)) || '', address: (address || '').slice(0, 200),
    website: url.map((x) => einzeilig(x, '')).map((x) => (/^https?:\/\//i.test(x) ? x : `https://${x}`)).find((x) => { try { const u = new URL(x); return x.length <= 500 && !/\s/.test(x) && /[^.]\.[^.]/.test(u.hostname) && !u.username; } catch { return false; } }) || '',
  };
}
const adresseText = (strasse, plz, ort, land) => [einzeilig(strasse), [plz, ort].map((x) => einzeilig(x, ' ')).filter(Boolean).join(' '), /^(de|deutschland|germany)?$/i.test(einzeilig(land)) ? '' : einzeilig(land)].filter(Boolean).join(', ');

// Liest vCards der Versionen 2.1, 3.0 und 4.0, mehrere je Datei. Fotos, Geburtstage und Notizen bleiben draussen.
function leseVcards(text) {
  // Aeltere Geraete schreiben "=C3=A4" und brechen solche Zeilen mit "=" am Ende um.
  const zeilen = [];
  let offen = false;
  for (const z of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    if (offen) zeilen[zeilen.length - 1] = zeilen.at(-1).slice(0, -1) + z;
    else if (/^[ \t]/.test(z) && zeilen.length) zeilen[zeilen.length - 1] += z.slice(1);
    else zeilen.push(z);
    offen = /^[^:]*QUOTED-PRINTABLE/i.test(zeilen.at(-1)) && zeilen.at(-1).endsWith('=');
  }
  const klar = (t) => t.replace(/\\([\\;:,nN])/g, (_, x) => (/n/i.test(x) ? '\n' : x));
  const teile = (t) => (t.match(/(?:\\.|[^;\\])*(?:;|$)/g) || []).map((x) => klar(x.replace(/;$/, '')).trim());
  const quoted = (t, zeichen) => {
    const bytes = [];
    for (let i = 0; i < t.length; i++) {
      const hex = t[i] === '=' && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3));
      if (hex) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; } else bytes.push(...new TextEncoder().encode(t[i]));
    }
    try { return new TextDecoder(zeichen || 'utf-8').decode(new Uint8Array(bytes)); } catch { return new TextDecoder().decode(new Uint8Array(bytes)); }
  };
  const ergebnis = [];
  let k = null;
  for (const zeile of zeilen) {
    const m = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:[^:;"]|"[^"]*")*)*):(.*)$/s.exec(zeile);
    if (!m) continue;
    const feld = m[1].toUpperCase();
    const zusatz = m[2].toUpperCase();
    if (feld === 'BEGIN' && /^vcard/i.test(m[3])) { k = { fn: '', n: '', org: '', tel: [], email: [], adr: [], url: [] }; continue; }
    if (!k) continue;
    if (feld === 'END') {
      const name = k.fn || k.n || k.org || k.tel[0]?.wert || k.email[0]?.wert;
      const erste = (liste) => [...liste.filter((x) => x.bevorzugt), ...liste.filter((x) => !x.bevorzugt)].map((x) => x.wert);
      if (name) ergebnis.push(alsKontakt({ name, tel: erste(k.tel), email: erste(k.email), address: erste(k.adr)[0], url: erste(k.url) }));
      k = null;
      continue;
    }
    const wert = /QUOTED-PRINTABLE/.test(zusatz) ? quoted(m[3], /CHARSET=([\w-]+)/.exec(zusatz)?.[1]) : m[3];
    const bevorzugt = /\bPREF\b/.test(zusatz);
    if (feld === 'FN') k.fn ||= klar(wert).trim();
    else if (feld === 'N') { const [nach, vor, mitte, davor, danach] = teile(wert); k.n ||= [davor, vor, mitte, nach, danach].filter(Boolean).join(' '); }
    else if (feld === 'ORG') k.org ||= teile(wert).filter(Boolean).join(', ');
    else if (feld === 'TEL' && !/\b(FAX|PAGER)\b/.test(zusatz)) k.tel.push({ wert: klar(wert).replace(/^tel:/i, '').replace(/;.*$/, '').trim(), bevorzugt });
    else if (feld === 'EMAIL') k.email.push({ wert: klar(wert).trim(), bevorzugt });
    else if (feld === 'URL') k.url.push({ wert: klar(wert).trim(), bevorzugt });
    else if (feld === 'ADR') {
      const [fach, extra, strasse, ort, , plz, land] = teile(wert);
      const adresse = adresseText([strasse, extra, fach].filter(Boolean).join('\n'), plz, ort, land);
      if (adresse) k.adr.push({ wert: adresse, bevorzugt });
    }
  }
  return ergebnis;
}

async function ausTelefonbuch() {
  const kann = await navigator.contacts.getProperties?.().catch(() => null);
  const gewaehlt = await navigator.contacts.select(['name', 'tel', 'email', 'address'].filter((x) => !kann || kann.includes(x)), { multiple: true });
  return gewaehlt.map((k) => {
    const a = k.address?.find((x) => x.city || x.addressLine?.length);
    return alsKontakt({ name: k.name?.find(Boolean) || k.tel?.[0] || k.email?.[0] || '', tel: k.tel || [], email: k.email || [], address: a && adresseText((a.addressLine || []).join('\n'), a.postalCode, a.city, a.country) });
  }).filter((k) => k.name);
}
async function ausDatei(datei) {
  if (datei.size > 20 * 1024 * 1024) throw new Error('Die Datei ist zu groß.');
  const roh = await datei.arrayBuffer();
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(roh); } catch { text = new TextDecoder('windows-1252').decode(roh); }
  const kontakte = leseVcards(text);
  if (!kontakte.length) throw new Error('In dieser Datei stehen keine Kontakte. Eine Kontaktdatei endet auf .vcf.');
  return kontakte;
}

// ---------- Oberflaeche ----------
const gibtKontakt = (name) => zustand.infos.contacts.some((k) => k.name.trim().toLocaleLowerCase('de') === name.toLocaleLowerCase('de'));

// Knopf ueber dem leeren Formular. Ein Kontakt fuellt das Formular, mehrere oeffnen eine Auswahl.
function telefonbuchFeld(fuelle, zuVielen) {
  const stand = h('p', { class: 'meldung', role: 'status', hidden: true });
  const fehler = h('p', { class: 'meldung fehler', role: 'alert' });
  const nimm = (kontakte) => {
    if (!kontakte.length) return; // abgebrochen
    if (kontakte.length > 1) return zuVielen(kontakte);
    const [k] = kontakte;
    fuelle(k);
    stand.hidden = false;
    stand.className = `meldung${gibtKontakt(k.name) ? ' warnung' : ''}`;
    stand.textContent = [gibtKontakt(k.name) && `„${k.name}“ gibt es schon, mit „Speichern“ entsteht ein zweiter Eintrag.`,
      k.mehr > 0 && `Es passen zwei Nummern, ${k.mehr === 1 ? 'eine weitere fehlt' : `${k.mehr} weitere fehlen`} hier.`, 'Noch nicht gespeichert, bitte prüfen.'].filter(Boolean).join(' ');
  };
  const versuche = async (el, hole) => {
    fehler.textContent = '';
    stand.hidden = true;
    el.disabled = true;
    try { nimm(await hole()); } catch (err) { fehler.textContent = err instanceof DOMException ? 'Das Telefonbuch ließ sich nicht öffnen.' : err.message; } finally { el.disabled = false; }
  };
  if (kannTelefonbuch()) {
    const knopf = h('button', { class: 'knopf breit', type: 'button', onclick: () => versuche(knopf, ausTelefonbuch) }, 'Aus Telefonbuch wählen');
    return h('div', { class: 'stapel telefonbuch' }, knopf, fehler, stand);
  }
  const wahl = h('input', { type: 'file', accept: '.vcf,text/vcard,text/x-vcard', class: 'verdeckt', 'aria-label': 'Kontaktdatei auswählen', onchange: () => {
    const [datei] = wahl.files;
    wahl.value = '';
    if (datei) versuche(wahl, () => ausDatei(datei));
  } });
  return h('div', { class: 'stapel telefonbuch' }, h('label', { class: 'knopf breit datei' }, wahl, 'Kontaktdatei auswählen'),
    h('p', { class: 'leise' }, istIos ? 'So kommt sie vom iPhone: In „Kontakte“ den Kontakt öffnen, „Kontakt teilen“ und „In Dateien sichern“ antippen.' : 'Viele Adressbücher können Kontakte als Datei speichern. Sie endet auf .vcf.'), fehler, stand);
}

function kontakteAuswahl(kontakte) {
  const liste = [...kontakte].sort((a, b) => a.name.localeCompare(b.name, 'de')).map((k) => ({ ...k, da: gibtKontakt(k.name) }));
  const vorab = liste.length <= 20;
  for (const k of liste) k.el = h('input', { type: 'checkbox', role: 'switch', class: 'schieber', checked: vorab && !k.da, 'aria-label': `${k.name} übernehmen`, onchange: () => zeichne() });
  const knopf = senden('');
  const hinweis = h('p', { class: 'leise', role: 'status' });
  const gewaehlt = () => liste.filter((k) => k.el.checked);
  const zeichne = () => {
    const n = gewaehlt().length;
    knopf.textContent = n ? `${n} ${n === 1 ? 'Kontakt' : 'Kontakte'} speichern` : 'Nichts ausgewählt';
    knopf.disabled = !n || n > KONTAKTE_JE_IMPORT;
    hinweis.textContent = n > KONTAKTE_JE_IMPORT ? `Auf einmal gehen höchstens ${KONTAKTE_JE_IMPORT}. Wähle einige ab.` : `${n} von ${liste.length} ausgewählt.`;
    alle.textContent = n ? 'Alle abwählen' : 'Alle auswählen';
  };
  const alle = h('button', { class: 'knopf breit', type: 'button', onclick: () => { const an = !gewaehlt().length; for (const k of liste) k.el.checked = an; zeichne(); } });
  const d = dialog('Kontakte übernehmen', formular([
    h('p', { class: 'leise' }, 'Noch ist nichts gespeichert. Ändern kannst du die Kontakte danach einzeln.'), alle, hinweis,
    h('ul', { class: 'zeilen' }, liste.map((k) => h('li', { class: 'art' }, h('label', { class: 'schalterzeile' },
      h('span', {}, k.name, h('small', {}, satz([k.phone || k.email || k.address, k.da && 'gibt es schon']))), k.el)))),
    nurErwachseneFeld(),
  ], knopf, async (f) => {
    const { contacts } = await api('POST', 'contacts/import', { adultsOnly: Boolean(f.adultsOnly), contacts: gewaehlt().map(({ name, phone, phone2, email, address, website }) => ({ name, phone, phone2, email, address, website })) });
    d.close();
    melde(`${contacts} ${contacts === 1 ? 'Kontakt' : 'Kontakte'} gespeichert.`);
    await lade('infos');
  }));
  zeichne();
}
