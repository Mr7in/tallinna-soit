import * as THREE from 'three';
import DATA from './signs-data.json';
import { stagger } from './reveal.js';
import { nextIdle } from './idle.js';

// Town signs and distance boards at the Tallinn city limit (scripts/street/build-signs.py: where OpenStreetMap's main roads
// cross the city boundary). t 0: the white TALLINN sign for traffic coming in, 1: the same struck through in red for
// traffic leaving, 2: a blue board with road distances on the numbered main roads. Each stands on the right-hand verge and
// faces the traffic it is for (yaw = the way that traffic drives). A few dozen in all, built when the car comes near.

const NEAR = 900, FAR = 1600;

function face( w, h, draw ) {

	const c = document.createElement( 'canvas' ); c.width = 512; c.height = Math.round( 512 * h / w );
	const g = c.getContext( '2d' ); draw( g, c.width, c.height );
	const t = new THREE.CanvasTexture( c ); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
	return new THREE.MeshBasicMaterial( { map: t } );

}

function townFace( name, end ) {

	return face( 1.9, 0.6, ( g, W, H ) => {

		g.fillStyle = '#f4f4f1'; g.fillRect( 0, 0, W, H );
		g.strokeStyle = '#111'; g.lineWidth = 10; g.strokeRect( 9, 9, W - 18, H - 18 );
		g.fillStyle = '#111'; g.font = `700 ${Math.round( H * 0.56 )}px Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
		g.fillText( name, W / 2, H * 0.54 );
		if ( end ) { g.strokeStyle = '#d2201c'; g.lineWidth = 14; g.beginPath(); g.moveTo( 16, H - 16 ); g.lineTo( W - 16, 16 ); g.stroke(); }

	} );

}

function boardFace( rows, w, h ) {

	return face( w, h, ( g, W, H ) => {

		g.fillStyle = '#0c4da2'; g.fillRect( 0, 0, W, H );
		g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect( 8, 8, W - 16, H - 16 );
		const rh = ( H - 28 ) / rows.length;
		g.fillStyle = '#fff'; g.font = `700 ${Math.round( rh * 0.66 )}px Arial, Helvetica, sans-serif`; g.textBaseline = 'middle';
		rows.forEach( ( [ name, km ], i ) => {

			const y = 14 + rh * ( i + 0.54 );
			g.textAlign = 'left'; g.fillText( name, 34, y );
			g.textAlign = 'right'; g.fillText( String( km ), W - 34, y );

		} );

	} );

}

export class Signs {

	constructor( world, scene ) {

		this.world = world;
		this.group = new THREE.Group();
		scene.add( this.group );
		this.items = DATA.map( d => ( { d, state: 0, mesh: null } ) );
		this.metal = new THREE.MeshStandardMaterial( { color: 0x9a9da0, roughness: 0.5, metalness: 0.6 } );
		this.back = new THREE.MeshStandardMaterial( { color: 0x8d9093, roughness: 0.7 } );

	}

	update( x, z ) {

		for ( const it of this.items ) {

			const d = Math.hypot( x - it.d.x, z - it.d.z );
			if ( it.state === 0 && d < NEAR ) {

				it.state = 1;
				const [ tx, ty ] = this.world.tileKey( it.d.x + 542000, - it.d.z + 6589000 );
				this.world.loadTerrain( tx, ty ).then( nextIdle ).then( () => this.build( it ) ).catch( () => { it.state = 0; } );

			}

			if ( it.mesh ) it.mesh.visible = d < FAR;

		}

	}

	build( it ) {

		const d = it.d, board = d.t === 2;
		const w = board ? 3.4 : 1.9, h = board ? 0.3 + 0.52 * d.rows.length : 0.6, low = board ? 2.0 : 1.7;
		const g = new THREE.Group();
		const mat = board ? boardFace( d.rows, w, h ) : townFace( 'TALLINN', d.t === 1 );
		const f = new THREE.Mesh( new THREE.PlaneGeometry( w, h ), mat );
		f.position.set( 0, low + h / 2, 0.04 );
		const b = new THREE.Mesh( new THREE.BoxGeometry( w, h, 0.05 ), this.back );
		b.position.set( 0, low + h / 2, 0 );
		g.add( f, b );
		for ( const sx of [ - w / 2 + 0.25, w / 2 - 0.25 ] ) {

			const p = new THREE.Mesh( new THREE.CylinderGeometry( 0.04, 0.04, low + h + 0.5, 8 ), this.metal );
			p.position.set( sx, ( low + h - 0.5 ) / 2, - 0.06 ); p.castShadow = true;
			g.add( p );

		}

		b.castShadow = true;
		// the face (+z of the group) looks back at the traffic that drives along yaw
		g.rotation.y = d.yaw + Math.PI;
		g.position.set( d.x, this.world.height( d.x, d.z ), d.z );
		stagger( g );
		this.group.add( g );
		it.mesh = g; it.state = 2;

	}

}
