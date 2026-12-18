// Pure scheduling logic: no DOM. Works in the browser (window.FCSchedule) and in Node (module.exports).
(function (root) {
  'use strict';

  const HOURS_PER_UNIT = 14; // MIT: 1 unit ≈ 1 hour/week over a ~14-week term

  function courseHours(course, depth) {
    return course.units * HOURS_PER_UNIT * depth;
  }

  // Add any prerequisites of `ids` that aren't done, recursively. Returns {ids, added}.
  function closePrereqs(ids, catalog, done) {
    const set = new Set(ids);
    const added = [];
    const stack = [...ids];
    while (stack.length) {
      const id = stack.pop();
      for (const p of (catalog[id] && catalog[id].prereqs) || []) {
        if (!set.has(p) && !done.has(p) && catalog[p]) {
          set.add(p);
          added.push(p);
          stack.push(p);
        }
      }
    }
    return { ids: [...set], added };
  }

  // Longest remaining chain of hours starting at each course (used to start bottleneck courses first).
  function criticalPath(ids, catalog, hours) {
    const inPlan = new Set(ids);
    const dependents = {};
    ids.forEach((id) => (dependents[id] = []));
    ids.forEach((id) => (catalog[id].prereqs || []).forEach((p) => inPlan.has(p) && dependents[p].push(id)));
    const memo = {};
    const visiting = new Set();
    function cp(id) {
      if (id in memo) return memo[id];
      if (visiting.has(id)) return 0; // cycle guard
      visiting.add(id);
      let best = 0;
      for (const d of dependents[id]) best = Math.max(best, cp(d));
      visiting.delete(id);
      return (memo[id] = hours[id] + best);
    }
    ids.forEach(cp);
    return memo;
  }

  /**
   * Continuous-time list scheduling.
   * Hours per week are split evenly between the courses in progress (at most maxConcurrent).
   * A course starts once all of its in-plan prerequisites are finished.
   * Times are in "work weeks" from the start (rest weeks are applied later by toCalendarWeeks).
   */
  function schedule(ids, catalog, opts) {
    const { hoursPerWeek, maxConcurrent, depth, order = ids } = opts;
    const done = new Set(opts.done || []);
    const hours = {};
    ids.forEach((id) => (hours[id] = courseHours(catalog[id], depth)));
    const cp = criticalPath(ids, catalog, hours);
    // Optional priority overrides (e.g. spread humanities across the plan, or start a course early).
    const prio = { ...cp, ...(opts.priority || {}) };
    const rank = {};
    order.forEach((id, i) => (rank[id] = i));

    const remaining = { ...hours };
    const inPlan = new Set(ids);
    const finished = new Set();
    const started = {};
    const ended = {};
    const segments = []; // {t0, t1, rates: {id: hoursPerWeek}}
    let active = [];
    let t = 0;
    const eps = 1e-9;

    const isReady = (id) =>
      !(id in started) &&
      (catalog[id].prereqs || []).every((p) => finished.has(p) || done.has(p) || !inPlan.has(p));

    let guard = 0;
    while (finished.size < ids.length && guard++ < 10000) {
      const ready = ids
        .filter(isReady)
        .sort((a, b) => prio[b] - prio[a] || (rank[a] ?? 1e9) - (rank[b] ?? 1e9));
      while (active.length < maxConcurrent && ready.length) {
        const id = ready.shift();
        started[id] = t;
        active.push(id);
      }
      if (!active.length) break; // unsatisfiable prerequisites (cycle)

      const rate = hoursPerWeek / active.length;
      const dt = Math.min(...active.map((id) => remaining[id] / rate));
      const rates = {};
      active.forEach((id) => {
        rates[id] = rate;
        remaining[id] -= rate * dt;
      });
      segments.push({ t0: t, t1: t + dt, rates });
      t += dt;
      active = active.filter((id) => {
        if (remaining[id] <= eps) {
          finished.add(id);
          ended[id] = t;
          return false;
        }
        return true;
      });
    }

    const unscheduled = ids.filter((id) => !finished.has(id));
    const items = ids
      .filter((id) => finished.has(id))
      .map((id) => ({ id, start: started[id], end: ended[id], hours: hours[id] }))
      .sort((a, b) => a.start - b.start || a.end - b.end);
    const totalHours = ids.reduce((s, id) => s + hours[id], 0);
    return { items, segments, workWeeks: t, totalHours, unscheduled };
  }

  // Map work-time to calendar weeks by inserting one rest week after every `restEvery` work weeks.
  function toCalendarWeeks(w, restEvery) {
    if (!restEvery) return w;
    // A boundary exactly on a multiple belongs to the earlier block (finish before the rest week).
    const breaks = Math.max(0, Math.ceil(w / restEvery - 1e-9) - 1);
    return w + breaks;
  }

  // Hours per course for each calendar week (index 0 = first week).
  function weeklyBreakdown(result, restEvery) {
    const weeks = [];
    for (const seg of result.segments) {
      // Split each segment at whole work-week boundaries.
      let a = seg.t0;
      while (a < seg.t1 - 1e-9) {
        const b = Math.min(seg.t1, Math.floor(a + 1e-9) + 1);
        const calWeek = Math.floor(toCalendarWeeks(Math.floor(a + 1e-9) + 0.5, restEvery));
        const wk = (weeks[calWeek] = weeks[calWeek] || {});
        for (const [id, r] of Object.entries(seg.rates)) wk[id] = (wk[id] || 0) + r * (b - a);
        a = b;
      }
    }
    return weeks;
  }

    // Priority overrides: "early" courses go first; courses in `spread` lists are given evenly
  // decreasing priorities so they are interleaved through the plan instead of bunching up.
  function spreadPriority(ids, catalog, depth, spread, early) {
    const hours = {};
    ids.forEach((id) => (hours[id] = courseHours(catalog[id], depth)));
    const cp = criticalPath(ids, catalog, hours);
    const max = Math.max(0, ...Object.values(cp));
    const out = {};
    const inPlan = new Set(ids);
    const list = spread.filter((id) => inPlan.has(id));
    list.forEach((id, k) => (out[id] = Math.max(cp[id], max * (1 - (k + 0.5) / list.length))));
    early.filter((id) => inPlan.has(id)).forEach((id) => (out[id] = Infinity));
    return out;
  }

  const api = { HOURS_PER_UNIT, spreadPriority, courseHours, closePrereqs, criticalPath, schedule, toCalendarWeeks, weeklyBreakdown };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FCSchedule = api;
})(this);
