'use strict';
module.exports = { sep: '/', join: (...t) => t.join('/').replace(/\/+/g, '/'), extname: (p) => /\.[^./]*$/.exec(p)?.[0] ?? '', relative: (a, b) => b.slice(a.length + 1), basename: (p) => p.split('/').pop() };
