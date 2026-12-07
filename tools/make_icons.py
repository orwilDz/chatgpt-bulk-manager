#!/usr/bin/env python3
"""Generate the extension icons (run from the project root)."""
from pathlib import Path
from PIL import Image, ImageDraw

SIZE = 512
OUT = Path(__file__).resolve().parent.parent / "icons"


def rounded(draw, box, radius, **kwargs):
    draw.rounded_rectangle(box, radius=radius, **kwargs)


def build():
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Green rounded square, close to ChatGPT's accent colour.
    rounded(d, (0, 0, SIZE - 1, SIZE - 1), 112, fill=(16, 163, 127, 255))

    # White outlined checkbox.
    rounded(d, (128, 128, 384, 384), 58, outline=(255, 255, 255, 255), width=30)

    # Tick.
    d.line([(196, 260), (246, 310)], fill=(255, 255, 255, 255), width=34, joint="curve")
    d.line([(246, 310), (330, 212)], fill=(255, 255, 255, 255), width=34, joint="curve")
    for x, y in ((196, 260), (330, 212), (246, 310)):
        d.ellipse((x - 17, y - 17, x + 17, y + 17), fill=(255, 255, 255, 255))

    OUT.mkdir(parents=True, exist_ok=True)
    for size in (16, 32, 48, 128):
        img.resize((size, size), Image.LANCZOS).save(OUT / f"icon{size}.png")
    img.save(OUT / "icon512.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    build()
