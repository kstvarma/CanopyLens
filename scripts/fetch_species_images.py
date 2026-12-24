#!/usr/bin/env python3
"""Fetch one research-grade photo per Western Ghats species from iNaturalist."""

import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

SPECIES = [
    "Myophonus horsfieldii",
    "Ficedula nigrorufa",
    "Turdus simillimus",
    "Dicrurus paradiseus",
    "Glaucidium radiatum",
    "Ocyceros griseus",
    "Psilopogon viridis",
    "Culicicapa ceylonensis",
]


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    img_dir = root / "data" / "raw" / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    meta = {}

    for sp in SPECIES:
        slug = sp.replace(" ", "_")
        dest = img_dir / f"{slug}.jpg"
        params = urllib.parse.urlencode({
            "taxon_name": sp,
            "quality_grade": "research",
            "photos": "true",
            "place_id": 6681,
            "per_page": 1,
        })
        url = f"https://api.inaturalist.org/v1/observations?{params}"
        time.sleep(0.8)
        req = urllib.request.Request(url, headers={"User-Agent": "CanopyLens/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        results = data.get("results", [])
        if not results or not results[0].get("photos"):
            print(f"WARNING: no photo for {sp}")
            continue
        photo = results[0]["photos"][0]
        img_url = photo["url"].replace("square.", "medium.")
        if not dest.exists():
            req_img = urllib.request.Request(img_url, headers={"User-Agent": "CanopyLens/1.0"})
            with urllib.request.urlopen(req_img, timeout=20) as r2:
                dest.write_bytes(r2.read())
        meta[sp] = {
            "path": f"data/raw/images/{slug}.jpg",
            "attribution": photo.get("attribution", ""),
            "license_code": photo.get("license_code", ""),
        }
        print(f"Saved {dest.name}: {meta[sp]['attribution']}")

    (img_dir / "credits.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
