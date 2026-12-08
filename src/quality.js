// Adaptive graphics: five quality tiers and a governor that keeps the game at 60 frames a second on whatever it runs on.
//
// Measured on Martin's laptop (Intel UHD 630, Dec 2026): the full look ran at 16 FPS, and it was not the pixels:
// at 819 x 614 a frame still took 58..71 ms. The time went into triangles (2.5 M a frame with the shadow pass:
// picket fences 0.8 M, far tree crowns 0.5 M, the shadow pass 0.9 M) and only then into pixels. So a tier is a
// whole set of things (shadows, geometry detail, draw distances, the look pass, the pixel budget), and the
// resolution scaler in main.js only works inside the tier's own range.
//
// The governor (frame( dt ) once a frame while driving) judges the median frame of 1.5 s windows, like the scaler:
//   - down: the resolution is already at the tier's floor and the typical frame is still under 54 FPS for two
//     windows (or under 36 for two, at any resolution): one tier down.
//   - up: a screen held at 60 by v-sync shows no headroom, so the upper tier is tried: after 30 steady seconds at
//     the tier's full resolution (12 s when the screen runs well over 60), outside races. If it cannot hold 60 the
//     game steps back and keeps that as this device's ceiling for a week (stored), so the try is not repeated.
//     Phones never try above Kerge by themselves (the look pass is the costliest thing a phone can be asked for).
//   - at the lowest tier and still under 42: lock to an even 30 (an even 30 reads smoother than 35..45 swinging).
// The tier a device settles on is stored and is where it starts next time.

export const TIERS = [
	// 0 Mini: integrated graphics that cannot do more. No shadow pass, plain fences and tree blobs, near fog.
	{ id: 0, cards: [ 128, 192 ], shade: 0.5, name: 'Mini', ao: 0.46, smoke: 60, lite: true, aa: false, px: 0.9e6, prMax: 1, prMin: 0.5, shadow: 0, shadowExt: 0, world: 2, roads: 1, fog: [ 170, 560 ], fence: 0, propRing: 1, crown: 0, foliage: [ 0, 0 ], parked: true, cityCars: 0, facR: 0, facTex: 512, msaa: 0 },
	// 1 Madal: a small shadow map for the car and the houses beside the street
	{ id: 1, cards: [ 128, 192 ], shade: 0.5, name: 'Madal', ao: 0.44, smoke: 100, lite: true, aa: false, px: 1.4e6, prMax: 1.25, prMin: 0.6, shadow: 1024, shadowExt: 38, world: 2, roads: 1, fog: [ 240, 700 ], fence: 0, propRing: 1, crown: 0, foliage: [ 60, 70 ], parked: true, cityCars: 1, facR: 120, facTex: 512, msaa: 0 },
	// 2 Kerge: the phone path as it was (no look pass, no instanced shadow casters)
	{ id: 2, cards: [ 128, 192 ], shade: 0.5, name: 'Kerge', ao: 0.42, smoke: 140, lite: true, aa: true, px: 2.2e6, prMax: 1.5, prMin: 0.8, shadow: 1024, shadowExt: 55, world: 2, roads: 1, fog: [ 300, 850 ], fence: 1, propRing: 9, crown: 1, foliage: [ 80, 260 ], parked: true, cityCars: 2, facR: 170, facTex: 512, msaa: 0 },
	// 3 Kõrge: the full look with 2x MSAA and a little less of everything far away
	{ id: 3, cards: [ 192, 288 ], shade: 0.5, name: 'Kõrge', ao: 0.38, smoke: 240, lite: false, aa: true, px: 5.0e6, prMax: 1.75, prMin: 0.8, shadow: 2048, shadowExt: 70, world: 3, roads: 2, fog: [ 420, 1150 ], fence: 1, propRing: 9, crown: 1, foliage: [ 110, 420 ], parked: false, cityCars: 4, facR: 300, facTex: 2048, msaa: 2 },
	// 4 Täis: everything, as the desktop game was before the tiers
	{ id: 4, cards: [ 192, 288 ], shade: 0.5, name: 'Täis', ao: 0.38, smoke: 320, lite: false, aa: true, px: 8.3e6, prMax: 1.75, prMin: 0.8, shadow: 2048, shadowExt: 85, world: 3, roads: 2, fog: [ 450, 1250 ], fence: 1, propRing: 9, crown: 1, foliage: [ 130, 650 ], parked: false, cityCars: 5, facR: 400, facTex: 4096, msaa: 4 },
];
// px (8 Dec 2026): the pixel budget is a ceiling now; where the GPU's clock can be read (pacing.js GpuTimer) the resolution
// follows the GPU's time, so the upper tiers may go up to a 5120 x 1440 screen's own resolution (7.4 M) when there is room.
// Täis draws the far deciduous crowns as the 60-triangle low crown beyond the first ring (crown 1, as Kõrge): 0.4 M
// triangles less, the same silhouette.
// fence: 0 = every fence panel plain, 1 = pickets within one chunk of the car, plain beyond
// crown: 0 = every far tree a plain blob, 1 = three-lump crowns within one chunk, 2 = everywhere
// ao: darkness of the band where walls meet the ground (world.js aoSkirt; stronger where there are no shadows), 0 = off
// smoke: how many tyre smoke puffs may be alive (smoke.js; fewer are drawn bigger)
// propRing: street furniture is drawn in chunks at most this many chunks away
// foliage: [ radius m, most trees ] of the detailed tree models near the car
// cards: pixels of one tree picture in the far trees' atlas (treecards.js: 9 pictures x 10 species), shade: darkness of the
//   leaf shadow under a tree that is not in the shadow map (0 = none)

export const TIER_NAMES = TIERS.map( t => t.name );

// the graphics chip's own name (Chrome, Edge, Firefox give it; Safari says only "Apple GPU")
export function gpuName() {

	try {

		const gl = document.createElement( 'canvas' ).getContext( 'webgl2' ) || document.createElement( 'canvas' ).getContext( 'webgl' );
		if ( ! gl ) return '';
		const e = gl.getExtension( 'WEBGL_debug_renderer_info' );
		const r = String( ( e && gl.getParameter( e.UNMASKED_RENDERER_WEBGL ) ) || gl.getParameter( gl.RENDERER ) || '' );
		const lose = gl.getExtension( 'WEBGL_lose_context' ); if ( lose ) lose.loseContext();
		return r;

	} catch { return ''; }

}

// A first guess from the chip's name; the governor corrects it within seconds either way.
export function guessTier( gpu, isTouch ) {

	const r = gpu.toLowerCase();
	if ( /swiftshader|llvmpipe|softpipe|software|basic render/.test( r ) ) return 0;
	if ( isTouch ) {

		if ( /apple/.test( r ) ) return 2;
		if ( /adreno[^0-9]*[78]\d\d|immortalis|mali-g7[1-9]\d?|mali-g[6-9]1[05]|xclipse/.test( r ) ) return 2;
		if ( /adreno[^0-9]*[3-5]\d\d|mali-[t4]|mali-g[35]\d\b|powervr/.test( r ) ) return 1;
		return 2;

	}

	if ( /rtx|radeon rx|radeon pro|geforce gtx (9[5-9]0|10[5-9]0|16[5-9]0)|quadro (rtx|p[2-9]|t[12])|arc\(tm\) a[3-9]|arc a[3-9]|apple m\d/.test( r ) ) return 4;
	if ( /apple/.test( r ) ) return 3;
	if ( /iris\(r\) xe|iris xe|radeon\(tm\) (6|7|8)\d\dm|radeon (6|7|8)\d\dm/.test( r ) ) return 2;
	if ( /intel/.test( r ) ) return 1; // HD / UHD Graphics, older Iris
	if ( /radeon\(tm\) graphics|radeon graphics|vega|geforce (mx|gt)\b|geforce \d{3}m/.test( r ) ) return 2;
	return 3;

}

export class Governor {

	// o: { get(): tier, set( tier, why ), pr(): { pr, min, max }, auto(): bool, calm(): bool (no race running),
	//      top: highest tier this kind of device may reach by itself, floor: lowest it may fall to by itself,
	//      store: { get, set }, onCap( fps ) }
	constructor( o ) {

		this.o = o;
		this.dts = []; this.t = 0;
		this.lowN = 0; this.steady = 0; this.hold = 5; this.capN = 0;
		this.cap = 0; // 30 when even the lowest tier cannot hold 60
		// the highest tier worth trying: one that failed its try lowers it for a week (a laptop on battery today
		// may be on mains tomorrow)
		const c = o.store.get( 'gfxceil', null );
		this.ceil = c && Date.now() - c.t < 7 * 864e5 ? Math.min( o.top, c.c ) : o.top;
		this.trial = null; // { from, t, bad } while an upper tier is on trial

	}

	// a tier was just applied (by hand or by the governor): let shaders compile and the scaler settle before judging
	settle( s = 5 ) { this.hold = s; this.dts.length = 0; this.t = 0; this.lowN = 0; this.steady = 0; }

	fail() {

		const to = this.trial.from;
		this.ceil = to; this.o.store.set( 'gfxceil', { c: to, t: Date.now() } );
		this.trial = null;
		this.o.set( to, 'back' ); this.settle();

	}

	frame( dt, playing ) {

		if ( ! playing || ! this.o.auto() ) { this.dts.length = 0; this.t = 0; return; }
		if ( this.hold > 0 ) { this.hold -= dt; return; }
		this.t += dt; this.dts.push( dt );
		if ( this.t < 1.5 ) return;
		this.dts.sort( ( a, b ) => a - b );
		const f = 1 / this.dts[ this.dts.length >> 1 ], win = this.t;
		this.dts.length = 0; this.t = 0;
		const tier = this.o.get(), p = this.o.pr();
		const atFloor = p.pr <= p.min + 0.011 || p.cpu, atTop = p.pr >= p.max - 0.011 || p.cpu;

		// an upper tier on trial: it has to hold 60 for 9 s, else back
		if ( this.trial ) {

			this.trial.t += win;
			if ( f < 54 ) { if ( ++ this.trial.bad >= 2 ) this.fail(); return; }
			if ( this.trial.t > 9 && f >= 57 ) this.trial = null; // it holds: this is the tier now
			return;

		}

		// down: far too slow at any resolution, or too slow with the resolution already at the tier's floor
		if ( f < 36 || ( f < 54 && atFloor ) ) this.lowN ++; else this.lowN = 0;
		// two windows in a row either way (7 Dec 2026): one window under 36 used to be enough, and one window is what a
		// loading hitch after a trip across the map looks like; a chip that really cannot do the tier fails the next one too
		if ( this.lowN >= 2 ) {

			this.lowN = 0; this.steady = 0;
			// a tier that just proved too heavy is not tried again from below: it is this device's ceiling for the week
			// (without this a laptop stepped Madal -> Mini, held 60 for 30 s, tried Madal again and fell to 40)
			// never by itself more than one tier under what the chip's name stands for (o.floor): a real graphics card that
			// is slow somewhere is slow because of what stands there (48 full cars at Ülemiste), not because of its tier, and
			// the step from Kõrge down to Kerge compiles some 60 shader programs in one frame
			if ( tier > 0 && tier <= ( this.o.floor || 0 ) ) return;
			if ( tier > 0 ) { this.ceil = tier - 1; this.o.store.set( 'gfxceil', { c: this.ceil, t: Date.now() } ); this.o.set( tier - 1, 'down' ); this.settle(); return; }
			// the lowest tier at its lowest resolution and still far from 60: an even 30
			if ( atFloor && f < 42 && ! this.cap && ++ this.capN >= 3 ) { this.cap = 30; if ( this.o.onCap ) this.o.onCap( 30 ); }
			return;

		}

		// up: steady at the tier's full resolution; sooner when the screen shows room to spare (well over 60)
		if ( this.cap || tier >= this.ceil || ! this.o.calm() ) { this.steady = 0; return; }
		if ( f >= 57 && atTop ) this.steady += win; else this.steady = 0;
		if ( this.steady >= ( f > 72 ? 12 : 30 ) ) {

			this.steady = 0;
			this.trial = { from: tier, t: 0, bad: 0 };
			this.o.set( tier + 1, 'up' ); this.settle( 4 );

		}

	}

}
