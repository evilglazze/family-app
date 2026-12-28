import { Buffer as B } from 'buffer/';
// Das Paket kennt base64url noch nicht.
const text = B.prototype.toString; const von = B.from;
B.prototype.toString = function (art, ...r) { return art === 'base64url' ? text.call(this, 'base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : text.call(this, art, ...r); };
B.from = (x, art, ...r) => (art === 'base64url' ? von(x.replace(/-/g, '+').replace(/_/g, '/'), 'base64') : von(x, art, ...r));
export const Buffer = B;
export const process = { env: {}, platform: 'demo' };
