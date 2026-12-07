import re, gzip, pickle, sys
from pyproj import Transformer
tr = Transformer.from_crs(4326, 3301, always_xy=True)
rx = lambda k: re.compile(' ' + k + '="([^"]*)"')
RID, RLAT, RLON, RREF, RK, RV = rx('id'), rx('lat'), rx('lon'), rx('ref'), rx('k'), rx('v')
nodes = {}; ntags = {}; ways = []
kind = 0; cur = None; tags = None; nid = None; wid=None
for line in gzip.open(sys.argv[1], 'rt', encoding='utf-8'):
    s = line.strip()
    if s.startswith('<node'):
        nid = int(RID.search(s).group(1)); nodes[nid] = (float(RLON.search(s).group(1)), float(RLAT.search(s).group(1)))
        if s.endswith('/>'): kind = 0
        else: kind = 1; tags = {}
    elif s.startswith('<way'): kind = 2; cur = []; tags = {}; wid=int(RID.search(s).group(1))
    elif s.startswith('<relation'): kind = 3
    elif s.startswith('<nd') and kind == 2: cur.append(int(RREF.search(s).group(1)))
    elif s.startswith('<tag') and kind in (1, 2): tags[RK.search(s).group(1)] = RV.search(s).group(1).replace('&quot;','"').replace('&amp;','&')
    elif s == '</node>':
        if tags: ntags[nid] = tags
        kind = 0
    elif s == '</way>':
        if tags: ways.append((wid, cur, tags))
        kind = 0
ids = list(nodes); lon=[nodes[i][0] for i in ids]; lat=[nodes[i][1] for i in ids]
E, N = tr.transform(lon, lat)
xy = {i: (e - 542000, -(n - 6589000)) for i, e, n in zip(ids, E, N)}
pickle.dump(dict(xy=xy, ntags=ntags, ways=ways), open(sys.argv[2], 'wb'))
print(len(xy), len(ntags), len(ways))
