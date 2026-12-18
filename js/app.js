(function () {
  'use strict';
  const S = window.FCSchedule;
  const $ = (sel) => document.querySelector(sel);
  const STORE_KEY = 'freecollege:v1';

  let catalog, groups, degrees;
  let state = {
    degree: null,
    picks: {}, // groupKey -> [course ids] (only for "choose N" groups)
    done: [],
    start: new Date().toISOString().slice(0, 10),
    hours: 15,
    maxc: 2,
    depth: 0.7,
    rest: 8,
  };
  let lastPlan = null;

  // ---------- helpers ----------
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function courseLabel(id) {
    const c = catalog[id];
    if (id === 'MS') return 'Missing Semester';
    return c.alias ? `${id} (${c.alias})` : id;
  }

  function links(id) {
    const c = catalog[id];
    const out = [];
    const num = id === 'MS' ? '' : id;
    if (c.yt) {
      out.push({ cls: 'yt', label: '▶ Lectures on YouTube', url: `https://www.youtube.com/playlist?list=${encodeURIComponent(c.yt)}` });
    } else {
      const q = `MIT ${num} ${c.title}${c.video ? ' lecture' : ''}`.replace(/\s+/g, ' ').trim();
      out.push({
        cls: 'yt',
        label: c.video ? '▶ Find lectures on YouTube' : 'Search YouTube',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
      });
    }
    if (c.ocw) {
      const base = `https://ocw.mit.edu/courses/${c.ocw}/`;
      out.push({ cls: 'ocw', label: 'Course materials (OCW)', url: base });
      if (c.videoPath) out.push({ cls: 'ocw', label: 'Videos on OCW', url: base + c.videoPath });
    }
    for (const e of c.ext || []) out.push({ cls: 'ext', label: e.label, url: e.url });
    if (num) out.push({ cls: 'search', label: 'Search OCW', url: `https://ocw.mit.edu/search/?q=${encodeURIComponent(num)}` });
    return out;
  }

  function linksHtml(id) {
    return links(id)
      .map((l) => `<a class="lnk ${l.cls}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
      .join('');
  }

  const fmtDate = (d) => d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const parseDate = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (d, n) => {
    const x = new Date(d);
    x.setDate(x.getDate() + Math.round(n));
    return x;
  };
  const weekToDate = (w) => addDays(parseDate(state.start), S.toCalendarWeeks(w, state.rest) * 7);

  // ---------- state ----------
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) { /* storage may be unavailable */ }
  }

  function load() {
    try {
      const fromHash = location.hash.startsWith('#p=') ? JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(3))))) : null;
      const fromStore = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      Object.assign(state, fromHash || fromStore || {});
    } catch (e) { /* ignore bad saved state */ }
    if (state.degree && !degrees.find((d) => d.id === state.degree)) state.degree = null;
  }

  function degreeGroups(deg) {
    return deg.groups.map((g, i) => {
      const gg = typeof g === 'string' ? { ...groups[g], key: g } : { ...g, key: `${deg.id}:${i}` };
      if (gg.choose && gg.choose < gg.courses.length) {
        if (!state.picks[gg.key]) state.picks[gg.key] = gg.courses.slice(0, gg.choose);
        gg.picked = state.picks[gg.key];
      } else {
        gg.choose = null;
        gg.picked = gg.courses;
      }
      return gg;
    });
  }

  function selectedCourses(deg) {
    const seen = new Set();
    const order = [];
    for (const g of degreeGroups(deg)) for (const id of g.picked) if (!seen.has(id)) seen.add(id), order.push(id);
    return order;
  }

  // ---------- rendering ----------
  function renderDegrees() {
    $('#degree-list').innerHTML = degrees
      .map((d) => {
        const n = selectedCourses(d).length;
        return `<label class="degree ${state.degree === d.id ? 'on' : ''}">
          <input type="radio" name="degree" value="${esc(d.id)}" ${state.degree === d.id ? 'checked' : ''}>
          <span class="degree-name">${esc(d.name)}</span>
          <span class="degree-blurb">${esc(d.blurb)}</span>
          <span class="degree-meta">${n} courses</span>
        </label>`;
      })
      .join('');
  }

  function renderRequirements() {
    const deg = degrees.find((d) => d.id === state.degree);
    const done = new Set(state.done);
    const shown = new Set();
    $('#requirements').innerHTML = degreeGroups(deg)
      .map((g) => {
        const picked = new Set(g.picked);
        const head = g.choose
          ? `<span class="pick-count ${picked.size === g.choose ? 'ok' : 'warn'}">${picked.size} of ${g.choose} selected</span>`
          : '';
        const rows = g.courses
          .map((id) => {
            const c = catalog[id];
            const dup = shown.has(id);
            if (picked.has(id)) shown.add(id);
            const pre = (c.prereqs || []).length ? `Prereqs: ${c.prereqs.map(courseLabel).join(', ')}` : 'No prerequisites';
            return `<li class="course ${picked.has(id) ? '' : 'off'} ${done.has(id) ? 'is-done' : ''}">
              ${g.choose ? `<input type="checkbox" class="pick" data-group="${esc(g.key)}" data-id="${esc(id)}" ${picked.has(id) ? 'checked' : ''} aria-label="Include ${esc(id)}">` : ''}
              <div class="course-main">
                <div class="course-title"><span class="num">${esc(courseLabel(id))}</span> ${esc(c.title)}
                  <span class="units">${c.units} units</span>${c.video ? '<span class="tag">video</span>' : '<span class="tag muted">notes only</span>'}${dup ? '<span class="tag muted">listed above</span>' : ''}</div>
                <div class="course-sub">${esc(pre)}${c.note ? ' · ' + esc(c.note) : ''}</div>
                <div class="links">${linksHtml(id)}</div>
              </div>
              <label class="done-toggle"><input type="checkbox" class="done" data-id="${esc(id)}" ${done.has(id) ? 'checked' : ''}> done</label>
            </li>`;
          })
          .join('');
        return `<div class="group"><h3>${esc(g.name)} ${head}</h3>${g.note ? `<p class="hint">${esc(g.note)}</p>` : ''}<ul class="courses">${rows}</ul></div>`;
      })
      .join('');
  }

  function renderSettings() {
    $('#start').value = state.start;
    $('#hours').value = state.hours;
    $('#maxc').value = String(state.maxc);
    $('#depth').value = String(state.depth);
    $('#rest').value = String(state.rest);
  }

  function computePlan() {
    const deg = degrees.find((d) => d.id === state.degree);
    const done = new Set(state.done);
    const chosen = selectedCourses(deg).filter((id) => !done.has(id));
    const { ids, added } = S.closePrereqs(chosen, catalog, done);
    const order = [...chosen, ...added];
    const spread = degreeGroups(deg).filter((g) => g.spread).flatMap((g) => g.picked);
    const early = ids.filter((id) => catalog[id].early);
    const depth = Number(state.depth) || 0.7;
    const result = S.schedule(ids, catalog, {
      priority: S.spreadPriority(ids, catalog, depth, spread, early),
      hoursPerWeek: Math.max(1, Number(state.hours) || 15),
      maxConcurrent: Number(state.maxc) || 2,
      depth,
      done: state.done,
      order,
    });
    result.added = new Set(added);
    result.deg = deg;
    result.doneCount = selectedCourses(deg).filter((id) => done.has(id)).length;
    return result;
  }

  function renderResults() {
    const plan = (lastPlan = computePlan());
    const n = plan.items.length;
    if (!n) {
      $('#summary').innerHTML = `<p>Everything on this path is marked done. Congratulations!</p>`;
      $('#gantt').innerHTML = $('#plan').innerHTML = $('#weekly').innerHTML = '';
      return;
    }
    const endDate = weekToDate(plan.workWeeks);
    const calWeeks = S.toCalendarWeeks(plan.workWeeks, state.rest);
    const years = calWeeks / 52.18;
    $('#summary').innerHTML = `
      <div class="stat"><b>${n}</b><span>courses to take</span></div>
      <div class="stat"><b>${Math.round(plan.totalHours).toLocaleString()}</b><span>hours of study</span></div>
      <div class="stat"><b>${years >= 1 ? years.toFixed(1) + ' yrs' : Math.round(calWeeks) + ' wks'}</b><span>at ${esc(state.hours)} h/week</span></div>
      <div class="stat"><b>${fmtDate(endDate)}</b><span>finish date</span></div>
      ${plan.doneCount ? `<p class="hint">${plan.doneCount} course(s) already done.</p>` : ''}
      ${plan.added.size ? `<p class="hint">Added as prerequisites: ${[...plan.added].map(courseLabel).join(', ')}.</p>` : ''}
      ${plan.unscheduled.length ? `<p class="warn">Couldn't schedule: ${plan.unscheduled.join(', ')} (circular prerequisites).</p>` : ''}`;

    // Gantt
    const total = calWeeks || 1;
    const startD = parseDate(state.start);
    const ticks = [];
    for (let y = startD.getFullYear(); ; y++) {
      for (const m of [0, 6]) {
        const d = new Date(y, m, 1);
        const w = (d - startD) / (7 * 864e5);
        if (w > total) break;
        if (w >= 0) ticks.push({ w, label: m === 0 ? String(y) : `Jul ${y}` });
      }
      if (new Date(y, 0, 1) > endDate) break;
    }
    $('#gantt').innerHTML =
      `<div class="g-axis">${ticks.map((t) => `<span style="left:${(t.w / total) * 100}%">${t.label}</span>`).join('')}</div>` +
      plan.items
        .map((it) => {
          const a = S.toCalendarWeeks(it.start, state.rest);
          const b = S.toCalendarWeeks(it.end, state.rest);
          const subj = it.id.split('.')[0].replace(/\D.*/, '') || 'x';
          return `<div class="g-row" title="${esc(courseLabel(it.id) + ' ' + catalog[it.id].title)}: ${fmtDate(weekToDate(it.start))} – ${fmtDate(weekToDate(it.end))}">
            <span class="g-label">${esc(courseLabel(it.id))}</span>
            <span class="g-track"><span class="g-bar s${esc(subj)}" style="left:${(a / total) * 100}%;width:${Math.max(0.6, ((b - a) / total) * 100)}%"></span></span>
          </div>`;
        })
        .join('');

    // Ordered plan
    $('#plan').innerHTML = plan.items
      .map((it) => {
        const c = catalog[it.id];
        const weeks = S.toCalendarWeeks(it.end, state.rest) - S.toCalendarWeeks(it.start, state.rest);
        return `<li class="plan-item">
          <div class="plan-dates">${fmtDate(weekToDate(it.start))} → ${fmtDate(weekToDate(it.end))}<br><small>${Math.round(it.hours)} h over ~${Math.max(1, Math.round(weeks))} wks</small></div>
          <div class="plan-body">
            <div class="course-title"><span class="num">${esc(courseLabel(it.id))}</span> ${esc(c.title)}${plan.added.has(it.id) ? ' <span class="tag">prereq</span>' : ''}</div>
            <div class="links">${linksHtml(it.id)}</div>
          </div>
          <label class="done-toggle"><input type="checkbox" class="done" data-id="${esc(it.id)}"> done</label>
        </li>`;
      })
      .join('');

    // Weekly
    const weekly = S.weeklyBreakdown(plan, state.rest);
    let html = '<table class="weekly"><thead><tr><th>Week of</th><th>Study</th></tr></thead><tbody>';
    for (let i = 0; i < weekly.length; i++) {
      const d = fmtDate(addDays(parseDate(state.start), i * 7));
      const wk = weekly[i];
      const cells = wk
        ? Object.entries(wk)
            .filter(([, h]) => h > 0.05)
            .map(([id, h]) => `<span class="wk-item">${esc(courseLabel(id))} <small>${h.toFixed(1)} h</small></span>`)
            .join('')
        : '<em>Rest week</em>';
      html += `<tr><td>${d}</td><td>${cells}</td></tr>`;
    }
    $('#weekly').innerHTML = html + '</tbody></table>';
  }

  function render() {
    renderDegrees();
    const has = !!state.degree;
    $('#step-courses').hidden = $('#step-schedule').hidden = $('#results').hidden = !has;
    if (!has) return;
    renderRequirements();
    renderSettings();
    renderResults();
  }

  // ---------- exports ----------
  function download(name, mime, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 0);
  }

  const icsDate = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const icsText = (s) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (m) => '\\' + m);
  const fold = (line) => line.match(/.{1,73}/g).join('\r\n ');

  function exportIcs() {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FreeCollege//Study Plan//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsText(lastPlan.deg.name)}`];
    for (const it of lastPlan.items) {
      const c = catalog[it.id];
      const desc = `${Math.round(it.hours)} hours of study.\n` + links(it.id).map((l) => `${l.label}: ${l.url}`).join('\n');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${it.id.replace(/\W/g, '')}-${state.degree}-${state.start}@freecollege`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${icsDate(weekToDate(it.start))}`,
        `DTEND;VALUE=DATE:${icsDate(addDays(weekToDate(it.end), 1))}`,
        fold(`SUMMARY:${icsText(`${courseLabel(it.id)} ${c.title}`)}`),
        fold(`DESCRIPTION:${icsText(desc)}`),
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');
    download(`freecollege-${state.degree}.ics`, 'text/calendar', lines.join('\r\n'));
  }

  function exportCsv() {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [['Course', 'Title', 'Start', 'End', 'Hours', 'Lectures', 'Materials']];
    for (const it of lastPlan.items) {
      const l = links(it.id);
      rows.push([
        courseLabel(it.id), catalog[it.id].title,
        weekToDate(it.start).toISOString().slice(0, 10), weekToDate(it.end).toISOString().slice(0, 10),
        Math.round(it.hours), (l.find((x) => x.cls === 'yt') || {}).url || '', (l.find((x) => x.cls === 'ocw' || x.cls === 'ext') || {}).url || '',
      ]);
    }
    download(`freecollege-${state.degree}.csv`, 'text/csv', rows.map((r) => r.map(q).join(',')).join('\n'));
  }

  function shareLink() {
    const enc = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
    const url = `${location.origin}${location.pathname}#p=${enc}`;
    const btn = $('#btn-share');
    const ok = () => ((btn.textContent = 'Link copied'), setTimeout(() => (btn.textContent = 'Copy share link'), 1800));
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, () => prompt('Copy this link:', url));
    else prompt('Copy this link:', url);
  }

  // ---------- events ----------
  function bind() {
    $('#degree-list').addEventListener('change', (e) => {
      if (e.target.name !== 'degree') return;
      state.degree = e.target.value;
      save();
      render();
      $('#step-courses').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t.classList.contains('pick')) {
        const set = new Set(state.picks[t.dataset.group]);
        t.checked ? set.add(t.dataset.id) : set.delete(t.dataset.id);
        state.picks[t.dataset.group] = [...set];
      } else if (t.classList.contains('done')) {
        const set = new Set(state.done);
        t.checked ? set.add(t.dataset.id) : set.delete(t.dataset.id);
        state.done = [...set];
      } else return;
      save();
      render();
    });

    $('#settings').addEventListener('input', () => {
      state.start = $('#start').value || state.start;
      state.hours = Math.min(80, Math.max(2, Number($('#hours').value) || 15));
      state.maxc = Number($('#maxc').value);
      state.depth = Number($('#depth').value);
      state.rest = Number($('#rest').value);
      save();
      renderResults();
    });

    $('#btn-ics').addEventListener('click', exportIcs);
    $('#btn-csv').addEventListener('click', exportCsv);
    $('#btn-share').addEventListener('click', shareLink);
    $('#btn-print').addEventListener('click', () => {
      $('#weekly-wrap').open = true;
      window.print();
    });
  }

  fetch('data/catalog.json')
    .then((r) => r.json())
    .then((data) => {
      catalog = data.courses;
      groups = data.groups;
      degrees = data.degrees;
      load();
      if (location.hash.startsWith('#p=')) history.replaceState(null, '', location.pathname), save();
      bind();
      render();
    })
    .catch((err) => {
      document.querySelector('main').insertAdjacentHTML('afterbegin', `<p class="warn">Couldn't load the course catalog: ${esc(err.message)}</p>`);
    });
})();
