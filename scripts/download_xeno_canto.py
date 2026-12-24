#!/usr/bin/env python3
"""Download bird recordings and metadata from Xeno-canto API v3."""

import csv
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

SPECIES_LIST = [
    ("Myophonus horsfieldii", "Malabar whistling thrush"),
    ("Ficedula nigrorufa", "Black-and-orange flycatcher"),   # held out as unknown
    ("Turdus simillimus", "Indian blackbird"),
    ("Dicrurus paradiseus", "Greater racket-tailed drongo"),
    ("Gracula religiosa", "Common hill myna"),
    ("Glaucidium radiatum", "Jungle owlet"),
    ("Ocyceros griseus", "Malabar grey hornbill"),           # held out as unknown
    ("Psilopogon viridis", "White-cheeked barbet"),          # replacement
    ("Copsychus malabaricus", "White-rumped shama"),         # replacement
    ("Culicicapa ceylonensis", "Grey-headed canary-flycatcher"),  # replacement
]

TARGET_PER_SPECIES = 30
MAX_PER_RECORDIST = 3

CSV_COLUMNS = [
    "species",
    "xc_id",
    "file_path",
    "recordist",
    "country",
    "locality",
    "latitude",
    "longitude",
    "altitude_m",
    "date",
    "time",
    "sound_type",
    "quality",
    "length_seconds",
    "licence",
    "xc_url",
]


def load_api_key(env_path: Path) -> str:
    if not env_path.exists():
        raise FileNotFoundError(f"Missing {env_path}")
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() == "XENO_CANTO_API_KEY":
            return v.strip().strip('"').strip("'")
    raise KeyError("XENO_CANTO_API_KEY not found in .env")


def fetch_json(url: str, retries: int = 4) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "CanopyLens-Downloader/1.0"})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait = 2 ** (attempt + 1)
                print(f"  [backoff] HTTP {e.code}, sleeping {wait}s...", file=sys.stderr)
                time.sleep(wait)
                continue
            body = e.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"HTTP {e.code}: {body[:200]}") from e
        except urllib.error.URLError as e:
            if attempt < retries - 1:
                wait = 2 ** (attempt + 1)
                print(f"  [backoff] URLError {e}, sleeping {wait}s...", file=sys.stderr)
                time.sleep(wait)
                continue
            raise RuntimeError(f"URL error: {e}") from e
    raise RuntimeError("Unreachable")


def fetch_all_pages(api_key: str, query: str) -> tuple[int, list[dict]]:
    all_recs: list[dict] = []
    page = 1
    num_pages = 1
    total_reported = 0
    while page <= num_pages:
        params = urllib.parse.urlencode({"query": query, "key": api_key, "page": page})
        url = f"https://xeno-canto.org/api/3/recordings?{params}"
        time.sleep(1.05)  # max 1 req/sec
        data = fetch_json(url)
        if page == 1:
            total_reported = int(data.get("numRecordings", 0))
            num_pages = max(1, int(data.get("numPages", 1)))
        recs = data.get("recordings", []) or []
        all_recs.extend(recs)
        if not recs:
            break
        page += 1
    return total_reported, all_recs


def query_species_with_widening(api_key: str, species: str) -> tuple[str, list[dict]]:
    genus, sp = species.split(" ", 1)
    tiers = [
        f"gen:{genus} sp:{sp} cnt:india q:A",
        f'gen:{genus} sp:{sp} cnt:india q:">C"',
        f'gen:{genus} sp:{sp} q:">C"',
    ]
    for q in tiers:
        total, recs = fetch_all_pages(api_key, q)
        if total >= 20 or q == tiers[-1]:
            return q, recs
    return tiers[-1], []


def parse_length_seconds(length_str: str | None) -> int | None:
    if not length_str:
        return None
    s = str(length_str).strip()
    parts = s.split(":")
    try:
        if len(parts) == 2:
            return int(parts[0]) * 60 + int(parts[1])
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
        return int(float(s))
    except ValueError:
        return None


def is_reusable_licence(lic: str | None) -> bool:
    if not lic:
        return False
    low = lic.strip().lower()
    if not low or "all rights reserved" in low or "copyright" in low:
        return False
    return "creativecommons.org" in low or "cc-" in low or "publicdomain" in low


def normalize_url(u: str | None) -> str:
    if not u:
        return ""
    u = u.strip()
    if u.startswith("//"):
        return "https:" + u
    return u


def has_valid_coords_and_date(rec: dict) -> bool:
    lat = str(rec.get("lat") or "").strip()
    lon = str(rec.get("lon") or "").strip()
    date = str(rec.get("date") or "").strip()
    if not lat or not lon:
        return False
    try:
        float(lat)
        float(lon)
    except ValueError:
        return False
    if not date or date == "0000-00-00":
        return False
    return True


def select_recordings(recs: list[dict]) -> tuple[list[dict], int, int]:
    """Filter and diversely select up to TARGET_PER_SPECIES recordings.
    Returns (selected_candidates_ordered, skipped_no_coords_or_date, skipped_licence).
    """
    skipped_coords_date = 0
    skipped_licence = 0
    valid = []
    for r in recs:
        if not has_valid_coords_and_date(r):
            skipped_coords_date += 1
            continue
        if not is_reusable_licence(r.get("lic")):
            skipped_licence += 1
            continue
        if not normalize_url(r.get("file")):
            continue
        valid.append(r)

    # Order candidates by preference: 5-60s first, then spread across recordists/locations/dates
    def sort_key(r: dict):
        secs = parse_length_seconds(r.get("length"))
        in_pref = 0 if (secs is not None and 5 <= secs <= 60) else 1
        qual_rank = {"A": 0, "B": 1, "C": 2, "D": 3, "E": 4}.get(str(r.get("q") or "").upper(), 5)
        return (in_pref, qual_rank, str(r.get("id")))

    pool = sorted(valid, key=sort_key)

    selected: list[dict] = []
    rec_counts: Counter[str] = Counter()
    seen_locs: set[str] = set()
    seen_dates: set[str] = set()
    remaining = list(pool)

    # Greedy diversity pass: prioritize unseen location & unseen date, max 3 per recordist
    while remaining and len(selected) < TARGET_PER_SPECIES * 2:
        # Keep extra backups up to 2x target in case any download fails/is corrupt
        best_idx = None
        best_score = None
        for i, r in enumerate(remaining):
            rec_name = str(r.get("rec") or "Unknown").strip()
            if rec_counts[rec_name] >= MAX_PER_RECORDIST:
                continue
            secs = parse_length_seconds(r.get("length"))
            in_pref = 0 if (secs is not None and 5 <= secs <= 60) else 1
            loc = str(r.get("loc") or "").strip().lower()
            dt = str(r.get("date") or "").strip()
            loc_seen = 1 if loc in seen_locs else 0
            dt_seen = 1 if dt in seen_dates else 0
            score = (in_pref, rec_counts[rec_name], loc_seen, dt_seen, i)
            if best_score is None or score < best_score:
                best_score = score
                best_idx = i
        if best_idx is None:
            break
        chosen = remaining.pop(best_idx)
        selected.append(chosen)
        rec_name = str(chosen.get("rec") or "Unknown").strip()
        rec_counts[rec_name] += 1
        seen_locs.add(str(chosen.get("loc") or "").strip().lower())
        seen_dates.add(str(chosen.get("date") or "").strip())

    return selected, skipped_coords_date, skipped_licence


def verify_audio(path: Path) -> bool:
    if not path.exists() or path.stat().st_size == 0:
        return False
    res = subprocess.run(
        ["/usr/bin/afinfo", str(path)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return res.returncode == 0


def download_file(url: str, dest: Path, retries: int = 3) -> bool:
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "CanopyLens-Downloader/1.0"})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read()
            dest.write_bytes(data)
            return True
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            if attempt < retries - 1:
                time.sleep(2 ** (attempt + 1))
                continue
            print(f"  [error] Failed downloading {url}: {e}", file=sys.stderr)
            return False
    return False


def get_ext(rec: dict) -> str:
    fn = str(rec.get("file-name") or "").strip()
    if "." in fn:
        ext = fn.rsplit(".", 1)[-1].lower()
        if ext.isalnum() and len(ext) <= 5:
            return ext
    return "mp3"


def parse_altitude(alt_val) -> str:
    if alt_val is None:
        return ""
    s = str(alt_val).strip()
    if not s or s == "?":
        return ""
    return s


def update_licenses_md(licenses_path: Path, pairs: list[tuple[str, str]]) -> None:
    existing = set()
    if licenses_path.exists():
        for line in licenses_path.read_text(encoding="utf-8").splitlines():
            if line.startswith("|") and not line.startswith("| Recordist") and not line.startswith("| ---"):
                parts = [p.strip() for p in line.strip("|").split("|")]
                if len(parts) >= 2:
                    existing.add((parts[0], parts[1]))
    else:
        licenses_path.parent.mkdir(parents=True, exist_ok=True)
        licenses_path.write_text("# Audio Recording Licenses\n\n| Recordist | Licence |\n| --- |\n", encoding="utf-8")

    new_lines = []
    for rec, lic in sorted(set(pairs)):
        rec_clean = rec.replace("|", "/").strip()
        lic_clean = lic.replace("|", "/").strip()
        if (rec_clean, lic_clean) not in existing:
            new_lines.append(f"| {rec_clean} | {lic_clean} |")
            existing.add((rec_clean, lic_clean))

    if new_lines:
        with licenses_path.open("a", encoding="utf-8") as f:
            for ln in new_lines:
                f.write(ln + "\n")


def check_gitignore(gitignore_path: Path) -> None:
    if not gitignore_path.exists():
        print("WARNING: .gitignore does not exist!", file=sys.stderr)
        return
    lines = {ln.strip() for ln in gitignore_path.read_text(encoding="utf-8").splitlines()}
    for required in ("data/raw/audio", ".env"):
        if required not in lines:
            print(f"WARNING: {required} is missing from .gitignore!", file=sys.stderr)


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    api_key = load_api_key(root / ".env")
    audio_root = root / "data" / "raw" / "audio"
    csv_path = root / "data" / "raw" / "audio_metadata.csv"
    licenses_path = root / "data" / "external" / "LICENSES.md"

    check_gitignore(root / ".gitignore")

    all_rows: list[dict] = []
    license_pairs: list[tuple[str, str]] = []
    summary: list[dict] = []

    for sci, common in SPECIES_LIST:
        print(f"Querying {sci} ({common})...", flush=True)
        filter_used, recs = query_species_with_widening(api_key, sci)
        candidates, skipped_cd, skipped_lic = select_recordings(recs)

        slug = sci.replace(" ", "_")
        sp_dir = audio_root / slug
        downloaded_rows = []
        corrupt_count = 0

        for r in candidates:
            if len(downloaded_rows) >= TARGET_PER_SPECIES:
                break
            xc_id = str(r.get("id")).strip()
            ext = get_ext(r)
            dest = sp_dir / f"{xc_id}.{ext}"
            rel_path = f"data/raw/audio/{slug}/{xc_id}.{ext}"

            if dest.exists():
                if not verify_audio(dest):
                    print(f"  [corrupt-existing] Deleting {rel_path}", flush=True)
                    dest.unlink(missing_ok=True)
                    corrupt_count += 1
                else:
                    pass  # resumable: already downloaded and valid

            if not dest.exists():
                file_url = normalize_url(r.get("file"))
                time.sleep(0.5)
                ok = download_file(file_url, dest)
                if not ok:
                    continue
                if not verify_audio(dest):
                    print(f"  [corrupt-downloaded] Deleting {rel_path}", flush=True)
                    dest.unlink(missing_ok=True)
                    corrupt_count += 1
                    continue

            secs = parse_length_seconds(r.get("length"))
            recordist = str(r.get("rec") or "").strip()
            licence = normalize_url(r.get("lic"))
            xc_url = normalize_url(r.get("url")) or f"https://xeno-canto.org/{xc_id}"

            row = {
                "species": sci,
                "xc_id": xc_id,
                "file_path": rel_path,
                "recordist": recordist,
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
                "licence": licence,
                "xc_url": xc_url,
            }
            downloaded_rows.append(row)
            license_pairs.append((recordist, licence))

        all_rows.extend(downloaded_rows)
        with_coords = sum(1 for row in downloaded_rows if row["latitude"] and row["longitude"])
        with_date = sum(1 for row in downloaded_rows if row["date"])
        summary.append({
            "species": sci,
            "filter": filter_used,
            "total_fetched": len(recs),
            "skipped_no_coords_or_date": skipped_cd,
            "skipped_licence": skipped_lic,
            "corrupt_deleted": corrupt_count,
            "recordings": len(downloaded_rows),
            "with_coordinates": with_coords,
            "with_date": with_date,
        })
        print(
            f"  Done {sci}: {len(downloaded_rows)} saved "
            f"(filter='{filter_used}', skipped_coords_date={skipped_cd}, corrupt={corrupt_count})",
            flush=True,
        )

    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        writer.writerows(all_rows)

    update_licenses_md(licenses_path, license_pairs)

    print("\n=== SUMMARY ===")
    print(f"{'Species':<28} {'Recs':>5} {'Coords':>7} {'Date':>6} {'Skipped(C/D)':>13}  Filter")
    print("-" * 90)
    for s in summary:
        warn = "  <-- WARNING: <20" if s["recordings"] < 20 else ""
        print(
            f"{s['species']:<28} {s['recordings']:>5} {s['with_coordinates']:>7} "
            f"{s['with_date']:>6} {s['skipped_no_coords_or_date']:>13}  {s['filter']}{warn}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
