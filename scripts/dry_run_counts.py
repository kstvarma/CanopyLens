#!/usr/bin/env python3
"""Dry-run counter for Xeno-canto (v3) and iNaturalist (research grade, India, geo, photos)."""

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SPECIES_LIST = [
    ("Montecincla cachinnans", "Nilgiri laughingthrush", ["Trochalopteron cachinnans", "Garrulax cachinnans"]),
    ("Myophonus horsfieldii", "Malabar whistling thrush", ["Myiophonus horsfieldii"]),
    ("Eumyias albicaudatus", "Nilgiri flycatcher", ["Muscicapa albicaudata"]),
    ("Ficedula nigrorufa", "Black-and-orange flycatcher", ["Muscicapa nigrorufa"]),
    ("Turdus simillimus", "Indian blackbird", ["Turdus merula"]),
    ("Dicrurus paradiseus", "Greater racket-tailed drongo", []),
    ("Gracula religiosa", "Common hill myna", []),
    ("Glaucidium radiatum", "Jungle owlet", ["Taenioglaux radiata"]),
    ("Ocyceros griseus", "Malabar grey hornbill", ["Tockus griseus"]),
    ("Anthus nilghiriensis", "Nilgiri pipit", []),
]

HELD_OUT = {"Ficedula nigrorufa", "Ocyceros griseus"}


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


def fetch_json(url: str, retries: int = 3) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "CanopyLens-DryRun/1.0"})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(2 ** (attempt + 1))
                continue
            body = e.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"HTTP {e.code} for {url.split('key=')[0]}: {body[:200]}") from e
        except urllib.error.URLError as e:
            if attempt < retries - 1:
                time.sleep(2 ** (attempt + 1))
                continue
            raise RuntimeError(f"URL error: {e}") from e
    raise RuntimeError("Unreachable")


def xc_count(api_key: str, genus: str, sp: str, extra_tags: str) -> int:
    query = f"gen:{genus} sp:{sp}"
    if extra_tags:
        query = f"{query} {extra_tags}"
    params = urllib.parse.urlencode({"query": query, "key": api_key, "page": 1})
    url = f"https://xeno-canto.org/api/3/recordings?{params}"
    time.sleep(1.05)
    data = fetch_json(url)
    return int(data.get("numRecordings", 0))


def query_xc_species(api_key: str, primary: str, synonyms: list[str]) -> tuple[str, str, int]:
    """Return (name_used, filter_used, count)."""
    candidates = [primary] + synonyms
    tiers = [
        ("cnt:india q:A", "cnt:india q:A"),
        ('cnt:india q:">C"', 'cnt:india q:">C"'),
        ('q:">C"', 'q:">C" (no country)'),
        ("", "no country, any quality"),
    ]
    best = (primary, tiers[0][1], 0)
    for name in candidates:
        genus, sp = name.split(" ", 1)
        for tags, label in tiers:
            cnt = xc_count(api_key, genus, sp, tags)
            if cnt >= 20:
                return (name, label, cnt)
            if cnt > best[2]:
                best = (name, label, cnt)
        # If primary returned >0 in at least one tier, don't fall back to synonyms unless 0
        if best[2] > 0:
            return best
    return best


def inat_count(taxon_name: str) -> int:
    params = urllib.parse.urlencode({
        "taxon_name": taxon_name,
        "quality_grade": "research",
        "geo": "true",
        "photos": "true",
        "place_id": 6681,  # India
        "per_page": 1,
    })
    url = f"https://api.inaturalist.org/v1/observations?{params}"
    time.sleep(1.0)
    data = fetch_json(url)
    return int(data.get("total_results", 0))


def query_inat_species(primary: str, synonyms: list[str]) -> tuple[str, int]:
    for name in [primary] + synonyms:
        cnt = inat_count(name)
        if cnt > 0:
            return (name, cnt)
    return (primary, 0)


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    api_key = load_api_key(root / ".env")

    rows = []
    for sci, common, syns in SPECIES_LIST:
        xc_name, xc_filter, xc_n = query_xc_species(api_key, sci, syns)
        inat_name, inat_n = query_inat_species(sci, syns)
        rows.append({
            "species": sci,
            "common": common,
            "held_out": sci in HELD_OUT,
            "xc_name": xc_name,
            "xc_filter": xc_filter,
            "xc_count": xc_n,
            "inat_name": inat_name,
            "inat_count": inat_n,
        })

    print(json.dumps(rows, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
