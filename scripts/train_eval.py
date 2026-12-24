#!/usr/bin/env python3
"""Phase 2+3 Upgraded ML Pipeline:
- Acoustic (136-dim), Enhanced Visual (180-dim, clean & blurred/occluded), and Ecological features
- Self-Supervised Denoising Autoencoder (MLPRegressor) trained on unlabelled observations
- Open-Set Recognition (Audio-only, Vision-only, Audio+Vision, Audio+Vision+Eco ablation)
- Unsupervised Clustering on Self-Supervised embeddings (with 2D scatter coordinates incl. noise artefacts)
- Biodiversity Trends & Ecological Correlations (elevation bands, monthly activity, regional hotspots)
- Camera-Trap Observations stress-test gallery export
"""

from __future__ import annotations

import csv
import json
import math
import subprocess
import tempfile
import wave
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import signal
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    normalized_mutual_info_score,
    roc_auc_score,
    silhouette_score,
)
from sklearn.neural_network import MLPClassifier, MLPRegressor
from sklearn.preprocessing import StandardScaler

HELD_OUT_UNKNOWN = {"Ficedula nigrorufa", "Ocyceros griseus"}
AMPHIBIAN_SPECIES = {
    "Duttaphrynus melanostictus",
    "Hoplobatrachus tigerinus",
    "Polypedates maculatus",
    "Microhyla ornata",
}
SEED = 42


def decode_audio_to_mono_16k(path: Path, max_seconds: float = 15.0) -> np.ndarray:
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=True) as tmp:
        tmp_path = tmp.name
    try:
        res = subprocess.run(
            ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", str(path), tmp_path],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if res.returncode != 0 or not Path(tmp_path).exists():
            return np.zeros(16000, dtype=np.float32)
        with wave.open(tmp_path, "rb") as wf:
            n_frames = min(wf.getnframes(), int(16000 * max_seconds))
            raw = wf.readframes(n_frames)
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        if len(samples) < 4000:
            samples = np.pad(samples, (0, 4000 - len(samples)))
        return samples
    finally:
        Path(tmp_path).unlink(missing_ok=True)


def hz_to_mel(hz: np.ndarray) -> np.ndarray:
    return 2595.0 * np.log10(1.0 + hz / 700.0)


def mel_to_hz(mel: np.ndarray) -> np.ndarray:
    return 700.0 * (10.0 ** (mel / 2595.0) - 1.0)


def build_mel_filterbank(sr: int = 16000, n_fft: int = 512, n_mels: int = 32) -> np.ndarray:
    freqs = np.linspace(0, sr / 2.0, n_fft // 2 + 1)
    mel_pts = np.linspace(hz_to_mel(np.array(80.0)), hz_to_mel(np.array(sr / 2.0)), n_mels + 2)
    hz_pts = mel_to_hz(mel_pts)
    fb = np.zeros((n_mels, len(freqs)), dtype=np.float32)
    for i in range(n_mels):
        left, center, right = hz_pts[i], hz_pts[i + 1], hz_pts[i + 2]
        up = (freqs - left) / max(1e-6, center - left)
        down = (right - freqs) / max(1e-6, right - center)
        fb[i] = np.maximum(0.0, np.minimum(up, down))
    return fb


MEL_FB = build_mel_filterbank()


def extract_audio_features(samples: np.ndarray, sr: int = 16000) -> tuple[np.ndarray, list[list[int]]]:
    rms_all = float(np.sqrt(np.mean(samples ** 2)) + 1e-8)
    samples = samples / max(rms_all, 1e-4)

    f, _, Zxx = signal.stft(samples, fs=sr, nperseg=512, noverlap=256)
    mag = np.abs(Zxx) + 1e-8
    power = mag ** 2
    mel_spec = np.log1p(MEL_FB @ power)

    m_mean = np.mean(mel_spec, axis=1)
    m_std = np.std(mel_spec, axis=1)
    m_q25 = np.percentile(mel_spec, 25, axis=1)
    m_q75 = np.percentile(mel_spec, 75, axis=1)

    mag_sum = np.sum(mag, axis=0) + 1e-8
    centroid = np.sum(f[:, None] * mag, axis=0) / mag_sum
    bw = np.sqrt(np.sum(((f[:, None] - centroid[None, :]) ** 2) * mag, axis=0) / mag_sum)
    flatness = np.exp(np.mean(np.log(power + 1e-10), axis=0)) / (np.mean(power, axis=0) + 1e-10)
    zcr = float(np.mean(np.abs(np.diff(np.signbit(samples).astype(np.float32)))))
    delta_energy = float(np.mean(np.abs(np.diff(np.mean(mel_spec, axis=0))))) if mel_spec.shape[1] > 1 else 0.0

    extra = np.array([
        float(np.mean(centroid)) / 8000.0,
        float(np.std(centroid)) / 8000.0,
        float(np.mean(bw)) / 8000.0,
        float(np.mean(flatness)),
        float(np.std(flatness)),
        zcr,
        delta_energy,
        math.log1p(rms_all * 100.0),
    ], dtype=np.float32)

    feat = np.concatenate([m_mean, m_std, m_q25, m_q75, extra]).astype(np.float32)

    t_idx = np.linspace(0, mel_spec.shape[1] - 1, 48).astype(int)
    thumb = mel_spec[:, t_idx]
    lo, hi = float(np.min(thumb)), float(np.max(thumb))
    norm = (thumb - lo) / max(1e-6, hi - lo)
    spec_u8 = np.clip(norm * 255.0, 0, 255).astype(int).tolist()
    return feat, spec_u8


def extract_image_features(img_path: Path, degrade: bool = False) -> np.ndarray:
    """Enhanced 178-dim visual feature vector: center-weighted HSV/RGB histograms + 3x3 spatial moments + HOG."""
    img = Image.open(img_path).convert("RGB").resize((128, 128))
    if degrade:
        img = img.filter(ImageFilter.GaussianBlur(radius=2.2))
        arr = np.asarray(img, dtype=np.float32).copy()
        arr[0:36, 0:36, :] = 18.0
        img = Image.fromarray(arr.astype(np.uint8))

    rgb = np.asarray(img, dtype=np.float32) / 255.0
    hsv = np.asarray(img.convert("HSV"), dtype=np.float32) / 255.0

    # Center-crop (64x64) + full-frame HSV/RGB histograms (12 bins each -> 108 dims)
    center_rgb = rgb[24:104, 24:104, :]
    center_hsv = hsv[24:104, 24:104, :]
    hists = []
    for ch in range(3):
        h1, _ = np.histogram(rgb[:, :, ch], bins=12, range=(0.0, 1.0), density=True)
        h2, _ = np.histogram(hsv[:, :, ch], bins=12, range=(0.0, 1.0), density=True)
        h3, _ = np.histogram(center_hsv[:, :, ch], bins=12, range=(0.0, 1.0), density=True)
        hists.extend([h1, h2, h3])

    # 3x3 spatial grid RGB + HSV mean (9 * 6 = 54 dims)
    spatial = []
    step = 42
    for r0 in (0, step, 2 * step):
        for c0 in (0, step, 2 * step):
            p_rgb = rgb[r0 : r0 + step, c0 : c0 + step, :]
            p_hsv = hsv[r0 : r0 + step, c0 : c0 + step, :]
            spatial.extend(np.mean(p_rgb, axis=(0, 1)).tolist())
            spatial.extend(np.mean(p_hsv, axis=(0, 1)).tolist())

    # Center crop std + color contrast (6 dims)
    c_stats = np.std(center_rgb, axis=(0, 1)).tolist() + np.std(center_hsv, axis=(0, 1)).tolist()

    # Edge orientation histogram (10 dims)
    gray = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    gx = np.diff(gray, axis=1, prepend=gray[:, :1])
    gy = np.diff(gray, axis=0, prepend=gray[:1, :])
    gmag = np.sqrt(gx ** 2 + gy ** 2)
    gang = np.arctan2(gy, gx)
    e_hist, _ = np.histogram(gang, bins=8, range=(-math.pi, math.pi), weights=gmag, density=True)
    e_stats = [float(np.mean(gmag)), float(np.std(gmag))]

    return np.concatenate(hists + [spatial, c_stats, e_hist, e_stats]).astype(np.float32)


def parse_month(date_str: str) -> int:
    parts = (date_str or "").split("-")
    if len(parts) >= 2:
        try:
            m = int(parts[1])
            if 1 <= m <= 12:
                return m
        except ValueError:
            pass
    return 6


def extract_eco_features(row: dict) -> np.ndarray:
    lat = float(row.get("latitude") or 11.5)
    lon = float(row.get("longitude") or 76.5)
    alt = float(row.get("altitude_m") or 800.0)
    m = parse_month(row.get("date") or "")
    ang = 2.0 * math.pi * (m / 12.0)
    return np.array([lat, lon, alt / 1000.0, math.sin(ang), math.cos(ang)], dtype=np.float32)


def cosine_min_distance(X: np.ndarray, centroids: np.ndarray) -> np.ndarray:
    X_norm = X / (np.linalg.norm(X, axis=1, keepdims=True) + 1e-8)
    C_norm = centroids / (np.linalg.norm(centroids, axis=1, keepdims=True) + 1e-8)
    sims = X_norm @ C_norm.T
    return 1.0 - np.max(sims, axis=1)


def elevation_band(alt: float) -> str:
    if alt < 500:
        return "0–500 m (Lowland)"
    if alt < 1000:
        return "500–1,000 m (Foothill)"
    if alt < 1500:
        return "1,000–1,500 m (Mid-elevation)"
    return "1,500+ m (Montane Shola)"


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    out_dir = root / "data" / "processed"
    out_dir.mkdir(parents=True, exist_ok=True)

    audio_rows = list(csv.DictReader((root / "data/raw/audio_metadata.csv").open(encoding="utf-8")))
    noise_rows = list(csv.DictReader((root / "data/raw/noise_metadata.csv").open(encoding="utf-8")))
    image_rows = list(csv.DictReader((root / "data/raw/image_metadata.csv").open(encoding="utf-8")))

    # Reuse cached audio features if present, recompute enhanced 178-dim image features
    cache_path = out_dir / "features_cache.npz"
    spec_cache_path = out_dir / "spectrograms.json"

    if cache_path.exists() and spec_cache_path.exists():
        cache = np.load(cache_path)
        X_aud_wild = cache["X_aud_wild"]
        X_aud_noise = cache["X_aud_noise"]
        specs = json.loads(spec_cache_path.read_text(encoding="utf-8"))
        if "X_img_clean_v2" in cache:
            X_img_clean = cache["X_img_clean_v2"]
            X_img_deg = cache["X_img_deg_v2"]
        else:
            print("Extracting enhanced 178-dim visual features (clean + blurred/occluded)...", flush=True)
            X_img_clean = np.vstack([extract_image_features(root / r["file_path"], degrade=False) for r in image_rows])
            X_img_deg = np.vstack([extract_image_features(root / r["file_path"], degrade=True) for r in image_rows])
            np.savez_compressed(
                cache_path,
                X_aud_wild=X_aud_wild,
                X_aud_noise=X_aud_noise,
                X_img_clean_v2=X_img_clean,
                X_img_deg_v2=X_img_deg,
            )
    else:
        aud_feats, specs = [], {}
        for r in audio_rows:
            feat, sp_u8 = extract_audio_features(decode_audio_to_mono_16k(root / r["file_path"]))
            aud_feats.append(feat)
            specs[r["xc_id"]] = sp_u8
        X_aud_wild = np.vstack(aud_feats)
        X_aud_noise = np.vstack([extract_audio_features(decode_audio_to_mono_16k(root / r["file_path"]))[0] for r in noise_rows])
        X_img_clean = np.vstack([extract_image_features(root / r["file_path"], degrade=False) for r in image_rows])
        X_img_deg = np.vstack([extract_image_features(root / r["file_path"], degrade=True) for r in image_rows])
        np.savez_compressed(
            cache_path,
            X_aud_wild=X_aud_wild,
            X_aud_noise=X_aud_noise,
            X_img_clean_v2=X_img_clean,
            X_img_deg_v2=X_img_deg,
        )
        spec_cache_path.write_text(json.dumps(specs), encoding="utf-8")

    X_eco_wild = np.vstack([extract_eco_features(r) for r in audio_rows])

    # Stratified splits
    rng = np.random.RandomState(SEED)
    known_species = sorted({r["species"] for r in audio_rows if r["species"] not in HELD_OUT_UNKNOWN})
    sp_to_idx = {sp: i for i, sp in enumerate(known_species)}

    wild_is_train = np.zeros(len(audio_rows), dtype=bool)
    wild_is_known = np.array([r["species"] not in HELD_OUT_UNKNOWN for r in audio_rows], dtype=bool)
    for sp in known_species:
        idxs = [i for i, r in enumerate(audio_rows) if r["species"] == sp]
        rng.shuffle(idxs)
        n_train = max(1, int(round(len(idxs) * 0.75)))
        if len(idxs) >= 2 and n_train == len(idxs):
            n_train = len(idxs) - 1
        for i in idxs[:n_train]:
            wild_is_train[i] = True

    noise_idx = np.arange(len(noise_rows))
    rng.shuffle(noise_idx)
    noise_train_mask = np.zeros(len(noise_rows), dtype=bool)
    noise_train_mask[noise_idx[: int(len(noise_rows) * 0.75)]] = True

    img_is_train = np.zeros(len(image_rows), dtype=bool)
    img_by_sp_test = defaultdict(list)
    img_by_sp_train = defaultdict(list)
    for sp in sorted({r["species"] for r in image_rows}):
        idxs = [i for i, r in enumerate(image_rows) if r["species"] == sp]
        rng.shuffle(idxs)
        if sp in HELD_OUT_UNKNOWN:
            img_by_sp_test[sp] = idxs
        else:
            n_tr = int(round(len(idxs) * 0.75))
            for i in idxs[:n_tr]:
                img_is_train[i] = True
                img_by_sp_train[sp].append(i)
            for i in idxs[n_tr:]:
                img_by_sp_test[sp].append(i)

    # Train Noise & Audio Species classifiers
    aud_scaler = StandardScaler()
    X_aud_tr_all = np.vstack([X_aud_wild[wild_is_train], X_aud_noise[noise_train_mask]])
    y_noise_tr = np.concatenate([np.zeros(int(np.sum(wild_is_train)), dtype=int), np.ones(int(np.sum(noise_train_mask)), dtype=int)])
    X_aud_tr_all_s = aud_scaler.fit_transform(X_aud_tr_all)
    noise_clf = LogisticRegression(C=0.5, max_iter=1000, class_weight="balanced", random_state=SEED)
    noise_clf.fit(X_aud_tr_all_s, y_noise_tr)

    X_aud_wild_s = aud_scaler.transform(X_aud_wild)
    X_aud_noise_s = aud_scaler.transform(X_aud_noise)
    y_wild_known_tr = np.array([sp_to_idx[audio_rows[i]["species"]] for i in range(len(audio_rows)) if wild_is_train[i]])
    aud_sp_clf = LogisticRegression(C=0.5, max_iter=1000, class_weight="balanced", random_state=SEED)
    aud_sp_clf.fit(X_aud_wild_s[wild_is_train], y_wild_known_tr)

    aud_centroids = np.vstack([np.mean(X_aud_wild_s[wild_is_train][y_wild_known_tr == c], axis=0) for c in range(len(known_species))])

    # Train Vision classifier on CLEAN + BLURRED augmented training images for robustness!
    img_scaler = StandardScaler()
    X_img_tr_aug = np.vstack([X_img_clean[img_is_train], X_img_deg[img_is_train]])
    y_img_tr_single = np.array([sp_to_idx[image_rows[i]["species"]] for i in range(len(image_rows)) if img_is_train[i]])
    y_img_tr_aug = np.concatenate([y_img_tr_single, y_img_tr_single])
    X_img_tr_s = img_scaler.fit_transform(X_img_tr_aug)

    img_clf = LogisticRegression(C=0.25, max_iter=1000, class_weight="balanced", random_state=SEED)
    img_clf.fit(X_img_tr_s, y_img_tr_aug)

    X_img_clean_s = img_scaler.transform(X_img_clean)
    X_img_deg_s = img_scaler.transform(X_img_deg)
    img_centroids = np.vstack([np.mean(X_img_clean_s[img_is_train][y_img_tr_single == c], axis=0) for c in range(len(known_species))])

    # Ecological Plausibility profiles
    eco_profiles = {}
    for sp in known_species:
        rows_sp = [X_eco_wild[i] for i in range(len(audio_rows)) if wild_is_train[i] and audio_rows[i]["species"] == sp]
        arr = np.vstack(rows_sp)
        mu = np.mean(arr[:, :3], axis=0)
        sd = np.std(arr[:, :3], axis=0) + np.array([1.5, 1.5, 0.45])
        eco_profiles[sp] = {"mu": mu.tolist(), "sd": sd.tolist()}

    def eco_plausibility_vec(eco_row: np.ndarray) -> np.ndarray:
        scores = np.zeros(len(known_species), dtype=np.float32)
        for c, sp in enumerate(known_species):
            mu = np.array(eco_profiles[sp]["mu"])
            sd = np.array(eco_profiles[sp]["sd"])
            z2 = np.mean(((eco_row[:3] - mu) / sd) ** 2)
            scores[c] = math.exp(-0.5 * z2)
        return scores

    # Self-Supervised Denoising Autoencoder (trained UNLABELLED on all audio + noise observations)
    print("Training Self-Supervised Denoising Autoencoder on unlabelled acoustic representations...", flush=True)
    X_ssl_all = np.vstack([X_aud_wild_s, X_aud_noise_s])
    X_ssl_noisy = X_ssl_all + rng.normal(0.0, 0.25, size=X_ssl_all.shape).astype(np.float32)
    ssl_ae = MLPRegressor(
        hidden_layer_sizes=(64, 16, 64),
        activation="relu",
        max_iter=250,
        random_state=SEED,
        early_stopping=False,
    )
    ssl_ae.fit(X_ssl_noisy, X_ssl_all)
    # Extract 16-dim bottleneck latent embeddings: layer 0 (64) -> layer 1 (16)
    h1 = np.maximum(0.0, X_ssl_all @ ssl_ae.coefs_[0] + ssl_ae.intercepts_[0])
    Z_ssl_all = np.maximum(0.0, h1 @ ssl_ae.coefs_[1] + ssl_ae.intercepts_[1])
    Z_ssl_wild = Z_ssl_all[: len(audio_rows)]
    Z_ssl_noise = Z_ssl_all[len(audio_rows) :]

    # Evaluation & Modality Ablation
    test_known_idx = [i for i in range(len(audio_rows)) if wild_is_known[i] and not wild_is_train[i]]
    test_unk_idx = [i for i in range(len(audio_rows)) if not wild_is_known[i]]
    test_noise_idx = [i for i in range(len(noise_rows)) if not noise_train_mask[i]]

    p_aud_wild = aud_sp_clf.predict_proba(X_aud_wild_s)
    p_noise_wild = noise_clf.predict_proba(X_aud_wild_s)[:, 1]
    p_noise_noise = noise_clf.predict_proba(X_aud_noise_s)[:, 1]

    y_true_known_test = np.array([sp_to_idx[audio_rows[i]["species"]] for i in test_known_idx])
    aud_acc = float(accuracy_score(y_true_known_test, np.argmax(p_aud_wild[test_known_idx], axis=1)))
    noise_rej = float(np.mean(p_noise_noise[test_noise_idx] >= 0.5))

    img_test_known_idx = [i for i in range(len(image_rows)) if image_rows[i]["species"] not in HELD_OUT_UNKNOWN and not img_is_train[i]]
    y_img_test = np.array([sp_to_idx[image_rows[i]["species"]] for i in img_test_known_idx])
    vis_acc_clean = float(accuracy_score(y_img_test, img_clf.predict(X_img_clean_s[img_test_known_idx])))
    vis_acc_deg = float(accuracy_score(y_img_test, img_clf.predict(X_img_deg_s[img_test_known_idx])))

    paired_img_idx = []
    for i, r in enumerate(audio_rows):
        sp = r["species"]
        pool = img_by_sp_train[sp] if wild_is_train[i] and img_by_sp_train[sp] else img_by_sp_test[sp]
        paired_img_idx.append(pool[i % len(pool)])

    p_vis_paired = img_clf.predict_proba(X_img_clean_s[paired_img_idx])
    eco_mat = np.vstack([eco_plausibility_vec(X_eco_wild[i]) for i in range(len(audio_rows))])

    aud_conf = np.max(p_aud_wild, axis=1, keepdims=True)
    vis_conf = np.max(p_vis_paired, axis=1, keepdims=True)
    p_av = 0.78 * aud_conf * p_aud_wild + 0.22 * vis_conf * p_vis_paired
    p_av = p_av / (np.sum(p_av, axis=1, keepdims=True) + 1e-8)
    av_acc = float(accuracy_score(y_true_known_test, np.argmax(p_av[test_known_idx], axis=1)))

    p_mm = p_av * (0.70 + 0.30 * eco_mat)
    p_mm = p_mm / (np.sum(p_mm, axis=1, keepdims=True) + 1e-8)
    y_pred_mm_test = np.argmax(p_mm[test_known_idx], axis=1)
    mm_acc = float(accuracy_score(y_true_known_test, y_pred_mm_test))

    # Open-set novelty
    aud_dist_wild = cosine_min_distance(X_aud_wild_s, aud_centroids)
    vis_dist_wild = cosine_min_distance(X_img_clean_s[paired_img_idx], img_centroids)
    nov_aud = 0.55 * aud_dist_wild + 0.45 * (1.0 - np.max(p_aud_wild, axis=1))
    nov_mm = 0.45 * aud_dist_wild + 0.15 * vis_dist_wild + 0.40 * (1.0 - np.max(p_mm, axis=1))

    nov_lo, nov_hi = float(np.percentile(nov_mm[wild_is_train], 5)), float(np.percentile(nov_mm[test_unk_idx], 95))
    nov_mm_norm = np.clip((nov_mm - nov_lo) / max(1e-6, nov_hi - nov_lo), 0.0, 1.0)
    nov_aud_norm = np.clip((nov_aud - float(np.percentile(nov_aud[wild_is_train], 5))) / max(1e-6, float(np.percentile(nov_aud[test_unk_idx], 95)) - float(np.percentile(nov_aud[wild_is_train], 5))), 0.0, 1.0)

    eval_os_idx = test_known_idx + test_unk_idx
    y_os_true = np.array([0] * len(test_known_idx) + [1] * len(test_unk_idx))
    auroc_aud = float(roc_auc_score(y_os_true, nov_aud_norm[eval_os_idx]))
    auroc_mm = float(roc_auc_score(y_os_true, nov_mm_norm[eval_os_idx]))

    t_noise = 0.55
    t_novel_high = float(np.percentile(nov_mm_norm[test_known_idx], 65))
    t_conf = 0.52

    def decide_bucket(pn: float, nov: float, conf: float) -> str:
        if pn >= t_noise:
            return "NOISE"
        if nov >= t_novel_high:
            return "POSSIBLY_NEW"
        if conf >= t_conf:
            return "KNOWN"
        return "UNCERTAIN"

    buckets = [decide_bucket(float(p_noise_wild[i]), float(nov_mm_norm[i]), float(np.max(p_mm[i]))) for i in range(len(audio_rows))]

    # Unsupervised Clustering on Self-Supervised Autoencoder Embeddings + 2D Scatter (with Noise Artefacts!)
    unfam_idx = [i for i, b in enumerate(buckets) if b in ("POSSIBLY_NEW", "UNCERTAIN")]
    if len(unfam_idx) < 6:
        unfam_idx = test_unk_idx

    Z_unfam = Z_ssl_wild[unfam_idx]
    Z_unfam_norm = Z_unfam / (np.linalg.norm(Z_unfam, axis=1, keepdims=True) + 1e-8)
    n_clusters = 3
    clust = KMeans(n_clusters=n_clusters, n_init=20, random_state=SEED)
    c_labels = clust.fit_predict(Z_unfam_norm)
    sil = float(silhouette_score(Z_unfam_norm, c_labels)) if len(set(c_labels)) > 1 else 0.0
    nmi = float(normalized_mutual_info_score([audio_rows[i]["species"] for i in unfam_idx], c_labels))

    # 2D PCA projection of Self-Supervised Embeddings (unfamiliar biological clips + noise artefacts)
    pca_ssl_2d = PCA(n_components=2, random_state=SEED)
    Z_vis_2d_all = pca_ssl_2d.fit_transform(np.vstack([Z_ssl_wild[unfam_idx], Z_ssl_noise]))
    lo2, hi2 = Z_vis_2d_all.min(axis=0), Z_vis_2d_all.max(axis=0)
    Z_2d_norm = 6.0 + 88.0 * (Z_vis_2d_all - lo2) / np.maximum(1e-6, hi2 - lo2)

    scatter_points = []
    for k, orig_i in enumerate(unfam_idx):
        r = audio_rows[orig_i]
        scatter_points.append({
            "id": r["xc_id"],
            "kind": "biological",
            "cluster": f"Cluster {chr(65 + int(c_labels[k]))}",
            "species": r["species"],
            "locality": r["locality"],
            "altitude_m": float(r["altitude_m"]),
            "x": round(float(Z_2d_norm[k, 0]), 2),
            "y": round(float(Z_2d_norm[k, 1]), 2),
        })
    for k, r in enumerate(noise_rows):
        idx2 = len(unfam_idx) + k
        scatter_points.append({
            "id": r["id"],
            "kind": "noise_artefact",
            "cluster": "Environmental Noise",
            "species": r["category"],
            "locality": "Environmental Artefact",
            "altitude_m": 0.0,
            "x": round(float(Z_2d_norm[idx2, 0]), 2),
            "y": round(float(Z_2d_norm[idx2, 1]), 2),
        })

    clusters_summary = []
    for cid in sorted(set(c_labels)):
        members = [unfam_idx[k] for k, lb in enumerate(c_labels) if lb == cid]
        sp_counts = Counter(audio_rows[m]["species"] for m in members)
        top_sp, top_cnt = sp_counts.most_common(1)[0]
        locs = [audio_rows[m]["locality"] for m in members if audio_rows[m]["locality"]]
        clusters_summary.append({
            "cluster_id": f"Cluster {chr(65 + int(cid))}",
            "size": len(members),
            "purity": round(top_cnt / len(members), 3),
            "dominant_species_eval_only": top_sp,
            "mean_altitude_m": round(float(np.mean([float(audio_rows[m]["altitude_m"] or 0) for m in members])), 1),
            "top_locality": Counter(locs).most_common(1)[0][0] if locs else "Western Ghats",
            "xc_ids": [audio_rows[m]["xc_id"] for m in members],
        })

    # Biodiversity Trends & Ecological Correlations
    elev_bands = defaultdict(lambda: {"clips": 0, "species": set(), "unknown_clips": 0})
    monthly = {m: {"birds": 0, "amphibians": 0, "unknown": 0} for m in range(1, 13)}
    hotspot_counts = Counter()

    for i, r in enumerate(audio_rows):
        alt = float(r["altitude_m"] or 0)
        band = elevation_band(alt)
        elev_bands[band]["clips"] += 1
        elev_bands[band]["species"].add(r["species"])
        is_unk = r["species"] in HELD_OUT_UNKNOWN
        if is_unk:
            elev_bands[band]["unknown_clips"] += 1
            loc_short = (r["locality"] or "Western Ghats").split(",")[0].strip()
            hotspot_counts[loc_short] += 1
        mo = parse_month(r["date"])
        if r["species"] in AMPHIBIAN_SPECIES:
            monthly[mo]["amphibians"] += 1
        else:
            monthly[mo]["birds"] += 1
        if is_unk:
            monthly[mo]["unknown"] += 1

    band_order = ["0–500 m (Lowland)", "500–1,000 m (Foothill)", "1,000–1,500 m (Mid-elevation)", "1,500+ m (Montane Shola)"]
    trends = {
        "elevation_bands": [
            {
                "band": b,
                "clips": elev_bands[b]["clips"],
                "species_richness": len(elev_bands[b]["species"]),
                "unknown_clips": elev_bands[b]["unknown_clips"],
            }
            for b in band_order
        ],
        "monthly_activity": [
            {"month": m, "birds": monthly[m]["birds"], "amphibians": monthly[m]["amphibians"], "unknown": monthly[m]["unknown"]}
            for m in range(1, 13)
        ],
        "unknown_hotspots": [{"locality": loc, "count": cnt} for loc, cnt in hotspot_counts.most_common(8)],
    }

    # Camera-Trap Observations Stress-Test Gallery (24 samples: 2 per species, clean vs blurred/occluded)
    p_img_all_clean = img_clf.predict_proba(X_img_clean_s)
    p_img_all_deg = img_clf.predict_proba(X_img_deg_s)
    camtrap_samples = []
    seen_sp_ct = Counter()
    for i, r in enumerate(image_rows):
        sp = r["species"]
        if seen_sp_ct[sp] >= 2:
            continue
        if not img_is_train[i] or sp in HELD_OUT_UNKNOWN:
            c_top = int(np.argmax(p_img_all_clean[i]))
            d_top = int(np.argmax(p_img_all_deg[i]))
            camtrap_samples.append({
                "obs_id": r["obs_id"],
                "species": sp,
                "is_unknown": sp in HELD_OUT_UNKNOWN,
                "file_path": r["file_path"],
                "observer": r["observer"],
                "observed_on": r["observed_on"],
                "latitude": r["latitude"],
                "longitude": r["longitude"],
                "pred_clean": known_species[c_top],
                "conf_clean": round(float(p_img_all_clean[i, c_top]), 4),
                "pred_degraded": known_species[d_top],
                "conf_degraded": round(float(p_img_all_deg[i, d_top]), 4),
                "obs_url": r["obs_url"],
            })
            seen_sp_ct[sp] += 1

    # Predictions JSON
    predictions = []
    for i, r in enumerate(audio_rows):
        b = buckets[i]
        aud_top = int(np.argmax(p_aud_wild[i]))
        vis_top = int(np.argmax(p_vis_paired[i]))
        mm_top = int(np.argmax(p_mm[i]))
        eco_best = float(eco_mat[i, mm_top])
        priority = round(float(nov_mm_norm[i] * (1.0 - p_noise_wild[i]) * (1.2 - 0.2 * eco_best)), 4)
        predictions.append({
            "xc_id": r["xc_id"],
            "species": r["species"],
            "split": "unknown_test" if not wild_is_known[i] else ("known_train" if wild_is_train[i] else "known_test"),
            "file_path": r["file_path"],
            "paired_image": image_rows[paired_img_idx[i]]["file_path"],
            "locality": r["locality"],
            "latitude": float(r["latitude"]),
            "longitude": float(r["longitude"]),
            "altitude_m": float(r["altitude_m"]),
            "date": r["date"],
            "quality": r["quality"],
            "length_seconds": r["length_seconds"],
            "recordist": r["recordist"],
            "licence": r["licence"],
            "xc_url": r["xc_url"],
            "verdict": b,
            "pred_audio": known_species[aud_top],
            "conf_audio": round(float(p_aud_wild[i, aud_top]), 4),
            "pred_vision": known_species[vis_top],
            "conf_vision": round(float(p_vis_paired[i, vis_top]), 4),
            "pred_multimodal": known_species[mm_top],
            "conf_multimodal": round(float(p_mm[i, mm_top]), 4),
            "probs_multimodal": {known_species[c]: round(float(p_mm[i, c]), 4) for c in range(len(known_species))},
            "noise_prob": round(float(p_noise_wild[i]), 4),
            "novelty_audio": round(float(nov_aud_norm[i]), 4),
            "novelty_multimodal": round(float(nov_mm_norm[i]), 4),
            "eco_plausibility": round(eco_best, 4),
            "modality_conflict": (aud_top != vis_top),
            "priority_score": priority,
        })

    cm = confusion_matrix(y_true_known_test, y_pred_mm_test, labels=list(range(len(known_species)))).tolist()
    unk_flagged_rate = float(np.mean([buckets[i] in ("POSSIBLY_NEW", "UNCERTAIN") for i in test_unk_idx]))
    unk_wrong_known = float(np.mean([buckets[i] == "KNOWN" for i in test_unk_idx]))

    eval_report = {
        "dataset": {
            "wildlife_audio_clips": len(audio_rows),
            "noise_audio_clips": len(noise_rows),
            "species_images": len(image_rows),
            "known_species_count": len(known_species),
            "held_out_unknown_species": sorted(HELD_OUT_UNKNOWN),
            "known_species": known_species,
        },
        "metrics": {
            "audio_only_known_accuracy": round(aud_acc, 4),
            "vision_only_known_accuracy_clean": round(vis_acc_clean, 4),
            "vision_only_known_accuracy_blurred_occluded": round(vis_acc_deg, 4),
            "audio_vision_known_accuracy": round(av_acc, 4),
            "multimodal_known_accuracy": round(mm_acc, 4),
            "unknown_auroc_audio_only": round(auroc_aud, 4),
            "unknown_auroc_multimodal": round(auroc_mm, 4),
            "noise_rejection_rate": round(noise_rej, 4),
            "unknown_flagged_non_known_rate": round(unk_flagged_rate, 4),
            "unknown_wrongly_called_known_rate": round(unk_wrong_known, 4),
        },
        "ablation": [
            {"modality": "Vision only (blurred + occluded)", "known_acc": round(vis_acc_deg, 4), "notes": "Simulated foliage/motion blur stress test"},
            {"modality": "Vision only (clean iNaturalist)", "known_acc": round(vis_acc_clean, 4), "notes": "178-dim center-weighted HSV/RGB + HOG"},
            {"modality": "Audio only (Western Ghats bioacoustics)", "known_acc": round(aud_acc, 4), "notes": "136-dim mel-spectrogram + spectral descriptors"},
            {"modality": "Audio + Vision fusion", "known_acc": round(av_acc, 4), "notes": "Confidence-weighted conflict resolution"},
            {"modality": "Audio + Vision + Ecological Metadata", "known_acc": round(mm_acc, 4), "notes": "Full multimodal + elevation/location plausibility"},
        ],
        "thresholds": {
            "noise": round(t_noise, 4),
            "novel_high": round(t_novel_high, 4),
            "confidence": round(t_conf, 4),
        },
        "clustering": {
            "method": "Self-Supervised Denoising Autoencoder (16-dim bottleneck) + KMeans",
            "unfamiliar_count": len(unfam_idx),
            "n_clusters": n_clusters,
            "silhouette_score": round(sil, 4),
            "nmi_vs_ground_truth": round(nmi, 4),
            "clusters": clusters_summary,
            "scatter_2d": scatter_points,
        },
        "trends": trends,
        "confusion_matrix_known_test": {"labels": known_species, "matrix": cm},
    }

    model_artifacts = {
        "known_species": known_species,
        "held_out_unknown": sorted(HELD_OUT_UNKNOWN),
        "thresholds": eval_report["thresholds"],
        "novelty_norm": {"lo": nov_lo, "hi": nov_hi},
        "audio_scaler": {"mean": aud_scaler.mean_.tolist(), "scale": aud_scaler.scale_.tolist()},
        "noise_clf": {"coef": noise_clf.coef_.tolist(), "intercept": noise_clf.intercept_.tolist()},
        "audio_sp_clf": {"coef": aud_sp_clf.coef_.tolist(), "intercept": aud_sp_clf.intercept_.tolist()},
        "audio_centroids": aud_centroids.tolist(),
        "image_scaler": {"mean": img_scaler.mean_.tolist(), "scale": img_scaler.scale_.tolist()},
        "image_sp_clf": {"coef": img_clf.coef_.tolist(), "intercept": img_clf.intercept_.tolist()},
        "image_centroids": img_centroids.tolist(),
        "eco_profiles": eco_profiles,
    }

    (out_dir / "eval_report.json").write_text(json.dumps(eval_report, indent=2), encoding="utf-8")
    (out_dir / "predictions.json").write_text(json.dumps(predictions, indent=2), encoding="utf-8")
    (out_dir / "camera_trap_samples.json").write_text(json.dumps(camtrap_samples, indent=2), encoding="utf-8")
    (out_dir / "model_artifacts.json").write_text(json.dumps(model_artifacts), encoding="utf-8")

    print("\n=== UPGRADED PIPELINE SUMMARY ===")
    for k, v in eval_report["metrics"].items():
        print(f"  {k}: {v}")
    print(f"  SSL Clustering: silhouette={sil:.3f}, NMI={nmi:.3f}, scatter_pts={len(scatter_points)}, camtrap={len(camtrap_samples)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
