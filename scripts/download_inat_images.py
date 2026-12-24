#!/usr/bin/env python3
"""Download research-grade iNaturalist images (up to 25 per species) and write image_metadata.csv."""

import csv
import json
import time
import urllib.error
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
    "Duttaphrynus melanostictus",
    "Hoplobatrachus tigerinus",
    "Polypedates maculatus",
    "Microhyla ornata",
]

TARGET_IMAGES = 20


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "CanopyLens-Phase1/1.0"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_img(url: str, dest: Path) -> bool:
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "CanopyLens-Phase1/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read()
        if len(data) < 500:
            return False
        dest.write_bytes(data)
        return True
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError):
        return False


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    img_root = root / "data" / "raw" / "images"
    csv_path = root / "data" / "raw" / "image_metadata.csv"

    rows = []
    for sp in SPECIES:
        slug = sp.replace(" ", "_")
        sp_dir = img_root / slug
        params = urllib.parse.urlencode({
            "taxon_name": sp,
            "quality_grade": "research",
            "photos": "true",
            "geo": "true",
            "place_id": 6681,
            "per_page": 40,
        })
        url = f"https://api.inaturalist.org/v1/observations?{params}"
        time.sleep(0.8)
        data = fetch_json(url)
        obs_list = data.get("results", [])

        saved = 0
        seen_obs = set()
        for obs in obs_list:
            if saved >= TARGET_IMAGES:
                break
            obs_id = str(obs.get("id"))
            if obs_id in seen_obs:
                continue
            photos = obs.get("photos") or []
            if not photos:
                continue
            photo = photos[0]
            lic = (photo.get("license_code") or "").strip().lower()
            if not lic:
                continue  # skip all-rights-reserved for training set
            img_url = photo["url"].replace("square.", "medium.")
            dest = sp_dir / f"{obs_id}.jpg"
            rel_path = f"data/raw/images/{slug}/{obs_id}.jpg"
            if not dest.exists():
                time.sleep(0.15)
                if not download_img(img_url, dest):
                    continue
            coords = (obs.get("location") or "").split(",")
            lat = coords[0].strip() if len(coords) == 2 else ""
            lon = coords[1].strip() if len(coords) == 2 else ""
            rows.append({
                "species": sp,
                "obs_id": obs_id,
                "file_path": rel_path,
                "observer": (obs.get("user") or {}).get("login", ""),
                "latitude": lat,
                "longitude": lon,
                "observed_on": obs.get("observed_on") or "",
                "license_code": lic,
                "attribution": photo.get("attribution") or "",
                "obs_url": f"https://www.inaturalist.org/observations/{obs_id}",
            })
            seen_obs.add(obs_id)
            saved += 1
        print(f"  {sp}: {saved} images saved", flush=True)

    cols = ["species", "obs_id", "file_path", "observer", "latitude", "longitude", "observed_on", "license_code", "attribution", "obs_url"]
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(rows)
    print(f"Total image_metadata.csv rows: {len(rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
