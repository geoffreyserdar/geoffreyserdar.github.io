#!/usr/bin/env python3
"""Fill unnamed Lake Minnetonka water with named bay polygons.

Keeps the 12 existing full-guide bay paths unchanged. Remaining lake water is
assigned by geodesic nearest-seed on the water raster, then clipped so the new
shapes never cover those 12 bays.

Run: python3 scripts/build-named-bays.py
"""
from __future__ import annotations

import json
import re
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw
from shapely.geometry import MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parents[1]
MAP_PATH = ROOT / "assets/lake-map/lake-minnetonka.json"
PREVIEW = Path("/tmp/lake-ref/named-bays.png")

# Soft water tints: readable on the pale lake, quieter than the 12 flagship fills.
SOFT = [
    "#7BA3B0",
    "#86AAB4",
    "#6E9AA6",
    "#90B4BC",
    "#759EAA",
    "#82ADB6",
    "#6996A3",
    "#8BB0B8",
]

# Seeds sit on uncovered water. Covered OSM centroids (Cooks, Priest, Phelps,
# Gideon, Emerald, Tanager) are snapped to the leftover water those names occupy.
NEW_BAYS = [
    {
        "id": "halsted-bay",
        "name": "Halsted's Bay",
        "short": "Halsted's",
        "seed": (113.2, 427.6),
        "tier": 2,
        "towns": [("Minnetrista", "/minnetrista/"), ("Mound", "/mound/")],
        "href": "/minnetrista/",
        "cta": "Open the Minnetrista guide",
        "story": "Halsted's Bay is the westernmost bay of Lake Minnetonka, on the Minnetrista and Mound shore. Six Mile Creek enters from the west, and Halstead Drive has a public boat launch.",
    },
    {
        "id": "priest-bay",
        "name": "Priest's Bay",
        "short": "Priest's",
        "seed": (140.5, 396.4),
        "tier": 3,
        "towns": [("Minnetrista", "/minnetrista/"), ("Mound", "/mound/")],
        "href": "/minnetrista/",
        "cta": "Open the Minnetrista guide",
        "story": "Priest's Bay is the west-end water just east of Halsted's Bay, along the Minnetrista and Mound shore.",
    },
    {
        "id": "cooks-bay",
        "name": "Cooks Bay",
        "short": "Cooks",
        "seed": (168.0, 422.0),
        "tier": 2,
        "towns": [("Mound", "/mound/")],
        "href": "/mound/",
        "cta": "Open the Mound guide",
        "story": "Cooks Bay is the historic Mound shoreline on the west end of Lake Minnetonka, between Priest's Bay and the Upper Lake.",
    },
    {
        "id": "phelps-bay",
        "name": "Phelps Bay",
        "short": "Phelps Bay",
        "seed": (210.0, 430.0),
        "tier": 3,
        "towns": [("Minnetrista", "/minnetrista/"), ("Shorewood", "/shorewood/")],
        "href": "/minnetrista/",
        "cta": "Open the Minnetrista guide",
        "story": "Phelps Bay is the south Upper Lake water by Phelps Island, between the Upper Lake and Smithtown Bay.",
    },
    {
        "id": "harrison-bay",
        "name": "Harrison Bay",
        "short": "Harrison",
        "seed": (208.3, 297.8),
        "tier": 2,
        "towns": [("Minnetrista", "/minnetrista/"), ("Mound", "/mound/")],
        "href": "/minnetrista/",
        "cta": "Open the Minnetrista guide",
        "story": "Harrison Bay is a northwest bay of Lake Minnetonka on the Minnetrista and Mound shore, south of Jennings Bay.",
    },
    {
        "id": "jennings-bay",
        "name": "Jennings Bay",
        "short": "Jennings",
        "seed": (214.2, 244.9),
        "tier": 2,
        "towns": [("Minnetrista", "/minnetrista/")],
        "href": "/minnetrista/",
        "cta": "Open the Minnetrista guide",
        "story": "Jennings Bay is the northwest arm of Lake Minnetonka in Minnetrista, north of Harrison Bay and west of the West Arm.",
    },
    {
        "id": "forest-lake",
        "name": "Forest Lake",
        "short": "Forest",
        "seed": (259.2, 250.7),
        "tier": 3,
        "towns": [("Orono", "/orono/")],
        "href": "/orono/",
        "cta": "Open the Orono guide",
        "story": "Forest Lake is a connected lake on the northwest side of Lake Minnetonka in Orono, beside Jennings Bay and the West Arm.",
    },
    {
        "id": "west-arm",
        "name": "West Arm",
        "short": "West Arm",
        "seed": (266.1, 279.7),
        "tier": 2,
        "towns": [("Orono", "/orono/"), ("Mound", "/mound/"), ("Spring Park", "/spring-park/")],
        "href": "/orono/",
        "cta": "Open the Orono guide",
        "story": "The West Arm is the northwest reach of Lake Minnetonka between Orono, Mound, and Spring Park, east of Jennings Bay.",
    },
    {
        "id": "seton-lake",
        "name": "Seton Lake",
        "short": "Seton",
        "seed": (228.9, 335.4),
        "tier": 3,
        "towns": [("Mound", "/mound/")],
        "href": "/mound/",
        "cta": "Open the Mound guide",
        "story": "Seton Lake is a connected lake on the Mound side of the west Upper Lake, reached by the Seton Lake channel.",
    },
    {
        "id": "emerald-lake",
        "name": "Emerald Lake",
        "short": "Emerald",
        "seed": (226.0, 345.0),
        "tier": 3,
        "towns": [("Mound", "/mound/")],
        "href": "/mound/",
        "cta": "Open the Mound guide",
        "story": "Emerald Lake is a small connected lake on the Mound shore of the west Upper Lake, next to Seton Lake.",
    },
    {
        "id": "black-lake",
        "name": "Black Lake",
        "short": "Black Lake",
        "seed": (267.9, 344.1),
        "tier": 3,
        "towns": [("Mound", "/mound/"), ("Spring Park", "/spring-park/")],
        "href": "/mound/",
        "cta": "Open the Mound guide",
        "story": "Black Lake is a connected lake on the west Upper Lake at Mound and Spring Park, reached through the Black Lake channel.",
    },
    {
        "id": "spring-park-bay",
        "name": "Spring Park Bay",
        "short": "Spring Park",
        "seed": (291.1, 354.3),
        "seeds": [(291.1, 354.3), (300.0, 368.0)],
        "tier": 2,
        "towns": [("Spring Park", "/spring-park/"), ("Mound", "/mound/")],
        "href": "/spring-park/",
        "cta": "Open the Spring Park guide",
        "story": "Spring Park Bay is the east Upper Lake water off Spring Park, between Black Lake and Carman Bay.",
    },
    {
        "id": "east-upper-lake",
        "name": "East Upper Lake",
        "short": "East Upper",
        "seed": (318.0, 412.0),
        "tier": 3,
        "towns": [("Shorewood", "/shorewood/"), ("Tonka Bay", "/tonka-bay/"), ("Spring Park", "/spring-park/")],
        "href": "/shorewood/",
        "cta": "Open the Shorewood guide",
        "story": "East Upper Lake is the open Upper Lake water south of Carman Bay, toward Shorewood, Tonka Bay, and the Narrows.",
    },
    {
        "id": "stubbs-bay",
        "name": "Stubbs Bay",
        "short": "Stubbs",
        "seed": (328.7, 176.4),
        "tier": 3,
        "towns": [("Orono", "/orono/")],
        "href": "/orono/",
        "cta": "Open the Orono guide",
        "story": "Stubbs Bay is the quiet north bay of Lake Minnetonka in Orono, at the head of the North Arm.",
    },
    {
        "id": "maxwell-bay",
        "name": "Maxwell Bay",
        "short": "Maxwell",
        "seed": (360.5, 217.3),
        "tier": 2,
        "towns": [("Orono", "/orono/")],
        "href": "/orono/",
        "cta": "Open the Orono guide",
        "story": "Maxwell Bay is the Orono bay east of the North Arm and north of Crystal Bay, with city public access on the shore.",
    },
    {
        "id": "smith-bay",
        "name": "Smith Bay",
        "short": "Smith Bay",
        "seed": (472.5, 242.0),
        "tier": 3,
        "towns": [("Orono", "/orono/")],
        "href": "/orono/",
        "cta": "Open the Orono guide",
        "story": "Smith Bay is the Orono bay on the north shore of the Lower Lake, between Crystal Bay and Browns Bay.",
    },
    {
        "id": "tanager-lake",
        "name": "Tanager Lake",
        "short": "Tanager",
        "seed": (510.0, 198.0),
        "tier": 3,
        "towns": [("Orono", "/orono/")],
        "href": "/orono/",
        "cta": "Open the Orono guide",
        "story": "Tanager Lake is a connected lake on the north shore of Lake Minnetonka in Orono, west of Browns Bay, reached under the Tanager channel bridge.",
    },
    {
        "id": "lower-lake",
        "name": "Lower Lake",
        "short": "Lower Lake",
        "seed": (513.5, 366.5),
        "seeds": [(513.5, 366.5), (500.0, 310.0), (468.0, 332.0), (545.0, 340.0)],
        "tier": 2,
        "towns": [("Deephaven", "/deephaven/"), ("Minnetonka Beach", "/minnetonka-beach/"), ("Orono", "/orono/")],
        "href": "/deephaven/",
        "cta": "Open the Deephaven guide",
        "story": "The Lower Lake is the big eastern body of Lake Minnetonka, with Big Island in the middle and shoreline in Deephaven, Orono, Minnetonka Beach, and Minnetonka.",
    },
    {
        "id": "echo-bay",
        "name": "Echo Bay",
        "short": "Echo Bay",
        "seed": (444.1, 396.4),
        "tier": 3,
        "towns": [("Shorewood", "/shorewood/"), ("Tonka Bay", "/tonka-bay/")],
        "href": "/shorewood/",
        "cta": "Open the Shorewood guide",
        "story": "Echo Bay is the south Lower Lake pocket off Shorewood and Tonka Bay, west of Excelsior Bay.",
    },
    {
        "id": "gideon-bay",
        "name": "Gideon Bay",
        "short": "Gideon",
        "seed": (410.0, 440.0),
        "tier": 2,
        "towns": [("Tonka Bay", "/tonka-bay/"), ("Shorewood", "/shorewood/"), ("Excelsior", "/excelsior/")],
        "href": "/tonka-bay/",
        "cta": "Open the Tonka Bay guide",
        "story": "Gideon Bay is the south-shore bay off Tonka Bay, Shorewood, and Excelsior, west of St. Albans Bay and named for Peter Gideon's orchard shore.",
    },
    {
        "id": "grays-bay",
        "name": "Grays Bay",
        "short": "Grays Bay",
        "seed": (692.8, 247.9),
        "tier": 2,
        "towns": [("Minnetonka", "/minnetonka/"), ("Wayzata", "/wayzata/")],
        "href": "/minnetonka/",
        "cta": "Open the Minnetonka guide",
        "story": "Grays Bay is the eastern bay of Lake Minnetonka in Minnetonka and Wayzata, where Minnehaha Creek leaves the lake at the Grays Bay dam.",
    },
    {
        "id": "smithtown-bay-reach",
        "name": "Smithtown Bay",
        "short": "Smithtown",
        "seed": (205.0, 520.0),
        "tier": 2,
        "towns": [("Victoria", "/victoria/"), ("Shorewood", "/shorewood/")],
        "href": "/lake-minnetonka/smithtown-bay/",
        "cta": "Open the Smithtown Bay guide",
        "story": "This is the rest of Smithtown Bay, the quiet south water on the Victoria and Shorewood shore below the Upper Lake.",
        "guide": True,
    },
    {
        "id": "excelsior-bay-reach",
        "name": "Excelsior Bay",
        "short": "Excelsior",
        "seed": (521.9, 451.7),
        "tier": 2,
        "towns": [("Excelsior", "/excelsior/"), ("Greenwood", "/greenwood/"), ("Shorewood", "/shorewood/")],
        "href": "/lake-minnetonka/st-albans-excelsior-bay/",
        "cta": "Open the Excelsior Bay guide",
        "story": "This is the rest of St. Albans and Excelsior Bay, the south-shore water off Excelsior, Greenwood, and Shorewood.",
        "guide": True,
    },
]


def parse_path(d: str):
    rings = []
    for part in re.findall(r"M[^M]+", d):
        nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", part)]
        pts = list(zip(nums[0::2], nums[1::2]))
        if len(pts) >= 3:
            rings.append(pts)
    return rings


def rings_to_geom(rings):
    polys = []
    for ring in rings:
        poly = Polygon(ring)
        if not poly.is_valid:
            poly = make_valid(poly)
        if poly.is_empty:
            continue
        if poly.geom_type == "Polygon":
            polys.append(poly)
        elif poly.geom_type == "MultiPolygon":
            polys.extend(list(poly.geoms))
    if not polys:
        return None
    geom = polys[0]
    for poly in polys[1:]:
        geom = geom.symmetric_difference(poly)
    if not geom.is_valid:
        geom = make_valid(geom)
    return geom


def geom_to_path(geom) -> str:
    if geom is None or geom.is_empty:
        return ""
    if geom.geom_type == "GeometryCollection":
        parts = [g for g in geom.geoms if g.geom_type in ("Polygon", "MultiPolygon")]
        geom = unary_union(parts) if parts else geom
    polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    chunks = []
    for poly in polys:
        if poly.geom_type != "Polygon" or poly.area < 1.5:
            continue
        rings = [poly.exterior, *poly.interiors]
        for ring in rings:
            coords = list(ring.coords)
            if len(coords) < 4:
                continue
            bits = [f"{coords[0][0]:.1f},{coords[0][1]:.1f}"]
            for x, y in coords[1:]:
                bits.append(f"{x:.1f},{y:.1f}")
            chunks.append("M" + "L".join(bits) + "Z")
    return "".join(chunks)


def panel_html(bay) -> str:
    towns = ", ".join(f'<a href="{href}">{name}</a>' for name, href in bay["towns"])
    kicker = "Bay guide" if bay.get("guide") else "Named bay"
    return (
        f'<p class="lm-panel-kicker">{kicker}</p>'
        f'<h3 class="lm-panel-name">{bay["name"]}</h3>'
        f'<ul class="lm-meta"><li><b>Towns on the shore</b>{towns}</li></ul>'
        f'<p class="lm-panel-story">{bay["story"]}</p>'
        f'<p class="lm-panel-cta"><a class="lm-go" href="{bay["href"]}">{bay["cta"]}</a></p>'
    )


def rasterize(geom, minx, miny, scale, width, height):
    img = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(img)
    polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    for poly in polys:
        if poly.geom_type != "Polygon":
            continue
        ext = [((x - minx) * scale, (y - miny) * scale) for x, y in poly.exterior.coords]
        draw.polygon(ext, fill=255)
        for hole in poly.interiors:
            draw.polygon([((x - minx) * scale, (y - miny) * scale) for x, y in hole.coords], fill=0)
    return img


def geodesic_labels(mask, seeds, scale, minx, miny):
    w, h = mask.size
    pix = mask.load()
    labels = [[-1] * w for _ in range(h)]
    q = deque()
    for i, seed in enumerate(seeds):
        points = seed if isinstance(seed, list) else [seed]
        placed_any = False
        for x, y in points:
            cx = int(round((x - minx) * scale))
            cy = int(round((y - miny) * scale))
            placed = False
            for rad in range(0, 40):
                for dy in range(-rad, rad + 1):
                    for dx in range(-rad, rad + 1):
                        xx, yy = cx + dx, cy + dy
                        if 0 <= xx < w and 0 <= yy < h and pix[xx, yy] and labels[yy][xx] < 0:
                            labels[yy][xx] = i
                            q.append((xx, yy))
                            placed = True
                            placed_any = True
                            break
                    if placed:
                        break
                if placed:
                    break
        if not placed_any:
            raise SystemExit(f"could not place seed {i} at {seed}")
    while q:
        x, y = q.popleft()
        lab = labels[y][x]
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            xx, yy = x + dx, y + dy
            if 0 <= xx < w and 0 <= yy < h and pix[xx, yy] and labels[yy][xx] < 0:
                labels[yy][xx] = lab
                q.append((xx, yy))
    return labels


def label_polygon(labels, index, scale, minx, miny):
    h = len(labels)
    w = len(labels[0])
    boxes = []
    for y in range(h):
        x = 0
        row = labels[y]
        while x < w:
            if row[x] != index:
                x += 1
                continue
            x2 = x + 1
            while x2 < w and row[x2] == index:
                x2 += 1
            boxes.append(box(minx + x / scale, miny + y / scale, minx + x2 / scale, miny + (y + 1) / scale))
            x = x2
    if not boxes:
        return None
    geom = unary_union(boxes)
    if not geom.is_valid:
        geom = make_valid(geom)
    return geom


def draw_preview(water, existing, new_geoms, seeds):
    scale = 2
    minx, miny, maxx, maxy = 16, 94, 784, 650
    img = Image.new("RGB", (int((maxx - minx) * scale), int((maxy - miny) * scale)), (239, 232, 216))
    draw = ImageDraw.Draw(img, "RGBA")

    def tx(pt):
        return ((pt[0] - minx) * scale, (pt[1] - miny) * scale)

    def paint(geom, fill):
        if geom is None or geom.is_empty:
            return
        polys = list(geom.geoms) if geom.geom_type in ("MultiPolygon", "GeometryCollection") else [geom]
        for poly in polys:
            if poly.geom_type != "Polygon":
                continue
            draw.polygon([tx(p) for p in poly.exterior.coords], fill=fill)
            for hole in poly.interiors:
                draw.polygon([tx(p) for p in hole.coords], fill=(239, 232, 216, 255))

    paint(water, (169, 199, 210, 255))
    for geom in existing:
        paint(geom, (46, 95, 122, 220))
    palette = [(123, 163, 176, 230), (134, 170, 180, 230), (110, 154, 166, 230), (144, 180, 188, 230)]
    for i, geom in enumerate(new_geoms):
        paint(geom, palette[i % len(palette)])
    for bay in NEW_BAYS:
        x, y = tx(bay["seed"])
        draw.ellipse((x - 3, y - 3, x + 3, y + 3), fill=(140, 30, 30, 255))
        draw.text((x + 4, y - 8), bay["short"], fill=(80, 20, 20, 255))
    PREVIEW.parent.mkdir(parents=True, exist_ok=True)
    img.save(PREVIEW)
    print("preview", PREVIEW)


def main():
    raw = MAP_PATH.read_text()
    data = json.loads(raw)
    water = rings_to_geom(parse_path(data["base"]["water"]))
    bays = next(layer for layer in data["layers"] if layer["id"] == "bays")
    existing_ids = {f["id"] for f in bays["features"] if f.get("tier") == 1 or f["id"] in {
        "upper-lake", "smithtown-bay", "carman-bay", "north-arm", "crystal-bay", "lafayette-bay",
        "browns-bay", "wayzata-bay", "robinsons-bay", "st-louis-bay", "carsons-bay", "st-albans",
    }}
    # Keep the original 12 even if this script is re-run.
    original = [f for f in bays["features"] if f["id"] in existing_ids or f.get("guide")]
    if len(original) != 12:
        original = [f for f in bays["features"] if f["id"] in {
            "upper-lake", "smithtown-bay", "carman-bay", "north-arm", "crystal-bay", "lafayette-bay",
            "browns-bay", "wayzata-bay", "robinsons-bay", "st-louis-bay", "carsons-bay", "st-albans",
        }]
    if len(original) != 12:
        raise SystemExit(f"expected 12 flagship bays, found {len(original)}")

    existing_geoms = [rings_to_geom(parse_path(f["d"])).intersection(water) for f in original]
    covered = unary_union(existing_geoms)
    uncovered = water.difference(covered)
    if uncovered.is_empty:
        raise SystemExit("no uncovered water")

    minx, miny, maxx, maxy = water.bounds
    minx -= 2
    miny -= 2
    scale = 3
    width = int((maxx - minx) * scale) + 4
    height = int((maxy - miny) * scale) + 4
    mask = rasterize(uncovered, minx, miny, scale, width, height)
    seeds = [b.get("seeds") or tuple(b["seed"]) for b in NEW_BAYS]
    labels = geodesic_labels(mask, seeds, scale, minx, miny)

    new_features = []
    new_geoms = []
    for i, bay in enumerate(NEW_BAYS):
        geom = label_polygon(labels, i, scale, minx, miny)
        if geom is None or geom.is_empty:
            raise SystemExit("empty polygon for " + bay["id"])
        geom = geom.intersection(uncovered).buffer(0)
        geom = geom.simplify(0.45, preserve_topology=True)
        geom = geom.intersection(uncovered).buffer(0)
        if geom.is_empty:
            raise SystemExit("clipped empty " + bay["id"])
        # drop crumbs
        if geom.geom_type == "MultiPolygon":
            keep = [g for g in geom.geoms if g.area >= 8]
            geom = MultiPolygon(keep) if len(keep) > 1 else (keep[0] if keep else geom)
        path = geom_to_path(geom)
        if not path:
            raise SystemExit("no path for " + bay["id"])
        seed_pt = Point(*(bay["seed"]))
        rp = seed_pt if geom.contains(seed_pt) or geom.distance(seed_pt) < 2 else geom.representative_point()
        minx_g, miny_g, maxx_g, maxy_g = geom.bounds
        feature = {
            "id": bay["id"],
            "name": bay["name"],
            "short": bay["short"],
            "color": SOFT[i % len(SOFT)],
            "d": path,
            "bounds": [round(minx_g, 1), round(miny_g, 1), round(maxx_g, 1), round(maxy_g, 1)],
            "anchor": [round(rp.x, 1), round(rp.y, 1)],
            "tier": bay["tier"],
            "href": bay["href"],
            "panel": panel_html(bay),
        }
        new_features.append(feature)
        new_geoms.append(geom)
        print(f"{bay['id']:16} area {geom.area:8.1f} tier {bay['tier']} anchor {feature['anchor']}")

    union_new = unary_union(new_geoms)
    leftover = uncovered.difference(union_new)
    if leftover.area > 1:
        parts = list(leftover.geoms) if leftover.geom_type in ("MultiPolygon", "GeometryCollection") else [leftover]
        for part in parts:
            if part.is_empty or part.area < 0.2:
                continue
            nearest = min(range(len(new_geoms)), key=lambda i: new_geoms[i].distance(part))
            new_geoms[nearest] = unary_union([new_geoms[nearest], part]).buffer(0)
        for i, geom in enumerate(new_geoms):
            geom = geom.intersection(uncovered).buffer(0)
            new_geoms[i] = geom
            path = geom_to_path(geom.simplify(0.4, preserve_topology=True).intersection(uncovered).buffer(0))
            if path:
                new_features[i]["d"] = path
                minx_g, miny_g, maxx_g, maxy_g = geom.bounds
                new_features[i]["bounds"] = [round(minx_g, 1), round(miny_g, 1), round(maxx_g, 1), round(maxy_g, 1)]
        union_new = unary_union(new_geoms)
        leftover = uncovered.difference(union_new)
    overlap = union_new.intersection(covered)
    print("uncovered", round(uncovered.area, 1), "new", round(union_new.area, 1),
          "leftover", round(leftover.area, 1), "overlap flagship", round(overlap.area, 1))
    if leftover.area > 25:
        print("WARNING leftover water still open", leftover.area)
    if overlap.area > 5:
        raise SystemExit("new bays overlap flagship bays")

    bays["features"] = original + new_features
    bays["labels"] = {"tiers": {"2": 1.45, "3": 2.05}, "pill": "dark", "inside": True}
    bays["hint"] = "Tap a bay for its shoreline towns. Twelve bays open a full guide; the other named waters open the town page."
    bays["intro"] = (
        '<p class="lm-panel-kicker">Bays of Lake Minnetonka</p>'
        '<h3 class="lm-panel-name">Tap a bay</h3>'
        '<p class="lm-panel-story">Twelve bays have a full guide: sun and water, history, recent sales and how to get on the water. '
        "The other named bays and connected lakes open a short note and the shoreline town.</p>"
    )

    MAP_PATH.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    json.loads(MAP_PATH.read_text())
    draw_preview(water, existing_geoms, new_geoms, seeds)
    print("wrote", MAP_PATH, "bays", len(bays["features"]))


if __name__ == "__main__":
    main()
