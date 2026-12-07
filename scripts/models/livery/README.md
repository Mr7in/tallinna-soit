# Sponsor words off the liveries (7 Dec 2026)

Martin: take the words Camel and Martini off, keep the colours. Done on the published models in place (the raw files
are on his PC); each step can be run again on a fresh build of the car:

    python3 glb-images.py public/models/delta.glb tex/delta      # any dump of the .glb's images
    python3 unbrand.py carpaint.png out.png 112,0,266,74 378,330,472,384 566,330,660,384 330,548,468,616 552,810,690,880 390,150,665,270 fill=0,0,0:36,400,350,442
    # (then the windscreen banner filled solid black row by row: rows 398..445, from its first to its last dark pixel)
    python3 swap-image.py ../../../public/models/delta.glb 0 out.png

    python3 inpaint.py pikes0.png o0.png 8,124,80,162 200,124,266,162 82,242,142,268 642,525,702,551      # image 0, body
    python3 inpaint.py pikes12.png o12.png 50,185,262,240                                               # image 12, sun strip
    python3 swap-image.py ../../../public/models/pikes.glb 0 o0.png 12 o12.png

`unbrand.py` paints whole marks inside a box with the background (stripes that run out of the box stay); `inpaint.py`
fills the letters in from the shaded paint around them; `swap-image.py` appends the new picture to the .glb and points
the image at it, nothing else in the file changes.
