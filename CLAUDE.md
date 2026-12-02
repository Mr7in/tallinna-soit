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
- At most 20 000 files per deploy (about 4 000 used since the map is packed) and 25 MiB per file. Pack, don't add files.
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

## Jolt physics (Dec 2026): a full simulation next to the classic model
- Settings > Juhiabid > Füüsika switches `vehicle.physics` between 'classic' (src/vehicle.js) and 'jolt' (src/jolt-vehicle.js,
  Jolt Physics WASM, MIT, loaded on first use as a lazy chunk). Both write the same Vehicle fields, so HUD, sound, skids, modes
  and cameras do not care which one runs. Stored in `tsoit2.phys`; reported in the daily telemetry snapshot.
- Jolt has no streets: under each wheel a 1.4 m static box is laid on world.ground() every step and the wheel rays hit it.
  Buildings, trees and walls stay the classic sphere collision (vehicle.collide()) on the state Jolt hands back.
- Every number comes from src/carsetup.js: `baseSetup( spec )` from the factory data, `setupOf( spec, user )` lays the player's
  changes over it (S.tune[carId], store key `tune`; PARAMS has labels, units and ranges for a future garage screen).
  The constraint is rebuilt when the spec, ride height or tune changes.
- Jolt brakes a wheel by holding it still; the tyre callback (OnTireMaxImpulse) turns that into roll / lock / ABS and adds the
  friction ellipse and the handbrake's side-grip loss. The clutch opens off the throttle below idle (no fight with the brakes).
- Aids on Jolt: ABS and braking in the tyre callback, TC on wheel spin speed (not slip ratio, it blows up at a standstill).
  The classic handling layer runs on top (Dec 2026, Martin wants NFSU2 / GTA 4 fun, not a pure sim): `steering()` and
  `stability( ..., sim = true )` (drift state, ESC, braking aid, throttle steer, drift hold, Pro stick-and-throttle angle,
  keyboard pull, power drives where the nose points); its F and T go onto the Jolt body (`powerRatio` estimated from the
  torque curve). Game grip 1.35 x spec grip, rear-drive cars 10 % more rear grip (`gripBal`), game power as in the classic
  model (`arc.power`). `PHYS=jolt node scripts/handling-test.mjs` runs the classic targets on Jolt: 223 of 227 met.
- Never write the Vehicle state back into Jolt unless the game changed it (`moved()`): rewriting the same state every frame
  made the car bounce at frame rates where some frames take no physics step (144 Hz screens).
- The wheel pads sit at `tyreGround()`: the highest ground point within 90 cm along the tyre's path, lowered 15 cm per
  metre of distance (`RAMP_K`), so kerbs, road edges (the road is 13.5 cm above the off-road ground in physics) and lumps
  in a lawn lift the wheel over a ramp instead of in one blow; dips and the terrain model's little steps are not felt.
  Dampers are at 0.6 of critical (carsetup `damp`). Test bumps on real ground: sample world.ground() along a line in
  the browser and drive the profile in Node (a 4 m embankment at 60 km/h is a real jump, not a bug). Wheels are mounted DROOP (8 cm) higher with 8 cm more travel
  (same ride height, wheels stay down over bumps). Tyre forces act at -0.25 m (near the roll centre); roll is damped and
  held past ~11 deg. Building and parapet hits push sideways (`wallNormal`, both models), never up into the air.
- Anti-roll bars are ours, not Jolt's (`arbF` / `arbR`, forces in step() only while both wheels of the axle touch): Jolt's
  bar kept pulling with one wheel hanging off a road edge and rocked the car off the ground and over the roof at 90 km/h.
- Real-road check: `python3 scripts/jolt-route/sample-band.py 2000` (vite preview on :4173 and the city in public/city)
  samples world.ground() and surface() in a 24 m band along Sõpruse pst (scripts/jolt-route/sopruse.json) into
  .cache/band.json (~20 min); `node scripts/jolt-route/drive-band.mjs car=evo aid=medium` then drives it in Node with an
  autopilot, flicks and handbrake drifts, and prints wheels off the ground, roll and vertical speed (classic: phys=classic).
- `node scripts/jolt-test.mjs [carId]` (part of npm test): 0-100, top speed, braking, cornering, handbrake turn, reverse,
  full lock across a 4.5 cm kerb and off a 15 cm road edge at 50 / 90 / 130 km/h without going over, two wheels
  off a 14 cm road edge at 90 km/h without rocking.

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

## Carriageways inside Tallinn: the city's base map (Dec 2026)
- OSM gives centre lines only; widths used to be guessed (lanes x 3.4 m), half the real width on many streets. Inside Tallinn
  the city's base map land cover (gis.tallinn.ee `tar_maakate`: 36 carriageway, 35 footways, 47 yards and car parks, 45 squares
  and islands, kerb-exact) decides where a car road is and how wide: prepare-extra "carriageways where they really are" moves
  every ground point to the middle of the carriageway across it (two one-way ways on one carriageway split it at the middle,
  junction points by least squares) and gives each way its measured median width. Service roads are left as mapped.
- The same polygons are drawn as surfaces (areaList types: 4 carriageway, 5 asphalt footway, 6 paved footway, 0 asphalt yard,
  1 paved yard or square, 2 island); OSM footways lying on them are not drawn again. build-ground.py raises the base map's footways
  and islands instead of ETAK's guess (`sw` paved, `swa` asphalt, drawn as light asphalt). Outside Tallinn nothing changes.
- Data: `python3 scripts/tar/fetch-tar.py $CITY_CACHE/tar` (1 km squares, one request at a time: the server chokes on big
  queries, about 20 min) and `python3 scripts/tar/export-tar.py $CITY_CACHE/tar $CITY_CACHE/tar.json`.

## Map: built by hand, not on deploy (Dec 2026)
- The play area is the polygon in scripts/area.json ([ E, N ] in L-EST97 metres, 523 km2: Tallinn, Viimsi, Maardu, Loo, Jüri, Peetri,
  Kurna, Luige, Männiku, Laagri, Tabasalu to Rannamõisa; the bay is left out). The game reads the same file (src/area.js) for the wall,
  the teleport limit and the grey part of the map. Terrain frame: E 526..562 km, N 6570..6606 km (18 x 18 tiles of 2 km).
- `npm run city` builds public/city from Maa-amet and OpenStreetMap data (prepare-city, prepare-extra, prepare-names, pack-city).
  It needs about 8 GB of downloads; set CITY_CACHE to a folder to keep them (lod2/<town>.zip, veg/<town>.gpkg unpacked, dtm5/, Tallinn.osm.gz)
  and FORCE_CITY=1 to rebuild. Towns and their file names are in TOWNS in prepare-city.mjs.
- Chunk files are packed per square kilometre (pk_<c|t|o|n>_<px>_<py>, scripts/pack-city.mjs, read by src/packs.js).
- The deploy only downloads the finished map: scripts/fetch-city.mjs reads scripts/city.json (version, parts, sha256) and fetches
  city/<version>/part-NN from the R2 bucket through /api/r2/. After a rebuild: tar + gzip public/city, split into parts of at most 90 MB,
  upload under a NEW version name (never overwrite, responses are cached for a year), update city.json, push.
- Ground images public/ground/g_<tx>_<ty>.webp (750 px, tile index in the terrain frame) are made from the orthophoto archive in R2
  (ortho/2026-z12, named by the old frame: old tx = tx - 2, with m1 / m2 for -1 / -2). Since Dec 2026 only the roofs use them.

## Drawn ground, pavements, fuel stations (Dec 2026)
- The ground is not the photo any more: scripts/ground/build-ground.py (after prepare-extra, before pack-city) writes into every
  o_X_Y.json `gc`, a class map (500 x 500 cells of 0.5 m, RGB PNG: main class, other class, main share; drawn 4 x finer and
  counted) from ETAK land cover (CITY_CACHE/etak.json, scripts/etak/export-etak.py) and OSM areas. src/world.js draws each class as
  a pattern in the ground shader (GROUND_GLSL, edges where the shares meet) and reads grip from it (CLASS_GRIP).
- Raised pavements and traffic islands, 4.5 cm (`RAISE`): `sw` in the chunk = ETAK traffic area minus the carriageways, car parks
  and greens. roads.js draws them with a kerb face and rasterises them (code 2, `c.up`); world.ground adds RAISE there.
- One road mapped as two one-way carriageways: asphalt and paint between them (area type 4, `ml`) where ETAK says road area.
  Junction caps are hulls of the arms (`jp`), not discs.
- Fuel station canopies: scripts/ground/fuel.py -> src/fuel-data.json, src/fuel.js (roof 4.8 m up, pillars, islands, pumps; solid).
- Short covered streets (Tatari) are passages: the building is cut, the street stays on the ground.
- Map build order: prepare-extra, build-ground.py, pack-city (rm public/city/pk_o_* first). Road checks: `npm run roads:check`.

## Junctions, paint and street furniture (Dec 2026)
- Junction discs (`j`), corner hulls (`jp`) and zebra crossings stand where the carriageways really are (PX/PZ after the base map
  moved them), not at the OSM node. Junction boxes `jb` ([ axes, yaw..., x, z, ... ], listed in every chunk they touch): the area
  where the arms' carriageways overlap, corner by corner. roads.js stops lane lines, edge lines, median lines and kerbs there,
  tested where the line itself lies; a road running straight through a T or Y (one axis) keeps its lane lines.
- Pieces carry their way id (index 12, ghosts in `gi`): paint is not drawn where another carriageway that comes first covers it
  (bigger kind, then wider, then lower id when they lie on top of each other); kerbs not where another carriageway goes on.
- Lanes are at most 3.6 m (`laneW`, same in prepare-extra for arrows and stop lines) once W / lanes is over 3.9 m: the spare room
  stays unpainted at the kerb.
- Street furniture (`putProp` in prepare-extra) is never on a carriageway or junction cap: poles go to the kerb before the junction
  box (lights on a junction node: one on every car arm), anything still on a carriageway moves to the nearest free spot within
  12 m. `node scripts/prop-check.mjs` counts what stands on the drawn carriageway (left: lamps on painted medians).

## Look: summer noon (Dec 2026)
- The game is set on a summer day at noon (no longer 4:47 am): `SUN_DIR` about 53 deg up from the south, white sun 2.5,
  shadows 0.8, blue-sky hemisphere light, deep blue sky with fair-weather clouds and a thin haze band, summer colour grade
  in the post pass (main.js). Street lamps have no glow; car headlamps only glint.
- Wheel wells: every car gets a dark liner over each wheel and a half disc on its inner side (car.js `well`), so arches
  read dark instead of showing sky or street through the body.
- Far trees (world.js): broadleaf crowns are three lumps with a darker underside, conifers three stacked cones (spruce),
  summer greens per species (`SUMMER`, same pick as the near model in foliage.js). Near models follow Tallinn's mix:
  limes (hornbeam model) and maples (plane model) first, then birch, oak, poplar.
- Street details: blue crossing signs (prop 13) at zebras without lights, speed limit signs (props 23..29 = 30..90 km/h)
  where the OSM `maxspeed` changes along a street (untagged = 50), manhole covers and kerb gratings (roads.js, `iron`).

## Analytics (Dec 2026)
- Cloudflare Web Analytics: the beacon is in index.html (site token c315...e731b339, manual install, EU visitors included).
- Game events: src/telemetry.js queues anonymous events (random player id in localStorage, no personal data) and sends them in
  batches every 3 minutes and when the tab is hidden to POST /api/ev, which writes them to Workers Analytics Engine
  (dataset `tallinn_racing_events`, binding EV). Blobs: event, a, b, country, city, device, input, lang, session; doubles: n, v.
- Events: start, daily (settings snapshot once a day), car, paint, set, drive, mode, finish, record, song (track, end/skip,
  seconds played), fps (one a minute while driving: avg FPS, % of frames over 33 ms), input, error, end (session secs, drive secs).
- Keep events few: free plan is 100 000 data points and 100 000 Worker requests a day. Never send an event per frame or per second.
- `?notrack` in the URL and localhost send nothing.

## Paint traced from the orthophoto (Dec 2026, pilot: Mustamäe tee, E 537..541 km, N 6584..6589 km)
- Martin wants road paint 1:1 from the aerial photo, never computed. The public WMS (kaart.maaamet.ee EESTIFOTO) is too soft for it
  (~20 cm, tyre-track bands look like lines); the geoportal's urban orthophoto is 10 cm GeoTIFF per 1 km sheet (NNNEEE = N km - 6000,
  E km), free, no login: `scripts/paint/fetch-ortho.sh OUT E0km N0km E1km N1km` (newest year, 2023 for Tallinn, 26 MB a sheet).
- `python3 scripts/paint/fetch-tar-box.py TAR E0 N0 E1 N1` (TAR land cover for the box), then
  `OF=<sheets> python3 scripts/paint/extract-paint.py TAR OUT E0 N0 E1 N1` (96 m tiles, ~25 min for 20 km2 on 2 cores):
  oriented line filter -> skeleton -> straight segments (lines, dashes); broad paint -> rectangles (zebras, stop lines);
  car-sized blobs masked out (and, in yards, kept as parked cars with their heading); wheel tracks 0.95 m either side of every line.
  Arrows are not traced yet (car glints look the same). Debug: DEBUG=1 ONE=e,n ..., then scripts/paint/show-tile.py.
- `python3 scripts/paint/pack-paint.py OUT/tiles E0 N0 E1 N1` -> public/paint/p_<Ekm>_<Nkm>.json + index.json (covered boxes).
  src/paint.js loads them; roads.js draws them instead of lane lines, `ml`, zebras, stop lines and arrows inside the boxes
  (wear: thin dark film, material `wear`), parked.js places the photo's cars there instead of the made-up stalls.
- Check: `npx vite --port 5173 --host 127.0.0.1` and `python3 scripts/paint/topview.py /tmp/tv/x "E,N,size"` (game from above
  next to the photo). Do not edit src/ while it runs (vite reloads the page).
- 25 MB for the 20 km2 pilot: before all of Tallinn, move the packs to R2 (like the facades) instead of public/.
