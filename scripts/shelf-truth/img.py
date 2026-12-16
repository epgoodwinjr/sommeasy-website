"""Crop and resize for the shelf-truth harness (Pillow, already on the machine).

    python3 -I scripts/shelf-truth/img.py '<json jobs>'

Each job: {"src", "dst", "box": [x0, y0, x1, y1]?, "size": [w, h]?, "quality": 90?}.
The box is in source pixels; the size is the final size (LANCZOS). Output is
a bare JPEG — no metadata is written.
"""
import json
import sys

from PIL import Image

for job in json.loads(sys.argv[1]):
    with Image.open(job["src"]) as im:
        im = im.convert("RGB")
        if job.get("box"):
            im = im.crop(tuple(int(round(v)) for v in job["box"]))
        if job.get("size"):
            w, h = job["size"]
            if (w, h) != im.size:
                im = im.resize((int(w), int(h)), Image.LANCZOS)
        im.save(job["dst"], "JPEG", quality=job.get("quality", 90))
