"""Build the StepBridge banner used at the top of README files.

Run from this folder:  python make_banner.py
Inputs : emblem-mark-rgba.png (alpha), Instrument Serif TTFs
Output : banner.png  1600x460
"""

import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1400, 440

INK = (242, 246, 253)
INK_2 = (200, 210, 228)
MUTED = (139, 154, 179)
BLUE = (79, 143, 220)
WARM = (226, 160, 124)
VIOLET = (143, 127, 221)


def font(name, size):
    return ImageFont.truetype(os.path.join(HERE, name), size)


# ---------------------------------------------------------------- background
base = Image.new("RGB", (W, H), (10, 16, 29))
bg = Image.new("RGB", (W, H), (10, 16, 29))
gd = ImageDraw.Draw(bg)
for y in range(H):
    t = y / (H - 1)
    gd.line(
        [(0, y), (W, y)],
        fill=(
            round(10 + 6 * t),
            round(16 + 5 * t),
            round(29 + 8 * t),
        ),
    )


def glow(canvas, cx, cy, r, color, strength):
    layer = Image.new("RGB", (W, H), (0, 0, 0))
    ld = ImageDraw.Draw(layer)
    for i in range(26, 0, -1):
        rr = r * i / 26
        a = strength * (1 - i / 26) ** 1.6
        ld.ellipse(
            [cx - rr, cy - rr, cx + rr, cy + rr],
            fill=tuple(round(c * a) for c in color),
        )
    layer = layer.filter(ImageFilter.GaussianBlur(40))
    return Image.blend(canvas, Image.blend(canvas, layer, 0.55), 1.0)


bg = Image.blend(bg, glow(bg, 120, -50, 560, BLUE, 0.6), 0.78)
bg = Image.blend(bg, glow(bg, W - 30, H + 50, 520, WARM, 0.5), 0.62)

# blueprint grid, very faint
grid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
gr = ImageDraw.Draw(grid)
for x in range(0, W, 80):
    gr.line([(x, 0), (x, H)], fill=(126, 168, 224, 12), width=1)
for y in range(0, H, 80):
    gr.line([(0, y), (W, y)], fill=(126, 168, 224, 12), width=1)
bg = Image.alpha_composite(bg.convert("RGBA"), grid)

# ---------------------------------------------------------------- emblem
mark = Image.open(os.path.join(HERE, "emblem-mark-rgba.png")).convert("RGBA")
mark = mark.crop(mark.getbbox())
target_h = 252
mark = mark.resize(
    (round(mark.width * target_h / mark.height), target_h), Image.LANCZOS
)
bg.alpha_composite(mark, (52, (H - target_h) // 2 - 4))

d = ImageDraw.Draw(bg)

# ---------------------------------------------------------------- wordmark
f_brand = font("instrument-serif-regular.ttf", 108)
f_title = font("instrument-serif-regular.ttf", 39)
f_title_it = font("instrument-serif-italic.ttf", 39)
f_mono = font("jetbrains-mono.ttf", 19)

x0 = 336

d.text((x0, 60), "StepBridge", font=f_brand, fill=INK)

# a thin gradient rule under the wordmark
rule_y = 200
for i in range(180):
    t = i / 179
    col = (
        round(BLUE[0] + (WARM[0] - BLUE[0]) * t),
        round(BLUE[1] + (WARM[1] - BLUE[1]) * t),
        round(BLUE[2] + (WARM[2] - BLUE[2]) * t),
    )
    d.line([(x0 + i, rule_y), (x0 + i, rule_y + 2)], fill=col)

# ---------------------------------------------------------------- subtitle
y = 236
d.text((x0, y), "Unifying Trajectory and Distribution Supervision", font=f_title, fill=INK)
y += 52
d.text((x0, y), "for Efficient ", font=f_title, fill=INK)
wx = x0 + d.textlength("for Efficient ", font=f_title)
d.text((wx, y), "Two-Step", font=f_title_it, fill=WARM)
wx += d.textlength("Two-Step", font=f_title_it)
d.text((wx, y), " Diffusion Generation", font=f_title, fill=INK)

# ---------------------------------------------------------------- tag line
y = 348
tags = ["2 NFE", "1.84 s / video", "0 auxiliary modules", "1.3B · 14B"]
xx = x0
for i, tag in enumerate(tags):
    tw = d.textlength(tag, font=f_mono)
    d.text((xx, y), tag, font=f_mono, fill=INK_2)
    xx += tw
    if i < len(tags) - 1:
        d.text((xx + 12, y), "·", font=f_mono, fill=MUTED)
        xx += 12 + d.textlength("·", font=f_mono) + 12

# ---------------------------------------------------------------- edge vignette
vig = Image.new("L", (W, H), 0)
vd = ImageDraw.Draw(vig)
vd.rectangle([0, 0, W, H], fill=90)
vd.rectangle([40, 24, W - 40, H - 24], fill=0)
vig = vig.filter(ImageFilter.GaussianBlur(60))
bg = Image.composite(Image.new("RGBA", (W, H), (6, 10, 18, 255)), bg, vig)

bg.convert("RGB").save(os.path.join(HERE, "banner.png"), "PNG", optimize=True)
print("banner.png", bg.size, round(os.path.getsize(os.path.join(HERE, "banner.png")) / 1024), "KB")
