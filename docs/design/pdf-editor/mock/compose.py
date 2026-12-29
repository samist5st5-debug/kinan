# Joins the light and dark tab-strip close-ups into shots/pdf-tab-icon.png (light on the right, as Arabic reads first).
from PIL import Image, ImageDraw
import pathlib
d = pathlib.Path(__file__).parent.parent / 'shots'
a, b = Image.open(d / 'pdf-tab-icon-light.png').convert('RGB'), Image.open(d / 'pdf-tab-icon-dark.png').convert('RGB')
gap = 24
out = Image.new('RGB', (a.width + b.width + gap, max(a.height, b.height)), (128, 128, 128))
out.paste(b, (0, 0)); out.paste(a, (b.width + gap, 0))
out.save(d / 'pdf-tab-icon.png')
(d / 'pdf-tab-icon-light.png').unlink(); (d / 'pdf-tab-icon-dark.png').unlink()
print('pdf-tab-icon.png', out.size)
