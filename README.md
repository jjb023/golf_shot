# Golf Shot Analyzer

In-browser tool that ingests Garmin R10 CSV exports and surfaces per-club
stats useful for an actual round: dispersion, aim-point bias, gap analysis,
and "trust" yardage ranges.

## Use it

Open `index.html` directly in a browser (Chrome, Firefox, Safari) — no
server, no build step. Drop one or more R10 session CSVs onto the page.
Everything runs client-side; no data leaves your machine.

A synthetic session is included at `sample-data/example-session.csv` for
trying it out.

## What it shows

- **Summary table** — per club: shot count, carry mean & SD, p10–p90 trust
  range, total carry, rollout, lateral bias, lateral SD, suggested aim
  offset, dominant shape (draw/straight/fade), smash factor, mishit count.
  "More" expands ball/club speed, launch angle, spin, apex.
- **Dispersion scatter** — every shot as a dot (offline × carry) with a
  90% confidence ellipse per club.
- **Yardage gaps** — clubs ordered by mean carry with p10–p90 bars; gaps
  greater than 15 yds between adjacent clubs are flagged in red.
- **Caddie lookup** — enter a target yardage and get a club + aim offset,
  warning if the target falls in a yardage gap.

## Limitations (v1)

- Garmin R10 CSV only.
- Yards / mph only (R10 default).
- No persistence — re-upload your files each session.
- Mishit filter is per-club: a shot is dropped only if it is both ≥4×MAD
  from the club's median carry **and** ≥20% off (toggleable in the UI).

## Layout

```
index.html              app shell
css/styles.css          layout + chart styling
js/parser.js            R10 CSV → normalized Shot[]
js/outliers.js          MAD-based mishit filter
js/stats.js             per-club aggregates, dispersion ellipse, gaps
js/caddie.js            target-yardage → club recommendation
js/render.js            tables + Chart.js charts
js/main.js              entrypoint, wires UI events
sample-data/            synthetic example session
```