import { resolve } from 'node:path';
// two pages: the game (index.html) and the map faults list for the allow-listed accounts (map/dev/index.html, src/devmap.js)
export default { base: './', build: { target: 'es2020', chunkSizeWarningLimit: 2000, rollupOptions: { input: { main: resolve( 'index.html' ), dev: resolve( 'map/dev/index.html' ) } } } };
