#!/usr/bin/env python3
"""
PRÉVIAS VISUAIS DA INTEGRAÇÃO — renderiza os mapas demo (praça/
cidade, floresta, caverna) com os assets REAIS, a partir dos MESMOS
dados que o motor usa (mapas do cliente + catálogos públicos):

- chão: tiles do master sheet do Pacote 01 (coords do tileset "reais");
- decoração/construções: PNGs dos catálogos, posicionados pela
  ÂNCORA do manifest (mesma convenção do WorldScene);
- NPCs e monstros (nos pontos de spawn): frame idle-sul das folhas
  dos Pacotes 03/04.

A composição segue a ordem do motor: chão primeiro, depois tudo em
Y-sort pela base (pés/âncora). Saída: previews-integracao/*.png
(fora de assets/ — assets/ é somente leitura para esta etapa).

Uso: python3 tools/render-previews.py
"""
import json
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, "client", "public", "assets")
OUT = os.path.join(ROOT, "previews-integracao")
os.makedirs(OUT, exist_ok=True)


def load_json(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


# --- tileset real: id numérico -> retângulo no master sheet -----------------
reais = load_json(os.path.join(PUBLIC, "tilesets", "reais", "manifest.json"))
coords = load_json(os.path.join(PUBLIC, "tilesets", "reais", "coords.json"))
sheet = Image.open(os.path.join(PUBLIC, "tilesets", "reais", "master_sheet.png")).convert("RGBA")
tile_rect = {}
for t in reais["tiles"]:
    r = coords[t["name"]]
    tile_rect[t["id"]] = (r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"])

# --- catálogos do cliente ----------------------------------------------------
def catalog(file):
    data = load_json(os.path.join(PUBLIC, file))
    return {e["id"]: e for e in data["entries"]}

entities = catalog("catalogo.json")
world = catalog("catalogo-mundo.json")

img_cache = {}
def get_img(rel):
    if rel not in img_cache:
        img_cache[rel] = Image.open(os.path.join(PUBLIC, rel)).convert("RGBA")
    return img_cache[rel]


def draw_asset(canvas, entry, dx, dy, frame=0):
    img = get_img(entry["sheet"])
    if "rect" in entry and entry["rect"]:
        r = entry["rect"]
        sprite = img.crop((r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]))
    else:
        fw, fh = entry["frameWidth"], entry["frameHeight"]
        cols = img.width // fw
        sx, sy = (frame % cols) * fw, (frame // cols) * fh
        sprite = img.crop((sx, sy, sx + fw, sy + fh))
    canvas.alpha_composite(sprite, (int(dx), int(dy)))
    return sprite.size


def render(map_id, out_name):
    m = load_json(os.path.join(PUBLIC, "maps", f"{map_id}.json"))
    W, H, TS = m["width"], m["height"], m["tileSize"]
    canvas = Image.new("RGBA", (W * TS, H * TS), (0, 0, 0, 255))

    # chão
    for ty in range(H):
        for tx in range(W):
            tid = m["tiles"][ty * W + tx]
            tile = sheet.crop(tile_rect[tid])
            canvas.alpha_composite(tile, (tx * TS, ty * TS))

    drawables = []  # (sortY, função)
    for p in m.get("decor", []):
        e = world.get(p["asset"])
        if not e:
            continue
        anchor = e.get("anchor") or {"x": e["rect"]["w"] // 2, "y": e["rect"]["h"]}
        dx = p["x"] * TS + TS // 2 - anchor["x"]
        dy = (p["y"] + 1) * TS - anchor["y"]
        drawables.append(((p["y"] + 1) * TS, lambda e=e, dx=dx, dy=dy: draw_asset(canvas, e, dx, dy)))
    for p in m.get("buildings", []):
        e = world.get(p["asset"])
        if not e:
            continue
        foot_h = e.get("footprint", {}).get("h", e["rect"]["h"] // TS)
        dx, dy = p["x"] * TS, p["y"] * TS
        drawables.append(((p["y"] + foot_h) * TS, lambda e=e, dx=dx, dy=dy: draw_asset(canvas, e, dx, dy)))
    for n in m.get("npcs", []):
        e = entities.get(n["sprite"])
        if not e:
            continue
        fw, fh = e["frameWidth"], e["frameHeight"]
        dx = n["x"] * TS + TS // 2 - fw // 2
        dy = (n["y"] + 1) * TS - fh
        drawables.append(((n["y"] + 1) * TS, lambda e=e, dx=dx, dy=dy: draw_asset(canvas, e, dx, dy, frame=0)))
    for s in m.get("monsterSpawns", []):
        e = entities.get(s["monsterId"])
        if not e:
            continue
        fw, fh = e["frameWidth"], e["frameHeight"]
        dx = s["x"] * TS + TS // 2 - fw // 2
        dy = (s["y"] + 1) * TS - fh
        drawables.append(((s["y"] + 1) * TS, lambda e=e, dx=dx, dy=dy: draw_asset(canvas, e, dx, dy, frame=0)))

    for _, fn in sorted(drawables, key=lambda d: d[0]):
        fn()

    out = os.path.join(OUT, out_name)
    canvas.convert("RGB").save(out)
    print(f"prévia: {out} ({canvas.width}x{canvas.height})")


render("praca", "cidade.png")
render("floresta", "floresta.png")
render("caverna", "caverna.png")
render("deserto", "deserto.png")
render("gelo", "gelo.png")
render("pantano", "pantano.png")
render("castelo", "castelo.png")
