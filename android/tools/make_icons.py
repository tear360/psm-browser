"""Draws the PSM Browser launcher icons for all Android densities."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FONT_PATH = os.path.join(ROOT, "web", "fonts", "Bungee-Regular.ttf")
RES_DIR = os.path.join(ROOT, "android", "res")

DENSITIES = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}


def render(size):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # Yellow background with a thick black border, like the browser chrome.
    border = max(2, size // 24)
    d.rectangle([0, 0, size - 1, size - 1], fill=(0, 0, 0, 255))
    d.rectangle([border, border, size - 1 - border, size - 1 - border], fill=(255, 230, 0, 255))
    # Pink tilted plate.
    inset = size // 5
    d.rectangle([inset, size // 4, size - inset, size - size // 4], fill=(255, 0, 200, 255),
                outline=(0, 0, 0, 255), width=max(1, size // 36))
    # "PSM" text in Bungee with a black outline.
    font_size = int(size * 0.34)
    font = ImageFont.truetype(FONT_PATH, font_size)
    stroke = max(1, size // 48)
    text = "PSM"
    bbox = d.textbbox((0, 0), text, font=font, stroke_width=stroke)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (size - tw) / 2 - bbox[0]
    y = (size - th) / 2 - bbox[1]
    d.text((x, y), text, font=font, fill=(255, 255, 255, 255), stroke_width=stroke,
           stroke_fill=(0, 0, 0, 255))
    return img.convert("RGB")


def main():
    for density, size in DENSITIES.items():
        folder = os.path.join(RES_DIR, "mipmap-" + density)
        os.makedirs(folder, exist_ok=True)
        path = os.path.join(folder, "ic_launcher.png")
        render(size).save(path, "PNG")
        print("icon:", path, size)


if __name__ == "__main__":
    main()
