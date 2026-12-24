#!/usr/bin/env python3
"""Fill missing altitude_m in data/raw/audio_metadata.csv using Open-Meteo Elevation API."""

import csv
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path


def fetch_elevations(coords: list[tuple[str, str]]) -> list[float | None]:
    lats = ",".join(c[0] for c in coords)
    lons = ",".join(c[1] for c in coords)
    url = f"https://api.open-meteo.com/v1/elevation?latitude={urllib.parse.quote(lats)}&longitude={urllib.parse.quote(lons)}"
    req = urllib.request.Request(url, headers={"User-Agent": "CanopyLens-Phase1/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data.get("elevation", [])


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    csv_path = root / "data" / "raw" / "audio_metadata.csv"
    with csv_path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = list(reader.fieldnames or [])
        rows = list(reader)

    missing_idx = [
        i for i, r in enumerate(rows)
        if not (r.get("altitude_m") or "").strip()
        and (r.get("latitude") or "").strip()
        and (r.get("longitude") or "").strip()
    ]
    print(f"Total rows: {len(rows)}, missing altitude_m: {len(missing_idx)}")

    filled = 0
    for start in range(0, len(missing_idx), 50):
        batch_idx = missing_idx[start : start + 50]
        coords = [(rows[i]["latitude"].strip(), rows[i]["longitude"].strip()) for i in batch_idx]
        elevs = fetch_elevations(coords)
        for idx, elev in zip(batch_idx, elevs):
            if elev is not None:
                rows[idx]["altitude_m"] = str(int(round(float(elev))))
                filled += 1
        time.sleep(0.3)

    with csv_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)

    print(f"Filled altitude_m for {filled} rows.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
