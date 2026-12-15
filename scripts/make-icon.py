from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT = ROOT / "src" / "fonts" / "BungeeShade-Regular.ttf"
SIZE = 512

img = Image.new("RGBA", (SIZE, SIZE), "#ff00c8")
draw = ImageDraw.Draw(img)

# ugly tiled frame
tile = 32
for y in range(0, SIZE, tile):
    for x in range(0, SIZE, tile):
        if x < 24 or y < 24 or x >= SIZE - 24 or y >= SIZE - 24:
            draw.rectangle([x, y, x + tile - 2, y + tile - 2], fill="#c8ff00" if ((x // tile + y // tile) % 2 == 0) else "#00f0ff")

# off-center boxes
draw.rectangle([58, 96, 478, 448], fill="#7a00ff")
draw.rectangle([36, 58, 456, 410], fill="#fff200", outline="#000000", width=10)
draw.rectangle([54, 76, 438, 392], fill="#ff00c8", outline="#ff002b", width=8)

# background stripes inside
for i in range(0, 512, 48):
    draw.polygon([(54 + i, 76), (84 + i, 76), (24 + i, 392), (-6 + i, 392)], fill="#ff4bd8")

text = "PSM"
font = ImageFont.truetype(str(FONT), 190)
bbox = draw.textbbox((0, 0), text, font=font)
while (bbox[2] - bbox[0]) > 330 or (bbox[3] - bbox[1]) > 180:
    font = ImageFont.truetype(str(FONT), font.size - 4)
    bbox = draw.textbbox((0, 0), text, font=font)
w = bbox[2] - bbox[0]
h = bbox[3] - bbox[1]
x = (SIZE - w) // 2 - bbox[0] + 6
y = 240 - h // 2 - bbox[1]

draw.text((x - 12, y + 12), text, font=font, fill="#0000ff")
draw.text((x + 10, y + 10), text, font=font, fill="#ff002b")
draw.text((x, y), text, font=font, fill="#c8ff00", stroke_width=5, stroke_fill="#000000")

# bottom badge
draw.rectangle([156, 410, 372, 470], fill="#00f0ff", outline="#000000", width=8)
badge_font = ImageFont.truetype(str(ROOT / "src" / "fonts" / "Bungee-Regular.ttf"), 32)
b = draw.textbbox((0, 0), "BROWSER", font=badge_font)
draw.text(((SIZE - (b[2] - b[0])) // 2 - b[0], 440 - (b[3] - b[1]) // 2 - b[1]), "BROWSER", font=badge_font, fill="#4b0082")

build = ROOT / "build"
icons = build / "icons"
assets = ROOT / "src" / "assets"
icons.mkdir(parents=True, exist_ok=True)
assets.mkdir(parents=True, exist_ok=True)

img.save(build / "icon.png")
img.resize((256, 256), Image.LANCZOS).save(assets / "icon.png")

sizes = [16, 24, 32, 48, 64, 128, 256, 512]
for s in sizes:
    img.resize((s, s), Image.LANCZOS).save(icons / f"{s}x{s}.png")

ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
img.save(build / "icon.ico", format="ICO", sizes=ico_sizes)
print("icons written")
