"""Détoure les photos produits et les pose sur un fond blanc carré.

Usage : python scripts/white_bg.py <mapping.json> <dossier_sortie>
mapping.json : {"<id produit>": ["<url ou id photo Unsplash>", ...]}
Écrit <id>-<n>.jpg (1000x1000, fond blanc) et imprime le JSON
{id: ["/static/img/products/<id>-<n>.jpg", ...]}.
"""
import io, json, sys, urllib.request
from PIL import Image, ImageFilter
from rembg import remove, new_session

SIZE, FILL = 1000, 0.78  # le sac occupe ~78 % du carré
session = new_session("isnet-general-use")

def fetch(src):
    url = src if src.startswith("http") else \
        f"https://images.unsplash.com/photo-{src}?auto=format&fit=max&w=1600&q=90"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=60).read())).convert("RGB")

def on_white(img):
    cut = remove(img, session=session, post_process_mask=True)
    bbox = cut.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    cut = cut.crop(bbox)
    scale = min(SIZE * FILL / cut.width, SIZE * FILL / cut.height)
    cut = cut.resize((round(cut.width * scale), round(cut.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGB", (SIZE, SIZE), "white")
    x, y = (SIZE - cut.width) // 2, (SIZE - cut.height) // 2
    # ombre douce sous le sac
    shadow = Image.new("L", (SIZE, SIZE), 0)
    sh = Image.new("L", (int(cut.width * .8), max(12, cut.height // 14)), 70)
    shadow.paste(sh, (x + int(cut.width * .1), y + cut.height - sh.height // 2))
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    canvas = Image.composite(Image.new("RGB", (SIZE, SIZE), (215, 215, 215)), canvas, shadow)
    canvas.paste(cut, (x, y), cut)
    return canvas

mapping, out = json.load(open(sys.argv[1])), sys.argv[2]
result = {}
for pid, srcs in mapping.items():
    result[pid] = []
    for n, src in enumerate(srcs, 1):
        name = f"{pid}-{n}.jpg"
        on_white(fetch(src)).save(f"{out}/{name}", "JPEG", quality=86, optimize=True, progressive=True)
        result[pid].append(f"/static/img/products/{name}")
        print("ok", name, file=sys.stderr)
print(json.dumps(result))
