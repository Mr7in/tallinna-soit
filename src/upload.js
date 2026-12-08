import * as THREE from 'three';

// Big textures to the graphics card a strip at a time (8 Dec 2026).
//
// Measured on Martin's desktop (RTX 4060, Chrome, D3D11): one facade photo page of 2048 x 2048 took 20..24 ms to upload,
// all on the frame it was first drawn. Driving at 144 km/h a page came every second or two: those were the 21..35 ms
// frames of the drive. Here the texture's storage is made once (all levels), the photo goes up in strips of 256 rows
// (WebGL 2 takes a sub-rectangle of an image with UNPACK_SKIP_ROWS: 1..3 ms a strip), a frame apart, and the GPU makes
// the mip levels itself on the next frame (generateMipmap, 1 ms). Not with createImageBitmap crops or resizes: those of an
// ImageBitmap run on the main thread (a resize was 16 ms). The game gets the finished texture as an ExternalTexture:
// three.js only binds it. The caller must free it with `freeTexture` (three.js does not delete a texture it did not make).

const STRIP_BYTES = 2.2e6;

let ext = null;
function aniso( gl ) { if ( ext === null ) ext = gl.getExtension( 'EXT_texture_filter_anisotropic' ) || false; return ext; }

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
	const rows = Math.max( 16, Math.floor( STRIP_BYTES / ( w * 4 ) ) );
	try {

		for ( let y = 0; y < h; y += rows ) {

			if ( ! alive() ) { freeTexture( renderer, t ); return null; }
			const n = Math.min( rows, h - y );
			bind();
			gl.pixelStorei( gl.UNPACK_FLIP_Y_WEBGL, false );
			gl.pixelStorei( gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false );
			gl.pixelStorei( gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE );
			gl.pixelStorei( gl.UNPACK_ALIGNMENT, 4 );
			gl.pixelStorei( gl.UNPACK_SKIP_ROWS, y );
			gl.texSubImage2D( gl.TEXTURE_2D, 0, 0, y, w, n, gl.RGBA, gl.UNSIGNED_BYTE, img );
			gl.pixelStorei( gl.UNPACK_SKIP_ROWS, 0 );
			await next();

		}

		if ( ! alive() ) { freeTexture( renderer, t ); return null; }
		bind();
		gl.generateMipmap( gl.TEXTURE_2D );

	} catch ( e ) { gl.pixelStorei( gl.UNPACK_SKIP_ROWS, 0 ); freeTexture( renderer, t ); throw e; }

	return t;

}

export function freeTexture( renderer, t ) {

	if ( ! t || ! t.userData.gl ) return;
	renderer.getContext().deleteTexture( t.userData.gl );
	t.userData.gl = null; t.sourceTexture = null;
	t.dispose();

}
