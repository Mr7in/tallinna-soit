// Loose tyres of a knocked tyre wall on flat ground: node scripts/scatter-test.mjs (where they land, lying flat, cost)
import * as THREE from 'three';
import { initScatter, tickScatter, stackPost } from '../src/tyrescatter.js';
const scene = new THREE.Scene();
initScatter( scene, { ground: () => 0 } );
const src = new THREE.InstancedMesh( new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4 );
const ps = [0,1,2].map( i => stackPost( src, i, i * 0.7, 0, 0, 3, 0x111111, 1.3, 0.34 ) );
for ( const p of ps ) p.fell( 1, 0.1, 25 );
const m = scene.children[ 0 ];
let t0 = performance.now();
for ( let f = 0; f < 600; f ++ ) tickScatter( 1 / 120 );
console.log( 'ms per 600 steps', ( performance.now() - t0 ).toFixed( 1 ), 'count', m.count );
const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), M = new THREE.Matrix4(), up = new THREE.Vector3();
for ( let i = 0; i < m.count; i ++ ) { m.getMatrixAt( i, M ); M.decompose( P, Q, S ); up.set( 0, 1, 0 ).applyQuaternion( Q ); console.log( i, P.x.toFixed( 1 ), P.y.toFixed( 2 ), P.z.toFixed( 1 ), 'axis y', Math.abs( up.y ).toFixed( 2 ) ); }
console.log( 'src hidden', src.instanceMatrix.array[ 0 ] );
