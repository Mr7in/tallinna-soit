# Robot 4: the game against street photos

Martin, 10 Dec 2026: do not check every viaduct and ramp by hand. A robot goes round by itself, compares the game with real
photos and keeps a list of the places to fix, worst first. This folder is that robot.

## The loop

1. `targets.py`: where to look, found by itself, never listed by hand. Shopping centre ramps, garages and underground car
   park portals (malls-data.json), the ends of every road deck and every tunnel mouth (the published map), and every place
   the other robots flagged (scripts/sweep). Places within 40 m are one target; weights add up.
2. `fetch.py [first] [count]`: Mapillary photos that look at each target (API v4, token in `~/.secrets/mapillary`, never
   in the repo or the game). Perspective photos only, the target in the middle 70 % of the view, 8..90 m away, newest
   first, at most `PER` (4) a target, two a heading. Pitch from the photo's computed rotation.
3. `render.py [target ids]` (vite on :5173): the game drawn from the same spot, heading, pitch and field of view, the
   camera 2 m over the driving surface, the player's car taken out. It also records what stands over the camera
   (`over`, `overWhat`): a roof within 15 m means the photo's spot is inside a building in the game.
4. `compare.py`: a coarse score per photo (sky line per column, grass and asphalt share in the lower half, +0.5 when the
   spot is under a roof in the game), `queue.json` (targets by their worst photo) and contact sheets
   `.cache/photo/sheets/s<NN>.jpg` (photo left, game right, yellow = photo's sky line, pink = the game's).
5. Review: an agent reads the sheets worst first and writes each real difference to `findings.json` (target, what is
   wrong, likely cause in the pipeline, how sure), then fixes by cause like the other robots. The score only orders the
   sheets; photos differ from the game in season, parked cars, people and a few metres of GPS, so a person or agent judges.

`python3 scripts/photo/run.py [count]` runs 1..4 for the next `count` targets not done yet (resumable). Everything lives in
`.cache/photo` (photos are Mapillary's, CC BY-SA: they stay out of the repo and the game).

## In the game: /?robot (11 Dec 2026, the default way to run it)

Martin: a cloud run had to set up the map, a token and a browser every time, and the sheets cost tokens to read. Now the
finding runs by itself in a browser tab on Martin's PC and the review only reads the results.

- `tallinn.racing/?robot`, signed in with an account named in the worker's `ROBOT_USERS` (wrangler.jsonc vars). src/robot.js
  (loaded only with `?robot`) walks public/robot/targets.json heaviest first, skips what D1 already has, and does fetch.py,
  render.py and compare.py in the page: photos from `/api/robot/mly` and `/api/robot/img` (the worker holds the token as
  the secret `MAPILLARY_TOKEN`; the page never sees it), the game drawn from the photo's spot, the scores, and a 2 x 400 px
  side by side JPEG. Results: D1 tables `robot_shots` (one row a photo, `pic` = the pair), `robot_targets` (done),
  `robot_verdicts` (the review's judgement). Made on first use; migrations/0009_robot.sql.
- Targets: `python3 scripts/photo/targets.py` (needs public/city) writes public/robot/targets.json too. Run it after a map
  rebuild or a new sweep and push; done targets stay done (by id).
- Review (a Claude session with the Cloudflare connector, no token or map needed): query D1, worst first, e.g.
  `select img, target, score, over_what from robot_shots s where not exists (select 1 from robot_verdicts v where v.target = s.target) order by score desc limit 12`,
  look at `pic` of those, then `insert or replace into robot_verdicts (target, verdict, note, at)` with verdict `fault` / `artefact` / `fine`.
  To run a target again: delete its rows from robot_targets and robot_shots.
- The offline scripts still work the same way for a cloud run with the token in `~/.secrets/mapillary`.

## Known limits (first run, 10 Dec 2026)

- The camera's level: it stands on the ground street under the photo's spot, or (when a slab is over it) a second picture
  is drawn from the top surface and the closer one is kept. A photo inside a tunnel is still drawn from the surface above.
- GPS off the lane (12 Dec 2026): about half of the worst pictures of the first in-game run had the camera on a verge,
  an embankment or inside a building beside the street. Now the camera goes to the nearest street cell when the spot is not
  asphalt (robot.js `snap`, render.py the same): within 12 m, a metre across the heading costing half of one along it,
  asphalt before paving. `lvl` in robot_shots then ends with `+<m>m`. Rows before it have no tag: run such a target again
  (delete it from robot_targets and robot_shots) when its verdict was `artefact` for the camera's place.
- Still open: picking the level from the photo's sequence (deck or the street below it), tunnels.
- Night, dusk and snow photos score high for nothing; the brightness filter only drops the darkest.

## What it found on the first run

See the project doc `claude/robot4-fotovordlus.md`.
