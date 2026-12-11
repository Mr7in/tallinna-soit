import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { World, toWorld } from './world.js';
import { Vehicle, CAR_SPECS, IDLE, ASSIST_PRESETS, DEFAULT_AID, presetOf } from './vehicle.js';
import { loadJolt, JoltSim } from './jolt-vehicle.js';
import { voiceFor } from './engine-voices.js';
import { buildCar, rumble, rumbleStop, carModelsReady, carColors, carFixed, carModel, hasCarModel } from './car.js';
import { UNLOCKS, XP_UNLOCKS, levelFor, needFor, isOpen, nextUnlock, DISTRICTS, setNewPlayer, isNewPlayer, setSecretCheck, isHidden, SECRET_CARS } from './badges.js';
import { Secrets } from './secret.js';
import { Ledger, levelFrac, xpFor, titleOf, titleAt, MAX_LEVEL } from './xp.js';
import './menu.css';
import './ui.css';
import './ui-v2.css';
import { initHub } from './hub.js';
import { avatarSVG, avatarOf } from './avatar.js';
import { toLest } from './lest.js';
import { Roads } from './roads.js';
import { Facades } from './facades.js';
import { Skids } from './skids.js';
import { Smoke } from './smoke.js';
import { ShopSigns } from './shopsigns.js';
import { Ads } from './ads.js';
import { TileMap, worldToEN, enToWorld, tileGen, warmOverview } from './map.js';
import { StreetFinder } from './streetfinder.js';
import { areaAt, wallGeometry } from './area.js';
import { Game, fmtTime, DRIFT_SECS } from './modes.js';
import { t, getLang, setLang, localize } from './i18n.js';
import { account } from './account.js';
import { Airport, gymkhanaTracks } from './airport.js';
import { Structures } from './structures.js';
import { Fuel } from './fuel.js';
import { Malls } from './malls.js';
import { Signs } from './signs.js';
import { Harbour } from './harbour.js';
import { Vanasadam, sadamTracks } from './vanasadam.js';
import { CarMeet, isMeetLot } from './carmeet.js';
import { CityCars } from './citycars.js';
import { STATIONS, CHAIN_TOTAL, nearestStation } from './fuel-stations.js';
import { Tabasalu } from './tabasalu.js';
import { Lauluvaljak, clearAt as songGroundsClear, asphaltAt as songGroundsAsphalt } from './lauluvaljak.js';
import { Vabaduse, clearAt as freedomClear, ownAt as freedomOwn } from './vabaduse.js';
import { SkiJump, clearAt as skiClear, ownAt as skiOwn } from './skijump.js';
import { StuntPark, clearAt as stuntClear } from './stuntpark.js';
import { Raceway } from './raceway.js';
import { tickKnock } from './knock.js';
import { initScatter, tickScatter } from './tyrescatter.js';
import { applyPoi } from './poi.js';
import { telemetry, track } from './telemetry.js';
import { TIERS, TIER_NAMES, gpuName, guessTier, Governor } from './quality.js';
import { tickReveal, setWarm } from './reveal.js';
import { Pacer, GpuTimer } from './pacing.js';
import { slot as idleSlot, starved, idleStats } from './idle.js';
import { CarShadow } from './carshadow.js';
import { Career, STARTERS } from './career.js';
import { kindCSS, kindCol } from './kinds.js';
import { BeaconLabels } from './beacons.js';
import { BodyMotion, SUSP } from './bodymotion.js';
import { loadDriver, Driver, Gauges } from './cockpit.js';
import * as CTL from './controls.js';
import { initCtlUI } from './ctlui.js';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const $ = id => document.getElementById( id );
const UP = new THREE.Vector3( 0, 1, 0 );
const BOUNDARY = 11000; // metres from the city centre: how far the overview map is warmed (the play area itself is a polygon, src/area.js)

// ---------- prefs ----------
const store = {
	get( k, d ) { try { const v = localStorage.getItem( 'tsoit2.' + k ); return v === null ? d : JSON.parse( v ); } catch { return d; } },
	set( k, v ) { try { localStorage.setItem( 'tsoit2.' + k, JSON.stringify( v ) ); } catch { /* private mode */ } },
};

// ---------- places ----------
const PLACES = [
	{ name: 'Kristiine', lat: 59.42752, lon: 24.72345 }, // the bus stop on Endla in front of Kristiine keskus
	{ name: 'Raekoja plats', lat: 59.43717, lon: 24.74535 },
	{ name: 'Vabaduse väljak', lat: 59.43353, lon: 24.7443 },
	{ name: 'Telliskivi', lat: 59.44006, lon: 24.72893 },
	{ name: 'Kadriorg', lat: 59.43808, lon: 24.78886 },
	{ name: 'Pirita tee', lat: 59.4473, lon: 24.8022 },
	{ name: 'Lennusadam', lat: 59.4516, lon: 24.738 },
	{ name: 'Ülemiste', lat: 59.4223, lon: 24.7985 },
	{ name: 'Mustamäe', lat: 59.4048, lon: 24.6885 },
];
{

	// private home spot: open once with ?home=LAT,LON (kept in this browser only)
	const hp = new URLSearchParams( location.search ).get( 'home' );
	if ( hp && /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test( hp ) ) {

		store.set( 'home', hp );
		history.replaceState( null, '', location.pathname );

	}

	const saved = store.get( 'home', null ) || ( () => { try { return JSON.parse( localStorage.getItem( 'tsoit.home' ) ); } catch { return null; } } )();
	if ( saved ) {

		const [ lat, lon ] = saved.split( ',' ).map( Number );
		PLACES.unshift( { name: 'Kodu', lat, lon } );

	}

}

const placeVec = p => { const { E, N } = toLest( p.lat, p.lon ); return toWorld( E, N ); };

// ---------- settings ----------
const isTouch = matchMedia( '(pointer: coarse)' ).matches;
const S = {
	car: store.get( 'car', 'rally' ),
	// driver aids. Default everywhere (6 Dec 2026, late): DEFAULT_AID (ABS on, the rest off, automatic box) with the arcade model.
	// Version 4 of the setting moved everyone onto that default once (3: steering help partial, 2: Pro). A signed-in player's own
	// choice is kept on the account (prefsSync) and comes back on every device.
	aid: store.get( 'aidv', 0 ) >= 4 ? store.get( 'aid', { ...DEFAULT_AID } ) : { ...DEFAULT_AID },
	// driving model (Dec 2026, Martin: a switch to compare): 'arcade' (the new drift-friendly model, the default) or 'drive'
	model: store.get( 'aidv', 0 ) >= 4 ? store.get( 'model', 'arcade' ) : 'arcade',
	place: 0, // the game always opens at Kristiine
	// graphics: 'auto' (the governor picks and moves the tier, quality.js) or a tier 0..4 fixed by hand
	gfx: store.get( 'gfx', 'auto' ),
	detail: 2, // the tier in use (set below)
	cam: store.get( 'camv', 0 ), // the camera last used (CAMS index; Lähedal is index 5)
	cfov: store.get( 'cfov', 62 ), // the cockpit view's field of view (vertical degrees)
	tilt: store.get( 'tilt', 1 ), // the chase camera's lean in a turn: 1 into the turn (11 Dec 2026), 0 off
	rush: store.get( 'rush', 1 ), // camera speed effects: 0 off, 1 light, 2 strong
	susp: store.get( 'susp', 1 ), // body motion on the suspension (bodymotion.js): 0 stiff, 1 medium, 2 soft
	muted: false,
	sfx: store.get( 'sfx', 1 ),
	music: store.get( 'music', 0.5 ),
	colors: store.get( 'colors', {} ),
	height: store.get( 'height', 0 ),
	rims: store.get( 'rims', {} ),
	exhaust: store.get( 'exhaust', 0 ),
	// engine sound: 'synth' (the engine model in public/engine-worklet.js, the default since 9 Dec 2026: key engsnd3 moved
	// everyone onto it once) or 'rec' (the old recorded loops). turbo: how loud the turbo is, 0 quiet / 1 normal / 2 loud
	engsnd: store.get( 'engsnd3', 'synth' ),
	turbo: store.get( 'turbosnd', 1 ),
	tacho: store.get( 'tacho', 0 ),
	// frame limit: 'auto' (pacing.js: an even share of the screen's refresh, 120 on a 240 Hz screen, lower when the frames
	// do not fit), 0 (none), 120 or 60. fpsv 2 (8 Dec 2026) moved every device onto 'auto' once (phones had a fixed 60 since fpsv 1,
	// desktops none: a 240 Hz screen without variable refresh showed frames of 2, 3 and 4 refreshes in turn).
	fps: store.get( 'fpsv', 0 ) < 2 ? 'auto' : store.get( 'fps', 'auto' ),
	tune: store.get( 'tune', {} ), // the player's car setups, per car id (carsetup.js)
};
// the button map (src/controls.js): the device's own, else the cookie's; a change goes to the account (prefsChanged)
CTL.initControls( { store, onChange: () => prefsChanged() } );
var ctlUI = initCtlUI( { t, toast: m => toast( m ), padKind: () => CTL.padKind( navigator.getGamepads ? CTL.pickPad( navigator.getGamepads() ) : null ) } );
// Where this device starts: the tier it settled on last time, else a guess from the graphics chip's name.
const GPU = gpuName();
if ( S.gfx !== 'auto' && ! TIERS[ S.gfx ] ) S.gfx = 'auto';
// (gfxv 1, 7 Dec 2026: every device forgets the tier and the ceiling it had settled on, once. Until then one slow
// 1.5 s window, e.g. the loading after a trip across the map, was enough to step a tier down and to keep the tier
// above as out of reach for a week: a desktop with a real graphics card had ended up on Kerge.)
if ( store.get( 'gfxv', 0 ) < 1 ) { store.set( 'gfxtier', null ); store.set( 'gfxceil', null ); store.set( 'gfxv', 1 ); }
{ const kept = store.get( 'gfxtier', null ); S.detail = S.gfx !== 'auto' ? S.gfx : TIERS[ kept ] ? kept : guessTier( GPU, isTouch ); }
// the old on/off sound switch became two levels (game sound, music): "off" there means both at zero
if ( store.get( 'muted', false ) ) { S.sfx = 0; S.music = 0; store.set( 'sfx', 0 ); store.set( 'music', 0 ); store.set( 'muted', false ); }
if ( store.get( 'fpsv', 0 ) < 2 ) { store.set( 'fps', 'auto' ); store.set( 'fpsv', 2 ); }
const pacer = new Pacer();
pacer.setLimit( S.fps );
telemetry.pace = () => 'p' + Math.round( pacer.fps ) + ( gpuTimer.ok ? ' g' + gpuTimer.median().toFixed( 1 ) : '' ) + ' r' + pr.toFixed( 2 ) + ' t' + S.detail;
telemetry.spent = () => spentLine(); // its own event 'fpsx' (a 60-character blob cut the stage list short)
if ( ! CAR_SPECS.find( c => c.id === S.car ) ) S.car = 'rally';
// ---- Tallinn badges unlock cars (src/badges.js). The count lives in the game (found tokens, synced with the account) ----
let gameRef = null; // set once the Game exists
const tokensAll = () => ( gameRef && gameRef.data && gameRef.data.tokens.length ) || 100;
const tokensFound = () => gameRef ? gameRef.found.tokens.size : store.get( 'tokens2', [] ).length;
// XP (src/xp.js): every drive earns it; levels open the XP cars (badges.js XP_UNLOCKS) and titles
// the player in the top bar: avatar, name, level and title, the bar to the next level
function paintPlayer() {

	$( 'ux-name' ).textContent = account.user || t( 'Külaline' );
	$( 'ux-title' ).textContent = `${t( 'Tase' )} ${xp.level} · ${t( titleOf( xp.level ) )}`;
	$( 'ux-av' ).innerHTML = avatarSVG( avatarOf( account.user, store ) );

}

// A new player starts with four cars and the rest of the old garage comes in the first levels (badges.js EARLY); whoever
// played before 7 Dec 2026 keeps everything (decided once per device; an account reset makes the device new again)
{ let st = store.get( 'starter', null ); if ( st === null ) { st = store.get( 'played', false ) ? 'legacy' : 'new'; store.set( 'starter', st ); } setNewPlayer( st === 'new' ); }
let hub = null; // src/hub.js: the home tiles, the career screen and the results screen (set once the Game exists)
const xp = new Ledger( store, { gain: ( n, label, kind ) => { xpGain( n, label ); hub && hub.runGain( n, label, kind ); }, level: L => xpLevelUp( L ), changed: () => xpChanged() } );
// secret cars (src/secret.js): what this device has found, read from the store until the Secrets object takes over
setSecretCheck( id => ( store.get( 'secret1', [] ) || [] ).includes( id ) );
const carOpen = id => isOpen( id, tokensFound(), tokensAll(), xp.level );
if ( ! carOpen( S.car ) ) S.car = isNewPlayer() ? STARTERS[ 0 ] : 'rally';
// the garage can show a locked car (look, don't drive): gview is that car, otherwise the garage shows the car you drive
let gview = null;
const viewId = () => gview || S.car;
if ( ! S.aid || typeof S.aid !== 'object' || ! [ 'auto', 'semi', 'manual' ].includes( S.aid.box ) ) S.aid = { ...DEFAULT_AID };
if ( S.model !== 'arcade' && S.model !== 'drive' ) S.model = 'arcade';
store.set( 'aidv', 4 ); store.set( 'aid', S.aid ); store.set( 'model', S.model );
const specOf = id => CAR_SPECS.find( c => c.id === id );

// the menus are sized in rem: the root font follows the window, so one layout fits a phone, a monitor and an ultrawide
function fitUI() {

	const W = innerWidth, H = innerHeight, b = document.body;
	const narrow = W <= 760 || ( H > W && W <= 1100 ), short = ! narrow && H <= 520;
	let rem = Math.max( 12, Math.min( 24, Math.min( H / 58, W / 80 ) ) );
	if ( short ) rem = 12.5;
	if ( narrow ) rem = Math.max( 13.5, Math.min( 16.5, W / 26 ) );
	document.documentElement.style.fontSize = rem.toFixed( 2 ) + 'px';
	b.classList.toggle( 'nrw', narrow ); b.classList.toggle( 'short', short );

}

addEventListener( 'resize', fitUI );
fitUI();


// ---------- renderer / scene ----------
// The canvas' own MSAA only where the scene is drawn straight to it (the light tiers): the full look draws into its own
// 4x MSAA target and puts one quad on the canvas, where a second MSAA buffer was 7 M samples x 4 of memory for nothing.
const renderer = new THREE.WebGLRenderer( { canvas: $( 'c' ), antialias: TIERS[ S.detail ].aa && TIERS[ S.detail ].lite, stencil: true, powerPreference: 'high-performance' } );
const gpuTimer = new GpuTimer( renderer.getContext() );
renderer.setSize( innerWidth, innerHeight );
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Only the light (phone) path draws straight to the screen; there the materials' own tone curve is the same ACES fit the
// post pass uses (three's ACESFilmic multiplies by exposure / 0.6). Into the float target three applies no tone curve.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.6 * 1.22; // = the post pass's EXPOSURE (visual target, 11 Dec 2026)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
// A summer day at noon: the sun nearly overhead, deep blue sky, fair-weather clouds, light summer haze over the far city.
const HORIZON = new THREE.Color( 0xb4d0ee ); // a lighter, bluer horizon and haze (visual target, 11 Dec 2026)
scene.background = HORIZON;
scene.fog = new THREE.Fog( HORIZON, 260, 1250 ); // haze from 260 m (visual target, 11 Dec 2026; the tier sets it)
const hemi = new THREE.HemisphereLight( 0xb4cdec, 0x6a6556, 0.95 ); // blue sky above, warm bounce from the ground below
scene.add( hemi );
const SUN_DIR = new THREE.Vector3( - 0.3, 0.9, 0.32 ).normalize(); // midsummer noon in Tallinn: about 53 deg up, from the south
const SKY_SUN = SUN_DIR.clone();
const sun = new THREE.DirectionalLight( 0xfff3e2, 2.5 );
sun.castShadow = true;
sun.shadow.intensity = 0.8; // crisp noon shadows: under the car, in the wheel arches, under trees
sun.shadow.bias = - 0.0006;
sun.shadow.normalBias = 0.12; // enough to keep acne (dotted walls) off the flat-shaded buildings
// The shadow map is kept between frames (8 Dec 2026): drawn again only when the car has moved 6 m, after 0.75 s, or when
// new scenery came in (shadowCache, updateShadows). Drawing every building and tree into it every frame was the costliest
// pass of the frame. The player's car is not in it: its shadow is projected (carshadow.js).
sun.shadow.autoUpdate = false;
scene.add( sun, sun.target );

// sky dome: horizon haze, blue zenith, a soft sun glow and drifting fair-weather clouds (all in the shader, no textures)
const sky = new THREE.Mesh( new THREE.SphereGeometry( 3000, 32, 16 ), new THREE.ShaderMaterial( {
	side: THREE.BackSide, depthWrite: false, fog: false,
	uniforms: { uSun: { value: SKY_SUN }, uHor: { value: HORIZON }, uZen: { value: new THREE.Color( 0x2a70cc ) }, uTime: { value: 0 } },
	vertexShader: 'varying vec3 vD; void main(){ vD = normalize( position ); vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_Position = p.xyww; }',
	fragmentShader: `uniform vec3 uSun, uHor, uZen; uniform float uTime; varying vec3 vD;
		float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
		float noise( vec2 p ) {
			vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
			return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
		}
		float fbm( vec2 p ) { float v = 0.0, a = 0.5; for ( int i = 0; i < 5; i ++ ) { v += a * noise( p ); p = p * 2.03 + vec2( 1.7, 9.2 ); a *= 0.5; } return v; }
		void main(){
			float h = max( vD.y, 0.0 );
			vec3 c = mix( uHor, uZen, pow( h, 0.38 ) );
			// noon: a bright milky band of haze along the horizon, all round
			float sh = 0.0;
			c = mix( c, vec3( 0.88, 0.92, 0.96 ), ( 1.0 - smoothstep( 0.0, 0.05, h ) ) * 0.35 );
			c = mix( c, uHor * 0.92, smoothstep( 0.0, -0.08, vD.y ) );
			// the far city: where the loaded streets end the eye still finds roofs and treetops in the haze, and land
			// (not sky) below the horizon
			{
				float az = atan( vD.z, vD.x ), blk = floor( az * 70.0 );
				float roof = 0.010 + 0.006 * hash( vec2( blk, 9.0 ) ) + step( 0.62, hash( vec2( blk, 3.0 ) ) ) * 0.014 * hash( vec2( blk, 17.0 ) );
				float trees = 0.007 + 0.007 * noise( vec2( az * 160.0, 5.0 ) );
				c = mix( c, uHor * vec3( 0.80, 0.83, 0.88 ), ( 1.0 - smoothstep( roof - 0.0012, roof + 0.0012, vD.y ) ) * 0.55 );
				c = mix( c, uHor * vec3( 0.66, 0.74, 0.70 ), ( 1.0 - smoothstep( trees - 0.002, trees + 0.002, vD.y ) ) * 0.6 );
			}
			float s = max( dot( vD, uSun ), 0.0 );
			// clouds on a flat layer high above: project the view ray onto it
			if ( vD.y > 0.02 ) {
				vec2 uv = vD.xz / ( vD.y + 0.12 ) * 1.6 + vec2( uTime * 0.006, uTime * 0.0025 );
				float n = fbm( uv );
				float cov = smoothstep( 0.48, 0.72, n );
				float thick = smoothstep( 0.5, 0.9, n );
				vec3 cc = mix( vec3( 1.0, 1.0, 0.99 ), vec3( 0.72, 0.76, 0.82 ), thick * 0.55 ); // sunlit tops, grey-blue bellies
				cc += vec3( 1.0, 0.78, 0.48 ) * pow( sh, 5.0 ) * 0.4 * ( 1.0 - thick );
				c = mix( c, cc, cov * smoothstep( 0.02, 0.22, vD.y ) * 0.75 );
			}
			c += vec3( 1.0, 0.97, 0.9 ) * ( pow( s, 900.0 ) * 10.0 + pow( s, 30.0 ) * 0.45 + pow( s, 5.0 ) * 0.1 );
			gl_FragColor = vec4( c, 1.0 );
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}`,
} ) );
sky.renderOrder = - 10;
sky.frustumCulled = false;
sky.layers.set( 2 );
scene.add( sky );

const camera = new THREE.PerspectiveCamera( 55, innerWidth / innerHeight, 0.3, 4000 );
const _cineO = new THREE.Vector3(), _cineD = new THREE.Vector3(); // the viewpoint shot
camera.layers.enable( 2 );

// ---------- the look: full resolution, 4x MSAA, filmic tone curve, a light summer grade ----------
// stencil: the car's projected shadow (carshadow.js), used inside the pass only. Never resolve depth or stencil out of
// the multisampled target (9 Dec 2026, Martin's RTX 4060 at 5120 x 1440): three.js blits them by default, and the blit
// of a multisampled stencil took the scene pass from ~11 to ~53 ms of GPU time. The post pass reads the colour only.
const lookRT = new THREE.WebGLRenderTarget( 1, 1, { type: THREE.HalfFloatType, samples: TIERS[ S.detail ].msaa || 4, stencilBuffer: true, resolveDepthBuffer: false, resolveStencilBuffer: false } );
const postScene = new THREE.Scene(), postCam = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
const postMat = new THREE.ShaderMaterial( {
	depthTest: false, depthWrite: false,
	uniforms: { tSrc: { value: lookRT.texture }, uRush: { value: 0 } },
	vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
	fragmentShader: `uniform sampler2D tSrc; uniform float uRush; varying vec2 vUv;
		// ACES fitted (Hill): the filmic roll-off of the PS3/X360-era games, punchy mids, soft highlights
		vec3 aces( vec3 c ) {
			c = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 ) * c;
			c = ( c * ( c + 0.0245786 ) - 0.000090537 ) / ( c * ( 0.983729 * c + 0.4329510 ) + 0.238081 );
			return mat3( 1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602 ) * c;
		}
		vec3 srgb( vec3 c ) { return mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) ); }
		void main(){
			vec3 h = texture2D( tSrc, vUv ).rgb;
			// speed: the picture's edges streak towards the middle (four more taps, only while uRush is on; the middle stays sharp)
			if ( uRush > 0.001 ) {
				vec2 d = vUv - 0.5; float e = uRush * smoothstep( 0.1, 0.5, dot( d, d ) * 2.0 );
				if ( e > 0.0005 ) {
					d *= e;
					h = ( h + texture2D( tSrc, vUv - d * 0.25 ).rgb + texture2D( tSrc, vUv - d * 0.5 ).rgb + texture2D( tSrc, vUv - d * 0.75 ).rgb + texture2D( tSrc, vUv - d ).rgb ) * 0.2;
				}
			}
			vec3 c = aces( max( h, 0.0 ) * 1.22 ); // exposure: the Nano Banana targets (11 Dec 2026) were ~25 % brighter overall
			// summer grade: a little more colour, shade a touch cool (sky light), sun a touch warm
			float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
			c = mix( vec3( l ), c, 1.05 );
			// shade nearly neutral (it read blue on asphalt), sun warm: the targets' asphalt is a warm neutral grey
			c *= mix( vec3( 0.99, 0.995, 1.01 ), vec3( 1.02, 1.0, 0.975 ), smoothstep( 0.1, 0.7, l ) );
			c = srgb( clamp( c, 0.0, 1.0 ) );
			vec2 q = vUv - 0.5; c *= 1.0 - dot( q, q ) * 0.22;
			gl_FragColor = vec4( c, 1.0 );
		}`,
} );
{ const q = new THREE.Mesh( new THREE.PlaneGeometry( 2, 2 ), postMat ); q.frustumCulled = false; postScene.add( q ); }
const _db = new THREE.Vector2();
// Light graphics (phones): no half-float target with 4x MSAA and no full-screen post pass, the costliest thing a phone
// GPU can be asked for (memory bandwidth). The scene goes straight to the canvas (its own MSAA resolves on the tile).
let lite = false;
function setLite( on ) {

	if ( lite === on ) return;
	lite = on;
	telemetry.lite = on;
	if ( on ) lookRT.setSize( 1, 1 );

}

function present( scn, cam ) {

	gpuTimer.begin();
	try { presentNow( scn, cam ); } finally { gpuTimer.end(); }

}

function presentNow( scn, cam ) {

	if ( lite ) {

		renderer.setRenderTarget( null );
		renderer.clear();
		renderer.render( scn, cam );
		return;

	}

	renderer.getDrawingBufferSize( _db );
	if ( lookRT.width !== _db.x || lookRT.height !== _db.y ) lookRT.setSize( _db.x, _db.y );
	renderer.setRenderTarget( lookRT );
	renderer.clear();
	renderer.render( scn, cam );
	renderer.setRenderTarget( null );
	renderer.setViewport( 0, 0, innerWidth, innerHeight );
	renderer.render( postScene, postCam );

}

// reflections for car paint and glass
const pmrem = new THREE.PMREMGenerator( renderer );
const envTex = pmrem.fromScene( ( () => {

	const s = new THREE.Scene();
	const m = sky.clone(); m.material = sky.material.clone(); m.layers.set( 0 ); m.scale.setScalar( 0.01 ); s.add( m );
	const g = new THREE.Mesh( new THREE.PlaneGeometry( 200, 200 ), new THREE.MeshBasicMaterial( { color: 0x5c5a55 } ) );
	g.rotation.x = - Math.PI / 2; g.position.y = - 1; s.add( g );
	return s;

} )(), 0.02 ).texture;
const studioEnv = pmrem.fromScene( new RoomEnvironment(), 0.03 ).texture;

function setEnv( car, env, k = 1 ) {

	car.root.traverse( o => { if ( o.isMesh && o.material && o.material.isMeshStandardMaterial ) { o.material.envMap = env; o.material.envMapIntensity = k * ( o.material.envMapIntensity || 1 ); o.material.needsUpdate = true; } } );

}

addEventListener( 'resize', () => {

	miniFW = 0;

	camera.aspect = innerWidth / innerHeight;
	camera.updateProjectionMatrix();
	showCam.aspect = innerWidth / innerHeight;
	showCam.updateProjectionMatrix();
	if ( showMirror ) { const q = isTouch ? 0.4 : 0.6; showMirror.getRenderTarget().setSize( Math.round( innerWidth * q ), Math.round( innerHeight * q ) ); }
	renderer.setSize( innerWidth, innerHeight );

} );

// ---------- boundary: a see-through grid wall along the border of the play area ----------
const wall = new THREE.Mesh( wallGeometry( THREE, 140 ), new THREE.ShaderMaterial( {
	transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
	uniforms: { uCar: { value: new THREE.Vector3() } },
	vertexShader: 'attribute float u; varying vec3 vW; varying float vU; void main(){ vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; vU = u; gl_Position = projectionMatrix * viewMatrix * w; }',
	fragmentShader: `uniform vec3 uCar; varying vec3 vW; varying float vU;
		void main(){
			float a = vU;
			vec2 g = vec2( a, vW.y ) / 4.0;
			vec2 d = abs( fract( g - 0.5 ) - 0.5 ) / fwidth( g );
			float line = 1.0 - min( min( d.x, d.y ), 1.0 );
			float near = 1.0 - smoothstep( 20.0, 170.0, distance( vW.xz, uCar.xz ) );
			float a2 = ( line * 0.75 + 0.07 ) * near;
			if ( a2 < 0.005 ) discard;
			gl_FragColor = vec4( 0.45, 0.85, 1.0, a2 );
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
		}`,
} ) );
wall.position.y = 20;
wall.frustumCulled = false;
wall.renderOrder = 8;
scene.add( wall );

// ---------- world, car ----------
const world = new World( scene );
const vehicle = new Vehicle( world );
vehicle.setAssist( S.aid ); vehicle.model = S.model;
vehicle.tune = S.tune[ S.car ] || {};
world.onTreeFall = h => audio.play( 'treefall', Math.min( 1, 0.4 + h / 25 ) );
const roads = new Roads( world );
roads.env = envTex;
const facades = new Facades( world );
facades.renderer = renderer; // photo pages go up a strip a frame (upload.js)
roads.names.renderer = renderer; // new street name plates are sent to the card piece by piece
const STREAMED = [ world.group, roads.group, facades.group ]; // groups whose children come and go with the map
roads.names.facades = facades;
roads.onPropFall = p => { audio.bang( p.type === 3 ? 0.8 : 0.45, p.type === 3 ? 'glass' : p.type === 5 || ( p.type >= 7 && p.type <= 11 ) ? 'wood' : p.type === 6 ? 'plastic' : 'metal' ); rumble( 0.6, 0.4, 120 ); };
const skids = new Skids( scene );
const smoke = new Smoke( scene ); // white tyre smoke from hard slides (smoke.js)
// ruts: torn turf on grass (dark earth), lighter scuffs on gravel and sand
const ruts = new Skids( scene, [ 0.07, 0.055, 0.035 ], 0.13 ), ruts2 = new Skids( scene, [ 0.25, 0.21, 0.16 ], 0.13 );
const liftMarks = skids.lift.bind( skids );
skids.lift = () => { liftMarks(); ruts.lift(); ruts2.lift(); };
const airport = new Airport( world, scene );
const structures = new Structures( world, scene );
const fuel = new Fuel( world, scene ); // fuel station canopies you can drive under
const malls = new Malls( world, scene ); // the big shopping centres, their roof decks, garages and underground car parks
const signs = new Signs( world, scene ); // town signs and distance boards at the city limit
const harbour = new Harbour( world, scene ); // quay decks and walls in the harbours
const vanasadam = new Vanasadam( world, scene ); // Admirali sild and the gymkhana on the D-terminal yard
const carMeet = new CarMeet( world, scene, c => setEnv( c, envTex, 0.9 ) );
roads.parked.skip = isMeetLot;
// Shaders of something about to appear while driving are compiled ahead, off the frame (a new kind of material used to stop
// the picture for 50 to 80 ms a program on Windows, 0.4 s for a car with five new kinds). Compiled for the target the city is
// drawn into (`present`): a program is specific to it.
const warmUp = root => { renderer.setRenderTarget( lite ? null : lookRT ); let p; try { p = renderer.compileAsync( root, camera, scene ); } catch { p = Promise.resolve(); } renderer.setRenderTarget( null ); return p; };
setWarm( o => { const v = o.layers.mask; o.layers.mask = o.userData.rv; const p = warmUp( o ); o.layers.mask = v; return p; } );
const cityCars = new CityCars( roads.parked, scene, c => setEnv( c, envTex, 0.9 ), c => warmUp( c.root ) ); // the game's own cars among the parked ones
// secret cars standing somewhere on the map (src/secret.js): drive up to one and it is yours (the unlock notice offers it)
const secrets = new Secrets( { scene, store, setEnv: c => setEnv( c, envTex, 0.9 ), warm: c => warmUp( c.root ), onOpen: () => { audio.vary( 'bov', 0.7, 0.1 ); audio.vary( 'metal', 0.9, 0.2 ); audio.vary( 'metal', 0.7, 0.2, { delay: 0.7 } ); }, onFind: ( id, s ) => {

	track( 'secret', id );
	sortGarage(); account.found( [], [], [], { secret: secrets.keys() } );
	// the player jumps in: the car they came in is swapped for this one where it stands (no unlock notice: they are in it)
	shownUnlocks.add( id ); store.set( 'unlocksShown', [ ...shownUnlocks ] );
	if ( ! game.run && ! spawning ) { selectCar( id ); vehicle.place( s.x, s.z, s.yaw, s.y + 1 ); toast( specOf( id ).name ); }
	refreshUI(); checkUnlocks();

} } );
setSecretCheck( id => secrets.has( id ) );
initScatter( scene, world ); // loose tyres of knocked tyre walls: one shared mesh
const tabasalu = new Tabasalu( world, scene, c => setEnv( c, envTex, 0.9 ) );
const lauluvaljak = new Lauluvaljak( world, scene ); // the song stage, its arch and the fire tower
const vabaduse = new Vabaduse( world, scene ); // Vabaduse väljak: the Victory Column, the square, Jaani kirik, the flags on Vabaduse väljak 10
malls.addMask( vabaduse.maskCells( false ) ); vabaduse.onMask = c => malls.addMask( c ); // the world's ground goes where the terrace, the stairs and the car park's ramp lay their own
const skijump = new SkiJump( world, scene ); // the Nõmme ski jump: tower, inrun, landing hill, the jump challenge (modes.js)
malls.addMask( skijump.maskCells() ); // the world's ground goes where the hill lays its own
const placeClear = ( x, z ) => songGroundsClear( x, z ) || freedomClear( x, z ) || skiClear( x, z ) || stuntClear( x, z ); // (and the Harku quarry's floor, src/stuntpark.js)
world.treeClear = placeClear; roads.clearAt = placeClear; roads.asphaltAt = songGroundsAsphalt; // no trees or street furniture inside the stage and the towers, on the terrace, under the masts
roads.own = ( x, z ) => freedomOwn( x, z ) || skiOwn( x, z );
const raceway = new Raceway( world, scene, c => setEnv( c, envTex, 0.9 ), c => warmUp( c.root ) ); // the street circuits dressed as race tracks
const shopSigns = new ShopSigns( world, scene ); // name boards over the shops, cafes and banks OSM knows (shopsigns.js)
const ads = new Ads( world, scene ); roads.ads = ads; // outdoor adverts: billboards, LED screens, shelters (ads.js, public/ads)
const stuntpark = new StuntPark( world, scene, { raceway, setEnv: c => setEnv( c, envTex, 0.9 ) } ); // the Harku quarry as a stunt park: jumps, banks, pillars, the paddock (src/stuntpark.js)
airport.vehicle = vehicle;
vanasadam.vehicle = vehicle;
tabasalu.vehicle = vehicle;
roads.bare = ( x, z ) => tabasalu.site( x, z ); // ... and lays its own aprons: the map's pavements along the raceway road are left out
roads.hidden = ( x, z ) => tabasalu.covers( x, z ); // the kart track draws its own surface over the map's raceway road
let car = null;

function makeCar( id ) {

	// an XP car's model loads on demand: the stand-in drives until it is in, then the real one takes its place
	if ( ! hasCarModel( id ) ) carModel( id ).then( ok => { if ( ok && car && car.id === id && ! car.real ) makeCar( id ); } );
	if ( car ) { scene.remove( car.root, car.shadow ); car.dispose(); }
	car = buildCar( id, S.colors[ id ] || 0 );
	car.id = id; car.real = hasCarModel( id );
	setEnv( car, envTex, 0.9 );
	car.setRim( RIMS[ S.rims[ id ] || 0 ] );
	scene.add( car.root, car.shadow );
	// the car casts no shadow into the kept shadow map (it would stay behind as a ghost): it gets its projected one
	car.root.traverse( o => { if ( o.isMesh ) { o.castShadow = false; o.receiveShadow = true; o.userData.sh = 1; } } );
	carShadow.build( car.root, scene );
	applyRide(); // the ride height depends on the car's arches

}

const carShadow = new CarShadow( SUN_DIR );
const _up = new THREE.Vector3();
let carStale = false;
function syncCar() { if ( carStale || ( car && car.id !== S.car ) ) { carStale = false; makeCar( S.car ); } }

function selectCar( id ) {

	if ( ! carOpen( id ) ) return; // a locked car is only for looking at (garage)
	gview = null;
	if ( S.car !== id ) track( 'car', id );
	S.car = id;
	store.set( 'car', id );
	const spec = specOf( id );
	vehicle.setSpec( spec );
	vehicle.setAssist( S.aid );
	vehicle.tune = S.tune[ id ] || {};
	audio.setCar( id );
	// browsing the garage only changes what stands on the turntable; the car in the street is built once, on the way out
	if ( inMenu && menuView === 'garage' ) carStale = true; else makeCar( id );
	// on the level the car is on (a car park underground, a deck): from the terrain up it was put on the street above
	if ( started && ! spawning ) vehicle.place( vehicle.pos.x, vehicle.pos.z, vehicle.yaw, vehicle.pos.y + 1 );
	refreshUI();

}


// ---------- showroom (main menu) ----------
const show = new THREE.Scene();
let showMirror = null;
const showCam = new THREE.PerspectiveCamera( 30, innerWidth / innerHeight, 0.1, 100 );
show.background = new THREE.Color( 0x141a33 );
show.add( new THREE.HemisphereLight( 0xdfe6f0, 0x15161a, 0.55 ) );
const key = new THREE.SpotLight( 0xffd9a8, 170, 30, 0.55, 0.6 );
key.position.set( 4, 7, 3 ); key.castShadow = true; key.shadow.mapSize.set( 2048, 2048 ); key.shadow.bias = - 0.0002;
show.add( key, key.target );
const rim = new THREE.DirectionalLight( 0xb9d0ff, 1.3 ); rim.position.set( - 5, 3, - 6 ); show.add( rim );
{

	// the floor (11 Dec 2026, Martin: a reflection on the floor, no red ring round the car): a mirror under a glossy dark
	// floor that lets more of it through near the car; the soft light pool and the grid stay
	const c = document.createElement( 'canvas' ); c.width = c.height = 512;
	const x = c.getContext( '2d' );
	const g = x.createRadialGradient( 256, 256, 10, 256, 256, 256 );
	g.addColorStop( 0, 'rgba(46,54,70,0.58)' ); g.addColorStop( 0.3, 'rgba(34,38,58,0.72)' ); g.addColorStop( 0.62, 'rgba(24,28,48,0.88)' ); g.addColorStop( 1, 'rgba(20,26,51,1)' );
	x.fillStyle = g; x.fillRect( 0, 0, 512, 512 );
	x.strokeStyle = 'rgba(255,255,255,0.05)'; x.lineWidth = 2;
	for ( let i = 0; i <= 512; i += 32 ) { x.beginPath(); x.moveTo( i, 0 ); x.lineTo( i, 512 ); x.stroke(); x.beginPath(); x.moveTo( 0, i ); x.lineTo( 512, i ); x.stroke(); }
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace;
	const floor = new THREE.Mesh( new THREE.CircleGeometry( 14, 64 ), new THREE.MeshStandardMaterial( { map: t, roughness: 0.35, metalness: 0.2, transparent: true, depthWrite: false } ) );
	floor.rotation.x = - Math.PI / 2; floor.position.y = 0.002; floor.receiveShadow = true; floor.renderOrder = 1;
	const q = isTouch ? 0.4 : 0.6;
	const mirror = new Reflector( new THREE.CircleGeometry( 14, 64 ), { clipBias: 0.003, textureWidth: Math.round( innerWidth * q ), textureHeight: Math.round( innerHeight * q ), color: 0x7a8494 } );
	mirror.rotation.x = - Math.PI / 2;
	// the mirror's own pass must not see the floor laid over it
	const reflect = mirror.onBeforeRender;
	mirror.onBeforeRender = function ( ...a ) { floor.visible = false; reflect.apply( this, a ); floor.visible = true; };
	show.add( mirror, floor );
	showMirror = mirror;

}

const turntable = new THREE.Group();
show.add( turntable );
let showCar = null;
// The garage keeps every car it has built (phones: the last SHOW_KEEP), and builds the cars of the open group ahead of the
// player (warmGarage: model, materials, textures on the video card, shaders), so a switch only swaps what stands on the
// turntable. It never shows the procedural stand-in: while a model is still loading the car's thumbnail stands in the free
// space (#gthumb) and the turntable is empty.
const showCache = new Map(), SHOW_KEEP = matchMedia( '(pointer:coarse)' ).matches ? 6 : 40;
function buildShow( id ) {

	const c = buildCar( id, S.colors[ id ] || 0 );
	c.id = id; c.real = true;
	setEnv( c, studioEnv, 0.55 );
	c.root.position.y = 0.56;
	c.setRim( RIMS[ S.rims[ id ] || 0 ] );
	return c;

}

function makeShowCar() {

	const vid = viewId();
	if ( showCar ) { turntable.remove( showCar.root ); showCar = null; }
	const th = $( 'gthumb' );
	if ( ! hasCarModel( vid ) ) {

		th.src = `./cars/${vid}.webp`; th.classList.add( 'on' );
		carModel( vid ).then( ok => { if ( ok && inMenu && ! showCar && viewId() === vid ) makeShowCar(); } );
		return;

	}

	th.classList.remove( 'on' );
	let c = showCache.get( vid );
	showCache.delete( vid );
	if ( ! c ) c = buildShow( vid );
	else {

		// repainted or re-rimmed while it was put away
		if ( ! carFixed( vid ) ) { const v = S.colors[ vid ] || 0; if ( typeof v === 'string' ) c.setHex( v ); else c.setColor( v ); }
		c.setRim( RIMS[ S.rims[ vid ] || 0 ] );

	}

	showCache.set( vid, c ); // newest last
	for ( const [ id, old ] of showCache ) { if ( showCache.size <= SHOW_KEEP ) break; showCache.delete( id ); old.dispose(); }
	showCar = c;
	turntable.add( c.root );

}

// Ahead of the player: the cars of the grid, nearest to the one shown first. One car per idle moment: load the
// model (the XP cars come over the network), build it, send its textures to the video card and compile its shaders.
let warmRun = 0;
const idle = () => new Promise( r => ( window.requestIdleCallback ? requestIdleCallback( r, { timeout: 400 } ) : setTimeout( r, 60 ) ) );
async function warmGarage() {

	const run = ++ warmRun;
	if ( ! inMenu || menuView !== 'garage' ) return;
	const ids = garageCars(), i = Math.max( 0, ids.indexOf( viewId() ) ), order = [];
	for ( let d = 1; d <= ids.length; d ++ ) for ( const id of [ ids[ ( i + d ) % ids.length ], ids[ ( i - d + ids.length * 2 ) % ids.length ] ] ) if ( id !== viewId() && ! order.includes( id ) ) order.push( id );
	for ( const id of order.slice( 0, SHOW_KEEP - 1 ) ) carModel( id ); // every download starts now, side by side
	for ( const id of order.slice( 0, SHOW_KEEP - 1 ) ) {

		if ( showCache.has( id ) ) continue;
		if ( ! await carModel( id ) ) continue;
		await idle();
		if ( run !== warmRun || ! inMenu || menuView !== 'garage' ) return;
		if ( showCache.has( id ) ) continue;
		const c = buildShow( id ), keep = [ ...showCache ];
		showCache.clear(); showCache.set( id, c ); for ( const [ k, v ] of keep ) showCache.set( k, v ); // oldest: the first to go when the cache is full
		c.root.traverse( o => { const m = o.material; if ( m ) for ( const k of [ 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap' ] ) if ( m[ k ] && m[ k ].image ) renderer.initTexture( m[ k ] ); } );
		try { if ( renderer.compileAsync ) await renderer.compileAsync( c.root, showCam, show ); } catch { /* compiled on first use instead */ }

	}

}

// the part of the screen the menu leaves free: the column right of the panel, or the part above the sheet on a portrait phone
function menuContent() {

	const W = innerWidth, H = innerHeight, tb = $( 'topbar' ).offsetHeight;
	const scr = document.querySelector( '#menu .screen.on' ), pan = scr && scr.querySelector( '.panel' );
	if ( menuView === 'home' && scr ) {

		// the hub: right of the buttons and above the tiles (a phone: above the sheet)
		const m = scr.querySelector( '.hub-main' ).getBoundingClientRect(), tl = $( 'hub-tiles' ).getBoundingClientRect(), hb = scr.querySelector( '.hub' ).getBoundingClientRect();
		if ( document.body.classList.contains( 'nrw' ) ) return { x: 0, y: tb, w: W, h: Math.max( 120, hb.top - tb ) };
		const bottom = tl.height && tl.top > m.top ? tl.top : H;
		return { x: m.right, y: tb, w: Math.max( 160, W - m.right ), h: Math.max( 160, bottom - tb ) };

	}

	if ( ! pan || ! pan.offsetWidth ) return { x: 0, y: tb, w: W, h: Math.max( 120, H - tb ) };
	const r = pan.getBoundingClientRect(), gc = menuView === 'garage' ? $( 'gcars' ).getBoundingClientRect() : null, gi = menuView === 'garage' ? $( 'gi' ).getBoundingClientRect() : null;
	if ( r.width >= W - 2 ) {

		// phone: below the title (and the car's name in the garage), above the car strip and the sheet
		let top = tb, bottom = r.top;
		if ( gi && gi.height ) top = gi.bottom + 4;
		if ( gc && gc.height ) bottom = Math.min( bottom, gc.top - 2 );
		return { x: 0, y: top, w: W, h: Math.max( 120, bottom - top ) };

	}

	// the garage: the car stands between the setup panel and the info panel, above the car grid
	const bottom = gc && gc.height ? gc.top - 6 : H;
	const right = gi && gi.width && gi.left > r.right + 160 ? gi.left : W;
	return { x: r.right, y: tb, w: Math.max( 160, right - r.right ), h: Math.max( 160, bottom - tb ) };

}

// shift the picture so the camera's centre lands in the middle of that free space (eased when the sheet grows or shrinks)
function frameContent( cam, dt ) {

	const c = menuContent(), W = innerWidth, H = innerHeight, u = cam.userData;
	const tx = c.x + c.w / 2, ty = c.y + c.h / 2;
	if ( u.fx === undefined || u.fw !== W || u.fh !== H ) { u.fx = tx; u.fy = ty; u.fw = W; u.fh = H; }
	const k = Math.min( 1, dt * 7 );
	u.fx += ( tx - u.fx ) * k; u.fy += ( ty - u.fy ) * k;
	cam.setViewOffset( W, H, W / 2 - u.fx, H / 2 - u.fy, W, H );
	return c;

}

function unframe( cam ) { if ( cam.view && cam.view.enabled ) { cam.clearViewOffset(); cam.userData.fx = undefined; } }

function renderShowroom( dt ) {

		showIdle += dt;
	// the ride height is seen at once: the shell settles onto the wheels
	showDropNow += ( showDrop - showDropNow ) * Math.min( 1, dt * 6 );
	if ( showCar && showCar.setDrop ) showCar.setDrop( Math.min( showDropNow, showCar.showRoom ?? showDropNow ) );
	if ( window.__game && window.__game.turn !== undefined ) turntable.rotation.y = window.__game.turn;
	else { if ( showIdle > 3 ) showTurn += dt * 0.25; turntable.rotation.y += ( showTurn - turntable.rotation.y ) * Math.min( 1, dt * 12 ); }
	if ( showIdle > 3 ) showPitch *= 1 - Math.min( 1, dt * 1.5 );
	// the car sits in the middle of the space the menu leaves free, backed off until it fits there
	const c = frameContent( showCam, dt ), H = innerHeight;
	const fov = c.w < c.h * 1.15 ? 40 : 30;
	if ( showCam.fov !== fov ) { showCam.fov = fov; showCam.updateProjectionMatrix(); }
	const tn = Math.tan( fov * Math.PI / 360 ), d = Math.max( 8.6, 2.8 / ( tn * c.w / H ), 1.5 / ( tn * c.h / H ) ), k = d / 8.6;
	showCam.position.set( 0, ( 1.55 + showPitch * 8 ) * k, ( 8.6 - showPitch * 3 ) * k );
	showCam.lookAt( 0, 0.55, 0 );
	present( show, showCam );

}

// ---------- state ----------
let spawning = null; // { at: Vector3, t }
let started = false, paused = false, inMenu = true;
const CAMS = [
	{ name: 'Taga', back: 8.5, up: 2.7, look: 4 },
	{ name: 'Kaugel', back: 14, up: 5, look: 3 },
	{ name: 'Kapott', hood: true },
	{ name: 'Stange', bumper: true },
	{ name: 'Droon', back: 28, up: 22, look: 0 },
	// a closer chase view (11 Dec 2026, a player): lower and nearer, tighter on the car
	{ name: 'Lähedal', back: 5.9, up: 1.85, look: 5, near: true },
	// the driver's seat (11 Dec 2026, Martin): at his eyes, the wheel turning, his hands on it (cockpit.js); not on phones
	{ name: 'Salong', cockpit: true },
];
// the camera button walks far to near, then the views on the car (indices into CAMS: the stored index stays valid)
const CAM_ORDER = isTouch ? [ 4, 1, 0, 5, 2, 3 ] : [ 4, 1, 0, 5, 2, 6, 3 ];
if ( ! CAMS[ S.cam ] || ! CAM_ORDER.includes( S.cam ) ) S.cam = CAMS[ S.cam ] && CAMS[ S.cam ].cockpit ? 2 : 0;

// ---------- options (shared by the main menu and the pause menu) ----------
const OPTS = {
	model: { label: 'Sõidumudel', values: [ 'arcade', 'drive' ], names: [ 'Arkaad', 'Simulatsioon' ], get: () => S.model, set: v => { S.model = v; store.set( 'model', v ); vehicle.model = v; track( 'set', 'model', v ); prefsChanged(); } },
	aid: { label: 'Juhiabid', values: [ 'easy', 'medium', 'pro', 'custom' ], cycle: [ 'easy', 'medium', 'pro' ], names: [ 'Algaja', 'Keskmine', 'Pro', 'Kohandatud' ], get: () => presetOf( S.aid ), set: v => setAid( ASSIST_PRESETS[ v ] ) },
	abs: { label: 'ABS', values: [ true, false ], names: [ 'Sees', 'Väljas' ], get: () => S.aid.abs, set: v => setAid( { abs: v } ) },
	tc: { label: 'Veojõukontroll', values: [ true, false ], names: [ 'Sees', 'Väljas' ], get: () => S.aid.tc, set: v => setAid( { tc: v } ) },
	esc: { label: 'Stabiilsuskontroll', values: [ 2, 1, 0 ], names: [ 'Täis', 'Sport', 'Väljas' ], get: () => S.aid.esc, set: v => setAid( { esc: v } ) },
	steer: { label: 'Roolimisabi', values: [ 2, 1, 0 ], names: [ 'Täis', 'Osaline', 'Väljas' ], get: () => S.aid.steer, set: v => setAid( { steer: v } ) },
	brake: { label: 'Pidurdusabi', values: [ true, false ], names: [ 'Sees', 'Väljas' ], get: () => S.aid.brake, set: v => setAid( { brake: v } ) },
	box: { label: 'Käigukast', values: [ 'auto', 'semi', 'manual' ], names: [ 'Automaat', 'Poolautomaat', 'Manuaal' ], get: () => S.aid.box, set: v => setAid( { box: v } ) },
	car: { label: 'Auto', get values() { return CAR_SPECS.filter( c => carOpen( c.id ) ).map( c => c.id ); }, get names() { return CAR_SPECS.filter( c => carOpen( c.id ) ).map( c => c.name ); }, get: () => S.car, set: v => selectCar( v ) },
	color: { label: 'Värv', values: [ 0, 1, 2, 3, 4, 'x' ], names: [ 'Tehase', 'Värv 2', 'Värv 3', 'Värv 4', 'Värv 5', 'Oma' ], get: () => typeof S.colors[ S.car ] === 'string' ? 'x' : S.colors[ S.car ] || 0, set: v => { setPaint( v === 'x' ? $( 'g-color' ).value : v ); } },
	rim: { label: 'Veljed', values: [ 0, 1, 2, 3, 4, 5 ], names: [ 'Tehase', 'Mustad', 'Kuldsed', 'Valged', 'Punased', 'Sinised' ], get: () => S.rims[ S.car ] || 0, set: v => { S.rims[ S.car ] = v; store.set( 'rims', S.rims ); applyRims(); } },
	height: { label: 'Kõrgus', values: [ 0, 1, 2 ], names: [ 'Tehase', 'Madal', 'Väga madal' ], get: () => S.height, set: v => { S.height = v; store.set( 'height', v ); applyTune(); } },
	exhaust: { label: 'Summuti', values: [ 0, 1 ], names: [ 'Tehase', 'Sport' ], get: () => S.exhaust, set: v => { S.exhaust = v; store.set( 'exhaust', v ); applyTune(); } },
	place: { label: 'Koht', values: PLACES.map( ( _, i ) => i ), names: PLACES.map( p => p.name ), get: () => S.place, set: v => { S.place = v; store.set( 'place', v ); if ( ! started ) return; if ( inMenu ) { game.stop(); goPlace( v ); } else pendingPlace = v; } },
	cam: { label: 'Kaamera', values: CAM_ORDER, names: CAM_ORDER.map( i => CAMS[ i ].name ), get: () => S.cam, set: v => { S.cam = v; store.set( 'camv', v ); } },
	cfov: { label: 'Salongi vaateväli', values: [ 52, 57, 62, 67, 72, 78 ], names: [ '52°', '57°', '62°', '67°', '72°', '78°' ], get: () => S.cfov, set: v => { S.cfov = v; store.set( 'cfov', v ); } },
	tilt: { label: 'Kaamera kallutus', values: [ 1, 0 ], names: [ 'Kurvi sisse', 'Väljas' ], get: () => S.tilt, set: v => { S.tilt = v; store.set( 'tilt', v ); } },
	susp: { label: 'Vedrustus', values: [ 0, 1, 2 ], names: SUSP.map( x => x.name ), get: () => S.susp, set: v => { S.susp = v; store.set( 'susp', v ); } },
	rush: { label: 'Kiiruseefektid', values: [ 0, 1, 2 ], names: [ 'Väljas', 'Kerge', 'Tugev' ], get: () => S.rush, set: v => { S.rush = v; store.set( 'rush', v ); } },
	tacho: { label: 'Tahhomeeter', values: [ 0, 1 ], names: [ 'Analoog', 'Digiriba' ], get: () => S.tacho, set: v => { S.tacho = v; store.set( 'tacho', v ); applyTacho(); } },
	lang: { label: 'Keel', values: [ 'et', 'en' ], names: [ 'Eesti', 'English' ], get: () => getLang(), set: v => { setLang( v ); applyLang(); } },
	fps: { label: 'Kaadrilimiit', values: [ 'auto', 0, 120, 60 ], get names() { return [ t( 'Auto' ) + ' · ' + Math.round( pacer.fps ), 'Piiramata', '120', '60' ]; }, get: () => S.fps, set: v => { S.fps = v; store.set( 'fps', v ); pacer.setLimit( v ); } },
	// Auto: the governor (quality.js) moves the tier to hold 60 FPS; the row shows the tier in use ("Auto · Madal")
	detail: { label: 'Graafika', values: [ 'auto', 0, 1, 2, 3, 4 ], get names() { return [ t( 'Auto' ) + ' · ' + t( TIER_NAMES[ S.detail ] ), ...TIER_NAMES ]; }, get: () => S.gfx, set: v => { S.gfx = v; store.set( 'gfx', v ); governor.cap = 0; governor.trial = null; if ( v !== 'auto' ) setTier( v, 'hand' ); else { const k = store.get( 'gfxtier', null ); setTier( TIERS[ k ] ? k : guessTier( GPU, isTouch ), 'hand' ); governor.settle( 2 ); } } },
	engsnd: { label: 'Mootorihääl', values: [ 'synth', 'rec' ], names: [ 'Mootorimudel', 'Salvestis' ], get: () => S.engsnd, set: v => { S.engsnd = v; store.set( 'engsnd3', v ); audio.setCar( S.car ); } },
	turbo: { label: 'Turbohääl', values: [ 0, 1, 2 ], names: [ 'Vaikne', 'Tavaline', 'Valju' ], get: () => S.turbo, set: v => { S.turbo = v; store.set( 'turbosnd', v ); } },
	sfx: { label: 'Mänguheli', values: [ 0, 0.25, 0.5, 0.75, 1 ], names: [ 'Väljas', '25%', '50%', '75%', '100%' ], get: () => S.sfx, set: v => { S.sfx = v; store.set( 'sfx', v ); audio.unlock(); audio.sfxLevel(); } },
	music: { label: 'Muusika', values: [ 0, 0.25, 0.5, 0.75, 1 ], names: [ 'Väljas', '25%', '50%', '75%', '100%' ], get: () => S.music, set: v => { S.music = v; store.set( 'music', v ); audio.unlock(); audio.musicLevel(); } },
};
// analytics: every settings change by hand (the aids, car and colour report themselves)
for ( const k of [ 'rim', 'height', 'exhaust', 'place', 'cam', 'cfov', 'tilt', 'susp', 'rush', 'tacho', 'fps', 'detail', 'sfx', 'music', 'engsnd', 'turbo' ] ) {

	const o = OPTS[ k ], set = o.set;
	o.set = v => { set( v ); track( 'set', k, k === 'place' ? PLACES[ v ] && PLACES[ v ].name !== 'Kodu' ? PLACES[ v ].name : 'other' : v ); };

}
let pendingPlace = null;
// the aid preset and every single aid: a change applies at once, the preset row shows "Kohandatud" when it no longer matches
function setAid( a ) {

	S.aid = { ...S.aid, ...a };
	store.set( 'aid', S.aid );
	prefsChanged();
	track( 'set', 'aid', presetOf( S.aid ) );
	const ks = Object.keys( a ); if ( ks.length === 1 ) track( 'set', 'aid.' + ks[ 0 ], a[ ks[ 0 ] ] ); // one aid switched by hand
	vehicle.setAssist( S.aid );
	refreshUI();

}

// The car's physics (the driving model on a Jolt body, jolt-vehicle.js + drive.js) needs Jolt's WASM: it is fetched as
// the page starts and the loading screen waits for it (`physReady`). Until `vehicle.sim` is set the car stands still.
function startPhysics( tries = 3 ) {

	return loadJolt().then( () => { vehicle.sim = new JoltSim( vehicle ); } ).catch( e => {

		console.error( e );
		if ( tries > 1 ) return new Promise( r => setTimeout( r, 1500 ) ).then( () => startPhysics( tries - 1 ) );
		track( 'error', 'physics', String( e && e.message || e ).slice( 0, 80 ) );
		toast( t( 'Sõidufüüsikat ei saanud laadida. Laadi leht uuesti.' ) );

	} );

}
const physReady = startPhysics();

function setPaint( v ) {

	S.colors[ S.car ] = v; store.set( 'colors', S.colors );
	track( 'paint', S.car, typeof v === 'string' ? 'own' : v );
	for ( const c of [ car, showCar ] ) if ( c && c.id === S.car ) { if ( typeof v === 'string' ) c.setHex( v ); else c.setColor( v ); }

}

const RIMS = [ null, 0x141416, 0xc9a13b, 0xf0f0ee, 0xb81d24, 0x2456c8 ];
function applyRims() { for ( const c of [ car, showCar ] ) if ( c && ( c !== car || c.id === S.car ) ) c.setRim( RIMS[ S.rims[ c.id || S.car ] || 0 ] ); }

const DROP = [ 0, 0.045, 0.08 ];
let showDrop = 0, showDropNow = 0;
function applyRide() {

	// a car comes down only as far as its arches leave room for the wheels (car.js lowRoom / showRoom): lowered further, the
	// tyres stood up through the wings
	const room = car && car.id === S.car && car.real ? car.lowRoom : DROP[ S.height ];
	vehicle.rest = 0.3 - Math.min( DROP[ S.height ], room );
	showDrop = DROP[ S.height ];

}
function applyTune() {

	applyRide();
	vehicle.popK = S.exhaust ? 2.2 : 1;
	audio.exhaust = S.exhaust;

}

// How each option is drawn: cyc = value with arrows, seg = every value as a button, sw = colour chips, slider = a volume slider.
const UI = { model: 'seg', phys: 'seg', aid: 'seg', abs: 'seg', tc: 'seg', esc: 'seg', steer: 'seg', brake: 'seg', box: 'seg', car: 'cyc', color: 'sw', rim: 'sw', height: 'seg', exhaust: 'seg', place: 'cyc', cam: 'cyc', cfov: 'cyc', tilt: 'seg', susp: 'seg', rush: 'seg', tacho: 'seg', fps: 'seg', detail: 'cyc', sfx: 'slider', music: 'slider' };
const muteMem = {};
const pctText = v => v <= 0 ? t( 'Väljas' ) : Math.round( v * 100 ) + '%';

function cycle( key, d ) {

	const o = OPTS[ key ];
	if ( UI[ key ] === 'slider' ) { o.set( Math.max( 0, Math.min( 1, Math.round( ( o.get() + d * 0.1 ) * 20 ) / 20 ) ) ); refreshUI(); return; }
	const vals = o.cycle || o.values;
	const i = vals.indexOf( o.get() );
	o.set( vals[ i < 0 ? ( d > 0 ? 0 : vals.length - 1 ) : ( i + d + vals.length ) % vals.length ] );
	refreshUI();

}

// a volume row pressed with A / ENTER / a click on its name: mute it, or bring back the level it had
function toggleMute( key ) {

	const o = OPTS[ key ], v = o.get();
	if ( v > 0 ) { muteMem[ key ] = v; o.set( 0 ); } else o.set( muteMem[ key ] || 0.5 );
	refreshUI();

}

function rowClick( key, e ) {

	const o = OPTS[ key ], b = e.target.closest( '[data-i]' ), a = e.target.closest( '[data-d]' );
	if ( b ) { o.set( o.values[ + b.dataset.i ] ); refreshUI(); return; }
	if ( UI[ key ] === 'slider' ) { toggleMute( key ); return; }
	cycle( key, a ? + a.dataset.d : 1 );

}

function buildOpts( el, keys ) {

	el.innerHTML = '';
	for ( const k of keys ) {

		const o = OPTS[ k ], ui = UI[ k ] || 'cyc', row = document.createElement( 'div' );
		row.className = 'opt nav t-' + ui;
		row.dataset.opt = k;
		row.tabIndex = 0;
		if ( ui === 'cyc' ) row.innerHTML = '<span></span><div class="val"><i data-d="-1">‹</i><em></em><i data-d="1">›</i></div>';
		else if ( ui === 'seg' ) row.innerHTML = '<span></span><div class="seg">' + o.values.map( ( _, i ) => `<button class="sg" data-i="${i}"></button>` ).join( '' ) + '</div>';
		else if ( ui === 'sw' ) row.innerHTML = '<span></span><b class="cur"></b><div class="sws">' + o.values.map( ( _, i ) => `<button class="swc" data-i="${i}"></button>` ).join( '' ) + '</div>';
		else row.innerHTML = '<span></span><em class="pct"></em><input type="range" min="0" max="100" step="5">';
		row.onclick = e => rowClick( k, e );
		if ( ui === 'slider' ) {

			const inp = row.querySelector( 'input' );
			inp.oninput = () => { o.set( inp.value / 100 ); refreshUI(); };
			inp.onclick = e => e.stopPropagation();
			inp.onkeydown = e => e.stopPropagation();

		}

		el.append( row );

	}

}

const AIDS = [ 'model', 'aid', 'abs', 'tc', 'esc', 'steer', 'brake', 'box' ];
buildOpts( $( 'maids' ), AIDS );
buildOpts( $( 'mopts' ), isTouch ? [ 'cam', 'tilt', 'susp', 'rush', 'tacho' ] : [ 'cam', 'cfov', 'tilt', 'susp', 'rush', 'tacho' ] );
buildOpts( $( 'msound' ), [ 'music', 'sfx', 'engsnd', 'turbo' ] );
buildOpts( $( 'mgfx' ), [ 'lang', 'detail', 'fps' ] );
buildOpts( $( 'paids' ), AIDS );
buildOpts( $( 'pdrive' ), isTouch ? [ 'cam', 'tilt', 'rush', 'tacho' ] : [ 'cam', 'cfov', 'tilt', 'rush', 'tacho' ] );
buildOpts( $( 'popts' ), [ 'car', 'color', 'rim', 'height', 'susp', 'exhaust' ] );
buildOpts( $( 'pgfx' ), [ 'lang', 'detail', 'fps' ] );
buildOpts( $( 'psound' ), [ 'music', 'sfx', 'engsnd', 'turbo' ] );
buildOpts( $( 'hopts' ), [ 'place' ] );
buildOpts( $( 'gopts-c' ), [ 'color' ] );
buildOpts( $( 'gopts-w' ), [ 'rim' ] );
buildOpts( $( 'gopts' ), [ 'height', 'susp', 'exhaust' ] );

// the garage: every car on one grid, no groups to open (Martin, 9 Dec 2026: the cars were hidden in three tabs). Each card
// says which progression it belongs to (from the start, the XP road with its level, the Tallinn badges with their count).
// Order: the cars open from the start, then the XP road by level, then the badge cars by count.
const groupOf = id => levelFor( id ) ? 'xp' : UNLOCKS.some( u => u.id === id ) ? 'badge' : SECRET_CARS.has( id ) ? 'secret' : 'own';
const GORDER = { own: 0, xp: 1, badge: 2, secret: 3 };
const garageCars = () => CAR_SPECS.filter( c => ! isHidden( c.id ) ).map( ( c, i ) => ( { id: c.id, i } ) )
	.sort( ( a, b ) => ( GORDER[ groupOf( a.id ) ] - GORDER[ groupOf( b.id ) ] ) || ( levelFor( a.id ) - levelFor( b.id ) ) || ( needFor( a.id ) - needFor( b.id ) ) || a.i - b.i )
	.map( c => c.id );
for ( const spec of CAR_SPECS ) {

	const b = document.createElement( 'button' );
	b.className = 'gcard nav';
	b.dataset.car = spec.id;
	b.dataset.drive = spec.drive;
	b.innerHTML = `<img src="./cars/${spec.id}.webp" alt="" loading="lazy"><b>${spec.name}</b><em class="gtrk"></em><span class="ui-bar"><i></i></span>`;
	// a click picks the car; a second click (A again) on the car already picked drives it
	b.onclick = () => { if ( b.getAttribute( 'aria-pressed' ) === 'true' && carOpen( spec.id ) ) return garageGo(); garagePick( spec.id ); focusOn( b ); };
	b._peek = () => garagePick( spec.id ); // the pad or the arrows on a card show that car at once
	$( 'gcars' ).append( b );

}
// the info panel and the loading picture keep above the grid, however many rows it wraps into
if ( window.ResizeObserver ) new ResizeObserver( () => $( 'v-garage' ).style.setProperty( '--gch', $( 'gfleet' ).offsetHeight / ( parseFloat( getComputedStyle( document.documentElement ).fontSize ) || 14 ) + 'rem' ) ).observe( $( 'gfleet' ) );
// v2 menu (11 Dec 2026): the left panel shows one category at a time (paint, setup), the fleet filters by drive layout
function setGarageCat( k ) {

	// a car with its own livery has no paint or wheel page: its setup shows
	if ( $( 'v-garage' ).classList.contains( 'fixed' ) ) k = 'setup';
	$( 'v-garage' ).dataset.gc = k;
	for ( const b of $( 'g-cat' ).children ) { const on = b.dataset.c === k; b.classList.toggle( 'on', on ); b.setAttribute( 'aria-selected', on ); }
	for ( const sec of document.querySelectorAll( '#v-garage .panel .sec[data-c]' ) ) sec.classList.toggle( 'gc-off', sec.dataset.c !== k );

}
for ( const b of $( 'g-cat' ).children ) b.addEventListener( 'click', () => store.set( 'gcat', b.dataset.c ) );
for ( const b of $( 'g-cat' ).children ) b.onclick = () => setGarageCat( b.dataset.c );
function setGarageFilter( f ) { $( 'gcars' ).dataset.f = f; for ( const b of $( 'gf-chips' ).children ) b.setAttribute( 'aria-pressed', b.dataset.f === f ); }
for ( const b of $( 'gf-chips' ).children ) b.onclick = () => setGarageFilter( b.dataset.f );
function sortGarage() { const g = $( 'gcars' ); for ( const id of garageCars() ) g.append( g.querySelector( `[data-car="${id}"]` ) ); for ( const b of g.querySelectorAll( '.gcard' ) ) b.style.display = isHidden( b.dataset.car ) ? 'none' : ''; }
sortGarage();
setGarageCat( [ 'paint', 'wheels', 'setup' ].includes( store.get( 'gcat', 'paint' ) ) ? store.get( 'gcat', 'paint' ) : 'paint' );
setGarageFilter( 'all' );
// The garage opened from a drive (pause menu or results screen): driving off, or Back, puts you straight back on the
// street where you stopped, with the car you picked. From the main menu the button starts the drive as before.
let garageFromDrive = false;
function garageGo() { if ( ! carOpen( viewId() ) ) return; if ( viewId() !== S.car ) selectCar( viewId() ); garageFromDrive ? resumeDrive() : startGame(); }
function resumeDrive() { garageFromDrive = false; startGame( { resume: true } ); }
function openGarageFromDrive() { openMenu(); showView( 'garage' ); garageFromDrive = true; refreshUI(); focusContent(); }
$( 'g-go' ).onclick = garageGo;
// garage: an open car becomes the one you drive, a locked one is only shown (with what is still missing)
function garagePick( id ) {

	if ( carOpen( id ) ) selectCar( id );
	else { gview = id; track( 'set', 'peek', id ); refreshUI(); }
	warmGarage();

}
const DRIVE = { awd: '4WD', fwd: 'FWD', rwd: 'RWD' };
const TAGS = { rally: '4WD · Turbo · Boxer 2.2', touring: 'Esivedu · Turbo · 5 silindrit', coupe: 'Tagavedu · S14 2.3', sierra: 'Tagavedu · Turbo · Cosworth YB 2.0', porsche: 'Tagavedu · Turbo · Bokser-6 3.0', evo: '4WD · Turbo · 4G63 2.0', zx: 'Tagavedu · Biturbo · V6 3.0',
	celica: '4WD · Turbo · 3S-GTE 2.0', r34: '4WD · Biturbo · RB26DETT 2.6', gryaris: '4WD · Turbo + hübriid · 1.6', f40: 'Tagavedu · Biturbo · V8 2.9' };
const DESCS = {
	rally: 'Ralli MM-i tiitlite auks tehtud piiratud seeria 1998. aastast. Lai WRC-kere, kuldsed veljed ja 2,2-liitrine turbo-boxer. Nelikvedu haarab igal pinnal, kõige kodusem kitsastel vanalinna tänavatel.',
	touring: 'Tolle aja kõige kiirem Volvo universaal (1995), mille arendusse panustas ka Porsche. 2,3-liitrine viiesilindriline turbo. Esivedu ja suur pöördemoment teevad temast sirgete kuninga, aga kurvi tuleb sõita ettevaatlikult.',
	coupe: 'Ringrajasõidu jaoks sündinud homologatsiooniauto: kastilised poritiivad ja kõrgete pööretega neljasilindriline S14. Kerge, täpne ja tagaveoline, ehk loodud driftimiseks.',
	sierra: 'Grupp A ringrajasõidu homologatsiooniauto 1987. aastast, tehti vaid 500 tükki. Cosworthi kahe-liitrine turbo, suur tagatiib ja tagavedu: kui turbo ärkab, tahab tagumine ots küljele minna.',
	porsche: 'Esimene Porsche 911 Turbo (930) aastast 1975, oma aja kiireim auto Saksamaal. Mootor on taga, turbo tuleb hilja ja järsult ning vaid neli käiku. Kiire ja metsik, sõida austusega.',
	evo: 'Tommi Mäkineni neljanda järjestikuse ralli MM-tiitli auks tehtud eriseeria (1999). Kahe-liitrine 4G63 turbo, nelikvedu ja aktiivne tagadiferentsiaal, mis aitab ninal kurvi keerata. Madalam, teravam ja kiirem kui tavaline Evo, kitsastel tänavatel raske kinni püüda.',
	zx: 'Nissani 1989. aasta superauto: kolmeliitrine kaksikturboga V6, 280 hj ja tagavedu. Raske ja stabiilne suurel kiirusel, aga kui mõlemad turbod puhuvad, tahab tagumine ots ise kurvi keerata.',
	celica: 'Carlos Sainzi 1992. aasta maailmameistri auto Castroli värvides. Kahe-liitrine turbo 3S-GTE, püsiv nelikvedu ja lühikesed käigud: kruusal kodus, linnas kiire ja andestav. Avaneb 25 Tallinna märgiga.',
	r34: 'Briani hõbe-sinine Skyline filmist 2 Fast 2 Furious. Legendaarne RB26DETT kaksikturbo ja ATTESA nelikvedu, mis saadab jõu tavaliselt taha ja aitab alles libisedes ette. Raske, aga pidamatult kiire. Avaneb 50 Tallinna märgiga.',
	gryaris: 'Toyota 2023. aasta Rally1 tehaseauto: 1,6-liitrine turbo pluss hübriidvõimendus, kokku üle 500 hj, nelikvedu ja järjestikkast. Mängu kõige teravam ja haardvam auto. Avaneb 75 Tallinna märgiga.',
	f40: 'Liberty Walki laiakereline Ferrari F40: 2,9-liitrine kaksikturbo V8, umbes 1250 kg ja tagavedu. Turbo tuleb sisse nagu lüliti, nii et gaasipedaaliga tuleb olla õrn. Mängu tipp, avaneb kõigi 100 Tallinna märgiga.',
};
const hex6 = n => '#' + n.toString( 16 ).padStart( 6, '0' );
function refreshUI() {

	for ( const row of document.querySelectorAll( '.opt[data-opt]' ) ) {

		const k = row.dataset.opt, o = OPTS[ k ], ui = UI[ k ] || 'cyc', cur = o.get(), idx = o.values.indexOf( cur );
		row.firstElementChild.textContent = t( o.label );
		if ( ui === 'cyc' ) row.querySelector( 'em' ).textContent = t( o.names[ idx ] ?? '' );
		else if ( ui === 'seg' ) row.querySelectorAll( '.sg' ).forEach( ( b, i ) => { b.textContent = t( o.names[ i ] ); b.setAttribute( 'aria-pressed', i === idx ); } );
		else if ( ui === 'sw' ) {

			const base = k === 'color' ? carColors( S.car ) : RIMS;
			row.querySelectorAll( '.swc' ).forEach( ( b, i ) => {

				const c = base[ i ], name = t( o.names[ i ] );
				b.setAttribute( 'aria-pressed', i === idx ); b.setAttribute( 'aria-label', name ); b.title = name;
				if ( typeof c === 'number' ) { b.className = 'swc'; b.style.background = hex6( c ); b.textContent = ''; }
				else if ( c === null ) { b.className = 'swc txt'; b.style.background = ''; b.textContent = name; }
				else { b.className = 'swc'; b.style.background = 'conic-gradient(#e0442e,#f4c27a,#6fd6ff,#7a5cff,#e0442e)'; b.textContent = ''; }

			} );
			row.querySelector( '.cur' ).textContent = t( o.names[ idx ] ?? '' );

		} else {

			const inp = row.querySelector( 'input' ), v = Math.round( cur * 100 );
			if ( document.activeElement !== inp || + inp.value !== v ) inp.value = v;
			inp.style.setProperty( '--p', v + '%' );
			inp.setAttribute( 'aria-label', t( o.label ) );
			row.querySelector( '.pct' ).textContent = pctText( cur );

		}

	}

	if ( menuView !== 'garage' ) gview = null;
	const vid = viewId(), nF = tokensFound(), nAll = tokensAll();
	for ( const b of document.querySelectorAll( '.gcard' ) ) {

		const id = b.dataset.car, open = carOpen( id ), sp = specOf( id );
		b.setAttribute( 'aria-pressed', id === vid );
		b.classList.toggle( 'locked', ! open );
		// the progression the car belongs to, on every card, open or not
		const g = groupOf( id ), tk = b.querySelector( '.gtrk' );
		tk.className = 'gtrk ' + g + ( open ? ' open' : '' );
		tk.textContent = g === 'xp' ? `XP · ${t( 'tase' )} ${levelFor( id )}` : g === 'badge' ? `${t( 'Märgid' )} · ${needFor( id, nAll )}` : g === 'secret' ? t( 'Salajane' ) : t( 'Algusest' );
		b.title = `${sp.name} · ${sp.hp} ${t( 'hj' )} · ${DRIVE[ sp.drive ]}`;
		// the next car to open in its group shows how far it is
		const nextUp = ! open && ( levelFor( id ) ? ( XP_UNLOCKS.find( u => u.lv > xp.level && specOf( u.id ) ) || {} ).id === id : ( UNLOCKS.find( u => nF < needFor( u.id, nAll ) && specOf( u.id ) ) || {} ).id === id );
		const br = b.querySelector( '.ui-bar' );
		br.style.visibility = nextUp ? '' : 'hidden';
		br.classList.toggle( 'collect', ! levelFor( id ) );
		if ( nextUp ) br.firstChild.style.width = Math.min( 100, ( levelFor( id ) ? xp.total / xpFor( levelFor( id ) ) : nF / needFor( id, nAll ) ) * 100 ) + '%';

	}

	$( 'g-go' ).textContent = t( garageFromDrive ? 'Sõida edasi' : 'Sõida selle autoga' );
	$( 'gf-n' ).textContent = `${CAR_SPECS.filter( c => carOpen( c.id ) ).length} / ${CAR_SPECS.filter( c => ! isHidden( c.id ) ).length} ${t( 'avatud' )}`;
	$( 'g-carname' ).textContent = specOf( S.car ).name;

	const lockv = ! carOpen( vid );
	$( 'v-garage' ).classList.toggle( 'lockv', lockv );
	$( 'v-garage' ).classList.toggle( 'fixed', carFixed( vid ) );
	setGarageCat( carFixed( vid ) ? 'setup' : [ 'paint', 'wheels', 'setup' ].includes( store.get( 'gcat', 'paint' ) ) ? store.get( 'gcat', 'paint' ) : 'paint' );
	document.body.classList.toggle( 'carfixed', carFixed( S.car ) );
	if ( lockv && levelFor( vid ) ) {

		const L = levelFor( vid ), need = xpFor( L );
		$( 'gl-txt' ).textContent = `${t( 'Tase' )} ${xp.level} / ${L}`;
		$( 'gl-bar' ).style.width = Math.min( 100, xp.total / need * 100 ) + '%';
		$( 'gl-sub' ).textContent = t( 'Veel %n XP-d. XP-d annavad sõidetud kilomeetrid, driftid, hüpped, võidusõidud, rekordid, märgid ja vaatekohad.' ).replace( '%n', ( need - xp.total ).toLocaleString( 'et-EE' ) );

	} else if ( lockv ) {

		const need = needFor( vid, nAll );
		$( 'gl-txt' ).textContent = `${nF} / ${need} ${t( 'Tallinna märki' )}`;
		$( 'gl-bar' ).style.width = Math.min( 100, nF / need * 100 ) + '%';
		$( 'gl-sub' ).textContent = t( 'Veel %n märki puudu. Märgid hõljuvad üle linna, minikaardile ilmuvad nad 300 m kauguselt.' ).replace( '%n', need - nF );

	}

	const sp = specOf( vid );
	$( 'ci-name' ).textContent = sp.name;
	$( 'ci-tag' ).textContent = t( TAGS[ sp.id ] );
	$( 'ci-desc' ).textContent = t( DESCS[ sp.id ] || '' );
	$( 'ci-hp' ).textContent = sp.hp;
	$( 'ci-kg' ).textContent = sp.mass;
	$( 'ci-rpm' ).textContent = sp.redline;
	$( 'ci-drive' ).textContent = DRIVE[ sp.drive ];
	// a car you do not drive yet is measured against the one you do
	const mine = specOf( S.car ), sg = n => ( n > 0 ? '+' : '−' ) + Math.abs( n );
	$( 'ci-cmp' ).textContent = vid === S.car ? '' : `${t( 'Võrreldes sinu autoga' )} (${mine.name}): ${sg( sp.hp - mine.hp )} ${t( 'hj' )}, ${sg( sp.mass - mine.mass )} kg${sp.drive !== mine.drive ? ', ' + DRIVE[ sp.drive ] : ''}`;
	const mx = k => Math.max( ...CAR_SPECS.map( c => c[ k ] ) );
	$( 'cb-hp' ).style.width = sp.hp / mx( 'hp' ) * 100 + '%'; $( 'cb-kg' ).style.width = sp.mass / mx( 'mass' ) * 100 + '%'; $( 'cb-rpm' ).style.width = sp.redline / mx( 'redline' ) * 100 + '%';
	$( 'go-sub' ).textContent = sp.name + ' · ' + t( PLACES[ S.place ].name );
	$( 'u-sound' ).classList.toggle( 'off', S.music <= 0 && S.sfx <= 0 );
	for ( const v of document.querySelectorAll( '[data-mp] .vl' ) ) { v.value = Math.round( S.music * 100 ); v.style.setProperty( '--p', S.music * 100 + '%' ); }
	if ( inMenu && ( menuView === 'garage' || showCar ) && ( ! showCar || showCar.id !== viewId() ) ) makeShowCar();
	const cv = S.colors[ S.car ];
	if ( typeof cv === 'string' ) $( 'g-color' ).value = cv;
	try { $( 'g-plate' ).value = localStorage.getItem( 'tsoit2.plate.' + S.car ) || ''; } catch { /* private mode */ }

}

// ---------- menu navigation with keyboard / gamepad ----------
// One focus list for the menu (or the pause menu): every .nav element that is on screen. A race in the list shows
// its preview in the detail pane as soon as it is focused (desktop); on a phone the detail is a page of its own.
let focusIdx = 0;
let intro = null; // the race, place or record shown in the detail pane of the races screen
const isNarrow = () => document.body.classList.contains( 'nrw' );
const isShown = el => el.offsetParent !== null;
function navRoot() {

	if ( hub && hub.open ) return $( 'results' );
	if ( paused ) return $( 'pause' );
	if ( ! inMenu ) return null;
	if ( document.body.classList.contains( 'detail-open' ) ) return $( menuView === 'boards' ? 'lb-detail' : 'ev-detail' );
	return $( 'menu' );

}

// The focus box: one loud frame around the thing the arrows, the stick or the D-pad are on. It is drawn over everything and
// slides from item to item, so the eye can follow it. Shown while the keyboard or the pad steers (`navKeys( true )`); the
// mouse and touch put it away.
const focusBox = $( 'focusbox' );
let navOn = false;
function navKeys( on ) { if ( on !== navOn ) { navOn = on; document.body.classList.toggle( 'navkeys', on ); } }
addEventListener( 'pointermove', e => { if ( navOn && ( Math.abs( e.movementX ) + Math.abs( e.movementY ) > 3 || e.pointerType === 'touch' ) ) navKeys( false ); } );
addEventListener( 'pointerdown', () => navKeys( false ) );
( function trackFocus() {

	requestAnimationFrame( trackFocus );
	const root = navOn && ( inMenu || paused ) ? navRoot() : null, el = root && root.querySelector( '.nav.focus' );
	if ( ! el ) { focusBox.classList.remove( 'on' ); return; }
	const r = el.getBoundingClientRect(), g = Math.max( 3, innerHeight * 0.005 );
	focusBox.style.transform = `translate(${( r.left - g ).toFixed( 1 )}px,${( r.top - g ).toFixed( 1 )}px)`;
	focusBox.style.width = ( r.width + g * 2 ).toFixed( 1 ) + 'px'; focusBox.style.height = ( r.height + g * 2 ).toFixed( 1 ) + 'px';
	if ( ! focusBox.classList.contains( 'on' ) ) { focusBox.style.transition = 'none'; focusBox.classList.add( 'on' ); void focusBox.offsetWidth; focusBox.style.transition = ''; }

} )();

// a text field in the menu: typing stays in the field, up / down move on to the next thing, Escape lets go of the field
function fieldKey( e ) {

	if ( e.code === 'ArrowUp' || e.code === 'ArrowDown' ) { e.target.blur(); return; }
	if ( e.code === 'Escape' ) e.target.blur();
	e.stopPropagation();

}

function navItems() { const root = navRoot(); return root ? [ ...root.querySelectorAll( '.nav' ) ].filter( isShown ) : []; }

function moveFocus( d ) {

	const items = navItems();
	if ( ! items.length ) return;
	focusIdx = ( focusIdx + d + items.length ) % items.length;
	for ( const el of document.querySelectorAll( '.nav.focus' ) ) el.classList.remove( 'focus' ); // also marks left on things since hidden
	items[ focusIdx ].classList.add( 'focus' );
	const el = items[ focusIdx ];
	el.scrollIntoView( { block: 'nearest', inline: 'nearest' } );
	if ( d && el._peek && ! isNarrow() ) el._peek();

}

// Up, down, left, right go to the nearest thing in that direction on the screen (not the next one in document order): the
// item whose near edge is closest, and of those the one most in line with where the focus is now.
function moveDir( dx, dy ) {

	const items = navItems(), cur = items[ focusIdx ];
	if ( ! cur || ! cur.classList.contains( 'focus' ) ) return moveFocus( 0 );
	// the garage: up from the car grid goes straight to the drive button (Martin, 9 Dec 2026: changing car must be quick)
	if ( dy < 0 && cur.dataset.car && menuView === 'garage' && isShown( $( 'g-go' ) ) ) return focusOn( $( 'g-go' ) );
	const a = cur.getBoundingClientRect();
	let best = null, bc = Infinity;
	for ( const el of items ) {

		if ( el === cur ) continue;
		const b = el.getBoundingClientRect();
		if ( ! b.width || ! b.height ) continue;
		const gap = dx > 0 ? b.left - a.right : dx < 0 ? a.left - b.right : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
		if ( gap < - Math.min( dx ? a.width : a.height, dx ? b.width : b.height ) * 0.5 ) continue; // not in that direction
		const off = dx ? Math.max( 0, Math.max( a.top, b.top ) - Math.min( a.bottom, b.bottom ) ) : Math.max( 0, Math.max( a.left, b.left ) - Math.min( a.right, b.right ) );
		const mid = dx ? Math.abs( ( a.top + a.bottom ) - ( b.top + b.bottom ) ) / 2 : Math.abs( ( a.left + a.right ) - ( b.left + b.right ) ) / 2;
		const cost = Math.max( 0, gap ) + off * 4 + ( off ? 80 : 0 ) + mid * 0.15;
		if ( cost < bc ) { bc = cost; best = el; }

	}

	if ( ! best ) return;
	focusOn( best );
	if ( best._peek && ! isNarrow() ) best._peek();

}

function focusOn( el ) { const items = navItems(); focusIdx = Math.max( 0, items.indexOf( el ) ); moveFocus( 0 ); }

// where the focus starts when a screen opens: the thing the screen is about, not the tabs above it
function focusContent() {

	const scr = document.querySelector( '#menu .screen.on' );
	if ( ! scr ) return moveFocus( 0 );
	const list = [ ...scr.querySelectorAll( '.nav' ) ].filter( isShown );
	const el = menuView === 'garage' ? scr.querySelector( '.gcard[aria-pressed=true]' ) : list.find( e => e.getAttribute( 'role' ) !== 'tab' ) || list[ 0 ];
	focusOn( el );

}

function navSide( d ) {

	const el = navItems()[ focusIdx ];
	if ( ! el ) return;
	if ( el._side ) return el._side( d ); // a row that handles left / right itself (the controller page's sliders)
	if ( el.closest( '.mplayer, .hub-tiles, .cr-cars, .cr-grid, .rs-acts, #ev-list, .hub-main' ) ) return moveDir( d, 0 );
	if ( el.dataset.opt ) return cycle( el.dataset.opt, d );
	if ( el.closest( '#tabs, #util' ) ) return moveDir( d, 0 ); // the top bar: the frame only moves, A / Enter opens the section
	if ( el.getAttribute( 'role' ) === 'tab' ) {

		const tabs = [ ...el.parentElement.querySelectorAll( '[role=tab]' ) ].filter( isShown ), n = tabs[ tabs.indexOf( el ) + d ];
		if ( n ) { n.click(); focusOn( n ); } else moveDir( d, 0 );
		return;

	}

	if ( el.classList.contains( 'disc' ) ) return moveDir( d, 0 ); // the free-roam tile beside the discipline tabs
	if ( el.dataset.car ) return moveDir( d, 0 ); // the car grid: the card reached shows its car (_peek)
	// races and leaderboards: right goes from the list to the detail, left comes back
	const md = el.closest( '.md-list, .md-detail' );
	if ( md && md.classList.contains( 'md-list' ) && d > 0 ) { const x = [ ...md.parentElement.querySelector( '.md-detail' ).querySelectorAll( '.nav' ) ].filter( isShown ).find( e => ! e.classList.contains( 'dback' ) ); if ( x ) focusOn( x ); }
	else if ( md && md.classList.contains( 'md-detail' ) && d < 0 ) { const s = md.parentElement.querySelector( '.md-list [aria-pressed=true]' ); if ( s ) focusOn( s ); }

}

function navOk() { const el = navItems()[ focusIdx ]; if ( el ) el.click(); }

// Q / E, LB / RB: the next tab of the screen (race kind, leaderboard group, settings page)
function cycleTabs( d ) {

	let list = null;
	if ( paused ) list = pauseAt === 'settings' ? $( 'ps-tabs' ) : null;
	else if ( inMenu ) list = { modes: $( 'ev-tabs' ), boards: $( 'lb-tabs' ), settings: $( 'st-tabs' ) }[ menuView ] || null;
	if ( ! list || ! isShown( list ) ) return;
	const tabs = [ ...list.querySelectorAll( '[role=tab]' ) ], i = Math.max( 0, tabs.findIndex( b => b.getAttribute( 'aria-selected' ) === 'true' ) );
	tabs[ ( i + d + tabs.length ) % tabs.length ].click();

}

// tabs: list = the tablist, panes = { tab id: element }. Returns a function that selects a tab by id.
function initTabs( list, panes, onSel ) {

	const sel = id => {

		for ( const b of list.querySelectorAll( '[role=tab]' ) ) b.setAttribute( 'aria-selected', b.dataset.t === id );
		for ( const [ k, el ] of Object.entries( panes ) ) el.classList.toggle( 'on', k === id );
		if ( onSel ) onSel( id );

	};

	list.addEventListener( 'click', e => { const b = e.target.closest( '[role=tab]' ); if ( b && b.dataset.t ) sel( b.dataset.t ); } );
	return sel;

}

// ---------- music player (the pause menu and the sound settings) ----------
// One markup for all of them; the HUD player (#mp) has the size button and the resize corner on top.
const svg = ( d, line ) => `<svg viewBox="0 0 24 24" ${line ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"' : 'fill="currentColor"'} aria-hidden="true">${d}</svg>`;
const MPI = {
	prev: svg( '<path d="M5 5h2.5v14H5zM20 5v14L9 12z"/>' ),
	next: svg( '<path d="M16.5 5H19v14h-2.5zM4 5l11 7-11 7z"/>' ),
	play: svg( '<path d="M7 4l13 8-13 8z"/>' ),
	pause: svg( '<path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/>' ),
	shuf: svg( '<path d="M3 7h3.5l7 10H20M17 14l3 3-3 3M3 17h3.5l2-2.8M12.2 9.6L13.5 7H20M17 4l3 3-3 3"/>', true ),
	list: svg( '<path d="M4 6h16M4 12h16M4 18h9"/><path d="M17 16l4 2.5-4 2.5z" fill="currentColor" stroke="none"/>', true ),
	vol: svg( '<path d="M3 9v6h4l5 4V5L7 9z"/><path d="M15.5 8.5a5 5 0 010 7" fill="none" stroke="currentColor" stroke-width="2"/>' ),
	open: svg( '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', true ),
	close: svg( '<path d="M20 10h-6V4M4 14h6v6M14 10l6-6M10 14l-6 6"/>', true ),
};
for ( const el of document.querySelectorAll( '[data-mp]' ) ) {

	const hud = el.id === 'mp', n = hud ? ' tabindex="-1"' : ' class="nav"', btn = ( a, press ) => `<button${n} data-a="${a}"${press ? ' aria-pressed="false"' : ''}>${MPI[ a ]}</button>`;
	el.innerHTML = ( hud ? '<div class="in">' : '' ) + '<img alt="" width="64" height="64"><div class="meta"><small></small><b></b></div>'
		+ '<div class="seek"><span class="t0">0:00</span><input type="range" class="sk" min="0" max="1000" value="0" tabindex="-1"><span class="t1">0:00</span></div>'
		+ '<div class="ctl">' + btn( 'shuf', true ) + btn( 'prev' ) + btn( 'play' ) + btn( 'next' ) + btn( 'list', true ) + '</div>'
		+ '<div class="vol">' + MPI.vol + '<input type="range" class="vl" min="0" max="100" step="5" tabindex="-1"></div>'
		+ '<div class="pl" data-free><h4></h4><div class="rows"></div></div>'
		+ ( hud ? '<button class="tog" data-a="size" tabindex="-1"></button></div><i class="line"></i><i class="grip"></i>' : '' );
	const sk = el.querySelector( '.sk' ), vl = el.querySelector( '.vl' );
	// the time line: the song jumps when the thumb is let go, the clock follows the thumb meanwhile
	sk.oninput = () => { sk.dataset.hold = 1; setProgress( el, sk.value / 1000, audio.mel ? audio.mel.duration : 0 ); };
	sk.onchange = () => { delete sk.dataset.hold; audio.seek( sk.value / 1000 ); sk.blur(); };
	vl.oninput = () => { OPTS.music.set( vl.value / 100 ); refreshUI(); };
	vl.onchange = () => vl.blur(); // the arrow keys go back to the car
	for ( const i of [ sk, vl ] ) { i.onkeydown = e => { e.preventDefault(); e.stopPropagation(); }; i.onclick = e => e.stopPropagation(); }
	el.querySelector( '.pl' ).addEventListener( 'wheel', e => e.stopPropagation(), { passive: true } );

}

document.addEventListener( 'click', e => {

	const b = e.target.closest( '[data-mp] button' ), el = b && b.closest( '[data-mp]' );
	if ( ! b ) return;
	audio.unlock();
	if ( el.id === 'mp' ) b.blur(); // SPACE must stay the handbrake, not press the button again
	const a = b.dataset.a;
	if ( b.dataset.f ) audio.playTrack( b.dataset.f );
	else if ( a === 'size' ) mpToggle();
	else if ( a === 'next' ) audio.nextTrack( true );
	else if ( a === 'prev' ) audio.prevTrack();
	else if ( a === 'play' ) audio.togglePlay();
	else if ( a === 'shuf' ) { audio.setShuffle( ! audio.shuffle ); toast( t( audio.shuffle ? 'Juhuslik järjestus sees' : 'Lood järjest' ) ); }
	else if ( a === 'list' ) { el.classList.toggle( 'list' ); updateMiniPlayer(); if ( el.classList.contains( 'list' ) ) { const on = el.querySelector( '.pl .on' ); if ( on ) on.scrollIntoView( { block: 'nearest' } ); } }

} );

function setPaused( on ) {

	if ( hub && hub.open ) { if ( ! on ) resultsEnd(); return; } // the results screen holds the game; leaving it is free roam
	if ( ! started || inMenu || spawning && on ) return;
	paused = on;
	if ( on ) { rumbleStop(); nitroOff(); }
	if ( on && document.pointerLockElement ) document.exitPointerLock();
	$( 'pause' ).style.display = on ? 'block' : 'none';
	document.body.classList.toggle( 'p-open', on );
	if ( on ) { clearTimeout( npT ); $( 'np' ).classList.remove( 'on' ); updateMiniPlayer(); }
	$( 'p-where' ).textContent = game.run ? ( game.run.T || game.run.S || game.run.Z || game.run ).name : PLACES[ S.place ].name;
	$( 'p-stop' ).style.display = $( 'p-restart' ).style.display = game.run ? '' : 'none';
	keys.clear();
	if ( on ) { pauseView( 'main', 'p-resume' ); refreshUI(); } else {

		if ( pendingPlace !== null ) { goPlace( pendingPlace ); pendingPlace = null; }
		last = performance.now();

	}

}

// the pause menu: the main list (Jätka first and focused); Seaded (with tabs) and Heli are pages of their own
let pauseAt = 'main';
const setPsTab = initTabs( $( 'ps-tabs' ), { drive: $( 'ps-drive' ), car: $( 'ps-car' ), gfx: $( 'ps-gfx' ) } );
setPsTab( 'drive' );
function pauseView( v, focusId ) {

	pauseAt = v;
	for ( const [ id, n ] of [ [ 'p-main', 'main' ], [ 'pv-settings', 'settings' ], [ 'pv-sound', 'sound' ], [ 'pv-ctl', 'ctl' ], [ 'pv-dev', 'dev' ] ] ) $( id ).style.display = v === n ? 'flex' : 'none';
	$( 'p-back' ).style.display = v === 'main' ? 'none' : '';
	$( 'p-title' ).textContent = t( v === 'settings' ? 'Seaded' : v === 'sound' ? 'Heli' : v === 'ctl' ? 'Kontroller' : v === 'dev' ? 'Kaardiviga' : 'Paus' );
	if ( v === 'ctl' ) ctlUI.refresh();
	$( 'pause' ).classList.toggle( 'wide', v === 'ctl' );
	$( 'p-scroll' ).scrollTop = 0;
	if ( v !== 'main' ) refreshUI();
	const el = focusId ? $( focusId ) : null;
	focusOn( el || navItems().find( e => e.getAttribute( 'role' ) !== 'tab' ) );

}

// back one level: a sub page returns to the main list, the main list resumes the drive
function pauseBack() { if ( hub && hub.open ) return resultsEnd(); if ( pauseAt === 'dev' ) return setPaused( false ); if ( pauseAt !== 'main' ) pauseView( 'main', 'p-' + pauseAt ); else setPaused( false ); }
$( 'p-settings' ).onclick = () => pauseView( 'settings' );
$( 'p-sound' ).onclick = () => pauseView( 'sound' );
$( 'p-ctl' ).onclick = () => pauseView( 'ctl' );
// the controls page (src/ctlui.js) in Seaded > Kontroller and the pause menu's "Kontroller"; F1 opens the one that fits
ctlUI.mount( $( 'ctlpage' ) );
ctlUI.mount( $( 'pctlpage' ) );
ctlUI.setRefocus( el => focusOn( el ) );
function openControls() {

	if ( photo ) return;
	if ( mapOpen ) closeMap();
	if ( started && ! inMenu ) { if ( ! paused ) setPaused( true ); if ( paused && ! ( hub && hub.open ) ) pauseView( 'ctl' ); return; }
	if ( inMenu ) showView( 'settings', { tab: 'ctrl' } );

}
$( 'p-back' ).onclick = () => pauseBack();
$( 'p-resume' ).onclick = () => setPaused( false );
$( 'p-reset' ).onclick = () => { setPaused( false ); resetCar(); };
$( 'p-menu' ).onclick = () => { setPaused( false ); openMenu(); };
$( 'p-garage' ).onclick = () => { setPaused( false ); game.stop(); openGarageFromDrive(); };
$( 'p-stop' ).onclick = () => { if ( game.run && game.run.type === 'drift' && game.run.state === 'run' ) { setPaused( false ); game.endDrift( 'stop' ); return; } const o = circuitResult( game.run ); game.stop(); setPaused( false ); if ( o ) openResults( o ); else toast( t( 'Vaba sõit' ) ); };

// ---------- results: after a sprint's finish line, or when a circuit session is ended from the pause menu ----------
// The screen holds the game like the pause menu does (paused = true) and has its own focus list (navRoot).
function circuitResult( r ) {

	if ( ! r || r.type !== 'circuit' || ! r.laps.length ) return null;
	const best = Math.min( ...r.laps ), idx = r.idx, rev = r.rev;
	return { kind: 'circuit', gym: !! r.T.gym, id: r.T.id, name: t( game.data.tracks[ idx ].name ) + ( rev ? ' · ' + t( 'tagurpidi' ) : '' ), t: best, prev: r.pb0, isBest: r.pb0 === null || best < r.pb0, laps: r.laps.length, lapList: r.laps.slice(), car: vehicle.spec.id, again: () => game.startCircuit( idx, rev ) };

}

function openResults( o ) {

	if ( ! started || inMenu || ( hub && hub.open ) ) return;
	if ( paused ) setPaused( false );
	paused = true; keys.clear(); rumbleStop();
	if ( document.pointerLockElement ) document.exitPointerLock();
	track( 'results', o.id, o.car, o.t );
	document.body.classList.add( 'rs-open' );
	hub.show( o );
	focusOn( $( 'rs-again' ) );

}

function closeResults() { document.body.classList.remove( 'rs-open' ); hub.close(); paused = false; last = performance.now(); }
function resultsEnd() { closeResults(); game.stop(); toast( t( 'Vaba sõit' ) ); }
$( 'rs-again' ).onclick = () => { const again = hub.again; closeResults(); skids.lift(); pendingPlace = null; again && again(); };
$( 'rs-races' ).onclick = () => { closeResults(); game.stop(); openMenu(); showView( 'modes' ); };
$( 'rs-garage' ).onclick = () => { closeResults(); game.stop(); openGarageFromDrive(); };
$( 'rs-free' ).onclick = resultsEnd;
$( 'p-restart' ).onclick = () => { pendingPlace = null; setPaused( false ); skids.lift(); game.restart(); };
$( 'pbtn' ).onclick = () => { setPaused( ! paused ); $( 'pbtn' ).blur(); }; // touch screens only: with a keyboard ESC pauses

// ---------- main menu: the car parked in the city. Drive, Races, Leaderboards, Garage, Settings ----------
let menuView = 'home', menuAng = 0.6, stTab = 'drive';
const VIEWS = [ 'home', 'modes', 'garage', 'career', 'boards', 'settings' ];
const SECTIONS = [ 'home', 'modes', 'garage', 'career', 'boards' ]; // LB / RB and Q / E walk these; settings is the gear
const SCREEN = { home: 'home', modes: 'v-modes', boards: 'v-boards', garage: 'v-garage', career: 'v-career', settings: 'v-settings' };
const setStTab = initTabs( $( 'st-tabs' ), { drive: $( 'st-drive' ), sound: $( 'st-sound' ), gfx: $( 'st-gfx' ), acct: $( 'st-acct' ), ctrl: $( 'st-ctrl' ) }, id => { stTab = id; document.body.classList.toggle( 'st-drive', id === 'drive' ); document.body.classList.toggle( 'st-ctrl', id === 'ctrl' ); } );
setStTab( 'drive' );
// Back (B, ESC, the arrow) returns to the screen a tile, a card or the player chip brought you from (viewStack);
// picking a section in the top bar starts afresh.
const viewStack = [];
function showView( v, o = {} ) {

	if ( v !== 'garage' ) syncCar();
	{ const a = SECTIONS.indexOf( menuView ), z = SECTIONS.indexOf( v ); document.body.dataset.dir = a < 0 || z < 0 || a === z ? 'up' : z > a ? 'r' : 'l'; }
	if ( o.push && menuView !== v ) { viewStack.push( menuView ); if ( viewStack.length > 8 ) viewStack.shift(); }
	else if ( ! o.back ) viewStack.length = 0;
	menuView = v;
	const b = document.body;
	b.classList.toggle( 'sub', v !== 'home' );
	b.classList.remove( 'detail-open' );
	for ( const n of VIEWS ) { b.classList.toggle( 'view-' + n, v === n ); $( SCREEN[ n ] ).classList.toggle( 'on', v === n ); }
	if ( v !== 'settings' ) b.classList.remove( 'st-drive', 'st-ctrl' );
	for ( const tb of document.querySelectorAll( '#tabs [data-view]' ) ) tb.setAttribute( 'aria-selected', tb.dataset.view === v );
	if ( v !== 'modes' ) intro = null;
	if ( v === 'modes' ) buildModeList( true );
	if ( v === 'boards' ) buildBoards();
	if ( v === 'home' && hub ) hub.home();
	if ( v === 'career' && hub ) hub.career();
	if ( v !== 'garage' ) garageFromDrive = false;
	if ( v === 'garage' ) { showIdle = 99; sortGarage(); refreshUI(); warmGarage(); }
	if ( v === 'settings' ) { setStTab( o.tab || stTab ); placeWidgets(); } // the rev counter is on screen here as a preview
	refreshUI();
	if ( v !== 'modes' ) focusContent();
	placePill();

}

// the yellow pill under the active section slides from tab to tab (v2 menu)
function placePill() {

	const nav = $( 'tabs' ); let p = $( 'tabpill' );
	if ( ! p ) { p = document.createElement( 'span' ); p.id = 'tabpill'; p.setAttribute( 'aria-hidden', 'true' ); nav.prepend( p ); }
	const sel = nav.querySelector( '[aria-selected=true]' );
	if ( ! sel || ! sel.offsetWidth ) { p.style.opacity = 0; return; }
	p.style.opacity = 1;
	p.style.width = sel.offsetWidth + 'px'; p.style.height = sel.offsetHeight + 'px';
	p.style.transform = `translate(${sel.offsetLeft}px,${sel.offsetTop}px)`;
	if ( nav.scrollWidth > nav.clientWidth ) nav.scrollLeft = Math.max( 0, sel.offsetLeft - ( nav.clientWidth - sel.offsetWidth ) / 2 ); // phones: the active section in view

}
addEventListener( 'resize', () => requestAnimationFrame( placePill ) );

function openMenu() {

	nitroOff();
	inMenu = true;
	$( 'menu' ).style.display = 'block';
	$( 'hud' ).style.display = 'none';
	$( 'touch' ).style.display = 'none';
	showView( 'home' );

}

for ( const b of document.querySelectorAll( '[data-view]' ) ) b.onclick = () => showView( b.dataset.view, b.closest( '#tabs' ) ? {} : { push: true } );
// LB / RB, Q / E: the next section of the main menu
function cycleSection( d ) {

	const i = SECTIONS.indexOf( menuView );
	showView( SECTIONS[ i < 0 ? ( d > 0 ? 0 : SECTIONS.length - 1 ) : ( i + d + SECTIONS.length ) % SECTIONS.length ] );

}

// from a tile or a career card: the garage with that car on the turntable (an open car becomes the one you drive)
function peekCar( id ) { showView( 'garage', { push: true } ); garagePick( id ); focusOn( document.querySelector( '.gcard[aria-pressed=true]' ) ); }
// from a tile: the races screen with that event chosen
function openEvent( cat, i ) { if ( cat === 'circuit' && game.data && game.data.tracks[ i ] && game.data.tracks[ i ].gym ) { evCat = 'gym'; store.set( 'evcat', 'gym' ); evKey = 'circuit:' + i; return showView( 'modes', { push: true } ); } evCat = cat; store.set( 'evcat', cat ); evKey = cat + ':' + i; showView( 'modes', { push: true } ); }

$( 'u-sound' ).onclick = () => showView( 'settings', { tab: 'sound' } );
$( 'u-acct' ).onclick = () => showView( 'settings', { tab: 'acct' } );
// back: a detail page on a phone closes, a player goes back to its board, anything else to the main menu
function menuBack() {

	if ( menuView === 'garage' && garageFromDrive ) { resumeDrive(); return; } // opened from a drive: Back is back on the street
	if ( menuView === 'boards' && lbSub && lbSub.player && lbPrev ) { lbPrev(); return; }
	if ( document.body.classList.contains( 'detail-open' ) ) { closeDetail(); return; }
	if ( viewStack.length ) showView( viewStack.pop(), { back: true } ); else if ( menuView !== 'home' ) showView( 'home' );

}

$( 'm-back' ).onclick = menuBack;
$( 'g-color' ).oninput = e => { setPaint( e.target.value ); refreshUI(); };
$( 'g-plate' ).onchange = e => {

	const t = e.target.value.toUpperCase().replace( /[^A-Z0-9 ]/g, '' ).trim();
	try { if ( t ) localStorage.setItem( 'tsoit2.plate.' + S.car, t ); else localStorage.removeItem( 'tsoit2.plate.' + S.car ); } catch { /* private mode */ }
	makeCar( S.car ); makeShowCar();

};
$( 'g-plate' ).onkeydown = fieldKey;

// ---------- races: the kinds on top, the events in a list, the chosen one with its map, stats and board on the right ----------
const introMap = new TileMap( $( 'introc' ), { labels: true, rotate: false } );
const EN_ = ( x, z ) => { const p = worldToEN( x, z ); return [ p.E, p.N ]; };
const mk = ( x, z, color, label, r, pulse ) => { const [ E, N ] = EN_( x, z ); return { E, N, color, label, r, pulse }; };

// small drawings for the list: the shape of the circuit, the line of the sprint, a drift ring, a ramp ...
const SVG = inner => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
	zone: SVG( '<circle cx="24" cy="24" r="16" stroke-dasharray="4 3.5"/><path d="M13 32Q22 10 36 28"/><path d="M33 22l3 6-6 1"/>' ),
	jump: SVG( '<path d="M5 38H22L40 22"/><path d="M26 15Q36 6 44 16" stroke-dasharray="3 3.5"/><path d="M41 12l3 4-5 1"/>' ),
	cam: SVG( '<rect x="6" y="15" width="26" height="18" rx="2.5"/><circle cx="19" cy="24" r="4.5"/><path d="M32 21l10-5v16l-10-5"/>' ),
	view: SVG( '<path d="M24 43C12 29 11 14 24 7c13 7 12 22 0 36z"/><circle cx="24" cy="21" r="5"/>' ),
	token: SVG( '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M37.4 31.0L35.6 31.2L35.0 31.4L34.5 31.4L34.4 31.5L33.9 31.5L33.9 31.6L32.9 31.6L32.8 31.7L32.3 31.7L32.2 31.8L31.2 31.9L31.1 32.0L30.6 32.0L30.1 32.1L29.0 32.2L28.4 32.4L27.3 32.5L26.8 32.6L25.7 32.7L25.1 32.9L24.0 33.0L23.5 33.1L22.4 33.2L22.3 33.3L21.3 33.4L20.7 33.5L19.1 33.7L19.0 33.8L18.0 33.9L17.9 34.0L16.9 34.0L16.9 34.1L16.4 34.1L16.3 34.2L15.3 34.3L14.7 34.5L13.1 34.6L12.5 34.8L12.0 34.8L11.8 34.9L12.9 36.5L14.0 37.6L15.5 38.7L16.7 39.5L18.1 40.4L21.2 41.9L21.4 41.9L22.0 42.3L22.1 42.3L23.8 43.0L24.2 43.0L26.4 42.0L26.6 42.0L29.9 40.4L32.8 38.5L33.9 37.6L35.2 36.4L36.2 35.0L36.8 33.8L37.1 32.9L37.3 31.9L37.3 31.6L37.4 31.5ZM37.5 26.6L36.5 25.9L34.9 25.1L33.3 24.6L32.9 24.6L32.5 24.5L31.9 24.5L31.8 24.4L31.1 24.4L31.0 24.3L26.6 24.3L26.5 24.4L25.1 24.4L25.0 24.5L23.9 24.5L23.8 24.6L22.0 24.6L21.9 24.7L21.2 24.7L21.2 24.8L18.0 25.1L17.4 25.3L15.3 25.5L15.2 25.6L14.8 25.6L14.7 25.7L14.3 25.7L14.2 25.8L12.7 26.0L12.7 26.0L12.2 26.0L12.2 26.1L11.7 26.1L11.7 26.2L10.5 26.4L10.5 30.6L10.6 30.7L10.6 31.0L10.8 31.0L10.8 31.0L11.7 30.9L12.2 30.7L12.7 30.7L12.7 30.6L13.2 30.6L13.2 30.5L13.6 30.5L13.7 30.5L14.1 30.5L14.2 30.4L14.6 30.4L14.7 30.3L15.1 30.3L15.2 30.2L15.6 30.2L15.7 30.1L16.1 30.1L16.7 30.0L17.2 30.0L17.8 29.8L18.3 29.8L18.3 29.7L18.8 29.7L19.3 29.6L22.1 29.2L22.1 29.1L23.6 29.0L24.2 28.8L24.7 28.8L25.3 28.6L25.8 28.6L25.9 28.6L26.4 28.6L27.0 28.4L27.6 28.4L27.7 28.3L28.2 28.3L28.3 28.2L28.9 28.2L29.0 28.2L29.6 28.2L29.7 28.1L31.6 28.0L31.7 27.9L33.1 27.9L33.2 27.8L34.9 27.8L35.0 27.9L36.2 27.9L36.3 28.0L37.5 28.1ZM10.5 17.3L10.5 21.7L11.4 21.6L12.0 21.5L12.5 21.5L12.6 21.4L13.1 21.4L13.2 21.3L13.6 21.3L13.7 21.2L16.3 21.0L16.4 20.9L18.8 20.7L18.9 20.6L20.1 20.6L20.2 20.6L24.0 20.5L24.0 20.6L26.7 20.6L26.8 20.7L27.3 20.7L27.4 20.8L28.8 21.0L30.9 21.6L31.1 21.7L31.7 21.9L34.8 23.5L36.4 24.1L37.5 24.3L37.5 20.9L35.4 20.8L35.3 20.7L34.6 20.7L34.5 20.6L33.9 20.6L33.9 20.5L33.4 20.5L33.3 20.4L32.8 20.4L32.7 20.3L31.5 20.2L29.0 19.4L28.7 19.3L27.8 19.0L27.6 18.9L24.8 17.9L22.8 17.4L22.4 17.4L22.3 17.3L21.9 17.3L21.8 17.2L20.9 17.1L20.8 17.0L19.2 17.0L19.1 16.9L14.9 16.9L14.8 17.0L13.6 17.0L13.6 17.0L12.7 17.0L12.7 17.1L11.8 17.1L11.7 17.2L11.0 17.2L10.9 17.3ZM10.5 10.5L10.5 13.4L13.6 13.4L13.7 13.5L14.7 13.5L14.8 13.6L15.4 13.6L15.5 13.6L17.0 13.8L17.1 13.9L18.3 14.0L20.2 14.5L20.6 14.7L20.8 14.7L21.2 14.9L21.4 14.9L21.7 15.0L22.0 15.0L24.6 15.9L24.9 15.9L26.2 16.2L27.1 16.3L27.2 16.4L27.7 16.4L27.8 16.4L29.8 16.6L29.9 16.7L30.6 16.7L30.7 16.8L34.2 16.9L34.3 17.0L35.3 17.0L35.3 17.1L36.3 17.1L36.4 17.2L37.5 17.2L37.5 13.7L36.2 13.6L36.1 13.5L35.4 13.5L35.3 13.4L33.2 13.2L33.1 13.2L32.2 13.2L32.1 13.1L31.1 13.1L31.1 13.0L30.1 13.0L30.0 12.9L27.2 12.8L27.1 12.8L24.5 12.7L24.5 12.6L23.3 12.6L23.2 12.5L21.6 12.4L21.5 12.3L20.9 12.3L20.8 12.3L20.4 12.3L19.8 12.1L19.3 12.1L19.3 12.0L18.9 12.0L18.8 11.9L18.5 11.9L18.4 11.8L18.1 11.8L18.0 11.8L17.7 11.8L17.6 11.7L17.3 11.7L17.2 11.6L16.9 11.6L16.8 11.5L16.5 11.5L16.4 11.4L16.0 11.4L16.0 11.4L15.6 11.4L15.5 11.3L15.2 11.3L13.9 10.9L13.0 10.9L12.5 10.7L11.5 10.6L10.9 10.4ZM10.5 6.6L10.5 7.9L11.0 7.9L11.1 8.0L12.0 8.0L12.1 8.1L13.0 8.1L13.1 8.2L16.9 8.4L16.9 8.5L17.8 8.5L17.9 8.6L18.7 8.6L18.8 8.7L20.7 8.8L20.8 8.8L22.6 8.9L22.6 9.0L23.5 9.0L23.5 9.1L24.5 9.1L24.5 9.2L26.4 9.3L26.5 9.3L27.3 9.3L27.4 9.4L28.3 9.4L28.4 9.5L29.2 9.5L29.2 9.6L30.1 9.6L30.2 9.7L31.2 9.7L31.3 9.8L32.1 9.8L32.2 9.8L33.0 9.8L33.1 9.9L35.0 10.0L35.1 10.1L36.9 10.2L37.0 10.3L37.5 10.2L37.5 6.6L37.4 6.5L36.4 6.3L36.0 6.2L35.7 6.2L35.6 6.1L35.3 6.1L35.2 6.0L34.8 6.0L34.8 5.9L32.9 5.7L32.8 5.6L32.2 5.6L32.1 5.5L30.9 5.4L30.8 5.3L30.1 5.3L30.1 5.2L28.1 5.2L28.0 5.1L26.7 5.1L26.6 5.0L21.4 5.0L21.3 5.1L18.8 5.2L18.8 5.2L18.0 5.2L17.9 5.3L17.2 5.3L17.1 5.4L15.2 5.6L15.1 5.7L14.7 5.7L14.6 5.7L14.2 5.7L14.1 5.8L13.7 5.8L13.6 5.9L13.2 5.9L13.2 6.0L12.0 6.2L11.3 6.4L10.6 6.5Z"/>' ), // the Tallinn shield, from src/logo-data.json
	fuel: SVG( '<rect x="9" y="8" width="20" height="32" rx="2.5"/><path d="M13 14h12v8H13zM6 40h26M29 26h4a3 3 0 0 1 3 3v6a3 3 0 0 0 6 0V18l-5-5"/>' ),
};
function pathThumb( pts ) {

	const p = []; let x0 = 1e9, x1 = - 1e9, z0 = 1e9, z1 = - 1e9;
	for ( let k = 0; k + 1 < pts.length; k += 6 ) { const x = pts[ k ], z = pts[ k + 1 ]; p.push( [ x, z ] ); x0 = Math.min( x0, x ); x1 = Math.max( x1, x ); z0 = Math.min( z0, z ); z1 = Math.max( z1, z ); }
	if ( p.length < 2 ) return ICON.jump;
	const k = 38 / Math.max( x1 - x0, z1 - z0, 1 ), ox = 24 - ( x0 + x1 ) / 2 * k, oy = 24 - ( z0 + z1 ) / 2 * k;
	const d = p.map( ( q, i ) => ( i ? 'L' : 'M' ) + ( q[ 0 ] * k + ox ).toFixed( 1 ) + ' ' + ( q[ 1 ] * k + oy ).toFixed( 1 ) ).join( '' ) + 'Z';
	return SVG( `<path d="${d}"/><circle cx="${( p[ 0 ][ 0 ] * k + ox ).toFixed( 1 )}" cy="${( p[ 0 ][ 1 ] * k + oy ).toFixed( 1 )}" r="3.2" fill="#e0442e" stroke="none"/>` );

}

function sprintThumb( s ) {

	let dx = s.b[ 0 ] - s.a[ 0 ], dz = s.b[ 1 ] - s.a[ 1 ]; const l = Math.hypot( dx, dz ) || 1; dx /= l; dz /= l;
	const ax = 24 - dx * 17, ay = 24 - dz * 17, bx = 24 + dx * 17, by = 24 + dz * 17;
	return SVG( `<path d="M${ax.toFixed( 1 )} ${ay.toFixed( 1 )}Q${( 24 - dz * 9 ).toFixed( 1 )} ${( 24 + dx * 9 ).toFixed( 1 )} ${bx.toFixed( 1 )} ${by.toFixed( 1 )}" stroke-dasharray="4 3.5"/><circle cx="${ax.toFixed( 1 )}" cy="${ay.toFixed( 1 )}" r="3.6" fill="#3ecf6a" stroke="none"/><circle cx="${bx.toFixed( 1 )}" cy="${by.toFixed( 1 )}" r="3.6" fill="#e0442e" stroke="none"/>` );

}

const EV_CATS = [ [ 'circuit', 'Ringrajad' ], [ 'sprint', 'Sprint' ], [ 'drift', 'Drift' ], [ 'gym', 'Gymkhana' ], [ 'jump', 'Hüpped' ], [ 'find', 'Avastused' ] ];
let evCat = store.get( 'evcat', 'circuit' ), evKey = null, detGen = 0, detT = 0;
const leadersCache = { t: 0, v: null };
async function leadersNow() {

	if ( leadersCache.v && Date.now() - leadersCache.t < 45000 ) return leadersCache.v;
	const L = await account.leaders();
	if ( L ) { leadersCache.v = L; leadersCache.t = Date.now(); }
	return L;

}

// the detail pane: map and route, a few numbers, what the thing is, and its leaderboard
function openIntro( o ) { showDetail( o ); }
const setInTab = initTabs( $( 'in-tabs' ), { info: $( 'in-text' ), lb: $( 'in-lb' ) } );
// the kind (colour, src/kinds.js) of a leaderboard id: circuits, gymkhana, sprints and the daily drive, drift areas
function boardKind( id ) {

	if ( ! id || ! game.data ) return null;
	if ( id.startsWith( 'sprint.' ) || id.startsWith( 'daily.' ) ) return 'sprint';
	if ( id === 'drift' || id.startsWith( 'zone.' ) ) return 'drift';
	if ( id === 'courier' ) return 'courier';
	if ( /^(jump|st)\.|^speed$/.test( id ) ) return null;
	const T = game.data.tracks.find( x => x.id === id.replace( /\.r$/, '' ) );
	return T ? ( T.gym ? 'gym' : 'circuit' ) : null;

}

function showDetail( o ) {

	intro = o;
	{ const k = o.k || boardKind( o.board ); if ( k ) $( 'in-kind' ).dataset.k = k; else delete $( 'in-kind' ).dataset.k; }
	$( 'in-kind' ).textContent = o.kind; $( 'in-title' ).textContent = o.title; $( 'in-text' ).textContent = o.text;
	$( 'in-stats' ).innerHTML = '';
	for ( const [ v, l ] of o.stats || [] ) { const d = document.createElement( 'div' ); d.innerHTML = '<b></b><small></small>'; d.children[ 0 ].textContent = v; d.children[ 1 ].textContent = l; $( 'in-stats' ).append( d ); }
	$( 'in-dir' ).style.display = o.dir ? '' : 'none';
	if ( o.dir ) { $( 'in-dir' ).textContent = t( 'Suund' ) + ': ' + t( o.dir.rev ? 'Tagurpidi' : 'Õigetpidi' ) + '  ⇄'; $( 'in-dir' ).onclick = o.dir.flip; }
	// the ghost car to race: your own best, the leaderboard's best (when it beats yours) or none
	$( 'in-rival' ).style.display = o.rival ? '' : 'none';
	if ( o.rival ) {

		const MODES = [ [ 'rival', 'Rivaal' ], [ 'top', 'Edetabeli parim' ], [ 'own', 'Minu parim' ], [ 'off', 'Puudub' ] ];
		const picked = () => game.ghostPick && game.ghostPick.track === o.board ? game.ghostPick.u : null;
		const paint = () => {

			const u = picked();
			$( 'in-rival' ).textContent = t( 'Kummitus' ) + ': ' + ( u || t( ( MODES.find( m => m[ 0 ] === game.rivalMode ) || MODES[ 0 ] )[ 1 ] ) ) + '  ⇄';
			for ( const b of $( 'in-lb' ).querySelectorAll( '.lbline.ghost' ) ) b.classList.toggle( 'picked', b.dataset.u === u );

		};
		o.paintRival = paint;
		paint();
		// a player picked off the board goes back to the modes; otherwise the next mode
		$( 'in-rival' ).onclick = () => { if ( picked() ) { game.pickGhostOf( null ); return paint(); } const i = MODES.findIndex( m => m[ 0 ] === game.rivalMode ); game.setRivalMode( MODES[ ( i + 1 ) % MODES.length ][ 0 ] ); paint(); };

	}

	// a challenge: a link that opens this event with your ghost to race
	{

		const mine = o.rival && o.board && account.user && game.best( o.board );
		$( 'in-dare' ).style.display = mine ? '' : 'none';
		if ( mine ) $( 'in-dare' ).onclick = () => shareDare( o.board, o.title, game.best( o.board ).t );

	}
	introMap.zones = o.zones ? big.zones : null;
	introMap.route = o.route || null; introMap.marks = o.marks || [];
	const pts = [ ...( o.route || [] ) ]; for ( const m of o.marks || [] ) pts.push( m.E, m.N );
	introMap.fit( pts, 1.35 );
	if ( o.focus ) { const [ E, N ] = EN_( o.focus[ 0 ], o.focus[ 1 ] ); pts.length = 0; pts.push( E - o.focus[ 2 ], N - o.focus[ 2 ], E + o.focus[ 2 ], N + o.focus[ 2 ] ); introMap.fit( pts, 1 ); }
	else if ( pts.length <= 2 ) introMap.mpp = 2.2;
	$( 'in-tabs' ).style.display = o.board ? '' : 'none';
	const lbOn = o.board && $( 'in-tabs' ).querySelector( '[data-t=lb][aria-selected=true]' );
	setInTab( lbOn ? 'lb' : 'info' );
	// the leaderboard follows a moment after the focus stops moving down the list
	$( 'in-lb' ).textContent = '';
	clearTimeout( detT );
	if ( o.board ) { const gen = ++ detGen; detT = setTimeout( () => loadDetailBoard( o, gen ), 180 ); }

}

async function loadDetailBoard( o, gen ) {

	const box = $( 'in-lb' ), info = boardInfo( o.board );
	box.textContent = '';
	const note = document.createElement( 'div' ); note.className = 'lbnote'; note.textContent = t( 'Laen edetabelit…' ); box.append( note );
	const B = await account.boardFull( o.board );
	if ( gen !== detGen || intro !== o ) return;
	box.innerHTML = '';
	if ( ! B ) { const n = document.createElement( 'div' ); n.className = 'lbnote'; n.textContent = t( 'Edetabelit ei saanud laadida. Proovi hiljem uuesti.' ); box.append( n ); return; }
	if ( ! B.rows.length ) { const n = document.createElement( 'div' ); n.className = 'lbnote'; n.textContent = t( 'Siin pole veel kellegi tulemust. Sõida esimesena!' ); box.append( n ); }
	// players with a ghost on this board can be raced: pick one off the list
	const ghosts = o.rival ? new Set( await account.ghosts( o.board ) ) : new Set();
	if ( gen !== detGen || intro !== o ) return;
	const race = name => () => { game.pickGhostOf( o.board, name ); o.paintRival && o.paintRival(); toast( t( 'Kummitus' ) + ': ' + name ); };
	for ( const r of B.rows.slice( 0, 10 ) ) {

		const g = ghosts.has( r.username ) && ! r.mine;
		const b = lbLine( r.rank, r.username, info.fmt( r.v ), carName( r.car ), r.mine, g ? race( r.username ) : null, r.assist, box );
		if ( g ) { b.classList.add( 'ghost' ); b.dataset.u = r.username; b.children[ 3 ].dataset.g = t( 'sõida tema vastu' ); }

	}

	o.paintRival && o.paintRival();
	if ( B.me && B.me.rank > 10 ) { const h = document.createElement( 'div' ); h.className = 'mhead'; h.textContent = t( 'Sina' ); box.append( h ); lbLine( B.me.rank, account.user, info.fmt( B.me.v ), carName( B.me.car ), true, null, B.me.assist, box ); }
	else if ( ! B.me && account.user && B.rows.length ) { const n = document.createElement( 'div' ); n.className = 'lbnote'; n.textContent = t( 'Sinu tulemust siin veel ei ole.' ); box.append( n ); }
	const all = document.createElement( 'button' ); all.className = 'lbnote nav'; all.textContent = t( 'Ava täielik edetabel' ) + ' ›'; all.onclick = () => gotoBoard( o.board ); box.append( all );

}

// a phone shows the detail as a page of its own
function openDetail() { if ( isNarrow() ) document.body.classList.add( 'detail-open' ); }
function closeDetail() {

	document.body.classList.remove( 'detail-open' );
	const sel = document.querySelector( menuView === 'boards' ? '#lb-list [aria-pressed=true]' : '#ev-list [aria-pressed=true]' );
	focusOn( sel );

}

$( 'in-back' ).onclick = closeDetail;
$( 'lb-back' ).onclick = () => menuBack();
$( 'in-go' ).onclick = () => { const o = intro; if ( ! o ) return; document.body.classList.remove( 'detail-open' ); track( 'mode', o.board || o.title, S.car ); o.go(); };
{

	// the map in the detail pane can be dragged and zoomed like the big one
	const c = $( 'introc' ); let d = null;
	c.addEventListener( 'pointerdown', e => { d = [ e.clientX, e.clientY ]; c.setPointerCapture( e.pointerId ); } );
	c.addEventListener( 'pointermove', e => { if ( ! d ) return; introMap.pan( e.clientX - d[ 0 ], e.clientY - d[ 1 ] ); d = [ e.clientX, e.clientY ]; } );
	c.addEventListener( 'pointerup', () => { d = null; } );
	c.addEventListener( 'wheel', e => { e.preventDefault(); const r = c.getBoundingClientRect(); introMap.zoomAt( e.deltaY > 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top ); }, { passive: false } );

}
const STUNT_TEXT = 'Harku paekarjäär Harku tee ääres on stuntpark: Harku teelt keerad läbi lippudega värava ja üle valli alla karjääri põhja. All on kolmteist hüpet: kikkerid 1,2 kuni 8 meetrit (konteinerite, bussi ja autoromude kohal, megahüpe üle konteinerimüüri ja hüpe üle maja) ning neli hüpet karjääri enda kuhjadelt. Suurtelt lendab üle saja meetri, maandud lagedale põhjale. Lisaks rull-lainete rida, kaks kaldkurvi, sambad, mille ümber driftida, ja tribüünid. Igal hüppel on oma rekord: kaugus mõõdetakse hüppe servast maandumiskohani. Freestyle: sõida paddocki ees roosasse ringi ja peata auto, siis 3, 2, 1 ja neli minutit. Punkte annavad driftid ja hüpped koos: hüpe lisab punkte käimasolevale kombole ja kordajale, drift kohe pärast maandumist hoiab kombo elus. Kukkumine kaotab kombo.';
const JUMP_TEXT = {
	kick: 'Kikker Harku stuntpargis: mullast rada, mille lõpus on terasest serv. Sõida otse ja kiirusega peale, maandud karjääri põhjale. Suurtelt lendab üle saja meetri. Kaugus mõõdetakse serva kollasest triibust maandumiskohani, põhjal on joon iga viie meetri tagant. Hüpe läheb kirja, kui maandud ratastele.',
	table: 'Laud Harku stuntpargis: üles kikker, pealt lame laud ja teisel pool laskumine. Liiga aeglaselt maandud lauale, õige kiirusega laskumisele ja liiga kiiresti põhjale. Kaugus mõõdetakse serva kollasest triibust maandumiskohani. Hüpe läheb kirja, kui maandud ratastele.',
	mound: 'Künkahüpe Harku stuntpargis: karjääri enda kuhja otsa kaevatud rada, harjal mullast serv. Sõida mäest üles ja lenda üle serva karjääri põhjale. Kaugus mõõdetakse serva kollasest triibust maandumiskohani. Hüpe läheb kirja, kui maandud ratastele.',
	gap: 'Hüpe üle augu Harku stuntpargis: kikker, siis tühimik, mille keskel on takistus, ja teisel pool maandumismägi. Liiga aeglaselt jääd lühikeseks ja sõidad maandumismäe nõlva sisse. Õhus tõstab gaas nina ja pidur langetab. Kaugus mõõdetakse serva kollasest triibust maandumiskohani. Hüpe läheb kirja, kui maandud ratastele.',
};
function evCatalog() {

	const d = game.data, cats = { circuit: [], sprint: [], drift: [], jump: [], find: [] }, ORDER = [ 'circuit', 'sprint', 'drift', 'jump', 'find' ];
	let cur = cats.circuit, hi = 0;
	const row = ( title, right, sub, fn, board ) => cur.push( { title, right, sub, fn, board } );
	const head = () => { cur = cats[ ORDER[ hi ++ ] ]; };

	const P = game.progress();
	head();
	d.tracks.forEach( ( T, i ) => {

		const b = game.best( T.id ), km = ( T.len / 1000 ).toFixed( 1 ) + ' km';
		const br = game.best( T.id + '.r' );
		row( t( T.name ), b ? fmtTime( b.t ) : '-:--', `${T.gym ? Math.round( T.len ) + ' m' : km} · ${T.gates.length} ${t( 'väravat' )}${br ? ' · ' + t( 'tagurpidi' ) + ' ' + fmtTime( br.t ) : ''}`, () => {

			const show = rev => {

				const U = rev ? game.reverseOf( T ) : T, bb = game.best( U.id ), ukm = ( U.len / 1000 ).toFixed( 1 ) + ' km';
				const route = []; for ( let k = 0; k < U.pts.length; k += 3 ) route.push( ...EN_( U.pts[ k ], U.pts[ k + 1 ] ) );
				route.push( route[ 0 ], route[ 1 ] );
				openIntro( { kind: t( T.gym ? 'Gymkhana' : 'Ringrada' ), title: t( T.name ), board: U.id, text: T.intro ? t( T.intro ) : T.gym ? t( T.id === 'terminal' ? 'Pikk koonustega rada otse Tallinna lennujaama terminali ees. Slaalom, tagasipööre lennukite sabade taga, siis Eesti lennuki tiiva alt läbi ja kõigi kolme Balti lennuki ninade alt, nina- ja peatelikute vahelt. Põhjaküljel täisring ümber posti ja lõpuks veel üks slaalom. Iga maha sõidetud koonus lisab ajale ühe sekundi.' : 'Koonustega rada Tallinna lennujaama lõunapoolsel betoonplatsil. Sõida läbi väravate: slaalom koonuste vahelt, tagasipööre, täisring ümber posti ja uus tagasipööre. Valged jooned näitavad rada. Iga maha sõidetud koonus lisab ajale ühe sekundi. Käsipidur (tühik) aitab pöördeid driftiga võtta.' ) : t( 'Sõida läbi kollaste väravate nende järjekorras. Punane värav on start ja finiš. Kollane nool ristmiku kohal näitab, kuhu pöörata, ja rada on sinise joonena minikaardil. Ringe võid sõita nii palju kui tahad: iga ringi aeg läheb kirja ja kummitusauto sõidab sinuga kaasa: vaikimisi rivaal, kes on edetabelis sinust kohe eespool. Edetabelist saad valida ka kellegi teise kummituse. Vastase alistamine annab lisa-XP-d.' ),
					stats: [ [ ukm, t( 'pikkus' ) ], [ String( U.gates.length ), t( 'väravat' ) ], [ bb ? fmtTime( bb.t ) : '-:--', t( 'parim' ) ] ], route,
					dir: { rev, flip: () => show( ! rev ) }, rival: true,
					marks: [ mk( U.pts[ 0 ], U.pts[ 1 ], '#e0442e', t( 'START' ) + ' / ' + t( 'FINIŠ' ), 10, true ) ], go: () => { startGame(); game.startCircuit( i, rev ); } } );

			};

			show( false );

		} );

	} );
	head();
	d.sprints.forEach( ( s, i ) => {

		const sid = s.id || 'sprint.' + i, b = game.best( sid ), km = ( s.air / 1000 ).toFixed( 1 ) + ' km';
		row( s.name, b ? fmtTime( b.t ) : '-:--', `${km} ${t( 'linnulennult' )}`, () => openIntro( { kind: t( 'Sprint' ), title: s.name, board: sid, text: t( 'Sõida stardist finišisse nii kiiresti kui saad. Tee valid ise, väravaid ei ole, aga sõita tuleb mööda tänavaid: murul, hoovis ja platsil jookseb kell kolm korda kiiremini. Finiš on punane märk minikaardil ja punane värav tänaval. Kaardi saad lahti M-klahviga.' ),
			stats: [ [ km, t( 'linnulennult' ) ], [ b ? fmtTime( b.t ) : '-:--', t( 'parim' ) ] ], rival: true,
			marks: [ mk( s.a[ 0 ], s.a[ 1 ], '#3ecf6a', t( 'START' ), 13, true ), mk( s.b[ 0 ], s.b[ 1 ], '#e0442e', t( 'FINIŠ' ), 13, true ) ], go: () => { startGame(); game.startSprint( i ); } } ) );

	} );
	head();
	// the drift areas: a four-minute session each, started here or by stopping inside the area in free roam
	const fmtP = n => n ? Math.round( n ).toLocaleString( 'et-EE' ) : '-';
	const areaTxt = a => a > 99000 ? ( a / 1e6 ).toFixed( 2 ).replace( '.', ',' ) + ' km²' : Math.round( a / 100 ) * 100 + ' m²';
	d.zones.forEach( ( z, i ) => row( z.name, fmtP( game.dzBest[ z.id ] ), `${Math.round( DRIFT_SECS / 60 )} min · ${areaTxt( z.area )}`, () => openIntro( { kind: t( z.stunt ? 'Stuntpark' : 'Driftiväljak' ), title: z.name, board: 'zone.dz.' + z.id, text: z.stunt ? t( STUNT_TEXT ) : t( 'Neli minutit, et koguda võimalikult palju driftipunkte. Sõida roosale alale ja peata auto (või vajuta siin Alusta), siis 3, 2, 1 ja kell käib. Punkte annab ainult ala sees lõpetatud kombo: nurk korda kiirus, kordaja kasvab hea drifti ja stiiliga (kiire sisenemine, üleminek, suur nurk, kiire drift, saba lähedal autodele või seinale). Alast välja sõites kaob pooleli kombo ja kui oled väljas üle 20 sekundi, sessioon lõpeb. Puudutus poolitab kordaja, kokkupõrge või spinn kaotab kombo.' ),
		stats: [ [ fmtP( game.dzBest[ z.id ] ), t( 'rekord' ) ], [ Math.round( DRIFT_SECS / 60 ) + ' min', t( 'aega' ) ], [ areaTxt( z.area ), t( 'ala' ) ] ], marks: [ mk( z.start[ 0 ], z.start[ 1 ], '#ff9a2e', t( 'START' ), 7, true ) ], zones: true, focus: [ z.c[ 0 ], z.c[ 1 ], z.r * 1.25 + 40 ], go: () => { game.stop(); startGame(); game.startDrift( i ); } } ) ) );
	head();
	{

		const B = game.jumpBest, f = ( r, n, u ) => r ? r.v.toFixed( n ) + ' ' + u : '-';
		row( t( 'Hüppe rekordid' ), f( B.dist, 1, 'm' ), `${t( 'õhus' )} ${f( B.air, 2, 's' )} · ${t( 'kõrgus' )} ${f( B.h, 1, 'm' )}`, () => openIntro( { kind: t( 'Hüpped' ), title: t( 'Hüppe rekordid' ), text: t( 'Hüpped on sõites alati sees. Kui auto kõik neli ratast on maast lahti, hakkab mõõtmine: pikkus stardipunktist maandumiseni, aeg õhus ja suurim kõrgus maapinnast. Hüpe läheb kirja, kui maandud ratastele. Katusele või seina sisse lõppenud hüpe ei loe. Kolm rekordit on eraldi ja iga rekordi juures on auto, millega see sõideti. Otsi künkaid, kaldteid ja parkimismaju.' ),
			stats: [ [ f( B.dist, 1, 'm' ), t( 'pikkus' ) ], [ f( B.air, 2, 's' ), t( 'õhus' ) ], [ f( B.h, 1, 'm' ), t( 'kõrgus' ) ] ], marks: [ mk( vehicle.pos.x, vehicle.pos.z, '#ffb400', t( 'START' ), 8 ) ], go: () => { game.stop(); startGame(); } } ) );
		const ru = airport.runUp(), rp = airport.rd;
		row( t( 'Lennujaama hüppemägi' ), f( B.dist, 1, 'm' ), t( 'Hoovõtt mööda lennurada, hüppemägi raja idaotsas' ), () => openIntro( { kind: t( 'Hüpped' ), title: t( 'Lennujaama hüppemägi' ), text: t( 'Tallinna lennujaama stardiraja idapoolses otsas, Ülemiste järvest eemal, on suur hüppemägi. Alustad raja peal, mägi on otse ees: üle kilomeetri hoovõttu, nii et anna täis gaasi ja hoia auto sirge. Kollased jooned raja peal näitavad maandumise kaugust iga 25 meetri tagant. Hüpe läheb kirja ainult siis, kui maandud ratastele.' ),
			stats: [ [ f( B.dist, 1, 'm' ), t( 'pikkus' ) ], [ f( B.air, 2, 's' ), t( 'õhus' ) ], [ '3,2 m', t( 'mäe kõrgus' ) ] ], marks: [ mk( ru.x, ru.z, '#3ecf6a', t( 'START' ), 9, true ), mk( rp.lx, rp.lz, '#ffb400', t( 'Hüppemägi' ), 9, true ) ], focus: [ ( ru.x + rp.lx ) / 2, ( ru.z + rp.lz ) / 2, 1900 ], go: () => { game.stop(); startGame(); game.goTo( ru.x, ru.z, ru.yaw ); } } ) );
		// the Nõmme ski jump (src/skijump.js): its board is jump.nomme (evItems)
		const SB = game.sjBest, sp = skijump.start(), pl = skijump.pillar;
		row( t( 'Nõmme suusahüppemägi' ), SB ? SB.v.toFixed( 1 ) + ' m' : '-', t( 'K50 · HS60, mõõdetakse mööda mäge' ), () => openIntro( { kind: t( 'Hüpped' ), title: t( 'Nõmme suusahüppemägi' ), board: 'jump.nomme', text: t( 'Mustamäe nõlval Vana-Mustamäe tänaval seisab Nõmme suusahüppemägi K50: 35 meetri kõrgune torn, 31-kraadine hooväli ja päris maandumismägi rohelise mattidega. Sõida hüppemäe all oranži valgussamba sisse ja jää seisma: auto viiakse torni tippu stardiplatvormile. Kui tuli läheb roheliseks, sõida hoovälja mööda alla. Mida rohkem gaasi ja mida kiirem auto, seda kaugemale lendad, aga seda kõvem on maandumine. Õhus tõstab gaas nina ja pidur langetab. Hüppe pikkus mõõdetakse nagu suusahüpetes mööda mäge hüppelaua servast maandumiskohani, poole meetri täpsusega. Punane joon on K-punkt (50 m), sinine HS (60 m). Hüpe läheb kirja, kui maandud ratastele.' ),
			stats: [ [ SB ? SB.v.toFixed( 1 ) + ' m' : '-', t( 'rekord' ) ], [ '50 m', t( 'K-punkt' ) ], [ '35 m', t( 'torni kõrgus' ) ] ], marks: [ mk( sp.x, sp.z, '#3ecf6a', t( 'START' ), 9, true ), mk( pl.x, pl.z, '#ff7a1a', t( 'Valgussammas' ), 8, true ) ], focus: [ ( sp.x + pl.x ) / 2, ( sp.z + pl.z ) / 2, 500 ], go: () => { game.stop(); startGame(); game.startSkiJump(); } } ) );
		// the Harku stuntpark (src/stuntpark.js): the park itself (in through the gate on Harku tee) and every jump with its own board
		{

			const en = stuntpark.entrance, zi = d.zones.findIndex( z => z.stunt ), Z = d.zones[ zi ];
			row( t( 'Harku stuntpark' ), Z ? fmtP( game.dzBest[ Z.id ] ) : '-', t( 'Karjäär Harku tee ääres: 13 hüpet, kaldkurvid, freestyle' ), () => openIntro( { kind: t( 'Stuntpark' ), title: t( 'Harku stuntpark' ), board: Z ? 'zone.dz.' + Z.id : undefined, text: t( STUNT_TEXT ),
				stats: [ [ String( stuntpark.jumps.length ), t( 'hüpet' ) ], [ Z ? fmtP( game.dzBest[ Z.id ] ) : '-', t( 'freestyle rekord' ) ], [ Object.keys( game.hpBest ).length + '/' + stuntpark.jumps.length, t( 'hüppel tulemus' ) ] ],
				marks: [ mk( en.x, en.z, '#3ecf6a', t( 'VÄRAV' ), 9, true ), ...stuntpark.jumps.map( f => { const [ x, z ] = f.at( f.L, 0 ); return mk( x, z, '#f4f7fb', t( f.name ), 6 ); } ) ], focus: [ stuntpark.cx, stuntpark.cz, 1100 ], go: () => { game.stop(); startGame(); game.goTo( en.x, en.z, en.yaw ); } } ) );
			for ( const f of stuntpark.jumps ) {

				const b = game.hpBest[ f.id ], ru = stuntpark.runUp( f ), [ lx, lz ] = f.at( f.L, 0 );
				row( t( f.name ), b ? b.v.toFixed( 1 ) + ' m' : '-', `Harku · ${f.H.toFixed( 1 ).replace( '.', ',' )} m · ${f.th}°`, () => openIntro( { kind: t( 'Hüpped' ), title: t( f.name ), board: 'jump.harku.' + f.id, text: t( JUMP_TEXT[ f.t ] ),
					stats: [ [ b ? b.v.toFixed( 1 ) + ' m' : '-', t( 'rekord' ) ], [ f.H.toFixed( 1 ).replace( '.', ',' ) + ' m', t( 'hüppe kõrgus' ) ], [ f.th + '°', t( 'hüppenurk' ) ] ],
					marks: [ mk( ru.x, ru.z, '#3ecf6a', t( 'START' ), 9, true ), mk( lx, lz, '#ffb400', t( f.name ), 9, true ) ], focus: [ ( ru.x + lx ) / 2, ( ru.z + lz ) / 2, 260 ], go: () => { game.stop(); startGame(); game.goTo( ru.x, ru.z, ru.yaw, true ); } } ), 'jump.harku.' + f.id );

			}

		}

	}
	head();
	const top = Math.max( 0, ...Object.values( game.camBest ) );
	row( t( 'Kiiruskaamerad' ), `${P.cams}/${P.camsAll}`, top ? `${t( 'Suurim kiirus' )}: ${top} km/h` : '', () => {

		const i = Math.max( 0, d.cams.findIndex( ( _, k ) => ! game.camBest[ k ] ) ), c = d.cams[ i ];
		openIntro( { kind: t( 'Avastused' ), title: t( 'Kiiruskaamerad' ), text: t( 'Linnas on kiiruskaamerad. Sõida kaamerast mööda nii kiiresti kui julged: kirja läheb sinu suurim kiirus iga kaamera all. Kaamerad on kaardil punased täpid. Alustad esimese kaamera lähedalt, mille all sa veel käinud ei ole.' ),
			stats: [ [ `${P.cams}/${P.camsAll}`, t( 'leitud' ) ], [ top ? top + ' km/h' : '-', t( 'rekord' ) ] ],
			marks: d.cams.map( ( q, k ) => mk( q[ 0 ], q[ 1 ], game.camBest[ k ] ? '#8a8f98' : '#e0442e', k === i ? t( 'START' ) : game.camBest[ k ] ? game.camBest[ k ] + '' : '', k === i ? 9 : 6 ) ), go: () => { game.stop(); startGame(); game.goTo( c[ 0 ], c[ 1 ] ); } } );

	} );
	row( t( 'Vaatekohad' ), `${P.views}/${P.viewsAll}`, '', () => {

		const i = Math.max( 0, d.views.findIndex( ( _, k ) => ! game.found.views.has( k ) ) ), v = d.views[ i ];
		openIntro( { k: 'view', kind: t( 'Avastused' ), title: t( 'Vaatekohad' ), text: t( 'Sinised valgussambad on vaatekohad: 19 paika üle linna ja selle ümbruse, sambad paistavad kaugele. Sõida ketta sisse ja jää keskele seisma, siis tõuseb kaamera droonina õhku ja näitab vaadet. Koht, kus oled käinud, läheb halliks. Kaardil on leitud kohad hallid ja leidmata sinised.' ),
			stats: [ [ `${P.views}/${P.viewsAll}`, t( 'leitud' ) ] ], marks: d.views.map( ( q, k ) => mk( q[ 1 ], q[ 2 ], kindCol( 'view', game.found.views.has( k ) ), ( k + 1 ) + '. ' + q[ 0 ], k === i ? 10 : 7, k === i ) ), go: () => { game.stop(); startGame(); game.goTo( v[ 1 ], v[ 2 ] ); } } );

	} );
	row( t( 'Tanklad' ), `${P.fuel}/${P.fuelAll}`, Object.keys( CHAIN_TOTAL ).filter( c => CHAIN_TOTAL[ c ] > 1 ).map( c => `${c} ${STATIONS.filter( q => q.chain === c && game.found.fuel.has( q.k ) ).length}/${CHAIN_TOTAL[ c ]}` ).slice( 0, 4 ).join( ' · ' ), () => {

		const near = STATIONS.filter( q => ! game.found.fuel.has( q.k ) ).sort( ( a, b ) => Math.hypot( a.x - vehicle.pos.x, a.z - vehicle.pos.z ) - Math.hypot( b.x - vehicle.pos.x, b.z - vehicle.pos.z ) )[ 0 ] || STATIONS[ 0 ];
		openIntro( { k: 'fuel', kind: t( 'Avastused' ), title: t( 'Tanklad' ), text: t( 'Linnas ja selle ümber on ligi sada tanklat. Vabasõidus kulub kütust: täis paak kestab umbes 35 kilomeetrit, võidusõidus kütust ei kulu. Kui paak saab tühjaks, roomab auto varuga 30 km/h, kuni tangid. Sõida varikatuse alla tankuri kõrvale ja jää hetkeks seisma: paak saab täis. Uus tankla läheb kogusse ja annab XP-d, terve keti kõik tanklad annavad lisaboonuse. Iga tankimine teeb viieks minutiks kogu teenitava XP veerandi võrra suuremaks. Kaardil on käimata tanklad kollased ja käidud hallid.' ),
			stats: [ [ `${P.fuel}/${P.fuelAll}`, t( 'leitud' ) ], [ '+25 %', t( 'XP 5 minutiks' ) ] ],
			marks: STATIONS.map( q => mk( q.x, q.z, game.found.fuel.has( q.k ) ? '#8a8f98' : '#ffb400', q === near ? t( 'START' ) : '', q === near ? 9 : 5, q === near ) ), go: () => { game.stop(); startGame(); game.goTo( near.x, near.z ); } } );

	} );
	row( t( 'Tallinna märgid' ), `${P.tokens}/${P.tokensAll}`, '', () => openIntro( { k: 'token', kind: t( 'Avastused' ), title: t( 'Tallinna märgid' ), text: t( 'Üle kogu mängualal hõljub 100 Tallinna logo kujulist sinivalget hologrammi, peamiselt suurtel teedel. Märk ilmub minikaardile, kui oled sellest umbes 300 meetri kaugusel, ja suurel kaardil näed linnaosade kaupa, mitu on veel leidmata. Sõida märgist läbi, et see kokku korjata. 25 märki avab Toyota Celica GT-Four WRC, 50 Nissan Skyline GT-R R34, 75 Toyota GR Yaris Rally1 ja kõik 100 Ferrari F40 LB-Works.' ),
		stats: [ [ `${P.tokens}/${P.tokensAll}`, t( 'leitud' ) ] ], marks: [ mk( vehicle.pos.x, vehicle.pos.z, '#ffb400', t( 'START' ), 8 ) ], go: () => { game.stop(); startGame(); } } ) );

	return cats;

}

// ---------- the list ----------
function evItems( cat ) {

	const d = game.data, C = evCatalog()[ cat ], out = [];
	const P = game.progress();
	const add = ( it, i, thumb, board, extra = {} ) => out.push( { ...it, key: cat + ':' + i, thumb, board, ...extra } );
	if ( cat === 'circuit' || cat === 'gym' ) {

		// circuits and gymkhana courses are both tracks (keys 'circuit:<track index>'); each discipline lists its own
		evCatalog().circuit.forEach( ( it, i ) => { const T = d.tracks[ i ]; if ( !! T.gym === ( cat === 'gym' ) ) out.push( { ...it, key: 'circuit:' + i, thumb: pathThumb( T.pts ), board: T.id } ); } );

	} else if ( cat === 'sprint' ) C.forEach( ( it, i ) => add( it, i, sprintThumb( d.sprints[ i ] ), d.sprints[ i ].id || 'sprint.' + i ) );
	else if ( cat === 'drift' ) { C.forEach( ( it, i ) => add( it, i, ICON.zone, 'zone.dz.' + d.zones[ i ].id ) ); }
	else if ( cat === 'jump' ) C.forEach( ( it, i ) => add( it, i, ICON.jump, it.board || ( i === 2 ? 'jump.nomme' : 'jump.dist' ) ) );
	else C.forEach( ( it, i ) => add( it, i, [ ICON.cam, ICON.view, ICON.fuel, ICON.token ][ i ] || ICON.view, i === 0 ? 'speed' : '' ) );
	return out;

}

// The disciplines: picture tiles across the top of Sõida (free roam first, it starts at once), each with how far you are in it.
const DISC_ICON = { free: SVG( '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="4.5"/><path d="M24 28.5V41M19.8 22.5 8.5 19M28.2 22.5 39.5 19"/>' ), gym: SVG( '<path d="M19 9h10l8 27H11zM15.5 21h17M13 30h22M6 40h36"/>' ) };
// the colour of each discipline (src/kinds.js); jumps have no pillar and keep the plain look
const DISC_KIND = { circuit: 'circuit', gym: 'gym', sprint: 'sprint', drift: 'drift', find: 'view' };
function buildEvTabs() {

	const tabs = $( 'ev-tabs' ), d = game.data, P = game.progress();
	tabs.innerHTML = '';
	const drivenT = gym => d.tracks.filter( T => !! T.gym === gym && ( game.best( T.id ) || game.best( T.id + '.r' ) ) ).length, allT = gym => d.tracks.filter( T => !! T.gym === gym ).length;
	const J = game.jumpBest || {};
	const sub = {
		circuit: `${drivenT( false )} / ${allT( false )} ${t( 'sõidetud' )}`, gym: `${drivenT( true )} / ${allT( true )} ${t( 'sõidetud' )}`,
		sprint: `${d.sprints.filter( ( q, i ) => game.best( q.id || 'sprint.' + i ) ).length} / ${d.sprints.length} ${t( 'sõidetud' )}`,
		drift: `${P.zones} / ${P.zonesAll} ${t( 'väljakut' )}`, jump: J.dist ? `${t( 'Parim' )} ${J.dist.v.toFixed( 1 ).replace( '.', ',' )} m` : t( 'Rekordit pole' ),
		find: `${P.tokens + P.views + P.cams + P.fuel} / ${P.tokensAll + P.viewsAll + P.camsAll + P.fuelAll} ${t( 'leitud' )}`,
	};
	// v3: a compact chip, the count in the corner (the long line stays for the tooltip and the phone layout)
	const num = {
		circuit: `${drivenT( false )}/${allT( false )}`, gym: `${drivenT( true )}/${allT( true )}`,
		sprint: `${d.sprints.filter( ( q, i ) => game.best( q.id || 'sprint.' + i ) ).length}/${d.sprints.length}`,
		drift: `${P.zones}/${P.zonesAll}`, jump: J.dist ? `${J.dist.v.toFixed( 1 ).replace( '.', ',' )} m` : '–',
		find: `${P.tokens + P.views + P.cams + P.fuel}/${P.tokensAll + P.viewsAll + P.camsAll + P.fuelAll}`,
	};
	const tile = ( icon, name, line, n ) => { const b = document.createElement( 'button' ); b.className = 'disc nav'; b.innerHTML = `<span class="ic">${icon}</span><b></b><em></em><small></small>`; b.children[ 1 ].textContent = name; b.children[ 2 ].textContent = n || ''; b.children[ 3 ].textContent = line; b.title = line; tabs.append( b ); return b; };
	tile( DISC_ICON.free, t( 'Vaba sõit' ), t( 'Kogu linn on sinu' ), '' ).onclick = () => $( 'go' ).click();
	for ( const [ id, name ] of EV_CATS ) {

		const b = tile( { circuit: GICON.circuit, sprint: GICON.sprint, drift: ICON.zone, gym: DISC_ICON.gym, jump: ICON.jump, find: ICON.view }[ id ], t( name ), sub[ id ], num[ id ] );
		b.classList.add( 'tab' ); b.setAttribute( 'role', 'tab' ); b.dataset.t = id;
		if ( DISC_KIND[ id ] ) b.dataset.k = DISC_KIND[ id ];
		b.setAttribute( 'aria-selected', id === evCat );
		b.onclick = () => { evCat = id; store.set( 'evcat', id ); for ( const x of tabs.children ) if ( x.dataset.t ) x.setAttribute( 'aria-selected', x === b ); renderEvList( false ); };

	}

}

function buildModeList( focusSel ) {

	if ( ! game.data ) return;
	buildEvTabs();
	renderEvList( focusSel );

}

// the kind (colour) of an event card: its discipline; under Avastused each row its own (cameras, viewpoints, fuel, badges)
function evKindOf( it ) {

	const [ cat, i ] = it.key.split( ':' );
	if ( cat === 'circuit' ) { const T = game.data.tracks[ + i ]; return T && T.gym ? 'gym' : 'circuit'; }
	if ( cat === 'find' ) return [ null, 'view', 'fuel', 'token' ][ + i ] || null;
	return DISC_KIND[ cat ] || null;

}

function renderEvList( focusSel ) {

	const el = $( 'ev-list' ), items = evItems( evCat );
	el.innerHTML = '';
	let pick = null, first = null;
	for ( const it of items ) {

		if ( it.head ) { const h = document.createElement( 'div' ); h.className = 'mhead'; h.textContent = it.head; el.append( h ); continue; }
		const b = document.createElement( 'button' );
		b.className = 'ev nav'; b.dataset.key = it.key; b.dataset.board = it.board || '';
		{ const k = evKindOf( it ); if ( k ) b.dataset.k = k; }
		b.innerHTML = `<span class="thumb">${it.thumb}</span><b></b><em></em><small></small>`;
		b.children[ 1 ].textContent = it.title; b.children[ 2 ].textContent = it.right; b.children[ 3 ].textContent = it.sub;
		b.onclick = () => { openDetail(); selectEvent( b, it ); focusOn( $( 'in-go' ) ); };
		b._peek = () => selectEvent( b, it );
		b._it = it;
		el.append( b );
		first = first || b;
		if ( it.key === evKey ) pick = b;

	}

	pick = pick || first;
	for ( const b of el.querySelectorAll( '.ev' ) ) b.setAttribute( 'aria-pressed', b === pick );
	if ( pick ) { evKey = pick._it.key; if ( ! isNarrow() ) pick._it.fn(); }
	if ( focusSel && pick ) focusOn( pick );
	paintRanks();

}

function selectEvent( row, it ) {

	for ( const r of $( 'ev-list' ).querySelectorAll( '.ev' ) ) r.setAttribute( 'aria-pressed', r === row );
	evKey = it.key;
	it.fn();

}

// your place on each board, next to the best time
async function paintRanks() {

	const L = await leadersNow();
	if ( ! L || menuView !== 'modes' ) return;
	for ( const b of $( 'ev-list' ).querySelectorAll( '.ev[data-board]' ) ) {

		const m = b.dataset.board && L.me && L.me[ b.dataset.board ];
		b.classList.toggle( 'mine', !! m );
		const old = b.querySelector( '.rk' ); if ( old ) old.remove();
		if ( m ) { const r = document.createElement( 'i' ); r.className = 'rk' + ( m.rank === 1 ? ' p1' : '' ); r.textContent = '#' + m.rank; b.children[ 2 ].append( r ); }

	}

}

// ---------- account ----------
function refreshAccount( msg ) {

	devCheck();
	$( 'ac-out' ).style.display = account.user ? 'none' : '';
	$( 'ac-on' ).style.display = account.user ? '' : 'none';
	$( 'ac-name' ).textContent = account.user || '';
	$( 'ac-grow' ).hidden = $( 'ac-glink' ).hidden = ! ( account.user && acGoogle );
	$( 'ac-gstat' ).textContent = account.linked ? t( 'Seotud' ) : t( 'Sidumata' );
	$( 'ac-glink' ).textContent = account.linked ? t( 'Eemalda Google\'i seos' ) : t( 'Seo Google\'i kontoga' );
	$( 'u-acct' ).textContent = account.user || t( 'Logi sisse' ); $( 'u-acct' ).classList.toggle( 'on', !! account.user );
	paintPlayer();
	if ( hub && inMenu && menuView === 'home' ) hub.home();
	let fnd = ''; try { if ( account.user && game.data ) fnd = `${t( 'Tase' )} ${xp.level} · ${t( titleOf( xp.level ) )} · ${xp.total.toLocaleString( 'et-EE' )} XP · ${t( 'Vaatekohad' )} ${game.found.views.size}/${game.views.length} · ${t( 'Tallinna märgid' )} ${game.found.tokens.size}/${game.data.tokens.length} · ${t( 'Tanklad' )} ${game.progress().fuel}/${STATIONS.length}`; } catch { /* game not ready */ }
	$( 'ac-msg' ).textContent = msg !== undefined ? msg : account.enabled ? ( account.user ? fnd : t( 'Logi sisse, et sinu ajad läheksid edetabelisse.' ) ) : t( 'Kontod ei ole veel sisse lülitatud.' );

}

// the signed-out form has three faces: 'in' (email + password), 'up' (the same with a user name, for a new account)
// and 'name' (a first sign-in with Google picks its user name)
let acMode = 'in', acGoogle = false;
function setAcMode( m, focus ) {

	acMode = m; $( 'ac-out' ).dataset.mode = m;
	for ( const el of $( 'ac-out' ).querySelectorAll( '[data-m]' ) ) el.style.display = el.dataset.m.split( ' ' ).includes( m ) && ( acGoogle || ( el.id !== 'ac-gwrap' && el.id !== 'ac-or' ) ) ? '' : 'none';
	$( 'ac-gwrap' ).hidden = $( 'ac-or' ).hidden = false;
	$( 'ac-pass' ).autocomplete = m === 'up' ? 'new-password' : 'current-password';
	if ( focus && menuView === 'settings' ) focusOn( $( focus ).closest( '.nav' ) );

}

const acBusy = on => { for ( const id of [ 'ac-in', 'ac-up', 'ac-gok', 'ac-google' ] ) $( id ).disabled = on; };
for ( const id of [ 'ac-user', 'ac-mail', 'ac-pass' ] ) $( id ).onkeydown = e => { if ( e.code === 'Enter' || e.code === 'NumpadEnter' ) { e.stopPropagation(); e.preventDefault(); $( acMode === 'name' ? 'ac-gok' : acMode === 'up' ? 'ac-up' : 'ac-in' ).click(); return; } fieldKey( e ); };
$( 'ac-in' ).onclick = async () => { if ( ! account.enabled ) return refreshAccount(); if ( acMode !== 'in' ) { setAcMode( 'in', 'ac-mail' ); return refreshAccount(); } acBusy( true ); try { await account.signIn( $( 'ac-mail' ).value.trim(), $( 'ac-pass' ).value ); $( 'ac-pass' ).value = ''; refreshAccount(); resetReady = account.me().then( j => { checkReset( j ); refreshAccount(); } ); syncRecords(); } catch ( e ) { refreshAccount( e.message ); } acBusy( false ); };
$( 'ac-up' ).onclick = async () => { if ( ! account.enabled ) return refreshAccount(); if ( acMode !== 'up' ) { setAcMode( 'up', 'ac-user' ); return refreshAccount( t( 'Vali kasutajanimi, kirjuta e-post ja salasõna ning vajuta Loo konto.' ) ); } acBusy( true ); try { const r = await account.signUp( $( 'ac-user' ).value, $( 'ac-mail' ).value.trim(), $( 'ac-pass' ).value ); $( 'ac-pass' ).value = ''; setAcMode( 'in' ); refreshAccount( r === 'confirm' ? t( 'Saatsime sulle kinnituskirja. Ava kiri ja kinnita oma e-post.' ) : undefined ); } catch ( e ) { refreshAccount( e.message ); } acBusy( false ); };
$( 'ac-google' ).onclick = async () => { acBusy( true ); refreshAccount( t( 'Viime sind Google\'isse…' ) ); if ( ! await account.googleStart() ) { acBusy( false ); refreshAccount( t( 'Google\'iga sisselogimine ei õnnestunud. Proovi uuesti.' ) ); } };
$( 'ac-gok' ).onclick = async () => { acBusy( true ); try { await account.googleName( $( 'ac-user' ).value ); $( 'ac-user' ).value = ''; setAcMode( 'in' ); refreshAccount(); resetReady = account.me().then( j => { checkReset( j ); refreshAccount(); } ); syncRecords(); } catch ( e ) { refreshAccount( e.message ); } acBusy( false ); };
$( 'ac-gno' ).onclick = () => { account.googleCancel(); $( 'ac-user' ).value = ''; setAcMode( 'in' ); refreshAccount(); };
$( 'ac-off' ).onclick = () => { account.signOut(); refreshAccount(); };
$( 'ac-glink' ).onclick = async () => {

	const b = $( 'ac-glink' ); b.disabled = true;
	try {

		if ( account.linked ) { await account.unlink(); refreshAccount( t( 'Google\'i seos on eemaldatud.' ) ); }
		else { refreshAccount( t( 'Viime sind Google\'isse…' ) ); if ( await account.googleStart( true ) ) return; refreshAccount( t( 'Google\'iga sidumine ei õnnestunud. Proovi uuesti.' ) ); }

	} catch ( e ) { refreshAccount( e.message ); }
	b.disabled = false;

};
// the Google link of an account signed in earlier is asked from the server once
$( 'ac-forgot' ).onclick = async () => { const mail = $( 'ac-mail' ).value.trim(); if ( ! mail ) return refreshAccount( t( 'Kirjuta oma e-post ja vajuta uuesti.' ) ); try { await account.forgot( mail ); refreshAccount( t( 'Kui selle e-postiga konto on olemas, saatsime sinna salasõna vahetamise lingi.' ) ); } catch ( e ) { refreshAccount( e.message ); } };
setAcMode( 'in' );
account.google().then( on => { acGoogle = on; setAcMode( acMode ); refreshAccount(); } );
// back from the confirmation email or from Google: signed in, or a new Google account picks its user name on the account page
account.fromLink().then( r => {

	if ( r === 'linked' ) { showView( 'settings', { tab: 'acct' } ); refreshAccount( t( 'Google\'i konto on seotud. Nüüd saad sisse logida ka Google\'iga.' ) ); return; }
	if ( r === 'name' ) { $( 'ac-user' ).value = account.pending.suggest; setAcMode( 'name' ); showView( 'settings', { tab: 'acct' } ); setAcMode( 'name', 'ac-user' ); refreshAccount( '' ); return; }
	refreshAccount( typeof r === 'string' ? r : undefined );
	if ( r === true ) { resetReady = account.me().then( j => { checkReset( j ); refreshAccount(); } ); syncRecords(); }
	else if ( typeof r === 'string' ) showView( 'settings', { tab: 'acct' } );

} );

// The driving settings (model + driver aids) are kept per account: on sign-in and at start the account's choice comes down;
// an account that has none yet gets this device's. A change goes up a moment later. Guests keep them in the browser only.
var prefsT = 0, prefsReady = false; // var: setAid may run before this line
function prefsNow() { return { model: S.model, aid: S.aid, ctl: CTL.diff() }; }
function prefsChanged() {

	if ( ! account.user || ! prefsReady ) return;
	clearTimeout( prefsT );
	prefsT = setTimeout( () => account.putPrefs( prefsNow() ), 1500 );

}
async function prefsSync() {

	if ( ! account.user ) return;
	const p = await account.prefs();
	if ( p === undefined ) return; // could not be read: keep what this device has, try again next time
	prefsReady = true;
	if ( ! p ) { account.putPrefs( prefsNow() ); return; }
	if ( p.model === 'arcade' || p.model === 'drive' ) { S.model = p.model; store.set( 'model', S.model ); vehicle.model = S.model; }
	const a = p.aid;
	if ( a && typeof a === 'object' && [ 'auto', 'semi', 'manual' ].includes( a.box ) ) {

		S.aid = { abs: !! a.abs, tc: !! a.tc, esc: [ 0, 1, 2 ].includes( a.esc ) ? a.esc : 0, steer: [ 0, 1, 2 ].includes( a.steer ) ? a.steer : 0, brake: !! a.brake, box: a.box };
		store.set( 'aid', S.aid ); vehicle.setAssist( S.aid );

	}

	// the button map (Seaded > Kontroller): the account's wins; an account without one gets this device's on the next change
	if ( p.ctl && typeof p.ctl === 'object' ) { CTL.fromAccount( p.ctl ); ctlUI.refresh(); } else if ( Object.keys( CTL.diff() ).length ) account.putPrefs( prefsNow() );
	refreshUI();

}

// records set on this device go up to the boards (the server keeps only what beats the player's best there)
// An account whose progress was reset (worker: table resets; GET /api/me answers `reset`, a time): this device's progress goes
// too, once, before anything is synced up, and the page starts again as a new player (full onboarding).
const PROGRESS = [ 'xp', 'tokens2', 'views3', 'fuel1', 'food1', 'photo1', 'played', 'unlocksShown', 'starter', 'onb', 'distDone', 'acp', 'sess', 'cour', 'daily', 'tank', 'dz1', 'jumps', 'sj1', 'drift', 'cams', 'evcat', 'evday', 'car', 'rival' ];
function checkReset( me ) {

	if ( ! me || ! ( me.reset > store.get( 'resetSeen', 0 ) ) ) return false;
	try {

		for ( const k of Object.keys( localStorage ) ) {

			if ( ! k.startsWith( 'tsoit2.' ) ) continue;
			const n = k.slice( 7 );
			if ( PROGRESS.includes( n ) || n.startsWith( 'best.' ) || n.startsWith( 'ghost.' ) ) localStorage.removeItem( k );

		}

	} catch { /* private mode */ }
	store.set( 'resetSeen', me.reset );
	location.reload();
	return true;

}

let resetReady = account.user ? account.me().then( j => { checkReset( j ); refreshAccount(); } ) : Promise.resolve();
async function syncRecords() {

	await resetReady;

	prefsSync();

	const d = game.data;
	if ( ! account.user || ! d ) return;
	const carId = c => ( CAR_SPECS.find( s => s.id === c || s.name === c ) || { id: 'rally' } ).id;
	const times = [], scores = [];
	const ids = [ ...d.tracks.flatMap( T => [ T.id, T.id + '.r' ] ), ...d.sprints.map( ( s, i ) => s.id || 'sprint.' + i ) ];
	for ( const id of ids ) { const b = game.best( id ); if ( b && isFinite( b.t ) ) times.push( { track: id, ms: Math.round( b.t * 1000 ), car: carId( b.car ) } ); }
	for ( const k of [ 'dist', 'air', 'h' ] ) { const b = game.jumpBest[ k ]; if ( b ) scores.push( { board: 'jump.' + k, v: b.v, car: carId( b.car ) } ); }
	if ( game.sjBest ) scores.push( { board: 'jump.nomme', v: game.sjBest.v, car: carId( game.sjBest.car ) } );
	for ( const id in game.hpBest ) { const b = game.hpBest[ id ]; if ( b && /^[a-z0-9]{1,8}$/.test( id ) ) scores.push( { board: 'jump.harku.' + id, v: b.v, car: carId( b.car ) } ); }
	if ( game.driftBest ) scores.push( { board: 'drift', v: game.driftBest.v, car: carId( game.driftBest.car ) } );
	for ( const z of d.zones ) { const v = game.dzBest[ z.id ]; if ( v ) scores.push( { board: 'zone.dz.' + z.id, v, car: S.car } ); }
	const top = Math.max( 0, ...Object.values( game.camBest ) );
	if ( top ) scores.push( { board: 'speed', v: top, car: S.car } );
	{ const cb = store.get( 'courBest', 0 ); if ( cb >= 1 ) scores.push( { board: 'courier', v: cb, car: S.car } ); }
	account.sync( { times, scores } ).then( r => {

		// new bests the server has not seen need their recording (the ghost kept on this device with the best)
		for ( const id of ( r && r.need ) || [] ) {

			const b = game.best( id ), g = store.get( 'ghost.' + id, null );
			if ( b && g ) account.submit( id, b.t, carId( b.car ), presetOf( S.aid ), undefined, g, S.colors[ carId( b.car ) ] || 0 );

		}

	} );
	// what this device has found goes up, what the account found elsewhere comes down
	account.found( [ ...game.found.views ], [ ...game.found.tokens ], [ ...game.found.fuel ], career ? { food: [ ...career.found.food ], photo: [ ...career.found.photo ], secret: secrets.keys() } : null ).then( r => { if ( r ) { game.mergeFound( r.views, r.tokens, r.fuel ); career && career.mergeFound( r.more ); if ( r.more && secrets.merge( r.more.secret ) ) sortGarage(); refreshAccount(); checkUnlocks(); refreshUI(); } } );
	xpSync().then( () => refreshAccount() );

}

// ---------- leaderboards ----------
// Left: the groups (overall, circuits, sprint, jumps, drift, speed) and the boards in the group with the leader and
// your place. Right: the chosen board's top 50; a name opens that player's records.
// Lap and sprint times: less is better. Jumps, drift and speed: more is better.
let lbSub = null; // { board } | { player } | { overall } | null
let lbGen = 0, lbListGen = 0, lbPrev = null, pendingBoard = null, lbT = 0;
let lbGroup = store.get( 'lbgroup', 'overall' );

const carName = id => { const c = CAR_SPECS.find( s => s.id === id ); return c ? c.name : id || ''; };
function boardInfo( id ) {

	const d = game.data || { tracks: [], sprints: [] };
	const fmtN = n => Math.round( n ).toLocaleString( 'et-EE' );
	if ( id === 'jump.nomme' ) return { group: 'jump', name: t( 'Nõmme suusahüppemägi' ), fmt: v => v.toFixed( 1 ) + ' m' };
	if ( id.startsWith( 'jump.harku.' ) ) { const f = stuntpark.jumps.find( q => q.id === id.slice( 11 ) ); return { group: 'jump', name: 'Harku · ' + ( f ? t( f.name ) : id.slice( 11 ) ), fmt: v => v.toFixed( 1 ) + ' m' }; }
	if ( id.startsWith( 'jump.' ) ) {

		const k = id.slice( 5 );
		return { group: 'jump', name: t( { dist: 'Pikim hüpe', air: 'Kauem õhus', h: 'Kõrgeim hüpe' }[ k ] ), fmt: v => k === 'air' ? v.toFixed( 2 ) + ' s' : v.toFixed( 1 ) + ' m' };

	}

	if ( id === 'drift' ) return { group: 'drift', name: t( 'Suurim driftikombo' ), fmt: fmtN };
	if ( id.startsWith( 'zone.dz.' ) ) { const z = ( d.zones || [] ).find( q => 'zone.dz.' + q.id === id ); return { group: 'drift', name: z ? z.name : id.slice( 8 ), fmt: fmtN }; }
	if ( id.startsWith( 'zone.' ) ) return { group: 'drift', name: id.slice( 5 ), fmt: fmtN };
	if ( id === 'speed' ) return { group: 'speed', name: t( 'Suurim kiirus kaamera all' ), fmt: v => Math.round( v ) + ' km/h' };
	if ( id === 'courier' ) return { group: 'courier', name: t( 'Kulleri reiting' ), fmt: v => v.toFixed( 2 ).replace( '.', getLang() === 'en' ? '.' : ',' ) + ' ★' };
	const ms = v => fmtTime( v / 1000 );
	// career.js: street records ('st.<street>.a|b') and the daily drive ('daily.<yyyymmdd>')
	if ( id.startsWith( 'st.' ) ) return { group: 'street', name: career.streetName( id ), fmt: ms };
	if ( id.startsWith( 'daily.' ) ) return { group: 'daily', name: t( 'Päeva sõit' ) + ' ' + id.slice( 12, 14 ) + '.' + id.slice( 10, 12 ), fmt: ms };
	if ( id.startsWith( 'sprint.' ) ) { const s = d.sprints.find( ( q, i ) => ( q.id || 'sprint.' + i ) === id ); return { group: 'sprint', name: s ? s.name : id, fmt: ms }; }
	const rev = id.endsWith( '.r' ), T = d.tracks.find( x => x.id === ( rev ? id.slice( 0, - 2 ) : id ) );
	return { group: 'circuit', name: ( T ? T.name : id ) + ( rev ? ' · ' + t( 'tagurpidi' ) : '' ), fmt: ms };

}

function allBoards() {

	const d = game.data || { tracks: [], sprints: [], zones: [] };
	return [
		[ t( 'Ringrajad' ), d.tracks.flatMap( T => [ T.id, T.id + '.r' ] ) ],
		[ t( 'Sprint' ), d.sprints.map( ( q, i ) => q.id || 'sprint.' + i ) ],
		[ t( 'Päeva sõit' ), career.dailyOf() ? [ career.dailyOf().id ] : [] ],
		// the street records: the ones you have driven, then the longest streets
		[ t( 'Tänavarekordid' ), [ ...new Set( [ ...career.streets.flatMap( q => [ q.id + '.a', q.id + '.b' ] ).filter( id => game.best( id ) ), ...career.streets.slice( 0, 12 ).map( q => q.id + '.a' ) ] ) ] ],
		[ t( 'Hüpped' ), [ 'jump.nomme', ...stuntpark.jumps.map( f => 'jump.harku.' + f.id ), 'jump.dist', 'jump.air', 'jump.h' ] ],
		[ t( 'Drift' ), [ 'drift', ...d.zones.map( z => 'zone.dz.' + z.id ) ] ],
		[ t( 'Kiirus' ), [ 'speed' ] ],
		[ t( 'Kuller' ), [ 'courier' ] ],
	];

}

const lbEl = () => $( 'boardlist' );
function lbHead( text, into = lbEl() ) { const e = document.createElement( 'div' ); e.className = 'mhead'; e.textContent = text; into.append( e ); }
function lbNote( text, fn, into = lbEl() ) {

	const e = document.createElement( fn ? 'button' : 'div' );
	e.className = 'lbnote' + ( fn ? ' nav' : '' ); e.textContent = text;
	if ( fn ) e.onclick = fn;
	into.append( e ); return e;

}
// one place on a board: rank, name, value, car
// driver-aid badge next to a time: which preset it was set with (nothing for records from before aids existed)
const AID_TAG = { easy: [ 'A', 'Algaja' ], medium: [ 'K', 'Keskmine' ], pro: [ 'P', 'Pro' ], custom: [ 'C', 'Kohandatud' ] };
const AID_TAG_EN = { easy: 'B', medium: 'I', pro: 'P', custom: 'C' };
function aidBadge( a ) {

	if ( ! AID_TAG[ a ] ) return '';
	return `<span class="aidb aid-${a}" title="${t( 'Abid: ' + AID_TAG[ a ][ 1 ] )}">${getLang() === 'en' ? AID_TAG_EN[ a ] : AID_TAG[ a ][ 0 ]}</span>`;

}

function lbLine( rank, name, value, sub, mine, fn, assist, into = lbEl() ) {

	const b = document.createElement( fn ? 'button' : 'div' );
	b.className = 'lbline' + ( fn ? ' nav' : '' ) + ( mine ? ' mine' : '' ) + ( rank <= 3 ? ' p' + rank : '' );
	b.innerHTML = '<i></i><b></b><em></em><small></small>';
	b.children[ 0 ].textContent = rank; b.children[ 1 ].textContent = name; b.children[ 2 ].textContent = value; b.children[ 3 ].textContent = sub;
	const lv = account.levelOf( name );
	if ( lv ) { const c = document.createElement( 'span' ); c.className = 'lvl'; c.textContent = lv; c.title = t( 'Tase' ) + ' ' + lv; b.children[ 1 ].prepend( c ); }
	if ( assist ) b.children[ 2 ].insertAdjacentHTML( 'afterbegin', aidBadge( assist ) );
	if ( fn ) b.onclick = fn;
	into.append( b ); return b;

}

// the right pane: a title, then the lines
function lbStart( title, sub, kind ) {

	lbSub = sub;
	$( 'lb-best' ).textContent = '';
	$( 'lb-h' ).textContent = title;
	$( 'lb-kind' ).textContent = kind || t( 'Edetabel' );
	{ const k = sub && sub.board ? boardKind( sub.board ) : null; if ( k ) $( 'lb-kind' ).dataset.k = k; else delete $( 'lb-kind' ).dataset.k; }
	lbEl().innerHTML = '';
	$( 'lb-detail' ).querySelector( '.dbody' ).scrollTop = 0;
	return ++ lbGen;

}

function lbMark( key ) { for ( const r of $( 'lb-list' ).querySelectorAll( '.ev' ) ) r.setAttribute( 'aria-pressed', r.dataset.key === key ); }
function lbRedraw() { buildBoards( false ); if ( ! lbSub ) return; if ( lbSub.board ) openBoard( lbSub.board, true ); else if ( lbSub.player ) openPlayer( lbSub.player, true ); else openOverall( true ); }
const redrawSub = s => { if ( s.board ) openBoard( s.board, true ); else if ( s.overall ) openOverall( true ); else if ( s.player ) openPlayer( s.player, true ); };

// the boards of a group, with the leader and your place
const GICON = { circuit: SVG( '<path d="M10 34C5 24 12 10 24 10s15 4 14 12-8 6-8 12 8 6 8 6"/>' ), sprint: SVG( '<circle cx="10" cy="36" r="4"/><circle cx="38" cy="12" r="4"/><path d="M13 33Q30 30 24 24T35 15" stroke-dasharray="4 3.5"/>' ), jump: ICON.jump, drift: ICON.zone, speed: ICON.cam, overall: SVG( '<path d="M14 8h20v10a10 10 0 0 1-20 0z"/><path d="M14 12H7v3a7 7 0 0 0 7 7M34 12h7v3a7 7 0 0 1-7 7M24 28v8M16 40h16"/>' ) };
const LB_ICONS = [ 'circuit', 'sprint', 'jump', 'drift', 'speed' ];
function buildLbTabs() {

	const tabs = $( 'lb-tabs' );
	tabs.innerHTML = '';
	const groups = [ [ 'overall', t( 'Üldarvestus' ) ], ...allBoards().map( ( g, i ) => [ String( i ), g[ 0 ] ] ) ];
	if ( ! groups.some( g => g[ 0 ] === lbGroup ) ) lbGroup = 'overall';
	for ( const [ id, name ] of groups ) {

		const b = document.createElement( 'button' );
		b.className = 'tab nav'; b.setAttribute( 'role', 'tab' ); b.dataset.t = id; b.textContent = name;
		{ const g = allBoards()[ + id ], k = g && g[ 1 ].length ? boardKind( g[ 1 ][ 0 ] ) : null; if ( id !== 'overall' && k ) b.dataset.k = k; }
		b.setAttribute( 'aria-selected', id === lbGroup );
		b.onclick = () => { lbGroup = id; store.set( 'lbgroup', id ); for ( const x of tabs.children ) x.setAttribute( 'aria-selected', x === b ); renderBoardList( false, true ); };
		tabs.append( b );

	}

}

async function buildBoards( focusSel ) {

	buildLbTabs();
	await renderBoardList( focusSel !== false, false );

}

async function renderBoardList( focusSel, autoOpen ) {

	const gen = ++ lbListGen, el = $( 'lb-list' );
	el.innerHTML = '';
	if ( ! account.user ) lbNote( t( 'Logi sisse, et ka sinu tulemused edetabelisse jõuaksid.' ) + ' ›', () => showView( 'settings', { tab: 'acct' } ), el );
	const wait = lbNote( t( 'Laen edetabeleid…' ), null, el );
	const L = await leadersNow();
	if ( gen !== lbListGen ) return;
	wait.remove();
	if ( ! L ) { lbNote( t( 'Edetabeleid ei saanud laadida. Proovi hiljem uuesti.' ), null, el ); return; }
	const row = ( key, thumb, title, right, sub, mine, open ) => {

		const b = document.createElement( 'button' );
		b.className = 'ev nav' + ( mine ? ' mine' : '' ); b.dataset.key = key;
		{ const k = boardKind( key ); if ( k ) b.dataset.k = k; }
		b.innerHTML = `<span class="thumb">${thumb}</span><b></b><em></em><small></small>`;
		b.children[ 1 ].textContent = title; b.children[ 2 ].textContent = right; b.children[ 3 ].textContent = sub;
		b.onclick = () => { open( false ); focusOn( $( 'lb-detail' ).querySelector( '.nav:not(.dback)' ) || b ); };
		b._peek = () => { clearTimeout( lbT ); lbT = setTimeout( () => open( true ), 150 ); };
		el.append( b ); return b;

	};

	const rows = [];
	if ( lbGroup === 'overall' ) {

		const o1 = L.overall[ 0 ], mo = L.myOverall;
		rows.push( row( 'overall', GICON.overall, t( 'Üldarvestus' ), o1 ? `${o1.username} · ${o1.pts} p` : '-', ( mo ? `${t( 'Sina' )}: ${mo.rank}. · ${mo.pts} p · ` : '' ) + t( 'Punktid iga edetabeli kümne parima koha eest' ), mo && mo.rank === 1, q => openOverall( q ) ) );

	} else {

		const gi = + lbGroup, [ , ids ] = allBoards()[ gi ] || [ '', [] ];
		for ( const id of ids ) {

			const info = boardInfo( id ), top = L.boards[ id ], me = L.me && L.me[ id ];
			const sub = [ top ? `${top.username} · ${carName( top.car )}` : t( 'Veel tulemusi ei ole' ) ];
			if ( top ) sub.push( `${top.n} ${t( top.n === 1 ? 'mängija' : 'mängijat' )}` );
			if ( me ) sub.push( `${t( 'Sina' )}: ${me.rank}. · ${info.fmt( me.v )}` );
			rows.push( row( id, GICON[ LB_ICONS[ gi ] ] || GICON.circuit, info.name, top ? info.fmt( top.v ) : '-', sub.join( ' · ' ), me && me.rank === 1, q => openBoard( id, q ) ) );

		}

	}

	// what the right pane shows: the board asked for, the one open already, or the first of the group
	const want = pendingBoard; pendingBoard = null;
	const keyNow = lbSub ? ( lbSub.board || ( lbSub.overall ? 'overall' : null ) ) : null;
	let pick = rows.find( r => r.dataset.key === want ) || ( ! autoOpen && rows.find( r => r.dataset.key === keyNow ) ) || rows[ 0 ];
	if ( pick ) {

		lbMark( pick.dataset.key );
		if ( want ) { pick.click(); } else if ( ! isNarrow() && ( autoOpen || ! lbSub || ! rows.some( r => r.dataset.key === keyNow ) ) ) pick._peek();
		if ( focusSel && ! want ) focusOn( pick );

	}

}

// the full board of one race, from the leaderboard screen or from the race's own pane
function gotoBoard( id ) {

	const gi = allBoards().findIndex( g => g[ 1 ].includes( id ) );
	lbGroup = gi < 0 ? 'overall' : String( gi );
	store.set( 'lbgroup', lbGroup );
	pendingBoard = id;
	showView( 'boards' );

}

async function openBoard( id, quiet ) {

	const info = boardInfo( id ), gen = lbStart( info.name, { board: id } );
	lbMark( id );
	if ( ! quiet ) openDetail();
	const wait = lbNote( t( 'Laen edetabelit…' ) );
	const B = await account.boardFull( id );
	if ( gen !== lbGen ) return;
	wait.remove();
	if ( ! B ) { lbNote( t( 'Edetabelit ei saanud laadida. Proovi hiljem uuesti.' ) ); return; }
	// v3 (11 Dec 2026): your place in the title row, the rival just ahead (or just behind) with a button to race their
	// ghost, a filter by driver aids, and the board as a timing sheet (place, driver and car, aids, gap, result)
	$( 'lb-best' ).textContent = B.me ? `${t( 'SINU PARIM' )}: ${B.me.rank}.` : '';
	const timed = [ 'circuit', 'sprint', 'street', 'daily' ].includes( info.group );
	const ghosts = B.rows.length && ghostBoard( id ) ? new Set( await Promise.resolve( account.ghosts( id ) ).catch( () => [] ) || [] ) : new Set();
	if ( gen !== lbGen ) return;
	const gap = ( r, lead ) => r === lead ? '—' : timed ? '+' + ( ( r.v - lead.v ) / 1000 ).toFixed( 2 ).replace( '.', getLang() === 'en' ? '.' : ',' ) + ' s' : '−' + info.fmt( Math.abs( lead.v - r.v ) );
	if ( B.me && B.rows.length > 1 ) {

		const mi = B.rows.findIndex( r => r.mine ), other = mi > 0 ? B.rows[ mi - 1 ] : mi === 0 ? B.rows[ 1 ] : null;
		if ( other ) {

			const box = document.createElement( 'div' ); box.className = 'lbrival';
			const me = B.rows[ mi ], ahead = mi > 0;
			box.innerHTML = '<span class="ui-label collect"></span><b></b><small></small>';
			box.children[ 0 ].textContent = t( ahead ? 'Lähim rivaal' : 'Sinu jälitaja' );
			box.children[ 1 ].textContent = other.username;
			box.children[ 2 ].textContent = ahead ? `${gap( me, other )} ${t( 'sinust ees' )} · ${carName( other.car )}` : `${gap( other, me )} ${t( 'sinust taga' )} · ${carName( other.car )}`;
			if ( ghosts.has( other.username ) ) { const go = document.createElement( 'button' ); go.className = 'ui-btn primary nav'; go.textContent = t( 'Sõida kummituse vastu' ); go.onclick = () => raceGhostOn( id, other.username ); box.append( go ); }
			lbEl().append( box );

		}

	}

	if ( ! B.rows.length ) { lbNote( t( 'Siin pole veel kellegi tulemust. Sõida esimesena!' ) ); return; }
	const aids = [ ...new Set( B.rows.map( r => r.assist ).filter( Boolean ) ) ];
	let rowsBox = null;
	const draw = () => {

		rowsBox.innerHTML = '';
		const head = document.createElement( 'div' ); head.className = 'lbsheet-h';
		for ( const h of [ '#', t( 'Sõitja' ), t( 'Abid' ), t( 'Vahe' ), t( 'Tulemus' ) ] ) { const c = document.createElement( 'span' ); c.textContent = h; head.append( c ); }
		rowsBox.append( head );
		const list = lbAid === 'all' ? B.rows : B.rows.filter( r => r.assist === lbAid );
		if ( ! list.length ) { lbNote( t( 'Selliste abidega tulemusi ei ole.' ), null, rowsBox ); return; }
		for ( const r of list ) {

			const b = document.createElement( 'button' ); b.className = 'lbline sheet nav' + ( r.mine ? ' mine' : '' ) + ( r.rank <= 3 ? ' p' + r.rank : '' );
			b.innerHTML = '<i></i><span class="who"><b></b><small></small></span><span class="aid"></span><span class="gap"></span><em></em>';
			b.children[ 0 ].textContent = String( r.rank ).padStart( 2, '0' );
			b.querySelector( '.who b' ).textContent = r.username; b.querySelector( '.who small' ).textContent = carName( r.car );
			const lv = account.levelOf( r.username );
			if ( lv ) { const c = document.createElement( 'span' ); c.className = 'lvl'; c.textContent = lv; c.title = t( 'Tase' ) + ' ' + lv; b.querySelector( '.who b' ).prepend( c ); }
			if ( r.assist ) b.querySelector( '.aid' ).innerHTML = aidBadge( r.assist );
			b.querySelector( '.gap' ).textContent = gap( r, list[ 0 ] );
			b.children[ 4 ].textContent = info.fmt( r.v );
			b.onclick = () => openPlayer( r.username );
			rowsBox.append( b );

		}

	};
	if ( aids.length > 1 ) {

		const bar = document.createElement( 'div' ); bar.className = 'lbaids';
		const lab = document.createElement( 'span' ); lab.className = 'ui-label'; lab.textContent = t( 'Juhiabid' ); bar.append( lab );
		for ( const k of [ 'all', 'pro', 'medium', 'easy', 'custom' ] ) {

			if ( k !== 'all' && ! aids.includes( k ) ) continue;
			const c = document.createElement( 'button' ); c.className = 'nav'; c.dataset.a = k;
			c.textContent = k === 'all' ? t( 'Kõik' ) : t( AID_TAG[ k ][ 1 ] ) + ' (' + ( getLang() === 'en' ? AID_TAG_EN[ k ] : AID_TAG[ k ][ 0 ] ) + ')';
			c.setAttribute( 'aria-pressed', k === lbAid );
			c.onclick = () => { lbAid = k; for ( const x of bar.querySelectorAll( 'button' ) ) x.setAttribute( 'aria-pressed', x === c ); draw(); };
			bar.append( c );

		}

		lbEl().append( bar );

	}

	if ( ! aids.includes( lbAid ) ) lbAid = 'all';
	rowsBox = document.createElement( 'div' ); rowsBox.className = 'lbsheet'; lbEl().append( rowsBox );
	draw();
	if ( B.me && B.me.rank > 50 ) { lbHead( t( 'Sina' ) ); lbLine( B.me.rank, account.user, info.fmt( B.me.v ), carName( B.me.car ), true, null, B.me.assist ); }
	else if ( ! B.me && account.user ) lbNote( t( 'Sinu tulemust siin veel ei ole.' ) );

}

async function openOverall( quiet ) {

	const gen = lbStart( t( 'Üldarvestus' ), { overall: true } );
	lbMark( 'overall' );
	if ( ! quiet ) openDetail();
	const wait = lbNote( t( 'Laen edetabelit…' ) );
	const L = await leadersNow();
	if ( gen !== lbGen ) return;
	wait.remove();
	if ( ! L ) { lbNote( t( 'Edetabelit ei saanud laadida. Proovi hiljem uuesti.' ) ); return; }
	lbNote( t( 'Iga edetabeli kümme parimat saavad punkte: 25, 18, 15, 12, 10, 8, 6, 4, 2 ja 1.' ) );
	if ( ! L.overall.length ) lbNote( t( 'Siin pole veel kellegi tulemust. Sõida esimesena!' ) );
	const line = r => lbLine( r.rank, r.username, r.pts + ' p', `${r.wins} × 1. · ${r.podiums} × ${t( 'poodium' )} · ${r.boards} ${t( 'edetabelit' )}`, r.mine, () => openPlayer( r.username ) );
	for ( const r of L.overall ) line( r );
	if ( L.myOverall && L.myOverall.rank > 20 ) { lbHead( t( 'Sina' ) ); line( L.myOverall ); }

}

async function openPlayer( name, quiet ) {

	const back = lbSub && ! lbSub.player ? lbSub : lbPrevSub;
	lbPrevSub = back;
	lbPrev = back ? () => redrawSub( back ) : null;
	const gen = lbStart( name, { player: name }, t( 'Mängija' ) );
	if ( ! quiet ) openDetail();
	const wait = lbNote( t( 'Laen…' ) );
	const P = await account.player( name );
	if ( gen !== lbGen ) return;
	wait.remove();
	if ( lbPrev ) lbNote( '‹ ' + t( 'Tagasi' ), () => lbPrev() );
	if ( ! P ) { lbNote( t( 'Mängijat ei leitud.' ) ); return; }
	if ( P.overall ) lbNote( `${t( 'Üldarvestus' )}: ${P.overall.rank}. · ${P.overall.pts} p · ${P.overall.wins} × 1.` );
	const rows = new Map( P.rows.map( r => [ r.board, r ] ) );
	let any = false;
	for ( const [ group, ids ] of allBoards() ) {

		const mine = ids.filter( id => rows.has( id ) );
		if ( ! mine.length ) continue;
		lbHead( group ); any = true;
		for ( const id of mine ) { const r = rows.get( id ), info = boardInfo( id ); lbLine( r.rank, info.name, info.fmt( r.v ), `${carName( r.car )} · ${r.rank}/${r.n}`, P.username === account.user, () => openBoard( id ), r.assist ); }

	}

	// boards the game no longer has (a renamed zone) are left out
	if ( ! any ) lbNote( t( 'Sellel mängijal pole veel tulemusi.' ) );

}
let lbPrevSub = null;

// ---------- language ----------
function applyLang() {

		localize();
	refreshUI();
	refreshAccount();
	if ( menuView === 'modes' ) buildModeList( false );
	if ( menuView === 'boards' ) lbRedraw();
	if ( menuView === 'home' && hub ) hub.home();
	if ( menuView === 'career' && hub ) hub.career();
	for ( const el of document.querySelectorAll( '[data-mp] .ctl button' ) ) el.setAttribute( 'aria-label', t( { prev: 'Eelmine lugu', play: 'Esita / paus', next: 'Järgmine lugu', shuf: 'Juhuslik järjestus', list: 'Esitusloend' }[ el.dataset.a ] ) );
	for ( const el of document.querySelectorAll( '[data-mp]' ) ) { el.querySelector( '.pl h4' ).textContent = t( 'Esitusloend' ); el.querySelector( '.sk' ).setAttribute( 'aria-label', t( 'Loo asukoht' ) ); el.querySelector( '.vl' ).setAttribute( 'aria-label', t( 'Muusika' ) ); }
	updateMiniPlayer();
	placePill();

}
if ( document.fonts ) document.fonts.ready.then( () => placePill() );


// ---------- input ----------
const keys = new Set();
const touch = { left: false, right: false, gas: false, brake: false, hand: false, nitro: false, steer: 0, steerOn: false };
const ctl = { throttle: 0, brake: 0, steer: 0, handbrake: false, spin: false, clutch: false, nitro: 0, wheel: false };

addEventListener( 'pointerdown', () => audio.unlock() );
addEventListener( 'pointerup', () => audio.unlock() ); // touch screens only count the lift of the finger as a gesture
addEventListener( 'keydown', e => {

	audio.unlock();
	if ( gating ) { e.preventDefault(); return; }
	if ( photo ) {

		if ( e.code === 'Escape' || e.code === 'KeyV' ) photoMode( false );
		else if ( e.code === 'Enter' || e.code === 'Space' ) photoSave();
		else keys.add( e.code );
		e.preventDefault();
		return;

	}

	if ( mapOpen ) {

		if ( e.code === 'Escape' || CTL.actionsOfKey( e.code ).includes( 'map' ) ) closeMap();
		else if ( e.code === 'Enter' || e.code === 'Space' ) { const p = big.toEN( big.w / 2, big.h / 2 ); teleport( p.E, p.N ); }
		else if ( e.code === 'Equal' || e.code === 'NumpadAdd' || e.code === 'KeyE' ) big.zoomAt( 0.7 );
		else if ( e.code === 'Minus' || e.code === 'NumpadSubtract' || e.code === 'KeyQ' ) big.zoomAt( 1 / 0.7 );
		else keys.add( e.code );
		e.preventDefault();
		return;

	}

	if ( inMenu || paused ) {

		const m = { ArrowUp: - 1, ArrowDown: 1, KeyW: - 1, KeyS: 1 }[ e.code ];
		if ( m || { ArrowLeft: 1, ArrowRight: 1, KeyA: 1, KeyD: 1 }[ e.code ] ) navKeys( true );
		if ( m ) { moveDir( 0, m ); e.preventDefault(); return; }
		const s = { ArrowLeft: - 1, ArrowRight: 1, KeyA: - 1, KeyD: 1 }[ e.code ];
		if ( s ) { navSide( s ); e.preventDefault(); return; }
		if ( e.code === 'Enter' || e.code === 'Space' ) { navOk(); e.preventDefault(); return; }
		const sec = { KeyQ: - 1, KeyE: 1 }[ e.code ], tb = { PageUp: - 1, PageDown: 1, BracketLeft: - 1, BracketRight: 1 }[ e.code ];
		if ( sec && inMenu && ! paused ) { cycleSection( sec ); e.preventDefault(); return; }
		if ( sec || tb ) { cycleTabs( sec || tb ); e.preventDefault(); return; }
		if ( e.code === 'Escape' && paused ) pauseBack();
		else if ( e.code === 'Escape' && inMenu && menuView !== 'home' ) menuBack();
		return;

	}

	keys.add( e.code );
	const acts = CTL.actionsOfKey( e.code );
	if ( acts.length || [ 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space' ].includes( e.code ) ) e.preventDefault();
	if ( e.repeat || ! started ) return;
	if ( e.code === 'Escape' ) setPaused( true );
	// the button map (src/controls.js, Seaded > Kontroller)
	for ( const a of acts ) keyAction( a );

} );
// a pressed action (keys and pad alike); the held ones (gas, brake, steering, handbrake, nitro, wheelspin, clutch) are read in readInput
function keyAction( a ) {

	if ( a === 'pause' ) setPaused( true );
	else if ( a === 'up' ) vehicle.shift( 1 );
	else if ( a === 'down' ) vehicle.shift( - 1 );
	else if ( a === 'box' ) { cycle( 'box', 1 ); toast( t( OPTS.box.names[ OPTS.box.values.indexOf( S.aid.box ) ] ) ); }
	else if ( a === 'cam' ) cycleCam();
	else if ( a === 'reset' ) rewind();
	else if ( a === 'horn' ) audio.horn();
	else if ( a === 'fps' ) $( 'fps' ).style.display = $( 'fps' ).style.display === 'none' ? 'block' : 'none';
	else if ( a === 'map' ) openMap();
	else if ( a === 'photo' ) photoMode( true );
	else if ( a === 'next' ) audio.nextTrack( true );
	else if ( a === 'prev' ) audio.prevTrack();
	else if ( a === 'play' ) audio.togglePlay();
	else if ( a === 'bug' ) devOpen();

}
// F1: the controls page, from anywhere (driving: the pause menu's "Kontroller"; menu: Seaded > Kontroller)
addEventListener( 'keydown', e => {

	if ( e.code !== 'F1' || ctlUI.waiting ) return;
	e.preventDefault(); e.stopImmediatePropagation();
	openControls();

}, true );
addEventListener( 'keyup', e => keys.delete( e.code ) );
addEventListener( 'blur', () => { keys.clear(); rumbleStop(); if ( started && ! inMenu && ! paused && ! mapOpen && ! photo ) setPaused( true ); } );

// the garage: A held for 2 s drives off with the car on the turntable, wherever the focus is (Martin, 9 Dec 2026).
// The drive button fills up while it is held; letting go before that does nothing more than the press did.
const HOLD_MS = 2000;
let holdT0 = 0;
function garageHold( down, fresh, now ) {

	const btn = $( 'g-go' ), here = inMenu && ! paused && menuView === 'garage';
	if ( fresh && here ) holdArmed = true; // only a press made in the garage counts (not A still held from the pause menu)
	if ( ! down ) holdArmed = false;
	const on = down && holdArmed && here && carOpen( viewId() );
	if ( ! on ) { if ( holdT0 ) { holdT0 = 0; btn.classList.remove( 'holding' ); btn.style.removeProperty( '--hold' ); } return; }
	if ( ! holdT0 ) { holdT0 = now; btn.classList.add( 'holding' ); }
	const k = Math.min( 1, ( now - holdT0 ) / HOLD_MS );
	btn.style.setProperty( '--hold', ( k * 100 ).toFixed( 1 ) + '%' );
	if ( k >= 1 ) { holdT0 = 0; btn.classList.remove( 'holding' ); btn.style.removeProperty( '--hold' ); holdArmed = false; garageGo(); }

}
let holdArmed = false;
const padPrev = {};
let padNavT = 0, padHeld = 0, padSeen = false, padLast = null, wheelTold = false;
function pollPad( dt ) {

	const all = navigator.getGamepads ? navigator.getGamepads() : [];
	if ( ! wheelTold && ! CTL.wheelCfg() && [ ...all ].some( g => g && g.connected && CTL.looksLikeWheel( g ) ) ) { wheelTold = true; toast( t( 'Rool leitud: seadista see Seaded › Kontroller › Rool ja pedaalid' ) ); }
	const gp = CTL.pickPad( all ); // never the wheel or the pedals (src/controls.js)
	if ( ! gp ) return null;
	if ( ! padSeen ) { padSeen = true; toast( t( 'Pult ühendatud' ) ); }
	const b = i => gp.buttons[ i ] || { value: 0, pressed: false };
	const edge = i => { const p = b( i ).pressed, was = padPrev[ i ]; padPrev[ i ] = p; return p && ! was; };
	const ev = {};
	for ( const i of [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 ] ) ev[ i ] = edge( i );
	padLast = gp;
	if ( ctlUI.pad( gp ) ) return null; // the controls page waits for a button: nothing else reads the pad meanwhile

	if ( mapOpen ) {

		const lx = gp.axes[ 0 ] || 0, ly = gp.axes[ 1 ] || 0;
		const dz = v => Math.abs( v ) < 0.15 ? 0 : v;
		if ( dz( lx ) || dz( ly ) ) big.pan( - dz( lx ) * 700 * dt, - dz( ly ) * 700 * dt );
		const zi = ( gp.buttons[ 7 ] || { value: 0 } ).value, zo = ( gp.buttons[ 6 ] || { value: 0 } ).value;
		if ( zi > 0.05 || zo > 0.05 ) big.zoomAt( Math.exp( ( zo - zi ) * dt * 2.5 ) );
		if ( ev[ 0 ] ) { const p = big.toEN( big.w / 2, big.h / 2 ); teleport( p.E, p.N ); }
		if ( ev[ 1 ] || ev[ 3 ] || ev[ 8 ] || ev[ 9 ] || CTL.padPressed( ev, 'map' ) ) closeMap();
		return null;

	}

	if ( inMenu || paused ) {
		const ly = gp.axes[ 1 ] || 0, lx = gp.axes[ 0 ] || 0;
		let v = ev[ 12 ] ? - 1 : ev[ 13 ] ? 1 : 0, h = ev[ 14 ] ? - 1 : ev[ 15 ] ? 1 : 0;
		// the stick and a held D-pad: one step at once, then again after 0.38 s and every 0.13 s while held
		const now = performance.now(), sv = Math.abs( ly ) > 0.6 && Math.abs( ly ) >= Math.abs( lx ) ? Math.sign( ly ) : gp.buttons[ 12 ]?.pressed ? - 1 : gp.buttons[ 13 ]?.pressed ? 1 : 0;
		const sh = sv ? 0 : Math.abs( lx ) > 0.6 ? Math.sign( lx ) : gp.buttons[ 14 ]?.pressed ? - 1 : gp.buttons[ 15 ]?.pressed ? 1 : 0;
		const held = sv * 2 + sh;
		if ( ! held ) padNavT = 0, padHeld = 0;
		else if ( held !== padHeld ) { padHeld = held; padNavT = now + 380; if ( ! v && ! h ) { v = sv; h = sh; } }
		else if ( now >= padNavT ) { padNavT = now + 130; v = sv; h = sh; }
		else if ( v || h ) { v = 0; h = 0; } // the D-pad edge of a step already taken
		if ( v || h || ev[ 0 ] ) navKeys( true );
		if ( v ) moveDir( 0, v );
		if ( h ) navSide( h );
		if ( ev[ 0 ] ) { audio.unlock(); navOk(); }
		garageHold( b( 0 ).pressed, ev[ 0 ], now );
		// main menu: LB / RB walk the sections, LT / RT the tabs inside one. Pause menu: LB / RB are its tabs
		const menu = inMenu && ! paused;
		if ( ev[ 4 ] ) menu ? cycleSection( - 1 ) : cycleTabs( - 1 );
		if ( ev[ 5 ] ) menu ? cycleSection( 1 ) : cycleTabs( 1 );
		if ( ev[ 6 ] && menu ) cycleTabs( - 1 );
		if ( ev[ 7 ] && menu ) cycleTabs( 1 );
		if ( ev[ 1 ] && paused ) pauseBack();
		else if ( ev[ 9 ] && paused ) setPaused( false );
		else if ( ev[ 1 ] && inMenu && menuView !== 'home' ) menuBack();
		return null;

	}

	// the button map (src/controls.js). Default Xbox layout (Martin, 11 Dec 2026): A handbrake, B wheelspin, X / Y gears, LB nitro,
	// RB camera, R3 clutch, D-pad up back on the road, D-pad left / right music, Back map, Start pause (D-pad down: the offer below)
	if ( CTL.padPressed( ev, 'pause' ) ) { setPaused( true ); return null; }
	if ( CTL.padPressed( ev, 'map' ) ) { openMap(); return null; }
	for ( const a of [ 'up', 'down', 'cam', 'reset', 'horn', 'box', 'photo', 'fps', 'next', 'prev', 'play', 'bug' ] ) if ( CTL.padPressed( ev, a ) ) keyAction( a );
	if ( ev[ 13 ] && ulId && ulAct ) tryUnlock(); // D-pad down: try the car that was just unlocked (free roam only)
	else if ( ev[ 13 ] && career.hasOffer() ) career.act(); // or take what the career offers (start an event, a delivery)
	return gp;

}

// Nitro (11 Dec 2026, a player: "nitro too"; Martin: everywhere, races included, LB on the pad). A tank of about 3 s of full
// boost (+45 % engine torque, drive.js), only with the throttle down and not in reverse. It fills while driving: slowly with
// time, faster in a drift and in the air. Starts full; a trip across the map or a respawn leaves it as it was.
var NOS = { tank: 1, on: 0, was: false, k: 0 }; // var: openMenu may run before this line
const NOS_SECS = 3.2, NOS_FILL = { time: 0.012, drift: 0.07, air: 0.16 };
function nitroOff() { if ( ! NOS ) return; if ( NOS.was ) audio.nitro( false ); NOS.was = false; NOS.on = 0; if ( car && car.nitro ) car.nitro( 0 ); }
function nitroStep( dt, held ) {

	const go = held && NOS.tank > 0.01 && ctl.throttle > 0.3 && vehicle.gear !== - 1 && ! game.hold && ! game.cine && started && ! inMenu;
	NOS.on = go ? Math.min( 1, NOS.on + dt / 0.15 ) : Math.max( 0, NOS.on - dt / 0.2 );
	if ( NOS.on > 0 ) NOS.tank = Math.max( 0, NOS.tank - dt * NOS.on / NOS_SECS );
	else if ( ! held && dt > 0 && Math.abs( vehicle.speed ) > 3 ) {

		const air = vehicle.wheels.every( w => ! w.contact ) ? 1 : 0, drift = Math.abs( vehicle.speed ) > 8 ? vehicle.drift || 0 : 0;
		NOS.tank = Math.min( 1, NOS.tank + dt * ( NOS_FILL.time + NOS_FILL.drift * drift + NOS_FILL.air * air ) );

	}

	if ( go && ! NOS.was ) audio.nitro( true );
	if ( ! go && NOS.was ) audio.nitro( false );
	if ( held && ! go && ! NOS.was && NOS.tank <= 0.01 && performance.now() - NOS.k > 2500 ) { NOS.k = performance.now(); toast( t( 'Nitro on tühi: driftimine ja hüpped täidavad' ) ); }
	NOS.was = go;
	if ( car && car.nitro ) car.nitro( NOS.on );
	return NOS.on;

}

function readInput( dt ) {

	const k = id => CTL.keyHeld( keys, id );
	let gas = k( 'gas' ) || touch.gas ? 1 : 0;
	let brk = k( 'brake' ) || touch.brake ? 1 : 0;
	let steer = ( k( 'left' ) || touch.left ? 1 : 0 ) - ( k( 'right' ) || touch.right ? 1 : 0 );
	let hand = k( 'hand' ) || touch.hand;
	let nos = k( 'nitro' ) || touch.nitro, spin = k( 'spin' ), clutch = k( 'clutch' );
	let analog = false;
	if ( touch.steerOn ) { steer = touch.steer; analog = true; }

	const gp = pollPad( dt );
	if ( gp ) {

		// the stick and the triggers go through the player's dead zone, full point and curve (Seaded > Kontroller > Pult)
		const ps = CTL.padSteer( gp.axes[ 0 ] || 0 );
		if ( ps ) { steer = ps; analog = true; }

		// right stick: look around the car
		const rx = gp.axes[ 2 ] || 0, ry = gp.axes[ 3 ] || 0, rd = 0.15;
		const ra = v => Math.abs( v ) < rd ? 0 : Math.sign( v ) * ( ( Math.abs( v ) - rd ) / ( 1 - rd ) ) ** 1.5;
		if ( ra( rx ) || ra( ry ) ) orbitBy( - ra( rx ) * 3.2 * dt, - ra( ry ) * 1.6 * dt );
		const b = i => gp.buttons[ i ] || { value: 0, pressed: false };
		if ( b( 10 ).pressed || b( 11 ).pressed ) { orbit.yaw = 0; orbit.pitch = 0; }
		const pv = id => CTL.padValue( gp, id );
		gas = Math.max( gas, CTL.padGas( gp ) );
		brk = Math.max( brk, CTL.padBrake( gp ) ); // default curve 1.8: the wheels lock near half the brake force
		if ( pv( 'hand' ) > 0.5 ) hand = true;
		if ( pv( 'nitro' ) > 0.5 ) nos = true;
		if ( pv( 'spin' ) > 0.5 ) spin = true;
		if ( pv( 'clutch' ) > 0.5 ) clutch = true;
		// a key action put on the pad's left / right steering cannot be: the stick steers

	}

	// a steering wheel and pedals (calibrated in Seaded > Kontroller > Rool ja pedaalid): the wheel steers 1:1 against the set
	// lock, the pedals are analog, its buttons drive any action
	const wh = CTL.wheelRead();
	let wheelOn = false;
	if ( wh ) {

		wheelOn = true;
		steer = wh.steer; analog = true;
		gas = Math.max( gas, wh.gas );
		brk = Math.max( brk, wh.brake );
		if ( wh.clutch > 0.5 || wh.held( 'clutch' ) ) clutch = true;
		if ( wh.hand > 0.3 || wh.held( 'hand' ) ) hand = true;
		if ( wh.held( 'nitro' ) ) nos = true;
		if ( wh.held( 'spin' ) ) spin = true;
		if ( wh.pressed( 'pause' ) ) setPaused( ! paused );
		else if ( paused || mapOpen ) { /* the rest only while driving */ }
		else if ( wh.pressed( 'map' ) ) openMap();
		else for ( const a of [ 'up', 'down', 'cam', 'reset', 'horn', 'box', 'next', 'prev' ] ) if ( wh.pressed( a ) ) keyAction( a );

	}

	const rate = ( cur, target, up, down ) => cur + Math.max( - down * dt, Math.min( up * dt, target - cur ) );
	ctl.throttle = rate( ctl.throttle, gas, 4, 8 );
	ctl.brake = rate( ctl.brake, brk, 5, 10 );
	ctl.steer = analog ? steer : rate( ctl.steer, steer, Math.sign( steer ) && Math.sign( steer ) !== Math.sign( ctl.steer ) ? 12 : 7, 9 );
	ctl.handbrake = hand;
	ctl.spin = spin; // wheelspin: traction control and the soft wheelspin limit let go while held (drive.js)
	ctl.clutch = clutch; // the clutch pedal: the engine revs free, let go from high revs = a clutch kick
	ctl.nitro = nitroStep( dt, nos );
	ctl.analog = analog; // pad stick or touch slider (keys and touch buttons are all-or-nothing)
	ctl.wheel = wheelOn; // a real wheel: no extra softening of small inputs at speed (drive.js hsExpo is for the stick)
	if ( game.hold ) { ctl.throttle = 0; ctl.handbrake = true; ctl.nitro = 0; }
	// at a viewpoint the car just stands on the handbrake. No brake input: standing still it would select reverse and the engine
	// would rev against the handbrake (what used to be heard); the engine is also muted for the length of the shot
	if ( game.cine ) { ctl.throttle = 0; ctl.brake = 0; ctl.handbrake = true; ctl.steer = 0; ctl.nitro = 0; ctl.clutch = false; }
	// an empty tank (free roam only): the car creeps on its reserve, 30 km/h at most, so the next station can always be reached
	if ( game.empty && ! game.run && vehicle.gear !== - 1 ) ctl.throttle = Math.abs( vehicle.speed ) * 3.6 > 30 ? 0 : Math.min( ctl.throttle, 0.45 );
	game.gas = ctl.throttle;
	return ctl;

}

for ( const pad of document.querySelectorAll( '#touch .pad' ) ) {

	const k = pad.dataset.k;
	const on = e => {

		e.preventDefault();
		pad.classList.add( 'on' );
		audio.unlock();
		if ( k === 'up' ) vehicle.shift( 1 );
		else if ( k === 'down' ) vehicle.shift( - 1 );
		else touch[ k ] = true;

	};

	const off = e => { e.preventDefault(); touch[ k ] = false; pad.classList.remove( 'on' ); };
	pad.addEventListener( 'pointerdown', on );
	pad.addEventListener( 'pointerup', off );
	pad.addEventListener( 'pointercancel', off );
	pad.addEventListener( 'pointerleave', off );

}

if ( isTouch ) document.body.classList.add( 'touch' );
{

	// steering zone: slide the thumb left and right
	const z = $( 'steer' ), knob = z.firstElementChild;
	let id = null, x0 = 0;
	// the knob travels exactly to the ends of the drawn track (72 px knob + 6 px gap each side inside the 84 px tall pill)
	const set = v => { touch.steer = v; const r = Math.max( 0, ( z.clientWidth - 84 ) / 2 ); knob.style.transform = `translateX(${ ( - v * r ).toFixed( 0 ) }px)`; };
	z.addEventListener( 'pointerdown', e => { e.preventDefault(); id = e.pointerId; x0 = e.clientX; touch.steerOn = true; set( 0 ); try { z.setPointerCapture( id ); } catch { /* old browsers */ } audio.unlock(); } );
	z.addEventListener( 'pointermove', e => { if ( e.pointerId !== id ) return; const d = Math.max( - 1, Math.min( 1, ( e.clientX - x0 ) / 70 ) ); set( - Math.sign( d ) * Math.abs( d ) ** 1.3 ); } );
	const end = e => { if ( e.pointerId !== id ) return; id = null; touch.steerOn = false; set( 0 ); };
	z.addEventListener( 'pointerup', end ); z.addEventListener( 'pointercancel', end );

}

// ---------- mouse / touch: look around the car while driving, turn the car in the showroom ----------
const canvasEl = $( 'c' );
const drag = { id: null, x: 0, y: 0 };
let showTurn = 0, showIdle = 99, showPitch = 0;
let lookHeld = false; // right mouse button down while driving: the mouse turns the camera around the car
canvasEl.addEventListener( 'pointerdown', e => {

	if ( drag.id !== null && e.pointerType !== 'mouse' ) return;
	drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY;
	try { canvasEl.setPointerCapture( e.pointerId ); } catch { /* old browsers */ }

} );
const endDrag = e => { if ( e.pointerId === drag.id ) drag.id = null; };
canvasEl.addEventListener( 'pointerup', endDrag );
canvasEl.addEventListener( 'pointercancel', endDrag );
// the right button is the look button, so it must not open the browser's menu over the game
addEventListener( 'contextmenu', e => { if ( ! e.target.closest || ! e.target.closest( 'input, textarea' ) ) e.preventDefault(); } );
for ( const ev of [ 'pointerdown', 'pointerup', 'pointercancel' ] ) addEventListener( ev, e => { if ( e.pointerType === 'mouse' ) lookHeld = ( e.buttons & 2 ) !== 0; } );
addEventListener( 'blur', () => { lookHeld = false; } );
addEventListener( 'pointermove', e => {

	const mouse = e.pointerType === 'mouse';
	if ( mouse ) lookHeld = ( e.buttons & 2 ) !== 0;
	let dx, dy;
	if ( e.pointerId === drag.id ) { dx = e.clientX - drag.x; dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; }
	else if ( mouse && lookHeld ) { dx = e.movementX || 0; dy = e.movementY || 0; }
	else return;
	if ( inMenu ) {

		if ( e.pointerId !== drag.id ) return; // the showroom turns only while dragging
		showTurn += dx * 0.012; showPitch = Math.max( - 0.15, Math.min( 0.5, showPitch + dy * 0.004 ) ); showIdle = 0;
		return;

	}

	if ( photo ) { if ( e.pointerId !== drag.id && ! mouse ) return; if ( mouse && ! e.buttons ) return; photo.yaw -= dx * 0.006; photo.pitch = Math.max( - 0.05, Math.min( 1.4, photo.pitch + dy * 0.004 ) ); return; }
	if ( paused || ! started ) return;
	// driving: moving the mouse alone does nothing; hold the right button and move to look around the car.
	// A finger swipe on a touch screen still looks around.
	if ( mouse && ! lookHeld ) return;
	const k = mouse ? 0.0045 : 0.009;
	orbitBy( - dx * k, dy * k * 0.7 );

} );

// ---------- audio: MP3 sprites in public/audio (engines per car, CC0 effects from Openverse), synth fallback ----------
const MUSIC = [ 'tln447-1.mp3', 'tln447-2.mp3', 'tln447-3.mp3', 'tln447-4.mp3', 'tln447-5.mp3', 'tln-racing-1.mp3', 'tln-racing-2.mp3', 'tln-racing-3.mp3', 'tln-racing-4.mp3', 'tln-racing-5.mp3', 'tln-racing-6.mp3', 'tln-racing-7.mp3', 'tln-racing-8.mp3', 'tln-racing-9.mp3', 'tln-racing-10.mp3', 'tln-racing-11.mp3', 'tln-racing-12.mp3', 'sumin-exe-r100.mp3', 'sumin-exe-superkuul.mp3', 'sumin-exe-gj.mp3', 'sumin-exe-bisness.mp3', 'sumin-exe-juustuke.mp3', 'sumin-exe-vaata-mind.mp3', 'sumin-exe-nagu-fkn-loom.mp3', 'kopli-co-pilot-mersu-tagaiste.mp3', 'kopli-co-pilot-65.mp3' ];
const ARTIST = 'Ace Riker';
// tracks by other artists; everything else is Ace Riker
const artistOf = f => f.startsWith( 'sumin-exe-' ) ? 'sumin.exe' : f.startsWith( 'kopli-co-pilot-' ) ? 'Kopli Co-Pilot' : ARTIST;
const TRACK_NAMES = { 'tln447-1.mp3': 'Ülemiste Overdrive', 'tln447-2.mp3': 'Kristiine Sunset', 'tln447-3.mp3': 'Mustamäe Static', 'tln447-4.mp3': 'Kesklinna Cruise', 'tln447-5.mp3': 'Kalamaja Neon', 'tln-racing-1.mp3': 'Lasnamäe Midnight', 'tln-racing-2.mp3': 'Pirita Afterglow', 'tln-racing-3.mp3': 'Viru Rush', 'tln-racing-4.mp3': 'Kadriorg Chrome', 'tln-racing-5.mp3': 'Old Town Redline', 'tln-racing-6.mp3': 'Noblessner Wave', 'tln-racing-7.mp3': 'Olympia Skyline', 'tln-racing-8.mp3': 'Laagri Exit', 'tln-racing-9.mp3': 'Sõpruse Boulevard', 'tln-racing-10.mp3': 'Järvevana Tunnel', 'tln-racing-11.mp3': 'Lilleküla After Hours', 'tln-racing-12.mp3': 'Õismäe Ring', 'sumin-exe-r100.mp3': 'R100', 'sumin-exe-superkuul.mp3': 'Superkuul', 'sumin-exe-gj.mp3': 'GJ', 'sumin-exe-bisness.mp3': 'Bisness', 'sumin-exe-juustuke.mp3': 'Juustuke', 'sumin-exe-vaata-mind.mp3': 'Vaata mind', 'sumin-exe-nagu-fkn-loom.mp3': 'Nagu fkn loom', 'kopli-co-pilot-mersu-tagaiste.mp3': 'Mersu tagaiste', 'kopli-co-pilot-65.mp3': '65' };
const trackArt = f => './music/art/' + f.replace( '.mp3', '.jpg' );
let npT = 0;
// now-playing card: slides in, stays ~5 s, then fades out slowly
function showNowPlaying( f ) {

	const el = $( 'np' );
	$( 'np-art' ).src = trackArt( f );
	$( 'np-artist' ).textContent = artistOf( f );
	$( 'np-title' ).textContent = TRACK_NAMES[ f ] || f;
	el.classList.add( 'on' );
	clearTimeout( npT );
	npT = setTimeout( () => el.classList.remove( 'on' ), 5200 );

}

const clock = s => isFinite( s ) && s > 0 ? Math.floor( s / 60 ) + ':' + String( Math.floor( s % 60 ) ).padStart( 2, '0' ) : '0:00';
function setProgress( el, f, dur ) {

	const sk = el.querySelector( '.sk' ), p = f * 100 + '%';
	sk.style.setProperty( '--p', p );
	el.querySelector( '.t0' ).textContent = clock( f * dur );
	el.querySelector( '.t1' ).textContent = clock( dur );
	const line = el.querySelector( '.line' );
	if ( line ) line.style.setProperty( '--p', p );

}

function updateProgress() {

	const m = audio.mel, dur = m && isFinite( m.duration ) ? m.duration : 0, f = dur ? m.currentTime / dur : 0;
	for ( const el of document.querySelectorAll( '[data-mp]' ) ) {

		const sk = el.querySelector( '.sk' );
		if ( sk.dataset.hold ) continue;
		sk.value = Math.round( f * 1000 );
		setProgress( el, f, dur );

	}

}

function updateMiniPlayer() {

	const f = audio.track, playing = !! audio.mel && ! audio.mel.paused;
	const hs = $( 'hb-song' );
	if ( hs ) { hs.querySelector( 'b' ).textContent = f ? `${artistOf( f )} · ${TRACK_NAMES[ f ] || f}` : ''; hs.classList.toggle( 'on', !! f && playing ); }
	for ( const el of document.querySelectorAll( '[data-mp]' ) ) {

		if ( f ) { el.querySelector( 'img' ).src = trackArt( f ); el.querySelector( 'small' ).textContent = artistOf( f ); el.querySelector( 'b' ).textContent = TRACK_NAMES[ f ] || f; }
		const play = el.querySelector( '[data-a=play]' );
		if ( play.dataset.on !== String( playing ) ) { play.dataset.on = playing; play.innerHTML = playing ? MPI.pause : MPI.play; }
		el.querySelector( '[data-a=shuf]' ).setAttribute( 'aria-pressed', audio.shuffle );
		el.querySelector( '[data-a=list]' ).setAttribute( 'aria-pressed', el.classList.contains( 'list' ) );
		const tog = el.querySelector( '.tog' );
		if ( tog ) { const max = el.classList.contains( 'max' ); tog.innerHTML = max ? MPI.close : MPI.open; tog.setAttribute( 'aria-label', t( max ? 'Pisenda' : 'Suurenda' ) ); }
		// the playlist: every song in album order, the one playing marked
		const rows = el.querySelector( '.rows' );
		if ( ! rows.childElementCount ) rows.innerHTML = MUSIC.map( ( m, i ) => `<button${el.id === 'mp' ? ' tabindex="-1"' : ' class="nav"'} data-f="${m}"><img alt="" loading="lazy" src="${trackArt( m )}"><span>${TRACK_NAMES[ m ] || m}<i>${artistOf( m )}</i></span><em>${String( i + 1 ).padStart( 2, '0' )}</em></button>` ).join( '' );
		for ( const r of rows.children ) r.classList.toggle( 'on', r.dataset.f === f );

	}

	updateProgress();

}
const audio = {
	ctx: null, muted: S.muted, bufs: {}, engine: null,
	// the browser keeps sound shut until a key press or click: a context made without one stays suspended,
	// so every gesture (and the loading screen gate) calls this again and wakes the context and the music
	running() { return !! this.ctx && this.ctx.state === 'running' && !! this.mel && ! this.mel.paused; },
	unlock() {

		if ( this.muted ) return;
		if ( this.ctx ) {

			if ( this.mel && ( this.ctx.state !== 'running' || ( this.mel.paused && ! this.userPaused && this.musicTarget() > 0 ) ) ) this.musicLevel();
			return;

		}

		try {

			const ctx = this.ctx = new ( window.AudioContext || window.webkitAudioContext )();
			this.master = ctx.createGain();
			this.master.gain.value = 0.9 * S.sfx;
			// one limiter on the way out: engine, tyres, crashes and music share the headroom
			this.comp = ctx.createDynamicsCompressor();
			this.comp.threshold.value = - 14; this.comp.knee.value = 12; this.comp.ratio.value = 5; this.comp.attack.value = 0.004; this.comp.release.value = 0.2;
			this.master.connect( this.comp ).connect( ctx.destination );
			this.lp = ctx.createBiquadFilter();
			this.lp.type = 'lowpass';
			this.lp.frequency.value = 4000;
			// the car's own sounds (engine, tyres, pops, turbo) share one bus: it feeds the master and the wall reflections
			this.carBus = ctx.createGain();
			// the cabin (cockpit view): the car heard through its body, the exhaust and the street duller and a little quieter
			this.cabin = ctx.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 20000; this.cabin.Q.value = 0.4;
			this.cabinG = ctx.createGain(); this.cabinG.gain.value = 1;
			this.lp.connect( this.carBus ); this.carBus.connect( this.cabin ).connect( this.cabinG ).connect( this.master );
			this.space( ctx );
			// ambience has its own level under the effects (sea, harbour, forest, birds, wind, city; gulls as one-shots)
			this.ambG = ctx.createGain(); this.ambG.gain.value = 0;
			this.ambCab = ctx.createBiquadFilter(); this.ambCab.type = 'lowpass'; this.ambCab.frequency.value = 20000;
			this.ambG.connect( this.ambCab ).connect( this.master );
			this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
			this.syn = ctx.createGain(); this.syn.gain.value = 0;
			const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
			this.o1.connect( f ).connect( this.syn ).connect( this.master ); this.o1.start();
			const len = ctx.sampleRate, nb = ctx.createBuffer( 1, len, ctx.sampleRate ), d = nb.getChannelData( 0 );
			for ( let i = 0; i < len; i ++ ) d[ i ] = Math.random() * 2 - 1;
			this.noiseBuf = nb;
			// tyre roar and wind: they grow with speed and give the sense of going fast; a rumble on cobbles and gravel
			const mk = ( type, f, q ) => { const src = ctx.createBufferSource(); src.buffer = nb; src.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; src.connect( fl ).connect( g ).connect( this.master ); src.start( 0, Math.random() ); return { fl, g }; };
			this.roar = mk( 'lowpass', 220, 0.6 ); this.rough = mk( 'lowpass', 120, 1.2 );
			// the recorded engine, read in phase-locked grains (public/grain-worklet.js): no audible loop
			if ( ctx.audioWorklet && typeof AudioWorkletNode === 'function' ) ctx.audioWorklet.addModule( './grain-worklet.js' ).then( () => {

				this.grain = new AudioWorkletNode( ctx, 'tr-grain', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [ 1 ] } );
				this.grain.connect( this.lp );
				if ( this.car ) { const id = this.car.id; this.car = null; this.setCar( id ); }

			} ).catch( () => {} );
			// the engine voice: a physical model in an AudioWorklet (public/engine-worklet.js, voices in src/engine-voices.js)
			if ( ctx.audioWorklet && typeof AudioWorkletNode === 'function' ) ctx.audioWorklet.addModule( './engine-worklet.js' ).then( () => {

				this.voice = new AudioWorkletNode( ctx, 'tr-engine', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [ 1 ] } );
				this.voiceG = ctx.createGain(); this.voiceG.gain.value = 0;
				this.voice.connect( this.voiceG ).connect( this.carBus );
				// the voice makes its own blow-off and afterfire and says when a bang went off
				this.voice.port.onmessage = ( { data: d } ) => { if ( d.ev ) this.voiceEvent( d.ev, d.k ); };
				this.voiceCar = null; this.voiceCfg( S.car );

			} ).catch( () => { this.voiceFail = true; this.setCar( S.car ); } );
			else this.voiceFail = true;

			this.load();
			this.musicInit();

		} catch { this.ctx = null; }

	},
	// ---- music: every track in MUSIC, shuffled or in order, looping as a playlist ----
	musicInit() {

		const el = this.mel = new Audio();
		el.preload = 'auto';
		this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0;
		this.musicLp = this.ctx.createBiquadFilter(); this.musicLp.type = 'lowpass'; this.musicLp.frequency.value = 20000;
		this.ctx.createMediaElementSource( el ).connect( this.musicLp ).connect( this.musicGain ).connect( this.comp );
		el.onended = () => { this.ended = true; this.nextTrack(); };
		el.onplay = el.onpause = () => updateMiniPlayer();
		el.ontimeupdate = el.ondurationchange = () => updateProgress();
		this.queue = []; this.hist = [];
		this.nextTrack();

	},
	nextTrack( fade = false ) {

		if ( ! this.mel ) return;
		if ( fade && ! this.mel.paused && this.musicTarget() > 0 ) {

			// fade the current song out, then start a new one
			const t = this.ctx.currentTime;
			this.musicGain.gain.cancelScheduledValues( t );
			this.musicGain.gain.setTargetAtTime( 0, t, 0.25 );
			clearTimeout( this.fadeT );
			this.fadeT = setTimeout( () => this.nextTrack(), 1100 );
			return;

		}

		if ( ! this.queue.length ) {

			let q = MUSIC.slice();
			if ( this.shuffle ) {

				for ( let i = q.length - 1; i > 0; i -- ) { const j = Math.floor( Math.random() * ( i + 1 ) ); [ q[ i ], q[ j ] ] = [ q[ j ], q[ i ] ]; }
				if ( q[ 0 ] === this.track ) q.push( q.shift() ); // never the same song twice in a row

			} else { const i = MUSIC.indexOf( this.track ) + 1; q = [ ...q.slice( i ), ...q.slice( 0, i ) ]; } // in order: carry on after this song, round and round
			this.queue = q;

		}

		if ( this.track ) { this.hist.push( this.track ); if ( this.hist.length > 20 ) this.hist.shift(); }
		this.track = this.queue.shift();
		this.loadTrack();

	},
	// shuffle (the default) or the playlist in order; the songs still to come are dealt again either way
	shuffle: store.get( 'shuffle', true ),
	setShuffle( on ) { this.shuffle = on; store.set( 'shuffle', on ); this.queue = []; updateMiniPlayer(); },
	// a song picked from the playlist starts at once
	playTrack( f ) {

		if ( ! this.mel || ! MUSIC.includes( f ) ) return;
		clearTimeout( this.fadeT );
		if ( f === this.track ) { this.mel.currentTime = 0; this.userPaused = false; this.musicLevel(); return; }
		if ( this.track ) { this.hist.push( this.track ); if ( this.hist.length > 20 ) this.hist.shift(); }
		this.queue = this.shuffle ? this.queue.filter( x => x !== f ) : [];
		this.track = f;
		this.loadTrack();

	},
	// Jump inside the song. The songs are served without byte ranges, so the stream itself cannot jump (the browser
	// would start it over): the first jump in a song takes the whole file into memory and plays it from there.
	seek( f ) {

		const m = this.mel;
		if ( ! m || ! isFinite( m.duration ) ) return;
		const to = f * m.duration, track = this.track;
		if ( m.src.startsWith( 'blob:' ) ) { m.currentTime = to; updateProgress(); return; }
		this.seekTo = to;
		if ( this.seekFor === track ) return; // still fetching: the newest target wins
		this.seekFor = track;
		fetch( './music/' + track ).then( r => r.ok ? r.blob() : Promise.reject( r.status ) ).then( b => {

			if ( this.track !== track ) return;
			if ( this.blobUrl ) URL.revokeObjectURL( this.blobUrl );
			this.blobUrl = URL.createObjectURL( b );
			m.addEventListener( 'loadedmetadata', () => { if ( this.track === track ) { m.currentTime = this.seekTo; updateProgress(); } }, { once: true } );
			m.src = this.blobUrl;
			this.musicLevel();

		} ).catch( () => {} ).finally( () => { if ( this.seekFor === track ) this.seekFor = null; } );

	},
	prevTrack() {

		if ( ! this.mel ) return;
		// more than 3 s into a song: restart it; otherwise go back to the previous one
		if ( this.mel.currentTime > 3 || ! this.hist.length ) { this.mel.currentTime = 0; return; }
		const go = () => { this.queue.unshift( this.track ); this.track = this.hist.pop(); if ( ! this.shuffle ) this.queue = []; this.loadTrack(); };
		if ( ! this.mel.paused && this.musicTarget() > 0 ) {

			const t = this.ctx.currentTime;
			this.musicGain.gain.cancelScheduledValues( t );
			this.musicGain.gain.setTargetAtTime( 0, t, 0.2 );
			clearTimeout( this.fadeT );
			this.fadeT = setTimeout( go, 900 );

		} else go();

	},
	loadTrack() {

		if ( this.logged && this.logged !== this.track ) track( 'song', this.logged.replace( /\.\w+$/, '' ), this.ended ? 'end' : 'skip', Math.round( this.mel.currentTime || 0 ), this.shuffle ? 1 : 0 );
		this.logged = this.track; this.ended = false;
		this.mel.src = './music/' + this.track;
		this.seekFor = null;
		if ( this.blobUrl ) { URL.revokeObjectURL( this.blobUrl ); this.blobUrl = null; }
		this.userPaused = false;
		if ( started && ! inMenu && ! paused ) showNowPlaying( this.track );
		updateMiniPlayer();
		this.musicLevel();

	},
	togglePlay() {

		if ( ! this.mel ) return;
		if ( this.musicTarget() <= 0 ) { toast( t( 'Muusika on väljas' ) ); return; }
		this.userPaused = ! this.userPaused;
		this.musicLevel();

	},
	musicTarget() { return this.muted ? 0 : S.music * 0.55; },
	// car and world (engine, tyres, crashes, horn) share one level; the music has its own
	sfxLevel() { if ( this.ctx ) this.master.gain.setTargetAtTime( 0.9 * S.sfx, this.ctx.currentTime, 0.05 ); },
	// cockpit view: the sound of the car from inside it (Martin, 11 Dec 2026)
	setCabin( on ) {

		this.inCabin = on;
		if ( ! this.ctx || ! this.cabin ) return;
		const t = this.ctx.currentTime;
		this.cabin.frequency.setTargetAtTime( on ? 2400 : 20000, t, 0.12 );
		this.cabinG.gain.setTargetAtTime( on ? 0.82 : 1, t, 0.12 );
		this.ambCab.frequency.setTargetAtTime( on ? 1400 : 20000, t, 0.12 );

	},
	// the gear lever going into its gate: a short knock of the linkage through the floor
	clunk() {

		const c = this.ctx; if ( ! c || this.muted ) return;
		const n = Math.floor( c.sampleRate * 0.07 ), b = c.createBuffer( 1, n, c.sampleRate ), d = b.getChannelData( 0 );
		for ( let i = 0; i < n; i ++ ) { const k = i / n; d[ i ] = ( Math.random() * 2 - 1 ) * Math.exp( - k * 9 ) * 0.6 + Math.sin( i / c.sampleRate * 2 * Math.PI * 150 ) * Math.exp( - k * 14 ) * 0.7; }
		const src = c.createBufferSource(); src.buffer = b;
		const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7;
		const g = c.createGain(); g.gain.value = 0.35;
		src.connect( f ).connect( g ).connect( this.master ); src.start();

	},
	musicLevel() {

		if ( ! this.mel ) return;
		const v = this.musicTarget(), t = this.ctx.currentTime;
		this.musicGain.gain.cancelScheduledValues( t );
		this.musicGain.gain.setTargetAtTime( v, t, 0.3 );
		if ( v > 0 && ! this.userPaused ) { if ( this.ctx.state === 'suspended' ) this.ctx.resume(); this.mel.play().catch( () => {} ); } else this.mel.pause();

	},
	// cut one sound out of a decoded sprite; loops carry a tail that is crossfaded into the head (seamless after MP3)
	slice( buf, m, sr ) {

		const r = buf.sampleRate / sr, s = Math.round( m.s * r ), n = Math.round( m.n * r ), x = m.x ? Math.round( m.x * r ) : 0, L = n - x;
		const d = buf.getChannelData( 0 ), out = this.ctx.createBuffer( 1, L, buf.sampleRate ), o = out.getChannelData( 0 );
		o.set( d.subarray( s, s + L ) );
		for ( let k = 0; k < x; k ++ ) { const w = Math.sin( k / x * Math.PI / 2 ) ** 2; o[ k ] = d[ s + k ] * w + d[ s + L + k ] * ( 1 - w ); }
		return out;

	},
	async sprite( file ) { return this.ctx.decodeAudioData( await ( await fetch( './audio/' + file ) ).arrayBuffer() ); },
	async load() {

		if ( this.loading ) return;
		this.loading = true;
		// everything sits in a few MP3 sprites (public/audio, built by scripts/audio/pack.py): fx.mp3 and one per car
		try {

			this.am = await ( await fetch( './audio/audio.json' ) ).json();
			const fx = this.am.fx, buf = await this.sprite( fx.file );
			for ( const [ n, m ] of Object.entries( fx.seg ) ) this.bufs[ n ] = this.slice( buf, m, fx.sr );

		} catch { this.am = null; }

		this.setCar( S.car );
		const loop = ( n, g ) => { const src = this.ctx.createBufferSource(); src.buffer = this.bufs[ n ]; src.loop = true; src.connect( g ).connect( this.master ); src.start( 0, Math.random() * src.buffer.duration ); return src; };
		// tyres: three squeal recordings; each new slide picks another one and starts it somewhere else
		// tyres: real recordings only (9 Dec 2026, Martin: the made scrub sounded like a hiss). Three layers, each a slot that
		// plays one looped take and crossfades to another every few seconds, so a long drift never repeats: fast drift on
		// asphalt (tsq), slow drift / donut (tsl), sliding on loose ground (tdt); plus one-shots when a slide starts (tch, tdk)
		this.skid = this.ctx.createGain(); this.skid.gain.value = 0.75; this.skid.connect( this.carBus );
		this.tyre = { fast: this.slot( 'tsq' ), slow: this.slot( 'tsl' ), dirt: this.slot( 'tdt', 2400 ), was: 0, on: false, loose: false };
		// the turbo is a recording: a real compressor's whistle and air, cut out of a dyno run above the engine and pitched
		// with the turbine (voiceSet)
		if ( this.bufs.turbo ) {

			this.tb = this.ctx.createGain(); this.tb.gain.value = 0; this.tbSrc = this.ctx.createBufferSource();
			this.tbSrc.buffer = this.bufs.turbo; this.tbSrc.loop = true; this.tbSrc.playbackRate.value = 0.3;
			this.tbSrc.connect( this.tb ).connect( this.carBus ); this.tbSrc.start( 0 ); this.spin = 0; this.spinV = 0; this.tbT = 0;

		}
		if ( this.bufs.spray ) { this.spray = this.ctx.createGain(); this.spray.gain.value = 0; loop( 'spray', this.spray ); }
		this.loadAmb();
		if ( this.bufs.gravel ) { this.gravel = this.ctx.createGain(); this.gravel.gain.value = 0; this.gravelSrc = loop( 'gravel', this.gravel ); }

	},
	// one engine per car: pitch-flattened loops at several engine speeds, on-throttle and off-throttle sets
	async setCar( id ) {

		// the recorded loops are only fetched when they are what plays (the old-recordings setting, or no AudioWorklet)
		if ( ! this.ctx || ! this.am || ! this.recOn() || ( this.car && this.car.id === id ) ) return;
		this.want = id;
		const e = this.am.engines[ id ];
		if ( ! e ) return;
		if ( ! e.bufs ) { try { const buf = await this.sprite( e.file ); e.bufs = e.loops.map( m => this.slice( buf, m, e.sr ) ); } catch { return; } }
		if ( this.want !== id ) return; // the player picked another car while this one loaded
		const t = this.ctx.currentTime;
		if ( this.car ) for ( const l of this.car.loops ) if ( l.src ) { l.g.gain.setTargetAtTime( 0, t, 0.05 ); l.src.stop( t + 0.4 ); }
		// with the grain player (public/grain-worklet.js) the loops are read in phase-locked grains, never in the same order;
		// without it (old browsers) each loop plays as a plain looping buffer
		const grain = !! this.grain;
		const loops = e.loops.map( ( m, i ) => {

			if ( grain ) return { ...m, i, w: 0 };
			const src = this.ctx.createBufferSource(); src.buffer = e.bufs[ i ]; src.loop = true;
			const g = this.ctx.createGain(); g.gain.value = 0;
			src.connect( g ).connect( this.lp ); src.start( t, Math.random() * src.buffer.duration );
			return { ...m, i, src, g, w: 0 };

		} );
		if ( grain ) this.grain.port.postMessage( { loops: e.loops.map( ( m, i ) => ( { f: m.f, data: e.bufs[ i ].getChannelData( 0 ).slice() } ) ) } );
		const set = k => loops.filter( l => l.kind === k || l.kind === 'idle' ).sort( ( a, b ) => a.f - b.f );
		const on = set( 'on' ), off = set( 'off' );
		this.car = { id, e, loops, on, off, offTop: off[ off.length - 1 ].f };
		this.syn.gain.value = 0;

	},
	mixSet( L, fT, share ) {

		if ( share <= 0 ) return;
		let i = 0;
		while ( i < L.length - 2 && fT > L[ i + 1 ].f ) i ++;
		const a = Math.max( 0, Math.min( 1, Math.log( fT / L[ i ].f ) / Math.log( L[ i + 1 ].f / L[ i ].f ) ) );
		L[ i ].w += ( 1 - a ) * share; L[ i + 1 ].w += a * share;

	},
	update( rpm, throttle, slide, speed, boost = 0, quiet = false, surf = 1 ) {

		if ( ! this.ctx ) return;
		const t = this.ctx.currentTime, mute = this.muted || quiet ? 0 : 1;
		if ( this.roar ) {

			const k = Math.min( 1, speed / 55 );
			this.roar.g.gain.setTargetAtTime( k * k * 0.5 * mute, t, 0.15 ); this.roar.fl.frequency.setTargetAtTime( 160 + k * 420, t, 0.2 );
			
			const loose = surf === 3 || surf === 0 || surf >= 5;
			if ( this.gravel ) { this.gravel.gain.setTargetAtTime( ( loose ? 0.33 : 0 ) * Math.min( 1, speed / 10 ) * mute, t, 0.1 ); this.gravelSrc.playbackRate.setTargetAtTime( 0.8 + Math.min( 1, speed / 30 ) * 0.4, t, 0.2 ); }
			const rg = surf === 4 ? 0.55 : loose && ! this.gravel ? 0.4 : 0;
			this.rough.g.gain.setTargetAtTime( rg * Math.min( 1, speed / 14 ) * mute, t, 0.08 ); this.rough.fl.frequency.setTargetAtTime( 70 + Math.min( 1, speed / 30 ) * ( surf === 4 ? 240 : 120 ), t, 0.1 );

		}

		// the music steps back a little when the engine works, and sounds muffled behind the menus
		if ( this.musicGain && this.mel && ! this.mel.paused ) {

			this.musicGain.gain.setTargetAtTime( this.musicTarget() * ( quiet ? 1 : 1 - 0.3 * S.sfx * Math.min( 1, throttle ) ), t, 0.4 );
			this.musicLp.frequency.setTargetAtTime( ! inMenu && ( paused || mapOpen || photo ) ? 700 : 20000, t, 0.25 );

		}

		// the same loops serve every car: higher-revving engines play them a little faster
		if ( this.car ) {

			// recorded engines cover idle to mid revs; above that the pitch keeps climbing on a gentler curve
			const c = this.car, e = c.e;
			const gx = Math.log( e.fTop * 1.25 / e.fIdle ) / Math.log( vehicle.redline / IDLE );
			// the limiter hammers here too (the recordings): the revs dip and the level drops on every cut
			const rS = shownRpm(), cutK = rS < rpm - 1 ? 1 - ( rpm - rS ) / Math.max( 250, ( vehicle.redline || 7000 ) * 0.05 ) : 1;
			const fT = e.fIdle * Math.max( 0.85, rS / IDLE ) ** gx;
			const m = Math.max( 0, Math.min( 1, throttle ) );
			// off-throttle recordings stop lower than on-throttle ones: hand over to the muffled on-set
			const hand = Math.max( 0, Math.min( 1, ( fT / c.offTop - 1.05 ) / 0.25 ) );
			for ( const l of c.loops ) l.w = 0;
			this.mixSet( c.on, fT, Math.sqrt( m ) + Math.sqrt( 1 - m ) * hand * 0.8 );
			this.mixSet( c.off, fT, Math.sqrt( 1 - m ) * ( 1 - hand ) );
			// load: an engine pulling hard sounds fuller and brighter than one revving free with the clutch in
			const ld = Math.max( 0, Math.min( 1, vehicle.load ?? m ) );
			const vol = 1.7 * ( 0.3 + m * 0.3 + ld * 0.14 ) * ( rS < rpm - 1 ? 0.45 + 0.75 * cutK : 1 ) * mute * ( this.exhaust ? 1.3 : 1 ) * ( this.synthOn() ? 0 : 1 );
			if ( c.loops[ 0 ].src ) for ( const l of c.loops ) {

				l.g.gain.setTargetAtTime( l.w * vol, t, 0.035 );
				l.src.playbackRate.setTargetAtTime( Math.max( 0.4, Math.min( 2.6, fT / l.f ) ), t, 0.025 );

			} else if ( this.grain ) {

				const mix = this.mixBuf || ( this.mixBuf = [] ); mix.length = c.loops.length * 2;
				for ( const l of c.loops ) { mix[ l.i * 2 ] = l.w * vol; mix[ l.i * 2 + 1 ] = Math.max( 0.4, Math.min( 2.6, fT / l.f ) ); }
				this.grain.port.postMessage( { mix } );

			}

			this.lp.frequency.setTargetAtTime( 3200 + m * 6000 + ld * 4000, t, 0.08 );

		} else {

			this.o1.frequency.setTargetAtTime( rpm / 30, t, 0.02 );
			this.syn.gain.setTargetAtTime( ( 0.05 + throttle * 0.07 ) * mute * ( this.recOn() ? 1 : 0 ), t, 0.05 );

		}

		if ( this.voice ) this.voiceSet( rpm, throttle, mute );
		if ( this.tyre ) {

			// slide 0..1: the slide angle of a drift and the slip of a spinning or locked wheel (main loop)
			const T = this.tyre, sl = Math.min( 1, slide ), sp = Math.min( 1, speed / 5 );
			const hard = surf === 1 || surf === 2 || surf === 4, grass = surf === 0 || surf === 6;
			const q = Math.max( 0, Math.min( 1, ( sl - 0.12 ) / 0.5 ) ), lv = Math.pow( q, 1.3 ) * sp * mute;
			// fast and slow squeal share the slide by speed (slow under ~30 km/h, fast over ~70)
			const fw = Math.max( 0, Math.min( 1, ( speed - 8 ) / 12 ) ), pitch = 0.9 + 0.14 * sl + 0.08 * Math.min( 1, speed / 40 );
			this.slotRun( T.fast, hard ? lv * 0.34 * ( 0.35 + 0.65 * fw ) : 0, pitch, t );
			this.slotRun( T.slow, hard ? lv * 0.3 * ( 1 - 0.75 * fw ) : 0, pitch * 0.97, t );
			this.slotRun( T.dirt, hard ? 0 : Math.min( 1, sl * 1.4 ) * sp * 0.4 * mute, 0.85 + 0.25 * Math.min( 1, speed / 25 ), t, grass ? 1600 : 4200 );
			// a slide that starts (or a wheel that locks): a short real skid on top, louder the quicker it came
			const jump = sl - T.was; T.was += ( sl - T.was ) * 0.25;
			const on = q > 0.15 && sp > 0.4;
			if ( on && ! T.on && jump > 0.05 && mute ) this.vary( hard ? 'tch' : 'tdk', ( hard ? 0.28 : 0.4 ) * Math.min( 1, 0.4 + jump * 3 ), 0.08, { lp: grass ? 2000 : 12000, bus: this.skid } );
			T.on = on ? true : q < 0.05 ? false : T.on;

		}

	},
	// a looped tyre layer: one take at a time, a new take (and a new place in it) every 2.5..5 s and on every new slide,
	// crossfaded over 0.25 s
	slot( group, lp ) {

		const g = this.ctx.createGain(); g.gain.value = 0; let n = g;
		if ( lp ) { const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.5; g.connect( f ); n = f; }
		n.connect( this.skid );
		return { group, g, f: n === g ? null : n, src: null, until: 0, lv: 0 };

	},
	slotRun( S, lv, rate, t, lp ) {

		if ( S.f && lp ) S.f.frequency.setTargetAtTime( lp, t, 0.1 );
		const quiet = lv < 0.004;
		if ( ! quiet && ( ! S.src || t > S.until || S.lv < 0.004 ) ) {

			const k = this.take( S.group );
			if ( k ) {

				const old = S.src, src = this.ctx.createBufferSource(), sg = this.ctx.createGain();
				src.buffer = this.bufs[ k ]; src.loop = true; src.base = 0.93 + Math.random() * 0.14; src.playbackRate.value = src.base * rate;
				sg.gain.setValueAtTime( 0, t ); sg.gain.linearRampToValueAtTime( 1, t + 0.25 );
				src.connect( sg ).connect( S.g ); src.start( t, Math.random() * src.buffer.duration ); src.sg = sg;
				if ( old ) { old.sg.gain.setTargetAtTime( 0, t, 0.08 ); old.stop( t + 0.6 ); }
				S.src = src; S.until = t + 2.5 + Math.random() * 2.5;

			}

		}
		if ( quiet && S.src && S.lv < 0.004 && t > S.until ) { S.src.stop( t + 0.3 ); S.src = null; }
		S.lv = lv;
		S.g.gain.setTargetAtTime( lv, t, lv > S.g.gain.value ? 0.05 : 0.12 );
		if ( S.src ) S.src.playbackRate.setTargetAtTime( S.src.base * rate, t, 0.1 );

	},
	// ---- variation: every effect has several takes (name0, name1, ...); never the same take twice in a row, and each
	// play a little higher or lower and louder or softer, as a real event never repeats exactly ----
	takes( g ) { const c = this.takeC || ( this.takeC = {} ); return c[ g ] || ( c[ g ] = Object.keys( this.bufs ).filter( k => k.startsWith( g ) && /^\d+$/.test( k.slice( g.length ) ) ) ); },
	take( g ) {

		const L = this.takes( g ); if ( ! L.length ) return null;
		const last = ( this.lastTake || ( this.lastTake = {} ) )[ g ];
		let k; do k = L[ Math.floor( Math.random() * L.length ) ]; while ( L.length > 1 && k === last );
		this.lastTake[ g ] = k; return k;

	},
	// play one take of a group: vol, pitch spread (+-), pan (-1..1), the bus (car sounds go through the reflections)
	vary( g, vol = 1, spread = 0.06, o = {} ) {

		if ( ! this.ctx || this.muted ) return null;
		const k = this.take( g ); if ( ! k ) return null;
		const c = this.ctx, src = c.createBufferSource(); src.buffer = this.bufs[ k ];
		src.playbackRate.value = ( o.rate || 1 ) * ( 1 + ( Math.random() * 2 - 1 ) * spread );
		const gn = c.createGain(); gn.gain.value = vol * ( 0.85 + Math.random() * 0.3 );
		let n = src.connect( gn );
		if ( o.lp ) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; n = n.connect( f ); }
		if ( o.pan && c.createStereoPanner ) { const p = c.createStereoPanner(); p.pan.value = o.pan; n = n.connect( p ); }
		n.connect( o.bus || this.carBus || this.master ); src.start( c.currentTime + ( o.delay || 0 ) );
		return src;

	},
	// ---- space: what the car's sound does around it. Walls beside the car send it back (one early reflection a side,
	// delayed by the distance there and back, duller and quieter the further away), a tunnel or a deck overhead rings
	// (a short reverb), a street between buildings a little ----
	space( ctx ) {

		const side = pan => { const d = ctx.createDelay( 0.3 ), g = ctx.createGain(), f = ctx.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 3200;
			let n = this.carBus.connect( d ).connect( f ).connect( g );
			if ( ctx.createStereoPanner ) { const p = ctx.createStereoPanner(); p.pan.value = pan; n = n.connect( p ); }
			n.connect( this.master ); return { d, g, f }; };
		this.refl = [ side( - 0.85 ), side( 0.85 ) ];
		// a reverb made on the spot: decaying noise, a little different each side
		const len = Math.floor( ctx.sampleRate * 1.8 ), ir = ctx.createBuffer( 2, len, ctx.sampleRate );
		for ( let ch = 0; ch < 2; ch ++ ) { const d = ir.getChannelData( ch ); for ( let i = 0; i < len; i ++ ) d[ i ] = ( Math.random() * 2 - 1 ) * Math.pow( 1 - i / len, 3.2 ) * ( i < 200 ? i / 200 : 1 ); }
		this.verb = ctx.createConvolver(); this.verb.buffer = ir;
		this.verbG = ctx.createGain(); this.verbG.gain.value = 0;
		this.carBus.connect( this.verbG ).connect( this.verb ).connect( this.master );
		this.spaceT = 0; this.envT = 0; this.env = { sea: 0, forest: 0, built: 0, open: 1 };

	},
	// called every frame from the loop with the car's place: the reflections, the reverb and the ambience follow it
	around( dt, p, yaw, speed, quiet ) {

		if ( ! this.ctx || ! this.refl ) return;
		const t = this.ctx.currentTime;
		this.spaceT -= dt;
		if ( this.spaceT <= 0 && world.ready ) {

			this.spaceT = 0.15;
			const rx = Math.cos( yaw ), rz = - Math.sin( yaw ), o = new THREE.Vector3( p.x, p.y + 1.2, p.z ), dir = new THREE.Vector3();
			let walls = 0;
			[ - 1, 1 ].forEach( ( sd, i ) => {

				dir.set( rx * sd, 0, rz * sd );
				const h = world.raycast( o, dir, 28 ), R = this.refl[ i ];
				if ( h ) {

					const d = Math.max( 1.5, h.distance ); walls ++;
					R.d.delayTime.setTargetAtTime( 2 * d / 343, t, 0.08 );
					R.g.gain.setTargetAtTime( quiet ? 0 : 0.42 * Math.pow( 1 - d / 28, 1.5 ), t, 0.1 );
					R.f.frequency.setTargetAtTime( 4500 - d * 90, t, 0.1 );

				} else R.g.gain.setTargetAtTime( 0, t, 0.2 );

			} );
			const ceil = roads.ceiling( p.x, p.z, p.y ) < p.y + 12;
			this.verbG.gain.setTargetAtTime( quiet ? 0 : ceil ? 0.55 : walls === 2 ? 0.1 : 0.02, t, 0.25 );
			this.env.built += ( walls / 2 - this.env.built ) * 0.15;
			this.inTunnel = ceil;

		}
		this.ambience( dt, p, speed, quiet );
		if ( this.spray ) this.spray.gain.setTargetAtTime( sink.on && ! quiet ? 0.55 * Math.max( 0, 1 - sink.t / 2.5 ) : 0, t, 0.1 );

	},
	// ---- ambience: sampled from where the car is twice a second: water around (sea, harbour), trees around (forest,
	// birds, wind in the leaves), buildings around (the city's distant hum). Gulls are single calls from random sides ----
	ambience( dt, p, speed, quiet ) {

		const A = this.amb; if ( ! A ) return;
		const t = this.ctx.currentTime, E = this.env;
		this.envT -= dt;
		if ( this.envT <= 0 ) {

			this.envT = 0.5;
			let w = 0, n = 0;
			for ( const r of [ 50, 140 ] ) for ( let k = 0; k < 12; k ++ ) { const a = k / 12 * 6.2832; n ++; if ( roads.waterLevel( p.x + Math.cos( a ) * r, p.z + Math.sin( a ) * r ) !== null ) w ++; }
			let tr = 0; for ( const o of world.treesNear( p.x, p.z, 45 ) ) if ( o.c !== undefined ) tr ++;
			E.sea += ( w / n - E.sea ) * 0.4; E.forest += ( Math.min( 1, tr / 35 ) - E.forest ) * 0.4;

		}
		const on = quiet || this.inTunnel ? 0 : 1, sea = Math.min( 1, E.sea * 2.2 ), fo = E.forest, city = Math.max( 0, 1 - sea - fo ) * ( 0.4 + 0.6 * E.built );
		const lv = { amb_sea: sea * 0.55, amb_harbour: sea * E.built * 0.6, amb_forest: fo * 0.6, amb_birds: ( 0.12 + 0.5 * fo ) * ( 1 - sea * 0.5 ), amb_wind: 0.12 + 0.35 * fo + 0.15 * sea, amb_city: city * 0.4 };
		for ( const k in A ) A[ k ].g.gain.setTargetAtTime( ( lv[ k ] || 0 ) * on, t, 1.2 );
		this.ambG.gain.setTargetAtTime( 0.38 * ( 1 - Math.min( 0.5, speed / 80 ) ), t, 0.5 );
		// gulls by the water, from a random side and distance, never on a beat
		this.gullT = ( this.gullT ?? 3 ) - dt;
		if ( this.gullT <= 0 ) {

			this.gullT = 2.5 + Math.random() * 7;
			if ( on && sea > 0.15 && Math.random() < 0.3 + sea * 0.6 ) {

				const far = Math.random();
				this.vary( 'gull', ( 0.35 + 0.5 * sea ) * ( 1 - 0.7 * far ), 0.1, { pan: Math.random() * 1.6 - 0.8, lp: 9000 - 6500 * far, bus: this.ambG } );
				if ( Math.random() < 0.35 ) this.vary( 'gull', 0.25 * sea * ( 1 - far ), 0.1, { pan: Math.random() * 1.6 - 0.8, lp: 7000, bus: this.ambG, delay: 0.25 + Math.random() * 0.6 } );

			}

		}

	},
	async loadAmb() {

		if ( this.amb || this.ambLoading || ! this.am || ! this.am.amb ) return;
		this.ambLoading = true;
		try {

			const a = this.am.amb, buf = await this.sprite( a.file ), out = {};
			for ( const [ n, m ] of Object.entries( a.seg ) ) {

				const b = this.slice( buf, m, a.sr ), src = this.ctx.createBufferSource(), g = this.ctx.createGain();
				src.buffer = b; src.loop = true; g.gain.value = 0;
				src.connect( g ).connect( this.ambG ); src.start( 0, Math.random() * b.duration );
				out[ n ] = { src, g };

			}
			this.amb = out;

		} catch { this.ambLoading = false; }

	},
	// the engine model (default) or the recorded loops (S.engsnd = 'rec', and where there is no AudioWorklet)
	synthOn() { return !! this.voice && S.engsnd !== 'rec'; },
	recOn() { return S.engsnd === 'rec' || !! this.voiceFail; },
	// from the voice: a bang went off in the exhaust (flames, the pad, and for a big one a recorded shot on top with its
	// own tail), or the blow-off opened
	voiceEvent( kind, k ) {

		if ( ! this.synthOn() || this.muted || inMenu || paused ) return;
		const c = this.voiceC || {}, tv = [ 0.5, 1, 1.6 ][ S.turbo ] ?? 1;
		if ( kind === 'bov' ) {

			// the blow-off is real compressed air let go, picked and pitched by the car's valve: a vent's pssh, a trumpet valve
			// (shorter, higher), the compressor's flutter (the one real recording of it, then a few short puffs dying away)
			const v = 0.7 * ( 0.45 + 0.55 * k ) * ( c.bov ?? 1 ) * tv, ty = c.bovType || 'vta';
			if ( ty === 'flutter' ) {

				this.vary( 'flut', v * 1.1, 0.08, { rate: ( c.flutF || 24 ) / 24 } );
				const n = 2 + Math.round( 3 * k ); let at = 0.42 / ( ( c.flutF || 24 ) / 24 );
				for ( let i = 0; i < n; i ++ ) { this.play1( 'bov1', v * 0.5 * Math.pow( 0.72, i ), ( 0.8 - 0.05 * i ) * ( c.whF || 1 ), at ); at += 0.075 + 0.02 * i; }

			} else if ( ty === 'chirp' ) this.vary( 'bov', v, 0.06, { rate: 1.25 * ( c.whF || 1 ) } );
			else if ( ty === 'soft' ) this.vary( 'bov', v * 0.5, 0.06, { rate: 0.85, lp: 3500 } );
			else this.vary( 'bov', v, 0.07, { rate: 0.95 * ( c.whF || 1 ) } );
			return;

		}
		if ( kind !== 'pop' ) return;
		// a bang in the exhaust: flames and the pad for the ones worth it, and a recording of a real one: a shot with its
		// tail for a big one, a short dry crack for the crackle after it
		if ( k > 0.25 ) car.pop( k );
		const lv = c.bang ?? 1, lo = ( c.bangF || 150 ) / 150;
		if ( k > 0.5 ) this.vary( 'shot', 0.7 * ( 0.5 + 0.55 * k ) * lv, 0.12, { rate: 0.92 + 0.12 * lo } );
		else this.vary( 'crk', 0.7 * ( 0.16 + 0.9 * k ) * lv, 0.18, { rate: 1.05 + 0.25 * lo, lp: 5000 + 9000 * k } );

	},
	// one named take at a time and rate
	play1( name, vol, rate, delay ) {

		const b = this.bufs[ name ]; if ( ! b || ! this.ctx || this.muted ) return;
		const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = b; src.playbackRate.value = rate; g.gain.value = vol;
		src.connect( g ).connect( this.carBus || this.master ); src.start( this.ctx.currentTime + delay );

	},
	voiceCfg( id ) {

		if ( ! this.voice || this.voiceCar === id ) return;
		this.voiceCar = id;
		const spec = CAR_SPECS.find( s => s.id === id ) || {};
		this.voiceC = voiceFor( id, spec );
		this.voice.port.postMessage( { cfg: this.voiceC } );

	},
	voiceSet( rpm, throttle, mute ) {

		const t = this.ctx.currentTime, on = this.synthOn();
		this.voiceG.gain.setTargetAtTime( on ? mute * 1.9 : 0, t, 0.05 );
		if ( ! on ) { if ( this.tb ) this.tb.gain.setTargetAtTime( 0, t, 0.05 ); return; }
		this.voiceCfg( S.car );
		const sp = vehicle.spec || {}, thr = Math.max( 0, Math.min( 1, throttle ) );
		if ( this.tb ) {

			// the turbine has its own inertia: it spins up behind the boost and runs down slowly after a lift. The recording is
			// pitched with it (its own whistle sits near 6.8 kHz) and is loudest while the wheel gains speed
			const c = this.voiceC || {}, dt = Math.min( 0.1, Math.max( 0.001, t - this.tbT ) ); this.tbT = t;
			const b = sp.turbo && c.turbo ? vehicle.boost || 0 : 0, want = thr > 0.05 ? b : b * 0.6, s0 = this.spin;
			this.spin += ( want - this.spin ) * ( 1 - Math.exp( - dt / ( want > this.spin ? c.spool ?? 0.3 : 0.75 ) ) );
			this.spinV += ( Math.max( 0, ( this.spin - s0 ) / dt ) - this.spinV ) * Math.min( 1, dt * 12 );
			const sn = this.spin, lev = sn * ( 0.2 * sn + 0.3 * sn * thr + Math.min( 1.1, this.spinV * 0.75 ) );
			this.tb.gain.setTargetAtTime( 0.42 * lev * ( c.whistle ?? 1 ) * ( [ 0.5, 1, 1.6 ][ S.turbo ] ?? 1 ) * mute, t, 0.04 );
			this.tbSrc.playbackRate.setTargetAtTime( Math.max( 0.2, Math.min( 1.3, ( 0.3 + 0.5 * Math.pow( sn, 1.2 ) ) * ( c.whF || 1 ) ) ), t, 0.04 );

		}
		this.voice.port.postMessage( { set: { rpm, thr, load: Math.max( 0, Math.min( 1, vehicle.load ?? thr ) ), boost: sp.turbo ? vehicle.boost || 0 : 0,
			cut: rpm >= ( sp.limit || 7500 ) - 80 && thr > 0.3 ? 1 : 0, shift: vehicle.shiftT > 0 && thr > 0.3 ? 1 : 0, redline: vehicle.redline || 7000, idle: IDLE, on: 1, vol: 1, sport: this.exhaust ? 1 : 0, fx: 0, turboVol: [ 0.5, 1, 1.6 ][ S.turbo ] ?? 1 } } );

	},
	voiceEv( kind, k ) { if ( this.synthOn() ) { this.voice.port.postMessage( { ev: kind, k } ); return true; } return false; },
	noise( dur, type, f0, f1, q, vol, delay = 0 ) {

		if ( ! this.ctx || this.muted ) return;
		const c = this.ctx, t = c.currentTime + delay;
		const src = c.createBufferSource(); src.buffer = this.noiseBuf;
		const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
		f.frequency.setValueAtTime( f0, t ); f.frequency.exponentialRampToValueAtTime( f1, t + dur );
		const g = c.createGain();
		g.gain.setValueAtTime( 0.0001, t ); g.gain.exponentialRampToValueAtTime( vol, t + 0.008 ); g.gain.exponentialRampToValueAtTime( 0.0001, t + dur );
		src.connect( f ).connect( g ).connect( this.master );
		src.start( t, Math.random() * 0.5 ); src.stop( t + dur + 0.05 );

	},
	splash() { if ( this.vary( 'splash', 0.85, 0.08 ) ) return; this.noise( 0.9, 'lowpass', 1800, 300, 0.7, 0.5 ); this.noise( 0.5, 'bandpass', 900, 250, 1.0, 0.35, 0.12 ); },
	shift( k ) { if ( this.bufs.shift ) return this.play( 'shift', 0.35 * k, 0.9 + Math.random() * 0.2 ); this.clack( k ); },
	clack( k ) { this.noise( 0.07, 'bandpass', 900, 400, 1.6, 0.22 * k ); },
	// nitro: a real air release as it opens (the bov takes are compressed air let go), then a steady hiss of gas while it
	// flows (filtered noise, rising), cut short when it closes
	nitro( on ) {

		if ( ! this.ctx || this.muted ) return;
		const c = this.ctx, t0 = c.currentTime;
		if ( on ) {

			this.vary( 'bov', 0.42, 0.05, { rate: 0.72, lp: 7000 } );
			if ( ! this.nosG ) {

				const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
				const hp = c.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 2600; hp.Q.value = 0.6;
				this.nosF = hp;
				this.nosG = c.createGain(); this.nosG.gain.value = 0;
				src.connect( hp ).connect( this.nosG ).connect( this.carBus || this.master ); src.start();

			}

			this.nosG.gain.cancelScheduledValues( t0 ); this.nosG.gain.setTargetAtTime( 0.07, t0, 0.06 );
			this.nosF.frequency.cancelScheduledValues( t0 ); this.nosF.frequency.setValueAtTime( 1800, t0 ); this.nosF.frequency.linearRampToValueAtTime( 3400, t0 + 2.5 );

		} else if ( this.nosG ) { this.nosG.gain.cancelScheduledValues( t0 ); this.nosG.gain.setTargetAtTime( 0, t0, 0.05 ); }

	},
	bov( k ) { if ( this.vary( 'bov', 0.5 + 0.5 * k, 0.07 ) ) return; this.noise( 0.35 + k * 0.25, 'bandpass', 4200, 1400, 1.2, 0.22 * k ); this.noise( 0.12, 'highpass', 6000, 3000, 0.7, 0.08 * k ); },
	pop( k ) {

		if ( ! this.ctx || this.muted ) return;
		// a rally car with anti-lag now and then bangs; everything else pops and crackles
		const v = voiceFor( S.car, vehicle.spec || {} );
		if ( v.als && Math.random() < 0.25 * v.als && this.vary( 'bang', 0.5 + 0.4 * k, 0.1 ) ) return;
		if ( this.vary( 'pop', 0.45 + k * 0.55, 0.12 ) ) return;
		const c = this.ctx, t = c.currentTime;
		const o = c.createOscillator(); o.type = 'triangle';
		o.frequency.setValueAtTime( 110 + Math.random() * 40, t ); o.frequency.exponentialRampToValueAtTime( 45, t + 0.09 );
		const g = c.createGain(); g.gain.setValueAtTime( 0.5 * k, t ); g.gain.exponentialRampToValueAtTime( 0.0001, t + 0.1 );
		o.connect( g ).connect( this.master ); o.start( t ); o.stop( t + 0.12 );
		this.noise( 0.06 + Math.random() * 0.04, 'lowpass', 2500, 400, 0.8, 0.45 * k );
		if ( Math.random() < 0.5 ) this.noise( 0.03, 'highpass', 3000, 2000, 0.5, 0.25 * k, 0.03 + Math.random() * 0.05 );

	},
	play( name, vol = 1, rate = 1 ) {

		if ( ! this.ctx || this.muted || ! this.bufs[ name ] ) return;
		const src = this.ctx.createBufferSource(); src.buffer = this.bufs[ name ]; src.playbackRate.value = rate;
		const g = this.ctx.createGain(); g.gain.value = vol;
		src.connect( g ).connect( this.master ); src.start();

	},
	// a hit: the body of the crash by its strength, and on top what was hit (metal pole, glass, wood, plastic)
	bang( s, kind = 'wall' ) {

		if ( ! this.ctx || this.muted ) return;
		const mat = { metal: 'metal', rail: 'metal', glass: 'glass', wood: 'wood', tree: 'wood', plastic: 'plastic' }[ kind ];
		const body = s < 0.45 ? 'bump' : 'crash';
		const a = kind === 'plastic' && s < 0.5 ? null : this.vary( body, Math.min( 1, 0.3 + s * 0.8 ), 0.08 );
		const b = mat ? this.vary( mat, Math.min( 1, 0.35 + s * 0.7 ) * ( kind === 'tree' ? 0.7 : 1 ), 0.08, { delay: 0.01 } ) : null;
		if ( a || b ) return;
		const have = [ 0, 1 ].map( i => ( s < 0.45 ? 'bump' : 'crash' ) + i ).filter( n => this.bufs[ n ] );
		const real = have[ Math.floor( Math.random() * have.length ) ];
		if ( real ) return this.play( real, Math.min( 1, 0.35 + s * 0.8 ), 0.92 + Math.random() * 0.16 );
		const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf;
		const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
		const g = this.ctx.createGain(); const t = this.ctx.currentTime;
		g.gain.setValueAtTime( 0.6 * s, t ); g.gain.exponentialRampToValueAtTime( 0.001, t + 0.35 );
		n.connect( lp ).connect( g ).connect( this.master ); n.start( t ); n.stop( t + 0.4 );

	},
	horn() {

		this.unlock();
		if ( ! this.ctx || this.muted ) return;
		const t = this.ctx.currentTime;
		for ( const f of [ 415, 523 ] ) {

			const o = this.ctx.createOscillator(), g = this.ctx.createGain();
			o.type = 'square'; o.frequency.value = f;
			g.gain.setValueAtTime( 0.07, t ); g.gain.exponentialRampToValueAtTime( 0.001, t + 0.5 );
			o.connect( g ).connect( this.master ); o.start( t ); o.stop( t + 0.55 );

		}

	},
};

// ---------- spawning ----------
function spawnAt( v, exact = false ) {

	spawning = { at: v.clone(), t: 0, p: 0, exact }; // exact: the car goes exactly there (the ski jump's start deck), no search for open asphalt
	// a trip never starts under the pause menu: a paused frame returns before trySpawn, so the trip screen stood at 0 %
	// until the player found the pause key (the results screen holds the game on purpose and starts no trips)
	if ( paused && ! ( hub && hub.open ) ) { paused = false; $( 'pause' ).style.display = 'none'; document.body.classList.remove( 'p-open' ); last = performance.now(); }
	skids.lift();
	rumbleStop(); // the pad must not keep shaking through the trip screen
	teleT = performance.now();
	if ( booted ) travelShow(); else showStatus( t( 'Laen linna' ), t( 'Maa-ameti 3D-majad ja ortofoto' ) );

}

function trySpawn( dt ) {

	spawning.t += dt;
	const ready = world.update( spawning.at.x, spawning.at.z );
	roads.update( spawning.at.x, spawning.at.z );
	facades.update( spawning.at.x, spawning.at.z );
	airport.update( 0, spawning.at.x, spawning.at.z );
	structures.update( spawning.at.x, spawning.at.z );
	fuel.update( spawning.at.x, spawning.at.z );
	malls.update( spawning.at.x, spawning.at.z );
	signs.update( spawning.at.x, spawning.at.z );
	harbour.update( spawning.at.x, spawning.at.z );
	vanasadam.update( 0, spawning.at.x, spawning.at.z );
	carMeet.update( spawning.at.x, spawning.at.z );
	cityCars.update( spawning.at.x, spawning.at.z );
	tabasalu.update( 0, spawning.at.x, spawning.at.z );
	lauluvaljak.update( 0, spawning.at.x, spawning.at.z );
	vabaduse.update( 0, spawning.at.x, spawning.at.z );
	skijump.update( 0, spawning.at.x, spawning.at.z );
	stuntpark.update( 0, spawning.at.x, spawning.at.z );
	raceway.update( 0, spawning.at.x, spawning.at.z );
	ads.update( 1, spawning.at.x, spawning.at.z );
	const raster = roads.rasterAt( spawning.at.x, spawning.at.z ), places = ! airport.pending( spawning.at.x, spawning.at.z ) && ! tabasalu.pending( spawning.at.x, spawning.at.z ) && ! lauluvaljak.pending( spawning.at.x, spawning.at.z ) && ! vabaduse.pending( spawning.at.x, spawning.at.z ) && ! skijump.pending( spawning.at.x, spawning.at.z ) && ! stuntpark.pending( spawning.at.x, spawning.at.z );
	if ( booted ) travelProgress( ready, raster, places );
	if ( ( ready < 1 || ! raster || ! places ) && spawning.t < 20 ) return;

	// prefer a spot on asphalt, clear of buildings and trees
	const a = spawning.at;
	let pick = null, fallback = null, narrow = null;
	const wide = ( x, z ) => [ [ 4, 0 ], [ - 4, 0 ], [ 0, 4 ], [ 0, - 4 ] ].filter( ( [ dx, dz ] ) => world.surface( x + dx, z + dz ) === 1 ).length >= 3;
	if ( spawning.exact ) pick = new THREE.Vector3( a.x, world.ground( a.x, a.z, world.height( a.x, a.z ) + 3 ), a.z );
	for ( let r = 0; r <= 120 && ! pick; r += 3 ) {

		const n = Math.max( 1, Math.round( r * 1.5 ) );
		for ( let i = 0; i < n; i ++ ) {

			const ang = i / n * Math.PI * 2;
			const x = a.x + Math.cos( ang ) * r, z = a.z + Math.sin( ang ) * r;
			const p = new THREE.Vector3( x, world.height( x, z ) + 1, z );
			if ( world.normal( x, z ).y < 0.97 || roads.waterLevel( x, z ) !== null ) continue;
			if ( world.closest( p, 4 ) || world.treesNear( x, z, 3 ).length ) continue;
			if ( ! fallback ) fallback = p;
			if ( world.surface( x, z ) !== 1 ) continue;
			if ( ! narrow ) narrow = p;
			if ( ! wide( x, z ) ) continue;
			pick = p;
			break;

		}

	}

	pick = pick || narrow || fallback || new THREE.Vector3( a.x, world.height( a.x, a.z ) + 1, a.z );

	let yaw = keepYaw;
	if ( yaw === null ) {

		// face the longest open direction (usually down the street)
		let best = - 1;
		for ( let i = 0; i < 24; i ++ ) {

			const ang = i / 24 * Math.PI * 2;
			const dir = new THREE.Vector3( Math.sin( ang ), 0, Math.cos( ang ) );
			const h = world.raycast( pick, dir, 150 );
			let d = h ? h.distance : 150;
			// bonus for staying on asphalt
			for ( let s = 4; s <= 24; s += 4 ) if ( world.surface( pick.x + dir.x * s, pick.z + dir.z * s ) === 1 ) d += 6;
			if ( d > best ) { best = d; yaw = ang; }

		}

	}

	keepYaw = null;
	vehicle.place( pick.x, pick.z, yaw );
	spawning = null;
	camPos.set( pick.x - Math.sin( yaw ) * 12, pick.y + 6, pick.z - Math.cos( yaw ) * 12 );
	camLook.copy( pick );
	camYaw = yaw;
	hideStatus();
	travelHide();
	hist.length = 0;
	vehicle.impact = 0; lastBang = false;
	// the seconds after a trip are loading, not the graphics card: neither the tier governor nor the resolution scaler
	// may judge them (a few slow windows there took a real graphics card down tier by tier)
	governor.settle( 6 ); adaptT = - 4; adaptDt.length = 0;
	chunkT = 0;
	if ( ! booted ) { booted = true; finishLoading(); }

}

// ---------- the trip screen ----------
// A trip after boot (a race start, the map) used to show the half-built city spinning under the camera while it loaded,
// which stuttered and looked broken. Now a still screen with a progress bar covers it; the city renders behind it only
// now and then (so its shaders still compile before the drive), and the rest of each frame goes to building it.
let travelT = 0, travelFrame = 0;
function travelShow() {

	const el = $( 'travel' );
	clearTimeout( travelT );
	el.style.display = 'grid';
	const r = game.run, d = r && ( r.T || r.S );
	$( 'travelto' ).textContent = d && d.name ? t( d.name ) : t( 'Laen linna' );
	$( 'travelmsg' ).textContent = t( 'Maa-ameti 3D-majad ja ortofoto' );
	$( 'travelbar' ).style.width = '0%';
	$( 'travelpct' ).textContent = '0 %';
	requestAnimationFrame( () => el.classList.add( 'on' ) );

}

function travelProgress( ready, raster, places ) {

	// the ground and houses round the spot are most of the work, then the streets, then a place like the kart track;
	// a slow creep with time keeps the bar alive while one big piece builds, and it never goes back
	const real = 0.62 * ready + ( raster ? 0.18 : 0 ) + ( places ? 0.15 : 0 );
	const creep = 0.9 * ( 1 - Math.exp( - spawning.t / 8 ) );
	spawning.p = Math.max( spawning.p + 0.0015, Math.min( 0.97, Math.max( real, creep * 0.6 ) ) ); // a touch forward every frame too
	spawning.p = Math.min( spawning.p, 0.97 );
	const pc = Math.round( spawning.p * 100 );
	$( 'travelbar' ).style.width = pc + '%';
	$( 'travelpct' ).textContent = pc + ' %';
	$( 'travelmsg' ).textContent = ready < 1 ? t( 'Maa-ameti 3D-majad ja ortofoto' ) : ! raster ? t( 'Tänavad' ) : ! places ? t( 'Rada ja paddock' ) : t( 'Valmis' );

}

function travelHide() {

	const el = $( 'travel' );
	if ( el.style.display !== 'grid' ) return;
	$( 'travelbar' ).style.width = '100%';
	$( 'travelpct' ).textContent = '100 %';
	clearTimeout( travelT );
	travelT = setTimeout( () => { el.classList.remove( 'on' ); travelT = setTimeout( () => { el.style.display = 'none'; }, 380 ); }, 120 );

}

// the loading screen leaves when the city is ready; if the browser still blocks sound it waits for a key, click, tap or pad
// button first, so the menu music is playing the moment the menu appears
let gating = false;
// analytics: the session start, and once a day what a player plays with (settings as they stand)
function trackStart() {

	telemetry.setLang( getLang() );
	telemetry.setInput( isTouch ? 'touch' : 'keys' );
	track( 'start', S.car, presetOf( S.aid ), Math.round( performance.now() / 100 ) / 10, S.detail );
	const day = new Date().toISOString().slice( 0, 10 );
	if ( store.get( 'evday', '' ) === day ) return;
	store.set( 'evday', day );
	const snap = { car: S.car, phys: S.model, aid: presetOf( S.aid ), box: S.aid.box, cam: S.cam, susp: S.susp, rush: S.rush, tacho: S.tacho, fps: S.fps, detail: S.detail, gfx: S.gfx, gpu: GPU.replace( /^ANGLE \(|, D3D.*$|Direct3D.*$/g, '' ).slice( 0, 60 ), sfx: S.sfx, music: S.music, shuffle: audio.shuffle, exhaust: S.exhaust, height: S.height, signedin: !! account.user };
	for ( const k in snap ) track( 'daily', k, snap[ k ] );

}
addEventListener( 'gamepadconnected', () => telemetry.setInput( 'pad' ) );

function finishLoading() {

	physReady.then( loaded ); // the city is ready: the car's physics must be too

}

function loaded() {

	trackStart();
	const l = $( 'loading' );
	const hide = () => { l.style.opacity = 0; setTimeout( () => { l.style.display = 'none'; }, 700 ); };
	if ( audio.muted || S.music <= 0 || audio.running() ) { hide(); return; }
	gating = true;
	l.classList.add( 'gate' );
	$( 'loadmsg' ).textContent = isTouch ? t( 'Puuduta ekraani' ) : 'Press any key';
	let pad = 0;
	const go = () => {

		if ( ! gating ) return;
		gating = false;
		clearInterval( pad );
		removeEventListener( 'pointerup', go ); removeEventListener( 'keydown', go );
		audio.unlock();
		l.classList.remove( 'gate' );
		hide();

	};
	addEventListener( 'pointerup', go ); addEventListener( 'keydown', go );
	pad = setInterval( () => {

		if ( audio.running() ) return go();
		for ( const g of navigator.getGamepads ? navigator.getGamepads() : [] ) if ( g && g.buttons.some( b => b.pressed ) ) return go();

	}, 100 );

}

// ---------- water: the car floats for a moment, then sinks; it comes back where it last stood on a street ----------
const sink = { on: false, t: 0 }, safe = { x: 0, z: 0, yaw: 0, t: 0, ok: false };
function updateWater( dt ) {

	const p = vehicle.pos;
	const wl = roads.waterLevel( p.x, p.z );
	if ( wl !== null && p.y < wl + 0.45 ) {

		if ( ! sink.on ) { sink.on = true; sink.t = 0; audio.splash(); toast( t( 'Auto uppus!' ) ); rumble( 0.8, 0.8, 300 ); }
		sink.t += dt;
		// water drag, and a buoyancy a little weaker than gravity: a slow sink
		vehicle.vel.multiplyScalar( Math.exp( - dt * 2.2 ) );
		vehicle.vel.y += 7.5 * dt;
		vehicle.angVel.multiplyScalar( Math.exp( - dt * 2 ) );
		if ( sink.t > 2.6 ) {

			sink.on = false;
			if ( safe.ok ) { vehicle.place( safe.x, safe.z, safe.yaw ); skids.lift(); }
			else resetCar();

		}

		return;

	}

	sink.on = false;
	safe.t -= dt;
	if ( safe.t <= 0 && world.surface( p.x, p.z ) === 1 && vehicle.wheels.every( w => w.contact ) && Math.abs( vehicle.speed ) < 25 ) {

		safe.t = 1; safe.ok = true;
		// a little behind the car, so it does not drive straight back into the water
		const f = vehicle.vel.clone().setY( 0 );
		const back = f.lengthSq() > 1 ? f.normalize().multiplyScalar( - 6 ) : f.set( 0, 0, 0 );
		safe.x = p.x + back.x; safe.z = p.z + back.z; safe.yaw = vehicle.yaw;
		if ( world.surface( safe.x, safe.z ) !== 1 ) { safe.x = p.x; safe.z = p.z; }

	}

}

let keepYaw = null, booted = false;
// R: three seconds back in time (the car's own trail), or back to the last gate in a run
const hist = [];
let histT = 0;
function trail( dt ) {

	histT -= dt;
	if ( histT > 0 ) return;
	histT = 0.25;
	if ( vehicle.wheels.every( w => w.contact ) && world.surface( vehicle.pos.x, vehicle.pos.z ) % 7 && Math.abs( vehicle.speed ) > 2 ) { hist.push( { p: vehicle.pos.clone(), q: vehicle.quat.clone(), sp: vehicle.speed } ); if ( hist.length > 40 ) hist.shift(); }

}

function rewind() {

	if ( spawning ) return;
	if ( game.run && game.resetToGate() ) return;
	const h = hist[ Math.max( 0, hist.length - 13 ) ];
	if ( ! h ) return resetCar();
	hist.length = Math.max( 0, hist.length - 13 );
	vehicle.pos.copy( h.p ); vehicle.quat.copy( h.q );
	vehicle.angVel.set( 0, 0, 0 );
	vehicle.vel.set( 0, 0, 1 ).applyQuaternion( h.q ).multiplyScalar( Math.max( 0, Math.min( h.sp, 14 ) ) );
	vehicle.drift = 0; vehicle.acc = 0;
	skids.lift();
	game.jumpCancel();
	toast( t( '3 sekundit tagasi' ) );

}

function resetCar() {

	if ( spawning ) return;
	keepYaw = vehicle.yaw;
	spawnAt( new THREE.Vector3( vehicle.pos.x, 0, vehicle.pos.z ) );
	spawning.t = 30; // chunks are already there

}

function goPlace( i ) {

	S.place = ( i + PLACES.length ) % PLACES.length;
	store.set( 'place', S.place );
	keepYaw = null;
	refreshUI();
	spawnAt( placeVec( PLACES[ S.place ] ) );

}

// ---------- camera ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let camYaw = 0;
// the chase camera's feel: it falls back a little under acceleration and closes in under braking (the g the driver
// feels), dips with the body's vertical knocks, and at speed sways on smooth waves rather than per-frame noise
const bodyMotion = new BodyMotion();
const _cq = new THREE.Quaternion();
const camFeel = { g: 0, lastV: 0, vy: 0, bump: 0, t: 0, roll: 0, rush: 0 };
// free look around the car: right stick, mouse or a swipe. It eases back behind the car once you let go.
const orbit = { yaw: 0, pitch: 0, idle: 99 };
function orbitBy( dy, dp ) {

	orbit.yaw = Math.atan2( Math.sin( orbit.yaw + dy ), Math.cos( orbit.yaw + dy ) );
	orbit.pitch = Math.max( - 0.3, Math.min( 1.1, orbit.pitch + dp ) );
	orbit.idle = 0;

}
const _v = new THREE.Vector3();

// ---------- cockpit (cockpit.js) ----------
// The steering wheel turns in every view (it shows through the windows); the driver and the live dials are only put up
// in the cockpit view. A gear change sends the hand nearer the middle to the lever and back, the left foot on the clutch.
const cp = { driver: null, loading: false, gauges: new Gauges(), body: null, look: 0, shiftT: 9, gear: 0, on: false };
const cockpitView = () => !! CAMS[ S.cam ].cockpit && ! inMenu && ! game.cine && ! spawning && !! car && !! car.steer;
function shiftCurve( t ) { return t < 0.12 ? t / 0.12 : t < 0.22 ? 1 : t < 0.4 ? 1 - ( t - 0.22 ) / 0.18 : 0; }
function updateCockpit( dt ) {

	if ( ! car || ! car.steer ) { cp.on = false; return; }
	const lock = vehicle.sim ? vehicle.sim.lock : 0.6;
	car.steer.set( Math.max( - 1, Math.min( 1, vehicle.steer / lock ) ) );
	const on = cockpitView();
	if ( on !== cp.on ) { cp.on = on; audio.setCabin( on ); }
	if ( vehicle.gear !== cp.gear ) { if ( cp.gear !== 0 || vehicle.gear !== 0 ) cp.shiftT = 0; cp.gear = vehicle.gear; if ( on ) audio.clunk(); }
	cp.shiftT += dt;
	if ( ! on ) { if ( cp.driver ) cp.driver.group.visible = false; cp.gauges.mesh.visible = false; return; }
	if ( ! cp.driver ) { if ( ! cp.loading ) { cp.loading = true; loadDriver().then( a => { if ( a ) cp.driver = new Driver( a ); } ); } return; }
	const D = cp.driver, st = car.steer;
	if ( cp.body !== car.body ) {

		cp.body = car.body;
		car.body.add( D.group );
		const mine = new Set(); D.group.traverse( o => mine.add( o ) ); st.pivot.traverse( o => mine.add( o ) ); mine.add( cp.gauges.mesh );
		cp.gauges.place( car.body, st, st.eye, o => mine.has( o ) );
		D.showHead( false );

	}

	D.group.visible = true; cp.gauges.mesh.visible = true;
	const sh = shiftCurve( cp.shiftT );
	const knob = new THREE.Vector3( st.C.x - st.side * 0.34, st.C.y - 0.3, st.C.z - 0.16 );
	D.pose( { eye: st.eye, C: st.C, N: st.N, R: st.R, side: st.side, angle: st.angle, shift: sh, knob, thr: ctl.throttle, brk: ctl.brake, clu: Math.max( sh, ctl.clutch ? 1 : 0 ) } );
	cp.gauges.update( dt, vehicle.rpm, vehicle.redline || 7000, Math.abs( vehicle.speed ) * 3.6, vehicle.gear === - 1 ? 'R' : vehicle.gear === 0 ? 'N' : String( vehicle.gear ) );

}

function updateCamera( dt ) {

	postMat.uniforms.uRush.value = 0; // (set again below while driving)

	if ( spawning ) {

		const a = spawning.at, t = booted ? 0.7 : performance.now() * 0.0001; // behind the trip screen the camera stands still
		camera.position.set( a.x + Math.sin( t ) * 220, world.height( a.x, a.z ) + 170, a.z + Math.cos( t ) * 220 );
		camera.lookAt( a.x, world.height( a.x, a.z ), a.z );
		return;

	}

	const p = vehicle.vpos;
	if ( ! inMenu ) unframe( camera );
	if ( inMenu ) {

		// the car parked in the city, the camera drifting slowly around it
		menuAng += dt * 0.1;
		const c = frameContent( camera, dt ), H = innerHeight;
		const fov = c.w < c.h * 1.15 ? 50 : 42;
		if ( camera.fov !== fov ) { camera.fov = fov; camera.updateProjectionMatrix(); }
		const tn = Math.tan( fov * Math.PI / 360 ), R = Math.max( 8.2, 2.9 / ( tn * c.w / H ), 1.6 / ( tn * c.h / H ) );
		camera.position.set( p.x + Math.sin( menuAng ) * R, p.y + 1.2 + R * 0.04, p.z + Math.cos( menuAng ) * R );
		const gy = world.ground( camera.position.x, camera.position.z, p.y + 2 ) + 0.5;
		if ( camera.position.y < gy ) camera.position.y = gy;
		camera.lookAt( p.x, p.y + 0.5, p.z );
		camPos.copy( camera.position ); camLook.copy( p ); camYaw = vehicle.yaw;
		return;

	}

	if ( game.cine ) {

		// viewpoint, in the manner of a checkpoint view in an open-world game: a slow drone shot. It starts low and wide behind
		// the car, looking the way of the view, swings round the car and climbs, and keeps the horizon in the picture:
		// it looks far past the car, never steeply down at it. Buildings in the way pull the camera in.
		const c = game.cine, k = Math.min( 1, c.t / c.dur ), e = k * k * ( 3 - 2 * k );
		const dx = c.lx - c.x, dz = c.lz - c.z, l = Math.hypot( dx, dz ) || 1;
		const th = Math.atan2( - dx / l, - dz / l ) + e * 1.9, wx = Math.sin( th ), wz = Math.cos( th );
		const R = 52 + e * 62, Hh = 6 + e * 36;
		_cineO.set( c.x, c.y + 4, c.z );
		_cineD.set( wx * R, Hh - 4, wz * R );
		const full = _cineD.length();
		_cineD.divideScalar( full );
		const hit = world.raycast( _cineO, _cineD, full + 4 );
		const want = hit ? Math.max( 0.18, Math.min( 1, ( hit.distance - 3 ) / full ) ) : 1;
		c.k += ( want - c.k ) * Math.min( 1, dt * ( want < c.k ? 8 : 2 ) );
		const cx = c.x + wx * R * c.k, cz = c.z + wz * R * c.k;
		const cy = Math.max( c.y + 4 + ( Hh - 4 ) * c.k, world.ground( cx, cz, c.y + 40 ) + 3.5 );
		camera.position.set( cx, cy, cz );
		camera.lookAt( c.x - wx * R * 0.5, c.y + 8 + e * 8, c.z - wz * R * 0.5 );
		if ( camera.fov !== 60 ) { camera.fov = 60; camera.updateProjectionMatrix(); }
		camPos.copy( camera.position ); camLook.copy( p );
		return;

	}

	// follow the direction of travel when sliding, so drifts look good
	const vh = _v.set( vehicle.vel.x, 0, vehicle.vel.z );
	let yaw = vehicle.yaw;
	if ( vh.length() > 4 && vehicle.speed > 0 ) {

		const vy = Math.atan2( vh.x, vh.z );
		let d = Math.atan2( Math.sin( vy - yaw ), Math.cos( vy - yaw ) );
		yaw += d * 0.62;

	}

	let dy = yaw - camYaw;
	dy = Math.atan2( Math.sin( dy ), Math.cos( dy ) );
	camYaw += dy * Math.min( 1, dt * 4 );
	const c = CAMS[ S.cam ];
	orbit.idle += dt;
	if ( lookHeld ) orbit.idle = 0; // the view stays where you hold it
	if ( orbit.idle > 1.6 && Math.abs( vehicle.speed ) > 2 ) {

		const k = 1 - Math.exp( - dt * 2.5 );
		orbit.yaw -= orbit.yaw * k; orbit.pitch -= orbit.pitch * k;

	}

	{ const near = c.cockpit ? 0.06 : 0.3; if ( camera.near !== near ) { camera.near = near; camera.updateProjectionMatrix(); } }
	if ( c.cockpit && car && car.steer ) {

		// at the driver's eyes, riding on the shell (it pitches and rolls on the springs); the head turns into the corner a
		// little by itself, the right stick / mouse look around
		// (the scene itself may carry a transform: work in the car's own chain, as the other views do)
		camera.position.copy( car.steer.eye ).applyQuaternion( car.body.quaternion ).add( car.body.position ).applyQuaternion( car.root.quaternion ).add( car.root.position );
		const want = Math.max( - 0.35, Math.min( 0.35, vehicle.steer * 0.5 + vehicle.angVel.y * 0.06 ) ) * Math.min( 1, Math.abs( vehicle.speed ) / 4 + 0.3 );
		cp.look += ( want - cp.look ) * Math.min( 1, dt * 3 );
		camera.quaternion.copy( car.root.quaternion ).multiply( car.body.quaternion );
		camera.quaternion.multiply( _cq.setFromAxisAngle( UP, Math.PI + orbit.yaw + cp.look ) );
		camera.rotateX( - 0.06 - orbit.pitch * 0.6 );
		const spd = Math.abs( vehicle.speed ), RK = [ 0, 1, 1.8 ][ S.rush ] || 0;
		camFeel.rush += ( Math.min( 1, Math.max( 0, ( spd - 25 ) / 40 ) ) * RK - camFeel.rush ) * Math.min( 1, dt * 2 );
		postMat.uniforms.uRush.value = camFeel.rush * 0.025;
		camera.fov += ( S.cfov + Math.min( 5, spd * 0.08 ) * Math.min( 1, RK ) + NOS.on * 4 - camera.fov ) * Math.min( 1, dt * 3 );
		camera.updateProjectionMatrix();
		return;

	}

	if ( c.hood || c.bumper || c.cockpit ) {

		const q = vehicle.quat;
		// the cameras on the car ride on its shell: the nose rises and dives, the body leans (bodymotion.js)
		const hd = c.hood || c.cockpit;
		camera.position.copy( bodyMotion.point( new THREE.Vector3( 0, hd ? 0.68 : 0.05, hd ? 0.35 : 2.25 ) ).applyQuaternion( q ).add( p ) );
		camera.quaternion.copy( q ).multiply( bodyMotion.q ).multiply( new THREE.Quaternion().setFromAxisAngle( UP, Math.PI + orbit.yaw ) );
		camera.rotateX( - 0.05 - orbit.pitch * 0.6 );
		const spd = Math.abs( vehicle.speed ), RK = [ 0, 1, 1.8 ][ S.rush ] || 0;
		camFeel.rush += ( Math.min( 1, Math.max( 0, ( spd - 25 ) / 40 ) ) * RK - camFeel.rush ) * Math.min( 1, dt * 2 );
		postMat.uniforms.uRush.value = camFeel.rush * 0.032;
		camera.fov += ( ( hd ? 70 : 74 ) + Math.min( 9, spd * 0.15 ) * Math.min( 1, RK ) + NOS.on * 6 - camera.fov ) * Math.min( 1, dt * 3 );
		camera.updateProjectionMatrix();
		return;

	}

	const oy = camYaw + orbit.yaw;
	const f = new THREE.Vector3( Math.sin( oy ), 0, Math.cos( oy ) );
	const sp = Math.abs( vehicle.speed );
	const bk = c.back + sp * ( c.near ? 0.022 : 0.04 );
	const arm = Math.hypot( bk, c.up ), el = Math.max( 0.04, Math.min( 1.45, Math.atan2( c.up, bk ) + orbit.pitch ) );
	const want = p.clone().addScaledVector( f, - arm * Math.cos( el ) ).addScaledVector( UP, arm * Math.sin( el ) );
	if ( dt > 0 ) {

		const F = camFeel, vs = vehicle.speed;
		F.g += ( Math.max( - 1.5, Math.min( 1.5, ( vs - F.lastV ) / dt / 9.81 ) ) - F.g ) * Math.min( 1, dt * 3 );
		F.lastV = vs;
		// a sudden change of the body's vertical speed (a kerb, a landing) knocks the camera down, then it springs back
		const dv = vehicle.vel.y - F.vy; F.vy = vehicle.vel.y;
		if ( dv < - 0.4 ) F.bump = Math.min( 0.35, F.bump + ( - dv - 0.4 ) * 0.08 );
		F.bump *= Math.exp( - dt * 6 );
		F.t += dt;
		// speed effects (Seaded > Kiiruseefektid): the camera leans a little into the turn with the side force, the picture's
		// edges streak from 90 km/h (look pass only), the view widens a touch more under hard acceleration
		const RK = [ 0, 1, 1.8 ][ S.rush ] || 0;
		// the lean in a turn (Seaded > Kaamera kallutus; 11 Dec 2026, a player: leaning out of the turn felt like a loose
		// neck). The old camera rolled into the turn, so the picture (the horizon) tipped out of it. Now the camera rolls
		// with the body (outward) and the picture tips into the turn, about 1.3 deg at 1 g, from the side force smoothed over
		// ~0.25 s so a quick flick does not rock it. Its own setting now, not part of the speed effects
		const latG = Math.max( - 1.3, Math.min( 1.3, vehicle.angVel.y * vs / 9.81 ) );
		F.lat = ( F.lat || 0 ) + ( latG - ( F.lat || 0 ) ) * Math.min( 1, dt * 4 );
		F.roll += ( - F.lat * 0.023 * S.tilt * Math.min( 1, sp / 12 ) - F.roll ) * Math.min( 1, dt * 6 );
		F.rush += ( Math.min( 1, Math.max( 0, ( sp - 25 ) / 40 ) ) * RK - F.rush ) * Math.min( 1, dt * 2 );
		postMat.uniforms.uRush.value = F.rush * 0.032 + NOS.on * 0.02;

	}

	want.addScaledVector( f, - camFeel.g * 0.45 * Math.min( 1, sp / 6 ) );
	want.y -= camFeel.bump;
	const from = p.clone().addScaledVector( UP, 1.4 );
	const to = want.clone().sub( from );
	const dist = to.length();
	to.normalize();
	const hit = world.raycast( from, to, dist );
	if ( hit ) want.copy( from ).addScaledVector( to, Math.max( 2, hit.distance - 0.6 ) );
	// stay above what the car drives on, and under a tunnel ceiling or a deck the car is beneath
	const gy = world.ground( want.x, want.z, p.y + 2 ) + 0.8;
	if ( want.y < gy ) want.y = gy;
	const top = Math.min( roads.ceiling( p.x, p.z, p.y ), roads.ceiling( want.x, want.z, p.y ), roads.ceiling( ( p.x + want.x ) / 2, ( p.z + want.z ) / 2, p.y ) );
	if ( want.y > top - 0.5 ) { want.y = Math.max( gy - 0.3, top - 0.5 ); if ( top - p.y < 7 ) { const y = want.y; want.lerp( p, 0.35 ); want.y = y; } }

	camPos.lerp( want, 1 - Math.exp( - dt * ( orbit.idle < 0.3 ? 20 : 8 ) ) );
	camLook.lerp( p.clone().addScaledVector( UP, 0.9 ).addScaledVector( f, c.look ), 1 - Math.exp( - dt * 14 ) );
	camera.position.copy( camPos );
	if ( vehicle.impact > 0.02 ) {

		camera.position.x += ( Math.random() - 0.5 ) * vehicle.impact * 0.5;
		camera.position.y += ( Math.random() - 0.5 ) * vehicle.impact * 0.5;

	}

	// a faint shake at speed
	if ( sp > 30 ) { const k = Math.min( 1, ( sp - 30 ) / 30 ) * ( 0.03 + 0.012 * S.rush ), T = camFeel.t; camera.position.x += ( Math.sin( T * 13.1 ) + Math.sin( T * 21.7 + 1 ) ) * k * 0.5; camera.position.y += ( Math.sin( T * 17.3 + 2 ) + Math.sin( T * 29.9 ) ) * k * 0.5; }

	camera.lookAt( camLook );
	if ( camFeel.roll ) camera.rotateZ( camFeel.roll );
	camera.fov += ( ( c.near ? 60 : 55 ) + Math.min( 20, sp * 0.34 ) + Math.max( 0, camFeel.g ) * 3.2 * Math.min( 1, S.rush ) * Math.min( 1, sp / 15 ) + NOS.on * 7 - camera.fov ) * Math.min( 1, dt * 3 );
	camera.updateProjectionMatrix();

}

function cycleCam() { const i = CAM_ORDER.indexOf( S.cam ); S.cam = CAM_ORDER[ ( i + 1 ) % CAM_ORDER.length ]; store.set( 'camv', S.cam ); toast( t( CAMS[ S.cam ].name ) ); }

// ---------- HUD ----------
function showStatus( a, b ) {

	if ( ! booted ) { $( 'loadmsg' ).textContent = a; return; }
	const s = $( 'status' );
	s.style.display = '';
	s.textContent = a;
	if ( b ) { const sm = document.createElement( 'small' ); sm.textContent = b; s.append( sm ); }

}

function hideStatus() { $( 'status' ).style.display = 'none'; }

let toastT = 0;
function toast( t ) { const el = $( 'toast' ); el.textContent = t; el.style.opacity = 1; clearTimeout( toastT ); toastT = setTimeout( () => { el.style.opacity = 0; }, 1300 ); }

const tctx = $( 'tacho' ).getContext( '2d' );
const FONT = '"Barlow Condensed", sans-serif';
function applyTacho() {

	const el = $( 'tacho' ), bar = S.tacho === 1;
	el.classList.toggle( 'bar', bar );
	el.width = bar ? 1200 : 500; el.height = bar ? 132 : 500;
	placeWidgets();
	if ( started ) drawTacho(); // resizing wiped the canvas: behind the pause menu nothing else would redraw it

}

const BOXTAG = { auto: 'AUTO', semi: 'SEMI', manual: 'MANUAAL' };
// Digital strip: gear, speed, a segmented rev bar with the red line, boost, gearbox and handbrake in one low band
// that can sit in the middle of the screen without covering the road.
// the revs the tacho shows: on the limiter with the foot down the needle hammers as the voice does (engine-worklet limOn)
function shownRpm() {

	const r = vehicle.rpm;
	if ( r < ( vehicle.limit || 7500 ) - 80 || ctl.throttle <= 0.3 ) return r;
	const ph = ( performance.now() / 1000 * 11 ) % 1, drop = Math.max( 250, ( vehicle.redline || 7000 ) * 0.05 );
	return r - drop * ( ph < 0.5 ? ph / 0.5 : 1 - ( ph - 0.5 ) / 0.5 );

}

function drawTachoBar() {

	const rpmS = shownRpm();

	const c = tctx, W = 1200, H = 132;
	c.clearRect( 0, 0, W, H );
	c.beginPath(); c.roundRect( 1, 1, W - 2, H - 2, 14 );
	c.fillStyle = 'rgba(12,13,15,.8)'; c.fill();
	c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.15)'; c.stroke();
	const hot = rpmS > vehicle.redline - 250;
	c.textBaseline = 'middle';
	// gear
	const g = vehicle.gear === - 1 ? 'R' : vehicle.gear === 0 ? 'N' : String( vehicle.gear );
	c.textAlign = 'center'; c.font = `700 104px ${FONT}`; c.fillStyle = hot ? '#e0442e' : '#ffffff';
	c.fillText( g, 70, H / 2 + 6 );
	c.fillStyle = 'rgba(255,255,255,.13)'; c.fillRect( 136, 22, 2, H - 44 );
	// speed
	c.textAlign = 'right'; c.font = `600 92px ${FONT}`; c.fillStyle = '#ffffff';
	c.fillText( Math.round( Math.abs( vehicle.speed ) * 3.6 ), 318, H / 2 + 6 );
	c.textAlign = 'left'; c.font = `500 22px ${FONT}`; c.fillStyle = '#8d939c';
	c.fillText( 'KM/H', 328, H / 2 + 30 );
	c.fillStyle = 'rgba(255,255,255,.13)'; c.fillRect( 398, 22, 2, H - 44 );
	// revs: 48 segments, the red zone marked, thousands underneath
	const max = Math.ceil( ( vehicle.limit + 300 ) / 1000 ) * 1000;
	const x0 = 424, x1 = 944, n = 48, sw = ( x1 - x0 ) / n;
	for ( let i = 0; i < n; i ++ ) {

		const r = ( i + 0.5 ) / n * max, on = r <= rpmS, red = r >= vehicle.redline;
		c.fillStyle = on ? ( red || hot ? '#e0442e' : '#eceef1' ) : red ? 'rgba(224,68,46,.3)' : 'rgba(255,255,255,.1)';
		c.fillRect( x0 + i * sw, 28, sw - 3, 46 );

	}

	c.textAlign = 'center'; c.font = `600 22px ${FONT}`;
	for ( let r = 0; r <= max; r += 1000 ) { c.fillStyle = r >= vehicle.redline ? '#e0442e' : '#8d939c'; c.fillText( r / 1000, x0 + r / max * ( x1 - x0 ), 98 ); }
	c.textAlign = 'right'; c.font = `600 22px ${FONT}`; c.fillStyle = '#8d939c';
	c.fillText( 'x1000', x1, 118 );
	c.fillStyle = 'rgba(255,255,255,.13)'; c.fillRect( 966, 22, 2, H - 44 );
	// gearbox, boost, handbrake
	c.textAlign = 'left'; c.font = `600 24px ${FONT}`;
	c.fillStyle = vehicle.auto ? '#f4c27a' : '#8d939c';
	c.fillText( BOXTAG[ vehicle.box ], 988, 40 );
	{ const fl = hudFlags(); if ( fl.length ) { c.textAlign = 'right'; let x = 1176; c.font = `700 24px ${FONT}`; for ( const [ txt, col ] of fl ) { c.fillStyle = col; c.fillText( txt, x, 40 ); x -= c.measureText( txt ).width + 12; } c.textAlign = 'left'; } }
	c.font = `500 20px ${FONT}`; c.fillStyle = '#8d939c';
	c.fillText( Math.round( rpmS / 10 ) * 10 + ' P/MIN', 988, 72 );
	for ( const [ y, v, col ] of [ [ 56, ctl.brake, '#e0442e' ], [ 67, ctl.throttle, '#5fd08a' ] ] ) { c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect( 1104, y, 72, 6 ); c.fillStyle = col; c.fillRect( 1104, y, 72 * Math.max( 0, Math.min( 1, v ) ), 6 ); c.fillStyle = '#8d939c'; }
	if ( vehicle.spec.turbo ) {

		c.fillText( 'TURBO', 988, 102 );
		const bx = 1056, bw = 120;
		c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect( bx, 96, bw, 10 );
		c.fillStyle = vehicle.boost > 0.8 ? '#f4c27a' : '#9aa4b0';
		c.fillRect( bx, 96, bw * Math.max( 0, Math.min( 1, vehicle.boost ) ), 10 );

	}

	// nitro: the tank under the rev segments
	c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect( 424, 112, 400, 8 );
	c.fillStyle = NOS.on > 0 ? '#9fd4ff' : '#3d8bff'; c.fillRect( 424, 112, 400 * NOS.tank, 8 );
	c.textAlign = 'left'; c.font = `600 20px ${FONT}`; c.fillStyle = NOS.on > 0 ? '#9fd4ff' : '#8d939c'; c.fillText( 'NOS', 834, 117 );

}

// lamps on the dial: handbrake, the clutch held, the wheelspin button (traction control let go)
function hudFlags() {

	const f = [];
	if ( ctl.handbrake ) f.push( [ 'P', '#e0442e' ] );
	if ( ctl.clutch || vehicle.clutchPedal ) f.push( [ t( 'SIDUR' ), '#f4c27a' ] );
	if ( ctl.spin ) f.push( [ 'TC OFF', '#f4c27a' ] );
	return f;

}

let tachoT = 0;
function drawTacho() {

	const rpmS = shownRpm();

	// at most 60 times a second (8 Dec 2026): a canvas redrawn whole every frame was the costliest HUD item, and at 120 FPS a
	// needle moving every other frame does not show
	const now = performance.now();
	if ( now - tachoT < 15 ) return;
	tachoT = now;
	if ( S.tacho === 1 ) return drawTachoBar();

	const c = tctx, W = 500, cx = 250, cy = 250, R = 220;
	c.clearRect( 0, 0, W, W );
	c.beginPath(); c.arc( cx, cy, R + 14, 0, Math.PI * 2 );
	c.fillStyle = 'rgba(12,13,15,.8)'; c.fill();
	c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.15)'; c.stroke();
	const max = Math.ceil( ( vehicle.limit + 300 ) / 1000 ) * 1000;
	const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
	const ang = r => a0 + ( a1 - a0 ) * Math.min( 1, r / max );
	// rev arc
	c.lineCap = 'butt';
	c.beginPath(); c.arc( cx, cy, R - 10, a0, a1 ); c.lineWidth = 10; c.strokeStyle = 'rgba(255,255,255,.08)'; c.stroke();
	const hot = rpmS > vehicle.redline - 250;
	c.beginPath(); c.arc( cx, cy, R - 10, a0, ang( rpmS ) ); c.lineWidth = 10; c.strokeStyle = hot ? '#e0442e' : '#eceef1'; c.stroke();
	c.beginPath(); c.arc( cx, cy, R - 26, ang( vehicle.redline ), a1 ); c.lineWidth = 6; c.strokeStyle = '#e0442e'; c.stroke();
	c.fillStyle = '#eceef1'; c.strokeStyle = 'rgba(255,255,255,.7)';
	c.font = `600 30px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
	for ( let r = 0; r <= max; r += 500 ) {

		const a = ang( r ), big = r % 1000 === 0;
		c.lineWidth = big ? 4 : 2;
		c.beginPath();
		c.moveTo( cx + Math.cos( a ) * ( R - ( big ? 52 : 42 ) ), cy + Math.sin( a ) * ( R - ( big ? 52 : 42 ) ) );
		c.lineTo( cx + Math.cos( a ) * ( R - 32 ), cy + Math.sin( a ) * ( R - 32 ) );
		c.stroke();
		if ( big ) { c.fillStyle = r >= vehicle.redline ? '#e0442e' : '#c9cdd3'; c.fillText( r / 1000, cx + Math.cos( a ) * ( R - 78 ), cy + Math.sin( a ) * ( R - 78 ) ); }

	}

	// needle
	const a = ang( rpmS );
	c.strokeStyle = '#e0442e'; c.lineWidth = 5; c.lineCap = 'round';
	c.beginPath(); c.moveTo( cx - Math.cos( a ) * 18, cy - Math.sin( a ) * 18 ); c.lineTo( cx + Math.cos( a ) * ( R - 34 ), cy + Math.sin( a ) * ( R - 34 ) ); c.stroke();
	c.beginPath(); c.arc( cx, cy, 10, 0, Math.PI * 2 ); c.fillStyle = '#e0442e'; c.fill();
	// gear + speed
	const g = vehicle.gear === - 1 ? 'R' : vehicle.gear === 0 ? 'N' : String( vehicle.gear );
	c.fillStyle = hot ? '#e0442e' : '#ffffff';
	c.font = `700 120px ${FONT}`;
	c.fillText( g, cx, cy + 86 );
	c.fillStyle = '#ffffff';
	c.font = `600 54px ${FONT}`;
	c.fillText( Math.round( Math.abs( vehicle.speed ) * 3.6 ), cx, cy + 166 );
	c.font = `500 20px ${FONT}`;
	c.fillStyle = '#8d939c';
	c.fillText( 'KM/H', cx, cy + 200 );
	c.font = `600 22px ${FONT}`;
	c.fillStyle = vehicle.auto ? '#f4c27a' : '#8d939c';
	c.fillText( BOXTAG[ vehicle.box ], cx, cy - 62 );
	if ( vehicle.spec.turbo ) {

		const bw = 120, bx = cx - bw / 2, by = cy - 36;
		c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect( bx, by, bw, 6 );
		c.fillStyle = vehicle.boost > 0.8 ? '#f4c27a' : '#9aa4b0';
		c.fillRect( bx, by, bw * Math.max( 0, Math.min( 1, vehicle.boost ) ), 6 );

	}

	{ const fl = hudFlags(); if ( fl.length ) { c.font = `700 24px ${FONT}`; const ws = fl.map( ( [ txt ] ) => c.measureText( txt ).width ), tw = ws.reduce( ( a, b ) => a + b, 0 ) + 12 * ( fl.length - 1 ); let x = cx - tw / 2; c.textAlign = 'left'; fl.forEach( ( [ txt, col ], i ) => { c.fillStyle = col; c.fillText( txt, x, cy - 94 ); x += ws[ i ] + 12; } ); c.textAlign = 'center'; } }
	// nitro: an arc along the dial's open bottom
	c.lineCap = 'butt'; c.lineWidth = 9;
	const n0 = Math.PI * 0.68, n1 = Math.PI * 0.32;
	c.beginPath(); c.arc( cx, cy, R + 2, n0, n1, true ); c.strokeStyle = 'rgba(255,255,255,0.12)'; c.stroke();
	if ( NOS.tank > 0.005 ) { c.beginPath(); c.arc( cx, cy, R + 2, n0, n0 - ( n0 - n1 ) * NOS.tank, true ); c.strokeStyle = NOS.on > 0 ? '#9fd4ff' : '#3d8bff'; c.stroke(); }
	// pedals: how far the brake (left, red) and the throttle (right, green) are pressed
	for ( const [ x, v, col ] of [ [ cx - 92, ctl.brake, '#e0442e' ], [ cx + 82, ctl.throttle, '#5fd08a' ] ] ) {

		const y0 = cy + 112, hh = 92, k = Math.max( 0, Math.min( 1, v ) );
		c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect( x, y0, 10, hh );
		c.fillStyle = col; c.fillRect( x, y0 + hh * ( 1 - k ), 10, hh * k );

	}

}

// ---------- maps ----------
const mini = new TileMap( $( 'mini' ), { labels: true, rotate: false } );
const big = new TileMap( $( 'bigc' ), { labels: true, rotate: false } );
big.places = PLACES.map( p => { const { E, N } = toLest( p.lat, p.lon ); return { name: p.name, E, N }; } );
big.cursor = true;
big.bound = mini.bound = 1; // in colour: where you can drive and teleport; grey: outside the game
let mapOpen = false;
const game = new Game( { scene, world, roads, vehicle, store, audio, mini, big, xp,
	makeGhost: ( id, paint ) => makeGhostCar( id, paint ),
	paintOf: id => S.colors[ id ] || 0,
	fetchRival: ( id, who ) => account.ghost( id, who ),
	toast: t => toast( t ),
	goTo: ( x, z, yaw, exact ) => { keepYaw = yaw === undefined ? null : yaw; spawnAt( new THREE.Vector3( x, 0, z ), exact ); },
		onMap: () => { miniFW = 0; },
	onRun: () => hub && hub.runReset(),
	onFinish: o => { const daily = career && career.daily && o.kind === 'sprint'; setTimeout( () => openResults( { ...o, car: vehicle.spec.id, again: () => daily ? career.startDaily() : o.kind === 'drift' ? game.startDrift( o.idx ) : game.startSprint( o.idx ) } ), 1500 ); },
	onTime: ( id, secs, car, data ) => { track( 'finish', id, car, secs, presetOf( S.aid ) === 'pro' ? 1 : 0 ); account.submit( id, secs, car, presetOf( S.aid ), undefined, data, S.colors[ car ] || 0 ); if ( career ) { career.onTime( id, secs ); if ( ! account.user ) career.askAccount( 'time' ); } },
	onFound: ( kind, i ) => { if ( kind === 'view' ) account.found( [ i ], [] ); else if ( kind === 'fuel' ) { account.found( [], [], [ i ] ); const st = STATIONS.find( q => q.k === i ); track( 'fuel', st ? st.chain : '', '', game.found.fuel.size ); } else { account.found( [], [ i ] ); badgeClaimed(); } },
	onScore: ( board, v, car ) => { if ( ! /^(speed|drift)$/.test( board ) ) track( 'record', board, car, v ); account.score( board, v, car, presetOf( S.aid ) ); },
	el: { mode: $( 'mode' ), pop: $( 'pop' ), count: $( 'count' ), card: $( 'card' ), flash: $( 'flash' ) } } );
gameRef = game;
game.skijump = skijump;
game.stunt = stuntpark;
hub = initHub( { $, game, xp, account, store, specOf, tokensFound, tokensAll, pathThumb, fmtTime, boardInfo, peekCar, openEvent, showView: ( v, o ) => showView( v, { ...o, push: true } ),
	leaders: () => leadersNow(), districts: () => districtBadges(), carId: () => S.car,
	setupLine: () => [ 'height', 'susp', 'exhaust' ].map( k => { const o = OPTS[ k ]; return o ? `${t( o.label )}: ${t( o.names[ o.values.indexOf( o.get() ) ] ?? '' )}` : ''; } ).filter( Boolean ).join( ' · ' ),
	career: () => career, startDaily: () => { if ( ! career.dailyOf() || career.dailyOf().left <= 0 ) return; startGame(); career.startDaily(); } } );

// ---------- the career (src/career.js): districts, the next goal, onboarding, food, courier, street records, daily drive ----------
kindCSS();
const beaconLabels = new BeaconLabels( $( 'hud' ) || document.body );
const career = new Career( { store, game, xp, account, vehicle, worldToEN, toLest, $, track, toast, isTouch, padSeen: () => padSeen, carOpen, specOf,
	selectCar: id => selectCar( id ), carId: () => S.car, fmtTime, hudSlot: () => hudSlot(),
	openAccount: () => { if ( ! paused && started && ! inMenu ) setPaused( true ); showView( 'settings', { tab: 'acct', push: true } ); },
	googleStart: () => account.googleStart(), googleOn: () => acGoogle,
	kmh: () => Math.abs( vehicle.speed ) * 3.6, busy: () => !! ( spawning || paused || mapOpen || photo || inMenu ),
	submit: ( id, secs ) => account.submit( id, secs, S.car, presetOf( S.aid ), id.startsWith( 'st.' ) ? career.streetName( id ) : undefined ),
	onFound: ( kind, k ) => account.found( [], [], [], { [ kind ]: [ k ] } ),
	score: ( board, v ) => account.score( board, v, S.car, presetOf( S.aid ) ) } );
xp.mult = () => career.mult();

// ---------- XP: the bar under the level chip, the +XP lines, the level-up banner, the sync with the account ----------
// The ghost car: a see-through copy of a car model, one per car id
const ghostCars = new Map();
// ---------- challenges: ?ghost=<board>~<player> opens the event with that player's ghost picked ----------
function shareDare( board, title, secs ) {

	const url = location.origin + '/?ghost=' + encodeURIComponent( board + '~' + account.user );
	const text = t( 'Proovi mu aega' ) + ': ' + title + ' · ' + fmtTime( secs );
	track( 'dare', board );
	if ( navigator.share && isTouch ) { navigator.share( { title: 'Tallinn Racing', text, url } ).catch( () => {} ); return; }
	( navigator.clipboard ? navigator.clipboard.writeText( text + '  ' + url ) : Promise.reject() ).then( () => toast( t( 'Väljakutse link on kopeeritud' ) ), () => toast( url ) );

}

// boards whose runs keep a ghost (circuits, their reverse laps, sprints): the board's own event with that player's ghost
function ghostBoard( board ) {

	const d = game.data; if ( ! d ) return null;
	const base = board.replace( /\.r$/, '' );
	const ti = d.tracks.findIndex( T => T.id === base ), si = d.sprints.findIndex( ( s, i ) => ( s.id || 'sprint.' + i ) === board );
	return ti >= 0 ? [ 'circuit', ti ] : si >= 0 ? [ 'sprint', si ] : null;

}
function raceGhostOn( board, u ) { const e = ghostBoard( board ); if ( ! e ) return; game.pickGhostOf( board, u ); openEvent( e[ 0 ], e[ 1 ] ); toast( t( 'Kummitus' ) + ': ' + u ); }
let lbAid = 'all';

function openDare() {

	const q = new URLSearchParams( location.search ).get( 'ghost' ), d = game.data;
	if ( ! q || ! d ) return;
	history.replaceState( null, '', location.pathname );
	const k = q.lastIndexOf( '~' ), board = q.slice( 0, k ), u = q.slice( k + 1 );
	if ( k < 1 || ! u || u.length > 20 || board.length > 40 ) return;
	const base = board.replace( /\.r$/, '' );
	const ti = d.tracks.findIndex( T => T.id === base ), si = d.sprints.findIndex( ( s, i ) => ( s.id || 'sprint.' + i ) === board );
	if ( ti < 0 && si < 0 ) return;
	game.pickGhostOf( board, u );
	track( 'dare-open', board );
	openEvent( ti >= 0 ? 'circuit' : 'sprint', ti >= 0 ? ti : si );
	toast( t( 'Väljakutse' ) + ': ' + u );

}

// paint: a colour index or an own hex (the colour the time was driven in); the body panels take it, the rest stays ghost blue
function makeGhostCar( id, paint ) {

	const key = id + '|' + ( paint === undefined || paint === null ? '' : paint );
	if ( ghostCars.has( key ) ) return ghostCars.get( key );
	if ( ! specOf( id ) ) return null;
	// not loaded yet: the box stands in, the car takes over when its model is in
	if ( ! hasCarModel( id ) ) { carModel( id ).then( ok => { if ( ok && game.ghostCarId === key ) { game.ghostCarId = null; game.ghostAs( id, paint ); } } ); return null; }
	const c = buildCar( id, 0 ), root = c.root;
	// which materials are the paint: give them a colour nothing else has and look
	let tint = null;
	if ( paint !== undefined && paint !== null && ! carFixed( id ) ) {

		c.setHex( '#ff00fe' );
		tint = new THREE.Color( typeof paint === 'string' ? paint : c.colors[ paint % c.colors.length ] ).lerp( new THREE.Color( 0xffffff ), 0.2 );

	}

	const mats = new Map(), isPaint = m => tint && m.color && m.color.getHexString() === 'ff00fe';
	root.traverse( o => {

		if ( ! o.isMesh ) return;
		o.castShadow = o.receiveShadow = false; o.renderOrder = 9; o.userData.sh = 1;
		const ghostOf = m => { if ( ! mats.has( m ) ) mats.set( m, isPaint( m ) ? new THREE.MeshBasicMaterial( { color: tint, transparent: true, opacity: 0.46, depthWrite: false } ) : new THREE.MeshBasicMaterial( { color: 0xbfe3ff, transparent: true, opacity: 0.36, depthWrite: false } ) ); return mats.get( m ); };
		o.material = Array.isArray( o.material ) ? o.material.map( ghostOf ) : ghostOf( o.material );

	} );
	ghostCars.set( key, root );
	return root;

}

const xpFloats = [];
let xpChipT = 0, xpLvT = 0;
let ulWait = 0; // the car notice waits until the badge bar or the level-up has had its turn
function xpChanged() {

	const f = levelFrac( xp.total );
	for ( const [ lv, bar, tot ] of [ [ 'xp-lv', 'xp-fill', 'xp-tot' ], [ 'ux-lv', 'ux-fill', null ] ] ) {

		$( lv ).textContent = xp.level; $( bar ).style.width = ( f * 100 ).toFixed( 1 ) + '%';
		if ( tot ) $( tot ).textContent = xp.level >= MAX_LEVEL ? xp.total.toLocaleString( 'et-EE' ) + ' XP' : `${( xp.total - xpFor( xp.level ) ).toLocaleString( 'et-EE' )} / ${( xpFor( xp.level + 1 ) - xpFor( xp.level ) ).toLocaleString( 'et-EE' )} XP`;

	}

	paintPlayer();

}

// a gain: "+150 XP · Ring läbitud" above the chip (the kilometre ticks only move the bar)
function xpGain( n, label ) {

	const chip = $( 'xpchip' );
	chip.classList.add( 'on' ); clearTimeout( xpChipT ); xpChipT = setTimeout( () => chip.classList.remove( 'on' ), 3500 );
	if ( ! label ) return;
	const box = $( 'xpfeed' ), e = document.createElement( 'div' );
	e.innerHTML = '<b></b><span></span>'; e.firstChild.textContent = '+' + n + ' XP'; e.lastChild.textContent = t( label );
	box.prepend( e ); xpFloats.push( e );
	while ( box.children.length > 4 ) box.lastChild.remove();
	setTimeout( () => { e.classList.add( 'out' ); setTimeout( () => e.remove(), 600 ); }, 2600 );

}

function xpLevelUp( L ) {

	track( 'level', String( L ) );
	const el = $( 'lvlup' ), ttl = titleAt( L ), car = XP_UNLOCKS.find( u => u.lv === L && specOf( u.id ) );
	$( 'lu-n' ).textContent = L;
	$( 'lu-sub' ).textContent = [ ttl ? t( 'Uus tiitel' ) + ': ' + t( ttl ) : '', car ? t( 'Uus auto' ) + ': ' + specOf( car.id ).name : '' ].filter( Boolean ).join( ' · ' ) || t( titleOf( L ) );
	el.classList.toggle( 'mini', !! game.run ); el.style.top = game.run ? hudSlot() + 'px' : '';
	el.classList.add( 'on' ); clearTimeout( xpLvT ); xpLvT = setTimeout( () => el.classList.remove( 'on' ), 4200 );
	ulWait = performance.now() + 4500;
	audio.bov && audio.bov( 1 );
	checkUnlocks(); refreshUI();

}

// what this device earned goes up every two minutes and when the tab is hidden; the answer is every device's total
let xpBusy = false;
async function xpSync() {

	if ( ! account.user || xpBusy ) return;
	await resetReady;
	xpBusy = true;
	try { const n = xp.pending(), r = await account.xp( n ); if ( r && Number.isFinite( r.total ) ) xp.synced( r.total, r.added ); } finally { xpBusy = false; }

}

setInterval( xpSync, 120000 );
addEventListener( 'visibilitychange', () => { if ( document.visibilityState === 'hidden' ) { xpSync(); rumbleStop(); } } );
xpChanged();

// ---------- Tallinn badges: the bar after a claim, the unlock card, hints on the minimap and the big map ----------
let tbT = 0;
const shownUnlocks = new Set( store.get( 'unlocksShown', [] ) );
const pendingUnlocks = [];
function badgeBar() {

	const n = tokensFound(), all = tokensAll(), el = $( 'tlnbar' );
	$( 'tb-n' ).textContent = `${n} / ${all}`;
	$( 'tb-fill' ).style.width = Math.min( 100, n / all * 100 ) + '%';
	for ( const sp of el.querySelectorAll( '.trk span' ) ) {

		const need = needFor( sp.dataset.c, all ), got = n >= need;
		sp.style.left = need / all * 100 + '%';
		if ( got && ! sp.classList.contains( 'got' ) && n === need ) { sp.classList.add( 'pop' ); setTimeout( () => sp.classList.remove( 'pop' ), 900 ); }
		sp.classList.toggle( 'got', got );

	}

	const nx = nextUnlock( n, all );
	$( 'tb-next' ).textContent = nx ? t( '%car: veel %n märki' ).replace( '%car', specOf( nx.id ).name ).replace( '%n', needFor( nx.id, all ) - n ) : t( 'Kõik autod on avatud!' );
	el.style.top = game.run ? hudSlot() + 'px' : '';
	el.classList.add( 'on' ); clearTimeout( tbT ); tbT = setTimeout( () => el.classList.remove( 'on' ), 4000 );
	ulWait = performance.now() + 4300;

}

// a badge was just driven through: the bar grows from the old count to the new one
function badgeClaimed() {

	const f = $( 'tb-fill' ), n = tokensFound(), all = tokensAll();
	f.style.transition = 'none'; f.style.width = Math.max( 0, ( n - 1 ) / all * 100 ) + '%'; void f.offsetWidth; f.style.transition = '';
	badgeBar();
	checkUnlocks();
	refreshUI();

}

// every car the badge count has opened gets its card once (also for badges found earlier or on another device)
function checkUnlocks() {

	for ( const u of [ ...UNLOCKS, ...XP_UNLOCKS, ...[ ...SECRET_CARS ].map( id => ( { id } ) ) ] ) if ( specOf( u.id ) && carOpen( u.id ) && ! shownUnlocks.has( u.id ) ) { shownUnlocks.add( u.id ); pendingUnlocks.push( u.id ); track( 'unlock', u.id, String( u.lv ? xp.level : tokensFound() ) ); }
	store.set( 'unlocksShown', [ ...shownUnlocks ] );

}

// A newly opened car is told by a small notice at the top of the screen, never by a card over the road and never by a pause:
// the drive goes on. In free roam the notice carries the action ("Proovi kohe": D-pad down, Enter, a tap) for 8 s. In a race
// (game.run) it only tells, once, for 5 s: swapping the car there would spoil the run. The offer comes when the race is over.
let ulId = null, ulT = 0, ulAct = false;
const ulTold = new Set();
const DPAD_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10 15h4v6h-4z" fill="currentColor"/></svg>';
// the free row at the top: under the race timer when it shows, else at the top edge (clear of the street plate and the minimap)
function hudSlot() {

	const r = $( 'mode' ).getBoundingClientRect(), under = r.height ? Math.round( r.bottom + 8 ) : 0;
	if ( isTouch && innerHeight > innerWidth ) return Math.max( 162, under ); // a phone held upright: below the minimap
	return under || ( isTouch || innerWidth < 1300 ? 54 : 12 );

}

function showUnlock( id, act ) {

	const el = $( 'unlock' ), key = $( 'ul-key' );
	ulId = id; ulAct = act; ulT = act ? 8 : 5;
	$( 'ul-img' ).src = `/cars/${id}.webp`;
	$( 'ul-name' ).textContent = specOf( id ).name;
	key.classList.toggle( 'pad', padSeen );
	if ( padSeen ) key.innerHTML = DPAD_DOWN; else key.textContent = isTouch ? '' : 'Enter';
	el.style.top = hudSlot() + 'px';
	el.style.setProperty( '--ul-t', ulT + 's' );
	el.classList.toggle( 'act', act ); el.classList.toggle( 'xp', !! levelFor( id ) );
	el.classList.remove( 'on' ); void el.offsetWidth; el.classList.add( 'on' );
	document.body.classList.add( 'ul-on' );
	audio.bov && audio.bov( 1 );
	if ( act ) setTimeout( () => career.askAccount( 'car' ), 8500 ); // after the notice: a new car is a moment to save progress

}

function closeUnlock() { ulId = null; ulAct = false; $( 'unlock' ).classList.remove( 'on' ); document.body.classList.remove( 'ul-on' ); }
// "Try it now": the new car takes over right where you are, the drive goes on. Never in a race
function tryUnlock() { const id = ulId; if ( ! ulAct || game.run ) return; closeUnlock(); if ( id && carOpen( id ) ) { selectCar( id ); toast( specOf( id ).name ); } }
$( 'ul-try' ).onclick = tryUnlock;
addEventListener( 'keydown', e => { if ( ulId && ulAct && e.code === 'Enter' && ! inMenu && ! paused ) { e.preventDefault(); e.stopImmediatePropagation(); tryUnlock(); } else if ( e.code === 'Enter' && ! inMenu && ! paused && ! photo && career.hasOffer() ) { e.preventDefault(); e.stopImmediatePropagation(); career.act(); } }, true );
function updateBadges( dt ) {

	if ( ulId ) {

		ulT -= dt;
		// the row keeps to its place under whatever stands at the top now (8 Dec 2026: on an upright phone a street record
		// panel that opened after the notice lay half under it)
		const top = hudSlot() + 'px', el = $( 'unlock' ); if ( el.style.top !== top ) el.style.top = top;
		if ( ulT <= 0 || inMenu || paused || mapOpen || ( ulAct && game.run ) ) closeUnlock();
		return;

	}
	if ( ! pendingUnlocks.length || ! started || inMenu || paused || spawning || mapOpen || game.cine || performance.now() < ulWait ) return;
	if ( game.run ) { const id = pendingUnlocks.find( i => ! ulTold.has( i ) ); if ( id ) { ulTold.add( id ); showUnlock( id, false ); } }
	else showUnlock( pendingUnlocks.shift(), true );

}

checkUnlocks();

// badges still to find within r metres of a point (L-EST), for the minimap
function nearBadges( E, N, r ) {

	const d = game.data, out = [];
	if ( ! d || ! d.tokens ) return out;
	d.tokens.forEach( ( q, i ) => { if ( game.found.tokens.has( i ) ) return; const p = worldToEN( q[ 0 ], q[ 1 ] ); if ( Math.hypot( p.E - E, p.N - N ) < r ) out.push( p ); } );
	return out;

}

// fuel stations within r metres of a point (L-EST), for the minimap and the big map: { E, N, done }
function fuelMarks( E, N, r ) {

	const out = [];
	for ( const q of STATIONS ) { const p = worldToEN( q.x, q.z ); if ( Math.hypot( p.E - E, p.N - N ) < r ) out.push( { E: p.E, N: p.N, done: game.found.fuel.has( q.k ) } ); }
	return out;

}

// the fuel gauge: how full, and when the tank is low the way to the nearest station (distance, an arrow turned towards it)
setInterval( () => {

	const chip = $( 'fuelchip' ), low = game.tank <= 0.15;
	$( 'fuel-fill' ).style.width = ( game.tank * 100 ).toFixed( 1 ) + '%';
	chip.classList.toggle( 'low', low );
	if ( ! low ) return;
	const n = nearestStation( vehicle.pos.x, vehicle.pos.z );
	if ( ! n.s ) return;
	$( 'fuel-tip' ).textContent = n.d < 1000 ? Math.round( n.d / 10 ) * 10 + ' m' : ( n.d / 1000 ).toFixed( 1 ).replace( '.', ',' ) + ' km';
	// forward is ( sin yaw, cos yaw ), +x is the car's left: a station to the left turns the arrow anticlockwise
	const rel = Math.atan2( n.s.x - vehicle.pos.x, n.s.z - vehicle.pos.z ) - vehicle.yaw;
	$( 'fuel-arrow' ).style.transform = `rotate(${( - rel * 180 / Math.PI ).toFixed( 0 )}deg)`;

}, 300 );

// the full-tank boost on the XP chip: what is left of it, once a second
setInterval( () => {

	const left = xp.boostLeft(), chip = $( 'xpchip' );
	chip.classList.toggle( 'boost', left > 0 );
	if ( left > 0 ) $( 'xp-boost' ).textContent = `+25 % ${Math.floor( left / 60 )}:${String( Math.floor( left % 60 ) ).padStart( 2, '0' )}`;

}, 1000 );

// badges still to find in each district, for the big map
const DIST_EN = DISTRICTS.map( q => ( { name: q.name, ...toLest( q.lat, q.lon ) } ) );
function districtBadges() {

	const d = game.data;
	if ( ! d || ! d.tokens ) return [];
	const c = DIST_EN.map( q => ( { name: q.name, E: q.E, N: q.N, left: 0, all: 0 } ) );
	d.tokens.forEach( ( q, i ) => {

		const p = worldToEN( q[ 0 ], q[ 1 ] );
		let best = c[ 0 ], bd = Infinity;
		for ( const x of c ) { const dd = Math.hypot( x.E - p.E, x.N - p.N ); if ( dd < bd ) { bd = dd; best = x; } }
		best.all ++; if ( ! game.found.tokens.has( i ) ) best.left ++;

	} );
	return c.filter( x => x.all );

}

// The minimap is drawn north-up onto an oversized canvas only when the car has moved far enough or new tiles
// arrived; every frame just shifts and rotates that canvas with a CSS transform (compositor only, no repaint).
const miniCar = $( 'minicar' );
let miniE = 0, miniN = 0, miniGen = - 1, miniDrawT = 0, miniFW = 0;
let miniN_el = null, miniG_el = null, miniGoalKey = '';
// event starts and viewpoints for the maps, in their kind's colours (src/kinds.js); the big map names them when zoomed in
const KIND_OF = { step: 'view', courier: 'courier' };
function mapEvents( x, z, R, named = false ) {

	const B = game.beacons, out = [];
	if ( ! B ) return out;
	for ( const e of [ ...B.views, ...B.events ] ) {

		if ( Math.abs( e.x - x ) > R || Math.abs( e.z - z ) > R ) continue;
		const p = worldToEN( e.x, e.z ), done = e.kind === 'view' && e.done;
		out.push( { E: p.E, N: p.N, kind: e.kind, col: kindCol( e.kind, done ), r: e.kind === 'view' ? 6 : 7, label: named ? e.name : null } );

	}

	return out;

}

function renderMinimap( dt ) {

	const { E, N } = worldToEN( vehicle.pos.x, vehicle.pos.z );
	miniDrawT -= dt;
	const dx = ( E - miniE ) / mini.mpp, dy = ( miniN - N ) / mini.mpp;
	const goalKey = career.goal ? Math.round( career.goal.x ) + ',' + Math.round( career.goal.z ) : '';
	if ( Math.hypot( dx, dy ) > miniFW * 0.12 || ( miniDrawT <= 0 && ( miniGen !== tileGen() || goalKey !== miniGoalKey ) ) || miniFW === 0 ) {

		miniGoalKey = goalKey;

		miniFW = $( 'mapframe' ).offsetWidth;
		mini.mpp = 340 / Math.max( 60, Math.min( 200, miniFW ) ); // up to 200 px the frame shows the same streets; a bigger frame shows more of them
		mini.E = miniE = E; mini.N = miniN = N;
		miniGen = tileGen();
		mini.tokens = nearBadges( E, N, 300 );
		mini.fuel = fuelMarks( E, N, 420 );
		mini.food = career.food.filter( f => Math.abs( f.x - vehicle.pos.x ) < 420 && Math.abs( f.z - vehicle.pos.z ) < 420 ).map( f => { const p = worldToEN( f.x, f.z ); return { E: p.E, N: p.N, done: career.found.food.has( f.k ) }; } );
		const G = career.goal; mini.goal = G ? { ...worldToEN( G.x, G.z ), col: kindCol( KIND_OF[ G.kind ] || G.kind ) } : null;
		mini.events = mapEvents( vehicle.pos.x, vehicle.pos.z, 650 );
		mini.draw();
		miniDrawT = 0.25;

	}

	const ox = ( E - miniE ) / mini.mpp, oy = ( miniN - N ) / mini.mpp;
	const h = Math.PI - ( camYaw + orbit.yaw );
	mini.canvas.style.transform = `rotate(${ ( - h ).toFixed( 4 )}rad) translate(${ ( - ox ).toFixed( 2 )}px,${ ( - oy ).toFixed( 2 )}px)`;
	miniCar.style.transform = `rotate(${ ( Math.PI - vehicle.yaw - h ).toFixed( 4 )}rad)`;
	// compass: an N that rides the edge of the frame on the side where north is
	if ( ! miniN_el ) { miniN_el = document.createElement( 'div' ); miniN_el.textContent = 'N'; miniN_el.style.cssText = 'position:absolute;left:50%;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(13,16,22,.82);border:1px solid rgba(255,255,255,.35);color:#ff5a48;font:700 12px/17px "Barlow Condensed",sans-serif;text-align:center;pointer-events:none;will-change:transform'; $( 'mapframe' ).appendChild( miniN_el ); }
	{ const nx = - Math.sin( h ), ny = - Math.cos( h ), R = miniFW / 2 - 12, k = R / Math.max( Math.abs( nx ), Math.abs( ny ), 1e-3 ); miniN_el.style.transform = `translate(${ ( nx * k ).toFixed( 1 )}px,${ ( ny * k ).toFixed( 1 )}px)`; }
	// mission arrow (career.js missionTarget): a pulsing yellow arrow on the edge of the minimap pointing at the target, or a
	// marker on the target itself once it is on the map
	if ( ! miniG_el ) { miniG_el = document.createElement( 'div' ); miniG_el.id = 'mm-goal'; miniG_el.innerHTML = '<svg viewBox="0 0 34 34"><path d="M17 2 L30.5 16 L21.5 16 L21.5 31 L12.5 31 L12.5 16 L3.5 16 Z" fill="#ffd400" stroke="#111" stroke-width="2.5" stroke-linejoin="round"/></svg><em></em>'; $( 'mapframe' ).appendChild( miniG_el ); }
	const MT = started && ! inMenu ? career.missionTarget() : null;
	miniG_el.classList.toggle( 'on', !! MT );
	if ( MT && miniG_el.dataset.k !== MT.kind ) { miniG_el.dataset.k = MT.kind; const c = kindCol( KIND_OF[ MT.kind ] || MT.kind ); miniG_el.querySelector( 'path' ).setAttribute( 'fill', c ); miniG_el.lastChild.style.color = c; }
	if ( MT ) {

		const T = worldToEN( MT.x, MT.z ), a = - h, dx = ( T.E - E ) / mini.mpp, dy = ( N - T.N ) / mini.mpp;
		const x = dx * Math.cos( a ) - dy * Math.sin( a ), y = dx * Math.sin( a ) + dy * Math.cos( a );
		const R = miniFW / 2 - 18, m = Math.max( Math.abs( x ), Math.abs( y ) ), k = m > R ? R / m : 1;
		const rot = Math.atan2( x, - y ) * 180 / Math.PI, d = Math.hypot( MT.x - vehicle.pos.x, MT.z - vehicle.pos.z );
		miniG_el.style.transform = `translate(${ ( x * k ).toFixed( 1 )}px,${ ( y * k - ( k < 1 ? 0 : 16 ) ).toFixed( 1 )}px)`; // on the map: the arrow stands over the target, tip down
		miniG_el.firstChild.style.rotate = ( k < 1 ? rot : 180 ) + 'deg';
		miniG_el.lastChild.textContent = d < 1000 ? Math.round( d / 10 ) * 10 + ' m' : ( d / 1000 ).toFixed( 1 ).replace( '.', ',' ) + ' km';

	}

}

function openMap() {

	nitroOff();
	if ( ! started || inMenu || spawning || paused ) return;
	mapOpen = true;
	rumbleStop();
	keys.clear();
	if ( document.pointerLockElement ) document.exitPointerLock();
	$( 'bigmap' ).style.display = 'block';
	big.resize(); // the pad pans before the first draw: without a size that pan turned the centre into NaN (a blank map on the first open)
	const { E, N } = worldToEN( vehicle.pos.x, vehicle.pos.z );
	big.E = E; big.N = N; big.mpp = 2.2;
	big.car = { E, N, yaw: vehicle.yaw };
	big.districts = career.districts();
	big.food = career.food.map( f => { const p = worldToEN( f.x, f.z ); return { E: p.E, N: p.N, done: career.found.food.has( f.k ) }; } );
	big.fuel = fuelMarks( E, N, 1e9 );
	big.events = mapEvents( 0, 0, 1e9, true );
	clearTimeout( mapNoteT ); delete $( 'bm-tip' ).dataset.was; $( 'bm-tip' ).classList.remove( 'warn' );
	$( 'bigmap' ).querySelector( '.title small' ).textContent = t( isTouch ? 'Puuduta kohta, kuhu tahad sõita' : 'Kliki kohta, kuhu tahad sõita' );
	$( 'bm-tip' ).innerHTML = t( isTouch ? 'Lohista · näpista suumiks · <b>puuduta kohta</b> = teleport' : padSeen ? 'Kang liigutab · RT/LT suumib · <b>A</b> = teleport · <b>B</b> sulgeb' : 'Lohista · rullik suumib · <b>kliki</b> = teleport · <b>M</b> sulgeb' );

}

function closeMap() {

	mapOpen = false;
	keys.clear();
	$( 'bigmap' ).style.display = 'none';
	last = performance.now();

}

let mapNoteT = 0;
function mapNote( html ) { const el = $( 'bm-tip' ), was = el.dataset.was || el.innerHTML; el.dataset.was = was; el.innerHTML = html; el.classList.add( 'warn' ); clearTimeout( mapNoteT ); mapNoteT = setTimeout( () => { el.innerHTML = el.dataset.was; delete el.dataset.was; el.classList.remove( 'warn' ); }, 1800 ); }

function teleport( E, N ) {

	let { x, z } = enToWorld( E, N );
	const a = areaAt( x, z );
	// the grey part of the map is outside the game: no teleport there (it used to drop you at the border)
	if ( ! a.inside ) { mapNote( t( 'See koht on mängualast väljas. Vali koht kaardi värvilisel osal.' ) ); return; }
	if ( a.d < 60 ) { x += a.nx * ( 60 - a.d ); z += a.nz * ( 60 - a.d ); }
	closeMap();
	keepYaw = null;
	// a drift session does not travel: it used to run on at the new place, count 20 s "out of the area" and then stop the
	// game there with its results screen, in the middle of whatever the player was doing by then
	if ( game.run && game.run.type === 'drift' ) game.stop();
	spawnAt( new THREE.Vector3( x, 0, z ) );
	toast( t( 'Teleport' ) );

}

{

	// big map: drag to pan, wheel / pinch to zoom, click or tap to teleport
	const c = $( 'bigc' ), pts = new Map();
	let moved = 0, pinch = 0;
	c.addEventListener( 'pointerdown', e => { try { c.setPointerCapture( e.pointerId ); } catch { /* synthetic */ } pts.set( e.pointerId, [ e.clientX, e.clientY ] ); moved = pts.size > 1 ? 99 : 0; pinch = 0; } );
	c.addEventListener( 'pointermove', e => {

		const p = pts.get( e.pointerId );
		if ( ! p ) return;
		const dx = e.clientX - p[ 0 ], dy = e.clientY - p[ 1 ];
		if ( pts.size === 1 ) { big.pan( dx, dy ); moved += Math.abs( dx ) + Math.abs( dy ); }
		else {

			const [ a, b ] = [ ...pts.values() ];
			const d0 = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
			p[ 0 ] = e.clientX; p[ 1 ] = e.clientY;
			const d1 = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
			if ( d0 > 10 && d1 > 10 ) { const r = c.getBoundingClientRect(); big.zoomAt( d0 / d1, ( a[ 0 ] + b[ 0 ] ) / 2 - r.left, ( a[ 1 ] + b[ 1 ] ) / 2 - r.top ); }
			pinch = 1;
			return;

		}

		p[ 0 ] = e.clientX; p[ 1 ] = e.clientY;

	} );
	const up = e => {

		const had = pts.delete( e.pointerId );
		if ( had && e.type === 'pointerup' && moved < 8 && ! pinch && pts.size === 0 ) {

			const r = c.getBoundingClientRect(), p = big.toEN( e.clientX - r.left, e.clientY - r.top );
			teleport( p.E, p.N );

		}

	};
	c.addEventListener( 'pointerup', up );
	c.addEventListener( 'pointercancel', up );
	c.addEventListener( 'wheel', e => { e.preventDefault(); const r = c.getBoundingClientRect(); big.zoomAt( Math.exp( e.deltaY * 0.0015 ), e.clientX - r.left, e.clientY - r.top ); }, { passive: false } );
	$( 'bm-in' ).onclick = () => big.zoomAt( 0.6 );
	$( 'bm-out' ).onclick = () => big.zoomAt( 1 / 0.6 );
	$( 'bm-x' ).onclick = () => closeMap();
	$( 'bm-car' ).onclick = () => { const p = worldToEN( vehicle.pos.x, vehicle.pos.z ); big.E = p.E; big.N = p.N; };

}

function updateBigMap( dt ) {

	const k = c => keys.has( c );
	const px = ( k( 'ArrowLeft' ) || k( 'KeyA' ) ? 1 : 0 ) - ( k( 'ArrowRight' ) || k( 'KeyD' ) ? 1 : 0 );
	const py = ( k( 'ArrowUp' ) || k( 'KeyW' ) ? 1 : 0 ) - ( k( 'ArrowDown' ) || k( 'KeyS' ) ? 1 : 0 );
	if ( px || py ) big.pan( px * 600 * dt, py * 600 * dt );
	big.draw();

}

// ---------- HUD widgets: the rev counter and the minimap can be dragged anywhere, the minimap resized ----------
// A widget keeps its place as the fraction of the screen its centre sits at, so it survives a resized window.
// Untouched widgets stay where the stylesheet puts them. Double click puts a widget back.
const layout = store.get( 'hud', {} );
const widgets = [];
function placeWidgets() {

	for ( const w of widgets ) {

		const L = layout[ w.key() ], el = w.el;
		if ( ! L || isTouch ) { el.style.left = el.style.top = el.style.right = el.style.bottom = el.style.transform = ''; if ( w.size || w.box ) el.style.width = el.style.height = ''; continue; }
		if ( w.box && L.s ) { const B = w.box(); el.style.width = fitTo( L.s, B.w, innerWidth - 8 ) + 'px'; el.style.height = B.h ? fitTo( L.h || L.s, B.h, innerHeight - 8 ) + 'px' : ''; }
		if ( w.size && L.s ) { const lim = w.size(), k = w.ratio(), sz = Math.max( lim[ 0 ], Math.min( lim[ 1 ], innerWidth - 8, ( innerHeight - 8 ) * k, L.s ) ); el.style.width = sz + 'px'; el.style.height = sz / k + 'px'; }
		const bw = el.offsetWidth, bh = el.offsetHeight;
		const x = Math.max( 4, Math.min( innerWidth - bw - 4, L.x * innerWidth - bw / 2 ) ), y = Math.max( 4, Math.min( innerHeight - bh - 4, L.y * innerHeight - bh / 2 ) );
		el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.right = el.style.bottom = 'auto'; el.style.transform = 'none';

	}

	miniFW = 0;

}

// size: [ min, max ] width (or a function giving it), ratio: width / height (1 = square).
// box: () => { w: [ min, max ], h: [ min, max ] | null } instead of size = width and height are free (h null: the stylesheet's height).
const fitTo = ( v, lim, room ) => Math.max( lim[ 0 ], Math.min( lim[ 1 ], room, v ) );
function widget( el, key, { size = null, grip = null, click = null, ratio = () => 1, box = null } = {} ) {

	const lim = typeof size === 'function' ? size : () => size;
	const w = { el, key, size: size && lim, ratio, box };
	widgets.push( w );
	let mode = null, sx = 0, sy = 0, ox = 0, oy = 0, os = 0, oh = 0, moved = 0;
	const keep = () => { const r = el.getBoundingClientRect(); layout[ key() ] = { x: ( r.left + r.width / 2 ) / innerWidth, y: ( r.top + r.height / 2 ) / innerHeight, s: size || box ? r.width : 0, h: box ? r.height : 0 }; };
	el.addEventListener( 'pointerdown', e => {

		if ( e.button !== 0 ) return;
		if ( e.target.closest( 'button, input, [data-free]' ) ) { e.stopPropagation(); return; } // its own controls work as usual
		e.stopPropagation(); e.preventDefault();
		if ( e.pointerType === 'touch' || isTouch ) { if ( click ) click(); return; } // phones: fixed layout, a tap is a tap
		const r = el.getBoundingClientRect();
		mode = grip && e.target === grip ? 'size' : 'move';
		sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; os = r.width; oh = r.height; moved = 0;
		try { el.setPointerCapture( e.pointerId ); } catch { /* synthetic */ }
		el.classList.add( 'drag' );

	} );
	el.addEventListener( 'pointermove', e => {

		if ( ! mode ) return;
		const dx = e.clientX - sx, dy = e.clientY - sy;
		moved = Math.max( moved, Math.abs( dx ) + Math.abs( dy ) );
		if ( moved < 5 ) return;
		if ( mode === 'size' && box ) {

			const B = box();
			el.style.width = fitTo( os + dx, B.w, innerWidth - ox - 4 ) + 'px';
			el.style.height = B.h ? fitTo( oh + dy, B.h, innerHeight - oy - 4 ) + 'px' : '';
			el.style.left = ox + 'px'; el.style.top = oy + 'px';

		} else if ( mode === 'size' ) {

			// the corner follows the mouse, the opposite corner stays put
			const k = ratio(), sz = Math.max( lim()[ 0 ], Math.min( lim()[ 1 ], innerWidth - ox - 4, ( innerHeight - oy - 4 ) * k, os + Math.max( dx, dy * k ) ) );
			el.style.width = sz + 'px'; el.style.height = sz / k + 'px';
			el.style.left = ox + 'px'; el.style.top = oy + 'px';
			miniFW = 0;

		} else {

			el.style.left = Math.max( 4, Math.min( innerWidth - el.offsetWidth - 4, ox + dx ) ) + 'px';
			el.style.top = Math.max( 4, Math.min( innerHeight - el.offsetHeight - 4, oy + dy ) ) + 'px';

		}

		el.style.right = el.style.bottom = 'auto'; el.style.transform = 'none';

	} );
	const end = e => {

		if ( ! mode ) return;
		const was = mode; mode = null;
		el.classList.remove( 'drag' );
		if ( moved < 5 ) { if ( e.type === 'pointerup' && was === 'move' && click ) click(); return; }
		keep(); store.set( 'hud', layout );

	};
	el.addEventListener( 'pointerup', end );
	el.addEventListener( 'pointercancel', end );
	el.addEventListener( 'dblclick', e => { if ( e.target.closest( 'button, input, [data-free]' ) ) return; e.preventDefault(); delete layout[ key() ]; store.set( 'hud', layout ); placeWidgets(); } );
	return w;

}

widget( $( 'tacho' ), () => S.tacho === 1 ? 'bar' : 'dial' ); // the dial and the strip each remember their own place
// the minimap: drag to move, drag the corner to resize; a click still opens the big map, as does M
let mapClickT = 0;
widget( $( 'mapframe' ), () => 'map', { size: [ 120, 560 ], grip: $( 'mapgrip' ), click: () => { clearTimeout( mapClickT ); mapClickT = setTimeout( openMap, 230 ); } } );
$( 'mapframe' ).addEventListener( 'dblclick', () => clearTimeout( mapClickT ) );
// the music player: a small bar or a square; each form remembers its own place and size
const mp = $( 'mp' ), mpKey = () => mp.classList.contains( 'max' ) ? 'mpx' : 'mp';
mp.classList.toggle( 'max', store.get( 'mpMax', false ) );
widget( mp, mpKey, { box: () => mp.classList.contains( 'max' ) ? { w: [ 190, 1000 ], h: [ 170, 1200 ] } : { w: [ 200, 900 ], h: null }, grip: mp.querySelector( '.grip' ) } );
function mpToggle() {

	const r = mp.getBoundingClientRect(), from = mpKey(), max = mp.classList.toggle( 'max' );
	store.set( 'mpMax', max );
	if ( ! max ) mp.classList.remove( 'list' ); // the playlist lives in the big form only
	// a form that was never placed opens where the other one stood: same left edge, bottom edge kept in the lower half of the screen
	if ( ! layout[ mpKey() ] && layout[ from ] ) {

		const w = max ? 200 : 340, h = max ? 200 : 52, top = r.top + r.height / 2 > innerHeight / 2 ? r.bottom - h : r.top;
		layout[ mpKey() ] = { x: ( r.left + w / 2 ) / innerWidth, y: ( top + h / 2 ) / innerHeight, s: w, h };
		store.set( 'hud', layout );

	}

	placeWidgets();
	updateMiniPlayer();

}

addEventListener( 'resize', placeWidgets );
applyTacho();

// ---------- street name: the street the car is on, top left ----------
const streets = new StreetFinder();
let streetT = 0, streetName = null;
function updateStreet( dt ) {

	if ( ( streetT -= dt ) > 0 ) return;
	streetT = 0.3;
	const n = streets.at( vehicle.pos.x, vehicle.pos.z );
	if ( n === streetName ) return;
	streetName = n;
	const el = $( 'street' );
	el.textContent = n;
	el.style.display = n ? '' : 'none';

}

// ---------- frame rate: counter, and render resolution that follows the device ----------
// The range comes from the graphics tier (quality.js): a pixel budget and a ceiling, and a floor below which the tier
// itself is the thing to change (the governor steps a tier down once the resolution sits on the floor and 60 is not held).
const maxPR = () => { const q = TIERS[ S.detail ]; return Math.min( window.devicePixelRatio, q.prMax, Math.sqrt( q.px / ( innerWidth * innerHeight ) ) ); };
// The floor: a phone on its own path never goes below 0.9 (0.55 turned the picture to mush and did not cure the stutter,
// which was never the GPU), the full look not below 80 % of its best; the two low tiers go to 0.5 / 0.6 of a CSS pixel.
const minPR = () => { const q = TIERS[ S.detail ]; return Math.min( MAX_PR, q.id >= 3 ? MAX_PR * 0.8 : q.id === 2 && isTouch ? 0.9 : q.prMin ); };
let MAX_PR = maxPR();
let gpuBound = false;
let pr = Math.min( MAX_PR, isTouch ? 1.25 : 1.75 ), slowN = 0, fpsN = 0, fpsT = 0, fpsAvg = 60, adaptT = 0;
function setPR( v ) { v = Math.max( 0.3, v ); if ( Math.abs( v - pr ) < 0.01 ) return; pr = v; renderer.setPixelRatio( pr ); renderer.setSize( innerWidth, innerHeight ); }
const adaptDt = [];
renderer.setPixelRatio( pr );
function frameStats( dt, playing ) {

	fpsN ++; fpsT += dt;
	if ( fpsT >= 0.5 ) {

		fpsAvg = fpsN / fpsT;
		const el = $( 'fps' );
		el.textContent = Math.round( fpsAvg ) + ' FPS';
		el.classList.toggle( 'low', fpsAvg < 28 );
		fpsN = 0; fpsT = 0;

	}

	governor.frame( dt, playing );
	if ( ! playing ) { adaptT = 0; adaptDt.length = 0; return; }
	adaptT += dt;
	if ( adaptT < 0 ) return; // held back after a trip (trySpawn): those frames are loading
	adaptDt.push( dt );
	if ( adaptT < 1.5 ) return;
	// Judge the GPU by the typical frame (the median), not the average: a loading hitch of 200 ms pulled the average under
	// 52 and the resolution came down, although drawing was never the slow part.
	adaptDt.sort( ( x, y ) => x - y );
	const f = 1 / adaptDt[ adaptDt.length >> 1 ];
	adaptT = 0; adaptDt.length = 0;
	let np = pr;
	MAX_PR = maxPR();
	if ( gpuTimer.ok ) {

		// With the GPU's own clock (8 Dec 2026) the resolution follows only what the pixels cost: a frame that is slow
		// because of the JS (draw calls, loading) left the old rule lowering the resolution, and the picture went soft
		// without getting any faster. The slot is the pacer's (8.3 ms at 120 on a 240 Hz screen), at most 60 FPS's.
		// never below 12.5 ms (9 Dec 2026): sharpness is not traded for more than 80 FPS; at a 120 slot on a 240 Hz screen the
		// picture sat on its lowest resolution chasing 8.3 ms
		const slot = Math.max( 12.5, Math.min( 1000 / 60, pacer.vs * pacer.n ) ), gm = gpuTimer.median( 90 );
		gpuBound = gm > 0.8 * slot;
		if ( gm > 0.88 * slot ) { np = Math.max( minPR(), pr - ( gm > 1.3 * slot ? 0.15 : 0.08 ) ); slowN = 3; }
		else if ( gm < 0.55 * slot * ( pr / Math.min( MAX_PR, pr + 0.1 ) ) ** 2 && -- slowN < 0 ) np = Math.min( MAX_PR, pr + 0.1 );

	} else {

		// aim for 60: step down when the typical frame is under 54, come back up after two steady windows
		if ( f < 54 ) { np = Math.max( minPR(), pr - ( f < 40 ? 0.15 : 0.08 ) ); slowN = 2; }
		else if ( f > 58.5 && -- slowN < 0 ) np = Math.min( MAX_PR, pr + 0.1 );

	}

	np = Math.min( np, MAX_PR );
	setPR( np );

}

// ---------- shadows: buildings, trees and props cast, everything lit receives ----------
// Shadow flags for what was just added to the streamed groups, before its first frame. Left to the once-a-second
// sweep, a new chunk was drawn first without shadows and then switched: a second shader set-up for every mesh, all in one frame.
function tagNew() {

	for ( const grp of STREAMED ) for ( const o of grp.children ) if ( ! o.userData.tg ) { o.userData.tg = 1; o.traverse( tagOne ); }

}

// the kept shadow map (see sun.shadow.autoUpdate): drawn again when the car has gone a step from where it was last drawn,
// after a second, or soon after new scenery came in; the box is centred then (placeSun, ahead of the car) and stays put
// in between, so the shadows of what stands still never crawl. The step grows with speed (0.6 s of driving, 6..24 m, at
// most 45 % of the box's half width): at 144 km/h it was drawn every 6 m, seven times a second, and those were the slow
// frames. Not on a frame that let new meshes in (reveal.js): both are first-draw work for the card, it waits up to three frames.
const shadowCache = { x: 1e9, z: 1e9, t: 0, dirty: true, fresh: false, n: 0 };
function updateShadows( dt ) {

	const C = shadowCache, p = vehicle.pos;
	C.t += dt;
	const fresh = C.fresh; C.fresh = false;
	if ( ! sun.castShadow ) return;
	const moved = Math.hypot( p.x - C.x, p.z - C.z ), ext = sun.shadow.camera.right || 60;
	const step = Math.min( ext * 0.45, Math.max( 6, Math.min( 24, Math.hypot( vehicle.vel.x, vehicle.vel.z ) * 0.6 ) ) );
	if ( moved > step || C.t > 1 || ( C.dirty && C.t > 0.12 ) ) {

		if ( fresh && ( C.wait = ( C.wait || 0 ) + 1 ) < 4 ) return; // at most three frames late
		C.wait = 0;
		placeSun();
		sun.shadow.needsUpdate = true;
		C.x = p.x; C.z = p.z; C.t = 0; C.dirty = false; C.n ++;

	}

}

function tagShadows() { scene.traverse( tagOne ); }

function tagOne( o ) {

	{

		if ( ! o.isMesh || o.userData.sh || o === sky || o === wall ) return;
		o.userData.sh = 1;
		const m = Array.isArray( o.material ) ? o.material[ 0 ] : o.material;
		if ( ! m || m.isShaderMaterial || m.isMeshBasicMaterial || m.transparent ) return;
		o.receiveShadow = true;
		// light graphics: the thousands of instanced props, trees and parked cars cast no shadow (each caster is drawn a
		// second time into the shadow map); buildings, the streets' solid parts and the cars still do
		if ( o.isInstancedMesh ) { o.userData.tgc = 1; o.castShadow = ! lite; } else if ( m.isMeshStandardMaterial ) o.castShadow = true;

	}

}

const _bs = new THREE.Sphere();
function inShadowBox( o ) {

	shadowCache.fresh = true; // any new mesh: the shadow map waits a frame (updateShadows)
	if ( ! o.castShadow || ! sun.castShadow ) return false;
	if ( o.isInstancedMesh ) return true;
	const g = o.geometry; if ( ! g ) return false;
	if ( ! g.boundingSphere ) g.computeBoundingSphere();
	o.updateWorldMatrix( true, false );
	_bs.copy( g.boundingSphere ).applyMatrix4( o.matrixWorld );
	const t = sun.target.position, r = sun.shadow.camera.right * 1.45 + _bs.radius;
	return ( _bs.center.x - t.x ) ** 2 + ( _bs.center.z - t.z ) ** 2 < r * r;

}

function placeSun() {

	// keep the shadow box around the car, snapped to shadow texels so edges do not crawl
	const ext = sun.shadow.camera.right, tex = ext * 2 / sun.shadow.mapSize.x;
	const p = vehicle.pos;
	// ahead of the car by 0.8 s of driving, at most 40 % of the half width (the car drives a step towards the middle and
	// past it before the next draw, see updateShadows)
	const sp = Math.hypot( vehicle.vel.x, vehicle.vel.z ), la = sp > 0.1 ? Math.min( sp * 0.8, ext * 0.4 ) / sp : 0;
	const fx = Math.round( ( p.x + vehicle.vel.x * la ) / tex ) * tex, fz = Math.round( ( p.z + vehicle.vel.z * la ) / tex ) * tex;
	sun.target.position.set( fx, p.y, fz );
	sun.position.set( fx, p.y, fz ).addScaledVector( SUN_DIR, 300 );
	sun.target.updateMatrixWorld();

}

// ---------- photo mode: the world stands still, the camera is free around the car ----------
let photo = null;
function photoMode( on ) {

	if ( on ) {

		if ( ! started || inMenu || spawning || mapOpen || photo ) return;
		if ( paused ) setPaused( false );
		photo = { yaw: camYaw + Math.PI + 0.6, pitch: 0.18, dist: 8 };
		keys.clear();
		if ( document.pointerLockElement ) document.exitPointerLock();
		$( 'hud' ).style.display = 'none'; $( 'touch' ).style.display = 'none'; $( 'photo' ).style.display = 'flex';

	} else if ( photo ) {

		photo = null;
		$( 'hud' ).style.display = 'block'; if ( isTouch ) $( 'touch' ).style.display = 'block'; $( 'photo' ).style.display = 'none';
		last = performance.now();

	}

}

function photoFrame( dt ) {

	const k = c => keys.has( c ), P = photo;
	P.yaw += ( ( k( 'KeyA' ) || k( 'ArrowLeft' ) ? 1 : 0 ) - ( k( 'KeyD' ) || k( 'ArrowRight' ) ? 1 : 0 ) ) * dt * 1.2;
	P.pitch = Math.max( - 0.05, Math.min( 1.4, P.pitch + ( ( k( 'KeyW' ) || k( 'ArrowUp' ) ? 1 : 0 ) - ( k( 'KeyS' ) || k( 'ArrowDown' ) ? 1 : 0 ) ) * dt * 0.8 ) );
	P.dist = Math.max( 3.2, Math.min( 60, P.dist * Math.exp( ( ( k( 'KeyQ' ) ? 1 : 0 ) - ( k( 'KeyE' ) ? 1 : 0 ) ) * dt * 1.2 ) ) );
	const p = vehicle.vpos, c = Math.cos( P.pitch );
	camera.position.set( p.x + Math.sin( P.yaw ) * c * P.dist, p.y + 0.5 + Math.sin( P.pitch ) * P.dist, p.z + Math.cos( P.yaw ) * c * P.dist );
	const gy = world.ground( camera.position.x, camera.position.z, p.y + 3 ) + 0.25;
	if ( camera.position.y < gy ) camera.position.y = gy;
	camera.lookAt( p.x, p.y + 0.35, p.z );
	if ( camera.fov !== 44 ) { camera.fov = 44; camera.updateProjectionMatrix(); }
	sky.position.copy( camera.position );
	present( scene, camera );

}

function photoSave() {

	if ( ! photo ) return;
	present( scene, camera );
	career.onPhoto();
	canvasEl.toBlob( b => {

		if ( ! b ) return;
		const a = document.createElement( 'a' );
		a.href = URL.createObjectURL( b );
		a.download = 'tallinn-racing-' + new Date().toISOString().slice( 0, 19 ).replace( /[:T]/g, '-' ) + '.png';
		a.click();
		setTimeout( () => URL.revokeObjectURL( a.href ), 4000 );

	}, 'image/png' );

}

$( 'ph-save' ).onclick = photoSave;
$( 'ph-x' ).onclick = () => photoMode( false );
canvasEl.addEventListener( 'wheel', e => { if ( photo ) { e.preventDefault(); photo.dist = Math.max( 3.2, Math.min( 60, photo.dist * Math.exp( e.deltaY * 0.0012 ) ) ); } }, { passive: false } );

// ---------- start ----------
// Far trees as pictures of the near models (treecards.js): the atlas is drawn once the tree models are in, at the tier's
// picture size, and again only when a tier with another size is chosen.
const CARD_LIGHT = { sunDir: SUN_DIR, sunCol: sun.color.clone().multiplyScalar( sun.intensity ), sky: hemi.color.clone().multiplyScalar( hemi.intensity ), ground: hemi.groundColor.clone().multiplyScalar( hemi.intensity ) };
function cardSetup( q ) {

	if ( ! world.foliage.lib ) return;
	const c = world.cardCell;
	if ( ! world.cards || ! c || c[ 0 ] !== q.cards[ 0 ] ) { world.initCards( renderer, CARD_LIGHT, q.cards ); shadowCache.dirty = true; }
	world.cards.patchUniforms.uDark.value = q.shade;

}

function applyDetail() {

	const q = TIERS[ S.detail ], light = q.id <= 2;
	if ( ! q.lite && lookRT.samples !== q.msaa ) { lookRT.samples = q.msaa; lookRT.dispose(); }
	setLite( q.lite );
	world.radius = q.world;
	world.crown = q.crown; world.setPoolTrees( q.id >= 3 ); world.treeLod();
	cardSetup( q );
	roads.poolProps = q.id >= 3; // furniture by 2 km block on the upper tiers (pool.js); chunks loaded from now on
	world.foliage.setDetail( q.foliage[ 0 ], q.foliage[ 1 ] );
	roads.radius = q.roads;
	roads.fence = q.fence; roads.propRing = q.propRing; roads.propLod();
	roads.parked.phone = q.parked;
	cityCars.max = q.cityCars;
	smoke.setMax( q.smoke );
	roads.parked.clear = vehicle.pos;
	facades.radius = q.facR; // photos stay on the walls further out, so the change to drawn walls happens in the distance (below zero: no photos)
	facades.sharp = ! light; // the sharpening costs four extra texture reads: the full look only
	facades.maxTex = q.facTex; // photo facades at full resolution on computers; phones a quarter of the pixels (upload + mipmaps)
	facades.lite = light;
	scene.fog.near = q.fog[ 0 ]; scene.fog.far = q.fog[ 1 ];
	world.setAO( q.ao, Math.min( 420, q.fog[ 1 ] * 0.6 ) );
	// shadows: none at all on the lowest tier (the shadow pass draws every caster a second time: 0.9 M triangles a frame
	// around Kristiine), else the tier's map size and reach. The blob under the car stays either way.
	const on = q.shadow > 0;
	if ( sun.castShadow !== on ) sun.castShadow = on;
	if ( on ) {

		const sz = q.shadow, ext = q.shadowExt;
		if ( sun.shadow.mapSize.x !== sz || sun.shadow.camera.right !== ext ) {

			if ( sun.shadow.map ) { sun.shadow.map.dispose(); sun.shadow.map = null; }
			sun.shadow.mapSize.set( sz, sz );
			Object.assign( sun.shadow.camera, { left: - ext, right: ext, top: ext, bottom: - ext, near: 50, far: 600 } );
			sun.shadow.camera.updateProjectionMatrix();

		}

	}

	// instanced things (trees, props) cast only in the full look; fix the ones tagged under another tier
	scene.traverse( o => { if ( o.userData.tgc ) o.castShadow = ! lite; } );
	world.setCardShadows( ! lite && on );
	shadowCache.dirty = true;
	telemetry.tier = q.id;

}

// Change the graphics tier while the game runs: by hand (settings) or by the governor ('down', 'up', 'back').
function setTier( v, why ) {

	v = Math.max( 0, Math.min( TIERS.length - 1, v ) );
	if ( v === S.detail ) return;
	S.detail = v;
	if ( why !== 'hand' ) store.set( 'gfxtier', v );
	applyDetail();
	MAX_PR = maxPR();
	setPR( Math.max( minPR(), Math.min( MAX_PR, pr ) ) );
	slowN = 0; adaptT = 0; adaptDt.length = 0;
	governor.settle();
	track( 'tier', String( v ), why, Math.round( fpsAvg ), 0 );
	if ( why !== 'hand' ) { toast( t( 'Graafika' ) + ': ' + t( TIER_NAMES[ v ] ) ); refreshUI(); }

}

const governor = new Governor( {
	get: () => S.detail, set: setTier, store,
	// cpu: the GPU's clock says the frame is not slow because of the pixels, so lowering the resolution cannot help
	pr: () => ( { pr, min: minPR(), max: MAX_PR, cpu: gpuTimer.ok && ! gpuBound } ),
	auto: () => S.gfx === 'auto',
	calm: () => ! game.run,
	top: isTouch ? 2 : 4,
	floor: isTouch ? 0 : Math.max( 0, guessTier( GPU, isTouch ) - 1 ),
	onCap: f => track( 'tier', 'cap' + f, GPU.slice( 0, 60 ), Math.round( fpsAvg ), 0 ),
} );

// the city loads behind the loading screen; the menu then shows the car parked where the last drive began
async function boot() {

	applyLang();
	applyDetail();
	applyTune();
	// music starts with the page when the browser allows it; otherwise the loading screen waits for the first key press
	audio.unlock();
	$( 'loadbar' ).style.width = '20%';
	try { await world.init(); } catch ( e ) { $( 'loadmsg' ).textContent = t( 'Oih! Linna andmeid ei saanud laadida.' ); return; }
	world.treesReady.then( () => cardSetup( TIERS[ S.detail ] ) );
	$( 'loadbar' ).style.width = '45%';
	await game.load();
	// Tallinn Airport park: the cone course joins the circuits, the south apron is a drift zone
	if ( game.data ) {

		// Tabasalu karting circuit: the circuit joins the list (with the other circuits, ahead of the gymkhana courses), the kerbs, cones and the paddock are built when you get near
		// (Lauluväljaku ring was taken out of the game on 11 Dec 2026: the grounds stay, the circuit and its gantry, tyres and flags are gone)
		game.data.tracks.push( tabasalu.track() );
		game.data.tracks.push( ...gymkhanaTracks( ( x, z ) => world.height( x, z ) ), ...sadamTracks( ( x, z ) => world.height( x, z ) ) );
		// the hand-set points of interest: viewpoints, sprints, TLN tokens and the drift areas (src/poi.js; the map's round
		// drift zones, the airport's and the car meet's are gone since 6 Dec 2026)
		applyPoi( game.data );
		game.setupPoi();
		game.refreshZones();

	}

	airport.onCone = () => { const r = game.run; if ( r && r.T && r.T.gym && r.state === 'run' ) { r.t += 1; r.cones = ( r.cones || 0 ) + 1; game.pop( t( 'KOONUS' ) + ' +1 s', 'bad', 1.1 ); } };
	vanasadam.onCone = airport.onCone;
	game.onGymStart = () => { airport.resetCones(); vanasadam.resetCones(); };
	syncRecords();
	started = true;
	if ( inMenu && menuView === 'home' ) hub.home(); // the tiles need the tracks, which have just arrived
	openDare();
	// parked cars load after the city is up, so they never hold back the start
	setTimeout( () => roads.parked.load().catch( e => console.warn( 'parked cars', e ) ), 2500 );
	goPlace( S.place );
	last = performance.now();

}

function startGame( o = {} ) {

	if ( ! started ) return;
	garageFromDrive = false;
	syncCar();
	audio.unlock();
	// the song playing in the menu plays on into the drive (Martin, 9 Dec 2026: no new song when a drive starts)
	track( 'drive', S.car, presetOf( S.aid ), o.resume ? 'garage' : S.place );
	// the first drive of a new player is the onboarding (career.js); a third visit without an account gets the account card
	career.startOnboarding( isNewPlayer() && xp.total === 0 && ! store.get( 'played', false ) );
	if ( career.sess >= 3 ) setTimeout( () => career.askAccount( 'session' ), 90000 );
	store.set( 'played', true );
	inMenu = false;
	document.body.classList.remove( 'sub', 'detail-open', 'st-drive', 'st-ctrl', ...VIEWS.map( n => 'view-' + n ) );
	menuView = 'home'; intro = null;
	$( 'menu' ).style.display = 'none';
	$( 'hud' ).style.display = 'block';
	if ( isTouch ) $( 'touch' ).style.display = 'block';
	placeWidgets();
	warmOverview( ...Object.values( worldToEN( 0, 0 ) ), BOUNDARY + 1500 );
	vehicle.setAssist( S.aid );
	orbit.yaw = 0; orbit.pitch = 0;
	last = performance.now();
	ctlHint();

}

// the new buttons on the first drives (11 Dec 2026): nitro, wheelspin, where the controls page is. Three drives, 9 s each,
// a few seconds after the start so it does not sit on top of the onboarding's first words
let ctlHintT = 0;
function ctlHint() {

	const n = store.get( 'ctlhint', 0 );
	if ( n >= 3 || isTouch ) return;
	store.set( 'ctlhint', n + 1 );
	clearTimeout( ctlHintT );
	ctlHintT = setTimeout( () => {

		const el = $( 'ctlhint' ), kind = CTL.padKind( padLast );
		const k = id => padSeen ? CTL.padNameOf( id, kind ) : t( CTL.keyName( CTL.keyOf( id ).find( Boolean ) || '' ) ) || '—';
		el.innerHTML = [ `<kbd>${k( 'nitro' )}</kbd> ${t( 'nitro' )}`, `<kbd>${k( 'spin' )}</kbd> ${t( 'rattad lahti' )}`, `<kbd>${k( 'clutch' )}</kbd> ${t( 'sidur' )}`,
			padSeen ? `<kbd>${CTL.padNameOf( 'pause', kind )}</kbd> › ${t( 'Kontroller' )}` : `<kbd>F1</kbd> ${t( 'kõik nupud' )}` ].join( ' · ' );
		el.classList.add( 'on' );
		ctlHintT = setTimeout( () => el.classList.remove( 'on' ), 9000 );

	}, 4000 );

}

$( 'go' ).onclick = () => startGame();

// ---------- loop ----------
let last = performance.now();
let chunkT = 0, shadowT = 0, lastBang = false, teleT = - 1e9;
const EDGE = {}; // where the car stands against the border of the play area
let chunkPhase = 0, fastMs = 8; // which streamer updates this frame; the shortest recent frame (about the screen's refresh)
const _side = new THREE.Vector3();
const IDLE_IN = { throttle: 0, brake: 0, steer: 0, handbrake: true, park: true }; // parked in the menu: all four wheels held
// Where a long frame went (7 Dec 2026: Martin's game stood still for minutes after a trip across the map and nothing in
// the telemetry said where). The loop marks its stages; a frame over 1.5 s, or a gap that long between two frames,
// sends one `stall` event: a = the slowest stage and its ms (or `gap`), b = seconds since the last trip, the graphics
// tier, geometries / textures / programs on the card, jobs waiting, JS heap in MB; n = the ms, v = minutes driven.
// At most eight a session. Nothing is sent for time the page was hidden.
const stall = { at: 0, name: '', worst: '', ms: 0, n: 0, end: 0, hid: false };
let frameT0 = 0, lastFrameJS = 0;
addEventListener( 'visibilitychange', () => { stall.hid = true; } );
// Where an ordinary drawn frame's JS goes (11 Dec 2026: 45..52 FPS at speed with the GPU at 6..8 ms, and nothing said
// which stage grew): ms per stage summed over drawn frames, sent with the minute's fps event as ' j<median frame JS>
// <stage><avg ms>' for the three biggest stages, the loading done between frames per drawn frame ('i' ms) and how often
// it ran past the next frame's start ('o').
const SPENT = { n: 0, js: [], st: {} };
window.__spent = SPENT; // (test tools)
function spentLine() {

	const S = SPENT; if ( ! S.n ) return null;
	S.js.sort( ( a, b ) => a - b );
	const top = Object.entries( S.st ).sort( ( a, b ) => b[ 1 ] - a[ 1 ] ).slice( 0, 5 ).map( ( [ k, v ] ) => k.slice( 0, 3 ) + ( v / S.n ).toFixed( 1 ) ).join( ' ' );
	const out = [ 'j' + S.js[ S.js.length >> 1 ].toFixed( 1 ) + ' i' + ( idleStats.ms / S.n ).toFixed( 1 ) + ' o' + idleStats.late, top ];
	S.n = 0; S.js.length = 0; S.st = {}; idleStats.ms = 0; idleStats.late = 0;
	return out;

}
function stage( name ) {

	const now = performance.now();
	if ( stall.name && frameT0 ) SPENT.st[ stall.name ] = ( SPENT.st[ stall.name ] || 0 ) + now - stall.at;
	if ( stall.name && now - stall.at > stall.ms ) { stall.ms = now - stall.at; stall.worst = stall.name; }
	stall.name = name; stall.at = now;

}

function stallReport( kind, ms ) {

	if ( stall.n ++ >= 8 ) return;
	const m = renderer.info.memory, heap = performance.memory ? Math.round( performance.memory.usedJSHeapSize / 1e6 ) : 0;
	const ctx = `${Math.min( 9999, Math.round( ( performance.now() - teleT ) / 1000 ) )}s t${S.detail} g${m.geometries} x${m.textures} p${renderer.info.programs ? renderer.info.programs.length : 0} j${world.jobs.length} h${heap}`;
	track( 'stall', kind, ctx, Math.round( ms ), Math.round( telemetry.drive.secs / 60 ) );
	console.warn( 'stall', kind, Math.round( ms ) + ' ms', ctx );

}

function loop( now ) {

	requestAnimationFrame( loop );
	{

		const t = performance.now();
		if ( started && ! stall.hid && document.visibilityState === 'visible' ) {

			if ( stall.end && stall.ms > 1500 ) stallReport( stall.worst + ':' + Math.round( stall.ms ), stall.ms );
			else if ( stall.end && t - stall.end > 1500 ) stallReport( 'gap', t - stall.end );

		}

		stall.hid = false; stall.ms = 0; stall.worst = ''; stall.name = ''; stall.end = 0;

	}

	try { frame( now ); } finally {

		stage( '' ); stall.end = performance.now();
		// what the drawn frame cost: the longer of its JS and the GPU's time (the pacer picks the rate by it)
		if ( frameT0 ) {

			pacer.cost( Math.max( stall.end - frameT0, gpuTimer.last ) );
			lastFrameJS = stall.end - frameT0;
			SPENT.n ++; if ( SPENT.js.length < 8000 ) SPENT.js.push( lastFrameJS );
			frameT0 = 0;
			// the time until the next frame the pacer draws goes to the loading (idle.js)
			idleSlot( pacer.lastDraw, pacer.n * pacer.vs );

		}

	}

}

function frame( now ) {

	if ( window.__game.freeze ) { last = now; return; }
	// frame pacing (pacing.js): draw on every n-th refresh of the screen, an even rate (and an even 30 when the governor
	// found that the lowest graphics tier cannot hold 60 on this device)
	pacer.cap = governor.cap;
	if ( ! pacer.tick( now ) ) return;
	frameT0 = performance.now();
	const dt = Math.min( 0.1, ( now - last ) / 1000 );
	last = now;

	if ( ! started ) { pollPad( dt ); return; }


	if ( inMenu && menuView === 'modes' && intro && isShown( $( 'introc' ) ) ) introMap.draw();

	if ( inMenu && menuView === 'garage' ) {

		frameStats( dt, false );
		pollPad( dt );
		if ( audio.ctx ) audio.update( 900, 0, 0, 0, 0, true );
		renderShowroom( dt );
		return;

	}

	if ( mapOpen ) {

		pollPad( dt );
		frameStats( dt, false );
		if ( audio.ctx ) audio.update( vehicle.rpm, 0, 0, 0, 0, true );
		updateBigMap( dt );
		return;

	}

	if ( photo ) { if ( audio.ctx ) audio.update( vehicle.rpm, 0, 0, 0, 0, true ); photoFrame( dt ); return; }

	stage( 'input' );
	let input = IDLE_IN;
	if ( inMenu ) pollPad( dt ); else input = readInput( dt );
	frameStats( dt, ! paused && ! spawning && ! inMenu );
	if ( ! paused && ! spawning && ! inMenu ) telemetry.frame( dt );
	if ( paused ) {

		if ( audio.ctx ) audio.update( vehicle.rpm, 0, 0, 0, 0, true );
		// a trip that is under way goes on under a results screen that opened meanwhile (it holds the game without asking
		// setPaused): a held trip left the trip screen standing for as long as the player did not find the way out
		if ( spawning ) { stage( 'spawn' ); trySpawn( dt ); }
		stage( 'render' );
		present( scene, camera );
		return;

	}

	if ( spawning ) {

		stage( 'spawn' );
		trySpawn( dt );
		if ( ! booted && spawning ) $( 'loadbar' ).style.width = Math.round( 45 + 50 * Math.min( 1, spawning.t / 6 ) ) + '%';

	} else {

		stage( 'physics' );
		vehicle.update( dt, input );
		stage( 'world' );
		updateWater( dt );
		trail( dt );
		if ( vehicle.pos.y < world.ground( vehicle.pos.x, vehicle.pos.z, vehicle.pos.y + 3 ) - 8 && ! sink.on ) resetCar();
		// city limit: the grid wall pushes the car back
		const edge = areaAt( vehicle.pos.x, vehicle.pos.z, EDGE );
		if ( ! edge.inside || edge.d < 2.4 ) {

			const nx = - edge.nx, nz = - edge.nz; // out of the area
			const k = edge.inside ? 2.4 - edge.d : 2.4 + edge.d;
			vehicle.pos.x -= nx * k; vehicle.pos.z -= nz * k;
			const vn = vehicle.vel.x * nx + vehicle.vel.z * nz;
			if ( vn > 0 ) {

				vehicle.vel.x -= nx * vn * 1.4; vehicle.vel.z -= nz * vn * 1.4;
				vehicle.impact = Math.max( vehicle.impact, Math.min( 1, vn / 15 ) );

			}

		}

		chunkT -= dt;
		// the three streamers look for new chunks four times a second, each in its own frame
		if ( chunkT <= 0 ) { chunkT = 0.25; chunkPhase = 3; }
		if ( chunkPhase === 3 ) world.update( vehicle.pos.x, vehicle.pos.z ); else if ( chunkPhase === 2 ) roads.update( vehicle.pos.x, vehicle.pos.z ); else if ( chunkPhase === 1 ) facades.update( vehicle.pos.x, vehicle.pos.z );
		if ( chunkPhase ) chunkPhase --;

	}

	stage( 'game' );
	if ( ! inMenu ) { game.update( dt, !! spawning ); if ( started ) career.update( dt ); }
	stage( 'reveal' );
	shadowT -= dt;
	if ( shadowT <= 0 ) { tagShadows(); shadowT = 1; }
	else tagNew();
	// Loading work gets about a third of a frame: 1.4 ms at 240 frames a second, 3 ms at 60. While nothing is being driven
	// (menu, spawning) it gets much more.
	fastMs = Math.min( fastMs * 1.002, Math.max( 2, dt * 1000 ) );
	// (8 Dec 2026: a fifth of the frame on every device, not a third: at 120 FPS the frame is 8.3 ms and a 3 ms slice that ran
	// over to 5..7 ms made the frame miss its refresh)
	const share = Math.max( 1, Math.min( lite ? 2 : 3, fastMs * ( lite ? 0.2 : 0.22 ) ) ); // a phone's CPU does the same job 3-4 x slower: smaller slices
	// (window.__game.loadBudget: the test tools' screenshots run on a software renderer at a frame a second and set this high)
	// new meshes reach the graphics card by a byte budget a frame (reveal.js): about 12 MB a second on the light tiers,
	// 40 on the full look; everything at once behind the loading screen and in the menu
	// new meshes in by bytes and by count: 8 MB/s on the light tiers, 24 on the full look, at most 16 a frame (every mesh new
	// to the card is a buffer upload and a first draw; 40 MB/s let in frames of 15..20 ms on Martin's desktop)
	// the kept shadow map is drawn again for new meshes only when one of them casts a shadow inside its box (far trees and
	// street chunks 400 m out came in all the time at speed and kept it redrawing)
	if ( tickReveal( window.__game.loadBudget || spawning || inMenu ? Infinity : Math.max( 120e3, ( S.detail <= 2 ? 8e6 : 24e6 ) * dt ), 16, inShadowBox ) ) shadowCache.dirty = true;
	// While driving the loading runs between the frames (idle.js); a slice in the frame only when that time has dried up
	stage( 'stream' );
	// When the idle time has dried up (`starved`) the loading gets a slice inside the frame, but only out of the room the
	// frame still has before its slot ends (the last drawn frame's JS against the pacer's slot), at least 0.4 ms so the
	// city keeps coming in. A full slice on top of a frame already at its limit pushed it past the slot, which left no idle
	// time, which kept it starved: Vanalinna ring, 11 Dec 2026, frames of 19 ms on a 16.7 ms slot.
	const room = Math.max( 0.4, Math.min( share, pacer.n * pacer.vs * 0.8 - lastFrameJS ) );
	// ...unless the streets are missing where the car is or will be in 3 s (11 Dec 2026, Martin's phone at 215 km/h on Mustamäe
	// tee: the frame never had room, the slice sank to 0.2 ms and he drove on grey ground with no streets). Then the loading gets
	// a full share (twice that for the chunk under the car), whatever the frame costs.
	const miss = spawning || inMenu ? 0 : roads.missing( vehicle.pos.x, vehicle.pos.z, vehicle.vel.x, vehicle.vel.z );
	const slice = window.__game.loadBudget || ( spawning || inMenu ? 0 : miss ? share * miss : starved() ? room * 0.5 : 0 );
	world.jobBudget = window.__game.loadBudget || ( spawning || inMenu ? 14 : slice );
	roads.budget = window.__game.loadBudget || ( spawning || inMenu ? 10 : slice );
	world.frameAllow = world.jobBudget;
	world.animate( dt );
	// During a trip (spawning) everything streams round the destination, and only there: trySpawn has already asked the
	// scenery for it this frame. Asking again here for the place the car left (7 Dec 2026) made every piece of scenery
	// jump between the two places each frame: the parked game cars near the destination were hidden and others built
	// near the old place, sixty times a second, for as long as the trip screen was up.
	const at = spawning ? spawning.at : vehicle.pos;
	world.treeFade( at.x, at.z, dt, scene.fog.far, !! spawning || inMenu );
	if ( world.cards ) world.cards.update( sun, world.cardShadows );
	roads.animate( dt );
	roads.parked.update( dt, at.x, at.z );
	if ( ! spawning ) {

		stage( 'scenery' );
		airport.update( dt, at.x, at.z );
		structures.update( at.x, at.z );
		fuel.update( at.x, at.z );
		malls.update( at.x, at.z );
		signs.update( at.x, at.z );
		harbour.update( at.x, at.z );
		vanasadam.update( dt, at.x, at.z );
		carMeet.update( at.x, at.z );
		cityCars.update( at.x, at.z );
		secrets.update( dt, at.x, vehicle.pos.y, at.z, S.car, ! game.run );
		tabasalu.update( dt, at.x, at.z );
		lauluvaljak.update( dt, at.x, at.z );
		vabaduse.update( dt, at.x, at.z );
		skijump.update( dt, at.x, at.z );
		stuntpark.update( dt, at.x, at.z );
		raceway.update( dt, at.x, at.z ); shopSigns.update( dt, at.x, at.z ); ads.update( dt, at.x, at.z );

	}

	stage( 'knock' );
	tickKnock( dt ); tickScatter( dt );
	roads.names.update( dt, at.x, at.z );
	wall.material.uniforms.uCar.value.copy( vehicle.pos );

	stage( 'car' );
	// car visuals
	car.root.position.copy( vehicle.vpos );
	car.root.quaternion.copy( vehicle.quat );
	_side.set( 1, 0, 0 ).applyQuaternion( vehicle.quat );
	vehicle.wheels.forEach( ( w, i ) => {

		const v = car.wheels[ i ];
		// never higher than its arch lets it (car.js wheelTop): over a kerb or on a lowered car the tyre came through the wing
		v.pivot.position.y = Math.min( car.wheelTop ? car.wheelTop[ i ] : Infinity, 0.56 + ( - 0.05 - w.len ) );
		v.pivot.rotation.y = w.front ? vehicle.steer : 0;
		v.spin.rotation.x += w.omega * dt;
		if ( i === 3 ) { bodyMotion.update( spawning ? 0 : dt, vehicle, S.susp ); if ( spawning ) bodyMotion.reset(); bodyMotion.apply( car, vehicle, car.wheelTop ); }
		// tyre marks on hard surfaces
		const hard = w.surf === 1 || w.surf === 2 || w.surf === 4;
		// clack over tram and train rails
		const rb = w.contact && w.cp ? roads.railBump( w.cp.x, w.cp.z ) : 0;
		if ( rb > 0.012 && ! w.onRail && Math.abs( vehicle.speed ) > 1.5 ) { audio.clack( Math.min( 1, Math.abs( vehicle.speed ) / 15 ) ); if ( i === 0 ) rumble( 0.25, 0.4, 60 ); }
		w.onRail = rb > 0.012;
		// Tyre marks: any tyre whose whole print slides lays rubber, whether it is locked under braking, spinning on the
		// power or going sideways in a drift (w.rho: 1 = all of the print slides). Strong from the first metre (Martin: they
		// must show clearly); a tyre carrying little weight (the inside ones in a corner) draws fainter. The rear tyres
		// also draw whenever the car is in a drift, the driven ones on a hard launch. A standing car draws only with a
		// spinning or locked wheel.
		let mark = 0, half = 0.115, lat = 0, smokeK = 0;
		if ( ! spawning && w.contact && hard && w.cp ) {

			const moving = Math.abs( vehicle.speed ) > 1.5 || Math.abs( w.kappa ) > 0.3;
			const slip = moving ? Math.min( 1, Math.max( 0, ( ( w.rho || 0 ) - 1.05 ) / 0.7 ) ) : 0;
			const drift = w.front ? 0 : Math.min( 1, Math.abs( vehicle.slide ) * 2.6 ) * vehicle.drift;
			// a hard launch: the handling model keeps a driven tyre near its peak on a straight (no smoking wheelspin), but a
			// tyre pulling that hard still prints: full throttle from low speed draws the two lines of a start, fading by 50 km/h
			const sp = Math.abs( vehicle.speed );
			const launch = ctl.throttle > 0.9 && vehicle.gear > 0 && w.kappa > 0.015 && sp < 14 ? 0.14 + 0.5 * ( 1 - sp / 14 ) : 0;
			const m = Math.max( slip, drift, launch );
			// how fast the rubber rubs over the street: along the tyre (locked: the car's speed; spinning: the tread's
			// speed less the car's) and across it (the slide). Slow rubbing leaves a grey trace, fast a black band.
			const lonV = Math.abs( Math.abs( w.omega ) * 0.31 - sp ), latV = sp * Math.abs( Math.sin( w.alpha || 0 ) );
			const slipV = Math.hypot( lonV, latV );
			lat = latV / ( latV + lonV + 0.01 );
			const hot = Math.min( 1, Math.max( 0, ( ( w.temp || 60 ) - 60 ) / 70 ) ); // a hot tyre lays more rubber and smokes
			const load = Math.min( 1.15, 0.4 + ( w.Fz || 0 ) / 4500 );
			if ( m > 0.12 ) {

				const rub = Math.min( 1, Math.max( 0, ( slipV - 1.5 ) / 11 ) );
				mark = ( 0.2 + 0.45 * m + 0.45 * rub ) * load * ( 0.92 + 0.16 * hot );
				// the width: a tyre going along its own line prints its tread width; sideways the print is its width seen
				// across the slide plus its length (about 17 cm), and a heavily loaded, hard slid tyre smears wider still
				const ang = Math.atan2( latV, lonV + 0.01 );
				half = 0.5 * ( 0.23 * Math.abs( Math.cos( ang ) ) + 0.17 * Math.abs( Math.sin( ang ) ) ) * ( 0.85 + 0.2 * Math.min( 1, m + rub * 0.5 ) ) * Math.min( 1.1, 0.8 + ( w.Fz || 0 ) / 15000 );

			}

			// smoke: only when the rubber really rubs fast (a burnout, a long drift, a hard lock-up), more from a hot tyre
			const fume = Math.min( 1, Math.max( 0, ( slipV - 4 ) / 12 ) ) * Math.min( 1, Math.max( 0, ( ( w.rho || 0 ) - 1 ) / 0.6 ) ) * ( 0.65 + 0.5 * hot ) * Math.min( 1, load );
			if ( fume > 0.03 ) smokeK = fume;

		}

		skids.add( i, mark > 0 ? w.cp : null, _side, mark, mark > 0 ? w.cp.y + 0.02 : 0, half, lat );
		smoke.emit( i, smokeK, w.cp, vehicle.vel, dt );
		// soft ground (lawn, grass track, gravel, sand, earth): every rolling tyre leaves a rut, a sliding one tears the turf
		let rut = 0;
		if ( ! spawning && w.contact && ! hard && w.cp && Math.abs( vehicle.speed ) > 2 ) {

			const slip = Math.min( 1, Math.max( 0, ( ( w.rho || 0 ) - 0.6 ) / 0.8 ) );
			rut = Math.min( 0.9, 0.3 + 0.6 * Math.max( slip, w.front ? 0 : Math.abs( vehicle.slide ) * 2 * vehicle.drift ) ) * Math.min( 1, 0.5 + ( w.Fz || 0 ) / 5000 );

		}

		const soft = w.surf === 0 || w.surf === 6 ? ruts : ruts2;
		( soft === ruts ? ruts2 : ruts ).add( i, null );
		soft.add( i, rut > 0 ? w.cp : null, _side, rut, rut > 0 ? w.cp.y + 0.025 : 0 );

	} );
	smoke.update( dt );
	const gy = world.ready ? world.ground( vehicle.pos.x, vehicle.pos.z, vehicle.pos.y ) : 0;
	car.shadow.position.set( vehicle.vpos.x, gy + 0.1, vehicle.vpos.z );
	car.shadow.rotation.z = vehicle.yaw;
	car.shadow.material.opacity = 0.7 * Math.max( 0, 1 - ( vehicle.pos.y - gy - 0.6 ) / 6 );
	car.root.updateMatrixWorld();
	_up.set( 0, 1, 0 ).applyQuaternion( vehicle.quat );
	carShadow.update( car.root, gy, vehicle.pos.y - gy < 1.2 ? _up : _up.set( 0, 1, 0 ), sun.castShadow, 0.42 * Math.max( 0, 1 - ( vehicle.pos.y - gy - 0.6 ) / 8 ) );

	updateCockpit( dt );

	stage( 'audio' );
	if ( vehicle.impact > 0.15 && ! lastBang ) { audio.bang( vehicle.impact, vehicle.hitKind ); rumble( vehicle.impact, vehicle.impact, 160 ); }
	lastBang = vehicle.impact > 0.15;
	vehicle.impact *= Math.exp( - dt * 6 );
	// what the tyres sound like: wheelspin and lock-up, and the slide angle of a drift
	const slide = Math.max( Math.min( 1, Math.abs( vehicle.slide ) * 2 ) * ( vehicle.wheels.some( w => w.contact ) ? 1 : 0 ), ...vehicle.wheels.map( w => w.contact ? w.slide : 0 ) );
	audio.update( vehicle.rpm, vehicle.throttle, slide, Math.abs( vehicle.speed ), vehicle.boost, inMenu || !! game.cine, vehicle.wheels[ 2 ].contact ? vehicle.wheels[ 2 ].surf : 1 );
	audio.around( dt, vehicle.pos, vehicle.yaw, Math.abs( vehicle.speed ), inMenu || paused || audio.muted );
	{ const rev = vehicle.gear === - 1; car.setBrake( inMenu ? 0 : rev ? ctl.throttle : ctl.brake ); car.setReverse( ! inMenu && rev ? 1 : 0 ); }
	for ( const [ kind, k ] of vehicle.events ) {

		if ( inMenu ) break;
		if ( kind === 'shift' ) audio.shift( 1 );
		else if ( audio.synthOn() ) continue; // the engine voice hears the lift itself and makes the blow-off and the afterfire (audio.voiceEvent)
		else if ( kind === 'bov' ) audio.bov( k );
		else { audio.pop( k ); car.pop( k ); }

	}

	vehicle.events.length = 0;
	car.animate( dt );

	updateCamera( dt );
	sky.position.copy( camera.position );
	sky.material.uniforms.uTime.value += dt;
	updateShadows( dt );

	// behind the trip screen: a frame every so often is enough to compile the new shaders, the rest of the time builds the city
	stage( 'render' );
	if ( ! ( spawning && booted && ( ++ travelFrame % 8 ) ) ) present( scene, camera );
	stage( 'hud' );
	if ( ! spawning && ! inMenu ) { renderMinimap( dt ); updateStreet( dt ); }
	// the words on the light pillars (src/beacons.js): what each one is and what to do there
	if ( ! spawning && ! inMenu && ! mapOpen && ! paused && started && game.beacons ) beaconLabels.frame( camera, game.beacons.labelItems(), career.keyName(), dt ); else beaconLabels.hide();
	updateBadges( dt );
	if ( ! inMenu || menuView === 'settings' ) drawTacho(); // settings: the rev counter shows as a live preview

}

// ---------- boot ----------
selectCar( S.car );
// real car models: swap them in as soon as they have loaded
carModelsReady.then( n => { if ( ! n ) return; makeCar( S.car ); if ( showCar ) makeShowCar(); } );
openMenu();
requestAnimationFrame( loop );
if ( import.meta.env.DEV ) window.__tr = { lauluvaljak, vabaduse, skijump, stuntpark, game, vehicle, airport, vanasadam, harbour, structures, carMeet, cityCars, tabasalu, raceway, tickKnock, world, startGame, camera, S };
boot();

// test hooks
window.__game = { career, carOpen, secrets, smoke, shopSigns, ads, setTier: ( v, w ) => setTier( v, w ), openResults, malls, fuel, get hub() { return hub; }, showView, xp, structures, streets, layout, placeWidgets, game, startGame, get inMenu() { return inMenu; }, audio, renderer, scene, camera, sun, openMap, closeMap, teleport, big, mini, orbit, get mapOpen() { return mapOpen; }, vehicle, world, roads, facades, ctl, keys, skids, CAR_SPECS, S, selectCar, setPaused, cycle, get car() { return car; }, get spawning() { return spawning; }, get paused() { return paused; } };

// ---------- map faults (Martin, 11 Dec 2026): B or the pause menu's "Märgi kaardiviga" freezes the drive, takes a screenshot
// and the place (car, camera), and the form sends kind, severity and a note to D1 (POST /api/dev/mark, worker devmarks).
// Only accounts on the worker's ROBOT_USERS list see the key or the button. The list of faults is the page /map/dev/.
var devOn, devFor, devShot, devKind, devSev, devBusy; // var, no values: refreshAccount() may run devCheck() before this line
function devCheck() {

	const u = account.user || null;
	if ( u === devFor ) return;
	devFor = u;
	const set = v => { devOn = v; CTL.dev.on = v; $( 'p-dev' ).style.display = v ? '' : 'none'; };
	if ( ! u ) { set( false ); return; }
	account.devOk().then( v => { if ( devFor === u ) set( v ); } );

}

function devCapture() {

	present( scene, camera );
	const W = Math.min( 1280, canvasEl.width ), c = document.createElement( 'canvas' );
	c.width = W; c.height = Math.max( 1, Math.round( canvasEl.height * W / canvasEl.width ) );
	c.getContext( '2d' ).drawImage( canvasEl, 0, 0, c.width, c.height );
	const d = new THREE.Vector3(); camera.getWorldDirection( d );
	const r = v => Math.round( v * 100 ) / 100, p = vehicle.pos;
	devShot = { pic: c.toDataURL( 'image/jpeg', 0.8 ), x: r( p.x ), y: r( p.y ), z: r( p.z ), yaw: r( vehicle.yaw ),
		cam: { x: r( camera.position.x ), y: r( camera.position.y ), z: r( camera.position.z ), dx: r( d.x ), dy: r( d.y ), dz: r( d.z ), fov: camera.fov } };

}

function devPick( row, attr, v ) { for ( const b of $( row ).querySelectorAll( 'button' ) ) b.classList.toggle( 'on', b.dataset[ attr ] === String( v ) ); }

function devOpen() {

	if ( ! devOn || ! started || inMenu || spawning || mapOpen || photo || ( hub && hub.open ) ) return;
	devCapture();
	if ( ! paused ) setPaused( true );
	devKind = 'muu'; devSev = 2; devPick( 'dv-kind', 'k', devKind ); devPick( 'dv-sev', 's', devSev );
	$( 'dv-note' ).value = '';
	$( 'dv-pic' ).src = devShot.pic;
	const en = worldToEN( devShot.x, devShot.z );
	$( 'dv-where' ).textContent = `x ${devShot.x.toFixed( 0 )}  z ${devShot.z.toFixed( 0 )}  ·  E ${en.E.toFixed( 0 )}  N ${en.N.toFixed( 0 )}`;
	pauseView( 'dev', 'dv-save' );

}

async function devSave() {

	if ( ! devShot || devBusy ) return;
	devBusy = true; $( 'dv-save' ).disabled = true;
	try {

		await account.devMark( { ...devShot, kind: devKind, sev: devSev, note: $( 'dv-note' ).value.trim() } );
		devShot = null;
		setPaused( false );
		toast( t( 'Kaardiviga märgitud' ) );

	} catch ( e ) { toast( e.message || t( 'Ei saanud salvestada' ) ); }
	devBusy = false; $( 'dv-save' ).disabled = false;

}

for ( const b of $( 'dv-kind' ).querySelectorAll( 'button' ) ) b.onclick = () => { devKind = b.dataset.k; devPick( 'dv-kind', 'k', devKind ); };
for ( const b of $( 'dv-sev' ).querySelectorAll( 'button' ) ) b.onclick = () => { devSev = + b.dataset.s; devPick( 'dv-sev', 's', devSev ); };
$( 'dv-save' ).onclick = devSave;
$( 'dv-cancel' ).onclick = () => { devShot = null; setPaused( false ); };
$( 'p-dev' ).onclick = () => devOpen();
$( 'dv-note' ).onclick = () => $( 'dv-note' ).focus();
$( 'dv-note' ).onkeydown = e => {

	if ( e.code === 'Escape' || e.code === 'Tab' ) { e.target.blur(); e.preventDefault(); }
	else if ( ( e.code === 'Enter' || e.code === 'NumpadEnter' ) && ( e.ctrlKey || e.metaKey ) ) { e.preventDefault(); devSave(); }
	e.stopPropagation();

};

// /?goto=x,z[,yaw] (the "drive there" link of /map/dev/): the car starts at that place
{

	const g = new URLSearchParams( location.search ).get( 'goto' );
	const v = g ? g.split( ',' ).map( Number ) : null;
	if ( v && v.length >= 2 && v.every( Number.isFinite ) ) {

		const go = () => { if ( ! started || inMenu ) return setTimeout( go, 500 ); keepYaw = v.length > 2 ? v[ 2 ] : null; spawnAt( new THREE.Vector3( v[ 0 ], 0, v[ 1 ] ) ); };
		setTimeout( go, 500 );

	}

}

// robot 4 (src/robot.js): /?robot runs the street photo comparison in this tab; players never load it
if ( /[?&]robot\b/.test( location.search ) ) import( './robot.js' ).then( m => m.startRobot( window.__game ) );
