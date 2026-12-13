"""Build the five Math Editor logo concepts (symbols + horizontal lockups) as SVG.

Run:  python logo/build.py   -> writes logo/concepts/*.svg
Wordmark text is Noto Sans Bold (SIL OFL, OK for logos) converted to outlines.
"""
import math
import os

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "concepts")
FONT = TTFont("C:/Windows/Fonts/NotoSans-Bold.ttf")
os.makedirs(OUT, exist_ok=True)


def pts(points):
    return "M" + " L".join(f"{x:.2f} {y:.2f}" for x, y in points) + " Z"


def text_path(text, size, x0, baseline, tracking=0.0):
    """Return (svg path d, advance width) for text set in Noto Sans Bold."""
    upm = FONT["head"].unitsPerEm
    cmap = FONT.getBestCmap()
    gs = FONT.getGlyphSet()
    hmtx = FONT["hmtx"]
    s = size / upm
    d, x = [], x0
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(gs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        gs[name].draw(TransformPen(pen, (s, 0, 0, -s, x, baseline)))
        d.append(pen.getCommands())
        x += hmtx[name][0] * s + tracking * size
    return " ".join(d), x - x0 - tracking * size


def svg(w, h, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}">\n'
            f"<title>Math Editor logo</title>\n{body}\n</svg>\n")


# ---------------------------------------------------------------- A  Sigma-M
def sigma_m(beaks=True):
    """A Σ drawn upright, then turned 90° clockwise so it reads as M."""
    bar = 30           # thickness of Σ's bars (become the M's stems)
    w = 54             # horizontal width of the chevron arms
    xv = 116           # inner vertex x of the chevron
    f = 34 if beaks else 0   # Σ's beak at each bar end -> the M's flared inward foot
    shapes = [
        [(44, 32), (212, 32), (212, 32 + bar + f), (212 - f, 32 + bar), (44, 32 + bar)],      # top bar
        [(44, 224 - bar), (212 - f, 224 - bar), (212, 224 - bar - f), (212, 224), (44, 224)],  # bottom bar
        [(44, 32), (44 + w, 32), (xv + w, 128), (44 + w, 224), (44, 224), (xv, 128)],
    ]
    rot = lambda p: (256 - p[1], p[0])  # 90° clockwise: left edge -> top
    return '<path fill="#000" d="' + " ".join(pts([rot(p) for p in s]) for s in shapes) + '"/>'


# ---------------------------------------------------------------- B  Root + caret
def root_caret():
    return ('<g fill="none" stroke="#000" stroke-width="24" stroke-linejoin="miter" stroke-miterlimit="10">'
            '<path d="M28 151.63 L62 132 L106 208.21 L149.46 46 L232 46" stroke-linecap="butt"/>'
            '<path d="M196 84 V204" stroke-width="14" stroke-linecap="butt"/></g>')


# ---------------------------------------------------------------- C  Folded sheet
def folded_sheet(mark=True):
    gap = 10
    leg = 80
    x0, y0, x1, y1 = 58, 29, 198, 227
    cx = x1 - leg            # flap's vertical leg x
    cy = y0 + leg            # flap's horizontal leg y
    page = [(x0, y0), (cx - gap, y0), (cx - gap, cy + gap), (x1, cy + gap), (x1, y1), (x0, y1)]
    flap = [(cx, y0), (x1, cy), (cx, cy)]
    d = pts(page) + " " + pts(flap)
    if mark:  # right-angle mark cut out of the flap: white L
        s, t = 26, 9
        d += " " + pts([(cx, cy - s - t), (cx + s + t, cy - s - t), (cx + s + t, cy),
                        (cx + s, cy), (cx + s, cy - s), (cx, cy - s)])
    return f'<path fill="#000" fill-rule="evenodd" d="{d}"/>'


# ---------------------------------------------------------------- D  Blank fraction
def blank_fraction():
    side, r, t = 78, 14, 16
    x = 128 - side / 2
    top, bottom = 28, 150
    hole_r = r - t / 2
    def rrect(x, y, w, h, r):
        return (f"M{x+r} {y} H{x+w-r} A{r} {r} 0 0 1 {x+w} {y+r} V{y+h-r} A{r} {r} 0 0 1 {x+w-r} {y+h} "
                f"H{x+r} A{r} {r} 0 0 1 {x} {y+h-r} V{y+r} A{r} {r} 0 0 1 {x+r} {y} Z")
    d = rrect(x, top, side, side, r)
    d += " M36 117 H220 V139 H36 Z"
    d += " " + rrect(x, bottom, side, side, r)
    d += " " + rrect(x + t, bottom + t, side - 2 * t, side - 2 * t, max(hole_r, 2))
    return f'<path fill="#000" fill-rule="evenodd" d="{d}"/>'


# ---------------------------------------------------------------- E  Fraction monogram / wordmark
def me_fraction():
    size = 150
    m, mw = text_path("m", size, 0, 0)
    e, ew = text_path("e", size, 0, 0)
    xh = 0.536 * size
    # m above, e below, bar between
    top_base = 128 - 14 - 4
    bot_base = 128 + 14 + xh + 4
    return (f'<path fill="#000" d="{text_path("m", size, 128 - mw / 2, top_base)[0]}'
            f' {text_path("e", size, 128 - ew / 2, bot_base)[0]} M28 117 H228 V139 H28 Z"/>')


def stacked_wordmark():
    size = 112
    _, w1 = text_path("math", size, 0, 0)
    _, w2 = text_path("editor", size, 0, 0)
    W = max(w1, w2) + 16
    xh, asc = 0.536 * size, 0.76 * size
    gap, bar = 16, 14
    base1 = 20 + asc
    bar_y = base1 + gap
    base2 = bar_y + bar + gap + asc
    H = base2 + 0.25 * size
    d = (text_path("math", size, (W - w1) / 2, base1)[0] + " "
         + text_path("editor", size, (W - w2) / 2, base2)[0]
         + f" M0 {bar_y} H{W} V{bar_y + bar} H0 Z")
    return svg(W, H, f'<path fill="#000" d="{d}"/>')


# ---------------------------------------------------------------- lockups
def lockup(symbol_body, name="Math Editor"):
    size = 92
    gap = 40
    tx = 256 + gap
    d, w = text_path(name, size, tx, 128 + 0.714 * size / 2, tracking=-0.01)
    W = tx + w + 8
    return svg(W, 256, f'{symbol_body}\n<path fill="#000" d="{d}"/>')


concepts = {
    "a-sigma-m": sigma_m(),
    "b-root-caret": root_caret(),
    "c-folded-sheet": folded_sheet(),
    "d-blank-fraction": blank_fraction(),
    "e-fraction-monogram": me_fraction(),
}
for key, body in concepts.items():
    with open(os.path.join(OUT, f"{key}.svg"), "w", encoding="utf-8") as f:
        f.write(svg(256, 256, body))
    with open(os.path.join(OUT, f"{key}-lockup.svg"), "w", encoding="utf-8") as f:
        if key.startswith("e-"):
            f.write(stacked_wordmark())
        else:
            f.write(lockup(body))
print("written to", OUT)
