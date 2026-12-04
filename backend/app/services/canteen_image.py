# backend/app/services/canteen_image.py
# SMART BIZNA RELEASE 5.0: item pictures. A picture is accepted only on a pure-white (#FFFFFF) background: near-white (>= 245 in every channel along the border) is normalised to 255,
# anything else is refused. Minimum 600 px on the short side (1000 recommended). Three WebP sizes are stored (512 / 256 / 96, square on white); the original upload is not kept.
# Needs Pillow. No database.
import io

MIN_SIDE = 600
RECOMMENDED_SIDE = 1000
SIZES = (512, 256, 96)
BORDER_WHITE_MIN_PCT = 95.0        # share of border pixels that must be white (>= 253 after tolerance)
NEAR_WHITE = 245                   # at or above this in all channels a pixel is treated as white and set to 255


class ImageRefused(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code, self.message = code, message


def _open(data: bytes):
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(data))
        im.load()
    except Exception:
        raise ImageRefused("IMAGE_UNREADABLE", "This file is not a picture we can read. Use a JPG, PNG or WebP.")
    return im


def _flatten_on_white(im):
    from PIL import Image
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[-1])
        return bg
    return im.convert("RGB")


def border_white_pct(im, band=None) -> float:
    """Percentage of pixels in the outer border (2% of the short side, at least 4 px) that are white (all channels >= NEAR_WHITE)."""
    w, h = im.size
    b = band or max(4, int(min(w, h) * 0.02))
    px = im.load()
    total = white = 0
    for y in range(h):
        edge_row = y < b or y >= h - b
        xs = range(w) if edge_row else list(range(b)) + list(range(w - b, w))
        for x in xs:
            r, g, bl = px[x, y][:3]
            total += 1
            if r >= NEAR_WHITE and g >= NEAR_WHITE and bl >= NEAR_WHITE:
                white += 1
    return 100.0 * white / total if total else 0.0


def _normalise_near_white(im):
    """Set every pixel whose channels are all >= NEAR_WHITE to exactly 255, so the background is pure #FFFFFF."""
    lut = [255 if v >= NEAR_WHITE else v for v in range(256)]
    r, g, b = im.split()
    from PIL import Image, ImageChops
    mask = ImageChops.multiply(ImageChops.multiply(r.point(lambda v: 255 if v >= NEAR_WHITE else 0), g.point(lambda v: 255 if v >= NEAR_WHITE else 0)),
                               b.point(lambda v: 255 if v >= NEAR_WHITE else 0))
    white = Image.new("RGB", im.size, (255, 255, 255))
    return Image.composite(white, im, mask)


def process(data: bytes) -> dict:
    """-> {img_512, img_256, img_96 (WebP bytes), width, height, white_pct, warning}. Raises ImageRefused."""
    from PIL import Image
    im = _flatten_on_white(_open(data))
    w, h = im.size
    if min(w, h) < MIN_SIDE:
        raise ImageRefused("IMAGE_TOO_SMALL", f"The picture is {w}x{h}. It must be at least {MIN_SIDE} px on its short side (1000 px or more is best).")
    pct = border_white_pct(im)
    if pct < BORDER_WHITE_MIN_PCT:
        raise ImageRefused("IMAGE_NOT_WHITE", f"The background is not pure white ({pct:.0f}% of the edge is white; at least {BORDER_WHITE_MIN_PCT:.0f}% is needed). Use a packshot on a plain white background.")
    im = _normalise_near_white(im)
    side = max(w, h)
    sq = Image.new("RGB", (side, side), (255, 255, 255))
    sq.paste(im, ((side - w) // 2, (side - h) // 2))
    out = {}
    for s in SIZES:
        buf = io.BytesIO()
        sq.resize((s, s), Image.LANCZOS).save(buf, "WEBP", quality=88, method=4)
        out[f"img_{s}"] = buf.getvalue()
    out.update(width=w, height=h, white_pct=round(pct, 2), warning=None if min(w, h) >= RECOMMENDED_SIDE else f"{RECOMMENDED_SIDE} px or more is recommended.")
    return out
