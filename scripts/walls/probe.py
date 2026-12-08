# probe.py "x,z" "<js body using g (window.__game), x, z; returns something JSON>" : teleports there, waits for the streets, runs the script
# (vite on :5173; the page is software rendered, give it time)
import asyncio, os, sys, json
from playwright.async_api import async_playwright
x, z = map( float, sys.argv[ 1 ].split( ',' ) ); BODY = sys.argv[ 2 ]
JS = """async ( [ x, z, body ] ) => {
 const g = window.__game, R = g.roads; g.freeze = false; g.teleport( x + 542000, 6589000 - z ); g.loadBudget = 400;
 const ready = () => { const c = [ ...R.chunks.values() ].filter( c => Math.abs( c.e0 + 125 - x - 542000 ) < 275 && Math.abs( c.n0 + 125 - 6589000 + z ) < 275 ); return c.length && c.every( c => c.group ); };
 for ( let k = 0; k < 900 && ! ready(); k ++ ) await new Promise( r => setTimeout( r, 200 ) );
 await new Promise( r => setTimeout( r, %d ) );
 return await ( new ( Object.getPrototypeOf( async function () {} ).constructor )( 'g', 'x', 'z', body ) )( g, x, z );
}""" % int( os.environ.get( 'WAIT', 6000 ) )
async def main():
	async with async_playwright() as p:
		b = await p.chromium.launch( executable_path = '/usr/bin/google-chrome', args = [ '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] )
		pg = await b.new_page( viewport = { 'width': 640, 'height': 360 } )
		pg.on( 'pageerror', lambda e: print( 'PAGEERROR', e ) )
		pg.on( 'console', lambda m: print( m.text[ 5: ], flush = True ) if m.text.startswith( 'VIEW ' ) else None )
		await pg.goto( os.environ.get( 'URL', 'http://127.0.0.1:5173/' ) + '?notrack' )
		for i in range( 240 ):
			await pg.wait_for_timeout( 1000 )
			if await pg.evaluate( "() => { if (window.__game) window.__game.loadBudget = 400; return !!(window.__game && window.__game.world && window.__game.world.ready && !window.__game.spawning) }" ): break
		for i in range( 120 ):
			await pg.evaluate( "() => window.__game.startGame()" ); await pg.wait_for_timeout( 1000 )
			if not await pg.evaluate( "() => window.__game.inMenu || !!window.__game.spawning" ): break
		print( json.dumps( await pg.evaluate( JS, [ x, z, BODY ] ) ) )
		await b.close()
asyncio.run( main() )
