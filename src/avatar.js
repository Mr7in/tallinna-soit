// Player avatars: a cartoon racing driver put together from vector parts (Dec 2026, Martin: the abstract squiggles were a mess).
// One number picks every part, so the same number always draws the same face:
//   background (8) x pattern (7) x head (5) x skin (6) x ears (4) x eyes (7) x brows (6) x nose (4) x mouth (7) x hair (11) x hair colour (10)
//   x facial hair (5) x headgear (8) x eyewear (5) x team colours (10) x suit (6) x cheek detail (5): billions of drivers.
// A new part is one more entry in its list. Adding one reshuffles who gets which face, so do it in batches, not weekly.
// Everything is drawn on a 96 x 96 grid: face centre x = 48, eyes y = 46, mouth y = 59, the suit fills the bottom.

const K = '#14171c'; // the outline, the same ink as the menu
const O = `stroke="${K}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
const L = ( w = 2.4 ) => `fill="none" stroke="${K}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

const BG = [ '#31506e', '#6e3a34', '#6b5a2c', '#2f5c45', '#4a3f6b', '#3a414d', '#2c5a62', '#6b4530' ];
const SKIN = [ '#f6d3b3', '#ecbc94', '#d9a070', '#b97b50', '#8d5a3b', '#6e452e' ];
const HAIRC = [ '#1b1b1f', '#1b1b1f', '#4a2f1d', '#4a2f1d', '#8a5a2b', '#d9a441', '#c2502a', '#b9bec7', '#5aa9e6', '#e05a9c' ];
const TEAMS = [ [ '#e0442e', '#eef0f2' ], [ '#2f6fd0', '#f4c27a' ], [ '#1f8a5b', '#eef0f2' ], [ '#ef8a3c', '#14171c' ], [ '#22262e', '#f4c27a' ],
	[ '#eef0f2', '#e0442e' ], [ '#5aa9e6', '#1f2f5a' ], [ '#f2c230', '#14171c' ], [ '#7a4fd0', '#b8f070' ], [ '#e05a9c', '#eef0f2' ] ];

// head: outline, half width at ear height, how much wider or narrower hair and hats sit than on the round head
const HEADS = [
	{ d: 'M28 46C28 32 36 24 48 24C60 24 68 32 68 46C68 59 60 68 48 68C36 68 28 59 28 46Z', hw: 20, s: 1 }, // round
	{ d: 'M30 46C30 32 37 22 48 22C59 22 66 32 66 46C66 60 59 70 48 70C37 70 30 60 30 46Z', hw: 18, s: .92 }, // long
	{ d: 'M28 40C28 28 36 23 48 23C60 23 68 28 68 40V54C68 62 62 69 48 69C34 69 28 62 28 54Z', hw: 20, s: 1 }, // square jaw
	{ d: 'M28 40C28 28 36 23 48 23C60 23 68 28 68 40C68 54 58 70 48 70C38 70 28 54 28 40Z', hw: 19.4, s: 1 }, // pointed chin
	{ d: 'M26 45C26 31 36 24 48 24C60 24 70 31 70 45C70 60 60 68 48 68C36 68 26 60 26 45Z', hw: 22, s: 1.1 }, // wide
];

// hair: back = behind the head, front = over the forehead; hat = the back part still shows under a cap or a beanie
const CROP = 'M28 40C27 26 36 19 48 19C60 19 69 26 68 40C64 33 58 30 48 30C38 30 32 33 28 40Z';
const HAIR = [
	{}, // bald
	{ front: CROP },
	{ front: 'M28 40C26 28 32 20 42 19C46 12 60 12 66 20C70 26 69 34 68 40C64 32 56 28 44 30C36 31 31 34 28 40Z' }, // quiff
	{ front: 'M42 31C40 18 44 10 48 9C52 10 56 18 54 31Z', fuzz: CROP }, // mohawk over shaved sides
	{ back: 'M24 44C22 24 34 16 48 16C62 16 74 24 72 44V72C72 76 66 78 62 76H34C30 78 24 76 24 72Z', front: 'M28 42C28 28 36 21 48 21C60 21 68 28 68 42C62 34 56 31 48 34C42 31 34 34 28 42Z', hat: 1 }, // long
	{ back: 'M40 14A8 8 0 1 1 56 14A8 8 0 1 1 40 14Z', front: CROP }, // bun
	{ back: 'M24 40C18 30 24 16 36 15C42 8 56 8 62 15C74 16 78 30 72 40C74 46 70 50 68 48V40H28V48C26 50 22 46 24 40Z', front: CROP }, // curls
	{ front: 'M27 42C25 27 35 18 49 18C62 18 71 27 69 42C66 35 60 30 52 29C44 34 34 34 29 31C28 35 27 38 27 42Z' }, // side part
	{ front: 'M28 40L26 26L33 30L34 17L41 25L46 12L51 24L58 14L60 26L68 20L67 32L68 40C64 33 58 30 48 30C38 30 32 33 28 40Z' }, // spikes
	{ back: 'M64 28C78 28 84 44 79 62C76 54 71 47 64 45Z', front: CROP, hat: 1 }, // ponytail
	{ back: 'M25 44C23 24 35 17 48 17C61 17 73 24 71 44V60C71 64 66 64 66 60V40H30V60C30 64 25 64 25 60Z', front: 'M28 40C28 27 36 21 48 21C60 21 68 27 68 40C60 36 36 36 28 40Z', hat: 1 }, // bob
];

const pick = ( r, list ) => list[ Math.floor( r() * list.length ) ];
// a weighted choice: [ weight of 0, weight of 1, ... ] -> index
const roll = ( r, w ) => { let x = r() * w.reduce( ( a, b ) => a + b, 0 ); for ( let i = 0; i < w.length; i ++ ) if ( ( x -= w[ i ] ) < 0 ) return i; return 0; };
const flip = ( d ) => `<g transform="translate(96 0) scale(-1 1)">${d}</g>`; // mirror a left part to the right

function background( r, bg ) {

	const lt = 'fill="#fff" fill-opacity=".1"', dk = `fill="${K}" fill-opacity=".2"`;
	let o = `<rect width="96" height="96" fill="${bg}"/>`;
	switch ( Math.floor( r() * 7 ) ) {

		case 1: for ( let y = 0; y < 2; y ++ ) for ( let x = 0; x < 8; x ++ ) if ( ( x + y ) % 2 ) o += `<rect x="${x * 12}" y="${y * 12}" width="12" height="12" ${dk}/>`; else o += `<rect x="${x * 12}" y="${y * 12}" width="12" height="12" ${lt}/>`; break; // chequered flag
		case 2: o += `<path d="M-4 56L56 -4H74L-4 74ZM-4 90L90 -4H100L-4 100Z" ${lt}/><path d="M30 100L100 30V46L46 100Z" ${dk}/>`; break; // livery stripes
		case 3: for ( let i = 0; i < 8; i += 2 ) { const a = i * Math.PI / 4 + .3, b = a + Math.PI / 4; o += `<path d="M48 50L${( 48 + 90 * Math.cos( a ) ).toFixed( 1 )} ${( 50 + 90 * Math.sin( a ) ).toFixed( 1 )}L${( 48 + 90 * Math.cos( b ) ).toFixed( 1 )} ${( 50 + 90 * Math.sin( b ) ).toFixed( 1 )}Z" ${lt}/>`; } break; // rays
		case 4: for ( let y = 6; y < 96; y += 12 ) for ( let x = ( y % 24 === 6 ? 6 : 12 ); x < 96; x += 12 ) o += `<circle cx="${x}" cy="${y}" r="1.7" ${lt}/>`; break; // dots
		case 5: o += `<circle cx="48" cy="46" r="36" ${lt}/>`; break; // a disc behind the head
		case 6: o += `<path d="M0 14H58V19H0ZM30 27H96V31H30ZM0 40H22V44H0ZM70 52H96V57H70ZM0 64H16V68H0Z" ${lt}/>`; break; // speed lines

	}
	return o;

}

function suit( r, P, S, skin ) {

	const body = 'M14 97C14 82 26 76 38 75H58C70 76 82 82 82 97Z';
	let o = `<path d="${body}" fill="${P}"/>`;
	switch ( Math.floor( r() * 6 ) ) {

		case 1: o += `<path d="M48 80V97" ${L( 1.8 )}/>`; break; // zip
		case 2: o += `<path d="M24 80.5L31 77.5L36 97H27ZM72 80.5L65 77.5L60 97H69Z" fill="${S}"/>`; break; // shoulder stripes
		case 3: o += `<path d="M17 87H79L81 93H15Z" fill="${S}"/>`; break; // chest band
		case 4: o += `<path d="M42.5 78H46.5V97H42.5ZM49.5 78H53.5V97H49.5Z" fill="${S}"/>`; break; // racing stripes
		case 5: o += `<rect x="25" y="84" width="10" height="5.5" rx="1.2" fill="#eef0f2" stroke="${K}" stroke-width="1"/><circle cx="66" cy="86.5" r="3.4" fill="${S}" stroke="${K}" stroke-width="1"/><path d="M48 80V97" ${L( 1.8 )}/>`; break; // sponsor patches

	}
	o += `<path d="${body}" fill="none" ${O}/>`;
	o += `<path d="M40.5 60H55.5V75C55.5 79.5 40.5 79.5 40.5 75Z" fill="${skin}" ${O}/><path d="M41.7 66C45 70 51 70 54.3 66V69.5C51 72.5 45 72.5 41.7 69.5Z" fill="${K}" fill-opacity=".16"/>`; // neck and the chin's shadow
	return o + `<path d="M37.5 73C42 78.5 54 78.5 58.5 73L61.5 77.5C55 84.5 41 84.5 34.5 77.5Z" fill="${S}" ${O}/>`; // collar

}

function ears( r, H, skin ) {

	const kind = Math.floor( r() * 4 ), ring = r() < .14, x = 48 - H.hw - .5;
	const [ rx, ry ] = [ [ 4.2, 5 ], [ 3, 3.6 ], [ 5.4, 6.2 ], [ 4.4, 5 ] ][ kind ];
	let e = kind === 3
		? `<path d="M${x + 3} 52C${x - 3} 52 ${x - 5} 46 ${x - 6} 37C${x - 1} 39 ${x + 2} 41 ${x + 4} 43Z" fill="${skin}" ${O}/>` // pointed
		: `<ellipse cx="${x}" cy="47" rx="${rx}" ry="${ry}" fill="${skin}" ${O}/><path d="M${x - rx * .35} ${47 - ry * .4}Q${x + rx * .2} 47 ${x - rx * .35} ${47 + ry * .4}" ${L( 1.3 )} stroke-opacity=".45"/>`;
	const left = e + ( ring ? `<circle cx="${x - 1.5}" cy="${47 + ry + 1.2}" r="1.9" fill="none" stroke="#f4c27a" stroke-width="1.5"/>` : '' );
	return left + flip( e );

}

function eye( kind, x, right, dark ) {

	// on dark skin a bare dot disappears, so it gets the white of the eye around it
	if ( dark && ( kind === 0 || kind === 4 || ( kind === 5 && ! right ) ) ) return `<ellipse cx="${x}" cy="46" rx="3.9" ry="${kind === 4 ? 4.8 : 4.2}" fill="#fff" stroke="${K}" stroke-width="1.5"/><circle cx="${x}" cy="46.2" r="2.3" fill="${K}"/><circle cx="${x + .9}" cy="45.2" r=".8" fill="#fff"/>`;
	const y = 46, glint = `<circle cx="${x + 1}" cy="${y - 1.1}" r=".9" fill="#fff"/>`, arc = `<path d="M${x - 4} ${y + 1.2}Q${x} ${y - 4.2} ${x + 4} ${y + 1.2}" ${L()}/>`;
	switch ( kind ) {

		case 1: return `<ellipse cx="${x}" cy="${y}" rx="4.2" ry="4.8" fill="#fff" stroke="${K}" stroke-width="1.7"/><circle cx="${x + .5}" cy="${y + .5}" r="2.3" fill="${K}"/><circle cx="${x + 1.4}" cy="${y - .5}" r=".8" fill="#fff"/>`; // big
		case 2: return `<path d="M${x - 3.5} ${y - .4}A3.5 3.8 0 0 0 ${x + 3.5} ${y - .4}Z" fill="${K}"/><path d="M${x - 4.6} ${y - .6}H${x + 4.6}" ${L( 2 )}/>`; // half shut, cool
		case 3: return arc; // laughing
		case 4: return `<ellipse cx="${x}" cy="${y}" rx="2.5" ry="3.7" fill="${K}"/>${glint}`; // tall
		case 5: return right ? arc : `<circle cx="${x}" cy="${y}" r="2.8" fill="${K}"/>${glint}`; // wink
		case 6: return `<path d="M${x - 4.7} ${y}Q${x} ${y - 4.6} ${x + 4.7} ${y}Q${x} ${y + 3.6} ${x - 4.7} ${y}Z" fill="#fff" stroke="${K}" stroke-width="1.7" stroke-linejoin="round"/><circle cx="${x}" cy="${y - .2}" r="2" fill="${K}"/>`; // narrowed
		default: return `<circle cx="${x}" cy="${y}" r="2.8" fill="${K}"/>${glint}`; // dots

	}

}

function brows( kind ) {

	// drawn for the left eye (x = 39.5), mirrored for the right; kind 5 lifts only one
	const b = [ '', 'M35.5 40H43.5', 'M35 38.6L44 41.2', 'M35.2 40.6Q39.5 36.6 43.8 40.2', 'M35.5 40H43.5', 'M35.2 39.6Q39.5 35.2 43.8 39' ][ kind ];
	if ( ! b ) return '';
	const w = kind === 4 ? 3.6 : 2.4;
	return `<path d="${b}" ${L( w )}/>` + flip( `<path d="${kind === 5 ? 'M35.5 40.4H43.5' : b}" ${L( w )}/>` );

}

function nose( kind ) {

	return [ `<path d="M47 49.5Q51.5 53 47 54.5" ${L( 2 )}/>`, `<path d="M45.6 53.4Q48 55.4 50.4 53.4" ${L( 2 )}/>`, `<ellipse cx="48" cy="53" rx="2.6" ry="1.9" fill="${K}" fill-opacity=".22"/>`, `<path d="M48 48.5L50.6 54H47" ${L( 2 )}/>` ][ kind ];

}

function mouth( kind ) {

	switch ( kind ) {

		case 1: return `<path d="M41 57.2H55C55 64.4 41 64.4 41 57.2Z" fill="#fff" ${O}/>`; // grin
		case 2: return `<path d="M43 60.4Q50 62.4 55 56.6" ${L()}/>`; // smirk
		case 3: return `<path d="M43.2 59.6H52.8" ${L()}/>`; // straight
		case 4: return `<ellipse cx="48" cy="59.8" rx="3.3" ry="3.7" fill="#5b1f1f" ${O}/>`; // oh
		case 5: return `<path d="M40.5 56.6H55.5C55.5 66 40.5 66 40.5 56.6Z" fill="#5b1f1f" ${O}/><path d="M42.4 57.8H53.6V59.6H42.4Z" fill="#fff"/>`; // laugh
		case 6: return `<path d="M42 58Q48 63.6 54 58" ${L()}/><path d="M46.4 60.8H51V63A2.3 2.3 0 0 1 46.4 63Z" fill="#e0707a" stroke="${K}" stroke-width="1.4" stroke-linejoin="round"/>`; // tongue out
		default: return `<path d="M42 58Q48 64 54 58" ${L()}/>`; // smile

	}

}

function whiskers( kind, c ) {

	const f = `fill="${c}" ${O}`;
	return [ '',
		`<path d="M41 55.6C44 53 47 54 48 55C49 54 52 53 55 55.6C52 57.6 49 57 48 56.3C47 57 44 57.6 41 55.6Z" ${f}/>`, // moustache
		`<path d="M43.5 63C46 62 50 62 52.5 63C52.5 66 50.4 68 48 68C45.6 68 43.5 66 43.5 63Z" ${f}/>`, // goatee
		`<path d="M27 49C27.5 62 36 72 48 72C60 72 68.5 62 69 49C65 53.5 60 55 56 54C52 52.4 44 52.4 40 54C36 55 31 53.5 27 49Z" ${f}/>`, // full beard, it makes its own chin
		`<path d="M38 55C42 52 46 54 48 55.2C50 54 54 52 58 55C59 52.6 60 52 60.5 51C61 56 57 58.6 52 57.6C50 57 49 56.6 48 56.3C47 56.6 46 57 44 57.6C39 58.6 35 56 35.5 51C36 52 37 52.6 38 55Z" ${f}/>`, // handlebar
	][ kind ];

}

function cheeks( kind ) {

	return [ '',
		'<circle cx="36.5" cy="54" r="3.5" fill="#e0442e" fill-opacity=".28"/><circle cx="59.5" cy="54" r="3.5" fill="#e0442e" fill-opacity=".28"/>', // blush
		`<g fill="${K}" fill-opacity=".4"><circle cx="35" cy="52.6" r=".8"/><circle cx="37.6" cy="54" r=".8"/><circle cx="35.4" cy="55.4" r=".8"/><circle cx="61" cy="52.6" r=".8"/><circle cx="58.4" cy="54" r=".8"/><circle cx="60.6" cy="55.4" r=".8"/></g>`, // freckles
		`<g transform="rotate(-24 59 54)"><rect x="54.6" y="52" width="9" height="4" rx="1.6" fill="#f4ead8" stroke="${K}" stroke-width="1.1"/><path d="M58 52.6V55.4M60.2 52.6V55.4" ${L( .8 )} stroke-opacity=".4"/></g>`, // a plaster
		`<path d="M33.4 53.4Q36.4 50.6 39.6 52.2Q38.6 55.4 35.2 56Q32.8 56 33.4 53.4Z" fill="${K}" fill-opacity=".5"/><circle cx="40.6" cy="55.8" r=".9" fill="${K}" fill-opacity=".5"/>`, // an oil smudge from the pit
	][ kind ];

}

function eyewear( kind, P, S, arms ) {

	switch ( kind ) {

		case 1: return ( arms ? `<path d="M36 44.6H29M60 44.6H67" ${L( 2 )}/>` : '' ) + `<path d="M35.6 42.4H46.4V47.4C46.4 49.6 44.8 51 42.6 51H39.4C37.2 51 35.6 49.6 35.6 47.4ZM49.6 42.4H60.4V47.4C60.4 49.6 58.8 51 56.6 51H53.4C51.2 51 49.6 49.6 49.6 47.4Z" fill="${K}" ${O}/><path d="M46.4 44H49.6" ${L( 2 )}/><path d="M37.6 44.6L40.4 44.6M51.6 44.6L54.4 44.6" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="1.3" stroke-linecap="round"/>`; // sunglasses
		case 2: return ( arms ? `<path d="M36.4 43.6H29M59.6 43.6H67" fill="none" stroke="#f4c27a" stroke-width="1.5" stroke-linecap="round"/>` : '' ) + `<path d="M36.4 42.6H46.8C47.4 48.6 45.4 52.2 42 52.2C38.6 52.2 35.8 48.6 36.4 42.6ZM49.2 42.6H59.6C60.2 48.6 57.4 52.2 54 52.2C50.6 52.2 48.6 48.6 49.2 42.6Z" fill="#2c3a4a" stroke="#f4c27a" stroke-width="1.6" stroke-linejoin="round"/><path d="M46.8 43.2H49.2M46.6 45.4Q48 44.4 49.4 45.4" fill="none" stroke="#f4c27a" stroke-width="1.3"/><path d="M38.6 44.8L41.4 44.8M51.4 44.8L54.2 44.8" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.2" stroke-linecap="round"/>`; // aviators
		case 3: return ( arms ? `<path d="M34 45.4H29M62 45.4H67" ${L( 1.8 )}/>` : '' ) + `<circle cx="39.6" cy="46" r="5.6" fill="#fff" fill-opacity=".2" stroke="${K}" stroke-width="2"/><circle cx="56.4" cy="46" r="5.6" fill="#fff" fill-opacity=".2" stroke="${K}" stroke-width="2"/><path d="M45.2 45.4Q48 43.8 50.8 45.4" ${L( 1.8 )}/>`; // round glasses
		case 4: return ( arms ? `<path d="M27.6 42.6H68.4V49.4H27.6Z" fill="${S}" ${O}/>` : '' ) + `<path d="M34 40.4H62C65 40.4 67 42.6 67 46C67 50.6 63.4 53 59 53C54 53 51.6 50.6 48 50.6C44.4 50.6 42 53 37 53C32.6 53 29 50.6 29 46C29 42.6 31 40.4 34 40.4Z" fill="${P}" ${O}/><path d="M35 43H45.6C46.6 47 45 50.4 41 50.4C36 50.4 32 49 32 46C32 44.2 33.4 43 35 43ZM61 43H50.4C49.4 47 51 50.4 55 50.4C60 50.4 64 49 64 46C64 44.2 62.6 43 61 43Z" fill="#ffd89a" fill-opacity=".5" stroke="${K}" stroke-width="1.4"/>`; // racing goggles
		default: return '';

	}

}

// the same picture for the same number, every time
export function avatarSVG( n ) {

	let a = Math.imul( ( n >>> 0 ) ^ 0x9E3779B9, 2654435761 ) >>> 0;
	const r = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul( a ^ a >>> 15, 1 | a ); t = t + Math.imul( t ^ t >>> 7, 61 | t ) ^ t; return ( ( t ^ t >>> 14 ) >>> 0 ) / 4294967296; };

	const bg = pick( r, BG ), H = pick( r, HEADS ), skin = pick( r, SKIN ), [ P, S ] = pick( r, TEAMS );
	const hair = HAIR[ Math.floor( r() * HAIR.length ) ], hc = pick( r, HAIRC );
	// headgear: 0 none, 1 cap, 2 cap worn backwards, 3 open helmet, 4 helmet with the visor up, 5 pit headset, 6 beanie, 7 balaclava
	const gear = roll( r, [ 34, 14, 8, 12, 10, 9, 7, 6 ] ), helmet = gear === 3 || gear === 4, hood = gear === 7, hat = gear === 1 || gear === 2 || gear === 6;
	const ek = Math.floor( r() * 7 ), bk = Math.floor( r() * 6 ), nk = Math.floor( r() * 4 ), mk = Math.floor( r() * 7 );
	const wk = roll( r, [ 58, 12, 8, 12, 10 ] ), ck = roll( r, [ 50, 14, 14, 10, 12 ] );
	let gk = roll( r, [ 55, 14, 10, 12, 9 ] ); if ( hood && gk && gk !== 4 ) gk = 0;
	const fit = d => H.s === 1 ? d : `<g transform="translate(48 0) scale(${H.s} 1) translate(-48 0)">${d}</g>`; // hair and hats follow the head's width
	const hf = `fill="${hc}" ${O}`, dark = SKIN.indexOf( skin ) >= 4;

	let o = `<svg viewBox="0 0 96 96" aria-hidden="true">` + background( r, bg );
	if ( hair.back && ! helmet && ! hood && ( ! hat || hair.hat ) ) o += fit( `<path d="${hair.back}" ${hf}/>` );
	o += suit( r, P, S, skin );
	if ( ! helmet && ! hood ) o += ears( r, H, skin ); else r(), r(), r();
	o += `<path d="${H.d}" fill="${skin}" ${O}/>`;

	if ( hood ) {

		const c = pick( r, [ '#eef0f2', '#eef0f2', P, '#22262e' ] );
		o += `<path d="M39 64H57V76C57 80.5 39 80.5 39 76Z" fill="${c}"/>` + fit( `<path fill-rule="evenodd" d="M25.5 46C25.5 28 35 20.5 48 20.5C61 20.5 70.5 28 70.5 46C70.5 62 60 72.5 48 72.5C36 72.5 25.5 62 25.5 46ZM32 46C32 50.6 39 54 48 54C57 54 64 50.6 64 46C64 41.4 57 38 48 38C39 38 32 41.4 32 46Z" fill="${c}" ${O}/><path d="M48 21V37.6M48 54.4V72" ${L( 1.2 )} stroke-opacity=".35"/>` );
		o += eye( ek, 39.5, 0, dark ) + eye( ek, 56.5, 1, dark ) + brows( bk );

	} else {

		r();
		if ( wk === 3 ) o += whiskers( 3, hc );
		o += cheeks( ck ) + eye( ek, 39.5, 0, dark ) + eye( ek, 56.5, 1, dark ) + brows( bk ) + nose( nk );
		if ( wk && wk !== 3 ) o += whiskers( wk, hc );
		o += mouth( mk );

	}

	if ( ! helmet && ! hood ) {

		if ( hat ) { if ( hair.front || hair.fuzz ) o += fit( `<path d="M28 37H31.4V45.6C29.4 45.6 28 43.6 28 41.6Z" ${hf}/>` + flip( `<path d="M28 37H31.4V45.6C29.4 45.6 28 43.6 28 41.6Z" ${hf}/>` ) ); }
		else o += fit( ( hair.fuzz ? `<path d="${hair.fuzz}" fill="${hc}" fill-opacity=".38"/>` : '' ) + ( hair.front ? `<path d="${hair.front}" ${hf}/>` : '' ) );

	}

	switch ( gear ) {

		case 1: o += fit( `<path d="M27 37.6C26 22 36 15.5 48 15.5C60 15.5 70 22 69 37.6Z" fill="${P}" ${O}/><path d="M43.6 16C46.4 15.3 49.6 15.3 52.4 16L53.4 37.6H42.6Z" fill="${S}"/><path d="M27 37.6C26 22 36 15.5 48 15.5C60 15.5 70 22 69 37.6" ${L()}/><circle cx="48" cy="15.6" r="2" fill="${S}" stroke="${K}" stroke-width="1.2"/><path d="M26 33.4H64C73 33.4 81 35.6 82.6 39.2C83 40.8 81 41.2 79 40.6C66 37.6 40 37.8 26 38.8C24.4 38.8 24.4 33.4 26 33.4Z" fill="${P}" ${O}/>` ); break;
		case 2: o += fit( `<path d="M27 38C26 22 36 15.5 48 15.5C60 15.5 70 22 69 38Z" fill="${P}" ${O}/><path d="M39.4 38C40.4 30.6 55.6 30.6 56.6 38Z" fill="${skin}" ${O}/><path d="M40.6 33.2Q48 28.6 55.4 33.2" fill="none" stroke="${S}" stroke-width="2.2" stroke-linecap="round"/><circle cx="48" cy="15.6" r="2" fill="${S}" stroke="${K}" stroke-width="1.2"/>` ); break;
		case 3: case 4:
			o += `<path fill-rule="evenodd" d="M21 46C21 26 32 14 48 14C64 14 75 26 75 46C75 60 68 72 56 74.5H40C28 72 21 60 21 46ZM31 40C31 35.4 35 33 40 33H56C61 33 65 35.4 65 40V54C65 60 60 64.6 54 64.6H42C36 64.6 31 60 31 54Z" fill="${P}" ${O}/>`;
			o += `<path d="M42.4 15C46 14 50 14 53.6 15V32H42.4Z" fill="${S}"/><path d="M23.4 56H31.6M64.4 56H72.6" fill="none" stroke="${S}" stroke-width="3.4"/><path d="M21 46C21 26 32 14 48 14C64 14 75 26 75 46C75 60 68 72 56 74.5H40C28 72 21 60 21 46Z" ${L()}/>`;
			if ( gear === 4 ) o += `<path d="M24.6 36.6C25.6 22.6 70.4 22.6 71.4 36.6L66 34.4C60 28.6 36 28.6 30 34.4Z" fill="#9fd3ff" fill-opacity=".9" ${O}/><path d="M33 29.4Q40 25.6 47 25.6" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.5" stroke-linecap="round"/><circle cx="24.4" cy="40" r="2.3" fill="${S}" stroke="${K}" stroke-width="1.3"/><circle cx="71.6" cy="40" r="2.3" fill="${S}" stroke="${K}" stroke-width="1.3"/>`;
			break;
		case 5: o += `<path d="M26.4 44C24.4 13 71.6 13 69.6 44" fill="none" stroke="${K}" stroke-width="6.4" stroke-linecap="round"/><path d="M26.4 44C24.4 13 71.6 13 69.6 44" fill="none" stroke="#5a6270" stroke-width="2.6" stroke-linecap="round"/><rect x="${48 - H.hw - 7.5}" y="39.5" width="9.5" height="15.5" rx="4.2" fill="${P}" ${O}/><rect x="${48 + H.hw - 2}" y="39.5" width="9.5" height="15.5" rx="4.2" fill="${P}" ${O}/><path d="M${48 - H.hw - 3} 55C${48 - H.hw - 3} 66 34 67.6 40 64.6" ${L( 2 )}/><ellipse cx="41.4" cy="64" rx="3.2" ry="2.4" fill="${K}"/>`; break;
		case 6: o += fit( `<path d="M27 35C26 21 36 15 48 15C60 15 70 21 69 35Z" fill="${P}" ${O}/><circle cx="48" cy="12.6" r="5.2" fill="${S}" ${O}/><rect x="25" y="29.6" width="46" height="8.6" rx="3.6" fill="${S}" ${O}/><path d="M33 31.4V36.4M40.5 31.4V36.4M48 31.4V36.4M55.5 31.4V36.4M63 31.4V36.4" ${L( 1.1 )} stroke-opacity=".4"/>` ); break;

	}

	return o + eyewear( gk, P, S, ! helmet && ! hood ) + '</svg>';

}

// A signed-in player gets the face their name hashes to (the same on every device), a guest a random one kept on the device.
export function avatarOf( user, store ) {

	if ( user ) { let h = 2166136261; for ( const ch of user.toLowerCase() ) h = Math.imul( h ^ ch.codePointAt( 0 ), 16777619 ) >>> 0; return h; }
	let n = store.get( 'avatar', - 1 );
	if ( ! ( n >= 0 ) ) { n = Math.floor( Math.random() * 4294967296 ); store.set( 'avatar', n ); }
	return n;

}
