import * as THREE from 'three';

// Big textures to the graphics card a strip at a time (8 Dec 2026).
//
// Measured on Martin's desktop (RTX 4060, Chrome, D3D11): one facade photo page of 2048 x 2048 took 20 ms to upload and
// 10..15 ms more for its mipmaps, all on the frame it was first drawn. Driving at 144 km/h a page came every second or two:
// those were the 21..35 ms frames of the drive. Here the texture's storage is made once (all levels), then the photo goes
// up in strips of about 2 MB, a frame apart, and every mip level is made off the main thread (createImageBitmap with a
// resize) and goes up the same way. The game gets the finished texture as an ExternalTexture: three.js only binds it.
// The caller must free it with `freeTexture` (three.js does not delete a texture it did not make).

const STEP_BYTES = 2.2e6; // about 2.5 ms of upload on that card

let ext = null;
function aniso( gl ) { if ( ext === null ) ext = gl.getExtension( 'EXT_texture_filter_anisotropic' ) || false; return ext; }

const strip = ( src, y, w, h ) => createImageBitmap( src, 0, y, w, h, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } );

// img: an ImageBitmap (sRGB colours); next: () => Promise that resolves on the next frame; alive: () => false to stop
export async function uploadGradually( renderer, img, { anisotropy = 8, next, alive = () => true } ) {

	const gl = renderer.getContext(), st = renderer.state;
	const w = img.width, h = img.height;
	const levels = Math.floor( Math.log2( Math.max( w, h ) ) ) + 1;
	const tex = gl.createTexture();
	const bind = () => st.bindTexture( gl.TEXTURE_2D, tex, gl.TEXTURE0 );
	bind();
	gl.texStorage2D( gl.TEXTURE_2D, levels, gl.SRGB8_ALPHA8, w, h );
	gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR );
	gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR );
	gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE );
	gl.texParameteri( gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE );
	const a = aniso( gl );
	if ( a ) gl.texParameterf( gl.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, Math.min( anisotropy, renderer.capabilities.getMaxAnisotropy() ) );
	const t = new THREE.ExternalTexture( tex );
	t.userData.gl = tex;
	let spent = 0;
	try {

		for ( let L = 0; L < levels; L ++ ) {

			const lw = Math.max( 1, w >> L ), lh = Math.max( 1, h >> L );
			const src = L === 0 ? img : await createImageBitmap( img, { resizeWidth: lw, resizeHeight: lh, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' } );
			const rows = Math.max( 1, Math.floor( STEP_BYTES / ( lw * 4 ) ) );
			for ( let y = 0; y < lh; y += rows ) {

				const n = Math.min( rows, lh - y );
				const part = n === lh ? src : await strip( src, y, lw, n );
				if ( ! alive() ) { if ( part !== src && part.close ) part.close(); if ( src !== img && src.close ) src.close(); freeTexture( renderer, t ); return null; }
				bind();
				gl.pixelStorei( gl.UNPACK_FLIP_Y_WEBGL, false );
				gl.pixelStorei( gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false );
				gl.pixelStorei( gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE );
				gl.pixelStorei( gl.UNPACK_ALIGNMENT, 4 );
				gl.texSubImage2D( gl.TEXTURE_2D, L, 0, y, lw, n, gl.RGBA, gl.UNSIGNED_BYTE, part );
				if ( part !== src && part.close ) part.close();
				spent += lw * n * 4;
				if ( spent >= STEP_BYTES ) { spent = 0; await next(); }

			}

			if ( src !== img && src.close ) src.close();

		}

	} catch ( e ) { freeTexture( renderer, t ); throw e; }

	return t;

}

export function freeTexture( renderer, t ) {

	if ( ! t || ! t.userData.gl ) return;
	renderer.getContext().deleteTexture( t.userData.gl );
	t.userData.gl = null; t.sourceTexture = null;
	t.dispose();

}
