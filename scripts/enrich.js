// Refreshes video info in data/catalog.json from MIT OpenCourseWare and YouTube:
//  - `video` / `videoPath`: whether the OCW course has a video gallery, and its path
//  - `yt`: a YouTube playlist that contains the OCW course's lecture videos (verified, not guessed)
// Run: node scripts/enrich.js   (needs network access to ocw.mit.edu and www.youtube.com)
'use strict';
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'data', 'catalog.json');
const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const UA = { 'User-Agent': 'Mozilla/5.0 (FreeCollege catalog updater)', 'Accept-Language': 'en-US' };
const get = async (url) => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (r.ok) return await r.text();
      if (r.status === 404) return null;
    } catch (e) { /* retry */ }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  return null;
};
const uniq = (a) => [...new Set(a)];

const ytIds = (html) =>
  uniq([...(html || '').matchAll(/(?:ytimg|youtube)\.com\/(?:vi|embed)\/([\w-]{11})|youtube\.com\/watch\?v=([\w-]{11})|youtu\.be\/([\w-]{11})/g)].map((m) => m[1] || m[2] || m[3]));

// Returns { tagged, path, ids }: whether OCW tags the course with "Lecture Videos",
// the best page to send learners to for videos, and some YouTube IDs of its lecture videos.
async function courseVideos(slug) {
  const base = `https://ocw.mit.edu/courses/${slug}/`;
  const home = await get(base);
  if (!home) return null;
  const tagged = /<span>\s*Lecture Videos\s*<\/span>/.test(home);
  const sm = (await get(base + 'sitemap.xml')) || '';
  const pages = uniq([...sm.matchAll(/courses\/[^/]+\/([^<]*?)<\/loc>/g)].map((m) => m[1]));

  // 1) Video galleries (newer courses). Only lecture galleries count, not e.g. "instructor insights".
  const galleries = pages.filter((p) => /^video_galleries\//.test(p) && !/insight|lab-/.test(p));
  galleries.sort((a, b) => /lecture/.test(b) - /lecture/.test(a));
  for (const g of galleries) {
    const ids = ytIds(await get(base + g));
    if (ids.length) return { tagged, path: g, ids };
  }
  // 2) The "Lecture Videos" resource listing (Scholar and older courses): open a few of its entries.
  const listing = await get(base + 'resources/lecture-videos/');
  if (listing) {
    const links = uniq([...listing.matchAll(new RegExp(`href="/courses/${slug}/(resources/[^"]+)"`, 'g'))].map((m) => m[1]));
    const ids = [];
    for (const l of links.slice(0, 6)) ids.push(...ytIds(await get(base + l)));
    if (ids.length) return { tagged: true, path: 'resources/lecture-videos/', ids: uniq(ids) };
  }
  // 3) Pages named like video lectures, then any resource pages, if OCW says the course has lecture videos.
  if (tagged) {
    const vp = pages.find((p) => /^pages\/(video-lectures|lecture-videos)/.test(p));
    const cands = [...pages.filter((p) => /video|lecture/.test(p)), ...pages.filter((p) => /^resources\//.test(p) && !/pdf|notes/.test(p))];
    const ids = [];
    for (const p of uniq(cands).slice(0, 25)) {
      ids.push(...ytIds(await get(base + p)));
      if (uniq(ids).length >= 6) break;
    }
    return { tagged, path: vp || null, ids: uniq(ids) };
  }
  return { tagged, path: null, ids: [] };
}

async function findPlaylist(id, course, videoIds) {
  const want = new Set(videoIds);
  const term = (course.ocw.match(/(fall|spring|summer)-\d{4}$/) || [''])[0].replace(/-/g, ' ');
  const queries = uniq([
    `MIT ${id} ${course.title} ${term}`,
    `MIT ${id} ${course.title}`,
  ]);
  const tried = new Set();
  for (const q of queries) {
    const html = await get(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAw%253D%253D`);
    if (!html) continue;
    const chunks = html.split('"lockupViewModel"').slice(1);
    const cands = [];
    for (const ch of chunks) {
      const pl = ch.match(/"contentId":"(PL[\w-]+)"/);
      const vid = ch.match(/\/vi\/([\w-]{11})\//);
      if (pl) cands.push({ pl: pl[1], first: vid && vid[1] });
    }
    // 1) Cheap check: the playlist's first video is one of the OCW lecture videos.
    const hit = want.size && cands.find((c) => c.first && want.has(c.first));
    if (hit) return hit.pl;
    // 2) Open the top few playlists and look for the OCW videos inside.
    for (const c of cands.slice(0, 4)) {
      if (tried.has(c.pl)) continue;
      tried.add(c.pl);
      const page = await get(`https://www.youtube.com/playlist?list=${c.pl}`);
      if (!page) continue;
      const inside = new Set([...page.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]));
      const overlap = videoIds.filter((v) => inside.has(v)).length;
      if (videoIds.length && overlap >= Math.min(3, videoIds.length)) return c.pl;
      // Or: the playlist title names this exact course number and term, e.g. "MIT 6.004 ... Spring 2017".
      const title = (page.match(/<title>([^<]*)/) || [])[1] || '';
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (term && new RegExp(`^MIT ${esc(id)}\\b`, 'i').test(title) && title.toLowerCase().includes(term)) return c.pl;
    }
  }
  return null;
}

function serialize(d) {
  const line = (o) => JSON.stringify(o).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/,\{/g, ', {');
  const courses = Object.entries(d.courses).map(([k, v]) => `    ${JSON.stringify(k)}: ${line(v)}`).join(',\n');
  const groups = Object.entries(d.groups).map(([k, v]) => `    ${JSON.stringify(k)}: ${line(v)}`).join(',\n');
  const degrees = d.degrees
    .map((deg) => {
      const gs = deg.groups.map((g) => `        ${line(g)}`).join(',\n');
      const { groups: _, ...rest } = deg;
      const head = Object.entries(rest).map(([k, v]) => `      ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
      return `    {\n${head},\n      "groups": [\n${gs}\n      ]\n    }`;
    })
    .join(',\n');
  return `{\n  "courses": {\n${courses}\n  },\n\n  "groups": {\n${groups}\n  },\n\n  "degrees": [\n${degrees}\n  ]\n}\n`;
}

(async () => {
  const only = process.argv.slice(2);
  for (const [id, c] of Object.entries(data.courses)) {
    if (!c.ocw || (only.length && !only.includes(id))) continue;
    const g = await courseVideos(c.ocw);
    if (!g) { console.log(`!! ${id}: OCW course page not found`); continue; }
    c.video = g.tagged || g.ids.length > 0;
    if (c.video && g.path) c.videoPath = g.path; else delete c.videoPath;
    if (c.video) {
      const pl = await findPlaylist(id, c, g.ids);
      if (pl) c.yt = pl; else delete c.yt;
    } else delete c.yt;
    console.log(`${id.padEnd(8)} tagged=${g.tagged} ids=${g.ids.length} gallery=${c.videoPath || '-'} playlist=${c.yt || '-'}`);
  }
  fs.writeFileSync(FILE, serialize(data));
})();
