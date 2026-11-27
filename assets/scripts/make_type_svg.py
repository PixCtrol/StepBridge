"""Render the README type as SVG outlines.

GitHub strips inline CSS and inline <svg> from README files, so a gradient
heading has to arrive as an image. Outlines (not <text>) keep it independent of
whatever fonts the reader has installed.

Two variants per asset, selected in the README with <picture> +
prefers-color-scheme, because a light ink is invisible on a white page.

Outputs
  wordmark-light.svg / wordmark-dark.svg    "StepBridge", gradient + shine
  subtitle-light.svg / subtitle-dark.svg    the title, larger, "Two-Step" warm
"""

import os

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
REG = os.path.join(HERE, "instrument-serif-regular.ttf")
IT = os.path.join(HERE, "instrument-serif-italic.ttf")

# site palette
BLUE = "#3D79C8"
VIOLET = "#8F7FDD"
WARM = "#E2A07C"

THEMES = {
    #            base ink      dim ink       band (blue, violet, warm)
    "light": {"ink": "#132033", "dim": "#3B4A63", "band": ("#1E62BE", "#6F5BD6", "#C2643A")},
    "dark": {"ink": "#FFFFFF", "dim": "#C6D0E2", "band": ("#5C9BE8", "#A98FF0", "#F0AE86")},
}


def outlines(font_path, text, size, tracking=0.0):
    font = TTFont(font_path)
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    upem = font["head"].unitsPerEm
    scale = size / upem

    parts, x = [], 0.0
    for ch in text:
        name = cmap.get(ord(ch))
        if name is None:
            x += size * 0.3
            continue
        g = glyphs[name]
        pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}")
        g.draw(TransformPen(pen, (scale, 0, 0, -scale, x, 0)))
        d = pen.getCommands()
        if d:
            parts.append(d)
        x += g.width * scale + tracking * size
    return " ".join(parts), x


def build_wordmark(theme):
    """The wordmark carries a gradient across the whole word, plus a slow band of
    light on top. A gradient that only tinted a slice of the word read as a
    glitch when frozen in a screenshot; covering the full word reads as a
    gradient at any moment."""
    t = THEMES[theme]
    size = 96
    d, w = outlines(REG, "StepBridge", size)

    pad_x, pad_top = 10, 30
    width = round(w + pad_x * 2)
    height = round(size * 1.5)
    baseline = round(pad_top + size * 0.74)

    a, b, c = t["band"]

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}"
     width="{width}" height="{height}" role="img" aria-label="StepBridge">
  <!-- "StepBridge" in Instrument Serif, converted to outlines so no reader needs
       the font. The whole word is a blue -> violet -> warm gradient, with a soft
       band of white light drifting across it. -->
  <defs>
    <linearGradient id="grad" x1="0" y1="0" x2="{width}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="{a}"/>
      <stop offset="0.34" stop-color="{b}"/>
      <stop offset="0.62" stop-color="{c}"/>
      <stop offset="1" stop-color="{a}"/>
    </linearGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="{round(width * 0.30)}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="{t['ink']}" stop-opacity="0"/>
      <stop offset="0.5" stop-color="{t['ink']}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="{t['ink']}" stop-opacity="0"/>
      <animateTransform attributeName="gradientTransform" type="translate"
                        values="{-width * 0.4} 0; {width * 1.25} 0; {width * 1.25} 0"
                        keyTimes="0; 0.46; 1" dur="7.5s" repeatCount="indefinite"/>
    </linearGradient>
  </defs>
  <g transform="translate({pad_x} {baseline})">
    <path d="{d}" fill="url(#grad)"/>
    <path d="{d}" fill="url(#shine)"/>
  </g>
</svg>
'''
    p = os.path.join(HERE, f"wordmark-{theme}.svg")
    open(p, "w", encoding="utf-8", newline="\n").write(svg)
    print(f"wordmark-{theme}.svg  {width}x{height}  {round(os.path.getsize(p) / 1024)} KB")


def build_subtitle(theme):
    t = THEMES[theme]
    size = 46  # bigger than before

    l1 = "Unifying Trajectory and Distribution Supervision"
    l2a, l2b, l2c = "for Efficient ", "Two-Step", " Diffusion Generation"

    d1, w1 = outlines(REG, l1, size)
    d2a, w2a = outlines(REG, l2a, size)
    d2b, w2b = outlines(IT, l2b, size)
    d2c, w2c = outlines(REG, l2c, size)

    gap = size * 1.52
    pad_x, pad_top, pad_bottom = 8, 22, 26
    width = round(max(w1, w2a + w2b + w2c) + pad_x * 2)
    height = round(pad_top + size * 1.02 + gap + size * 0.4 + pad_bottom)

    y1 = pad_top + size * 0.82
    y2 = y1 + gap

    a, b, c = t["band"]
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}"
     width="{width}" height="{height}" role="img"
     aria-label="Unifying Trajectory and Distribution Supervision for Efficient Two-Step Diffusion Generation">
  <!-- The paper title in Instrument Serif, converted to outlines.
       "Two-Step" carries the warm half of the site palette. -->
  <defs>
    <linearGradient id="warmInk" x1="0" y1="0" x2="{round(w2b)}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="{a}"/>
      <stop offset="0.5" stop-color="{b}"/>
      <stop offset="1" stop-color="{c}"/>
    </linearGradient>
  </defs>
  <g transform="translate({pad_x} {y1:.1f})"><path d="{d1}" fill="{t['dim']}"/></g>
  <g transform="translate({pad_x} {y2:.1f})"><path d="{d2a}" fill="{t['dim']}"/></g>
  <g transform="translate({pad_x + w2a:.1f} {y2:.1f})"><path d="{d2b}" fill="url(#warmInk)"/></g>
  <g transform="translate({pad_x + w2a + w2b:.1f} {y2:.1f})"><path d="{d2c}" fill="{t['dim']}"/></g>
</svg>
'''
    p = os.path.join(HERE, f"subtitle-{theme}.svg")
    open(p, "w", encoding="utf-8", newline="\n").write(svg)
    print(f"subtitle-{theme}.svg  {width}x{height}  {round(os.path.getsize(p) / 1024)} KB")


for th in ("light", "dark"):
    build_wordmark(th)
    build_subtitle(th)
