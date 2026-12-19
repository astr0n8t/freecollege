// Checks every OCW course link in the catalog. Run: node scripts/check-links.js
'use strict';
const data = require('../data/catalog.json');
(async () => {
  let bad = 0;
  for (const [id, c] of Object.entries(data.courses)) {
    if (!c.ocw) continue;
    const url = `https://ocw.mit.edu/courses/${c.ocw}/`;
    let status;
    try { status = (await fetch(url, { redirect: 'follow' })).status; } catch (e) { status = e.message; }
    if (status !== 200) bad++;
    console.log(`${status === 200 ? 'ok ' : 'BAD'} ${id.padEnd(8)} ${status} ${url}`);
  }
  process.exitCode = bad ? 1 : 0;
})();
