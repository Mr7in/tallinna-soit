// Tallinn Racing: the recorded engine, played as phase-locked grains (an AudioWorklet).
//
// Each recorded loop (scripts/audio: pitch-flattened, a whole number of firing cycles) used to play as one looping buffer:
// the same 0.2 to 0.7 s over and over, which the ear catches as a buzz that repeats. Here every loop is read in grains of
// about 80 ms with a Hann window, two overlapping, and each new grain starts at a random place in the loop that is a whole
// number of firing cycles away from where the old one is, so the two grains are in step and the crossfade never combs or
// clicks, but the order of the material never repeats. Weights and rates per loop come from the page every frame.

class Voice {

	constructor( data, f, sr ) {

		this.d = data; this.n = data.length; this.P = sr / f; // one firing cycle in samples
		this.cyc = Math.max( 1, Math.floor( this.n / this.P ) - 1 );
		this.g = [ { p: 0, t: 0 }, { p: this.P * Math.floor( this.cyc / 2 ), t: 0.5 } ];
		this.w = 0; this.r = 1; this.wT = 0; this.rT = 1;

	}

	// a new grain: jump a random whole number of cycles from where the other grain reads, away from the loop's ends
	jump( other ) {

		const k = 1 + Math.floor( Math.random() * Math.max( 1, this.cyc - 1 ) );
		let p = other.p + k * this.P;
		while ( p >= this.n - 2 ) p -= this.cyc * this.P;
		if ( p < 0 ) p = ( ( p % this.n ) + this.n ) % this.n;
		return p;

	}

}

registerProcessor( 'tr-grain', class extends AudioWorkletProcessor {

	constructor() {

		super();
		this.v = []; this.len = 0.085;
		this.port.onmessage = ( { data: m } ) => {

			if ( m.loops ) this.v = m.loops.map( l => new Voice( l.data, l.f, sampleRate ) );
			if ( m.mix ) for ( let i = 0; i < this.v.length; i ++ ) { const v = this.v[ i ]; v.wT = m.mix[ i * 2 ] || 0; v.rT = m.mix[ i * 2 + 1 ] || 1; }

		};

	}

	process( _, outputs ) {

		const out = outputs[ 0 ][ 0 ], N = out.length;
		out.fill( 0 );
		const gl = this.len * sampleRate, k = 1 - Math.exp( - N / ( sampleRate * 0.03 ) );
		for ( const v of this.v ) {

			v.w += ( v.wT - v.w ) * k; v.r += ( v.rT - v.r ) * k;
			if ( v.w < 1e-4 && v.wT < 1e-4 ) continue;
			const d = v.d, n = v.n, dt = 1 / gl;
			for ( let s = 0; s < N; s ++ ) {

				let y = 0;
				for ( let j = 0; j < 2; j ++ ) {

					const G = v.g[ j ];
					const p = G.p, i = p | 0, fr = p - i;
					const a = d[ i % n ], b = d[ ( i + 1 ) % n ];
					y += ( a + ( b - a ) * fr ) * ( 0.5 - 0.5 * Math.cos( 6.283185 * G.t ) );
					G.p += v.r; if ( G.p >= n ) G.p -= n;
					G.t += dt;
					if ( G.t >= 1 ) { G.t -= 1; G.p = v.jump( v.g[ 1 - j ] ); }

				}
				out[ s ] += y * v.w;

			}

		}
		for ( let i = 1; i < outputs[ 0 ].length; i ++ ) outputs[ 0 ][ i ].set( out );
		return true;

	}

} );
