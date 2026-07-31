#!/usr/bin/env python3
"""Render STĀGE email logo + gift pass from the landing-page brand spec.

Brand:
  Font: Bricolage Grotesque ExtraBold (wght=800)
  Gradient: #a78bfa -> #4dffb4
  Background: #0d0d18
"""

from __future__ import annotations

import io
import math
import os
import struct
import sys
import urllib.request
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
FONTS = ROOT / "assets" / ".fonts"
ASSETS.mkdir(parents=True, exist_ok=True)
FONTS.mkdir(parents=True, exist_ok=True)

VIOLET = (167, 139, 250)
MINT = (77, 255, 180)
BG = (13, 13, 24)
CARD_BG = (20, 26, 46)
CARD_BORDER = (55, 72, 120)
WHITE = (255, 255, 255)
MUTED = (184, 180, 209)

WORDMARK = "STĀGE"
FONT_URLS = [
    # Google Fonts GitHub mirror of Bricolage Grotesque static ExtraBold.
    "https://github.com/google/fonts/raw/main/ofl/bricolagegrotesque/BricolageGrotesque%5Bopsz%2Cwdth%2Cwght%5D.ttf",
    "https://raw.githubusercontent.com/google/fonts/main/ofl/bricolagegrotesque/BricolageGrotesque%5Bopsz%2Cwdth%2Cwght%5D.ttf",
]


def download_font() -> Path:
    dest = FONTS / "BricolageGrotesque-Variable.ttf"
    if dest.exists() and dest.stat().st_size > 10_000:
        return dest
    last_err: Exception | None = None
    for url in FONT_URLS:
        try:
            print(f"Downloading font: {url}")
            with urllib.request.urlopen(url, timeout=60) as resp:
                data = resp.read()
            if len(data) < 10_000:
                raise RuntimeError(f"font download too small: {len(data)} bytes")
            dest.write_bytes(data)
            return dest
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            print(f"Font download failed: {exc}")
    raise RuntimeError(f"Could not download Bricolage Grotesque: {last_err}")


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def gradient_color(t: float) -> tuple[int, int, int]:
    t = max(0.0, min(1.0, t))
    return (
        int(lerp(VIOLET[0], MINT[0], t)),
        int(lerp(VIOLET[1], MINT[1], t)),
        int(lerp(VIOLET[2], MINT[2], t)),
    )


def render_wordmark(font_path: Path, size: int, letter_spacing: int = 8) -> "Image.Image":
    from PIL import Image, ImageDraw, ImageFont

    # Variable font: force ExtraBold if supported; otherwise rely on default axis.
    try:
        font = ImageFont.truetype(str(font_path), size=size)
        if hasattr(font, "set_variation_by_axes"):
            # opsz / wdth / wght — ExtraBold = 800
            font.set_variation_by_axes([14, 100, 800])
    except Exception:
        font = ImageFont.truetype(str(font_path), size=size)

    # Measure with letter-spacing applied.
    widths = []
    heights = []
    for ch in WORDMARK:
        bbox = font.getbbox(ch)
        widths.append(bbox[2] - bbox[0])
        heights.append(bbox[3] - bbox[1])
    total_w = sum(widths) + letter_spacing * (len(WORDMARK) - 1)
    total_h = max(heights) + 8

    mask = Image.new("L", (total_w + 4, total_h + 4), 0)
    draw = ImageDraw.Draw(mask)
    x = 2
    baseline_y = 2
    for i, ch in enumerate(WORDMARK):
        draw.text((x, baseline_y), ch, fill=255, font=font)
        x += widths[i] + letter_spacing

    # Build gradient fill matching mask size.
    grad = Image.new("RGBA", mask.size, (0, 0, 0, 0))
    px = grad.load()
    w = mask.size[0]
    for gx in range(w):
        color = gradient_color(gx / max(1, w - 1))
        for gy in range(mask.size[1]):
            px[gx, gy] = (*color, 255)

    out = Image.new("RGBA", mask.size, (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    return out


def build_logo(font_path: Path) -> Path:
    from PIL import Image, ImageDraw

    # 2x retina: display ~300px wide → render ~600px canvas.
    canvas_w, canvas_h = 600, 200
    img = Image.new("RGBA", (canvas_w, canvas_h), (*BG, 255))
    word = render_wordmark(font_path, size=92, letter_spacing=10)

    # Optical center (slightly above geometric middle).
    x = (canvas_w - word.size[0]) // 2
    y = (canvas_h - word.size[1]) // 2 - 8
    img.paste(word, (x, y), word)

    # Thin gradient rule under the wordmark.
    draw = ImageDraw.Draw(img)
    rule_w = min(280, word.size[0] + 40)
    rule_x0 = (canvas_w - rule_w) // 2
    rule_y = y + word.size[1] + 14
    for i in range(rule_w):
        color = gradient_color(i / max(1, rule_w - 1))
        draw.line([(rule_x0 + i, rule_y), (rule_x0 + i, rule_y + 2)], fill=(*color, 255))

    out = ASSETS / "stage-email-logo-v2.png"
    img.convert("RGB").save(out, format="PNG", optimize=True)
    print(f"Wrote {out} ({out.stat().st_size / 1024:.1f} KB)")
    return out


def build_gift_pass(font_path: Path) -> Path:
    from PIL import Image, ImageDraw, ImageFont

    canvas_w, canvas_h = 480, 300
    img = Image.new("RGBA", (canvas_w, canvas_h), (*BG, 255))
    draw = ImageDraw.Draw(img)

    # Card
    margin = 24
    card = [margin, margin, canvas_w - margin, canvas_h - margin]
    draw.rounded_rectangle(card, radius=20, fill=(*CARD_BG, 255), outline=(*CARD_BORDER, 255), width=2)

    # Accent gradient bar at top of card
    for i in range(canvas_w - 2 * margin - 4):
        color = gradient_color(i / max(1, canvas_w - 2 * margin - 5))
        draw.line(
            [(margin + 2 + i, margin + 2), (margin + 2 + i, margin + 5)],
            fill=(*color, 255),
        )

    word = render_wordmark(font_path, size=48, letter_spacing=6)
    wx = (canvas_w - word.size[0]) // 2
    img.paste(word, (wx, 60), word)

    # Gift badge — drawn icon (emoji fonts are unreliable in PIL)
    cx, cy, r = canvas_w // 2, 155, 30
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*MINT, 255))
    box_w, box_h = 22, 16
    left = cx - box_w // 2
    top = cy - 4
    dark = (8, 8, 16)
    draw.rounded_rectangle(
        [left, top, left + box_w, top + box_h], radius=2, fill=(*dark, 255)
    )
    draw.rounded_rectangle(
        [left - 2, top - 7, left + box_w + 2, top], radius=2, fill=(*dark, 255)
    )
    draw.rectangle([cx - 2, top - 7, cx + 2, top + box_h], fill=(*VIOLET, 255))
    draw.rectangle([left - 2, cy - 1, left + box_w + 2, cy + 3], fill=(*VIOLET, 255))
    draw.ellipse([cx - 10, top - 16, cx - 1, top - 7], outline=(*VIOLET, 255), width=2)
    draw.ellipse([cx + 1, top - 16, cx + 10, top - 7], outline=(*VIOLET, 255), width=2)

    try:
        label_font = ImageFont.truetype(str(font_path), size=18)
        if hasattr(label_font, "set_variation_by_axes"):
            label_font.set_variation_by_axes([14, 100, 700])
        small_font = ImageFont.truetype(str(font_path), size=14)
        if hasattr(small_font, "set_variation_by_axes"):
            small_font.set_variation_by_axes([14, 100, 600])
    except Exception:
        label_font = ImageFont.load_default()
        small_font = label_font

    draw.text((canvas_w // 2, 210), "FOUNDERS GIFT PASS", fill=WHITE, font=label_font, anchor="mm")
    draw.text((canvas_w // 2, 236), "Reserved for early access", fill=MUTED, font=small_font, anchor="mm")

    out = ASSETS / "stage-gift-pass-v2.png"
    img.convert("RGB").save(out, format="PNG", optimize=True)
    print(f"Wrote {out} ({out.stat().st_size / 1024:.1f} KB)")
    return out


def main() -> int:
    try:
        from PIL import Image  # noqa: F401
    except ImportError:
        print("Installing Pillow...")
        os.system(f'"{sys.executable}" -m pip install pillow -q')
        from PIL import Image  # noqa: F401

    font_path = download_font()
    logo = build_logo(font_path)
    gift = build_gift_pass(font_path)
    print("Done:", logo.name, gift.name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
