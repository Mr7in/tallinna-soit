# Robot 4, the whole loop for the next targets not done yet: targets -> photos -> the game's pictures -> scores and sheets.
#   python3 scripts/photo/run.py [count=40]      (vite on :5173)
import json, os, subprocess, sys
ROOT = os.path.dirname( os.path.dirname( os.path.dirname( os.path.abspath( __file__ ) ) ) )
C = os.path.join( ROOT, '.cache/photo' ); P = lambda s: os.path.join( ROOT, 'scripts/photo', s )
n = int( sys.argv[ 1 ] ) if len( sys.argv ) > 1 else 40
if not os.path.exists( C + '/targets.json' ) or os.environ.get( 'NEWTARGETS' ): subprocess.run( [ 'python3', P( 'targets.py' ) ], check = True )
T = json.load( open( C + '/targets.json' ) )
S = json.load( open( C + '/shots.json' ) ) if os.path.exists( C + '/shots.json' ) else {}
first = next( ( i for i, t in enumerate( T ) if t[ 'id' ] not in S ), None )
if first is not None: subprocess.run( [ 'python3', P( 'fetch.py' ), str( first ), str( n ) ], check = True )
subprocess.run( [ 'python3', P( 'render.py' ) ], check = True )
subprocess.run( [ 'python3', P( 'compare.py' ) ], check = True )
