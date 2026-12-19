# FreeCollege

Pick an MIT degree path and get:

- **every course in it**, with links to the free lecture videos on YouTube and the course materials on [MIT OpenCourseWare](https://ocw.mit.edu) (notes, problem sets with solutions, and exams)
- **a study schedule** that respects prerequisites, fits the hours per week you have, and can be exported to your calendar (.ics) or a spreadsheet (.csv)

It's a static site with no build step and no tracking. Your selections and progress are saved in your browser.

## Degree paths

| Path | Based on |
| --- | --- |
| 6-3 Computer Science and Engineering | MIT Course 6-3 |
| 6-5 Electrical Engineering with Computing | MIT Course 6-5 (formerly 6-1) |
| 18 Mathematics | MIT Course 18 (general) |
| 8 Physics (Focused) | MIT Course 8 |
| 14-1 Economics | MIT Course 14-1 |

Each path includes MIT's General Institute Requirements (calculus, physics, chemistry, biology, and 8 humanities subjects). The paths are simplified to courses whose materials are freely available.

## How the schedule works

- A course's workload is its MIT units × 14 hours (MIT's 1 unit ≈ 1 hour/week over a 14-week term), scaled by the "How deep" setting.
- Your weekly hours are split evenly across the courses in progress, up to the number you allow at once.
- A course starts only once its prerequisites are finished (or marked done). Missing prerequisites are added automatically.
- Courses on the longest prerequisite chains start first. Humanities are spread across the whole plan, as at MIT.
- An optional rest week can be inserted every N weeks.

## Run locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
node scripts/test.js          # catalog and scheduler checks
```

## Deploying

`.github/workflows/pages.yml` runs the tests and publishes the site to GitHub Pages on every push to `main`. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions** if it isn't already.

## Adding a course or degree

Everything lives in [`data/catalog.json`](data/catalog.json):

- `courses`: `"6.006": { "title", "units", "ocw": "<slug from ocw.mit.edu/courses/<slug>/>", "video": true, "prereqs": [...], "yt": "<optional YouTube playlist id>", "ext": [{"label", "url"}] }`
- `groups`: reusable requirement groups. `"choose": N` lets the learner pick N courses, and `"spread": true` spreads them through the schedule.
- `degrees`: a list of groups (by name, or written inline).

Run `node scripts/test.js` before opening a pull request.

### Keeping links fresh

- `node scripts/check-links.js` checks that every OCW course page still exists.
- `node scripts/enrich.js [course ids...]` re-reads OCW to set `video` and `videoPath`, and finds each course's YouTube lecture playlist. A playlist is only accepted if it contains the OCW course's own lecture videos, or if its title names the exact course number and term. Courses without a verified playlist fall back to a YouTube search link.

## Disclaimer

Not affiliated with or endorsed by MIT. Course content belongs to MIT OpenCourseWare and its instructors and is licensed CC BY-NC-SA. Self-study doesn't earn MIT credit or a degree.
