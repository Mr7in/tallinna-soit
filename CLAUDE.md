# Tallinn Racing: notes for Claude

## Sounds (always)
- **Every time a car is added to `CAR_SPECS` (src/vehicle.js), find its engine sound in the same change:**
  `npm run sounds` (scripts/audio/find_sounds.py). It searches Openverse (falls back to Freesound, Openverse's
  audio source, when Openverse rate-limits), picks the best recordings, cuts pitch-flattened loops and repacks
  public/audio. Put good search terms and the cylinder count in scripts/audio/cars.json first
  (most specific first, e.g. "volvo 850 t5r", "volvo 850", "inline 5 engine"). Check the QA picture in
  .cache/audio/<id>-qa.png. If nothing fits, the car borrows a similar engine (`like`), say so to Martin.
- `npm test` fails when a car has no engine sound; the build only warns.
- New effects: add the source to scripts/audio/sources.json and a cut to scripts/audio/fx.json, then `npm run sounds:pack`.
  CREDITS.md is updated by the packer. Prefer CC0, then CC BY.
- Keep files few and small: all effects live in one sprite (public/audio/fx.mp3), one MP3 per car, plus audio.json.
  Never add loose sound files to public/. Masters (WAV) live in scripts/audio/masters, not in public.

## Limits (Cloudflare free plan)
- At most 20 000 files per deploy (about 17 800 used) and 25 MiB per file. Pack, don't add files.
- Deploy: push to `main`; Cloudflare Workers Builds deploys tallinn.racing. Never deploy to Vercel.

## Handling (DiRT 2/3 style, Nov 2026)
- src/vehicle.js: every tyre has a combined-slip force (peak, then ~70 % in a slide), real weight transfer, FWD/RWD/AWD.
  Driver aids sit on top as separate switches in `vehicle.assist`: abs, tc, esc (0/1/2), steer (0/1/2), brake, box
  (auto/semi/manual). Presets in `ASSIST_PRESETS` (easy, medium, pro = no aids + automatic box, the default for everyone).
- `npm test` runs scripts/handling-test.mjs for every car under all three presets; keep it green when tuning.
- Leaderboard rows carry the preset a record was set with (`assist` column, migration 0003), shown as a badge.
- Rear-drive cars oversteer on the power (`BAL` side-grip balance + `POWER_STEER` throttle steer that only pushes
  towards an angle the throttle sets). Throttle steer only works as far as power plus cornering can break the driven
  axle loose (`powerRatio` + path curvature): full power in a low gear near the limit yes, a motorway correction no.
- Steering has caster: in a real slide the front wheels follow the travel by themselves; counter-steer reaches the travel
  direction plus 0.06 rad, never far past it (a full stick cannot flick the car). In Pro (no steering aid) a slide is
  steered by stick + throttle: stick into the corner sets the angle (~9..33 deg, more with power), centred or against
  only damps it. Tests `pro pad:` cover a pad held still through a long corner.
- Tyres are load sensitive (`TYRE.ls`): grip per kilo drops as load rises. Anti-roll bars per car (`arb: [ front, rear ]`
  N/m in CAR_SPECS) set how the cornering load shift splits between the axles, i.e. each car's balance.
- Keys vs pad: `ctl.analog` (main.js readInput) is true for a pad stick or the touch slider. Only for keys (and touch
  buttons), in a Pro power drift: the key into the corner also pulls the car into the corner, and the throttle key is
  feathered to ~75 %. Pad behaviour must not change with keyboard tuning (tests `pro pad:` vs `pro keys:`).
- The counter-steer cap and caster act only in a real slide (`this.slide`), never in plain cornering.
- Exhaust flames: one per tailpipe, positions in `CARS[id].exhaust` (src/car.js), measured on each model (+x = left).
- Automatic clutch: the handbrake presses it on rear/front drive (`clutch`, `slipT` in vehicle.js), so the engine
  revs freely and the turbo stays spooled; letting go dumps it. AWD keeps front drive instead.

## Streets: lanes, paint, surfaces (Nov 2026)
- Everything comes from the OpenStreetMap tags of each way (scripts/prepare-extra.mjs): `lanes`, `lanes:forward/backward`,
  `turn:lanes`, `lane_markings`, `surface`, traffic signal and crossing nodes. Do not invent paint: a street is painted
  only when `mark` says so (big streets yes; residential, living and service streets only when mapped so). The small
  streets of Lilleküla, Pääsküla, Nõmme are bare asphalt.
- A way narrows to its neighbour over a taper instead of ending in a square block (`r.tp`, piece index 11 in o_X_Y.json:
  mark, start along the way, way length, two tapers, solid-line flags). src/roads.js draws width and lane lines from it
  (`widthFn`, `roadPoints`, `laneLines`, `joinLines`). Stop lines are `d.sl`, lane arrows `d.ar`, joint caps `d.jc`.
- Surface codes under the tyres (roads.js `codeOf`, vehicle.js `GRIP` / `DRAG`): 0 grass off the roads, 1 asphalt,
  2 paving, 3 gravel, 4 setts, 5 sand or earth road, 6 grass track, 7 hard ground off the roads. 0 and 7 are read from
  the aerial photo with the same rule the ground shader draws by (world.js `classify`), so what looks like lawn is slippery.
  Code that asks "is this a street" must use `surface() % 7`.
