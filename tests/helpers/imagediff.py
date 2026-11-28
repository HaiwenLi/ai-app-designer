"""The one Python of the tool (Task 31, W11): compares two images crop by crop, outside the masks.

    python tests/helpers/imagediff.py <golden.png> <actual.png> <spec.json>

SPEC.JSON holds {"crop": [x, y, w, h], "masks": [[x, y, w, h], ...]}: the crop rectangle in each
image's own coordinates, the mask rectangles crop-local. Both images are cropped at the crop, the
masks are blacked out of both, and every remaining RGB pixel is compared. Exactly one line is
printed - maxDelta=<n> differing=<n> - and the exit is 0 exactly when the two answer no differing
pixel. It answers no prose.
"""
import json
import sys

from PIL import Image, ImageChops


def main(argv):
    golden_path, actual_path, spec_path = argv[1], argv[2], argv[3]
    with open(spec_path, encoding="utf-8") as handle:
        spec = json.load(handle)
    x, y, w, h = spec["crop"]
    golden = Image.open(golden_path).convert("RGB").crop((x, y, x + w, y + h))
    actual = Image.open(actual_path).convert("RGB").crop((x, y, x + w, y + h))
    if golden.size != (w, h) or actual.size != (w, h):
        print("maxDelta=255 differing=-1")
        return 1
    for mx, my, mw, mh in spec.get("masks", []):
        black = Image.new("RGB", (mw, mh), (0, 0, 0))
        golden.paste(black, (mx, my))
        actual.paste(black, (mx, my))
    difference = ImageChops.difference(golden, actual)
    red, green, blue = difference.split()
    max_delta = max(band.getextrema()[1] for band in (red, green, blue))
    if max_delta == 0:
        print("maxDelta=0 differing=0")
        return 0
    # A pixel differs when any of its three channels does: the brightest channel of the
    # difference carries every one of them.
    peak = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    histogram = peak.histogram()
    differing = sum(count for level, count in enumerate(histogram) if level > 0)
    print(f"maxDelta={max_delta} differing={differing}")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
