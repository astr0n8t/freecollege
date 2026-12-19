// Sanity checks for the catalog and the scheduler. Run: node scripts/test.js
'use strict';
const assert = require('assert');
const path = require('path');
const S = require('../js/schedule.js');
const data = require(path.join(__dirname, '..', 'data', 'catalog.json'));
const { courses, groups, degrees } = data;

// Catalog integrity
for (const [id, c] of Object.entries(courses)) {
  assert(c.title && c.units > 0, `${id}: needs title and units`);
  for (const p of c.prereqs) assert(courses[p], `${id}: unknown prereq ${p}`);
  assert(c.ocw || (c.ext && c.ext.length), `${id}: needs an OCW slug or an external link`);
  if (c.ocw) assert(/^[a-z0-9-]+$/.test(c.ocw), `${id}: bad OCW slug ${c.ocw}`);
  if (c.yt) assert(/^PL[\w-]+$/.test(c.yt), `${id}: bad playlist id ${c.yt}`);
  if (c.videoPath) assert(/^[a-z0-9_\/-]+\/$/.test(c.videoPath), `${id}: bad videoPath`);
}
const resolve = (g) => (typeof g === 'string' ? groups[g] : g);
for (const d of degrees) {
  for (const g of d.groups.map(resolve)) {
    assert(g, `${d.id}: unknown group`);
    for (const id of g.courses) assert(courses[id], `${d.id}/${g.name}: unknown course ${id}`);
    if (g.choose) assert(g.choose <= g.courses.length, `${d.id}/${g.name}: choose > options`);
  }
}

// Scheduler: every degree schedules fully, prerequisites respected
for (const d of degrees) {
  const ids = [...new Set(d.groups.map(resolve).flatMap((g) => g.courses.slice(0, g.choose || g.courses.length)))];
  const closed = S.closePrereqs(ids, courses, new Set()).ids;
  for (const maxConcurrent of [1, 2, 4]) {
    const r = S.schedule(closed, courses, { hoursPerWeek: 15, maxConcurrent, depth: 0.7 });
    assert.strictEqual(r.unscheduled.length, 0, `${d.id}: unscheduled ${r.unscheduled}`);
    const at = Object.fromEntries(r.items.map((i) => [i.id, i]));
    for (const it of r.items) {
      for (const p of courses[it.id].prereqs) {
        if (at[p]) assert(at[p].end <= it.start + 1e-9, `${d.id}: ${it.id} starts before ${p} ends`);
      }
    }
    // Total work time must equal total hours / weekly hours (no idle time when work is available is not guaranteed, so >=)
    assert(r.workWeeks + 1e-6 >= r.totalHours / 15, `${d.id}: finished impossibly fast`);
    const weekly = S.weeklyBreakdown(r, 8);
    const sum = weekly.reduce((s, w) => s + (w ? Object.values(w).reduce((a, b) => a + b, 0) : 0), 0);
    assert(Math.abs(sum - r.totalHours) < 1e-6, `${d.id}: weekly hours ${sum} != ${r.totalHours}`);
    weekly.forEach((w) => w && assert(Object.values(w).reduce((a, b) => a + b, 0) <= 15 + 1e-6, 'week over budget'));
  }
}

// Rest weeks
assert.strictEqual(S.toCalendarWeeks(8, 8), 8);
assert.strictEqual(S.toCalendarWeeks(8.5, 8), 9.5);
assert.strictEqual(S.toCalendarWeeks(17, 8), 19);
assert.strictEqual(S.toCalendarWeeks(5, 0), 5);

// Done courses satisfy prerequisites and are not re-added
const c2 = S.closePrereqs(['6.046J'], courses, new Set(['6.006', '6.042J']));
assert.deepStrictEqual(c2.ids, ['6.046J']);

console.log(`OK: ${Object.keys(courses).length} courses, ${degrees.length} degrees`);
