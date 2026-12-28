'use strict';
const crypto = require('node:crypto');
const { ApiFehler, datum } = require('./pruefe.js');
const { tageZwischen } = require('./zeit.js');

// Dokumentensafe. Verschluesselt wird auf dem Geraet (public/safe.js). Der Server verwahrt nur, was er nicht lesen kann:
// den Safe-Schluessel, verpackt je Person und einmal fuer den Notfallcode, dazu Angaben und Dateien als Chiffrat.
const EINLADUNG_MS = 24 * 3600 * 1000;
const RUNDEN_MIN = 600000;
const DOKUMENTE_MAX = 500;
const DATEIEN_MAX = 10;
const CHIFFRAT = 'application/octet-stream';
// Monate vor dem Ablauf, an denen erinnert wird.
const ERINNERUNGEN = ['3,1', '1'];
const base64 = (wert, von, bis = von) => typeof wert === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(wert) && wert.length % 4 === 0
  && ((n) => n >= von && n <= bis)(Buffer.from(wert, 'base64').length);

function safeRouten({ db, live, anhaenge, bestaetige }) {
  const eigener = db.prepare("SELECT * FROM safe_keys WHERE kind = 'member' AND member_id = ?");
  const einladung = db.prepare("SELECT * FROM safe_keys WHERE kind = 'invite' AND member_id = ? AND expires_at > ?");
  const notfall = db.prepare("SELECT * FROM safe_keys WHERE kind = 'recovery'");
  const dateienVon = db.prepare('SELECT file_id AS id FROM safe_files WHERE doc_id = ? ORDER BY file_id');
  const eigenePasskeys = db.prepare('SELECT p.id AS nummer, p.credential_id AS id, s.salt, s.data FROM passkeys p LEFT JOIN safe_passkeys s ON s.passkey_id = p.id WHERE p.member_id = ? ORDER BY p.id');
  const entferntePasskeys = db.prepare('DELETE FROM safe_passkeys WHERE passkey_id IN (SELECT id FROM passkeys WHERE member_id = ?)');
  const safe = () => db.prepare('SELECT * FROM safe').get();
  const erwachsen = (ich) => !ich.is_child && ich.password !== null;
  const verwaltet = (ich) => ich.role === 'admin' && erwachsen(ich);
  const hatZugang = (ich) => erwachsen(ich) && Boolean(eigener.get(ich.id));
  const eingeladen = (ich) => erwachsen(ich) && Boolean(einladung.get(ich.id, Date.now()));
  const gibtEsNicht = () => new ApiFehler(404, 'Nicht gefunden.');
  const zuschauer = () => db.prepare("SELECT id FROM members WHERE role = 'admin' OR id IN (SELECT member_id FROM safe_keys)").all().map((m) => m.id);
  const geaendert = (vorher = []) => { live.melde('safe', [...new Set([...vorher, ...zuschauer()])]); return {}; };
  const hash = (nachweis) => crypto.createHash('sha256').update(String(nachweis)).digest();

  // Den Nachweis kann nur berechnen, wer den Safe-Schluessel hat. So genuegt ein offenes Handy ohne Safe-Passwort weder zum Laden noch zum Loeschen.
  function pruefeNachweis(nachweis) {
    const s = safe();
    if (!s || !base64(nachweis, 32) || !crypto.timingSafeEqual(hash(nachweis), Buffer.from(s.proof_hash, 'hex'))) throw new ApiFehler(409, 'Der Safe ist nicht mehr offen. Bitte öffne ihn neu.');
  }
  function offen(ctx) {
    if (!hatZugang(ctx.sitzung.member)) throw gibtEsNicht();
    pruefeNachweis(ctx.nachweis);
  }
  function lesePaket(p) {
    if (!p || !base64(p.salt, 16) || !Number.isInteger(p.rounds) || p.rounds < RUNDEN_MIN || p.rounds > 10e6 || !base64(p.data, 60)) throw new ApiFehler(400, 'Ungültige Daten.');
    return [p.salt, p.rounds, p.data];
  }
  function setzePaket(art, person, p, bis = null) {
    const werte = lesePaket(p);
    db.prepare('DELETE FROM safe_keys WHERE kind = ? AND member_id IS ?').run(art, person);
    db.prepare('INSERT INTO safe_keys (kind, member_id, salt, rounds, data, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(art, person, ...werte, bis, Date.now());
  }
  const holeDokument = (id) => { const d = db.prepare('SELECT * FROM safe_docs WHERE id = ?').get(id); if (!d) throw new ApiFehler(404, 'Dieses Dokument gibt es nicht mehr.'); return d; };

  // Erlaubt ist, was schon am Dokument haengt oder selbst fuer den Safe hochgeladen und noch nirgends verwendet wurde.
  function pruefeDateien(ids, ich, docId = 0) {
    if (!Array.isArray(ids) || !ids.every(Number.isInteger)) throw new ApiFehler(400, 'Ungültige Daten.');
    const liste = [...new Set(ids)];
    if (liste.length > DATEIEN_MAX) throw new ApiFehler(400, `Höchstens ${DATEIEN_MAX} Dateien sind möglich.`);
    const frei = db.prepare('SELECT 1 FROM files WHERE id = ? AND uploaded_by = ? AND type = ? AND id NOT IN (SELECT file_id FROM safe_files)');
    const meine = new Set(dateienVon.all(docId).map((f) => f.id));
    if (!liste.every((id) => meine.has(id) || frei.get(id, ich.id, CHIFFRAT))) throw new ApiFehler(409, 'Eine Datei ist nicht mehr da. Bitte füge sie noch einmal hinzu.');
    return liste;
  }
  function setzeDateien(docId, ids) {
    const bisher = dateienVon.all(docId).map((f) => f.id);
    db.prepare('DELETE FROM safe_files WHERE doc_id = ?').run(docId);
    for (const id of ids) db.prepare('INSERT INTO safe_files (doc_id, file_id) VALUES (?, ?)').run(docId, id);
    return bisher.filter((id) => !ids.includes(id));
  }
  const leseDaten = (wert) => { if (!base64(wert, 30, 24000)) throw new ApiFehler(400, 'Die Angaben sind zu lang.'); return wert; };

  // Aeltere, noch geoeffnete Apps schicken kein Ablaufdatum mit, dann bleibt es beim Bisherigen.
  function leseAblauf(d, alt = { expires: null, remind: null, remind_since: 0 }) {
    if (d.expires === undefined) return [alt.expires, alt.remind, alt.remind_since];
    const expires = d.expires ? datum(d.expires) : null;
    if (d.expires && !expires) throw new ApiFehler(400, 'Bitte ein gültiges Datum wählen.');
    const remind = expires && d.remind ? d.remind : null;
    if (remind && !ERINNERUNGEN.includes(remind)) throw new ApiFehler(400, 'Diese Erinnerung gibt es nicht.');
    return [expires, remind, expires === alt.expires && remind === alt.remind ? alt.remind_since : Date.now()];
  }

  return {
    // Wer weder Zugang noch Einladung hat und nicht verwaltet, erfaehrt nicht einmal, dass es einen Safe gibt.
    'GET /api/safe': { lauf(ctx) {
      const ich = ctx.sitzung.member;
      const da = Boolean(safe());
      const sichtbar = verwaltet(ich) || (da && (hatZugang(ich) || eingeladen(ich)));
      return { safe: sichtbar ? { exists: da, access: da && hatZugang(ich), invited: da && eingeladen(ich), passkey: da && hatZugang(ich) && eigenePasskeys.all(ich.id).some((p) => p.data) } : null };
    } },

    'POST /api/safe': { admin: true, lauf(ctx) {
      const ich = ctx.sitzung.member;
      const { proof, key, recovery } = ctx.daten;
      if (!erwachsen(ich)) throw gibtEsNicht();
      if (!base64(proof, 32)) throw new ApiFehler(400, 'Ungültige Daten.');
      db.transaktion(() => {
        if (safe()) throw new ApiFehler(409, 'Der Safe ist schon eingerichtet.');
        db.prepare('INSERT INTO safe (id, proof_hash, created_at) VALUES (1, ?, ?)').run(hash(proof).toString('hex'), Date.now());
        setzePaket('member', ich.id, key);
        setzePaket('recovery', null, recovery);
      });
      return geaendert();
    } },

    // Das verpackte Paket. Den Notfallcode darf auch benutzen, wer die Familie verwaltet und noch keinen Zugang hat.
    'GET /api/safe/key': { lauf(ctx) {
      const ich = ctx.sitzung.member;
      const art = ctx.query.get('kind');
      const p = !erwachsen(ich) ? null : art === 'member' ? eigener.get(ich.id) : art === 'invite' ? einladung.get(ich.id, Date.now())
        : art === 'recovery' && (hatZugang(ich) || verwaltet(ich)) ? notfall.get() : null;
      if (!p) throw art === 'invite' ? new ApiFehler(404, 'Die Einladung ist abgelaufen. Lass dir einen neuen Code geben.') : gibtEsNicht();
      return { key: { salt: p.salt, rounds: p.rounds, data: p.data } };
    } },

    // Eigenes Safe-Passwort setzen: nach einer Einladung, mit dem Notfallcode oder beim Aendern.
    'PUT /api/safe/key': { lauf(ctx) {
      const ich = ctx.sitzung.member;
      if (!hatZugang(ich) && !eingeladen(ich) && !verwaltet(ich)) throw gibtEsNicht();
      pruefeNachweis(ctx.nachweis);
      db.transaktion(() => {
        setzePaket('member', ich.id, ctx.daten.key);
        db.prepare("DELETE FROM safe_keys WHERE kind = 'invite' AND member_id = ?").run(ich.id);
      });
      return geaendert();
    } },
    // Oeffnen mit Passkey, zusaetzlich zum Safe-Passwort. Ohne den Passkey ist das Paket wertlos.
    'GET /api/safe/passkeys': { lauf(ctx) {
      const ich = ctx.sitzung.member;
      if (!hatZugang(ich)) throw gibtEsNicht();
      return { passkeys: eigenePasskeys.all(ich.id).map(({ id, salt, data }) => ({ id, key: data ? { salt, data } : null })) };
    } },
    'POST /api/safe/passkeys': { lauf(ctx) {
      offen(ctx);
      const { id, key } = ctx.daten;
      const p = eigenePasskeys.all(ctx.sitzung.member.id).find((x) => x.id === id);
      if (!p) throw new ApiFehler(409, 'Diesen Passkey gibt es in der App nicht mehr. Richte ihn unter „Ich“ neu ein.');
      if (!key || !base64(key.salt, 16) || !base64(key.data, 60)) throw new ApiFehler(400, 'Ungültige Daten.');
      db.prepare('INSERT OR REPLACE INTO safe_passkeys (passkey_id, salt, data, created_at) VALUES (?, ?, ?, ?)').run(p.nummer, key.salt, key.data, Date.now());
      return geaendert();
    } },
    'DELETE /api/safe/passkeys': { lauf(ctx) {
      offen(ctx);
      entferntePasskeys.run(ctx.sitzung.member.id);
      return geaendert();
    } },
    'PUT /api/safe/recovery': { lauf(ctx) {
      offen(ctx);
      db.transaktion(() => setzePaket('recovery', null, ctx.daten.key));
      return {};
    } },

    'GET /api/safe/access': { lauf(ctx) {
      offen(ctx);
      const jetzt = Date.now();
      return { access: db.prepare('SELECT * FROM members WHERE is_child = 0 AND password IS NOT NULL ORDER BY id').all()
        .map((m) => ({ id: m.id, state: eigener.get(m.id) ? 'member' : einladung.get(m.id, jetzt) ? 'invited' : 'none' })) };
    } },
    'POST /api/safe/access': { lauf(ctx) {
      offen(ctx);
      const m = Number.isInteger(ctx.daten.memberId) && db.prepare('SELECT * FROM members WHERE id = ?').get(ctx.daten.memberId);
      if (!m || !erwachsen(m)) throw new ApiFehler(400, 'Einladen kannst du nur Erwachsene mit eigener Anmeldung.');
      if (eigener.get(m.id)) throw new ApiFehler(409, 'Diese Person hat schon Zugang.');
      db.transaktion(() => setzePaket('invite', m.id, ctx.daten.key, Date.now() + EINLADUNG_MS));
      return geaendert();
    } },
    'DELETE /api/safe/access/:id': { lauf(ctx) {
      offen(ctx);
      if (ctx.id === ctx.sitzung.member.id) throw new ApiFehler(409, 'Den eigenen Zugang kannst du nicht entziehen.');
      const vorher = zuschauer();
      db.transaktion(() => {
        db.prepare("DELETE FROM safe_keys WHERE kind IN ('member', 'invite') AND member_id = ?").run(ctx.id);
        entferntePasskeys.run(ctx.id);
      });
      return geaendert(vorher);
    } },

    'GET /api/safe/docs': { lauf(ctx) {
      offen(ctx);
      return { docs: db.prepare('SELECT id, uid, data, version FROM safe_docs ORDER BY id').all().map((d) => ({ ...d })) };
    } },
    'POST /api/safe/docs': { lauf(ctx) {
      offen(ctx);
      const { uid, data, files } = ctx.daten;
      if (typeof uid !== 'string' || !/^[0-9a-f]{32}$/.test(uid)) throw new ApiFehler(400, 'Ungültige Daten.');
      leseDaten(data);
      const id = db.transaktion(() => {
        if (db.prepare('SELECT count(*) AS n FROM safe_docs').get().n >= DOKUMENTE_MAX) throw new ApiFehler(400, `Mehr als ${DOKUMENTE_MAX} Dokumente passen nicht in den Safe.`);
        if (db.prepare('SELECT 1 FROM safe_docs WHERE uid = ?').get(uid)) throw new ApiFehler(409, 'Dieses Dokument ist schon gespeichert.');
        const ids = pruefeDateien(files, ctx.sitzung.member);
        const neu = db.prepare('INSERT INTO safe_docs (uid, data, version, updated_at, expires, remind, remind_since) VALUES (?, ?, 1, ?, ?, ?, ?)').run(uid, data, Date.now(), ...leseAblauf(ctx.daten)).lastInsertRowid;
        setzeDateien(neu, ids);
        return neu;
      });
      geaendert();
      return { id };
    } },
    'PUT /api/safe/docs/:id': { lauf(ctx) {
      offen(ctx);
      const { data, files, version } = ctx.daten;
      leseDaten(data);
      const entfernt = db.transaktion(() => {
        const alt = holeDokument(ctx.id);
        if (alt.version !== version) throw new ApiFehler(409, 'Jemand hat dieses Dokument inzwischen geändert. Bitte öffne es neu.');
        const ids = pruefeDateien(files, ctx.sitzung.member, alt.id);
        db.prepare('UPDATE safe_docs SET data = ?, version = version + 1, updated_at = ?, expires = ?, remind = ?, remind_since = ? WHERE id = ?').run(data, Date.now(), ...leseAblauf(ctx.daten, alt), alt.id);
        return setzeDateien(alt.id, ids);
      });
      anhaenge.loescheUnbenutzte(entfernt);
      return geaendert();
    } },
    'DELETE /api/safe/docs/:id': { lauf(ctx) {
      offen(ctx);
      const d = holeDokument(ctx.id);
      const dateien = dateienVon.all(d.id).map((f) => f.id);
      db.prepare('DELETE FROM safe_docs WHERE id = ?').run(d.id);
      anhaenge.loescheUnbenutzte(dateien);
      return geaendert();
    } },

    'POST /api/safe/files': { datei: true, async lauf(ctx) {
      offen(ctx);
      return { id: await anhaenge.speichereChiffrat(ctx.req, ctx.sitzung.member.id) };
    } },
    'GET /api/safe/files/:id': { async lauf(ctx) {
      offen(ctx);
      if (!db.prepare('SELECT 1 FROM safe_files WHERE file_id = ?').get(ctx.id)) throw gibtEsNicht();
      return anhaenge.liefere(ctx.id);
    } },

    // Letzter Ausweg, wenn alle Safe-Passwoerter und der Notfallcode weg sind.
    'POST /api/safe/reset': { admin: true, async lauf(ctx) {
      await bestaetige(ctx, ctx.daten.password);
      const vorher = zuschauer();
      const dateien = db.prepare('SELECT file_id AS id FROM safe_files').all().map((f) => f.id);
      db.transaktion(() => db.exec('DELETE FROM safe_docs; DELETE FROM safe_passkeys; DELETE FROM safe_keys; DELETE FROM safe'));
      anhaenge.loescheUnbenutzte(dateien);
      console.log(`[Safe] geloescht von Person ${ctx.sitzung.member.id}`);
      return geaendert(vorher);
    } },
  };
}

// Derselbe Tag einige Monate frueher. Gibt es ihn nicht, der letzte des Monats.
function monateVorher(tag, n) {
  const [j, m, t] = tag.split('-').map(Number);
  const letzter = new Date(Date.UTC(j, m - n, 0)).getUTCDate();
  return new Date(Date.UTC(j, m - 1 - n, Math.min(t, letzter))).toISOString().slice(0, 10);
}

// Quelle fuer erinnerung.js: um 8 Uhr an alle mit Zugang. Die Nachricht nennt nie, um welches Dokument es geht.
function safeErinnerung({ db }) {
  const alle = db.prepare('SELECT id, expires AS due_date, remind AS months, remind_since FROM safe_docs WHERE remind IS NOT NULL');
  const text = (n) => ({ title: 'Dokumentensafe', body: n === 1 ? 'Ein Dokument im Safe läuft bald ab.' : `${n} Dokumente im Safe laufen bald ab.`, pfad: '/?ansicht=infos&safe=1' });
  return {
    eintraege: { all: () => alle.all().flatMap((d) => d.months.split(',').map((n) => ({ ...d, remind: `d${tageZwischen(monateVorher(d.due_date, Number(n)), d.due_date)}-08:00` }))) },
    entfaellt: { get: () => false },
    personen: () => db.prepare("SELECT m.id FROM members m JOIN safe_keys k ON k.member_id = m.id AND k.kind = 'member' WHERE m.is_child = 0 AND m.password IS NOT NULL").all().map((m) => m.id),
    inhalt: () => text(1),
    // Mehrere am selben Tag kommen als eine Nachricht.
    buendel: (d, tag, zeit, person) => [zeit, person].join('|'),
    gebuendelt: text,
  };
}

module.exports = { safeRouten, safeErinnerung, monateVorher, CHIFFRAT };
