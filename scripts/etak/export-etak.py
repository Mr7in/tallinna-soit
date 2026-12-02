# ETAK (Maa- ja Ruumiamet, CC BY 4.0) land cover and traffic areas inside the play frame, in game coordinates
# (x = E - 542000, z = -(N - 6589000)), simplified to 0.3 m. Input: the unpacked ETAK SHP folder ($1), output JSON ($2).
#   python3 scripts/etak/export-etak.py $CITY_CACHE/etak $CITY_CACHE/etak.json
import shapefile, json, sys, os
from shapely.geometry import shape, box, mapping
from shapely.ops import transform
E0, E1, N0, N1 = 526000, 562000, 6570000, 6606000
src, out = sys.argv[ 1 ], sys.argv[ 2 ]
LAYERS = {  # file -> { tyyp: class name }
	'E_501_tee_a': { 10: 'traffic', 20: 'parking', 30: 'busstation', 40: 'runway', 50: 'sport', 60: 'pedestrian', 999: 'otherroad', 997: 'otherroad' },
	'E_302_ou_a': { 10: 'yard', 20: 'industrial' },
	'E_301_muu_kolvik_a': { 10: 'green', 20: 'waste' },
	'E_304_lage_a': { 10: 'meadow', 20: 'sand', 30: 'open', 40: 'gravel' },
	'E_305_puittaimestik_a': { 10: 'forest', 30: 'shrub' },
	'E_303_haritav_maa_a': { 10: 'field', 20: 'garden' },
	'E_306_margala_a': { 10: 'wet', 20: 'wet', 30: 'wet', 40: 'wet' },
}
frame = box( E0, N0, E1, N1 )
res = {}
for name, types in LAYERS.items():
	r = shapefile.Reader( os.path.join( src, name ), encoding = 'utf-8' )
	for sr in r.iterShapeRecords( fields = [ 'tyyp' ] ):
		b = sr.shape.bbox
		if b[ 2 ] < E0 or b[ 0 ] > E1 or b[ 3 ] < N0 or b[ 1 ] > N1: continue
		cls = types.get( sr.record[ 0 ] )
		if not cls: continue
		g = shape( sr.shape.__geo_interface__ ).intersection( frame ).simplify( 0.3 )
		if g.is_empty: continue
		g = transform( lambda x, y, z = None: ( x - 542000, -( y - 6589000 ) ), g )
		polys = [ g ] if g.geom_type == 'Polygon' else [ p for p in getattr( g, 'geoms', [] ) if p.geom_type == 'Polygon' ]
		for p in polys:
			rings = [ p.exterior ] + list( p.interiors )
			res.setdefault( cls, [] ).append( [ [ round( v, 1 ) for xy in ring.coords[ : - 1 ] for v in xy ] for ring in rings ] )
json.dump( res, open( out, 'w' ), separators = ( ',', ':' ) )
print( { k: len( v ) for k, v in res.items() } )
