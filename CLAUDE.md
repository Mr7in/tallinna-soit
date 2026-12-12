# Tallinn Racing: notes for Claude

## Sounds (always)
- **The engine a player hears is the engine voice** (public/engine-worklet.js + src/engine-voices.js, see "Engine voice, second
  pass" at the end). A new car needs its entry in `VOICES`: the real layout and firing order, turbo or not, the blow-off kind,
  how readily it bangs. `npm test` fails without one (`CHECK=1 node scripts/audio/engine-render.mjs`). The recorded loops below are
  only the old-recordings setting and the fallback where there is no AudioWorklet; still build them for a new car.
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

## Handling: two driving models behind one switch (6 Dec 2026, night)
- Martin, 6 Dec 2026 night: a new drift-friendly model ("Arkaad", `vehicle.model = 'arcade'`, the default) with a switch to the
  previous one ("Simulatsioon", `'drive'`) so he can compare: Seaded > Juhiabid > Sõidumudel (`S.model`, store `model`). Both run
  in the same driveStep on the same Jolt body; the arcade one swaps the tyre (`tyreArc`), the steering profile and handbrake, and
  adds a drift layer (`AM` in src/drive.js): slide angle capped near 47 deg, its turn rate damped, the stick steers the angle in a
  slide, with the stick let go the slide winds back, on the throttle the path swings to the nose and the car is pushed along it.
  Leaderboard times stay as they are (Martin). Do not remove either model without asking him.
- Arcade model, full control (Martin, 7 Dec 2026: after the handbrake, on the throttle, the car straightened instead of staying
  in a power slide, and the wheel turned against him by itself): the arcade model has NO caster and NO slip-angle window, the
  front wheels point where the stick says (speed curve only). The drift layer's wind-back (`AM.straight`) acts only off the
  throttle for the stick / touch slider; for keys (`inp.analog === false`) it stays as before, so a key driver can still get
  straight. With the stick the wheelspin allowance also stays open while a slide is on (`v.drift` in `ask`). capA 0.72, push 3.2.
  The simulation model is unchanged. Do not bring the automatic counter-steer back into the arcade model.
- Drift hold 75 % weaker on the stick (11 Dec 2026, Martin, pad: handbrake + full lock at speed, the tail came round to ~90 deg and
  was shoved back in line; no power drift, no Scandinavian flick): `AM.stickHold` 0.25 scales the four pulls of the drift layer
  that put the car straight (capK, rateD, carry / carryMax, straight) for the stick and the touch slider. Keys keep them in full
  (without them the keys-flat-out checks spun to 90 deg). Measured, pad, 100 km/h handbrake + lock then throttle: coupe / M3 E36
  55 -> 90 deg (holds 77..83 at 1.5 s, was pulled back to 41), flick at 90 km/h 55 -> 77 deg; fwd / awd a few degrees more.
- Arcade model by drive layout (9 Dec 2026, a player: "four-wheel drive spins far too easily, rear drive too hard, front drive is
  fun now"): `AM.cls` in drive.js. awd: 30 % of `powerLoss` (it was 110 %, more than rear drive), rear side grip x 1.05 (evens
  the class's weaker rear tyres), wheelspin while asking 0.3; rwd: 100 % + 50 % while the driver asks for a slide (`ask`: more with the wheel let go broke the keys-flat-out check), wheelspin 0.55, and up to 1.6 under ~40 km/h on a lot
  of lock (`donut`: the car turns round its nose from a standstill). fwd untouched. Measured (pad, 80 km/h, stick 0.4, full
  throttle, 2.5 s): awd 36..39 deg -> 11..19, rwd 49..55 -> 52..57; keys tap-turn rwd 12..15 -> 18..22.
- At speed (9 Dec 2026, Martin: at 150+ km/h on Sõpruse pst / Mustamäe tee the car never stays straight, micro corrections
  overshoot until it hits a wall). Cause: a stick just past the dead zone at 150 km/h gave a 7 deg slide (coupe), 2.3 x the
  simulation model's heading change. drive.js: (1) `AM.hsExpo` softens small stick inputs from 70 to 140 km/h (`hsKmh`), full
  stick still gives full lock; stick only, keys unchanged. (2) `AM.hsDamp`: yaw beyond what the front wheels ask for
  (kinematic rate vF tan(steer) / wheelbase) is damped on the body while the car is not sliding (fades out 3..7 deg) and the
  handbrake is off. It never turns the wheels (no counter-steer), only takes out yaw the driver did not ask for. Measured at
  150 km/h, coupe: stick 0.3 -> 0.30 g (was 1.66 g + 7 deg slide), stick 0.6 -> a 17 deg slide, full stick unchanged; a stick
  pulse's heading change at 160 km/h 4.2 -> 0.2 deg. arcade-test and fast handbrake drifts at 110 / 140 km/h are unchanged.
- Speed effects (same day, `S.rush` 0 / 1 / 2, Seaded > Kiiruseefektid, default light): the chase camera rolls up to ~2 deg into
  the turn with the side force, the view widens a little more under hard acceleration, the bonnet / bumper views widen with
  speed, and on the look pass (tiers 3..4) the picture's edges streak towards the middle from 90 km/h (`uRush` in postMat:
  four more taps, skipped at 0; the middle stays sharp). Nothing on the light tiers but the camera moves.
- `node scripts/arcade-test.mjs [cars] [model]` prints drift numbers for both (handbrake entry held at ~30 deg on the throttle, a
  power slide and its recovery, steady cornering g). `MODEL=arcade node scripts/drive-test.mjs` runs the full check on the arcade
  model (it passes); the plain run checks the simulation model.
- (5 Dec 2026, superseded by the switch above: one model, the classic and Jolt-tyre models removed.) Tune `DM` for the
  simulation model, `AM` for the arcade one.
- Files: src/vehicle.js = the car's state, `CAR_SPECS`, `ASSIST_PRESETS`, `GRIP` / `DRAG` by surface, the sphere collision
  (`collide`). src/jolt-vehicle.js `JoltSim` = body, suspension rays and wheel pads on Jolt Physics (WASM, MIT). src/drive.js =
  engine, clutch, gearbox logic, differentials, brakes, tyres, steering, aids (`driveStep`, called by `JoltSim.step` at 120 Hz).
  src/carsetup.js = per-car setup (power, final drive, steering lock, ride) with the player's tune laid over it.
- Jolt loads as the page starts (main.js `startPhysics`, three tries) and the loading screen waits for it (`physReady`). Until
  `vehicle.sim` is set `vehicle.update` does nothing: there is no fallback model. Leaderboard times set before 5 Dec were driven
  on the old models.
- Driver aids (`vehicle.assist`; presets easy / medium / pro; everyone's default is `DEFAULT_AID` in vehicle.js + the arcade model since 6 Dec 2026 late: ABS on, every other aid off, automatic box, shown as Kohandatud; `aidv` 4 moved every player onto it once. A signed-in player's model + aids are kept on the account: main.js `prefsSync` / `prefsChanged`, GET / POST /api/prefs, D1 table `prefs` made on first use, migrations/0007): abs, tc, esc
  (0/1/2: damps the turn of a slide), steer (0/1/2: 1 and 2 keep the wheels closer to the tyres' peak angle), brake (25 % less
  rear brake while steering), box (auto / semi / manual). Leaderboard rows carry the preset (`assist` column), shown as a badge.
  The HUD's aid lamps (`v.aids`) fade in driveStep.
- Keys and pad drive the same model now (`ctl.analog` is no longer read by the physics); the steering rate (2.6 rad/s) is what
  makes a key press progressive.
- Exhaust flames: one per tailpipe, positions in `CARS[id].exhaust` (src/car.js), measured on each model (+x = left).
- Automatic clutch: the handbrake presses it on rear / front drive, so the engine revs freely and the turbo stays spooled; letting
  go dumps it. Four-wheel drive opens its centre coupling instead (front drive only while the handbrake is held).
- Jolt has no streets: under each wheel a 1.4 m static box is laid on world.ground() every step and the wheel rays hit it.
  Buildings, trees and walls are the sphere collision (vehicle.collide()) on the state Jolt hands back; building and parapet hits
  push sideways (`wallNormal`), never up into the air.
- Never write the Vehicle state back into Jolt unless the game changed it (`moved()`): rewriting the same state every frame
  made the car bounce at frame rates where some frames take no physics step (144 Hz screens).
- The wheel pads sit at `tyreGround()`: the highest ground point within 90 cm along the tyre's path, lowered 15 cm per
  metre of distance (`RAMP_K`), so kerbs, road edges (the road is 13.5 cm above the off-road ground in physics) and lumps
  in a lawn lift the wheel over a ramp instead of in one blow. Wheels are mounted DROOP (8 cm) higher with 8 cm more travel.
  Tyre forces act at -0.25 m (near the roll centre); roll is damped and held past ~11 deg. Test bumps on real ground: sample
  world.ground() along a line in the browser and drive the profile in Node (a 4 m embankment at 60 km/h is a real jump).
- Anti-roll bars are ours, not Jolt's (forces only while both wheels of the axle touch): Jolt's bar kept pulling with one wheel
  hanging off a road edge and rocked the car over the roof at 90 km/h.
- Jolt gives no tyre force (the callback returns zero), its engine sits in neutral and its brakes are zero. drive.js: a brush tyre
  with a static and a sliding friction value, relaxation, load sensitivity; the numbers are in `DM`. Never name another
  game in the code: the handling is called "the driving model" (Martin, 6 Dec 2026). The tyre temperature model is left out.
- Without traction control a soft limit keeps wheelspin around slip 0.4 x surface grip once the car moves (`DM.spin`): otherwise a
  rear-drive car on full throttle just turns round. The steering never goes further than 1.5 x the tyres' peak angle + a margin
  either side of where the front axle is going (that is also the automatic counter-steer), and turns less with speed
  (1 / 0.65 / 0.45 / 0.1 at 30 / 60 / 90 / 200 km/h).
- Keyboard, throttle always flat (Martin, 5 Dec night: "the car cannot be got straight, it always pulls somewhere"). Two causes,
  both fixed in drive.js: (1) caster: with the steering let go the front wheels turn to where the car is going (body slip beyond
  2 deg, weight 1 - |steer input|); with the wheels held straight a sliding car kept turning for as long as the throttle was down.
  (2) the wheelspin limit follows what the driver asks for (`k.ask`: steering held or handbrake): slip 0.1 (`DM.spinCalm`, near
  the tyre's peak) driven straight, up to 0.4 while steering. drive-test.mjs has the two checks ("keys, flat out"); keep them.
- The wheel is integrated implicitly against the tyre (4 substeps a step); tyre forces on the body are capped at what would stop the
  slip in two steps. Do not make either explicit: the tyre is far stiffer than a 120 Hz step can take.
- Three kinds of car (`DM.cls`, picked by `spec.drive`), by drive layout: rwd = rear LSD 75 Nm / 0.35 / 0.25; fwd = less grip along the tyre,
  stiffer along it, front LSD 0.65 / 0.35, rear open, springs 1.87 / 1.59 Hz; awd = 22 % of the
  torque to the front, rear tyres with less grip than the front ones (1.31 against 1.38), stiff rear differential, springs
  1.96 / 1.79 Hz. `spec.split`, `spec.arb`, `spec.lsd` and the setup's grip / spring / differential values are not used any more
  (left in the data). Also: on the overrun a four-wheel-drive car shares engine braking evenly, and the rear
  brakes are cut by ( rear grip / front grip ) ^ 3, or braking into a corner turned it round (Quattro: 42 deg, now 23).
- `node scripts/drive-test.mjs [carId]` (in npm test and the build): every car, 0-100, top speed, braking, cornering, handbrake
  turn (AWD needs 14 deg: the front wheels keep driving), reverse, full lock across a 4.5 cm kerb and off a 15 cm road edge at
  50 / 90 / 130 km/h without going over, two wheels off a 14 cm road edge at 90 km/h without rocking.
- Real-road check: `python3 scripts/jolt-route/sample-band.py 2000` (vite preview on :4173 and the city in public/city) samples
  world.ground() and surface() in a 24 m band along Sõpruse pst into .cache/band.json (~20 min);
  `node scripts/jolt-route/drive-band.mjs car=evo aid=medium` then drives it in Node with an autopilot, flicks and handbrake
  drifts, and prints wheels off the ground, roll and vertical speed.

- Added 6 Dec 2026 evening (Martin: "ehita ja pane live 3, 4 ja 5"), all our own, tuned in `DM`, measured by drive-test before / after
  (cornering g and 0-100 within 1-3 %):
  - Tyre temperature per wheel (`k.temp`, `w.temp`, `tyreTempGrip`): heated by slip power |Fx x slip speed| + |Fy x vy| / `tHeat`,
    cooled towards 30..65 C (rolling) faster with speed; grip peaks at 85 C, at most 14 % less. Starts at 60, a respawn keeps it.
    A long drift heats the rear tyres to ~140 C (-8 %), a burnout to the floor.
  - Two-stage dampers on top of Jolt's linear one (digressive past 0.1 m/s, rebound 1.2x / bump 0.9x below the knee), progressive
    bump stops in the last 3.5 cm, camber change with body roll (outer wheel tips out, mild grip loss beyond 3 deg off -2 deg).
  - In the air: stick yaws the car (`airYaw`), throttle lifts the nose, brake drops it (`airPitch`), against the levelling torque.
  - `v.load` (clutch torque / peak, smoothed) drives the engine sound's volume and brightness (main.js audio.update).
  - Chase camera (`camFeel`): falls back up to ~0.7 m under acceleration, closes in under braking, dips on vertical knocks
    (kerbs, landings); the high-speed shake is smooth waves, not per-frame noise. Pad and key response were not touched.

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

## Bridges and viaducts (Dec 2026)
- Heights come from the lidar surface model, not from guesses: `python3 scripts/bridges/fetch-dsm.py $CITY_CACHE` downloads the
  1 m DSM sheets (geoportal `ndsm_abs_1m_geotiff`, 4 MB a sheet, about 340 sheets) around every bridge of the OSM extract and
  writes $CITY_CACHE/dsm-bridges.bin (50 m blocks within 320 m of a bridge). prepare-extra reads it (`dsmAt`, `dsmRoad`):
  every point of a bridge way takes the deck height (`r.dsm`), the ramps and the streets around and under a bridge take the
  road surface where the DSM and the terrain model agree or where the reading continues the ramp from the deck outwards.
  Without the file the old way runs (flat-topped 3D structure blocks, straight decks). Run fetch-dsm before prepare-extra.
- Do not judge a road reading by the lowest or the median cell: `dsmRoad` takes the height most cells across the lanes agree on
  (cars and tree crowns are above, the bank beside the road below).
- Robots for what Martin saw at Pärnu mnt / Tehnika (10 Dec 2026): (1) `clash` in scripts/sweep/probe.js: rays down every 4 m
  over the middle and both lane edges of every car road; a scene mesh (building, parapet, gate arm) 0.5..2.3 m over the lane
  is a find, tagged with its scene branch. (2) `python3 scripts/sweep/wave-check.py`: decks and footbridges off a 30 m quadratic
  by over 0.6 m (`wave`) or too steep -> .cache/sweep/waves.json. (3) `python3 scripts/sweep/neardeck-walks.py` -> public/walkfix.json:
  base map squares / islands / footways (types 1 2 5 6, under 200 m2) within 8 m of a deck slab and lying mostly on ground car
  lanes, plus hand entries (`HAND`); roads.js `walkFix` drops them when the chunk's `chk` matches (after the deckext patch) and
  paints the class map under them asphalt (`c.walkGone`). Redo after a map rebuild. cars-on-walk.py (cars on pavement read off
  the photo) is a prototype: too many false finds to fix from.
- Big roads (kind 1) get a last pass that rounds every corner in the surface to 1.5 % per stretch. `BRIDGE_REPORT=file` lists
  every road bridge with its worst corner (`kink`, with the place), grade, headroom, piers and a height profile (`prof`).
- roads.js `deckX`: a slab edge more than 4 m beyond the carriageway on a side that is not joined is a misreading (the twin
  bridge, trees, a ramp; 9 m "footways" at Haabersti): the game draws a 0.9 m concrete edge there instead (7 Dec 2026).
- Deck width: `r.ext` = [ left, right, joined left, joined right ] of the way direction, the slab edge found on the DSM (two
  ways on one slab meet in the middle, no parapet there). It is piece[ 13 ] of a deck piece; roads.js draws the slab, a footway
  on a kerb where the slab is over 1.1 m wider than the carriageway, the parapets, and makes the whole slab driveable.
- Piers are planned in prepare-extra (`planPiers`), never guessed in the client: rows stand only where nothing passes under the
  deck (car roads with 0.45 m of kerb, footways, rails, junction mouths), in the median or verge, turned along the road below.
  Road decks: chunk `pr` (7 numbers a row: x, z, direction, half length, foot, underside, wall), drawn as round columns under a
  cross beam and solid (`roads.barrier`). Railway viaducts: prepare-extra writes into src/structures-data.json `p` (rows),
  `y` (deck height at both ends from the DSM) and moves an abutment out when the game's carriageway would run into it (`w`;
  `o0` keeps the outline as mapped). So prepare-extra changes src/structures-data.json: commit it with the map.
- The ground beside streets (7 Dec 2026, Martin: "the abutments' banks come out onto the road"): the base map's carriageways,
  medians, islands and footways within 6 m of a street are wider than the street raster, and past the raster the ground rose with
  its 12 m blend, so the banks under viaducts came out over the drawn lanes and the asphalt laid on them climbed. roads.js `AM`:
  those polygons are sources of the ground shaping too (nearest street's level, 18 m reach, not on walled streets) and the blend
  starts 1.2 m beyond their edge (`pad`).
- Streets under a deck are hidden from the lidar: they are laid straight between their measured neighbours, then cut down for
  headroom (4.6 m under a road deck, up to 6 m below the neighbours when the deck is measured; 4.5 m under the underside of a
  railway viaduct, rising at 6 % at most). `BRIDGE_REPORT` must show no `clear` under 4.5.
- structures-data.json also gets `g` (measured lying on the ground and without track: the game builds nothing) and `s` (the
  streets within 125 m, [ half width, x, z, ... ] each: the viaduct's banks are never heaped onto them; the game cannot ask its
  own street raster, a viaduct may be built before the streets around it are loaded).
- Railway viaduct materials are plain Lambert colours; with a canvas texture as `map` the decks drew black.
- The base map is drawn from above, so under a deck it shows the deck. prepare-extra cuts every base map surface along the
  slabs of all decks that are off the ground ("base map pieces cut along a deck"); under them the street is drawn from its way.
- Checks (vite on :5173): `python3 scripts/bridges/drive-check.py "x,z,radius" ...` (game coordinates, one or two places a
  call: the software renderer is slow) drives every lane under the decks (nothing solid within 0.7 m at bumper height, 3.2 m
  of headroom) and every deck at 0.5 m steps (no step over 7 cm, no hole). `scripts/bridges/view.py PREFIX "x,z,dist,az,el"`
  takes pictures from any angle, `plan.py x z R out.png` draws roads, slabs and pier rows from the chunk files,
  `profile-plot.py report.json out.png <way ids>` plots height profiles from the bridge report.
- `window.__game.loadBudget = 400` lets the software-rendered test browser build chunks at full speed.
- Footways on decks and tram beds (10 Dec 2026, Martin: the Pärnu mnt viaduct is wrong all along): a deck's spare slab is a
  footway on a kerb only under 3.4 m wide, so the viaduct's footways and cycle path drew as asphalt shoulder. src/deckwalks-data.json
  (`python3 scripts/bridges/deck-walks.py <osm.pkl>`: 40 OSM footway / cycleway bridges lying beside road decks) makes such a band a
  footway whatever its width (roads.js `walkNear`). Tram tracks on a bridge (deck pieces with w[ 10 ]) are laid on the concrete
  `verge` material, not road asphalt.
- Bridges made longer without a map rebuild (10 Dec 2026, Pärnu mnt viaduct: lidar says ~460 m, the map's deck was 315 m,
  the rest stood on an embankment): `python3 scripts/bridges/extend-decks.py <smooth.json> <dtm.tif>` writes public/deckext.json,
  a patch roads.js lays over the chunks it was made for (`deckExt`; `chk` = piece count + first way id and point, so a new map
  version skips it). The road pieces past the deck ends become deck (sub-pieces of two segments, slab edges halfway to the
  neighbour, the outer room as on the old deck) up to the abutment vertex where road - lidar ground is ~2.5 m (`BRIDGES`), the
  tram tracks get one deck piece each, rails there ride on it, pier rows every ~20 m clear of streets below, the base map's
  surfaces / raised pavements / fences under the new slab are cut away, the embankment's retaining walls end at the abutment
  with one end wall across it, joint caps and ghosts become deck. The embankment there was the streets' own ground shaping, not
  the terrain: taking the road off the ground raster takes it away; `cx` (rows like the walls' `c`, added in prepWalls) only
  evens the rest to the 1 m lidar terrain. smooth.json = world.smoothAt on 1 m cells round each end (scripts/walls/probe.py).
  Guard rails and other raceway things on the new slab stand on the deck (`roads.deckOnly`, only inside the patch's `slabs`).
  Joint caps (`jc`: x, z, r, y, SURFACE) are left alone: their fifth number is the surface (1 = setts), not the level.
  Footway / cycleway bridges OSM maps beside a road deck (the deck's own sidewalks, `walkNear`) are dropped from `d.d`:
  as footbridges they read their heights off the lidar beside the deck and waved 8 m up and down (Pärnu mnt, 10 Dec 2026).
  Map buildings that stand up through a deck are cut by open boxes in src/deckcuts-data.json (world.js passages).
  `?nodeckext` in the URL shows the map as built. Checked: drive-check.py at both ends (no steps, holes or new blocks), pictures.
  Redo after a map rebuild (or put the deck extents from DSM minus DTM into prepare-extra and drop the patch).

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
- Fuel station canopies: scripts/ground/fuel.py -> src/fuel-data.json, src/fuel.js (see "Car parks and fuel stations" below).
- Short covered streets (Tatari) are passages: the building is cut, the street stays on the ground.
- Map build order: fetch-dsm.py (once), prepare-extra, build-ground.py, pack-city (rm public/city/pk_o_* first). Road checks: `npm run roads:check`.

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

## Road paint: one plan for the whole map (Dec 2026, replaces both the pixel trace and the paint computed in roads.js)
- Martin: lines must be straight, never on top of each other, no zigzags, and feel like real Tallinn. Tracing the photo pixel by
  pixel gave squiggles; computing per OSM way gave side steps at every joint. Now `scripts/paint/plan-paint.py` plans all paint once:
  - axes.py: painted pieces (mark > 0) are joined into chains (straight on through junctions) and get a smooth axis (penalised fit
    on third differences, then stretches straight within 20 cm made exactly straight).
  - strip.py: the 10 cm orthophoto unrolled along the axis (u along, v across). detect.py reads it row by row: a lane line is a
    row position fitted over tens of metres (constant, one slope, or pieces of 30 m and more) plus solid / dashed stretches
    (dash patterns snapped to 1/4, 3/4, x/6, x/8, x/12 m); zebras and stop lines are columns. Cars are masked.
  - The line is drawn again from those numbers along the smooth axis: the photo says where, the axis gives the shape.
  - Where the photo shows nothing (trees, worn paint) or a car queue hides the road, lanes are computed from the piece (same rules
    as before: lanes by width, 3.6 m cap) on the same axis; computed lines stop where another painted chain crosses, solid for 20 m before.
  - Tidying (v3, 4 Dec): (1) the photo is not read in tunnels or under a bridge deck 2.5 m or more above (`hidden`), lanes there
    are computed; (2) every line belongs to one carriageway: where it lies on another parallel chain's carriageway that is nearer
    in half widths, it is cut (that chain reads it itself); (3) lines stop at the map's junction boxes (`jb`), a one-axis box lets
    lines along its axis run on; (4) no two parallel lines within MINLAT = 2.5 m across the road (a computed line needs 3.1 m
    beside a photo line): the better one stays (photo first, then length x strength). v2 only dropped lines within 0.3 m and had
    198 of 1 340 km of line lying 0.5 .. 1.7 m beside another one (old paint, rails, the neighbour carriageway's line read twice).
    Check with a script that samples every line and counts parallel neighbours within 1.7 m: now under 1 km.
  - Map crossings (OSM `x`) are added where the photo has no zebra within 9 m.
- Photo sheets: all 410 km squares with painted roads have a 10 cm sheet (also outside Tallinn; `scripts/paint/fetch-ortho.sh`,
  11 GB, 15 min). Run: `OF=<sheets> J=2 python3 scripts/paint/plan-paint.py` (17 min, needs public/city and 7 GB of memory: run nothing heavy beside it), writes
  public/paint/q_<Ekm>_<Nkm>.json + index.json (447 packs, about 6 MB). Preview without the game:
  `DEBUG=out.jpg python3 scripts/paint/plan-paint.py E N SIZE` (plan over the photo, and out-g.jpg as the game would paint it).
- src/paint.js loads the packs; roads.js draws `l` (polyline, dash on / period / phase so dashes carry on across chunks, flags:
  1 double, 2 / 4 kerb on the left / right), `q` (quads) and `a` (arrows [ x, z, yaw x 1000, m ] in the middle of their lane) and, when the index exists, draws no computed lane lines, `ml`, zebras, stop lines or arrows at all.
- Arrows: the map's turn-lane arrows (`ar`) moved to the middle between the planned lines (or line and kerb) and turned along the
  axis; dropped when no lane fits, on a line, on a zebra or within 4 m of another (about 1 500 kept).
- Wheel tracks beside the lines (`wear`) are gone since 5 Dec 2026 night, see "Asphalt patches and tyre marks".
- Clear photo, no paint = no paint (Martin, 7 Dec 2026): computed lanes only where the photo cannot tell (tree crowns, deep shadow,
  car queues, a deck or tunnel above, no sheet). Per 10 cm column the share of grey asphalt pixels (sat < 60, grey > 45, no car)
  over 10 m decides `clr`; a clear stretch where the detector found no lines is left bare, unless a 20 m row profile still shows
  faint worn paint (peak / median >= 3.3 and peak >= 0.02, `FAINT`): then the lanes are computed as before. Computed bits under
  40 m with no photo lines beside them (a lone car on a bare road) are dropped. `COMPUTE_ALL=1` restores the old behaviour.
- Bridge decks are never read from the photo: it is not a true orthophoto, a deck 8..12 m up leans 1..3 m off its place with the
  parapets' shadows on it, and lines read off it came out skewed and broken (Ülemiste). On a deck the lanes are computed along
  the deck's own axis. Computed deck / tunnel lines carry flag 16 / 32; roads.js draws them on that level first (`ORD`).
- roads.js paint heights: every piece (dash, line, zebra stripe, stall line, arrow) keeps to one level (`yAtL`, `reset()` per
  piece): a stripe at a deck's edge used to take one corner from the deck and three from the street below and hung as a blade.
- Lines carried across under a bridge (7 Dec 2026, Martin at Pärnu mnt over Järvevana tee: edge and median lines bent under the
  bridge): a photo line that stops where the photo cannot see (deck above, its shadow, trees, cars; not a clear bare stretch and
  not the chain's own deck) is joined to the next photo line of its chain within 90 m when they lie 0.7 m apart at most across the
  axis and the join leaves and meets them in their own directions (4 deg); no computed lanes are added over a joined gap.
- Not planned yet: paint on streets OSM calls unmarked.
- Parked cars traced in the Dec pilot (Mustamäe tee box) live in scripts/paint/cars/p_*.json and are copied into the packs (`c`).
- Since map 2026-12-05a every car piece carries its way id (index 12); in the maps before it was null.
- Game from above for checks: scripts/paint/topview.py (slow: software WebGL, minutes a picture).

## Tallinn badges unlock cars (Dec 2026)
- src/badges.js: 25 TLN tokens (badges) open the Celica GT-Four WRC, 50 the Skyline GT-R R34, 75 the GR Yaris Rally1, 100 the
  F40 LB-Works (`UNLOCKS`, capped at the number of tokens the map has). Every other car is open from the start. The count is
  `game.found.tokens` (local `tokens2`, merged with the account), so no new server state.
- main.js: `carOpen(id)`; `selectCar` refuses a locked car. The garage can show a locked car (`gview`, `viewId()`): full model on
  the turntable, the lock box (#glock: "12 / 25 Tallinna märki", bar, how many missing) and no setup rows. OPTS.car (pause menu)
  only lists open cars. A claim shows #tlnbar (4 s, car icons public/cars/<id>.webp at their thresholds); a newly opened car (badges or
  XP) gets the #unlock notice once (`unlocksShown` in the store; also for badges found earlier or on another device).
- The unlock notice (Dec 2026, Martin: a card in the middle of the screen during a race hid the road and its button did not work on
  the pad): a small row at the top (`showUnlock`, `hudSlot()`: under the race timer, else the top edge; ui.css `#unlock`), never
  a card over the road and never a pause. Free roam: 8 s with "Proovi kohe" (pad D-pad down drawn as a D-pad glyph, Enter, a tap;
  pad A is the handbrake) that swaps the car where you are. In a race (`game.run`): 5 s, text only, once (`ulTold`), no swap; the
  offer with the button comes when the run is over. It waits for the badge bar / level-up (`ulWait`). In a race the level-up is a
  slim row under the timer (`#lvlup.mini`) and the badge bar moves under the timer too. Keep new in-drive notices in that row.
- Minimap: unfound badges within 300 m (`mini.tokens`). Big map: badges still to find per district (`DISTRICTS`, nearest centre).
- The four badge cars are `fixed` in car.js DEFS: livery and wheels exactly as the model came, so the garage hides colour, rims and
  plate for them (#v-garage.fixed, body.carfixed for the pause menu) and they carry no Estonian plate.
- Models: scripts/models/build-cars.mjs (raw files are Martin's Downloads: tr-celica_wrc.glb, tr-r34_brian.glb, tr-gryaris_wrc.glb,
  tr-f40_lbworks.glb). New options there: `wheelMat` (wheel parts by material), `wheel( label, material )`, `drop` as a function,
  `dedupTris` (the Celica stores every panel twice, facing in and out: z-fighting noise), `err` (simplify error), `pbr` (these
  exports are all metalness ~1 and went black under the sky reflection: only real metal stays metal).
  Lamps (LAMPS / REV) and tailpipes (DEFS exhaust) were read off rear views with a 10 cm grid. Car icons: 3/4 render, cropped, webp.
- Interiors: the 22B and Evo keep their cabins now (only needles, LEDs and mirror glass are dropped), the Sierra its seats; the BMW
  E30 and Porsche 930 models have no seats, so car.js adds period sports seats (`SEATS`, body frame, they drop with the shell).
- Sounds: F40 from Freesound V8 recordings, R34 from the Wikimedia Commons R34 recording, the Celica from Commons recordings of
  Toyota's own ST185 (1992) and ST205 (1995) WRC cars, the Rally1 from Commons videos of the GR Yaris Rally1 testing before WRC
  Croatia 2024 (plus a Freesound rally car interior for the low revs). upload.wikimedia.org and the Commons API do not answer this
  container: search and download on Martin's PC (device shell, ffmpeg there turns a webm into opus), stage the files and put them
  in .cache/audio under the record's key, then run do_car with that record (as in the Dec 2026 session).
- Real recordings from Commons since Dec 2026 also for the F40 (Ferrari F40), 300ZX (stock 300ZX + one with a modified exhaust) and
  Sierra (Sierra RS Cosworth + Sierra, CONF 3; it used to borrow the Subaru). Commons has nothing for the 930: the Porsche keeps its
  Freesound 911 recordings; the Evo already used the Commons Evo VI recording. 22B, Volvo and E30 are Martin's own clips.
- Stage recordings have no idle and a lot of noise: engine.py takes the lowest steady stretch as idle when there is none, and
  `engine.CONF` (pitch confidence, default 5) was 3.5 for the Celica's short passbys.

## Car models: what went wrong on 4 Dec and how they are built now (5 Dec 2026)
- Check every new or rebuilt car in pictures before it ships, from four sides, next to the source file: creased panels,
  missing or pale tyres, wrong paint and colourless lamp glass all got through on the XP cars because nobody looked.
- build-cars.mjs `budget()`: the triangle budget is paid by the cabin, engine, underbody and tyres. The skin (paint, glass,
  lamps, chrome, grilles, badges, rims: `SKIN_RE`, per car `skin` / `hard`) is thinned only by 0.5 .. 1.5 mm a metre, with
  normals and texture coordinates in the error, and skin parts under 6 000 triangles are left whole. One even ratio over
  the whole file (the old way) creased doors and wings and crumpled lamps and badges.
- Lamp lenses: a red or amber glass material keeps its colour and is nearly opaque. All transmission glass used to become
  the windows' grey tint, so tail lamps and indicators looked like empty glass (M3 E36, Quattro, Celica, Supra).
- A mirrored part (negative scale in the source) has its triangles turned round after the bake, or its outside is culled
  (the RS2's right-hand tyres showed the pale rim barrel instead of rubber).
- Per car: Supra Renaissance Red with real paint values and silver alloys (its paint came pink and all metal, its rims with
  a black texture); RS2 Nogaro Blue, fuel flap painted, dark tyres, arch liners kept on the body; Delta dark tyres; Celica
  red and amber lamp covers.
- Volvo 850: `node scripts/models/volvo-lamps.mjs` (third pass, after build-cars and fix-cars) gives the tail lamps their
  plastic colours as on the real estate: amber indicator on top of the pillar, red brake and tail lamp, clear reversing
  lamp, red tail / fog lamp. The cover glass behind z = -2 is its own, almost clear material.
- Icons public/cars/<id>.webp (355 x 198, transparent) are re-rendered when a model changes its look.
- Celica wheels and Delta cabin (10 Dec 2026, Martin: Celica rims ugly; Delta's cabin, exhaust etc all white). build-cars.mjs
  `skinWheels` (material regex): those wheel parts are skin in `budget()`, so the Celica's OZ rims (material_16, dgray) are no
  longer thinned with the cabin into crumpled spokes; its brake discs stay in the wheels (the 64k calipers still go). Delta:
  'interior' (40 % grey, read white at noon) is dark charcoal, 'chrome' (tailpipe, nuts) dark steel. The published delta.glb
  was patched in place with scripts/models/delta-cabin.mjs (a fresh build also needs the livery steps). LODs and icons redone.
- Raw files: Martin's Downloads (tr-*.glb, ts_*.glb, porsche930.glb, sierra.glb); copy them to scripts/models/raw under the
  names in CARS (`src`). `CARS=id,id node build-cars.mjs` in scripts/models writes out/<id>.glb: copy to public/models.

## XP cars (Dec 2026)
- Ten cars open with XP levels (badges.js XP_UNLOCKS): golf2 5, m3e36 8, evo190 11, rs2 14, m5e39 17, supra 20, delta 23, quattro 25,
  pikes 27, fiesta 30. Their models load on demand (car.js LAZY_CARS, carModel( id )): makeCar / makeShowCar / the ghost show the
  procedural stand-in (car.js `stand`) and swap in the model when it arrives. Icons public/cars/<id>.webp (3/4 render).
- build-cars.mjs: `wheelVol` (tyre material regex or ( label, material ) => bool) finds the four tyres and moves every triangle
  wholly inside one tyre's cylinder into that wheel (rims, discs, nuts), whatever the export calls them; `wheelKeep` keeps
  calipers on the body. `rot` turns Z-up exports (Delta). `renormal` drops faceted normals so the 1.5 M-triangle Delta and
  Quattro can simplify. Supra: the two people in the cabin are dropped (Object_62/222, Material.011, Dookgt, Material.008).
- Fixed liveries (no repaint): evo190, delta, quattro, pikes. The Fiesta export has no textures: colour 0 is Tänak's 2017 M-Sport livery
  (white with blue facets) drawn in the paint shader from the body-frame position (car.js `LIVERY_GLSL`, DEFS `livery`); other colours repaint.
- Estonian plates on golf2, m3e36, rs2, m5e39, supra, fiesta (PLATES), read off orthographic end views with a 5 cm grid and
  ray-cast depth (.cache/view/plates.html). The fixed-livery cars carry none, like the badge cars.
- Sounds: golf2, m3e36, m5e39 from Freesound; delta, pikes, fiesta share rally recordings (278188 is CC BY-NC); evo190 from a
  Commons 190E recording (a plain 190E, no 2.5-16 on Commons), quattro from two Commons Quattro S1 recordings (1985 car, Gorjanci
  hill climb 2014). supra borrows the m3e36 (the only Commons A80 clip revs to ~2 000 rpm and builds no loops), rs2 the touring
  (Volvo turbo five; Commons has no RS2). Feed staged Commons files to do_car by serving them from .cache/audio under the record key.
- Car data tuned earlier: rs2 mass 1510, delta 1360 (road car weight), m5e39 power 2.0, supra 1.75.

## Circuits: the rules (Martin, 5 Dec 2026)
- Circuits taken out (Martin, 11 Dec 2026): Vanalinna ring, Pirita rannatee, Mustamäe ring, Lasnamäe kanal, Nõmme metsaring,
  Rannamõisa pankrannik, Õismäe ring and Lauluväljaku ring are gone as circuits and modes, and so is everything that dressed
  them (kerbs, tyre walls, flags, boards, gantries, rubber line; their raceway-data.json sites and dress.py SITES). The streets
  there are plain city again. The map's own four still sit in public/city/game.json: src/poi.js `DROP_TRACKS` filters them out
  (and the others, by id and name) until the next map build, where prepare-extra no longer makes them. The Lauluväljak
  grounds stay (stage, tower, paths) without the lap's gantry, grid, tyres and flags. Left: Linnaring 2006 / 2007, Tondiringid,
  Kloostrimetsa ring, the Tabasalu kart track and the gymkhana courses. Do not bring any of the eight back without asking him.
- A circuit drives as traffic does: with the one-way streets, on its own carriageway of a dual road, only turns a car may make.
  Never route a lap, forward or reverse, against a one-way carriageway; the reverse lap is routed on its own, it is not the
  forward lap backwards.
- No gate in or right at a bend: every checkpoint and the start / finish stand on a straight. src/gates.js `straightGates`
  moves a gate that lands in a bend (the lap turns 8 degrees or more within 30 m) to the nearest straight stretch; src/poi.js
  runs it over every city circuit when the game data loads (the map's own and the routed overlay; not the kart track, the gymkhana courses or circuits laid by hand, `by` in
  tracks-data.json: the Linnaring layouts keep a gate on each U-turn on purpose).
- New circuits join the other city circuits in the list (poi.js puts them ahead of the kart track and the gymkhana courses),
  never at the end of it.
- `node scripts/tracks/check-tracks.mjs` (needs public/city) checks every lap both ways: metres against a one-way
  carriageway, metres outside every carriageway, gates on a bend before and after the move. Run it after every new circuit
  and every new map; it must exit 0. A circuit Martin has not been told about should also be driven once before it ships:
  Toompea ring passed the route checks and was still broken to drive; it was deleted on 5 Dec 2026.

## Track atlas: finding new circuits (11 Dec 2026)
- Martin cannot trace a lap on the map, so new circuits are picked from a generated atlas (artifact "Raja-atlas", project doc
  `claude/raja-atlas.md`). scripts/tracks/atlas: `load.py Tallinn.osm.gz net.pkl` (car ways with lanes / width / surface, turn
  restrictions, base map), `generate.py net.pkl cands.pkl 50` (laps through 3..4 anchor junctions, legal turns only, no street
  piece twice, no yards / living streets / unpaved, the reverse routed on its own; scored for long straights, fast corners,
  technical stretches and chicanes; ~25 min on 2 cores), `export.py net.pkl cands.pkl <dir> 16` (base.json + cands.json for the
  page, a start 250 m before the end of the longest straight, T1..Tn numbered from it). Needs `ROOT=<repo>` and pyproj, shapely.
- A lap Martin picks is then built the normal way (route.py CIRCUITS with the atlas lap's streets as `prefer`, build-tracks,
  dress.py, checks): the atlas is the choice, not the build. Widths in it are guesses from OSM lanes.
- Martin, 11 Dec 2026: laps never cross. generate.py drops a lap that passes a node twice or whose line is not simple (also over or
  under itself on a bridge); export.py picks only laps that stay 25 m or more from every other pick and never come within 35 m of
  the circuits that stay (Linnaring 2006 / 2007, Tondiringid, Kloostrimetsa tee).

## Extra circuits without a map build (Dec 2026)
- Nõmme metsaring, Rannamõisa pankrannik and Linnaring 2006 / 2007 are an overlay (Toompea ring was deleted on 5 Dec 2026):
  src/tracks-data.json, appended in src/poi.js `applyPoi` to the map's own tracks (ids not in the map win nothing: the map's own wins).
- The routed three, from OSM: `python3 scripts/tracks/osm_graph.py Tallinn.osm.gz graph.pkl`, then `python3 scripts/tracks/route.py graph.pkl routes.json`
  (CIRCUITS: via points, optional street pin, `prefer`, `k` penalty, `rvia` when the reverse must take other streets; routing obeys oneway,
  turn restrictions, no U-turns), then `node scripts/tracks/build-tracks.mjs routes.json` snaps every point onto the published road pieces
  in public/city (direction-aware, 18 m, height continuity), resamples at 5 m and puts a gate about every 350 m. It keeps the
  entries it did not build (`by`).
- Linnaring 2006 (Smuuli tee) and Linnaring 2007 (Laagna tee) are laid by hand from Martin's drawings of the street race:
  `python3 scripts/tracks/linnaring.py` (needs public/city only). They replaced the routed "Lasnamäe Linnaring" (id `linnaring`,
  5 Dec 2026: Martin called it rubbish). 2006 runs forward the way the race ran, against today's one-way direction; its reverse is
  the legal way round. 2007 runs between the two paved crossovers of Laagna tee's median, found in the map's own surfaces.
- Gates (Martin, 5 Dec): never in a bend, and one stands ON every U-turn so the turn cannot be cut. `gws` (per gate, 0 = default)
  gives such a gate its own width: modes.js draws it that wide and counts a pass only within width / 2 + 1.5 m of its middle.
  linnaring.py fails when a plain gate stands in a bend of 4 degrees or more.
- Rebuild after a new map version (pieces move): run build-tracks and linnaring.py again; build-tracks prints the points off the
  road, linnaring.py stops when a road or a crossover is gone.
- Leaderboards take any track id, so new circuits need no worker change.

## Design system and the menu (Dec 2026)
- Menu v2 (11 Dec 2026, Martin: "build the new UI and put it live"): the Stitch redesign he picked is laid over the same markup in
  `src/ui-v2.css` (imported after ui.css). Tokens in ui.css `:root` changed with it: amber `--ui-focus` #f5b041 (+ `--ui-focus-hi`),
  cyan `--ui-collect` #00a6e0 (+ `--ui-collect-hi`), surfaces #1d2027 / #272a32 / #32353d with a 1px `--ui-line` outline.
  Type: the game's own fonts stay (Martin, 11 Dec 2026: "use the font we had before"; Alata / Instrument Sans / Red Hat Mono were
  tried for an hour and dropped): Barlow Condensed (`--ui-display`, headings, tabs, buttons, labels), Barlow (`--ui-body`), the
  wordmark in Michroma; `--ui-mono` is Barlow Condensed with tabular figures for every number. menu.css reads the same variables. New pieces: Avaleht's right column
  (`#hub-side`, hub.js `side()`: your car + setup line, career rank), the garage's category tabs (`#g-cat`, Värv / Seadistus,
  store `gcat`) and fleet box (`#gfleet`: count + drive filter chips, `#gcars[data-f]`), the song playing in the hint bar
  (`#hb-song`, updateMiniPlayer), the sliding section pill (`#tabpill`, main.js `placePill`). Motion: a screen enters in 200 ms
  from the side you went (body `data-dir` set in showView), home tiles come in one after another, buttons press to 0.98;
  all off with prefers-reduced-motion. Checked at 1440 x 810, 390 x 844 and 844 x 390.
- Menu v3 (11 Dec 2026, Martin's second Stitch export, "build it, match our game, leave out what has no feature"): still the same
  markup with `src/ui-v2.css` overrides ("Menu v3" blocks at the end). Garage: three category tabs (Värv: colour, own colour,
  plate; Veljed: rims; Seadistus: height, suspension, exhaust; `setGarageCat`, `.gc-off`; badge / fixed-livery cars only show
  Seadistus), a mirror floor (three's `Reflector` under a semi-transparent gradient floor, `showMirror`, 0.6 of the screen, 0.4 on
  phones) and no red ring. Sõida: discipline tiles carry an icon, a kind colour and a short count. Edetabelid: kind-coloured chips,
  two columns of board cards, your best in the head (#lb-best), the nearest rival with "Sõida kummituse vastu" (`raceGhostOn`),
  a driver-aid filter (`lbAid`) and a timing sheet (#, driver + car, aid badge, gap, result). Karjäär: the next XP car in the
  banner, a challenge grid in kind colours (`.cr-pill`: circuits, sprints, daily, drift, jumps, badges, viewpoints, fuel, speed
  cameras, street records, photos, food, courier), districts 4 across. Results: banner (place, title, best lap / total time),
  laps table (`o.lapList` from circuitResult), XP and actions on the right. Pause: floating card + on desktop the music player
  with its list on the right (#p-mp, body.p-open hides the HUD player). Settings: full width, each tab's sections as cards.
  Left out of the export on purpose (no feature): driver / safety ratings, tiers, licence, racing number, liveries and finishes,
  rim models and sizes, caliper colours, lobby / friends / live multiplayer, force feedback and steering lock, map datum,
  ray tracing, sector splits, a HUD tab.
- Tokens and component classes: `src/ui.css` (`--ui-*`, `.ui-btn`, `.ui-tile`, `.ui-bar`, `.ui-car`, `.ui-lv`, `.ui-label`, `.ui-hero`, `.ui-chip`,
  `.ui-stats`, `.ui-rows`). The brand book with the same tokens is the Claude Design System artifact "Tallinn Racing". Build every new
  menu, pause page, overlay and HUD panel from these; do not add new colours or one-off button styles. `src/menu.css` is the older
  layout (races, garage, settings, pause); the block at the end of ui.css keeps it on the same rules until those screens are rebuilt.
- Rules: yellow (`--ui-focus`) is focus, the active tab, the ONE primary action of a screen, and XP. Red (`--ui-accent`) is brand only
  (level badge, logo): never a button, a selected state or an error. Blue (`--ui-collect`) is collectibles. Panels are opaque
  `--ui-surface`, never over the car. No gradients, glows, shadows or blur in new work. No text under 12 px. Pad first: every screen
  works with D-pad + A/B; nothing is hover-only. Locked things say their condition ("Tase 11", "50 märki"), never just "locked".
  No medals or grades (Martin: casual and fun). Sizes in rem (fitUI: 1rem = 14 px at 1440 x 810); check 5120 x 1440 and a phone.
- Never name a class `.big` (menu.css has an old `all:unset` rule for it).
- Sections (top bar, `SECTIONS` in main.js): Avaleht (`home`), Sõida (`modes`), Garaaž, Karjäär (`career`), Edetabelid (`boards`);
  settings is the gear. LB / RB and Q / E walk the sections (`cycleSection`), LT / RT and PageUp / PageDown the tabs inside one
  (`cycleTabs`); in the pause menu LB / RB stay its tabs.
- `src/hub.js` (`initHub( c )`, `hub` in main.js): `home()` fills the four tiles (next XP car, next badge car, rival from the boards,
  a track not driven yet), `career()` the profile, `show( o )` the results screen. Every string goes through `t()`; add the English
  to the first line of EN in i18n.js.
- Results screen (`openResults( o )`, #results): after a sprint's finish (Game `onFinish`), and for a circuit when the session is
  ended from the pause menu with at least one lap (`circuitResult`); circuits are endless hot-lapping, so never after each lap.
  It holds the game like the pause menu (`paused = true`, `hub.open`, `body.rs-open` hides the HUD); B / ESC leaves to free roam.
  The XP shown is what the ledger gave since the run began (`hub.runReset` on Game `onRun`, `hub.runGain` from the ledger's gain).
- Menu check without a GPU: `npx vite build && npx vite preview --port 4173`, then Playwright with Chrome
  (`--use-angle=swiftshader --enable-unsafe-swiftshader`), set `__game.loadBudget = 400`, wait for #loading to hide or get the class
  `gate` (then press a key); about 3.5 minutes to load. `__game.showView( id )`, `__game.openResults( o )`, `__game.hub`.
- Garage, one grid (9 Dec 2026, Martin: the cars were hidden in three tabs, and from a drive he had to go Back, Menu, Continue):
  every car is on one grid (#gcars, no group chips), ordered own, XP by level, badges by count (`garageCars`); each card says its
  progression road (`.gtrk`: "Algusest" grey, "XP · tase N" yellow, "Märgid · N" blue). The pad / arrows move on the grid with
  `moveDir` and the card reached shows its car (`_peek`); A / click on the card already picked drives it (`garageGo`). Opened from
  the pause menu or the results screen (`openGarageFromDrive`, `garageFromDrive`): the button reads "Sõida edasi" and it, the
  second A and Back / ESC all go straight back to the street where the car stopped (`startGame( { resume: true } )`, the song plays
  on). `--gch` (the grid's height, a ResizeObserver) keeps #gi and #gthumb above the grid. Phones: one row scrolling sideways.
- Quick car change (9 Dec 2026, Martin): the pause menu has Garaaž right under Jätka; in the garage up from a car card goes
  straight to #g-go (`moveDir`); pad A held 2 s (pressed inside the garage) drives off with the car shown (`garageHold`), #g-go fills while held.
- (Superseded by the grid above.) Garage (stage 2): the strip shows one of three groups (`groupOf`: own, xp, badge; chips #ggroups, LT / RT), cards carry the
  thumbnail public/cars/<id>.webp (every car needs one: `npx vite --port 5199` + `python3 scripts/icons/render.py [id ...]` renders
  the missing ones from the real model, 355 x 198, cropped to the car). The info panel (#gi) is on the right with the one primary
  button; a locked car is compared with the one you drive. `makeShowCar` keeps the last 7 built cars (`showCache`), never shows the
  procedural stand-in (the thumbnail #gthumb stands in while a model loads) and precompiles shaders; `warmGarage` loads the
  neighbours' models, then the rest of the group one at a time while the garage is open.
- After Martin's first play (5 Dec): every car icon is rendered by scripts/icons/render.py at ONE angle (nose to the right); run it
  for all cars after the models change. Locked cars are black and white (colour = yours), no red level square any more: the
  player is an avatar (src/avatar.js `avatarSVG( n )`: a cartoon racing driver put together from vector parts, see the lists
  there; look them over with `node scripts/avatars-sheet.mjs 60 > sheet.svg`; `avatarOf`: hash of the user name, a stored random
  one for a guest) + name + "Tase N · tiitel". The header has no language switch (Seaded > Üldine > Keel) and no gear icon (Martin read
  it as a sun): a text button "Seaded". Back returns to where a tile, card or the chip took you from (`viewStack`, `{ push: true }`);
  a section tab clears it. Selecting a car in the garage does not rebuild the street car (`carStale`, `syncCar()` on the way
  out): that rebuild was the 1-2 s wait. The badges are called "Tallinna märgid" in the menu (not "TLN-märgid").
- Sõida (stage 3): the disciplines are tiles across the top (#ev-tabs, `buildEvTabs`: free roam first, it starts at once; then
  EV_CATS, each with its progress line), events are cards in a grid with their map line (#ev-list), the detail panel is on the
  right. Gymkhana is its own discipline (`gym`): its cards are tracks with `gym`, keyed 'circuit:<track index>' like circuits,
  so a new circuit or course lands in the right place by itself (`openEvent` switches to `gym` for such a track).
- Directions: `moveDir( dx, dy )` moves the focus to the nearest item in that direction on screen (edge gap first, then how far
  out of line); up / down use it everywhere, left / right after the special cases in `navSide` (option rows cycle, tabs switch,
  garage cards pick). A new grid or row of `.nav` items needs no navigation code.
- The focus box (#focusbox, main.js `trackFocus`, ui.css): a white / dark / yellow frame drawn over everything around the item
  with `.focus`, sliding from item to item. On while the keyboard or pad steers (`navKeys( true )`, body.navkeys), put away by the
  mouse or touch. Everything a player can use must carry `.nav` (form rows too: Enter on a row focuses its field, `fieldKey`
  lets up / down leave a text field). In the top bar left / right only move the frame; A / Enter opens the section. The stick
  and a held D-pad repeat (0.38 s, then every 0.13 s). Do not style focus per component any more: the box is the focus.
- Still to do (plan in the project doc `claude/menuu-overhaul-skoop.md`): the setup tab for Jolt tuning in the garage, camera
  travel between sections, menu sounds, phone polish, the pause menu on the same components.

## Fuel brands, city limit signs, ground tones (Dec 2026)
- Fuel station looks: see "Every station to the Kristiine standard" below (src/fuel-kit.js `STYLES`; the old `BRANDS` table in fuel.js is gone).
- `python3 scripts/street/build-signs.py $CITY_CACHE` (needs Tallinn.osm.gz and public/city) -> src/signs-data.json, drawn by
  src/signs.js: where OSM's trunk / primary / secondary ways cross the Tallinn boundary relation, inbound traffic gets the white
  TALLINN sign, outbound the same struck through, and on roads 1, 2, 4, 8, 15 a blue distance board 150 m on (road kilometres
  from the centre in `DEST` less the straight line from the centre x 1.12). 31 signs, on the right-hand verge, not solid.
- The asphalt tile (roads.js `textures`) has no dark patches any more: on a 4 m tile they repeated as rows of spots across car
  parks. Lawn (ground class 0) is a calmer green.
- Background jobs in a cloud session: start long runs with the Bash tool's run_in_background, not `nohup ... &` (those were
  killed while the session waited on a slow tool call).

## Big roads out of town: shoulders, not footways (12 Dec 2026)
- Robot 4 photos (Martin agreed): on motorway .. secondary roads outside the town (roads.js `inTown`: the convex hull of the town
  limit signs in src/signs-data.json + 120 m, as build-rails.py) the paved shoulder had come out as a footway on a kerb between
  the lanes and the rail. Three places, all in roads.js and only outside the town: `deckBody` lays the 1.1..3.4 m spare slab
  of a kind-1 deck as asphalt (a footway only where OSM maps one, `walkNear`); `sw` raised pavement pieces lying mostly within
  half width + 4 m of a kind-1 way are dropped (with the lane test, `onShoulder`); ground class paving (7) in that band is
  drawn as asphalt (6) in `useClass`. Inside the town nothing changed.

## Map 2026-12-05a: pavements along streets, parking and stop signs (Dec 2026)
- build-ground.py: outside the base map's footways, ETAK's traffic area (1:10 000, it spills over lawns and yards) is a pavement
  only within 5 m of a carriageway edge.
- prepare-extra: prop 31 (blue P, props.js) where a car road crosses the edge of a public surface car park of 600 m2 or more
  (not access private / no / customers_only), at most two a car park, on the arriving driver's right (about 1 700 signs);
  prop 30 (bus stop sign on a pole) instead of a shelter where OSM says `shelter=no` (267 stops).
- Full rebuild as run on 5 Dec (2 cores, 8 GB): Tallinn.osm.gz (bbbike), kataster zip, fetch-tar.py (only road, walk, yard, square
  are used: stop it after `square`, about 45 min) + export-tar.py, ETAK from
  `https://geoportaal.maaruum.ee/index.php?lang_id=1&plugin_act=otsing&andmetyyp=ETAK&dl=1&f=ETAK_Eesti_SHP_<transport|kolvikud>.zip&page_id=609`
  + export-etak.py, fetch-dsm.py (5 min), prepare-extra (90 s), build-ground.py (11 min), pack-city, then plan-paint.py (17 min),
  build-tracks.mjs, build-poi.mjs, build-signs.py. The paint plan came out the same as on 2026-12-04b (the roads did not move).
- `pkill -f <script>` also kills the background shell that runs it; stop a step some other way.
## Car parks and fuel stations (5 Dec 2026)
- Parking is planned for the whole map like the road paint: `python3 scripts/parking/osm.py Tallinn.osm.gz osm.pkl`, then
  `OF=<10 cm sheets> python3 scripts/parking/plan-parking.py osm.pkl` (45 min; 291 photo sheets, the list comes from the lots)
  writes public/park/k_<Ekm>_<Nkm>.json + index.json (250 packs, 0.7 MB, 93 500 stalls). A row is 8 numbers (start, pitch vector,
  depth vector, count, flags), so every line is straight and evenly spaced. Three sources, best first: (1) stalls OSM maps one
  by one (amenity=parking_space, 33 000) put into rows by least squares; (2) every other lot: the photo unrolled along each
  service way inside it (strip.py), car edges and paint give slant, pitch, phase and where stalls are; (3) lots with no aisle:
  the same along the lot's long axis. Slant: herringbone leans the same way on both sides of an aisle, tree shadows lean
  opposite ways, so a slant needs both sides to agree (or one very sure side). Stalls from the photo must lie in their lot,
  off buildings and off every road; mapped stalls inside a building (car park floors) are dropped.
  `DEBUG=out.jpg ... plan-parking.py osm.pkl x0 z0 x1 z1` draws the plan of a box over the photo; `REFILTER=1` runs the published
  packs through the tidying again without the photos.
- Game: src/paint.js `parkFor` / `parkRows`; roads.js draws the lines of painted rows (flag 1) and the shared line of two rows
  back to back (flag 4); parked.js fills the stalls (row fill from the photo, cap 110 a chunk on desktop) and, with a plan,
  lays no rows of its own (kerbside bays without planned stalls keep the old row). The Ülemiste car meet takes its spots
  from the same rows. Only lots OSM maps as amenity=parking have stalls: courtyards without one stay empty.
- The game's own cars among the parked ones: src/citycars.js. Street cars about one parked car in 45 (`COMMON` weights), put up
  only within 130 m, five at a time (two on phones). They are light parked copies, not the full car: public/models/lod/<id>.glb
  from `npm run cars:lod` (scripts/models/build-lod.mjs: one piece, 12 000 to 30 000 triangles, 5 to 17 draw calls, colours in the
  vertices; car.js `carLod` / `buildStill`). Run it again for a car whenever its model in public/models changes, and add a new
  street car to IDS there, `LOD_CARS` in car.js and `COMMON`.
- Never build a full car while driving without `{ still: true }` (buildCar's third argument: no lamp glows). The glows cast about
  150 rays at the model; before 5 Dec 2026 that was 0.2 to 0.9 s a car and froze the picture each time a city car appeared.
  Now the model gets a bounds tree and the answers are kept per car id (`SURF`), so the player's car and the garage are fast too. The race and rally cars stand in ONE stall each
  (src/citycars-data.json from `python3 scripts/parking/heroes.py`: the stall nearest to a hand-picked place; run it again
  after every new parking plan, the game finds the stall by its rounded centre).
- Fuel stations: scripts/ground/fuel.py gives every roof its own rectangle (`c`, `u`, `l`, `w`; the old code took the longest
  span of the outline, the diagonal), `lane` (0: islands in line along a roof under 11 m wide or where the mapped driveways run
  along it; 1: islands side by side, cars drive across) and `t`, the price pylon (towards the nearest street, clear of roads,
  roofs and car parks, one a station). src/fuel.js: brand fascia, lamps in the underside, islands with rounded ends, guard
  hoops, a pillar and two pumps (public/models/pump.glb, `node scripts/models/build-pump.mjs <raw>`, needs
  `npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp`).
  Brand colours were checked on the chains' own sites: Olerex yellow with a red band, Terminal teal, Jetoil red, Krooning
  green with a yellow band, Eesti Gaas / Elenger blue, Premium 7 red. Names are plain lettering, never the chains' logos.
- Tunnel mouths (roads.js, "tunnel mouths: where the ground would hang into the tunnel"): the ground is cut out of the tunnel box
  where the lowest ground within one 5 m grid step (not only the ground right there) is under the ceiling; the mesh slopes
  between a point in the cutting and one on the surface and used to hang into the tube as green and grey shards.
  Looking into a mouth you see the ceiling coming down: the tunnel drops at 7 % from its mouths.
- scripts/bridges/view.py: `PRE="<js using g>"` runs before the picture (e.g. `g.roads.group.visible=false`; the streets are a
  child of `g.world.group`). For a mouth: target the `tm` point, azimuth against its direction, `dy` about -4.5 when the
  camera should stand on the cutting's floor.

## Fuel stations as a game (5 Dec 2026)
- src/fuel-stations.js: `STATIONS` (97 since the Kristiine roof was found: the roofs of fuel-data.json within 90 m with the same chain are one station; key = 64 m
  grid cell x 16 + chain number, stable across rebuilds of the roof list), `CHAIN_TOTAL`, `stationAt( x, z )` (under a roof).
- modes.js: standing still (3 km/h or less) under a roof for 1.2 s, outside a race, is a fill (`refuel`): a new station goes into
  `found.fuel` (store `fuel1`, synced like views and tokens: /api/found takes and returns `fuel`, table `found` kind 'fuel') and
  gives XP.fuel 75, a whole chain 300 more, all stations 1 000; a later fill 10 (once in ten minutes a station). Every fill
  starts the full-tank boost (xp.js `boost()`, XP.boost: all XP x 1.25 for 300 s, this session only, shown on the XP chip).
  The boost was first built without a tank; Martin asked for the tank the same night (below).
- The tank (modes.js `tank` 0..1, store `tank`, constants TANK_M / TANK_LOW): free roam burns it with the distance driven,
  x ( 0.55 + 0.9 x throttle ), a full tank is 38 km at that factor 1 (about 35 km of normal driving). Races (`run`), the air and
  standing still burn nothing. At 15 % a pop-up names the nearest station; at 0 `game.empty`: main.js readInput caps the throttle
  (0.45 up to 30 km/h, none above), so the car creeps on its reserve and can always reach a station; it never stops dead.
  A fill sets the tank to 1. Gauge: #fuelchip under the XP chip (main.js interval, 300 ms): when low it turns yellow and shows
  the distance to the nearest station and an arrow turned towards it (`nearestStation`). No red: red is brand only.
- Shown: yellow / grey squares on the minimap (420 m) and the big map (map.js `fuel`), the row "Tanklad" in Sõida > Avastused
  (index 2, the TLN badges moved to 3: hub.js openEvent), a tile on the career page, the profile line. Event `fuel` (chain, count).
- Roofs OSM does not call roofs (5 Dec): fuel.py also takes an `amenity=fuel` area of 60..700 m2 that is nearly its own rectangle,
  no building, with no mapped roof on it (the Circle K at Kristiine keskus, the game's start, was missing for that reason). Not
  when its name says CNG / LNG / gaas (those stand in the open) or when it takes in most of a building (the shop drawn into the
  outline). `PYLON` in fuel.py sets a price pylon by hand (Kristiine: on the lawn towards Endla).
- fuel.js also draws: the forecourt as cast concrete bays under the roof and 1.6 m beyond (`slab`, laid on the ground point by
  point), the pump number on every pillar, and the shop's front (`shopFront`): rays from under the roof find the wall of the
  building that really stands along one side (6 m or more of straight wall within 8 m), then glazing with the lit shop behind it,
  a plinth and the chain's fascia with its name. It runs when the car is within 160 m, up to 12 tries while the buildings load.

## The Circle K at Kristiine and the station review (5 Dec 2026)
- The station at the game's start is built by hand: src/fuel-kristiine.js (`buildKristiine`, called from Fuel.build for the roof within
  30 m of `KRISTIINE`). Measured from the 10 cm orthophoto, the lidar height model (kaart.maaamet.ee WMS layer `nDSM`: roof 6..7 m,
  shop 4 m) and Street View from the way in off Endla: red fascia with a white line and an orange band, orange corner blocks, a low
  ribbed hip roof, round columns, two pump rows across the roof (cars drive through west to east), the shop front under the roof,
  the car wash portal ("AUTOPESU") in the east wing, the price pylon on the lawn corner. Lettering is plain type, not the logo.
- The shop is not the map's building any more: `CUT` (a box in the passage format) is added to `manifest.passages` in world.js, so
  the map's block and its photo walls are cut away (photo walls are drawn 0.45 m towards the eye: they would show through any
  cladding laid over them) and the model's own walls are the collision. After a new map check the frame constants
  (`WALL_A`, `WEST_C`, `EAST_C`, `BACK_A`) against the building's walls.
- Sheet colours carry a little emissive: plain red under the noon sun and the tone curve came out maroon.
- Review of all 102 roofs over the photo: scripts/ground/fuel_fix.py holds the hand corrections and fuel.py applies them
  (`OPEN`: pumps under the sky, no roof drawn, `open` in fuel-data.json; `OUTLINE`: a roof redrawn where the map's outline took
  in the shop; `kc` keeps the station's key where it was). Run it alone to patch the published list.
- Pictures of a station: scripts/bridges/view.py PREFIX "x,z,dist,az,el,dy" (az 0 = camera south of the point).

## Laagna tee's rock cutting, circuits dressed as race tracks, flags (5 Dec 2026)
- Laagna tee runs in a channel cut into limestone; the map build knows no such walls, so the shoulder was asphalt climbing a bank
  ("the outer lanes are tilted and run into the wall"). `python3 scripts/cuttings/laagna.py <folder for lidar sheets> [debug.png x0 z0 x1 z1]`
  follows both carriageways through the published map, reads the foot and top of the rock off the 1 m lidar surface model
  cross-section by cross-section (a wall, not a bank: the rise happens within 4 m), keeps walls off every other street (slip
  roads), brings a run's ends down over 24 m, and writes src/cuttings-data.json (per chunk, 12 numbers a segment: the map's `rw`
  8 + shoulder width and rock top at both ends). Run it again after every new map, then dress.py.
- roads.js lays those segments after the chunk's own `rw` (`CUT`, `CUT0`, `SH`): same ground shaping, mask and solid wall as the
  map's retaining walls, drawn as limestone (`TEX.pae`, builder `pae`, own texture coordinates along and up: `Builder.vu`) with
  the concrete shoulder (`verge`) from the rock to under the lanes. Things learnt the hard way: (1) a street up beside the cutting
  has a map wall whose outside band reaches down onto the floor: the cutting's floor cells win (`seedRW` cleared); (2) the base
  map's surfaces and raised pavements run from the floor over the edge: a triangle with corners on both sides of a cutting wall
  is left out (`cutSide`); (3) heights read from the rasters blend between cells, so within 2.2 m of the foot the floor height
  comes from the wall segment (`cutY`); (4) stairs down to a bus stop are in the street raster half way up: within the shoulder
  they count as floor. Still rough: the Smuuli tee interchange (x 5100..5500) and bus stop pockets.
- Circuits are finished better than the city round them (Martin): `python3 scripts/tracks/dress.py` plans from a lap line in
  tracks-data.json where the asphalt ends on both sides and lays kerbs (inside of every corner, turn-in and exit), tyre walls
  and catch fences outside, boards, braking boards, marshal posts at the gates, the start gantry, line and grid, flags, and per
  site (`SITES`, read off the orthophoto) the paddock, transporters and a grandstand -> src/raceway-data.json, built by
  src/raceway.js in pieces of 220 m. Nothing ever stands on a carriageway (`free()`; the script fails when a gantry leg would):
  everything stays up in free roam and the streets stay open. A new circuit: add it to SITES (side, metres along the lap from
  the start, metres beyond the edge) and look at the plan over the photo before shipping. A paddock is optional, the kerbs are not.
- A corner the automatic pass gets wrong is dressed by hand: `hand` in a site's SITES entry (dress.py `handCorner`): `clear` (x, z, r:
  auto kerbs, tyres and fences there are dropped), `island` (kerb along a median island's edge), `apex` (two straight edges joined
  round a tip), `line` (one straight kerb along an edge). First use: Linnaring 2006, Narva mnt / Smuuli tee (Martin, 6 Dec 2026,
  drew the racing line: turn-in at the island's end, apex round the grass triangle, straight exit kerb, no tyres in Smuuli's mouth).
- Real circuit rules as best practice, not law (Martin, 10 Dec 2026; project docs `claude/parisrajad-fia-reeglid.md`,
  `claude/radade-fia-audit-2026-12-10.md`): `python3 scripts/tracks/fia-audit.py [id ...]` measures every circuit against FIA's
  numbers (corner >= 45 deg at R < 300 m, start >= 250 m before T1, straights, kerbs, braking boards, marshal posts <= 500 m,
  boards >= 3 m off the asphalt). It is a guide: a circuit where a real race ran keeps its start (`HIST`: Kloostrimetsa is the
  historic ring, the Linnaring layouts are Martin's drawings). Advertising boards stand only along a paddock (3.2 m out, the
  paddock's side; none without tents, none on a forest stage); the kart track at Tabasalu keeps its own boards.
- Every circuit is dressed (10 Dec 2026; since 11 Dec only Kloostrimetsa, the Linnaring layouts and Tondiringid are left). dress.py also: keeps
  everything out of houses (scripts/tracks/buildings.py: 1 m footprints read off the map's own building meshes, pk_c),
  adds marshal posts where two stand over 480 m apart, gives FIA corners (45 deg, R < 300 m) the 14-degree pass misses
  braking boards and an apex kerb, lays the rubber every 4 m on laps over 3 km (raceway-data.json is in the bundle),
  and takes `ONLY=id,id` (DEBUG=1 prints the corners). Nõmme's start went back 160 m (build-tracks.mjs `BACK`: the first
  corner at least 250 m after the line). drive-view.py reads the map's own laps from public/city/game.json too.
- Kerbs stand on the carriageway's own edge (`KE` in dress.py: car ways and the base map's street / carriageway surfaces, types
  3 and 4), never on or behind the pavement, and their band (0.4 m in .. 1.3 m out) is kept clear of the map's posts (`p` in the
  chunks: lamps, signal poles, signs): Martin, 10 Dec 2026, Sõpruse pst / Koskla. `ED` (over pavements and yards) still places
  tyres, fences, boards and posts. A last pass in dress.py tests every kerb block (also hand corners and island rings) the same
  way and drops what fails; `python3 scripts/tracks/kerb-check.py [site ...]` checks the published data (must print all zeros).
- Kerb heights (Martin, 10 Dec 2026: kerbs lay under the asphalt, the car went through them): raceway.js lays every block on
  the street as the game draws it (`ground()` = world.ground without the kerbs), not on the lap's y (the raster under the
  asphalt): lip 1.2 cm over the asphalt, a flat top 8.5 cm proud, a drop into the verge. The same blocks are in a 2 m grid
  (`kerbBlock`, `kerbY`) and the raceway's world.ground hook lifts the wheels onto them (only within 0.3 m of the surface).
- No catch fences any more (Martin, 10 Dec 2026): their mesh did not read, only rows of bare dark posts did, some on the road.
  dress.py lays none, raceway-data.json has `fences: []` (raceway.js still draws them if a site ever has some).
- Paddock cars are light parked copies (`npm run cars:lod -- celica gryaris fiesta delta pikes`, in LOD_CARS; they load only there).
- src/flags.js: one waving-cloth mesh per site from an atlas. Codes: ee, tln, harku (white over blue, the parish arms on the
  white), lv, lt, fi, se, dk, no, pl, t0..t9. The ten racing teams (`TEAMS`: names, colours, marks) are invented for the game:
  Martin asked for car makers' racing flags, those logos are not drawn here; boards, tents and transporters use the same teams.
  Lasnamäe flies Estonia and Tallinn; Tabasalu (in Harku vald) flies Harku, never Tallinn, then the Baltic and Nordic neighbours
  and Poland, then the teams (tabasalu.js `buildFlagRow`).
- Pictures: `WAIT=40000 python3 scripts/bridges/view.py ...` gives scenery that builds near the car time to appear.

## Every station to the Kristiine standard, which way cars drive, unmanned stations (5 Dec 2026, evening)
- Why Martin still saw "the old photo station" after the Kristiine build: the city's photo model (the facade packs in R2) draws every
  fuel station roof as a solid block, photo walls from the ground to the roof's edge, 0.45 m towards the eye, so it hid whatever the
  game built. The local test server has no /api/r2, so the pictures never showed it. `ROOF_CUTS` (src/fuel-stations.js: every roof's
  rectangle, a metre wider) is passed to `world.passageCut( mesh, more )` in facades.js and those walls are cut away.
- Test with the real facades: `npx vite --config vite.proxy.config.mjs --port 5173` (a local, untracked config that proxies /api to
  https://tallinn.racing: `export default { base: './', server: { proxy: { '/api': { target: 'https://tallinn.racing', changeOrigin: true } } } }`).
  Do that for anything that stands on or against a building.
- src/fuel-kit.js builds every station but Kristiine: `STYLES` per chain (fascia, line, band, lettering, columns round or square,
  corner blocks, hoops, bins, pylon colours and fuels), read off photos of the chains' Estonian stations: Circle K red / white line /
  orange band; Neste blue with a green band and green columns; Alexela light blue, blue columns, slim blue pylon; Olerex yellow with
  a red line, black letters, yellow columns; Terminal teal; Krooning green with a yellow corner; Premium 7 green over a red band;
  Jetoil red. The roof keeps the map's outline (fascia strips follow it, corners mitred), a ribbed sheet on top, trays and lamps
  under it. `islandsOf( len, wid, lane )` lays the islands; what stands on one goes by its length (short: column + pump; middle:
  column between two pumps; long: two columns, two pumps, pay terminal, bins). Pumps lie along their island, faces to the lanes.
- `lane` (fuel.py) was wrong on about half the roofs: the old rule laid islands in line under every roof narrower than 11 m, but
  the commonest roof is long and narrow with the cars passing under its short span. Now, best evidence first: a mapped driveway
  crossing the roof; which axis is open at both ends (buildings and lawn, the lawn read off a 10 cm orthophoto fetched per roof into
  CITY_CACHE/fuel-ortho); driveways beside the roof; the roof's shape. Roofs of one station follow the one with the best evidence.
  Check sheets (outline, islands, driving line over the photo) are worth drawing again after any change to these rules.
- `auto` (fuel.py): unmanned when the map says so (name with "automaat", shop=no) or nothing tells of a shop (no food / toilets /
  shop tag and no building of 35..6000 m2 within 16 m); Neste counts as unmanned unless the map tells of a shop. An unmanned station
  gets no shop front (whatever building stands beside it), a pay terminal on every island and "24 H AUTOMAAT" on its pylon.
- fuel_fix.py `OUTLINE` entries carry their own `lane` (the planner judged the map's wrong outline).
- `window.__fuel` is the Fuel instance (test tools). A station builds a moment after the car arrives: the first picture of a fresh
  page can miss it.

## Shopping centres and big stores (5 Dec 2026)
- src/malls.js builds Kristiine, Rocca al Mare, Mustika, Ülemiste and Nautica by hand from measured data, plus about 75 other big
  stores (hypermarkets, DIY, furniture, smaller centres) outside the city centre. Data: `python3 scripts/malls/build-malls.py <osm.pkl>
  <dsm folder>` -> src/malls-data.json (osm.pkl from scripts/parking/osm.py; DSM = the 1 m `ndsm_abs_1m_geotiff` sheets around each site,
  absolute heights = game y). Hand settings per centre are in `SITES` (deck hint points, the mapped ramp's way id, portal of the
  underground car park, anchor shops, where the name goes); the other stores are found by OSM tags (`KINDS`, 2 500 m2 and more, not in
  `CENTRE`, not flats). A store with no lidar under it is skipped (the map's block stays).
- Masses: scripts/malls/massing.py cuts the OSM outline into roof terraces from the lidar (peaks of the height histogram, small things
  on a roof folded in). The map's own blocks and photo walls are cut away by convex prisms (`CUTS`, form [ 'P', top, x, z, ... ] in
  src/passages.js; passageCaps skips them).
- Walls: plinth or glazed shop front (where the outside within 8 m is a car park or a street, `f` per edge), cladding, fascia band, a
  parapet; entrances (glass bay + canopy) on long fronts. Names are plain lettering on boards in the chain's colours (`BRAND`), never logos.
- Driving: ground() asks `groundAt`: every deck, garage slab, underground floor and ramp under the point plus the ground itself are
  candidates; the highest at most 0.45 m above yRef wins (a car on one garage level is never lifted to the next), else the lowest.
  The ground does not count over a ramp going down or, for a car below it, over an underground floor. surface() says asphalt there,
  closest()/raycast() know walls, parapets and columns, roads.ceiling() the slab over the car (camera).
- Car parks: roof decks with a ramp measured along the mapped ramp (Kristiine 18.6 + a roof ramp to the 21.8 deck, Rocca al Mare 18.8;
  the ramp's foot is the lidar grade carried back to the ground, no stretch over 14 %, the top turns onto the deck, the terrace gets a
  slot where the ramp still climbs inside the outline); Ülemiste's multi-storey car park as a scissor-ramp garage on its outline (top
  deck 54.4 m measured, 4 levels); underground car parks (Mustika, Ülemiste) through a portal in the wall and a ramp down inside the
  building, the ground over the ramp hidden with the world's ground mask (joined with the streets' own mask in `applyMask`).
- `node scripts/malls/drive-check.mjs` (in npm test) drives every ramp up and down and the garage to its top deck on the ground hook:
  no step over 0.25 m. Run it after every rebuild of malls-data.json.
## Circuits, second pass: what was broken and the rules that came out of it (5 Dec 2026, evening)
- Martin drove the first version and called it broken: heaps coming out of the canal wall, patchy overlapping kerbs, a see-through
  seam between the asphalt and the median, boards that stopped the car. Drive every circuit yourself before it ships:
  `python3 scripts/tracks/drive-view.py <track id | tabasalu> PREFIX [step m] [from m] [to m]` (vite on :5173) puts the chase camera
  on the lap line and writes 3 x 2 contact sheets (env CAM="back,up,side", REV=1, WAIT first frame ms, NEXT later frames, 9000).
  A frame taken under about 8 s after a teleport shows ground the streets have not shaped or masked yet (it looks like asphalt
  ramps out of the walls): that is the tool, not the game. Editing any source file reloads the dev page and kills a running drive.
- Asphalt heaps at x = 3250 in the cutting: a surface corner exactly on a chunk's edge was asked of the neighbouring chunk, which
  was not built yet, and got the raw terrain (3 m over the floor). roads.js `at()` now gives such a point to the bordering chunk
  whose ground shaping is done (`c.shaped`). When something stands up in a line at a multiple of 250 m, look there first.
  To find what a stray piece is: view.py prints console lines that start with `VIEW ` (use it from `PRE`), and
  `PRE="g.roads.group.visible=false"` tells the streets from the scenery.
- The cutting: a run of rock ends at full height with a buttress across the shoulder (`cutEnds`; laagna.py no longer tapers the
  ends). The floor is the concrete shoulder plus an asphalt underlay under the whole carriageway to 0.9 m beyond its far edge,
  turned 1.2 m down into the median: the ground is cut away by whole 1 m cells under a carriageway in a cutting, and between
  the asphalt and the first lawn cell one looked through the world. Footpaths (kind 4 and up) and pavement kerbs stop at the rock.
- Laagna's median (10 Dec 2026, clash robot): the picture's ground (`c.vadj`) took no seeds from the cutting's floor, so the
  rock tops heaped the median 1.5..4 m up and the base map's carriageway edges climbed it as grey shards (physics was flat).
  roads.js: a cell beyond a cutting carriageway with the other carriageway within 25 m at floor level is a median cell, seeded
  at the floor (`seedP` 2: used by both spreads, 1 only by the physics one). Laagna lane clash finds 64 -> 8 at x 2650..3200.
- Kerbs (dress.py): one need flag per metre and side, joined into runs, eased, resampled at exactly 1 m with an even number
  of blocks; never per corner (two corners' kerbs overlapped). raceway.js draws one profile (`PROF`) along the run.
- Knock-down scenery: src/knock.js. Boards, braking boards, marshal huts and flag poles are built into a `Batch` with an `item`;
  their posts in `treesNear` are `solid: false` with `fell()`, and fallen items are left out of `treesNear`. `tickKnock( dt )`
  runs every frame (main.js). Grandstands, tents, lorries, tyre walls and the gantry stay solid. Tabasalu's boards the same.
  Check: `PRE` calling `p.fell( 1, 0 )` on `window.__tr.raceway.cells` posts, then `window.__tr.tickKnock( 1 )`.
- Racing line: src/racingline.js. dress.py plans it (`rubber`: [ x, z, y, strength ] every 2 m, the lap line smoothed and kept
  1.7 m inside the edges, darker in braking zones and corners); `rubberStrip` draws two soft tyre bands with an alpha texture.
  Keep it faint (strength under 0.5): at full strength it read as a tar stripe. The kart track plans its own (`planLine`).
- The kart track tells the streets where it is (`roads.bare = tabasalu.site`): the map's raised pavements were drawn across it.

## Phones: the light render path (5 Dec 2026)
- Martin on a phone: counter at 64 FPS, picture stuttering and the resolution sinking to mush. Telemetry: touch had 3 % of frames
  over 33 ms (desktop 0.02..0.08 %). Causes: a 90/120 Hz screen running unevenly at ~64, and the resolution scaler reading loading
  hitches as GPU load.
- `lite` (main.js, = detail 2 "Kerge", the phone default): `present()` draws straight to the canvas, no half-float target with 4x
  MSAA, no post pass. The materials' own tone curve does it: renderer ACESFilmic at exposure 0.6 equals the post pass's ACES
  (three multiplies by exposure / 0.6; into a render target three applies none, so desktop is unchanged). The summer grade and
  vignette are desktop only. Every custom ShaderMaterial must end with `#include <tonemapping_fragment>` and
  `#include <colorspace_fragment>` or it draws too dark on phones. `warmUp` compiles for the target actually used.
- Phones default to the 60 FPS cap (`fpsv` moved them once). The scaler judges the median frame of 1.5 s, floor 0.9 on touch.
- Lite: instanced meshes cast no shadows, facades 512 px and one pack at a time, load slices max 2 ms.
- fps event: a = 99th percentile frame ms, b = longest frame ms + 'L' when lite ran.

## Stations the map has no roof for (5 Dec 2026, night)
- Martin: "the Circle K at Mustamäe tee and Tammsaare is missing". Cause: fuel.py only knew roofs OSM maps as building=roof (or a
  small fuel area). Where OSM draws the station as ONE building (shop + roof, e.g. way 26919091) or as a point, there was no station.
- scripts/ground/fuel_fix.py `ROOFS`: 19 roofs read by hand off the 10 cm photo with the map's outline over it ([ chain, outline ];
  9 Circle K incl. Tammsaare, Laagna, Nõmme, Peetri; 3 Alexela; 5 Olerex; Krooning Saue; Terminal Oil Jüri). fuel.py takes them in
  before planning (lane, auto, pylon as for every roof) and fuel_fix marks them `cut`. Now 121 roofs, 116 stations (old keys kept).
- `STATION_CUTS` (fuel-stations.js) are added to the map's passages in world.js: the map's building is cut away under such a roof.
  The tenth number of a box marks an open cut (passages.js `passageCaps`): no ceiling, and a wall on each side of the box where
  the building goes on (the shop), as high as what was removed. shopFront then finds that wall as usual.
- Still without a station (roof not sure from the photo, or mapped as a point only): Olerex Kivila, Punane, Betooni, Tondi and
  three more Olerex points, Alexela x 2 points, Jetoil Pilvetee, Neste (7257, 2175), Paljassaare, Terminal Oil Maardu.
  To add one: its outline into ROOFS, `python3 scripts/ground/fuel.py $CITY_CACHE`, a picture with the proxy server.

## Tondi: Selver and K-Rauta built out (5 Dec 2026, night)
- Martin: "the Tondi area must look good" (Tammsaare tee / Tondi junction: Neste, Olerex, Tondi Selver, K-Rauta, Tammsaare ärikeskus).
  The two big stores were plain photo blocks because OSM gives neither building a name, so the store rule of build-malls.py
  never saw them. They are hand entries in `SITES` now (`tondi-selver` way 26888591, `tondi-krauta` relation 1214786 with
  `holes`: the timber yard is the hole of its outline). Neste, Olerex and the ärikeskus (photo glass towers) were fine as they stood.
- build-malls.py: `ONLY=id,id` builds just those sites and puts them into the published malls-data.json (needs only their lidar
  sheets: here 584540 and 585540; `pip install rasterio scipy`). `style.sign` sets the name board's colour apart from the band
  (Selver red, K-Rauta blue). A board's terrace is the one 1.2 m inside its wall; malls.js judges a board's facing by its bottom
  edge (a board on a low entrance block showed its black back).
- A big store that looks like a blurred photo block: check that OSM names it; if not, add it to SITES with ONLY.
## Adaptive graphics: five tiers and a governor (5 Dec 2026, night)
- Martin's laptop (Intel UHD 630) ran the full look at 16 FPS. Measured there in the Claude desktop app's browser (frame time
  with a `gl.readPixels` after each frame, groups switched off one by one): at 819 x 614 a frame still took 58..71 ms, so it was
  not the pixels. 2.5 M triangles a frame: picket fences 0.8 M (120 triangles a metre), far tree crowns 0.5 M, the shadow pass
  0.9 M, near tree models 0.3 M. That chip does about 23 ms per million triangles.
- src/quality.js: `TIERS` 0 Mini, 1 Madal, 2 Kerge (the old phone path), 3 Kõrge (look pass with 2x MSAA), 4 Täis (the old desktop).
  A tier sets: look pass or straight to canvas, pixel budget and resolution range, shadow map (none on 0), draw radii, fog,
  fence and tree-crown detail, street furniture distance, near tree models, parked cars, city cars, photo facades.
  `guessTier( gpuName() )` picks the start from the chip's name (Intel HD / UHD 1, Iris Xe 2, a real graphics card 4, phones 2,
  software 0); the tier a device settled on is stored (`gfxtier`) and is where it starts next time.
- `Governor` (called from `frameStats`): median frame of 1.5 s windows while driving. Down a tier when the resolution scaler is
  on the tier's floor and 60 is still not held (two windows; at once under 36). Up: after 30 steady seconds at full resolution
  (12 s when the screen runs well over 60) the upper tier is tried outside races; when it does not hold, back, and that is the
  device's ceiling for a week (`gfxceil`). Phones never go above Kerge by themselves. Lowest tier, lowest resolution and under
  42: an even 30 (`governor.cap`, used by the frame limiter in `loop`).
- Settings > Graafika: Auto (shows the tier in use, "Auto · Madal") or one of the five by hand (`S.gfx`, store `gfx`; `S.detail` is
  the tier in use). `setTier( v, why )` applies it live; `applyDetail()` is the one place a tier's values reach the modules.
- Detail by distance, on every tier: roads.js `propLod` (pickets only within one chunk of the car, a post and a board beyond:
  props.js `fenceLow`; furniture hidden beyond `propRing`), world.js `treeLod` (three-lump crowns near, a 20-triangle blob
  beyond; `crownLow`). Both only swap the geometry of the chunk's instanced mesh, nothing is rebuilt. Every prop mesh carries
  `userData.prop` (its type).
- The canvas' own MSAA is fixed when the page loads (`aa` of the start tier); a tier change by hand to or from the two low tiers
  takes full effect on that after a reload.
- Events: `tier` (a = tier or `cap30`, b = down / up / back / hand), daily snapshot `gfx` and `gpu`.
- A new heavy thing in the world must get a tier knob in `TIERS` and `applyDetail`, not a check of `isTouch` or `lite`.

## Accounts: Google sign-in and the sign-in form (5 Dec 2026, night)
- Martin (supersedes "no Google sign-in" of Nov): players can sign in with Google and then pick their own user name; the sign-in
  form shows no user name field (email + password only), the field appears for "Loo konto" and for a new Google account.
- Flow, no client secret anywhere: src/account.js `googleStart` sends the player to Google (response_type=id_token, a random
  nonce kept in sessionStorage); Google returns to `<origin>/#id_token=...`; `fromLink` posts it to POST /api/google, the worker
  checks the token against Google's public keys (signature, issuer, audience = GOOGLE_CLIENT_ID, expiry, nonce, verified email).
  Known Google id: signed in. Same email as a confirmed account: joined to it. New: the answer is `{ need: 'username', suggest }`,
  the account page shows the name form (`setAcMode( 'name' )`) and the same token is posted again with `username`.
  An unconfirmed password account with that email is replaced. A Google account has pass = 'google' (no password login until
  the owner sets one through "Unustasid salasõna?").
- Switch: wrangler var `GOOGLE_CLIENT_ID` (public). Empty = GET /api/config says so and the button is not drawn. The OAuth client
  (Google Cloud, type Web application) needs the redirect URIs `https://tallinn.racing/` and `https://www.tallinn.racing/`
  (with the slash) and the same two origins without it.
- Migration 0006 adds `users.google`. The form's three faces are `data-m` on the rows of #ac-out (in / up / name).

## Asphalt patches and tyre marks (5 Dec 2026, night)
- Martin: dark grey patches and rectangles on the asphalt made the game look broken. Found by tinting each street material in the
  running game and reading pixels from above: (1) car parks and yards (`mats.parking`) had a 10 % darker tint, which the tone curve
  turned into a third darker, so every yard, driveway and car park was a dark patch on the street; (2) the `wear` bands beside
  the lane lines ended square with every line and dash run: dark rectangles all over the big roads; (3) the ground shader's
  asphalt class was a touch lighter than the streets' asphalt. Now: one asphalt tone for carriageways, car parks, yards and
  the drawn ground (world.js class 6 is measured against roads.js: change one, measure the other), no wear bands. Asphalt
  footways (`walk`) stay lighter on purpose. Do not bring back tinted asphalt or square-ended wear bands: every tone step shows as a patch (the soft wheel tracks of
  11 Dec, `wearMat`, have no hard edge anywhere).
- Looking for such things: in the page, set a street material's colour (`__game.roads.mats.<name>.color`) to something loud, put
  the camera above (`scripts/bridges/view.py "top:x,z,size"`), compare. `gl.readPixels` on the canvas gives numbers.
- Ruts on soft ground (6 Dec 2026, night): two more `Skids` with their own colour and width (main.js `ruts` for lawn and grass
  track, dark earth; `ruts2` for gravel, sand, earth and hard ground, a light scuff): every rolling tyre over 2 m/s lays one,
  stronger when it slides; they stay for the session like the rubber marks.
- Tyre marks (src/skids.js, laid in main.js with the wheels): a tyre lays rubber on asphalt, paving and setts when its whole
  print slides (`w.rho` from drive.js over 1.05: locked under braking, spinning, sideways), the rear tyres also whenever the
  car drifts, the driven tyres on a full-throttle start up to 50 km/h (the model holds wheelspin near the peak on a straight, so
  `rho` alone gave a 1 m start line). Strength 0.5 .. 1 from the first metre, less for a tyre with little load; pieces of 0.35 m, square to the print's
  path, soft edges, first piece fades in, last fades out. They stay for the whole session: `skids.lift()` (respawn, teleport,
  restart) only ends the running trails, nothing clears. Ring of 28 blocks x 2 048 pieces (about 20 km of line), each block its
  own mesh with bounds so far marks are culled; blocks are made when first used.
- Tyre marks with a gradient and tyre smoke (7 Dec 2026, Martin: one even black line was too plain; smoke must look real
  and cost nothing). main.js works out the rubbing speed per tyre (along: |omega x 0.31 - speed|, across: speed x |sin slip
  angle|): strength = slide + rubbing speed x load x tyre heat, so a mark darkens and fades along its length; width = tread
  0.23 m going straight, tread x cos + print length 0.17 m x sin when sideways, a bit wider when loaded and slid hard.
  skids.js `mark` is vec4 (strength, across, sideways share, metres along): a locked / spinning print shows tread streaks, a
  sideways one an even smear with a darker leading edge, plus a slow blotchy wander along the trail.
  src/smoke.js: one instanced mesh, one draw call, a ring of puffs written once at birth and moved by the vertex shader from
  the clock (no CPU per puff per frame), hidden when none is alive. Smoke only at fast rubbing (over ~4 m/s, rho over 1) and
  more from a hot tyre. Puffs fade into the street (no hard ground line) and near the camera. Tier knob `smoke` in TIERS
  (60 Mini .. 320 Täis puffs; fewer are drawn bigger). Test without the map: a small page with Skids + Smoke on a plane.
- Loading on a weak chip (5 Dec, night; the laptop held 60 on Mini but dipped while driving): once the triangles were gone the
  frame was bound by the CPU side of the draw calls (505 a frame at Kristiine, render JS 10 ms) and by uploads: a chunk entering
  the scene uploaded all its buffers on one frame (43 geometries + 5 textures = a 36 ms stall there). src/reveal.js:
  `stagger( obj )` keeps new meshes out of every camera (layer mask 0) and `tickReveal( bytes )` lets them in by a byte budget
  a frame (main.js loop: 12 MB/s on tiers 0..2, 40 on 3..4, everything at once behind the loading screen). World ground,
  buildings, trees, street chunks, facades and fuel stations go through it; anything new that streams in while driving should too.
  `bake( group )` merges a group's static meshes per material (fuel stations: 268 meshes -> 124 around Kristiine). Do not bake
  a group whose parts move or are looked up later; mark a part `userData.live` to keep it out.
- Shaders before a mesh shows (6 Dec 2026, night): reveal.js holds a staggered mesh whose material (uuid + version, instanced,
  shadow flags) it has not seen and compiles it with `setWarm` (main.js: renderer.compileAsync for the target in use) before
  letting it in, so a new kind of material never compiles on the frame it first appears. The world's job queue rests 45 / 90 ms
  after a job that ran over 12 ms while driving and logs every job over 20 ms in `world.slow` (name, ms).
- Instance pools (6 Dec 2026, night; src/pool.js): on the tiers Kõrge and Täis the far trees (3 kinds + the low crown) share one
  InstancedMesh per kind per 1 km block (world.js `treePools`, `setPoolTrees`) and street furniture per kind per 2 km block
  (roads.js `propPools`, `poolProps`, type 2 signals stay per chunk for their lens colours). A chunk holds a `View` of slots
  (setMatrixAt etc. work as before; `flush()` once a frame sends the changed range). Measured at the Kristiine start, Täis:
  672 -> about 500 draw calls a frame (trees 144 -> 32). On the low tiers the old per-chunk meshes stay: there the block pools
  drew the trees behind the camera too, +30 % triangles (620 k -> 808 k on Mini), which costs a weak chip more than the calls.
  `python3 scripts/perf/drawcalls.py [start | x,z,yaw]` (vite preview on :4173, TIER=0..4) prints the draw calls of a frame by
  scene branch, main and shadow pass apart, and the triangles.
- Viewpoint pillars are drawn within 2.5 km only (modes.js): all 15 were 45 draw calls everywhere.
- Trees never pop (7 Dec 2026, Martin: at 200 km/h through a forest the horizon was empty, then balls, then detailed trees
  popped in, the picture flickered). foliage.js `treeFade`: two dissolve bands round the car, set every frame by
  world.js `treeFade` (main loop). Near (r0..r1): a tree's real model and its simple crown share the pixels by an ordered
  dither (same screen pattern, one keeps what the other drops; per-tree offset from the instance origin), r1 kept inside the
  models' pick radius (`Foliage.reach` round `cx, cz`) less the distance driven since the pick. Far (f0..f1): trees dissolve
  in; f1 = the nearest chunk whose trees are not built or were built under 1 s ago (`treeFarTarget`, 4 x a second, less
  speed x 0.3 s and 20 m), growing out at 110 m/s at most, never past the fog. The far crown (`crownLow`) is the same three
  lobes at the lowest detail, so the chunk-ring swap does not change the shape. The crowns' shadow (`hiddenDepth`, mode
  'depth') is cut in the middle of the near band, no dither. Any new tree mesh: `patchHide` (simple) or `patchNear` (model).
- Measuring on Martin's laptop from a cloud session: the Claude app's browser pane runs the live site on the same Intel chip.
  While it is hidden its frame rate means nothing (30 with a scene, 1 idle); wrap `renderer.render` and time it with a
  `gl.readPixels` after the frame, and wrap requestAnimationFrame for the loop's JS time. Always bind (`R.render.bind( R )`),
  and navigate the pane away afterwards: left open it shares the GPU with Martin's own test and spoils his numbers.

## Tallinna lauluväljak: the song stage and its tower (6 Dec 2026)
- Martin asked for the Song Festival Grounds in detail. The Sketchfab model he pointed at (jmihelson, 1f4c4067...) is NOT
  downloadable: it served as the look reference only (white shell, wooden ceiling, light grey choir rows, slim tower). Everything is
  built from measured data: `python3 scripts/lauluvaljak/build.py <folder with the DSM sheets 589545, 590545, 589546, 590546
  (+589544, 590544)>` -> src/lauluvaljak-data.json (shell height grid above the ground, rim, back curve, legs, tower, stair tower).
  Heights are stored above the ground (the ground under the stage is a Laplace fill of the open ground round it), so the game lays
  them on world.height().
- src/lauluvaljak.js: the shell is the OSM outline (way 779419887) triangulated and lifted to the lidar roof (smoothed, sigma 1.7;
  within 6 m of the open front the roof rises straight to the rim: the lidar's last metres mix the roof with the stage floor, OSM's lip
  lies 2..3 m beyond the lidar's), sheet roof on top, wooden ceiling under it, the rounded rim along the front running down to the two
  feet, the two legs (lobes) closed to the ground, the back wall with a glazed band. Choir stand: 22 level rows between the lip and the
  back curve, aisles every 8th strip, held 2.4 m under the shell at the tips. Fire tower (OSM 551329613, lidar 41 m): piers, landings,
  glazed lookout, fire bowl. The white stair tower at the south foot (lidar box) and the beam from the shell's north tip to the tower
  (lidar about 7 m up). The map's blocks of the stage and tower are cut away (`CUTS`, prisms, world.js passages); trees and street
  furniture inside them are cleared (`clearAt` as world.treeClear and roads.clearAt).
- Collision: one BVH mesh (`solidGeo`: back wall, legs, low roof, rim near the ground, the first stand rows, towers, beam columns),
  hooked into world.closest / raycast like the shopping centres.
- **Circuits use only roads and paths that really exist on the map** (Martin, 6 Dec 2026). A first "Lauluväljaku ring" laid new
  asphalt over the field and the squares behind the arch; he had it removed the same morning. Never lay a circuit over grass. There is
  no closed loop of public car roads round the grounds (Narva mnt and Pirita tee meet only at Russalka, Mäe is a dead end), so Martin
  chose a lap on the grounds' own paths and squares.
- "Lauluväljaku ring" (id `lauluvaljak`, 781 m, `by`): `python3 scripts/lauluvaljak/lap.py Tallinn.osm.gz` routes it on OSM's paved
  footways / paths / service ways inside the grounds (gravel, wood, steps out; every node once) through `VIA` (north promenade start,
  east curve, south edge, past the stage's south foot, the square behind the arch), rounds the corners (Chaikin x3, at most ~4 m off
  a path's centre, only on squares) and writes `lap` into src/lauluvaljak-data.json (run it after build.py, which rewrites the file).
  No ground or surface hooks: the paths keep their own surface and height. Added only: the start gantry and painted line / grid
  (`edges( i )` reads the path's width from world.surface), tyre stacks on the grass outside tight corners, flags beside the start.
  `python3 scripts/lauluvaljak/check.py` (vite on :5173): every 0.5 m on a path (no grass), widths (narrowest 3.8 m on the field's
  south-west edge path, squares up to 24 m), steps, solids and trees on the line. 6 Dec: 0 grass, 0 solid, 0 trees, step 0.11 m.
- route.py / build-tracks.mjs take `ONLY=id,id`: route and rebuild just those circuits, every other entry of tracks-data.json stays.
- Pictures: view.py at "3775,-925,75,100,10,10" (the stage from the field) and "3755,-920,130,250,20,10" (from behind).
- Second pass (6 Dec 2026, Martin: the arch must be drawn very well, a music event will be held there). Look reference: the
  photogrammetry model on Sketchfab (jmihelson, 1f4c4067..., viewable in the built-in browser's embed, not downloadable).
  The roof is no longer the raw lidar: `this.roofAt( u, s )` is a smooth surface between the back eave (backPoly, Chaikin) and
  the rim (lip between the two corners), he + ( hr - he ) * s ^ p with p fitted per strip to the lidar (16.6 m at the back,
  30.4 m at the rim). Under it the golden pine ceiling (boards along the shell, emissive map so it reads in the shade) with
  battens. The back is the curved glass front of the backstage block: limestone ground floor with windows, white band,
  two storeys of glazing in mullions and transoms, a pillar every 5.6 m, the eave's white fascia. The rim is a big rounded
  white beam. The lobes at the ends stay lidar, smoothed (ten passes), as open shells (white underside, walls only where
  they come under 2.6 m). The stand: 30 light rows, four tunnel mouths and the conductor's box. The fire tower is limestone
  piers round a glazed stair; the stair block at the south foot is a white frame with glass (its map block is cut now);
  the north wing's back wall to the tower is limestone with a white coping (it was a beam on two columns).
- The grounds' paths and squares are all one asphalt (`asphaltAt`, roads.asphaltAt): the base map drew them as light raised
  footways and paving beside the OSM paths' dark asphalt, a second lighter layer showing through (Martin, 6 Dec).
## Harbours: water at the quays, Vanasadam (6 Dec 2026)
- Martin: grass where the quays meet the water at Muuga (Maardu) and Vanasadam. The 5 m terrain model is older than the quays: it
  filled Muuga's whole basin as land (drawn as lawn) and missed newer quays. `python3 scripts/harbour/build-harbour.py <10 cm sheets>
  [debug folder]` (sheets from scripts/paint/fetch-ortho.sh, E 542..545 N 6589..6591 and E 552..557 N 6594..6598) reads the 2023
  orthophoto inside the zones (`ZONES`): water = dark and smooth (or a smooth grey with a green-blue cast, sunlit canals) joined to
  the sea the terrain knows; a quay = bright grey. Ferries at a berth read as quay: `FORCE_SHIP` footprints are water.
  Writes public/harbour.json: terrain nodes to overwrite (world.js `loadHarbour`, also the 50 m far terrain), a 1 m water raster per
  street chunk (roads.js `buildWater`; the ground is masked over it, the base map's surfaces are not laid over it, street cells
  there are not street), a paved plane (lawn on a quay becomes concrete, `harbourPave`), the quay edges (src/harbour.js: a 6 m
  concrete deck on the ground's height, the quay wall into the water, bollards; a sliver of land between berths gets nothing).
- Do not use the 1 m mosaics in R2 (ortho/2026-z12) for anything that must sit on true coordinates: here they were 25 to 35 m off.
- src/vanasadam.js: Admirali sild (white swing footbridge, mast over the pivot, drivable deck, solid parapets; the span is fitted
  quay to quay on the water raster and meets the map's own footbridge deck at its ends), "Sadama gymkhana" on the D-terminal yard
  (track id `sadam`, joins the gymkhana list like the airport's), the ferries Silja Europa (Tallink livery) at the D-terminal east
  berth and Isabella (Viking Line) at the A-terminal, four Scania Touring coaches on the coach lanes (instanced, solid boxes,
  drawn within 420 m). Models: `node scripts/models/build-harbour.mjs` from Martin's Downloads (tr-silja_europa.glb,
  tr-isabella.glb, tr-scania_touring.glb in scripts/models/raw): bow +x, keel at -draft, the Silja's spec-gloss material turned
  metal-rough (three.js no longer reads spec-gloss). The coach is a light stand-in (Martin: placeholders): its inside dropped,
  everything baked into one mesh with the colours in the vertices and thinned with the sloppy simplifier to ~6 000 triangles
  (20 kB; it was 147 000 triangles and 2.7 MB), drawn flat-shaded.
- Terminals drawn (malls pipeline, `SITES` in build-malls.py): D-terminal with its car park, A-terminal (its main block is not in
  OSM: `poly`, traced off the lidar), Kruiisiterminal. `ONLY=d-terminal,a-terminal,kruiisiterminal`, lidar sheets 589542..590544.

## The Hemi 'Cuda (9 Dec 2026; replaced the crosskart)
- Martin, 9 Dec 2026: the crosskart is out of the game, a 1971 Plymouth Hemi 'Cuda in its place (same slot: EARLY level 6 for new
  players, open for legacy players). The crosskart's model, build script and icon are deleted; old saves holding `crosskart`
  fall back like any unknown car id.
- `cuda` (CAR_SPECS): 426 Hemi, 425 hp gross at 5000, 664 Nm at 4000, redline 6000; A833 four-speed 2.44 / 1.77 / 1.34 / 1.00,
  Dana 60 on 3.54, 1720 kg, ~57 % on the nose, grip 0.88 (bias-ply F60-15). Name uses a typographic apostrophe (’Cuda):
  find_sounds.py reads names in single quotes.
- Model: raw/tr-cuda71.glb (Sketchfab "Plymouth Hemi Cuda 1971 | www.vecarz.com", Martin's Downloads). build-cars.mjs `paintKey`:
  the flat orange paint atlas turns white so the game tints it, the black rear-quarter stripe stays black. Colours: Vitamin C,
  Plum Crazy, Lemon Twist, Sassy Grass, B5 Blue, black. Model's own `cuda plate kept (no PLATES entry: no Estonian plate).
  Lamps from the lamp sheet: red outer lamps, clear reversing lamps inboard; two exhaust outlets in the rear valance (±0.36, 0.505).
- Wheelie (`spec.wheelie`, drive.js): full throttle in gear 1 or 2, rear wheels down, clutch in, no handbrake, under 95 km/h:
  a PD on body pitch (aim 0.13 rad x wheelie x ramp) plus the front axle's weight as feed-forward lifts the nose; it fades
  with speed and with traction control (`k.tcK`), drops at every shift, never pushes the nose down. Measured: ~8 deg, front
  wheels up ~1.9 s from a standstill. Any car can get it with `wheelie: 1`.
- Engine voice `cuda`: layout `v8chrysler` (1-8-4-3-6-5-7-2, odd cylinders left bank: L R R L R L L R per pipe), long lope at
  idle (solid-lifter cam), big intake roar (two four-barrels), long twin pipes, low bangs. Recorded fallback loops: Freesound
  muscle-car / V8 recordings (no free recording of a 426 Hemi exists; Commons has none).

## Harbours, second pass: flat quays, straight edges, Silja's car deck, yard paint (6 Dec 2026, afternoon)
- Martin: quays are flat asphalt, edges straight lines, Admirali sild drivable end to end, Silja Europa at the linkspan with the
  stern door open and a car deck to drive into, harbour paint as straight lines.
- build-harbour.py: the land is vectorised, every corner standing under 2.2 m off its neighbours' line is dropped (Visvalingam
  by height), and the water raster is drawn again from those polygons (land 0.6 m inside the line). `FLAT` (per zone, polygon
  in E-542000 / N-6589000) and Muuga's 300 m band: land nodes laid on a robust smooth surface (median 45 m + blur), blended only
  towards inland land; the third raster plane is this flat zone. world.js: ground classes there become asphalt (6),
  `visGround` does not drop quay vertices at the water in a harbour zone, `harbourFlat( x, z )`. roads.js: streets in the flat
  zone lie on the quay (V raster = smooth terrain, DSM ys of type-0 ways dropped). harbour.js: a 1.8 m concrete cap, no 6 m deck.
- roads.js `DROP_DECKS` (tests on a deck's points), `DROP_WAYS` (ways and their piers), `FLAT_WAYS`. Admirali sild drops the
  map's 2.66 m slab and runs quay to quay (ends where the terrain is up at the quay's level). silja.js drops the D-terminal's
  upper vehicle ramp (ways 16487, 16501; it ended in the air) and flattens 16498 / 37506 under it.
- src/silja.js: Silja Europa at the west berth (stern middle 1697,-837, heading 71, model hull 31.8 m wide: no squeeze;
  Isabella neither). The model's own hull is discarded in its shader inside the car deck box and the door (ship frame,
  `clip()`); our box: floor 2.6, 5 m high, 21 m wide, transom x -95.4 to x 40, frames, beams, strip lights, folded deck-4
  panels, yellow lanes. Stern ramp 11.5 m + linkspan with a lifting portal to the quay; `floorY` in the ground hook, walls solid.
- scripts/harbour/paint-harbour.py <10 cm sheets> [debug.jpg]: white paint of Vanasadam's flat quays as straight bars
  (top-hat, thin full rectangles, same asphalt tone on both sides), collinear bars fitted as one line; written into the paint
  packs with flag bit 8 (a rerun replaces them), not within 1.2 m of a planned line. Run after build-harbour and after plan-paint.
- Third pass (6 Dec evening): paint-harbour.py also fits curved marks as exact circular arcs or straight pieces (skeleton path,
  every point within 10 cm, split where it is furthest off), and every mark needs asphalt of one grey tone on both sides every
  10 m (`on_asphalt`: kerbs round islands and marks in the grass are dropped). The Sadama gymkhana is painted yellow (the yard's
  own queue lanes are white). On the flat quays there are no raised pavements (`sw`, `swa`), paving and setts ground classes
  become asphalt too, and OSM fences anywhere in a harbour zone are drawn as a 2.2 m galvanised mesh fence (prop 32), not pickets.
- The Sadama gymkhana goes on board (6 Dec night, id `sadam-laev`, 1.29 km; the old yard-only `sadam` times stay under their
  own id): yard slalom and circle, round the south tip of the berths' basin (it reaches z -785), up the linkspan on the east
  lane, through the stern door, a slalom on the car deck (in-lane frame z +6, pylons at 30 / 45 / 60 / 75 m), a U-turn round a
  pylon at frame x STERN + 110, out on the west lane and back over the yard. The lap is planned in world coordinates
  (`points()`, ship frame through silja.js `shipW`), its heights on board from `shipLineY`; no edge lines or edge cones on
  board (the walls are the course). The deck's lifting posts stand 1.2 m off the walls. The cone list keeps its own box
  (`coneBox`) for treesNear. The flat zone reaches z -715 there now.
- The D-terminal's dropped upper ramp left its deck slabs, piers and an elevated junction disc and caps hanging in the air
  (a black disc over the yard): roads.js `DROP_PIERS` tests ( x, z ) and drops pier rows there and junction discs / caps / hulls
  higher than 5 m; silja.js drops the decks along the ramp's line. Found by hiding scene groups one by one in view.py `PRE`.
- drive-view.py takes `LAP=<json of x, z, y>` for a lap built in the game (dump it from `__game.game.data.tracks`).

## Tondiringid (second layout, 9 Dec 2026; the first one of 6 Dec is gone)
- Martin drew it over the map: Tondi tänav only, out and back. `python3 scripts/tracks/tondiringid.py` (needs public/city) -> id
  `tondiringid2` (new id: the first layout ran through the Selver car park and the Neste, its times stay under `tondiringid`, unlisted).
  Start between the Pöialpoisi and Kajaka roundabouts on the north-east-bound half, over Kajaka, all the way round the Linnu tee
  roundabout, back down Tondi, all the way round the Tondi roundabout by Selver, up again. 1.72 km.
- Where Tondi is one carriageway the lap keeps to its own half (`keepRight`: a quarter of the width right of the middle, from the
  two-way pieces under it). Every roundabout is an anticlockwise arc round its fitted centre (`arcs()`). Gates as drawn: the line,
  Rivi, Tuve (each on both passes), and ON each U-turn on the ring's far side (`gws` 13 / 11). Gates are matched in order (`seq`).
- "Reverse" (`r`): backwards the loop is against traffic on every metre, so `r` is the same legal loop started from the line's
  other half. check-tracks: 0 m wrong way both.
- dress.py SITES `tondiringid2`: two grandstands right of the line (7 m beyond the asphalt, facing the track), tape in front of
  them and along the paddock (`tapes`: (from, to, metres beyond the edge) on the site's side, posts every 4 m), the paddock where the
  first layout had it (sand field beside Tondi between the Tondi and Pöialpoisi roundabouts), `rings` (kerb round every island,
  tyres on it), `loop`: nothing (tyres, fences, tape, boards, flags, posts) may stand between the lap's two passes (medians,
  splitter islands are track), `hand` clear at the house south-east of the Linnu tee roundabout (a tyre wall ran into it:
  dress.py does not know buildings; check against OSM buildings when a new site sits among houses).
- Driven with drive-view.py (60 m frames) and a solids / ground-step pass along both: 0 solids within 1.2 m, worst step 11 cm.

## Drift areas: the timed drift mode (6 Dec 2026, night)
- Martin: every round drift zone is gone from the city (Haabersti ring, Viru ring, Kristiine ristmik, Terminali plats, the airport
  apron, the Ülemiste / Rocca al Mare circles). The drift mode is now a session: drive into a drift area, 3-2-1, then four minutes
  (`DRIFT_SECS` in modes.js) to score as much as you can inside it. Leaderboard per area: `zone.dz.<id>` (the worker takes any
  `zone.*` board; the old `zone.<name>` boards stay in the database but are not listed). Local bests: store `dz1`.
- Ten areas, real outlines (not circles): `python3 scripts/drift/osm-all.py Tallinn.osm.gz all.pkl` (every tagged way in world
  metres, 25 s), then `python3 scripts/drift/build-zones.py all.pkl [plot folder]` -> src/driftzones-data.json ({ id, name, rings
  (outer + holes, even-odd), start [ x, z, yaw ], area }). With a plot folder it draws each area over OSM into it (scripts/drift/plot.py). Areas: Lilleküla stadium's triangular car park (P4, way 736839243), Rocca al Mare's whole
  retail ground up to Paldiski mnt and Mõisa tee (roof car park included), Ülemiste keskus with the multi-storey car park and the
  roads round it (Tartu mnt left out), Õismäe ring (the roundabout by Haabersti loomakliinik) and its arms, Tondi ringid (the
  Tondiringid lap + Tondi tänav's roads + the Selver car parks), the whole Pärnu mnt / Järvevana tee interchange, Vanasadam (A to D
  terminal, cruise mole, Admirali sild), Lennusadam, the Kopli peninsula tip from Eesti Mereakadeemia, IKEA + Kurna Park.
- Start: in free roam, stopping (3 km/h or less) for 1 s inside an area starts the session where the car is (not under a fuel roof,
  not during a viewpoint shot); after a session the area re-arms once the car leaves it or passes 25 km/h. From Sõida > Drift the
  car is put on the area's `start`. The car is held (handbrake) through the countdown like a race start.
- Scoring: the normal combo (src/driftscore.js). Only combos banked inside the area add to the session; leaving the area kills the
  running combo; more than 20 s outside ends the session (`DRIFT_AWAY`). Ending from the pause menu banks and shows results.
  Results screen (hub.js `show`, kind 'drift'): points, combos, biggest combo, delta to the personal best.
- poi.js `driftZones()` / `inZone( Z, x, z )`; the maps draw the outlines (map.js, `{ rings, name, E, N, r }`).

## Forest stage, road barriers, trees, engine synth (6 Dec 2026, night)
- Kloostrimetsa ring (`kloostrimetsa3`, the map's own track in public/city/game.json; dress.py now reads those too) is dressed as a
  forest stage (SITES `style: 'forest'`): no kerbs, tyre walls or catch fences; galvanised W-beam (`rails`, solid posts every metre)
  on the outside of corners over 30 deg, red / white curve chevrons (`chev`, knock-down) over 35 deg, braking boards before corners
  over 45 deg, plastic tape on thin red / white posts along both verges 2.4 m beyond the asphalt (`tape`; each post is its own knock
  item and its tape span falls with it), foam pads (red / white, 2 m) round every map tree within 7.5 m of the racing line
  (raceway.js `treePads`, from world.treesNear at build time). Ads only within 160 m of the start, no gantry (legs would stand on
  a street). raceway.js cuts long runs (tape, rails) into its 220 m pieces.
- Road barriers outside town (Martin: on the highways out of town, not in the city): `python3 scripts/street/build-rails.py` ->
  public/roadrails.json (fetched by raceway.js, planned as a site `maanteed` with only `rails`). Kind-1 car ways 7 m wide or more,
  not bridges, outside the convex hull of the town-limit signs (src/signs-data.json) + 120 m and inside the play area; both verges
  1.3 m beyond the asphalt, broken wherever another carriageway comes within reach (junctions, slip roads). About 178 km.
- Trees: wind sway and leaf / needle flutter (foliage.js `patchWind`, `windTick`; far crowns and the near models); far conifers of
  10 m and more are mostly drawn as Scots pines (world.js `pineAt`: long trunk, a rounded crown in the top quarter, dark green),
  the rest stay spruce cones (`coneAt`).
- Engine sound (7 Dec 2026; reworked on 9 Dec 2026, see "Engine voice, second pass" at the end. Martin: the oscillator layer was "a wasp", nothing like a real car): the default is now a physical
  model in an AudioWorklet, public/engine-worklet.js (`tr-engine`, class EngineVoice): the crank turns through 720 deg, every
  cylinder fires at its angle in firing order, each firing sends a pressure pulse (sharp rise, blowdown, partly turbulent noise)
  down its bank, per-cylinder header delays (boxer burble), banks ring as damped feedback pipes, silencer resonances, a low-pass
  opened by revs and load plus a mid band (`air`), rasp (uneven clip of the upper band), intake roar, valve ticks, turbo whine
  as narrow-band air chopped by the pulses (never a sine: the old sine whistle was the wasp), blow-off with compressor flutter,
  overrun pops and anti-lag, limiter and shift cuts. Voices per car: src/engine-voices.js (layouts: boxer4, i3..i6, flat6, v6,
  v8flat, v8cross). The recorded loops stay behind Seaded > Heli > Mootorihääl (`S.engsnd`: synth / rec).
  `node scripts/audio/engine-render.mjs [car ...]` renders .cache/engine/<id>.wav (idle, pull, limiter, lift) with levels;
  tonal balance was set against the car's own recorded loops (octave bands, 63 Hz..8 kHz, same rpm): keep within ~5 dB.
- Shop signs (6 Dec 2026, night): `python3 scripts/street/build-shopsigns.py <folder with Tallinn.osm.gz>` -> public/shopsigns.json
  (about 4 900 named shops, cafes, restaurants, pharmacies, banks inside the play area: [ street x, z, unit dir to the shop, reach,
  name, style ]). src/shopsigns.js casts a ray from the street point at the building 3.2 m (then 2.4 m) up and hangs a 0.75 m board
  on the wall it hits, 0.55 m out (in front of the photo facades), square to the wall; one canvas atlas + one mesh per 200 m cell,
  built within 260 m of the car (one cell per 0.4 s, retried while the buildings stream in), dropped beyond 420 m. `STYLES`: chain
  colours (Rimi, Selver, Coop, Maxima, Prisma, Lidl, pharmacies, banks, fast food...) or a colour per kind; plain lettering only.
- Traffic signs from OSM (6 Dec 2026, night): `python3 scripts/street/build-roadsigns.py <folder with Tallinn.osm.gz>` ->
  public/roadsigns.json, a raceway.js site `liiklusmargid` with `tsign` [ x, z, yaw, type ] (0 give way, 1 STOP, 2 give way + blue
  roundabout disc at every roundabout entry 7 m before the ring). OSM give_way / stop nodes: the approach is towards the nearer end
  of the way (or `direction`); the sign stands on the right-hand verge of the game's carriageway (snapped, half width + 1 m), facing
  the cars that come. 1 422 signs. Knock-down posts like the circuits' boards.
- Sound pass (7 Dec 2026, Martin: "real sounds, not synth; one loop on repeat is the worst; design it like a game sound designer"; the
  engine, turbo, blow-off, pops and tyres of this pass were replaced on 9 Dec 2026, see "Engine voice, second pass" at the end):
  - Engine: the real recordings again (default), but read by public/grain-worklet.js (`tr-grain`): 85 ms Hann grains, two
    overlapping, each new grain a random WHOLE number of firing cycles away from the other (the loops are pitch-flattened to a
    whole number of cycles), so grains stay in phase and the material never repeats in order. main.js posts the loops in
    setCar and `{ mix: [ weight, rate, ... ] }` every frame; without AudioWorklet the old looping buffers play.
  - Effects are groups of takes (`bov0..`, `pop0..`, `bang0..`, `crash0..`, `bump0..`, `metal0..`, `glass0..`, `wood0..`,
    `plastic0..`, `splash0..`, `gull0..`, `skid0..2`): `audio.vary( group, vol, spread, { pan, lp, delay, bus } )` never plays
    the same take twice in a row and varies pitch and level. Blow-off = a Peugeot 406 Turbo's HKS valve (Wikimedia Commons,
    CC BY), pops = real backfires and an anti-lag rally car, big bangs for cars with `als` in engine-voices.js, turbo whistle =
    a recorded compressor whistle (`whistle`) pitched by boost. Every new slide picks another squeal recording.
  - Hits say what was hit: vehicle.js `hitKind` (wall, rail, tree, car, glass = bus shelter, wood = bench / fences, plastic =
    bins and trackside boards, metal = poles and signs, ground); `audio.bang( s, kind )` layers the crash body and the material.
  - Space: the car bus (engine, tyres, pops, turbo) feeds two early reflections, one per side, from world.raycast every 0.15 s
    (delay 2 d / 343, duller and quieter with distance) and a generated reverb under a tunnel or deck (roads.ceiling).
  - Ambience (public/audio/amb.mp3, its own sprite, loaded after the start): sea, harbour, forest (a Tallinn forest recording),
    birds, wind in trees, distant city, mixed twice a second from water around (roads.waterLevel on two rings) and trees within
    45 m; gulls as single calls from random sides near water; a water spray loop while the car sinks.
  - Build: `python3 scripts/audio/build_fx.py` (cuts the takes: onsets, tails, steadiest loop stretch; hand cuts in `CUTS`),
    then `python3 scripts/audio/pack.py`. Sources in sources.json (Freesound CC0 / CC BY, Commons CC BY); Commons files are
    fetched on Martin's PC (device shell) and put in .cache/audio as commons-<key>.<ext>.

## Street furniture, zebras, flags, crash barriers that give (7 Dec 2026)
- Zebras only where Tallinn paints them (Martin: every yard exit in Lilleküla had two white bars across the pavement). Those were
  plan-paint's "map crossings" (OSM highway=crossing nodes where the photo showed no zebra): every footway meeting a driveway.
  `python3 scripts/street/osm-load.py Tallinn.osm.gz osm.pkl` (nodes in game metres, tagged nodes, tagged ways; 2 min), then
  `python3 scripts/street/fix-crossings.py osm.pkl` takes those stripes out of public/paint unless OSM says painted (zebra / marked /
  uncontrolled / traffic_signals, crossing_ref=zebra, crossing:markings) and the road is a street (not service, track, living street).
  Run it after every plan-paint.py. prepare-extra applies the same rule to `x` (and the blue crossing signs) for the next map build.
- `python3 scripts/street/build-streetkit.py osm.pkl` (needs public/city) -> public/streetkit.json, a raceway.js site `tanavad`
  (raceway.js `furniture`): `bol` OSM bollards (steel, concrete blocks, planters; ways of them every 1.5 m), `lgate` parking barriers
  (arm across the way, post on the right), `isl` keep-right posts (sign 413 + yellow / black reflector) on the noses of the base
  map's traffic islands (Tallinn only; a "nose" with another island piece within 1 m in front of it is a cut, not a nose), `rails`
  OSM barrier=guard_rail in town (not near the highway rails), `lflag` flags on street lamps. Everything is a knock-down item;
  `tr.loss` (vehicle.js) sets the speed a car loses knocking one down (blocks 10 %, planters 8 %, else 3 %). Nothing is left on
  a bridge deck or under one (`decked`): it is not clear which level it stands on.
- Flags on lamps (flags.js `buildLampFlags`), as Tallinn hangs them (Martin's picture, 10 Dec 2026): a grey clamp at 4.2 m, two
  short sockets along the street, a wooden staff in each at 45 degrees, a 0.95 x 0.6 m flag on each with its hoist along the
  staff (top stripe at the tip) and the fly hanging down. One holder a lamp (`flagLamps`: Pirita bridge lists its lamps twice). Estonian flags on every lamp along Nõmme tee (Martin) and
  Mustamäe's main streets (Ehitajate, Mustamäe, Akadeemia tee, Sõpruse pst, E. Vilde tee: the district keeps flags on its street
  posts), Tallinn flags on both sides of Pirita bridge's median lamps (Martin). A flag waits for its lamp (roads.js prop type 1) to
  be built (`lampFlagsTry`) and goes down with it. Add streets in FLAG_STREETS.
- Lamps over water stand on the bridge deck (roads.js buildProps; Pirita bridge's lamps stood in the river), and raceway.js
  `ground()` does the same for its things (Kloostrimetsa's tape posts were in the river under the bridge).
- Crash barriers that give (src/guardrail.js `Rails`; Martin: the rails were rock hard and the car got stuck on them): all `rails`
  (highway rails, OSM guard rails, the forest stage) are a W-beam on 0.5 m stations with posts every 2 m, height smoothed over ~8 m.
  The car meets the beam as a line (`world.railHit`, called in vehicle.collide after the parapets), not as posts. A hit faster than
  1.5 m/s across the rail dents a bell of stations (about 3 cm per m/s, at most 0.75 m, sigma 1.1 m), the vertices follow
  (`flush()` once a frame) and the car loses speed in proportion to the new dent. `node scripts/rail-test.mjs` (in npm test):
  square hits dent and stop without bouncing back, a 6 degree brush at 144 km/h keeps ~90 % of its speed.

## The career: districts, next goal, onboarding and the new modes (7 Dec 2026)
- From Martin's gamification audit ("too many mini challenges, the player is lost"; doc "Tallinn Racing: gamification audit"
  in his Claude Docs). src/career.js `Career` (main.js `career`, `__game.career`). XP stays the one bar: nothing here is a new currency.
- Districts: every collectible and event belongs to the nearest DISTRICTS centre (badges.js); `districts()` gives the checklist per
  district (badges, viewpoints, fuel stations, food places, circuits, sprints, drift areas), 100 % = 500 XP + a title
  (`titleOfDistrict`). Shown on the career page (hub.js, `.cr-dist`) and as "KRISTIINE 40 %" on the big map (map.js reads `label`).
- Next goal (#goal, top left under the fuel chip): `pickGoal()` 3 x a second: courier delivery, else the onboarding step, else the
  nearest open item weighted to the district the car is in and to quick finds. Minimap: a yellow diamond (`mini.goal`). Near an event
  start the prompt (#cprompt) offers it: Enter, pad D-pad down (after the car unlock notice), or a tap.
- Onboarding (`onb` 0..4, 99 done): a new player starts with the tank at 20 % at Kristiine: fill up, a badge, a viewpoint, a sprint,
  food. Players from before (store `played`) skip it.
- Cars for new players: badges.js `setNewPlayer` adds `EARLY` (porsche 2, evo 3, zx 4, cuda 6) to XP_UNLOCKS; the starters are
  career.js `STARTERS`. Decided once per device in store `starter` ('legacy' when the device had played before 7 Dec 2026).
- Food ("Kõht tühi"): from public/shopsigns.json (chains by style 13 / 14 / 22 and names, kebab / döner / burger / grill, Staap,
  Räägupesa), key = 10 m grid cell (`keyOf`, < 2^24). Stop (4 km/h) within 16 m for 1.4 s after driving 60 m (the start is beside
  food places). Synced through /api/found `more.food` (kind 'food'), photos as `more.photo`.
- Courier: offered after an order; a customer 0.8..2.6 km away among the shop fronts; time limit 1.45 x straight distance / 12 m/s
  + 25 s; a jump over 0.45 s costs 25 % care; pays CAREER_XP.courier x care. Local count in store `cour`.
- Street records: city/streets.json chains of one name joined end to end, 700 m .. 6 km, the 220 longest; boards `st.<slug>.a|b`
  (both ways). Starts when the car passes an end heading along at 15 km/h; shown after 150 m; ends 3 s off the street, 25 s without
  progress. The worker mails the old holder (email.js 'beaten', at most one a day, rate key `beaten:<user>`).
- Daily drive: sprint and car (one of STARTERS) from a hash of the date, 3 tries, board `daily.<yyyymmdd>`; the player's own car
  comes back when the run is over. Thursday 18..23 local: XP x 2 around the Ülemiste drift area (`xp.mult`).
- Mission arrow and goal pillar (Martin, 7 Dec 2026: at the onboarding sprint he had no idea what to do): `missionTarget()` = a
  sprint's finish (during the run), the courier's customer, an onboarding step; never circuits, drift sessions or plain free roam.
  main.js renderMinimap draws #mm-goal: a pulsing yellow arrow on the minimap's edge pointing at it with the distance, standing over
  the target once it is on the map. Game.goalPillar (modes.js, yellow viewpoint pillar) stands at onboarding steps, event starts,
  fuel / food goals and the courier's customer. The start prompt carries what the event is (`EV_HELP`), a sprint says once at
  its start that the arrow shows the finish.
- Account card (#acprompt): once per reason (time, car, district, session 3), never in a race or a menu.
- Progress reset by hand (Martin's account, 7 Dec 2026): insert into `resets` (user_id, at = ms) and delete the user's `xp` and
  `found` rows; GET /api/me answers `reset`, main.js `checkReset` wipes the device's progress keys (PROGRESS, best.*, ghost.*)
  once and reloads as a new player. Leaderboard times stay.
- Paint: scripts/models/split-paint.mjs split every repaintable car's paint into `paint` (outer skin), `paint_inner` (seen from no
  side: follows the body colour at 60 %, the Fiesta's stays dark grey) and `exhaust` (steel, near DEFS exhaust points). Run it after a
  model is rebuilt, then `npm run cars:lod`. The Fiesta's livery shader draws Tänak's 8 on both doors and the roof (LIV_* defines).
- Sponsor words off the Delta (Martini) and 205 T16 (Camel) textures: scripts/models/livery (README there).

## Vabaduse väljak (7 Dec 2026)
- Martin: the square, the Victory Column, Harjumägi's terrace, the glass hall and bus stop, Jaani kirik, the flags on Vabaduse väljak 10
  and Harju tänav's mouth done properly, plus a viewpoint in the middle ("Vabaduse väljak", the 20th view, index 19, looks at the column).
- src/vabaduse.js, all hand data in the file (OSM ways, the 1 m lidar sheet 588542, the 10 cm orthophoto 588542 of 2023; game x = E - 542000,
  z = 6589000 - N, so the orthophoto's pixel / 10 is the game coordinate). Jaani kirik is built from OSM's building:parts (hall 12 m walls and a
  19.5 m ridge, the nave's clerestory to 24, transept, apse, tower 29 m + spire to 48, buttresses, pinnacles); its map block is cut (CUTS).
- The terrace (21.35), the stairs (21 steps, a straight ramp in physics), the stair well of the passage (14.5) and the car park ramp in its trench
  (19.0 -> 13.4) lay their own ground: `ownY` hooks world.ground / surface, the world's ground is masked there (Malls.addMask: other places can
  add 1 m cells), the base map's pieces there are not drawn (roads.own), the OSM stair "bridge" structure is skipped (structures.js).
  Walls are built from both sides' heights (`wall()`), with a glass railing where the drop is over 1 m; all solid (closest / raycast hooks).
- The square's cover is one canvas texture over the whole place (16 px a metre: slabs, the dark band of the old bastion's outline, the strip of
  setts, the steps down to the glass hall) on a 1 m grid laid on the street surface. The banner is a texture too (Ukraine 10.2 m, Estonia
  15.3 m, 12.6 m high, 0.7 m in front of the facade so the photo facade's own blurry banner stays behind it).

## Trips across the map, stalls, the tier governor (7 Dec 2026, evening)
- Martin: after a long drive, a trip from the big map to another place dropped to ~30 FPS, then the game stood still for about
  three minutes, sometimes came back; the pad kept shaking. NOT reproduced as a minutes-long stall on a visible page: a
  software-rendered 43 km drive and 30 trips ran clean. What was found on the way and fixed is below; the `stall` event will
  say where the time goes if it happens again.
- During a trip (`spawning`) the scenery is asked for at the destination only (trySpawn). The loop used to ask for it again
  at the place the car left, every frame (fuel, malls, viaducts, city cars, raceway, shop signs ...).
- Shader programs outlive a trip: world.js `disposeLater( material )` (20 s, then `sweepMaterials` a few a frame). The chunks'
  ground / building materials and the facade materials used to be disposed at once; with every chunk of the old place gone the
  programs were deleted and compiled again at the new place (7..8 programs a trip, 60..200 ms each on Windows).
- Collision trees: world.js `bvh( g, c )` is a queue, nearest chunk first, chunks unloaded while waiting are dropped; a worker
  that fails or is silent for 6 s is replaced and that tree is built through the job queue. Never chain synchronous
  `computeBoundsTree()` calls: the old chain built every waiting tree in one go once the worker had failed.
- A paused frame returns before trySpawn. A trip that starts under the pause menu takes the pause off (spawnAt); under a
  results screen (it sets `paused` itself) the trip goes on (the paused branch of the loop calls trySpawn).
- A drift session ends when the car is taken away from the map (`teleport`): it used to run on, count 20 s "out of the area"
  and stop the game with its results screen at the new place. Stopping for a second in any drift area starts one.
- The pad: car.js `rumbleStop()` on spawnAt, pause, the map, the results screen, blur and a hidden page; `rumble()` caps an
  effect at 400 ms and drops NaN.
- Governor (quality.js): two slow windows before a tier goes down (one under 36 FPS used to be enough: a loading hitch);
  `settle( 6 )` and the resolution scaler held 4 s after every trip; `floor` = one tier under the chip's guess, never lower by
  itself (Martin's RTX 4060 had settled on Kerge; Kõrge -> Kerge compiles ~56 programs in one frame). `gfxv` 1 made every
  device forget its stored tier and ceiling once.
- pool.js `flush()` joins the new range to one not uploaded yet (it replaced it: instances changed while a page was not drawn
  never reached the card). skids.js never lets the update range list pass 256.
- `stall` event (main.js `stage()` / `stallReport`): a frame over 1.5 s or such a gap between frames while the page is
  visible. a = slowest stage and ms (input, spawn, physics, world, game, stream, car, audio, render, hud) or `gap` (between
  frames: the job queue, promises, the browser), b = "<s since the last trip>s t<tier> g<geometries> x<textures> p<programs>
  j<jobs> h<heap MB>", n = ms, v = minutes driven. Eight a session at most. Look there first when Martin reports a freeze.
- Measuring: the Claude app's browser pane misleads when hidden: its Web Workers ran ~100 x slower (the collision trees never
  came, every trip waited out its 20 s), timers are throttled (three's compileAsync polls with one) and GL calls blocked for
  minutes. Numbers from it are only good for single synchronous calls. Headless here: `npx vite preview --config <proxy config>`,
  Chrome with swiftshader, `__game.loadBudget = 400`, `__game.teleport( E, N )`; a no-op `renderer.render` on 59 of 60 frames
  makes a 43 km drive (vehicle.place every few frames) take four minutes.
- Left as it is: fuel stations, malls, viaducts, signs and raceway pieces are built once and only hidden when far (about 150 MB
  after 43 km); the Ülemiste car meet is 48 full cars = 2 257 meshes, built in one frame when the car comes within 700 m.

## Grounding band round buildings (7 Dec 2026, night)
- Martin asked for the next cheap look upgrade that costs neither CPU nor GPU. At noon the shadows are short, so walls looked
  as if they stood on the street. src/ao.js `aoSkirt`: when a chunk's buildings and terrain are in, every wall foot (an
  upright wall triangle whose two lower ends are the lowest points the building has there: the feet follow the terrain, a
  building has no one base height) gets a band on the ground outside the footprint, dark at the wall and fading out over
  `AO_W` (1.7 m), mitred round corners. Outward = the side whose test point is not inside the building's own feet; a wall
  shared by two buildings and a wall standing on a roof terrace (foot over 0.9 m above the ground) get none.
- Drawn after the ground, streets and pavements (renderOrder 5, no depth write, strong polygon offset), lying at
  terrain + 0.16 (over streets and raised pavements), fading out with distance. One draw call a chunk, about 500 triangles a
  chunk, under 1 ms a chunk to build on the job queue. Tier knob `ao` (strength: 0.46 Mini without shadows .. 0.38 Täis);
  `world.setAO( k, far )`, 0 = off.

## Engine performance pass (8 Dec 2026)
- Martin: the desktop (RTX 4060, 5120 x 1440, 240 Hz, no VRR) dropped to ~40 FPS and judders; asked for the best practices of
  three.js browser games. Audit (project doc `claude/joudlusaudit-2026-12-08.md`): the GPU took 5..7 ms a frame, the JS 9..10 ms,
  73 % of it inside `renderer.render` (draw calls); the shadow pass was ~180 calls and 1.8 M triangles every frame; facade photo
  pages were 20..35 ms uploads on the frame they appeared; an unlimited frame rate on a fixed 240 Hz screen showed frames of 2, 3
  and 4 refreshes in turn.
- Frame pacing (src/pacing.js `Pacer`, main.js `pacer`): the frame limit's default is 'auto' (`fpsv` 2 moved every device onto it
  once): draw on every n-th refresh, counted in refreshes, not milliseconds. The refresh rate is measured from the gaps after
  skipped refreshes; n starts where the rate is near 144 or under (240 Hz: 120; 165 Hz: every refresh), goes up when over 2 % of the
  drawn frames in 2 s miss their slot, down after 6 s with the frame's work (the longer of JS and GPU time) under 72 % of the
  shorter slot. Never below ~60 by itself (the graphics tier is the thing to change). Settings > Kaadrilimiit: Auto · 120, none,
  120, 60. `node` sim of the rules: see the session of 8 Dec (240 Hz at 5 / 9.5 / 14 ms frames -> 120 / 80 / 60, even).
- GPU clock (`GpuTimer`, EXT_disjoint_timer_query_webgl2 round `present()`): the resolution scaler follows the GPU's time against
  the pacer's slot (down over 88 %, up under 55 % scaled by the pixel step), not the frame time: a frame slow because of draw calls
  no longer makes the picture soft. Without the extension (Safari, Firefox, most phones) the old rule runs. The governor counts a
  CPU-bound frame as "at the resolution floor" (quality.js `p.cpu`). Täis px 8.3 M (a 5120 x 1440 screen at its own resolution
  when the GPU has room), Kõrge 5 M. The canvas has its own MSAA only on the light tiers (the full look draws into lookRT).
- Kept shadow map (main.js `shadowCache`, `updateShadows`): `sun.shadow.autoUpdate = false`; drawn again when the car moved 6 m,
  after 0.75 s, or 0.12 s after new scenery came in (tagNew, `tickReveal` returns how many meshes it let in, a tier change). The
  box is placed (placeSun) only then, so static shadows never crawl. The player's car is NOT in the map (it would stay behind as
  a ghost): src/carshadow.js projects the car (all opaque meshes merged, positions only, one draw call) along the sun onto the
  plane under it (the car's own up), black at 0.42 with the stencil so overlapping parts do not stack; the soft blob stays. Needs
  `stencil: true` on the renderer and `stencilBuffer: true` on lookRT. Anything else that MOVES and casts a shadow must not be
  in the kept map either (castShadow false + `userData.sh = 1`).
- Facade photo pages go to the GPU a strip a frame (src/upload.js `uploadGradually`): texStorage2D with all levels, strips of
  ~2.2 MB with UNPACK_SKIP_ROWS (WebGL 2 sub-rectangle of the ImageBitmap, 1..3 ms a strip), then generateMipmap (1 ms on the GPU),
  handed to the material as a THREE.ExternalTexture. Never crop or resize an ImageBitmap with createImageBitmap on the way:
  that runs on the main thread (a 1024 resize was 16 ms). three.js does not delete a texture it did not make: free it with
  `freeTexture` (facades.js drop). A page takes ~9 frames to arrive.
- reveal.js `bake( grp, { colors: true, detail: r } )`: parts whose materials differ only in colour share one material per kind
  (colour in the vertices, `MAT_SHARED` across groups); parts smaller than r are baked apart and marked `userData.detail`.
  fuel.js shows a station's detail parts within `DETAIL` (130 m) only.
- roads.js `propLod`: manhole covers, tram rails and sleepers are left out beyond the first ring of chunks (not the kerb material:
  deck edges and parapets use it). Furniture pools stay at 2 km blocks: 1 km blocks were 57 draw calls instead of 21.
- Täis draws the far deciduous crowns as the low crown beyond the first ring (`crown` 1). Loading slices are a fifth of the frame
  (`share`). Tyre smoke: a puff is at most 0.2 x its distance from the camera across, and fades out within 2..6.5 m of it.
- Lookups the car makes 120 times a second go through 8 m grids per chunk (world.js `cellGrid`, `CELL`): world.treesNear (trees)
  and roads.near (street furniture, made again when a chunk's prop list grows). Going through every tree and prop of nine chunks
  was ~10 % of the frame's JS. drawTacho draws at most 60 times a second.
- Loading between the frames (src/idle.js, 8 Dec 2026, afternoon; Martin: "a gram better, still judders"): while driving, the
  world's job queue (`onIdle` in world.js), the street chunk builder (roads.js `work( until )`) and the facade photo strips
  (`nextIdle`) run in a message task right after a drawn frame, until 1.2 ms before the next frame the pacer will draw
  (main.js calls `idleSlot( pacer.lastDraw, pacer.n * pacer.vs )`). In the frame they get no slice unless `starved()` (no idle
  time of 2 ms for 250 ms); spawning, the menu and `__game.loadBudget` still load inside the frame at full speed. New loading
  work goes the same way: never into the frame while driving.
- Fourth pass (8 Dec 2026, evening): the kept shadow map is drawn again after a step that grows with speed (0.6 s of
  driving, 6..24 m, at most 45 % of the box's half width; at 144 km/h it had been seven times a second), after 1 s, up to three
  frames later when a frame let new meshes in, and for new meshes only when one casts a shadow inside its box (`inShadowBox`;
  far chunks and trees coming in at speed kept it redrawing). New meshes come in at 8 MB/s (tiers 0..2) or 24 MB/s (3..4) and at most 16 a frame
  (`tickReveal( bytes, most )`). Shop signs, raceway pieces (kerbs, rails, signs, street furniture), paddock cars and city
  cars, mall buildings, city limit signs and fuel station shop fronts are built in idle time (`nextIdle`) and staggered
  (`stagger`): none of them builds or compiles a shader inside the frame any more (two unstaggered MeshBasic boards compiled
  their program mid-drive on Mustamäe tee). Anything new added to the scene while driving: `stagger` it.
- The base map's footways (types 5, 6), squares (1) and islands (2) are drawn at 7.3 cm with paving / walk at polygon offset
  -5.5, over the OSM asphalt (strips 6.8..6.9 cm, junction hulls `jp` 7.1 cm): the hulls reached over islands and dark asphalt
  showed through the light paving (Martin, 8 Dec 2026; ~1 000 m2 of overlap round the Kristiine start). Paint (7.6..7.9) stays on top.
- Fifth pass (9 Dec 2026, Martin: "steady 40..50 at max graphics on the RTX 4060"). Two bugs, both found by timing his own GPU:
  (1) lookRT had `stencilBuffer: true` (car shadow, 8 Dec) and three.js resolves depth AND stencil out of a multisampled
  target by default: the stencil blit made the scene pass ~34 ms instead of ~7 ms at 4096 x 1152. lookRT now has
  `resolveDepthBuffer: false, resolveStencilBuffer: false` (the post pass reads only the colour). Any new multisampled
  target: set both false unless the depth is read later. (2) GpuTimer collected results only in end() and refused new queries
  with five waiting: after one hitch it froze on its last value for the session (telemetry g29.8 / g37.2 for an hour), so the
  pacer saw 37 ms of work and held 60 or 30, and the resolution sat on its floor. It now collects every frame, drops queries
  unanswered for 30 frames and `last` / `ok` use only values from the last 1.5 s. The resolution scaler's slot is never under
  12.5 ms: sharpness is not traded for more than 80 FPS. Measured after: frame GPU ~12 ms parked, p50 12.5 / p90 15 driving
  (was 30..50), frame JS p50 7 ms.
- Measuring in the hidden desktop-app pane when rAF does not run at all: load the game in a same-origin iframe from a light page
  (navigate to /favicon.ico, replace the document, add the iframe) and patch the iframe's requestAnimationFrame from a
  MessageChannel busy loop while its document is still `loading`; then pump frames yourself. Never nest a TIME_ELAPSED query
  inside the game's own (present() is wrapped by GpuTimer): time whole frames or isolated renders into your own target.
- Telemetry: the `fps` event's b carries ` p<pacer FPS> g<GPU median ms> r<pixel ratio>`.
- Measuring in Martin's desktop app pane (hidden: rAF means nothing): replace requestAnimationFrame with a MessageChannel pump at
  60 Hz, wrap renderer.render and the modules' update / animate to time them, and time the GPU with the timer query around one
  render into a WebGLRenderTarget of the screen's size. Per-frame `renderer.info.memory` deltas show uploads (a new texture = a spike).

## Vertical walls: bastions, retaining walls, quarry faces, cliffs (8 Dec 2026)
- Martin (picture of the car park under the Ingeri bastion, Komandandi tee / Kaarli pst): "there is no gentle hill here but a
  vertical wall, find all such places and fix them". Cause: the game's ground is the 5 m terrain smoothed over about 15 m
  ([ 1 4 6 4 1 ] twice), so a wall of 10 m was a bank 30 m wide, the car park at its foot climbed 3 m up it and the top lay 4 m low.
- Three steps, all in scripts/walls (cloud session: downloads from geoportaal.maaruum.ee work with curl, not urllib):
  1. `python3 scripts/walls/fetch-dtm.py <dtm>`: the 1 m lidar terrain (`dem_1m_geotiff`, 38 sheets of 5 km, 2.4 GB, 3 min).
  2. `OSM=<all.pkl> python3 scripts/walls/find-walls.py <dtm> <walls.json> [debug folder]` (1 min; all.pkl from
     scripts/drift/osm-all.py): a wall is a line of lidar cells steeper than 45 degrees whose whole rise (1.5 m or more) is
     steeper than 49 degrees; skeleton, each point moved to the middle of the face. Dropped: across a carriageway (along one it
     stays: the map's centre line lies a metre off), at bridges, tunnels, the map's own `rw` walls and the Laagna cutting, in
     water and at the sea, on the ports' flat quays, at the shopping centres, the song stage and Vabaduse väljak's own ground,
     with a building at the foot of most of its length (the lidar's ground round a house that stood in its building pit), and
     scraps of natural cliff under 18 m. 1 115 walls, 37.8 km (Toompea and the bastions, the klint, Väo and Harku quarries,
     Rannamõisa, car park and ramp walls). The debug folder gets a picture per square kilometre: look at it after any change.
  3. `python3 scripts/walls/build-walls.py <dtm> <walls.json>` (5 min) -> public/walls (index.json + 222 packs, 9 MB, 1.9 MB
     gzipped). Per 1 m cell near a wall: C = ( lidar ground smoothed like the game's but never across a wall ) - ( the game's own
     smoothing applied to the same lidar ground ), so only the walls' share is corrected; where the lidar and the map's terrain
     disagree (a quarry dug deeper since) nothing moves. Do not subtract the game's terrain itself: that "corrected" a service
     road by the Väo quarry by 4 m. Road points of the map that lie on a wall line move 1.8 m off it (`m`).
- Game: src/walls.js + roads.js. A chunk's `c.tw` holds the correction (C, with one cell of the neighbours round it so chunk
  edges agree), the segments and per cell the segments near it. The shaping of the ground runs on terrain + C (`TC` in
  buildSteps), `sampleW` reads a raster without mixing the two sides of a wall (adjAt, visAdjAt), ground streets take the
  corrected terrain's height where C is 0.6 m or more (`liftData`; along a car road the change is at most 8 % and a piece's
  ends stay), surfaces and kerbs are not drawn across a wall (`wallCut`, Builder.polygon's fifth argument), street cells
  beyond a wall are not street. `buildWalls`: the 5 m ground mesh is masked within 7.6 m of a wall, a 1 m ground cut along
  the wall line is laid there with the ground's own material (`world.groundMat`), the face is limestone (flag 1: bastions,
  cliffs, anything of 3.5 m or more) or concrete, with a 0.8 m parapet unless the face is natural (flag 2: the car can go over
  the edge), solid through `c.rwb`. Chunks with walls and no street are listed in index.json `bare` and loaded all the same.
- jolt-vehicle.js `tyreGround` ignores ground more than 0.9 m above what is under the wheel (the top of a wall a metre ahead).
- world.js `cullTrees` waits for the street chunk to be shaped: beside a wall the ground under a tree moves by metres.
- Checks (vite on :5173): `python3 scripts/walls/check.py [x,z ...]` rolls every car road round the walls (steps over 12 cm,
  a wall's slab where a car drives) and counts wall segments without a step; it must print 0 steps and 0 solid, except the
  18 level changes inside the Ülemiste car park garage and the two old steps at 7173,-733 and 456,-828 that were there before.
  `python3 scripts/walls/probe.py "x,z" "<js>"` teleports and runs a script in the page (g = window.__game).
  Pictures: scripts/bridges/view.py "100,392,55,45,18" (the Ingeri bastion over the car park).
- Run find-walls and build-walls again after every new map version (the masks and the road points come from public/city).
- Known: the top of a wall follows the ground behind it (no levelled coping); natural cliffs are found in pieces (Rannamõisa);
  on a chunk's edge the fine ground of two chunks can differ by a few centimetres.

## Visual upgrade, first pass: tree cards and leaf shadows (8 Dec 2026, evening)
- Scope and order of the whole upgrade: project doc `claude/visuaaliuuendus-skoop.md` (trigger: MBC's Earth engine on X). The
  rule for every step: triangles and draw calls on the light tiers go down or stay, nothing new compiles while driving.
- src/treecards.js `TreeCards`: every far tree is a card with the picture of its own near model. When the tree models are in
  (`world.treesReady`), main.js `cardSetup` draws each species from 8 sides and from above into one atlas (9 x 10 pictures,
  tier knob `cards` = pixels of one picture: 128 x 192 on Mini..Kerge, 192 x 288 on Kõrge / Täis) and world.js `buildCards`
  replaces the three far meshes of a chunk (lumpy crowns, cone crowns, trunks) with one card mesh: 4 triangles a tree (the
  card + a flat top picture that takes over when the camera looks down) instead of 100..170. The card stands as the model
  does (`cardMatrix` = foliage.js `write`: same turn, height, width), so the near dissolve (treeFade) swaps like for like.
  Per instance: instanceColor = ( species row / 16, brightness, ground step under the shadow ). Measured at Sõpruse pst on
  Mini: 800 k -> 539 k triangles a frame, 355 -> 338 draw calls.
- The old crowns (`crownDecid`, `crownLow`, `crownConif`, `treeLod`, tier knob `crown`) only draw until the atlas is ready
  (the first seconds) and if the tree models fail to load.
- Leaf shadows: every card mesh carries a child mesh (`patchFor`, same instance buffers) that lays a soft dappled patch on
  the ground where the crown's shadow falls (sun fixed: `uCast`). It shows only where the tree has no real shadow: outside the
  shadow map's box, everywhere on Mini, and for cards on the tiers whose instanced meshes cast none (`uMode`, the box test
  uses `sun.shadow.matrix`). Tier knob `shade` (darkness, 0 = off). The patch takes its height from world.ground at the
  shadow's place once the chunk's streets are shaped (`cardColor`), so it lies on a road cut below the tree.
- Cards cast into the shadow map on Kõrge / Täis (`world.setCardShadows`, depth material `treecard-depth`: the card turns
  to the sun, the shadow is the tree's outline). They receive none.
- Near models: leaf materials got a little emissive with their own map (light through the crown); their shaded side was
  near black and stood out against the cards.
- A new tree species: add it to `CARD_SPECIES` (the shader's `uDim` array is sized from it) and to SPECIES in foliage.js.
- Phones held upright: the dial stands over the gear buttons (it lay under the steering track and the brake), the new-car
  row follows `hudSlot()` every frame and the next-goal card hides while it is up (`body.ul-on`).
- scripts/bridges/view.py takes `TIER=0..4`.

## Visual target, step A: exposure, asphalt, grass (11 Dec 2026)
- Martin had Gemini (Nano Banana) repaint three live screenshots (Sõpruse pst -3000,4205; Reidi tee 2743,-705; Laagna tee 8550,-1040)
  as the engine could draw them; prompt and the gap list in the project doc `claude/nano-banana-visuaalispekk.md`. Those pictures are
  the visual target; steps B (car reflections, bus stop glass, kerbs) and C (haze, distance, trees, paving) follow.
- Step A, measured region by region against the targets (local preview build, swiftshader, the game's own post frame): post pass
  exposure x 1.22 (renderer.toneMappingExposure 0.6 x 1.22 keeps the light tiers equal), shade tint nearly neutral (asphalt read
  blue), sky zenith 0x2a70cc, horizon / fog 0xb4d0ee. Asphalt tile (roads.js) 1024 px over 8 m: neutral mid grey #686868, aggregate
  stones and binder pits, hairline cracks, two sealed crack lines; ground class 6 re-matched to it. Lawn and meadow (world.js) warmer
  olive, a blade texture (two detail fetches) and wide dry patches (two more at 0.0007 / 0.0023). Asphalt sRGB near the car went
  0.20 -> 0.30 (target 0.28..0.31), lawn (0.24, 0.35, 0.15) -> (0.32..0.34, 0.38, 0.17..0.19) (target 0.30..0.36, 0.33..0.38, 0.18..0.21).
- Steps B and C (same day): every car's paint gets a clear lacquer (car.js: MeshPhysical clearcoat 1, clearcoat roughness <= 0.05,
  roughness <= 0.45; plain standard paint roughness <= 0.3; the models came with 0..1 clearcoat and the Fiesta's was matte).
  Bus shelter glass: props.js parts with glow -1 are glass; MODELS.mat has `alphaToCoverage` and the glass writes alpha 0.55..0.95
  (fresnel) with a dark tint and the sky at glancing angles: see-through on the MSAA tiers, opaque glass on Mini / Madal (every
  other prop part keeps alpha 1; the renderer has no canvas alpha). Haze: fog starts at 240 / 260 m on Kõrge / Täis (was 420 / 450),
  the light tiers keep theirs (their fog hides the draw distance). Paving: slab to slab tone in the paving tile (lighter, darker,
  warmer, cooler) and a per-slab hash in ground class 7.
- Same day, the rest: (1) trees a deeper green: foliage.js multiplies the leaf materials' colour and emissive by `LEAF_DEEP`
  before the far card atlas is drawn from them (treecards.js reads `color` as its tint), so near model and card change together.
  (2) Kerb stones: TEX.kerb (concrete grain, a joint every metre, a lighter edge); the kerb Builder has `alongUV`, so kerb faces
  under 0.3 m high take texture coordinates along the kerb (`wallAlong`); parapets and piers keep the old mapping. (3) Wheel
  tracks: roads.js `wearAlong` lays a strip 0.95 m either side of every painted line of 20 m or more (not on a side with the kerb
  flag 2 / 4), along the whole polyline (under a dashed line's gaps too), material `wearMat`: alpha a bell across the strip
  x 0.22, faded over 15 m at a line's real ends only (an end within 0.6 m of a 250 m chunk edge is no end), a slow wander along.
  This is not the 5 Dec wear (square-ended bands per dash). If it reads as stripes or patches, lower the 0.22 in wearMat.
- Capture the game's real frame (post pass included) in a headless browser: wrap renderer.render, and in the call whose scene is the
  post quad (one mesh, uniform tSrc) take `canvas.toDataURL` right after it. `teleport( E, N )` takes L-EST metres.

## Engine voice, second pass: what was wrong with the recordings and what plays now (9 Dec 2026)
- Martin (pad driver, 300ZX): at low revs the engine sounded "like a person saying mull", every car carried a harsh squeal, turbo
  cars had no spool, exhausts did not bang, the blow-off was not a blow-off, and each car should sound like its own engine.
- What the measurements said (spectrograms of scripts/audio/masters and of the game's own output):
  - The recorded loops are a patchwork: for one car, eleven loops of 0.2 to 0.9 s from different clips with different microphones
    and bandwidths, half of them labelled an octave off, some with tyre squeal or music in them (R34). Crossfading them as the revs
    rise is a row of different vowels: that is the "mull". No player can fix that; free recordings of a clean rev sweep per car do
    not exist. So the recordings are no longer the default.
  - The "harsh squeal on every car" was the tyres: three squeal recordings with a 900 Hz tone that came in at four degrees of
    slip. The turbo "whistle" loop was a 40 Hz rumble (no spool at all), the Peugeot blow-off takes a dull whoosh, the pops thuds
    with nothing above 1 kHz.
  - Blow-off and pops only fired when the throttle went from over 0.5 to under 0.15 within one 120 Hz physics step: a key does
    that, a pad's trigger never. drive.js now remembers the last half second (`hiT`, `lifted`, `boostHi`).
- The engine voice (public/engine-worklet.js, the default: `S.engsnd` 'synth', store key `engsnd3` moved everyone onto it once;
  'rec' is "Salvestis" in Seaded > Heli). Against real recordings the 7 Dec version was clean harmonic lines up to 6 kHz with
  nothing between them. Now:
  - cylinders differ (`bias` 0.24, 0.14 on the smooth sixes and the V8; `spread` ms of runner length): the bands between the
    firing harmonics sit 15 to 20 dB under them as on recordings, not 30;
  - the tone stays low and the gas is noise that breathes with the firing: `floor` (rumble down the pipes), `roar` (mids), `hiss`
    (top), plus `mech` and the intake (`intake` noise, `intakeTone` the tract's note on throttle-body engines);
  - turbo: `spin` is the wheel with its own inertia (`spool` s up, 0.75 s down). The whistle is a band of noise (Q 8, never a sine)
    at ( 1000 + 3800 x spin ^ 1.2 ) x `whF` Hz, loud while the wheel gains speed and well under the engine at steady boost (a
    steady narrow band up there is the harsh whistle again), over a rush of air (`whoosh`). Seaded > Heli > Turbohääl
    (`S.turbo`: quiet 0.5, normal 1, loud 1.6);
  - blow-off by `bovType`: 'vta' (pssh), 'chirp' (pssh and a whistle falling from 5.6 kHz x whF: Evo, R34, Supra), 'flutter'
    (bursts starting at `flutF` a second and slowing: the rally cars, 22B, Sierra, 930, F40), 'soft';
  - afterfire: the voice finds the lift itself (throttle over 0.5 within the last 0.5 s, now under 0.12) and an upshift with the
    foot down, and bangs by `pops` x ( sport exhaust 1.9 ) x how high the revs were: one to three shots, then crackle; `als` cars
    bang in runs for 3 s; the limiter pops. A bang = a pressure burst in the pipe (thump at `bangF`) + a crack of noise dying in
    two stages (11 ms, 85 ms), outside the engine's own level so it is loudest with the throttle shut.
  - The voice posts `{ ev: 'pop' | 'bov', k }`; main.js `audio.voiceEvent` fires the flames (`car.pop`) and lays a recorded shot
    (`shot0..3`: real afterfire with its street tail, Freesound 873008, CC BY) over a bang above 0.5. With the voice on, the
    physics' own `bov` / `pop` events are skipped in the loop.
  - The sport exhaust (`sport`): tone 22 % further up, more rasp, pops x 1.9.
- Tyres (main.js `update`): a slide is first a scrub (`scrub`, band noise rising with the slide), the squeal recordings join from
  slide 0.4 (it was 0.13), at half the level, through a 3.4 kHz low-pass.
- Recorded loops are fetched only when they play (`audio.recOn()`): a car change no longer downloads an MP3.
- Tools: `node scripts/audio/engine-render.mjs [car ...]` renders a short drive per car (idle, blips, three gears with shift cuts,
  a lift as a pad does it, half throttle, limiter) into .cache/engine/<id>.wav with levels; `STEADY=rpm,throttle[,s]`, `SPORT=1`,
  `TURBO=x`, `EV=1` (events with times), `CHECK=1` (in npm test). Judge by spectrograms next to a real recording (third-octave
  levels and how peaky the fine spectrum is in 60 to 500 Hz: real 8 to 18 dB, the voice 14 to 17, the 7 Dec version 20 to 25).
  Whole-game capture: a ScriptProcessor on `audio.comp` in headless Chrome (`--autoplay-policy=no-user-gesture-required`), hold
  KeyW, write the samples out; `localStorage tsoit2.starter = "legacy"` opens every car for the test.
- Nobody has listened to this pass before it shipped (a cloud session has no ears): levels of the whistle, the bangs and the
  scrub were set from measurements. When Martin says what is too loud or too thin, the knobs are the keys above.
- Third pass, the same evening (Martin after listening: engine better, but the turbo whistle, the blow-off and the bangs "are
  plainly made with an oscillator; use real clips from the free library"). Now they are recordings (all Freesound) and the
  voice only keeps the time: main.js sends `fx: 0`, the worklet then makes no turbo, blow-off or bang sound and only posts
  `bov` / `pop` (every bang, small ones at most 20 a second). `fx: 1` (the default in the worklet, what engine-render.mjs and
  CHECK use) still renders the made ones.
  - Turbo: `turbo`, a loop cut from a dyno run of a turbo car (496171) above 4.5 kHz, where only the compressor's whistle
    (6.8 kHz) and its air are left. main.js `voiceSet` keeps the turbine (`spin`, `spool` from the car's voice) and pitches the
    loop ( 0.3 + 0.5 x spin ^ 1.2 ) x `whF`, loudest while the wheel gains speed.
  - Blow-off (`voiceEvent`): `bov0..3` are real compressed air let go (a pressure hiss, a short one, a truck's air release, a
    long one): Freesound has no clean car blow-off, and a vent is exactly this. By `bovType`: vta as it is, chirp 1.25 x
    faster, soft slower and low-passed, flutter = `flut0` (the one real compressor flutter there is, from inside a car, kept
    above 1.8 kHz) followed by a few short puffs (`bov1`) dying away.
  - Bangs: over 0.5 a `shot0..5` (real afterfire with its tail: 873008, 385935, 105351), under it a `crk0..3` (the first
    0.13 s of real bangs, played faster and low-passed by strength). Flames for k over 0.25.
  - scripts/audio/fx.json takes `hp` (Hz) now: the cut keeps only what lies above it (pack.py).
  - Still thin: one flutter take, no trumpet-valve recording. Better clips would be Martin's own (as with the first engines).


## Light pillars and the kind colours (9 Dec 2026)
- Martin: every pillar was yellow or blue and empty, you could not tell a race from a fuel station or a food place. Now one colour
  per kind of place, the same everywhere (src/kinds.js `KINDS`): circuit purple, gymkhana teal, sprint green (also the daily
  drive), drift pink, viewpoint and badge blue, fuel yellow, food and courier orange, visited grey (`DONE_COL`; viewpoints used to
  turn green). Every kind also has its icon (`kindIcon`): colour is never the only cue. `kindCSS()` puts `--k-<kind>` on :root and
  `[data-k=<kind>]` sets `--k`: discipline tiles, event cards, the detail pane's kind line, leaderboard tabs and rows, the
  next-goal card (#goal) use it (ui.css, end). These are the only colours outside the design system tokens; add a new kind there.
- src/beacons.js `Beacons` (game.beacons, built by modes.js setupPoi): a pillar at every viewpoint and every event start (circuits
  and gymkhana at gate 0, sprints at `a`, drift areas at `start`, laid on the ground when the data has no height), drawn within
  1.5 km (viewpoints 2.5 km) and not during a run; the career's goal (`setGoal`, from career.js paintGoal) gets its own pillar in
  its colour only when it is a fuel station, food place or courier customer, otherwise the existing pillar is lit up (`hot`:
  bigger). `BeaconLabels` (#beacons in #hud): HTML labels projected from the pillars, only within 110 m of the car (Martin: labels
  from far away and six at once got in the way of driving), at most 2, goal first then nearest: kind, distance, name and what to do (events: "Sõida ringi, alusta: <key>" + your
  best); they fade out close up and towards their range, step up when they overlap, hide in a run, the menu, the map, pause.
- Any circuit, gymkhana or sprint start within 45 m offers its start prompt (career.js `eventOffer`), not only the goal's.
- Maps: event starts and viewpoints as kind-coloured discs with a white mark (map.js `events`; big map names them zoomed in);
  the goal diamond and the minimap mission arrow take the goal's colour; drift areas are pink.

## Nõmme ski jump: the K50 hill and the jump challenge (9 Dec 2026)
- Martin: build the Nõmme (Mustamäe) ski jump in full detail, an orange light pillar at the bottom puts the car on top of the tower,
  the car jumps down the hill, the jump is measured along the hill, meter lines on the landing hill. src/skijump.js + src/skijump-profile.js.
- Measured, not guessed: the axis (E 538045 N 6583536, towards N 37.6 E) and the inrun from the 1 m lidar surface model (sheet 583538:
  start deck 94.6 m, 31 deg, the edge at 62.3 m, s = 73 m from the back of the tower), the landing hill = the real Mustamäe slope from the
  1 m lidar terrain (`dem_1m_geotiff` sheet 63832), averaged over 12 m across, baked into skijump-profile.js (`HILL`, every metre).
  Game frame: s along the axis, v to its right (`sv`, `at` in skijump.js). K-point 50 m, HS 60 m, as the real hill.
- Built: the start deck (flat, rounded over a 15 m crest), the inrun (31 deg straight, R 75.7 arc, 10 m table at 10.5 deg: 6 m flung the
  car's nose down off the edge), parapets (solid), the steel tower and trestle, the stair beside the inrun, the start hut (its roof is
  5 m over the deck, higher than the real 3.1 m, so the chase camera rides under it) with a start light (red while held, green on go),
  the landing hill in green matting with a line every 5 m (K red, HS blue), painted numbers and boards every 10 m, side nets (solid),
  the judges' tower, four light masts, the scoreboard at the outrun (shows the last jump), flags. The map's lidar blocks of the old
  jump are cut away (`CUTS` -> world.js passages). The world's ground is masked on the hill (malls.addMask) and the hill is drawn with
  the world's own ground material per chunk (`world.groundMat`), blending into the forest floor from |v| 12 to 22 m.
- Physics hooks: world.ground / surface; `world.plane( x, z )` (new, read by jolt-vehicle.js tyreGround: the wheel's ground points
  are taken against this slope; without it the uphill points held the wheel 0.4 m off a 31 deg ramp); `world.airUp( x, z )` (new,
  read by drive.js in the air: the levelling eases the car parallel to the hill 6 m ahead, strength `k` 3, instead of level). Both are
  null everywhere else, so nothing else changed. Never let `plane` cross the take-off edge (a 2 m step read as a slope of 2 kicked
  the rear wheels into the air).
- The challenge (modes.js): `startSkiJump()` (run type 'skijump', goTo with `exact`: main.js spawnAt skips the search for open asphalt),
  3-2-1 held on the deck, the jump is judged by jumps() as any jump; a take-off from the table (`fromTable`) is measured with
  `distance()` (hill distance from the edge, down to 0.5 m) and goes to `skiResult`: local best in store `sj1`, board `jump.nomme`
  (worker SCORE_BOARDS 5..200), the scoreboard. Bounces after the result are not judged. The pillar (orange `vm.orange`, `jumpPillar`)
  stands at the outrun right of the axis (s 196, v 17): stop in it 0.8 s; armed again 12 m away. Sõida > Hüpped > Nõmme suusahüppemägi.
- The structure as it really is (9 Dec 2026, Martin: "there is no scaffold, it is a solid concrete tower"; photos: Tallinn city 2022,
  kaupokalda.com drone 2022 / 2026): three concrete pylons (`PIERS`: the tower under the start deck ~33 m, a second at s 26, a short
  pier at s 50; weathered warm grey board-formed concrete, `pylonTex`), the inrun a steel girder of two green Warren trusses under
  the deck (`buildTruss`), open railings (the car still meets a solid 1.05 m face), the graffiti-covered concrete base from the last
  pier to the edge, a small glazed start cabin beside the lane on the stair side with a radio mast and the Estonian flag on top
  (no roof over the lane any more). The lattice tower and trestle of the first version are gone.
- What a car does (`node scripts/skijump/sim.mjs [cars] [throttle=1]`, the profile in Node, flat across): flat out from the top 100..150 km/h
  at the edge and 75..90 m, past the hill's end (d 80, s 146) onto the flat outrun, where hard landings fail (HIT / BODY); 60 % throttle
  65..78 m. In the game (rally, keys flat out): 128 km/h, 83.0 m, landed. Throttle is the style: more = further but harder.

## Harku stuntpark (9 Dec 2026)
- Martin: the Harku limestone quarry (Harku tee, west of Tallinn) as a freestyle stunt park, the focus on jumps and drifting. Scope in
  the project doc `claude/harku-stuntpark-skoop.md`: freestyle session + every jump its own record, real relief + earth ramps, 8-10 jumps
  incl. one mega jump, tape and a flagged gate on Harku tee, paddock, things to jump over, banked turns. No gymkhana there for now.
- The play area (scripts/area.json) was widened at the quarry: its west part and Harku tee beside it lay outside the border.
- The game's own ground already follows the quarry within about 0.5 m of the 1 m lidar (floor 17..20 m, rim 30..33 m; the faces are
  src/walls.js walls), so the park lays no new ground. `python3 scripts/stuntpark/plan.py <dtm folder> [check.png]` (sheets 63831,
  63833 of `dem_1m_geotiff`, downloaded when missing) writes src/stuntpark-data.json: the floor polygon from the lidar (< 22.5 m, the
  biggest piece), the jumps, rollers, berms, the way in, pillars, containers, the paddock as a raceway site and the map's way ids on the
  floor (dropped: `DROP_WAYS`). It prints the floor's spread under each jump; `bad` must be 0. Positions are E / N there, read off the lidar.
- src/stuntpark.js: everything is earth heaped on the floor. world.ground = max( ground, the highest thing there ); a line thing (kick,
  table, gap, roll, the ramp) has an axis ( u along from the toe, v to the left ) and a plane fitted to the ground under it at build time
  (`fit`); earth banks at 45 deg beside the lane. Kicker: y = H ( u / L )^p with p from the lip angle; gaps: the kicker, a gap, a landing
  with a 42 deg face, a deck and slopes; berms: a polyline, y = H ( v / w )^2 rising to `side`. The ramp down from the rim keeps the
  rim's height until the rim ends, then goes evenly down (fill only: it never cuts). Also hooked: surface (7, hard gravel, on the floor,
  the way in and every thing), plane (the wheels take their points against the ramps, not on a lip or crest), airUp (over a landing the
  car is eased parallel to it), closest / raycast (containers, the bus, wrecks, pillars, the gate's towers: one BVH).
- The floor is drawn as gravel: roads.js calls `world.patchClass( key, arr, e0, n0 )` on every chunk's class map, and `world.wantsClass`
  gives a chunk without a class map one (all lawn first); 250 m squares the map has no street chunk for at all get theirs in `fillClass`.
- The paddock (tents with the WRC cars, transporters, Harku / Estonian / team flags, boards, tyres, tape along the jump lines and the way
  in) is `raceway.plan( 'harku', DATA.site )`. raceway.js flags: code 'H' = Harku's flag.
- Modes: the floor is drift zone 'harku' (poi.js, `stunt: true`, `pad: 14`: the freestyle session starts only when the car stops in its
  pillar in front of the paddock, not anywhere on the floor; startDrift puts the car there exactly). In the zone a combo lives on through
  the air and every landed jump adds points to it ( 300 x airtime + 15 x metres + 60 x height ) x the multiplier with the tag HÜPE, or
  starts one (a drift right after the landing keeps it going); a crash loses it. The session's results and board are the drift ones
  (`zone.dz.harku`).
- Every jump's record: the take-off point (last ground contact) on a kicker's last 7 m (`kickerAt`) names the jump; the distance is from
  the lip along its axis (`distance`, 10 cm). Store `hp1`, boards `jump.harku.<id>` (worker SCORE_BOARDS 1..400 m), Sõida > Hüpped has the
  park and a row per jump (the go button puts the car 70 m before the toe), the HUD shows the live distance and the jump's record.
- Measured headless (rally car, keys flat out): k2 at 95 km/h 27.2 m, 1.15 s; the mega jump at 134 km/h 107 m, 3.4 s, 17.6 m over its lip,
  landed. The park is about 80 000 triangles in 31 meshes, shown within 2.3 km, built from 1.5 km.
- Second pass (9 Dec 2026, evening; Martin: jumps go 100 m and more, so no landing ramps; more jumps, also off the quarry's own heaps;
  the tape ran over Harku tee and the gate stood askew; a jump over the house). 13 jumps, every one onto the open floor with a long
  clear runout (plan.py checks it: `bad` must be 0): kickers 1.2..8 m (`what` + `ob`: containers, the bus, wrecks, the mega jump's
  container wall, set `ob` m past the lip), `maja` over the house on the floor (lip 22 m before it, ~110 km/h clears the roof), and
  `mound` jumps: a run-in up a heap (`ul` = toe to lip; stuntpark.js `moundProfile`: the heap filled to at most `g`, only climbing,
  crests rounded to 130 m, a lip of H over the crest). The mega jump's run-in is a drop-in off the big heap (`runin`, a Path no
  steeper than 22 %, never climbing, crests rounded): from a standing start 101 m. The way in (`path`: a polyline off Harku tee at a
  right angle, its height the ground's upper envelope no steeper than 11 %) and the gate across it (`gd`) are parallel to the road;
  nothing stands on the road. Distance lines run to 40..160 m by the jump's size, skipped over heaps, under the house and on other
  jumps. Measured (rally, keys flat out): maja 90 m, mega 101.7 m, m2 95.8 m.
- Test drive headless: put the car on a jump's run-up with `stuntpark.runUp( f, back )` and
  `game.goTo( x, z, yaw, true )`, hold KeyW, read `game.jump`, `game.hpBest`).

## Plates, brake / reversing lamps, wheels in the arches (9 Dec 2026)
- Martin: on many cars the wheels showed through the arches and the body, brake lamps and reversing lamps were in the wrong place.
- Check sheets: `node scripts/models/settle.mjs > settle.json` (each car settled on flat ground: centre of mass height, wheel lengths,
  wheel centres in the body frame), `npx vite --port 5199`, then `python3 scripts/icons/carcheck.py settle.json out [id ...]`:
  six views per car with the wheels where the suspension holds them. `OPT="{sheet:'lamps',grid:1}"`: straight rear views with
  the lamps off, the brake lamps on, the reversing lamps on, and the front, with a 10 cm grid in the body frame (the views must be
  exactly level: a 0.02 tilt moved the grid 4.5 cm on the bumpers). `OPT="{up:0.18}"`: wheels pushed 18 cm up (lowest ride
  height + a kerb), as the game clamps them. `MEASURE=1` writes arch distances.
- Wheels: the suspension lifts a wheel up to ~10 cm over a kerb and the ride height setting ("Väga madal") another 8 cm, while
  most models have 0..5 cm between the tyre and the arch at the hub. car.js `archRoom` (rays from the hub over the arch at the
  tyre's outer face, a quarter in and the middle; hits inside the tyre are calipers) gives `car.wheelTop[ i ]`, the highest the
  wheel's centre may be drawn (main.js clamps the pivot there); `car.lowRoom` caps how far the ride height comes down in the game
  (wheels stand ~0.265 up in the body frame at rest) and `car.showRoom` how far the shell drops over the wheels in the garage.
  Cached per car id (`ROOM`); parked cars (`still`) skip it.
- Lamps: `LAMPS` (brake: the red section only, never the amber indicator) and `REV` (the clear lens of the reversing lamp) are
  read off the lamp sheets for every car; the old rule (reversing lamp = inner end of the brake box) lit the boot lid or the
  bumper on most cars. 22B: brake upper red band, reversing lower inner; 850: the clear band between the red ones; E30, Sierra,
  930, E36, M5, 190E, Supra, Celica: the clear section / ring; R34 and F40 in the bumper.
- Plates: `PLATES` is [ y, z, x, tilt ] (`placePlate`); z and tilt come from carcheck.html `plates( id )` (rays at the plate's
  edges and corners: on the panel, never with a corner inside it). The 22B's rear plate is in the bumper recess, the 930's in
  the bumper recesses front and rear, the Evo's front pad moved in off the fog lamp. Run plates() again after moving a plate.

## Map sweep: robot drivers find what is broken (9 Dec 2026)
- Martin's "agent army" idea, stage 1: scripts find faults at no token cost, agents only fix them. scripts/sweep (README there):
  sweep.py runs probe.js in one headless page per 750 m tile (rendering off): every car road rolled at 0.5 m on world.ground()
  and the street hooks (step, seam, crest, dip, tilt, solid, narrow, low, water, hole, grass) plus 6 physics drops a tile
  (fell, flip, stuck, launch). report.mjs clusters and scores them. First full run (map 2026-12-05a, ~2.5 h on 2 cores):
  4 321 km of road, 4 640 drops; second run (probe fixed, harbour trench gone): 1 037 places worth fixing, 191 serious (the first
  run's 3 336 were mostly probe seams). The latest list is in scripts/sweep/latest.
- Fix by cause, not by place: one generator fix (prepare-extra, roads.js) clears hundreds of finds. After a fix, run the tiles
  again (`python3 scripts/sweep/sweep.py x,z ...`) and look at the place with view.py before pushing.
- Never edit src/ while a sweep runs on the vite dev server: the page reloads and every tile after that fails.
  `FORCE=1 python3 scripts/sweep/sweep.py x,z ...` is needed to run tiles again that already have a result.
- Deck ends over ramps (9 Dec 2026, night): a deck segment is filled as a capsule, so its round end (half the slab wide, flat at
  the end's height) and raised junction discs lay a flat deck level over the ramp that goes on from the deck; the car took the
  deck there (yRef > v - 1.5) and met a 0.2..0.3 m step on the ramp's slope (Pärnu mnt at Tallinn-Väike, 26 cm). roads.js marks
  such cells (`CAP`) and, once every way is in, clears them where a ground street lies within 0.6 m; the deck gap filler skips
  those cells too. Re-sweep of the 108 tiles with height finds: steps 441 -> 274, step places worth fixing 130 -> 59, serious
  191 -> 158. No jump was found under the Endla rail viaduct at Kristiine keskus (every lane, 60 / 100 km/h, real physics).

- Stage 2, what the eye sees (10 Dec 2026, Martin: crooked lines, pavements where there are none, bridges; the robots must find
  them too). Offline, no browser:
  - `OF=<10 cm sheets> python3 scripts/sweep/paint-photo.py [x0,z0,x1,z1]` (5 min, all 446 sheets: `scripts/paint/fetch-ortho.sh`,
    25 min, 11 GB): every planned line sampled every 0.5 m against a 1.6 m photo profile across it: on (paint within 0.15 m), off
    (paint 0.25..0.8 m beside: the line lies beside the real one), bare (clear sunlit asphalt, no paint; shadow counts as blind),
    blind. Shifting the photo by 0.5 m drops the match from 49 % to 9..27 %: the georeference is right. Writes per-line scores.
  - `python3 scripts/paint/photo-fix.py` (DRY=1 counts): drops lines the photo shows no paint for (70 % bare of what it sees,
    12 m at least: phantom centre lines on residential streets, lines in tram corridors, dashes run on past their end) and moves a
    line that lies steadily 0.25..0.8 m beside real paint onto it, eased in over 12 m from a chunk edge (a moved piece at a chunk
    edge made side steps) and never onto a raised pavement (the line would sit under the slab). First run: 338 lines gone,
    420 moved; paint on real paint 54.4 % -> 58.6 % of what the photo sees, phantom runs 583 -> 266. Run plan-paint, then
    fix-crossings, then paint-photo + photo-fix.
  - `python3 scripts/sweep/surface-check.py [box]` (40 s): paint geometry (zigzag, kink, side step at a chunk edge, off the
    carriageway, on a pavement, two lines on top of each other) and pavement over a carriageway. walk-on-road is mostly real
    junction islands that OSM ways cross (checked on the photo at Tulika / Endla): not a fix list on its own.
  - `python3 scripts/sweep/walk-photo.py` (after paint-photo): pavement triangles with confirmed road paint inside. Around
    Kristiine only 1: the pavements Martin sees in the wrong place are something else; ask him for a place.
  - `python3 scripts/sweep/bridge-check.py`: deck spans without piers (only stretches 3 m or more over the 5 m terrain, pier
    rows matched to the deck's segments within 15 m: a twin slab's rows stand off this way's line), free ends, kinks, steep
    decks. 10 Dec: 16 spans, 2 ends in the air; the ones looked at (Laagna overpass at 4000,-42, Pärnu mnt / Järvevana tee)
    were fine in the game: not a fix list yet. The paint geometry finds were small too (99 zigzag, 13 kink, 39 step places).
  - Tried and dropped: dropping every pavement triangle with two corners in a lane broke real junction islands into pieces.
  - Grey shards of paving under the asphalt (10 Dec 2026, Martin's pictures at the Kristiine start and Sõpruse pst): pavements,
    islands and footways lay on the shaped ground, the carriageway on its own heights, a few cm higher where the street is
    crowned or the ground dips. roads.js `topY`: raised pavements and base map footways / squares / islands within 2 m of a street
    are laid no lower than its highest raster cell; the raised pavements' slivers are split (to ~3 m) only where they would leave
    that surface by over 2.5 cm, the kerbs get a point every 3 m on bent edges; the in-lane drop of raised pavements is decided
    per joined piece by area (`dropT`), not per triangle (that left saw teeth). Street triangles +4 %, draw calls unchanged.
    Check: `python3 scripts/walls/probe.py "x,z" "$(sed 's/__X/x/;s/__Z/z/' scripts/sweep/paving-overlap.js)"` (points where
    asphalt lies over 2 cm above paving in a 120 m box; Kristiine start 101 -> 0). Left: where two carriageways meet at different
    heights (Sõpruse pst 42 / 44 points), a road data step, not the paving.
  - Paint inside junctions only where the photo shows it (10 Dec 2026, same pictures: lines run on into junctions at a slant):
    `FIX=1 python3 scripts/paint/paint-junction.py` (20 min): inside the map's junction boxes (`jb`, read as roads.js does:
    [ axes, ( yaw, a, b ) per axis, x, z, ... ]) and corner hulls (`jp`, first number the height) a stretch of line stays only
    where paint-photo's confirmed points lie within 4 m along it; dashes keep their phase, pieces are simplified to 1 cm.
    First run: 7 000 lines trimmed, 43 km of 1 135 km cut. Run paint-photo.py again first (it needs the packs' current line
    indices and writes .cache/sweep/paint-on.npy). `python3 scripts/sweep/paint-cross.py` counts lines crossing at a slant
    (2 on the whole map: the planner already prevents them).

## Tyre walls and the kart track's way in (9 Dec 2026)
- Martin: the point of a tyre wall is that you drive through it and the tyres fly apart. src/tyrescatter.js: every stack (raceway
  sites, Tabasalu) is a soft post (`stackPost`) with collision height `TYRE_H` 1.3 m (the body spheres sit 0.62 m up and
  vehicle.collide skips a post whose top is under them: at 0.6 m the car passed through as if nothing stood there). Under ~10 km/h
  it is a wall; faster the stack's instance is hidden and its 3 (or 5) tyres are thrown into one shared InstancedMesh (384 loose
  tyres, the oldest reused), fly, tumble, bounce on world.ground and settle lying flat for the session. Only moving tyres are
  stepped; nothing is uploaded on frames where none moves. The car loses 3.5 % of its speed per stack. world.fellTree passes
  the car's speed to `fell( dx, dz, speed )`. `node scripts/scatter-test.mjs` throws three stacks at 90 km/h on flat ground.
- tabasalu.js `buildTyres` leaves a gap where the two paddock aprons (PAVED[ 1 ], PAVED[ 2 ]) meet the track.

## Courier: homes and offices, stars, the bag (9 Dec 2026)
- Martin: food goes from a food place to a home, a block of flats or an office, never to another food place; the food cools
  about twice as fast; every jump, hit, hard stop, kerb and drift spoils it; each delivery is marked 1.0..5.0 stars, the courier
  rating is the average of the last 20 (store `courR`), the best rating from the 10th delivery on goes to the board `courier`
  (worker SCORE_BOARDS 1..5, local best `courBest`), XP x stars / 5. A cancelled order (60 s late) counts as 1 star.
- Customers: `python3 scripts/street/osm-load.py Tallinn.osm.gz osm.pkl`, then `python3 scripts/courier/build-addresses.py osm.pkl`
  -> public/courier-addr.json (addressed OSM buildings in the play area: houses, flats, offices; the delivery point is the nearest
  car road point; 1.7 MB, 0.6 MB gzipped, loaded when the first order is offered). Picked 45 % homes, 35 % flats, 20 % offices.
- src/courier.js: menus per chain (the bag), 100 lines of what happens in it (tied to the knock and to a food in the bag), the
  star losses per knock (`LOSS`), the cold (`COLD`, `HOT`, `LATE_S`). career.js `courierStep` detects the knocks: landing after
  0.35 s in the air, `vehicle.impact` rising (not 'ground'), speed lost faster than 8.5 m/s2 over 0.4 s, a vertical kick over
  1.1 m/s on the wheels, a slide over 0.38 rad held 0.7 s; each kind has its cool-down. Thresholds were set without playing.
- Music: a drive no longer starts a new song (startGame); the menu's song plays on.

## Ghosts: race other players (multiplayer stage 1, 10 Dec 2026)
- Plan and Martin's decisions: project doc `claude/multiplayer-skoop.md` (stage 2 is the live city on a Durable Object).
- One ghost at a time (Martin). modes.js `rivalMode`: 'rival' (default since `rivalv` 1: the player just above you), 'top', 'own',
  'off'; `ghostPick` { track, u } races one player picked off the event's board (rows of players with a ghost are buttons,
  "sõida tema vastu") or from a challenge link `/?ghost=<board>~<user>` (main.js `openDare`, `shareDare`, button #in-dare).
- The ghost wears the car and the colour the time was driven in (ghosts.paint, migration 0008; main.js `makeGhostCar( id, paint )`
  finds the paint materials by giving them a colour nothing else has). A name tag sprite rides over it (`ghostTag`).
- Live gap (`ghostGap`): the time the ghost passed the recorded point nearest the car against the run's clock; shown in the HUD
  line (+ behind, orange; − ahead, green) and at every gate while racing someone else.
- New bests need their recording (Martin): POST /api/times takes `data` (the run's base64 Float32 recording) and `paint`; a time
  that would be the player's new best on a lap or sprint board is refused without a recording that passes `ghostOk` (length
  against the time, no jumps over 90 m or more than five over 12 m, average speed under 95 m/s); the ghost is kept with it.
  Street records and daily boards need none. /api/sync answers `need` (new bests without a recording) and the game sends them
  again with the ghost stored on the device. POST /api/ghost is a no-op left for old pages. Times already on the boards stay.
- GET /api/ghost?track=[&u=name|&rival=1] and GET /api/ghosts?track= (names). A local test of the worker: node:sqlite as D1
  (session `tokens.hash` = sha256 hex of the token) and a Map as R2.

## Robot 4 in the game: /?robot (11 Dec 2026)
- Martin: the cloud run of robot 4 (scripts/photo) had to fetch the map, a token and a browser every time and cost tokens; the
  finding now runs in a tab on his PC: `tallinn.racing/?robot`, signed in as a user named in `ROBOT_USERS` (wrangler.jsonc vars).
  src/robot.js (dynamic import, only with ?robot; telemetry off) = fetch + render + compare of scripts/photo in the page; keep the
  two in step. Worker: /api/robot/state, mly, img, shot, target; the Mapillary token is the worker secret `MAPILLARY_TOKEN`,
  never in the game. Results in D1 (robot_shots with the side by side JPEG in `pic`, robot_targets, robot_verdicts).
- The review reads D1 through the Cloudflare connector (queries in scripts/photo/README.md) and writes verdicts there;
  targets come from public/robot/targets.json (targets.py, rerun after a map rebuild or sweep).

## Frame rate after the visual target (11 Dec 2026)
- Martin: after steps A..C, 45 FPS flat out on the highway (Sõpruse pst), never under 60 is the rule. Telemetry (his session
  11:49): GPU median 6.4..8.1 ms at r1.00, pacer 60, average 52, p99 33 ms: not the GPU, the frames that overran were CPU/loading.
- idle.js resolved every waiting `nextIdle()` promise in one go (resolving takes no time, so the deadline check never
  stopped it) and all their continuations (shop signs, raceway pieces, mall blocks, shop fronts, facade strips) ran in the
  microtasks after the task, past the deadline into the next frame. Now one promise a task, the next task checks the clock;
  the rAF fallback waits 300 ms. Do not batch-resolve again.
- Wheel tracks (`wearAlong`): sampled every 8 m with one height read a sample (it was 3 m and two reads per edge: chunk build
  +15 %), and hidden beyond the first ring like rails and manhole covers (transparent, one sorted draw call a chunk).
- Ground shader: the blade and dry-patch fetches only for lawn / meadow (`textureGrad` with the derivatives taken before the
  branch); they ran for every ground pixel, twice where classes meet.
- The fps event's b now ends with ` t<tier> j<median frame JS ms> <3 biggest stages with avg ms> i<idle loading ms a drawn
  frame> o<idle tasks that ran past the next frame>`. Read it first when the frame rate drops: stage names as in `stage()`.
- Second pass the same day (Martin, Porsche on Vanalinna ring, under 40): his fps event said j19.2 ms frame JS, of which
  `stream` 11.6 and `render` 6.9, GPU 7 ms. The loading had fallen into the frame and stayed there: `starved()` (no 2 ms of idle
  for 250 ms) gave it a full slice in the frame, which pushed the frame past its slot, which left no idle time. And the world's
  job pump runs on every screen refresh, so on a 240 Hz screen drawing every 4th it took its slice four times a frame. Now the
  in-frame slice comes only out of the room left in the slot (`room`: slot x 0.8 minus the last drawn frame's JS, at least
  0.4 ms), the pump spends one allowance a drawn frame (`world.frameAllow`), and the ground re-shaping (`sinkStep`) also runs
  between frames. Headless at Vanalinna ring: stream 2.9 -> 1.2 ms a frame, frame JS p50 17.3 -> 14.5 (software renderer).
- Stages are finer now: `reveal` (tickReveal, shadow tags), `stream` (world / roads loading and animate), `scenery` (the
  update() of fuel, malls, raceway, shop signs ... ), `knock`. Their averages go out in their own event `fpsx` once a minute
  (a = 'j<frame JS p50> i<idle ms> o<late idle tasks>', b = five biggest stages, 3-letter names): the fps event's b is cut at
  60 characters. `window.__spent` is the live tally (test tools).
- Streets missing ahead (11 Dec 2026, evening, Martin's phone at 215 km/h on Mustamäe tee by Kullo: grey ground, no streets):
  the `room` rule above left a phone at its limit ~0.2 ms of loading a frame. roads.js `missing( x, z, vx, vz )` = 2 when the
  street chunk under the car (or 70 m round it, or 1 s ahead) is not built, 1 when one 2..3 s ahead is not; main.js then gives
  the loading `share x miss` in the frame whatever the frame costs (a chunk missing 20 s stops counting). roads.js `work` builds
  the nearest waiting chunk first (the queue was in terrain-arrival order). Keep both: a dropped frame beats driving on grey.
- Promises and workers take turns between frames (11 Dec 2026, evening, same report on the desktop: fpsx `i0.5`): idle.js served a
  waiting `nextIdle()` promise first and ran the workers (street builder, world jobs) only when none waited; every facade photo
  strip awaits nextIdle, so at speed one always waited and the streets got ~0.5 ms a frame. Now one promise, then the workers,
  task by task (`turn`). Never let promises block the workers again.
- Measuring trap: with `__game.loadBudget = 400` the road builder's `tick()` never yields, so per-step times are meaningless;
  compare whole chunk times. The desktop app pane's timer queries read ~33 ms for any scene (shared / throttled GPU): use them
  only for differences, and better not at all.

## Controls, nitro, clutch, wheelspin, camera lean (11 Dec 2026)
- From a player's feedback via Martin (scope: project doc `claude/juhtimine-kaamera-tagasiside-skoop.md`). Martin decided: nitro
  everywhere (races included, leaderboards untouched), LB is nitro, the old camera lean (out of the turn) is removed.
- Button map: src/controls.js `ACTIONS` (id, label, two keys, one pad button, `hold`). Kept as a diff from the defaults in store
  `ctl`, the cookie `trctl` (1 year) and the account (prefs field `ctl`, main.js prefsNow / prefsSync; the worker's prefs limit is
  4 000 chars). readInput reads held actions with `CTL.keyHeld` / `CTL.padValue`; presses go through `keyAction( id )` from the
  keydown handler and pollPad (`CTL.padPressed`). Menus keep their fixed keys (arrows / WASD, Enter, Esc, Q / E), Esc always
  pauses, Enter / D-pad down take the career's offer, the left stick steers and the right stick looks: not rebindable
  (`RESERVED`, `PAD_RESERVED`, `FIXED`). A new driving action: add it to ACTIONS and read it in readInput or keyAction.
- Default pad (Xbox names, Martin's layout of 11 Dec 2026): A handbrake, B wheelspin, X gear down, Y gear up, LB nitro, RB camera,
  R3 clutch, D-pad up back on the road (was LB), D-pad left / right songs, Back map, Start pause; L3, the horn and music
  play / pause have no pad button by default. Keys: Shift nitro, Z wheelspin, X clutch.
- The controls page: src/ctlui.js, mounted in Seaded > Juhtimine (#ctlpage) and the pause menu's "Nupud" (#pctlpage, pauseView
  'ctl'); F1 opens the one that fits (`openControls`). A cell waits for a key or pad button (Esc cancels, Backspace clears,
  8 s timeout); a key another action had is swapped. While a pad cell waits, pollPad hands the pad to `ctlUI.pad( gp )` and nothing
  else reads it. #ctlhint shows nitro / wheelspin / clutch / F1 on the first three drives.
- Controller page (11 Dec 2026, evening; Martin: "a millimetre of trigger is already full throttle", wanted a Kontroller menu with
  pad sensitivity and wheel + pedal support). Seaded > Kontroller (was Juhtimine) and the pause menu's "Kontroller" mount
  src/ctlui.js with three pages: Nupud (as above), Pult, Rool ja pedaalid.
  - The full-throttle bug: `padValue` took max( value, pressed ? 1 : 0 ) and an analog trigger reports `pressed` from ~12 %
    travel. `btnValue` uses the value; `pressed` only counts on a button with no value. Never go back to max( value, pressed ).
  - Pult: `TUNE0` in controls.js (dead zone, full point, curve for gas / brake trigger, the stick's dead zone, full point and
    cubic share, rumble strength; presets Tundlik / Vaikimisi / Tuim), `padGas`, `padBrake`, `padSteer` are what readInput uses.
    Kept in the button diff as `_t` (cookie + account). Live meters on the page: grey = what the trigger reads, yellow = what the
    car gets. car.js `rumble` multiplies by `tuneOf( 'rum' )`.
  - Wheel and pedals: the Gamepad API shows them as non-standard devices. The page's calibration wizard (centre, full left,
    full right, gas, brake, clutch and handbrake optional) stores each axis as ( device id, axis, measured ends ) in store `wheel`
    (this device only, not the account). Pedals are found by the widest range over the step and recorded at rest, so an axis
    that reads 0 until first touched (Logitech on Chrome) still calibrates. `wheelRead()` each frame: steering = wheel angle
    against the in-game lock (`deg` as set in the wheel's driver, `lock` default 540), pedal curves, wheel buttons bound per
    action (`btn`, held + fresh presses). readInput sets `ctl.wheel`; drive.js skips the stick's high-speed softening
    (`hsExpo`) for a wheel. `pickPad()` never takes a wheel device as the pad (pollPad, the menus). No force feedback: browsers
    do not pass it to wheels (WebHID would be per-brand work). Not done: H-pattern shifter (bind paddles to gear up / down).
- drive.js: `inp.spin` (wheelspin): traction control and the soft wheelspin limit let go (`tcT` = 1), `v.spinFree`. `inp.clutch`:
  the clutch is out while held, the engine revs free; let go above 4 000 rpm it engages in 0.06 s (the kick). Automatic / sequential at
  a standstill: brake + throttle = the launch (clutch out, revs up), letting the brake go drops it. Neutral was already gear 0
  in the manual box. `inp.nitro` 0..1: engine torque x ( 1 + NOS_TQ 0.45 ). `node scripts/controls-test.mjs` (in npm test).
- Nitro in main.js (`NOS`, `nitroStep`): a tank of ~3.2 s, only with the throttle over 0.3 and not in reverse; fills slowly with
  time, faster in a drift and in the air; starts full. Blue flame out of every tailpipe (car.js `nitro( k )`), the bov air-release
  take plus a filtered hiss (`audio.nitro`), +7 deg of view and a bit more edge streak. Tacho: blue arc along the dial's bottom /
  a bar under the rev segments; `hudFlags()` shows P, SIDUR and TC OFF. Touch: an N₂O button over the gas pedal. `nitroOff()` on
  pause, menu and map.
- Camera: the chase camera now rolls with the body, so the picture tips into the turn (~1.3 deg at 1 g, side force smoothed),
  Seaded > Kaamera kallutus (`S.tilt`, store `tilt`: Kurvi sisse / Väljas); it no longer depends on the speed effects. New view
  "Lähedal" (CAMS index 5, `near`: 5.9 m back, 1.85 m up, FOV 60); the camera button walks `CAM_ORDER` (Droon, Kaugel, Taga,
  Lähedal, Kapott, Stange) and the view is remembered (store `camv`).

## Secret cars: the Batmobile (11 Dec 2026)
- Martin: add the 1989 Batmobile, "only secret, hidden on the map", standing under its armour as in the film; driving up to it
  the armour goes and the player jumps in. The model is WBUCAROLOPEZ's "Michael Keaton/1989/Batmobile" (CC BY, a print model: one
  black material, 1.2 M triangles, real metres; raw/tr-batmobile89k.glb from his Downloads). The first one (mderksen) Martin
  called ugly; the one he wanted with the armour (DroneB "Batmobile 1989 Print") is a paid store model, not downloadable.
- `python3 scripts/models/batmobile-prep.py raw/tr-batmobile89k.glb raw/tr-batmobile89k-prep.glb` splits it into the body
  ('paint') and the four tyre shells ('tyre', found by size at the hubs); build-cars.mjs `batmobile` (wheelVol on 'tyre', `rot`
  nose to +Z, `renormal`). Wheelbase 3.885 m, 6.45 m long, tyres 0.43 m. The panels stay a little faceted: that is the source.
- Spec: Chevy 350 small-block, three-speed automatic, 1 800 kg, grip 0.95; engine voice `batmobile` (v8chrysler layout: GM's
  1-8-4-3-6-5-7-2 with odd cylinders left is the same pattern); the recorded fallback borrows the 'Cuda's loops (`like` in
  cars.json / masters/engines.json, copied into public/audio/audio.json by hand: pack.py does the same).
- drive-test: the handbrake-turn slide bar comes down with the wheelbase beyond 2.9 m, the rest height check allows bigger
  wheels (r over 0.36); flip-test starts the nose-down case clear of the ground for long cars.
- src/secret.js `Secrets`: SPOTS (id, x, z, y, yaw, armour). The Batmobile stands in the back of Mustika's underground car park
  (x -3243, z 2947, the floor from malls-data.json), nose to the ramp, between two column rows. No pillar, no map mark, no hint.
  Within 160 m and 9 m of its level it is put up as a still car, under the armour (`buildArmour`: 9 rows of faceted plates
  over it, each row two halves, plus a nose wedge and a tail plate; built in code, no model) until found. Within 8.5 m on its
  level, outside a race: the armour opens (`openArmour`, 1.9 s: halves swing out about their feet row by row from the nose,
  then sink into the floor; air hiss + two metal clangs), then `onFind`: store `secret1`, POST /api/found `more.secret`
  (kind 'secret', index in SPOTS), event `secret`, and main.js swaps the player's car for the Batmobile where it stood
  (`selectCar` + `vehicle.place( x, z, yaw, yRef )`; no unlock notice). Once found it stands there without armour.
  badges.js `SECRET_CARS` / `isHidden`: until found the car is not open and not in the garage grid or its count.
- vehicle.place takes a `yRef` now; selectCar keeps the car on its level (it used to put a car in an underground car park or
  on a deck onto the street above when the car was changed there).
- `__game.secrets` for tests (update( dt, x, y, z, driving, free ) by hand finds it).

## Cockpit view (11 Dec 2026)
- Martin: a camera at the driver's eyes, the car's own steering wheel turning (as many turns lock to lock as the real car), the
  driver's hands on it, gear changes with the hand, feet on the pedals, live dials, the HUD stays, sound from inside, no mirrors
  for now, not on phones. Scope: project doc `claude/salongivaade-skoop.md`. CAMS index 6 'Salong' (`cockpit: true`), after
  Kapott in CAM_ORDER (left out on touch). Seaded / pause: 'Salongi vaateväli' (`S.cfov`, store `cfov`, default 62 deg vertical).
- src/cockpit-data.json (`python3 scripts/cockpit/build-data.py`, after `node scripts/cockpit/dump.mjs public/models/<id>.glb
  .cache/cockpit/dump/<id>.json` for each car): per car the wheel's centre `c`, axis `n` (towards the driver), rim radius `R`,
  the slab along the axis its parts lie in, lock-to-lock `turns`, `own` (false: the model has no wheel, ours is drawn: Celica,
  Quattro). Found by shape (scripts/cockpit/rimcomp.py: a welded piece of the cabin that is a flat ring 30..44 cm across, circle
  fitted to its outer vertices); HAND entries where that misses (r34) or picks the engine (gryaris). Run it again after a car
  model is rebuilt, and add every new car (TURNS) or it gets no cockpit view (the camera falls back to the bonnet view).
- car.js `carModel` calls cockpit.js `splitWheel` once per model, before anything builds a bounds tree on it: the triangles wholly
  inside the wheel's cylinder get their own index (shared attributes); `buildCar` hangs them on `car.steer.pivot` (in the plates
  list, so the garage drop takes it along). main.js `updateCockpit` turns it every frame in every view: front wheel angle / lock.
- The eye: wheel centre + 0.31 up, 0.56 back (`EYE` corrections per car). The camera rides the shell (bodymotion), the head turns
  into the corner by itself (`cp.look`: steer angle and yaw rate, up to 0.35 rad) plus the right stick / mouse (orbit). near 0.06
  in this view only.
- The driver: Sketchfab "Race Car Driver - Low Poly" (tomkart), Martin's Downloads tr-driver.glb ->
  `node scripts/cockpit/build-driver.mjs <raw> public/models/driver.glb` (pieces baked to metres, grouped by segment, joints in
  the extras, webp 512). It is an A-pose figure of separate pieces: cockpit.js `Driver` skins it onto 15 bones (the sleeve is one
  piece from shoulder to cuff and bends at 53 %), poses it every frame: torso reclined 17 deg with the eye on the car's eye
  point, two-bone reach for arms (hands at a quarter to three, following the wheel 1 rad either way, then the rim slides through
  them) and legs (feet on the pedals, pressing with throttle / brake, the left one on the clutch while shifting). A gear change
  sends the hand nearer the middle to the lever (`knob` estimate: 0.34 m towards the middle, 0.3 down, 0.16 back from the wheel)
  for 0.4 s; the model's own lever does not move. Head and HANS hidden in this view; nothing casts into the kept shadow map.
- Dials: `Gauges` draws a rev counter and speedometer (canvas, 30 Hz, only when a value changed) on a plane laid on the dash
  where a ray from the eye past the top of the wheel hits it.
- Sound: audio.setCabin (a low-pass at 2.4 kHz and 0.82 on the car bus, the ambience at 1.4 kHz) and audio.clunk at each gear change.
- Pictures without the game: `npx vite --port 5199`, `python3 scripts/cockpit/pose.py id,id /tmp/p_ '{"views":[{"a":0},{"a":1.2},{"a":0,"shift":1},{"side":1}]}'`
  (eye view straight / turned / shifting, side cut-away). Gotcha: THREE.Raycaster keeps the vectors it is given; pass clones.

## Map faults marked by hand (11 Dec 2026)
- Martin: while driving he marks broken spots himself, as input for fixing the map. Only accounts on the worker's
  `ROBOT_USERS` list (same as robot 4) see any of it: GET /api/dev/me says so (main.js `devCheck`, run from refreshAccount).
- In the game: key B (action `bug`, `dev: true` in controls.js: hidden on the controls page for everyone else; no pad button
  by default, bindable) or the pause menu's "Märgi kaardiviga" (#p-dev). `devOpen` renders a frame, keeps a 1280 px JPEG, the
  car (x, y, z, yaw) and the camera, pauses and shows the pause page #pv-dev: kind, severity 1..3, note (Ctrl+Enter saves).
- Worker: POST /api/dev/mark (picture to R2 `devmarks/<id>.jpg`), GET /api/dev/marks, POST /api/dev/state, GET /api/dev/pic.
  D1 table `devmarks` (migrations/0010, also made on first use). States: uus -> parandamisel -> parandatud -> kontrollitud, or vale.
- The list: https://tallinn.racing/map/dev/ (map/dev/index.html + src/devmap.js, a second Vite input; no three.js): the
  marks on the Maa-amet photo map, filters, screenshot, state buttons, marks placed on the map (src 'kaart'), "Sõida sinna" =
  `/?goto=x,z,yaw` (main.js: the car starts there once the drive begins). `?id=<mark>` opens one.
- Working through them: read new rows with the Cloudflare D1 connector (`select * from devmarks where state = 'uus' order
  by sev desc, at`), the picture through R2 or the page; set `parandamisel` while fixing and `parandatud` once live, Martin sets
  `kontrollitud`.
