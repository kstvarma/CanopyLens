#!/usr/bin/env python3
"""Download Indian amphibian (land animal) recordings from Xeno-canto v3 and append to audio_metadata.csv."""

import csv
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from download_xeno_canto import (
    CSV_COLUMNS,
    download_file,
    fetch_all_pages,
    get_ext,
    load_api_key,
    normalize_url,
    parse_altitude,
    parse_length_seconds,
    select_recordings,
    update_licenses_md,
    verify_audio,
)

FROG_SPECIES = [
    "Duttaphrynus melanostictus",
    "Hoplobatrachus tigerinus",
    "Polypedates maculatus",
    "Microhyla ornata",
]


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    api_key = load_api_key(root / ".env")
    csv_path = root / "data" / "raw" / "audio_metadata.csv"
    licenses_path = root / "data" / "external" / "LICENSES.md"

    with csv_path.open("r", encoding="utf-8", newline="") as f:
        existing_rows = list(csv.DictReader(f))
    existing_ids = {r["xc_id"] for r in existing_rows}

    new_rows = []
    license_pairs = []

    for sp in FROG_SPECIES:
        g, s = sp.split(" ", 1)
        _, recs = fetch_all_pages(api_key, f"gen:{g} sp:{s}")
        candidates, _, _ = select_recordings(recs)
        slug = sp.replace(" ", "_")
        sp_dir = root / "data" / "raw" / "audio" / slug
        saved = 0
        for r in candidates:
            xc_id = str(r.get("id")).strip()
            if xc_id in existing_ids:
                continue
            ext = get_ext(r)
            dest = sp_dir / f"{xc_id}.{ext}"
            rel_path = f"data/raw/audio/{slug}/{xc_id}.{ext}"
            if not dest.exists():
                time.sleep(0.5)
                if not download_file(normalize_url(r.get("file")), dest):
                    continue
                if not verify_audio(dest):
                    dest.unlink(missing_ok=True)
                    continue
            secs = parse_length_seconds(r.get("length"))
            rec = str(r.get("rec") or "").strip()
            lic = normalize_url(r.get("lic"))
            row = {
                "species": sp,
                "xc_id": xc_id,
                "file_path": rel_path,
                "recordist": rec,
                "country": str(r.get("cnt") or "").strip(),
                "locality": str(r.get("loc") or "").strip(),
                "latitude": str(r.get("lat") or "").strip(),
                "longitude": str(r.get("lon") or "").strip(),
                "altitude_m": parse_altitude(r.get("alt")),
                "date": str(r.get("date") or "").strip(),
                "time": str(r.get("time") or "").strip(),
                "sound_type": str(r.get("type") or "").strip(),
                "quality": str(r.get("q") or "").strip(),
                "length_seconds": "" if secs is None else str(secs),
                "licence": lic,
                "xc_url": normalize_url(r.get("url")) or f"https://xeno-canto.org/{xc_id}",
            }
            new_rows.append(row)
            existing_ids.add(xc_id)
            license_pairs.append((rec, lic))
            saved += 1
        print(f"  {sp}: {saved} new clips saved")

    all_rows = existing_rows + new_rows
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=CSV_COLUMNS)
        w.writeheader()
        w.writerows(all_rows)
    update_licenses_md(licenses_path, license_pairs)
    print(f"Total audio_metadata.csv rows: {len(all_rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
