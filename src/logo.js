import * as THREE from 'three';
import LOGO from './logo-data.json';

// The Tallinn logo (the shield with the wavy blue bands, traced from Martin's picture into src/logo-data.json) as a slowly
// turning blue-and-white hologram: the hidden "TLN-märk" tokens. One shared geometry and material, so a hundred of them
// cost nothing. The colour of the logo is #0072CE.
const H = 2.9; // height of the shield in metres

const shapes = LOGO.polys.map( p => { const s = new THREE.Shape(); p.forEach( ( [ x, y ], i ) => i ? s.lineTo( x, y ) : s.moveTo( x, y ) ); return s; } );
const geo = new THREE.ExtrudeGeometry( shapes, { depth: 0.05, bevelEnabled: false, curveSegments: 1 } );
geo.translate( 0, 0, - 0.025 ); geo.scale( H, H, H );

const holo = new THREE.ShaderMaterial( {
	uniforms: { uTime: { value: 0 } },
	transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
	vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
		void main() { vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalize( normalMatrix * normal ); vV = normalize( - mv.xyz ); vY = position.y; gl_Position = projectionMatrix * mv; }`,
	// logo blue, scan lines that run up it, a bright band that sweeps up now and then, and a white rim where it is seen edge on
	fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vV; varying float vY;
		void main() {
			float f = pow( 1.0 - abs( dot( normalize( vN ), normalize( vV ) ) ), 2.0 );
			float scan = 0.78 + 0.22 * sin( vY * 34.0 - uTime * 3.5 );
			float sweep = smoothstep( 0.0, 1.0, 1.0 - abs( fract( uTime * 0.28 ) * 3.6 - 1.8 - vY ) * 2.2 );
			vec3 col = mix( vec3( 0.0, 0.447, 0.808 ), vec3( 0.80, 0.93, 1.0 ), clamp( f * 0.85 + sweep * 0.6, 0.0, 1.0 ) );
			gl_FragColor = vec4( col * ( 1.0 + sweep * 0.5 ), clamp( 0.74 * scan + f * 0.26 + sweep * 0.2, 0.0, 0.97 ) );
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
		}`,
} );

// white-blue outline of every piece
const edges = [];
for ( const p of LOGO.polys ) { const q = []; for ( let i = 0; i < p.length; i ++ ) { const a = p[ i ], b = p[ ( i + 1 ) % p.length ]; q.push( a[ 0 ] * H, a[ 1 ] * H, 0.03 * H, b[ 0 ] * H, b[ 1 ] * H, 0.03 * H, a[ 0 ] * H, a[ 1 ] * H, - 0.03 * H, b[ 0 ] * H, b[ 1 ] * H, - 0.03 * H ); } edges.push( ...q ); }
const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute( 'position', new THREE.Float32BufferAttribute( edges, 3 ) );
const lineMat = new THREE.LineBasicMaterial( { color: 0xd8efff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false } );

// the glow: a soft blue-white disc that always faces the camera, and a ring of light on the road under it
const glowTex = ( () => {

	const c = document.createElement( 'canvas' ); c.width = c.height = 128;
	const x = c.getContext( '2d' ), g = x.createRadialGradient( 64, 64, 0, 64, 64, 64 );
	g.addColorStop( 0, 'rgba(235,247,255,0.85)' ); g.addColorStop( 0.25, 'rgba(70,165,255,0.5)' ); g.addColorStop( 0.6, 'rgba(0,114,206,0.16)' ); g.addColorStop( 1, 'rgba(0,114,206,0)' );
	x.fillStyle = g; x.fillRect( 0, 0, 128, 128 );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; return t;

} )();
const glowMat = new THREE.SpriteMaterial( { map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, opacity: 0.85 } );
const ringGeo = new THREE.RingGeometry( 1.15, 1.4, 40 ).rotateX( - Math.PI / 2 );
const ringMat = new THREE.MeshBasicMaterial( { color: 0x49a9ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide } );
const beamGeo = new THREE.CylinderGeometry( 0.05, 0.05, 1.6, 6, 1, true ).translate( 0, 0.8, 0 );

export const HOLO_HEIGHT = 2.2; // the middle of the shield above the road

// a token: group.userData.holo is the part that turns and bobs. Positioned by the caller at the road.
export function makeLogoToken() {

	const g = new THREE.Group(), h = new THREE.Group();
	h.add( new THREE.Mesh( geo, holo ), new THREE.LineSegments( lineGeo, lineMat ) );
	const s = new THREE.Sprite( glowMat ); s.scale.set( 6.5, 6.5, 1 ); h.add( s );
	h.position.y = HOLO_HEIGHT;
	const ring = new THREE.Mesh( ringGeo, ringMat ); ring.position.y = 0.12;
	const beam = new THREE.Mesh( beamGeo, ringMat );
	g.add( h, ring, beam );
	g.userData.holo = h;
	g.traverse( m => { m.userData.sh = 1; m.renderOrder = 9; m.frustumCulled = false; } );
	return g;

}

export const logoTime = t => { holo.uniforms.uTime.value = t; };
