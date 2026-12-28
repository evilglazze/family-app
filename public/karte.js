'use strict';
// Huelle um die Google-Karte der Familientafel. Nur diese Seite darf eine fremde Seite laden, und nur Google Maps.
// Start und Ziel stehen hinter dem #, so kommen sie in kein Zugriffsprotokoll des Servers oder Proxys.
// "output=embed" braucht keinen Schluessel, ist von Google aber nicht mehr beschrieben und kann wegfallen.
const angaben = new URLSearchParams(location.hash.slice(1));
const von = angaben.get('von');
const nach = angaben.get('nach');
if (von && nach) {
  const rahmen = document.createElement('iframe');
  rahmen.title = 'Route bei Google Maps';
  rahmen.referrerPolicy = 'no-referrer';
  // Die Karte darf Links in einem neuen Tab oeffnen, aber nicht die Tafel verlassen.
  rahmen.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  rahmen.src = `https://www.google.com/maps?${new URLSearchParams({ saddr: von, daddr: nach, dirflg: 'd', hl: 'de', output: 'embed' })}`;
  document.body.append(rahmen);
}
