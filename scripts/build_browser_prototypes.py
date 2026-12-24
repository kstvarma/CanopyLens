#!/usr/bin/env python3
"""Build compact 36-dim visual & ecological prototypes for CanopyLens in-browser inference.

Mirrors static/app.js extractImageVec() pixel-for-pixel so Vercel / offline Live Studio
can perform real visual + acoustic + ecological species matching when localhost:8001 is unavailable.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import joblib
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "data/raw/images"

CLASS_FOLDERS = {
    "Anura (Indian Amphibians)": [
        "Duttaphrynus_melanostictus",
        "Hoplobatrachus_tigerinus",
        "Polypedates_maculatus",
        "Microhyla_ornata",
    ],
    "Culicicapa ceylonensis": ["Culicicapa_ceylonensis"],
    "Dicrurus paradiseus": ["Dicrurus_paradiseus"],
    "Glaucidium radiatum": ["Glaucidium_radiatum"],
    "Myophonus horsfieldii": ["Myophonus_horsfieldii"],
    "Psilopogon viridis": ["Psilopogon_viridis"],
    "Turdus simillimus": ["Turdus_simillimus"],
}


def extract_vec_36(pil_img: Image.Image) -> np.ndarray:
    im = pil_img.convert("RGB").resize((128, 128), Image.BILINEAR)
    arr = np.asarray(im, dtype=np.float32) / 255.0
    crop = arr[25:103, 25:103, :]  # 78x78 center 60% crop
    r, g, b = crop[:, :, 0], crop[:, :, 1], crop[:, :, 2]

    maxc = np.maximum(np.maximum(r, g), b)
    minc = np.minimum(np.minimum(r, g), b)
    delta = maxc - minc
    sat = np.where(maxc > 1e-6, delta / np.maximum(maxc, 1e-6), 0.0)
    val = maxc

    hue = np.zeros_like(maxc)
    nz = delta > 1e-6
    mr = nz & (maxc == r)
    mg = nz & (maxc == g) & (~mr)
    mb = nz & (~mr) & (~mg)
    hue[mr] = ((g[mr] - b[mr]) / delta[mr]) % 6.0
    hue[mg] = ((b[mg] - r[mg]) / delta[mg]) + 2.0
    hue[mb] = ((r[mb] - g[mb]) / delta[mb]) + 4.0
    hue = (hue / 6.0) % 1.0

    # 12-bin Hue histogram weighted by saturation (>0.12)
    mask = sat > 0.12
    h_bins = np.zeros(12, dtype=np.float32)
    if np.any(mask):
        idx = np.clip((hue[mask] * 12).astype(np.int32), 0, 11)
        np.add.at(h_bins, idx, sat[mask])
        s = float(h_bins.sum())
        if s > 1e-6:
            h_bins /= s

    # 8-bin Saturation & Value histograms
    n_px = float(r.size)
    s_bins = np.zeros(8, dtype=np.float32)
    s_idx = np.clip((sat.ravel() * 8).astype(np.int32), 0, 7)
    np.add.at(s_bins, s_idx, 1.0)
    s_bins /= n_px

    v_bins = np.zeros(8, dtype=np.float32)
    v_idx = np.clip((val.ravel() * 8).astype(np.int32), 0, 7)
    np.add.at(v_bins, v_idx, 1.0)
    v_bins /= n_px

    # 8 summary stats
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    gx = np.abs(lum[:, 1:] - lum[:, :-1])
    gy = np.abs(lum[1:, :] - lum[:-1, :])
    edge_mean = float(np.clip(np.mean(gx[:-1, :] + gy[:, :-1]), 0.0, 1.0))

    mean_r, mean_g, mean_b = float(r.mean()), float(g.mean()), float(b.mean())
    std_r, std_g, std_b = float(r.std()), float(g.std()), float(b.std())
    warm_cool = (mean_r - mean_b) * 0.5 + 0.5

    stats = np.array(
        [mean_r, mean_g, mean_b, std_r, std_g, std_b, edge_mean, warm_cool],
        dtype=np.float32,
    )
    vec = np.concatenate([h_bins, s_bins, v_bins, stats])
    norm = float(np.linalg.norm(vec))
    if norm > 1e-8:
        vec /= norm
    return vec


def main() -> None:
    v2 = joblib.load(ROOT / "data/processed/v2_models.joblib")
    centroids: dict[str, list[float]] = {}
    counts: dict[str, int] = {}
    intra_sims: dict[str, float] = {}

    for cls_name, folders in CLASS_FOLDERS.items():
        vecs: list[np.ndarray] = []
        for folder in folders:
            fdir = IMG_DIR / folder
            for p in sorted(fdir.glob("*.jpg")):
                try:
                    with Image.open(p) as im:
                        v = extract_vec_36(im)
                        if not np.isnan(v).any():
                            vecs.append(v)
                except Exception as exc:
                    print(f"Skip {p}: {exc}")
        if not vecs:
            raise RuntimeError(f"No images found for {cls_name}")
        mat = np.stack(vecs, axis=0)
        c = mat.mean(axis=0)
        c_norm = float(np.linalg.norm(c))
        if c_norm > 1e-8:
            c /= c_norm
        centroids[cls_name] = [round(float(x), 4) for x in c]
        counts[cls_name] = int(mat.shape[0])
        intra_sims[cls_name] = round(float(np.mean(mat @ c)), 4)
        print(f"{cls_name:28s} | n={mat.shape[0]:3d} | mean_sim={intra_sims[cls_name]:.4f}")

    # Quick sanity check on representative top-level images
    print("\nSanity check (top-1 cosine match):")
    for sp_file in sorted(IMG_DIR.glob("*.jpg")):
        with Image.open(sp_file) as im:
            v = extract_vec_36(im)
        best = max(centroids.items(), key=lambda kv: float(np.dot(v, np.array(kv[1]))))
        print(f"  {sp_file.stem:30s} -> {best[0]} (sim={float(np.dot(v, np.array(best[1]))):.3f})")

    proto = {
        "dim": 36,
        "img_centroids": centroids,
        "counts": counts,
        "mean_intra_sim": intra_sims,
        "eco_profiles": {
            k: {
                "mu": [round(float(x), 4) for x in val["mu"]],
                "sd": [round(float(x), 4) for x in val["sd"]],
            }
            for k, val in v2["eco_profiles"].items()
        },
    }

    for rel in ("data/processed/eval_report_v2.json", "data/processed/vercel_bundle_v2.json"):
        path = ROOT / rel
        obj = json.loads(path.read_text(encoding="utf-8"))
        obj["browser_prototypes"] = proto
        path.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8")
        print(f"Updated {rel} ({path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
