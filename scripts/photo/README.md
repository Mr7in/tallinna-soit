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

## Known limits (first run, 10 Dec 2026)

- The camera's level: it stands on the ground street under the photo's spot, or (when a slab is over it) a second picture
  is drawn from the top surface and the closer one is kept. A photo inside a tunnel is still drawn from the surface above,
  and a photo a few metres off the lane (GPS) from the verge. Next: snap the camera to the lane whose direction matches the
  photo's heading and pick its level (ground / deck / tunnel) from the photo's sequence.
- Night, dusk and snow photos score high for nothing; the brightness filter only drops the darkest.

## What it found on the first run

See the project doc `claude/robot4-fotovordlus.md`.
