'use strict';
const TAG = 24 * 3600 * 1000;
const VON_HAND = 'manuell';
const VOR_AUFRAEUMEN = 'vor-aufraeumen';
const VOR_WIEDERHERSTELLUNG = 'vor-wiederherstellung';
// Zeigt, wie die Backups aussehen. Gesichert wird in der Demo nichts.
function demoBackup() {
  const nacht = new Date(); nacht.setHours(3, 0, 4, 0); if (nacht > new Date()) nacht.setTime(nacht - TAG);
  const liste = [...Array(7)].map((_, i) => ({ name: new Date(nacht - i * TAG).toISOString().slice(0, 10), createdAt: nacht - i * TAG, size: 4.2e6 - i * 31e3 }));
  const sichere = async (name) => { const alt = liste.findIndex((b) => b.name === name); if (alt >= 0) liste.splice(alt, 1); liste.unshift({ name, createdAt: Date.now(), size: 4.2e6 }); };
  return { sichere, routen: {
    'GET /api/backup': { admin: true, lauf: () => ({ backup: { list: liste.map((b) => ({ ...b, manual: b.name === VON_HAND, beforeCleanup: b.name === VOR_AUFRAEUMEN, beforeRestore: false })), problem: null, nas: null } }) },
    'POST /api/backup': { admin: true, async lauf() { await sichere(VON_HAND); return {}; } },
  } };
}
module.exports = { demoBackup, VOR_AUFRAEUMEN, VOR_WIEDERHERSTELLUNG };
