#!/usr/bin/env python3
"""Prepares the portrait cut-outs in images/ for the site and writes them to src/photos/ as WebP.

For each photo: crop to the figure, replace the pale fringe the studio backdrop left around the edge with
the figure's own colours, pull the edge in slightly, resize and compress. Nothing inside the figure changes.

Usage: python3 tools/photos.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "photos"

# name -> (source, output height in px, WebP quality)
PHOTOS = {
    "hero": ("IMD_0007.png", 1440, 84),    # home screen: three-quarter, looking at the camera
    "about": ("IMD_0003.png", 1200, 82),   # about: facing the camera, hands clasped
}


def spread_colour(rgb, known, rounds):
    """Grows the colours of `known` pixels outwards, one pixel per round, into the pixels beside them."""
    rgb = rgb.astype(np.float32)
    known = known.copy()
    for _ in range(rounds):
        total = np.zeros_like(rgb)
        count = np.zeros(known.shape, np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                k = np.roll(np.roll(known, dy, 0), dx, 1)
                total += np.roll(np.roll(rgb, dy, 0), dx, 1) * k[..., None]
                count += k
        grow = (count > 0) & ~known
        rgb[grow] = total[grow] / count[grow][:, None]
        known |= grow
    return rgb


def prepare(source, height, quality, out):
    im = Image.open(ROOT / "images" / source).convert("RGBA")
    alpha = np.asarray(im.getchannel("A"))
    ys, xs = np.nonzero(alpha > 8)
    pad = int(0.012 * im.height)
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(im.width, xs.max() + pad), min(im.height, ys.max() + 1))
    im = im.crop(box)

    rgba = np.asarray(im).astype(np.float32)
    a = rgba[..., 3] / 255.0
    # Pixels well inside the figure keep their colour; everything else takes the colour of the nearest of them.
    solid = Image.fromarray(((a > 0.97) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))
    inside = np.asarray(solid) > 0
    filled = spread_colour(rgba[..., :3], inside, rounds=14)
    rgb = np.where(inside[..., None], rgba[..., :3], filled)
    # Pull the edge in a little so no backdrop survives, and keep it soft.
    a = np.clip((a - 0.1) / 0.9, 0, 1) ** 1.15

    clean = Image.fromarray(np.dstack([rgb, a * 255]).clip(0, 255).astype(np.uint8), "RGBA")
    width = round(clean.width * height / clean.height)
    clean = clean.resize((width, height), Image.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True)
    clean.save(OUT / f"{out}.webp", "WEBP", quality=quality, method=6, exact=True)
    print(f"{out}.webp  {width}x{height}  {(OUT / f'{out}.webp').stat().st_size / 1024:.0f} KB  from {source} crop {box}")


if __name__ == "__main__":
    for name, (source, height, quality) in PHOTOS.items():
        prepare(source, height, quality, name)
