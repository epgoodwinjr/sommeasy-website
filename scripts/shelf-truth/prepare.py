"""Clean shelf photos before any of them goes near an API.

    python3 -I scripts/shelf-truth/prepare.py <photo-dir> <work-dir>

For every JPEG/PNG/HEIC in <photo-dir>: apply the EXIF orientation, then write
the pixels alone to <work-dir>/clean/<stem>.jpg (quality 95, no EXIF, no GPS,
no ICC, no XMP, no maker notes) and check that nothing came along. Writes
<work-dir>/photos.json: each photo's stem and pixel size. The originals are
never modified, and nothing here touches the network.

Pillow is already on the machine (scan-truth's render.py uses it); nothing is
added to package.json.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

EXTS = {".jpg", ".jpeg", ".png", ".heic"}


def clean(src: Path, dst: Path) -> tuple[int, int]:
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)  # orientation applied, tag dropped
        # Copy the pixels into a fresh image: nothing of the source's info
        # dict (EXIF, ICC, XMP, comments) can ride along.
        bare = Image.new("RGB", im.size)
        bare.paste(im.convert("RGB"))
    bare.save(dst, "JPEG", quality=95, optimize=True)
    with Image.open(dst) as check:
        leftover = {k for k in check.info if k not in ("jfif", "jfif_version", "jfif_unit", "jfif_density", "dpi", "progressive", "progression")}
        if len(check.getexif()) or leftover:
            raise SystemExit(f"{dst.name}: metadata survived ({leftover or 'EXIF'})")
        return check.size


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    src_dir, work = Path(sys.argv[1]), Path(sys.argv[2])
    out = work / "clean"
    out.mkdir(parents=True, exist_ok=True)
    photos = []
    for src in sorted(src_dir.iterdir()):
        if src.suffix.lower() not in EXTS:
            continue
        w, h = clean(src, out / f"{src.stem}.jpg")
        photos.append({"stem": src.stem, "width": w, "height": h, "longEdge": max(w, h)})
        print(f"{src.stem}: {w}x{h}, metadata stripped")
    (work / "photos.json").write_text(json.dumps({"photos": photos}, indent=1) + "\n")
    print(f"{len(photos)} photos → {out}")


if __name__ == "__main__":
    main()
