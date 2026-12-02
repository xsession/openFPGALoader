from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1]
assets = root / 'assets'
assets.mkdir(exist_ok=True)
size = 512
img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# Graphite industrial plate with a cut corner.
plate = [(22, 22), (430, 22), (490, 82), (490, 490), (22, 490)]
d.polygon(plate, fill=(12, 17, 22, 255), outline=(78, 91, 103, 255))
d.line([(34, 34), (424, 34), (478, 88)], fill=(255, 138, 31, 255), width=12)

# Hazard rail.
for x in range(34, 450, 44):
    d.polygon([(x, 452), (x + 22, 452), (x + 2, 490), (x - 20, 490)], fill=(255, 138, 31, 255))
d.rectangle((34, 452, 456, 490), outline=(72, 53, 34, 255), width=3)

# Circuit/cyan status traces.
d.line((334, 104, 450, 104, 450, 164), fill=(35, 199, 217, 255), width=8)
d.ellipse((442, 156, 458, 172), fill=(35, 199, 217, 255))
d.line((62, 105, 153, 105, 196, 148), fill=(35, 199, 217, 190), width=5)
d.ellipse((188, 140, 204, 156), fill=(35, 199, 217, 220))

def font(names, size):
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()

bold = font(['segoeuib.ttf', 'arialbd.ttf', 'DejaVuSans-Bold.ttf'], 168)
mono = font(['consolab.ttf', 'courbd.ttf', 'DejaVuSansMono-Bold.ttf'], 42)
d.text((70, 156), 'OF', font=bold, fill=(242, 247, 251, 255), stroke_width=5, stroke_fill=(3, 5, 7, 255))
d.text((70, 338), 'FPGA LOADER', font=mono, fill=(255, 155, 55, 255), stroke_width=2, stroke_fill=(3, 5, 7, 255))

png = assets / 'icon.png'
img.save(png)
img.save(assets / 'icon.ico', sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
print(f'generated {png} and icon.ico')
