"""Compose the animated emblem and the gradient wordmark into a single lockup.

Two separate <img> tags in a README cannot be vertically centred reliably:
GitHub strips `style` and `vertical-align`, so the images sit on the text
baseline and the lockup reads lopsided. One composed SVG gives exact control,
and the emblem keeps animating because SMIL survives inside an image file.

Outputs: lockup-light.svg / lockup-dark.svg
"""

import os
import re

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
REG = os.path.join(HERE, "instrument-serif-regular.ttf")

BLUE, VIOLET, WARM = "#5C9BE8", "#A98FF0", "#F0AE86"

THEMES = {
    "light": {
        "ink": "#132033",
        "grad": ("#1E62BE", "#6F5BD6", "#C2643A", "#1E62BE"),
        "emblem_fill": "#0B1220",
        "ring": "#93A3BD",
        "chord": "#E2A07C",
        "noise": "#7EA8E0",
        "stroke": ("#4F8FDC", "#8F7FDD", "#E2A07C"),
        "end": "#FFF1E8",
        "card": "#0B1220",
    },
    "dark": {
        "ink": "#FFFFFF",
        "grad": (BLUE, VIOLET, WARM, BLUE),
        "emblem_fill": "#0B1220",
        "ring": "#B6C4DA",
        "chord": "#E2A07C",
        "noise": "#7EA8E0",
        "stroke": ("#5C9BE8", "#A98FF0", "#F0AE86"),
        "end": "#FFF1E8",
        "card": "#0B1220",
    },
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


def emblem_body(t):
    """The lockup's emblem, drawn in a 0..96 box (source geometry was 120)."""
    a, b, c = t["stroke"]
    return f'''
    <!-- card -->
    <rect x="0" y="0" width="96" height="96" rx="21" fill="{t['card']}"/>
    <g stroke="#7EA8E0" stroke-opacity="0.06" stroke-width="0.4">
      <path d="M0 24H96M0 48H96M0 72H96M24 0V96M48 0V96M72 0V96"/>
    </g>

    <g transform="translate(48 48) scale(0.615) translate(-60 -60)">
      <!-- ring, turning once every 44 s -->
      <g>
        <animateTransform attributeName="transform" type="rotate"
                          from="0 60 60" to="360 60 60" dur="44s" repeatCount="indefinite"/>
        <circle cx="60" cy="60" r="49" fill="none" stroke="{t['ring']}" stroke-opacity="0.26" stroke-width="1.1"/>
        <text fill="{t['ring']}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
              font-size="6.9" font-weight="500" letter-spacing="1.5">
          <textPath href="#lockRing" startOffset="0%">TWO-STEP &#183; TRAJECTORY + DISTRIBUTION &#183;</textPath>
        </text>
      </g>

      <!-- anchor chord -->
      <path d="M33 81 87 51" fill="none" stroke="{t['chord']}" stroke-width="1.5"
            stroke-linecap="round" stroke-dasharray="5 4.5" opacity="0">
        <animate attributeName="opacity" values="0;0;0.72;0.56;0.72;0;0"
                 keyTimes="0;0.52;0.62;0.7;0.86;0.94;1" dur="9s" repeatCount="indefinite"/>
      </path>

      <!-- two steps -->
      <path d="M33 81 58 51H87" fill="none" stroke="url(#lockBridge)" stroke-width="5"
            stroke-linecap="round" stroke-linejoin="round"
            stroke-dasharray="62" stroke-dashoffset="62">
        <animate attributeName="stroke-dashoffset" values="62;23;23;0;0;62;62"
                 keyTimes="0;0.16;0.26;0.4;0.9;0.94;1" dur="9s" repeatCount="indefinite"/>
      </path>

      <!-- the one intermediate state -->
      <g opacity="0">
        <animate attributeName="opacity" values="0;0;1;1;0;0"
                 keyTimes="0;0.14;0.2;0.9;0.94;1" dur="9s" repeatCount="indefinite"/>
        <circle cx="58" cy="51" r="4.4" fill="{t['emblem_fill']}" stroke="url(#lockBridge)" stroke-width="2.4"/>
        <circle cx="58" cy="51" r="1.4" fill="#E6EDF9"/>
      </g>

      <!-- noise -->
      <g fill="{t['noise']}">
        <circle cx="24" cy="72" r="1.9">
          <animate attributeName="opacity" values="0.3;0.85;0.3" dur="4.2s" repeatCount="indefinite"/>
        </circle>
        <circle cx="27" cy="86" r="1.4">
          <animate attributeName="opacity" values="0.2;0.7;0.2" dur="4.2s" begin="0.6s" repeatCount="indefinite"/>
        </circle>
        <circle cx="36" cy="90" r="1.1">
          <animate attributeName="opacity" values="0.15;0.6;0.15" dur="4.2s" begin="1.2s" repeatCount="indefinite"/>
        </circle>
      </g>

      <!-- endpoint -->
      <circle cx="87" cy="51" r="9" fill="url(#lockHalo)">
        <animate attributeName="opacity" values="0.55;1;0.55" dur="3.4s" repeatCount="indefinite"/>
      </circle>
      <circle cx="87" cy="51" r="3.4" fill="{t['end']}">
        <animate attributeName="r" values="3.1;3.9;3.1" dur="3.4s" repeatCount="indefinite"/>
      </circle>
    </g>
    '''


def build(theme):
    t = THEMES[theme]

    mark_h = 96                      # emblem height
    word_size = 74                   # cap height of the wordmark
    pad = 16

    d, w = outlines(REG, "StepBridge", word_size)
    word_w = w
    word_h = word_size * 1.44
    gap = 30

    width = round(pad * 2 + mark_h + gap + word_w)
    height = round(mark_h + pad * 2)

    # both elements share one centre line
    cy = height / 2
    mark_y = cy - mark_h / 2
    word_baseline = cy + word_size * 0.345   # optical centre of Instrument Serif

    a, b, c, d2 = t["grad"]

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}"
     width="{width}" height="{height}" role="img" aria-label="StepBridge">
  <title>StepBridge</title>
  <!--
    Emblem + wordmark on one line, composed here rather than in the README:
    GitHub strips style/vertical-align, so separate images sit on the baseline
    and read lopsided. SMIL still runs inside an image file.
  -->
  <defs>
    <linearGradient id="lockGrad" x1="0" y1="0" x2="{word_w:.0f}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="{a}"/>
      <stop offset="0.34" stop-color="{b}"/>
      <stop offset="0.62" stop-color="{c}"/>
      <stop offset="1" stop-color="{d2}"/>
    </linearGradient>
    <linearGradient id="lockShine" x1="0" y1="0" x2="{word_w * 0.32:.0f}" y2="0" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="{t['ink']}" stop-opacity="0"/>
      <stop offset="0.5" stop-color="{t['ink']}" stop-opacity="0.5"/>
      <stop offset="1" stop-color="{t['ink']}" stop-opacity="0"/>
      <animateTransform attributeName="gradientTransform" type="translate"
                        values="{-word_w * 0.4:.0f} 0; {word_w * 1.3:.0f} 0; {word_w * 1.3:.0f} 0"
                        keyTimes="0; 0.46; 1" dur="7.5s" repeatCount="indefinite"/>
    </linearGradient>
    <linearGradient id="lockBridge" x1="33" y1="81" x2="87" y2="51" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="{t['stroke'][0]}"/>
      <stop offset="0.5" stop-color="{t['stroke'][1]}"/>
      <stop offset="1" stop-color="{t['stroke'][2]}"/>
    </linearGradient>
    <radialGradient id="lockHalo" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#FFE0C9" stop-opacity="0.95"/>
      <stop offset="0.42" stop-color="#E2A07C" stop-opacity="0.42"/>
      <stop offset="1" stop-color="#E2A07C" stop-opacity="0"/>
    </radialGradient>
    <path id="lockRing" d="M60,60 m-49,0 a49,49 0 1,1 98,0 a49,49 0 1,1 -98,0"/>
  </defs>

  <g transform="translate({pad} {mark_y:.1f})">
{emblem_body(t)}
  </g>

  <g transform="translate({pad + mark_h + gap:.1f} {word_baseline:.1f})">
    <path d="{d}" fill="url(#lockGrad)"/>
    <path d="{d}" fill="url(#lockShine)"/>
  </g>
</svg>
'''
    p = os.path.join(HERE, f"lockup-{theme}.svg")
    open(p, "w", encoding="utf-8", newline="\n").write(svg)
    print(f"lockup-{theme}.svg  {width}x{height}  {round(os.path.getsize(p) / 1024)} KB")


for th in ("light", "dark"):
    build(th)
