#!/bin/bash
# Full-resolution urban orthophotos (10 cm GeoTIFF, Maa- ja Ruumiamet geoportal, 1 km map sheets NNNEEE = N km - 6000, E km).
# The newest year of each sheet. Usage: scripts/paint/fetch-ortho.sh OUT E0km N0km E1km N1km
OUT=$1; mkdir -p $OUT
for (( n=$3; n<$5; n++ )); do for (( e=$2; e<$4; e++ )); do
	s=$(( n - 6000 ))$e
	[ -f $OUT/$s.tif ] && continue
	f=$(curl -s -m 60 "https://geoportaal.maaruum.ee/index.php?lang_id=2&plugin_act=otsing&kaardiruut=$s&andmetyyp=ortofoto_asulad_rgb&page_id=662" | grep -o "${s}_OF_RGB_GeoTIFF_[0-9_-]*\.zip" | sort -u | tail -1)
	[ -z "$f" ] && { echo "$s none"; continue; }
	curl -s -m 600 -o $OUT/$s.zip "https://geoportaal.maaruum.ee/index.php?lang_id=2&plugin_act=otsing&kaardiruut=$s&andmetyyp=ortofoto_asulad_rgb&dl=1&f=$f&page_id=662" && (cd $OUT && unzip -o -q $s.zip "$s.tif" "$s.tfw" && rm $s.zip) && echo "$s $f"
done; done
