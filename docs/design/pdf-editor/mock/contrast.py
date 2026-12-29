# Text contrast from the screenshots themselves (WCAG 2 ratio). For each sampled text box: the background is the most
# common colour in the box, the text colour is the pixel that differs most from it (the core of a glyph).
# Usage: python3 contrast.py rects.json   (rects.json from MEASURE=rects.json in shots.js)
import json, sys, pathlib
from collections import Counter
from PIL import Image
shots = pathlib.Path(__file__).parent.parent / 'shots'
def lum(c):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = c[:3]
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)
rects = json.load(open(sys.argv[1]))
worst = 99
for name, items in rects.items():
    im = Image.open(shots / (name + '.png')).convert('RGB')
    for q, l, t, r, b in items:
        box = im.crop((max(l, 0), max(t, 0), min(r, im.width), min(b, im.height)))
        px = list(box.get_flattened_data() if hasattr(box, "get_flattened_data") else box.getdata())
        if not px: continue
        bg = Counter(px).most_common(1)[0][0]
        fg = max(px, key=lambda p: ratio(p, bg))
        k = ratio(fg, bg); worst = min(worst, k)
        print(f'{k:5.2f}  {"OK " if k >= 4.5 else "LOW"}  {name:28s} {q}')
print('lowest', round(worst, 2))
