"""Vercel Serverless FastAPI Backend for CanopyLens (pure NumPy + Pillow, Linux-safe)."""

from __future__ import annotations

import io
import json
import math
import os
import urllib.request
import wave
from pathlib import Path
from typing import Optional

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS = json.loads((ROOT / "data/processed/model_artifacts.json").read_text(encoding="utf-8"))
EVAL_REPORT = json.loads((ROOT / "data/processed/eval_report.json").read_text(encoding="utf-8"))
PREDICTIONS = json.loads((ROOT / "data/processed/predictions.json").read_text(encoding="utf-8"))
PRED_BY_ID = {p["xc_id"]: p for p in PREDICTIONS}

KNOWN_SPECIES = ARTIFACTS["known_species"]
AUD_MEAN = np.array(ARTIFACTS["audio_scaler"]["mean"], dtype=np.float32)
AUD_SCALE = np.array(ARTIFACTS["audio_scaler"]["scale"], dtype=np.float32)
NOISE_W = np.array(ARTIFACTS["noise_clf"]["coef"], dtype=np.float32)[0]
NOISE_B = float(ARTIFACTS["noise_clf"]["intercept"][0])
AUD_W = np.array(ARTIFACTS["audio_sp_clf"]["coef"], dtype=np.float32)
AUD_B = np.array(ARTIFACTS["audio_sp_clf"]["intercept"], dtype=np.float32)
AUD_CENTROIDS = np.array(ARTIFACTS["audio_centroids"], dtype=np.float32)

IMG_MEAN = np.array(ARTIFACTS["image_scaler"]["mean"], dtype=np.float32)
IMG_SCALE = np.array(ARTIFACTS["image_scaler"]["scale"], dtype=np.float32)
IMG_W = np.array(ARTIFACTS["image_sp_clf"]["coef"], dtype=np.float32)
IMG_B = np.array(ARTIFACTS["image_sp_clf"]["intercept"], dtype=np.float32)
IMG_CENTROIDS = np.array(ARTIFACTS["image_centroids"], dtype=np.float32)

ECO_PROFILES = ARTIFACTS["eco_profiles"]
NOV_LO = float(ARTIFACTS["novelty_norm"]["lo"])
NOV_HI = float(ARTIFACTS["novelty_norm"]["hi"])

SPECIES_NOTES = {
    "Myophonus horsfieldii": ("Malabar whistling thrush", "Bird", "Hill streams & shaded forest ravines (200–2,000 m), loud whistling song at dawn."),
    "Turdus simillimus": ("Indian blackbird", "Bird", "Montane shola forests & wooded hills (600–2,400 m), melodious flute-like song."),
    "Dicrurus paradiseus": ("Greater racket-tailed drongo", "Bird", "Moist deciduous & evergreen canopy (0–1,400 m), mimicry & loud metallic calls."),
    "Glaucidium radiatum": ("Jungle owlet", "Bird", "Moist & dry deciduous forest edges (0–1,600 m), crepuscular rapid trilling calls."),
    "Psilopogon viridis": ("White-cheeked barbet", "Bird", "Evergreen & moist deciduous canopy (0–2,100 m), repetitive 'kutroo-kutroo' call."),
    "Culicicapa ceylonensis": ("Grey-headed canary-flycatcher", "Bird", "Shaded forest understory & montane woods (300–2,200 m), high-pitched whistled notes."),
    "Ficedula nigrorufa": ("Black-and-orange flycatcher", "Bird (Held-out Unknown)", "Endemic to high-elevation Western Ghats sholas (>1,200 m), soft thin whistling calls."),
    "Ocyceros griseus": ("Malabar grey hornbill", "Bird (Held-out Unknown)", "Endemic to Western Ghats evergreen/moist forests (100–1,600 m), loud cackling & laughing calls."),
    "Duttaphrynus melanostictus": ("Asian common toad", "Land animal / Amphibian", "Forest floor, gardens & wetlands across India (0–1,800 m), nocturnal rapid pulsing croak."),
    "Hoplobatrachus tigerinus": ("Indian bullfrog", "Land animal / Amphibian", "Wetlands, marshes & monsoon forest pools (0–1,000 m), deep resonant booming call."),
    "Polypedates maculatus": ("Common Indian tree frog", "Land animal / Amphibian", "Moist forest vegetation & water margins (0–1,500 m), rapid rattling nocturnal calls."),
    "Microhyla ornata": ("Ornate narrow-mouthed frog", "Land animal / Amphibian", "Leaf litter & monsoon grassland/forest edges (0–1,400 m), crisp rasping insect-like trill."),
}


def hz_to_mel(hz: np.ndarray) -> np.ndarray:
    return 2595.0 * np.log10(1.0 + hz / 700.0)


def mel_to_hz(mel: np.ndarray) -> np.ndarray:
    return 700.0 * (10.0 ** (mel / 2595.0) - 1.0)


def build_mel_fb(sr: int = 16000, n_fft: int = 512, n_mels: int = 32) -> np.ndarray:
    freqs = np.linspace(0, sr / 2.0, n_fft // 2 + 1)
    mel_pts = np.linspace(hz_to_mel(np.array(80.0)), hz_to_mel(np.array(sr / 2.0)), n_mels + 2)
    hz_pts = mel_to_hz(mel_pts)
    fb = np.zeros((n_mels, len(freqs)), dtype=np.float32)
    for i in range(n_mels):
        l, c, r = hz_pts[i], hz_pts[i + 1], hz_pts[i + 2]
        fb[i] = np.maximum(0.0, np.minimum((freqs - l) / max(1e-6, c - l), (r - freqs) / max(1e-6, r - c)))
    return fb


MEL_FB = build_mel_fb()


def decode_wav_bytes(data: bytes) -> tuple[np.ndarray, int]:
    with wave.open(io.BytesIO(data), "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(min(wf.getnframes(), sr * 15))
    if sw == 2:
        arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sw == 1:
        arr = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    else:
        arr = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0
    if nch > 1:
        arr = arr.reshape(-1, nch).mean(axis=1)
    if sr != 16000 and len(arr) > 10:
        n_out = int(len(arr) * 16000 / sr)
        arr = np.interp(np.linspace(0, len(arr) - 1, n_out), np.arange(len(arr)), arr).astype(np.float32)
    if len(arr) < 4000:
        arr = np.pad(arr, (0, 4000 - len(arr)))
    return arr, 16000


def extract_audio_features_np(samples: np.ndarray, sr: int = 16000) -> tuple[np.ndarray, list[list[int]]]:
    rms_all = float(np.sqrt(np.mean(samples ** 2)) + 1e-8)
    samples = samples / max(rms_all, 1e-4)
    n_fft, hop = 512, 256
    win = np.hanning(n_fft).astype(np.float32)
    n_frames = max(1, (len(samples) - n_fft) // hop + 1)
    frames = np.lib.stride_tricks.as_strided(
        np.pad(samples, (0, n_fft)),
        shape=(n_frames, n_fft),
        strides=(samples.strides[0] * hop, samples.strides[0]),
    )
    mag = np.abs(np.fft.rfft(frames * win[None, :], axis=1)).T + 1e-8
    power = mag ** 2
    mel_spec = np.log1p(MEL_FB @ power)
    freqs = np.linspace(0, sr / 2.0, n_fft // 2 + 1)

    m_mean = np.mean(mel_spec, axis=1)
    m_std = np.std(mel_spec, axis=1)
    m_q25 = np.percentile(mel_spec, 25, axis=1)
    m_q75 = np.percentile(mel_spec, 75, axis=1)

    mag_sum = np.sum(mag, axis=0) + 1e-8
    centroid = np.sum(freqs[:, None] * mag, axis=0) / mag_sum
    bw = np.sqrt(np.sum(((freqs[:, None] - centroid[None, :]) ** 2) * mag, axis=0) / mag_sum)
    flatness = np.exp(np.mean(np.log(power + 1e-10), axis=0)) / (np.mean(power, axis=0) + 1e-10)
    zcr = float(np.mean(np.abs(np.diff(np.signbit(samples).astype(np.float32)))))
    delta_e = float(np.mean(np.abs(np.diff(np.mean(mel_spec, axis=0))))) if mel_spec.shape[1] > 1 else 0.0

    extra = np.array([
        float(np.mean(centroid)) / 8000.0,
        float(np.std(centroid)) / 8000.0,
        float(np.mean(bw)) / 8000.0,
        float(np.mean(flatness)),
        float(np.std(flatness)),
        zcr,
        delta_e,
        math.log1p(rms_all * 100.0),
    ], dtype=np.float32)

    feat = np.concatenate([m_mean, m_std, m_q25, m_q75, extra]).astype(np.float32)
    t_idx = np.linspace(0, mel_spec.shape[1] - 1, 48).astype(int)
    thumb = mel_spec[:, t_idx]
    lo, hi = float(np.min(thumb)), float(np.max(thumb))
    spec_u8 = np.clip((thumb - lo) / max(1e-6, hi - lo) * 255.0, 0, 255).astype(int).tolist()
    return feat, spec_u8


def extract_image_features_bytes(data: bytes) -> np.ndarray:
    img = Image.open(io.BytesIO(data)).convert("RGB").resize((128, 128))
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    hsv = np.asarray(img.convert("HSV"), dtype=np.float32) / 255.0
    c_rgb, c_hsv = rgb[24:104, 24:104, :], hsv[24:104, 24:104, :]
    hists = []
    for ch in range(3):
        h1, _ = np.histogram(rgb[:, :, ch], bins=12, range=(0.0, 1.0), density=True)
        h2, _ = np.histogram(hsv[:, :, ch], bins=12, range=(0.0, 1.0), density=True)
        h3, _ = np.histogram(c_hsv[:, :, ch], bins=12, range=(0.0, 1.0), density=True)
        hists.extend([h1, h2, h3])
    spatial = []
    for r0 in (0, 42, 84):
        for c0 in (0, 42, 84):
            spatial.extend(np.mean(rgb[r0 : r0 + 42, c0 : c0 + 42, :], axis=(0, 1)).tolist())
            spatial.extend(np.mean(hsv[r0 : r0 + 42, c0 : c0 + 42, :], axis=(0, 1)).tolist())
    c_stats = np.std(c_rgb, axis=(0, 1)).tolist() + np.std(c_hsv, axis=(0, 1)).tolist()
    gray = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    gx = np.diff(gray, axis=1, prepend=gray[:, :1])
    gy = np.diff(gray, axis=0, prepend=gray[:1, :])
    gmag = np.sqrt(gx ** 2 + gy ** 2)
    e_hist, _ = np.histogram(np.arctan2(gy, gx), bins=8, range=(-math.pi, math.pi), weights=gmag, density=True)
    return np.concatenate(hists + [spatial, c_stats, e_hist, [float(np.mean(gmag)), float(np.std(gmag))]]).astype(np.float32)


def softmax(logits: np.ndarray) -> np.ndarray:
    ex = np.exp(logits - float(np.max(logits)))
    return ex / (float(np.sum(ex)) + 1e-8)


def cosine_min_dist(x: np.ndarray, centroids: np.ndarray) -> float:
    xn = x / (np.linalg.norm(x) + 1e-8)
    cn = centroids / (np.linalg.norm(centroids, axis=1, keepdims=True) + 1e-8)
    return float(1.0 - np.max(cn @ xn))


def eco_plausibility(lat: Optional[float], lon: Optional[float], alt_m: Optional[float]) -> np.ndarray:
    if lat is None or lon is None:
        return np.ones(len(KNOWN_SPECIES), dtype=np.float32)
    vec = np.array([lat, lon, (alt_m if alt_m is not None else 800.0) / 1000.0], dtype=np.float32)
    scores = np.zeros(len(KNOWN_SPECIES), dtype=np.float32)
    for c, sp in enumerate(KNOWN_SPECIES):
        mu = np.array(ECO_PROFILES[sp]["mu"], dtype=np.float32)
        sd = np.array(ECO_PROFILES[sp]["sd"], dtype=np.float32)
        scores[c] = math.exp(-0.5 * float(np.mean(((vec - mu) / sd) ** 2)))
    return scores


def generate_explanation(payload: dict) -> dict:
    api_key = os.environ.get("GEMINI_API_KEY")
    if api_key:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={api_key}"
        body = json.dumps({
            "contents": [{"parts": [{"text": "You are CanopyLens, a Western Ghats bioacoustics AI. Write a concise 2-3 sentence scientific explanation strictly grounded in this JSON: " + json.dumps(payload)}]}],
            "generationConfig": {"temperature": 0.3, "maxOutputTokens": 220},
        }).encode("utf-8")
        try:
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=10) as resp:
                txt = json.loads(resp.read().decode("utf-8"))["candidates"][0]["content"]["parts"][0]["text"].strip()
            return {"source": "Gemini Ecological LLM", "summary": txt}
        except Exception:
            pass

    verdict = payload["verdict"]
    top_sp = payload.get("pred_multimodal") or payload.get("pred_audio") or payload.get("pred_vision") or "Unknown"
    common, group, hab = SPECIES_NOTES.get(top_sp, (top_sp, "Wildlife", "Western Ghats ecosystem."))
    conf = payload.get("conf_multimodal", 0.0)
    nov = payload.get("novelty_multimodal", 0.0)
    eco = payload.get("eco_plausibility", 1.0)
    alt = payload.get("altitude_m")
    loc = payload.get("locality") or "provided coordinates"

    if verdict == "NOISE":
        txt = f"Classified as environmental noise (noise prob {payload.get('noise_prob',0)*100:.0f}%), indicating non-biological background interference."
    elif verdict == "POSSIBLY_NEW":
        txt = f"Flagged as POSSIBLY NEW / UNFAMILIAR (novelty {nov:.2f}, closest reference: {top_sp} / {common} at {conf*100:.0f}% confidence). Embedding sits far from all 10 known bird and amphibian centroids."
    elif verdict == "KNOWN":
        txt = f"Identified as known {group.lower()} {top_sp} ({common}) with {conf*100:.0f}% confidence and low novelty ({nov:.2f}). Habitat: {hab}"
    else:
        txt = f"Marked UNCERTAIN (candidate {top_sp} / {common} at {conf*100:.0f}% confidence, novelty {nov:.2f}). Recommended for manual review."
    if payload.get("modality_conflict") and payload.get("pred_audio") and payload.get("pred_vision"):
        txt += f" Modality conflict resolved (audio: {payload['pred_audio']} vs vision: {payload['pred_vision']})."
    if alt is not None:
        txt += f" At {int(round(float(alt)))} m ({loc}), ecological plausibility is {eco*100:.0f}%."
    return {"source": "CanopyLens Ecological Reasoning Engine", "summary": txt}


app = FastAPI(title="CanopyLens API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/api/health")
def health():
    return {"status": "ok", "known_species": len(KNOWN_SPECIES), "predictions_loaded": len(PREDICTIONS), "runtime": "vercel"}


@app.get("/api/report")
def report():
    return EVAL_REPORT


@app.get("/api/timeline/{xc_id}")
def timeline(xc_id: str):
    rec = PRED_BY_ID.get(str(xc_id))
    if not rec:
        raise HTTPException(status_code=404, detail="Unknown xc_id")
    # Build deterministic window summary from stored clip probabilities on serverless
    probs = sorted(rec["probs_multimodal"].items(), key=lambda kv: kv[1], reverse=True)
    top1, p1 = probs[0]
    top2, p2 = probs[1]
    overlap = (p2 >= 0.20 and (p1 - p2) <= 0.35)
    dur = min(15, max(5, int(float(rec.get("length_seconds") or 10))))
    segs = []
    t = 0.0
    while t + 2.5 <= dur + 0.5 and len(segs) < 8:
        is_n = rec["noise_prob"] >= 0.55
        segs.append({
            "start_s": round(t, 2), "end_s": round(t + 2.5, 2),
            "is_noise": is_n, "overlap": overlap,
            "top1": top1, "conf1": round(p1, 3), "top2": top2, "conf2": round(p2, 3),
            "noise_prob": rec["noise_prob"],
            "label": "Environmental Noise" if is_n else (f"{top1} + {top2}" if overlap else top1),
        })
        t += 1.25
    return {
        "xc_id": xc_id,
        "timeline": {
            "n_windows": len(segs),
            "unique_species_detected": [top1, top2] if overlap else [top1],
            "has_overlapping_signals": overlap,
            "noise_windows": sum(1 for s in segs if s["is_noise"]),
            "segments": segs,
        },
    }


@app.post("/api/explain")
def explain(xc_id: Optional[str] = Form(None)):
    rec = PRED_BY_ID.get(str(xc_id or ""))
    if not rec:
        raise HTTPException(status_code=404, detail="Unknown xc_id")
    return {"xc_id": xc_id, "explanation": generate_explanation(rec)}


@app.post("/api/predict")
async def predict(
    audio: Optional[UploadFile] = File(None),
    image: Optional[UploadFile] = File(None),
    latitude: Optional[float] = Form(None),
    longitude: Optional[float] = Form(None),
    altitude_m: Optional[float] = Form(None),
    t_novel_high: float = Form(ARTIFACTS["thresholds"]["novel_high"]),
    t_conf: float = Form(ARTIFACTS["thresholds"]["confidence"]),
):
    if audio is None and image is None:
        raise HTTPException(status_code=400, detail="Upload a WAV audio file or a camera-trap image.")

    p_aud, p_noise, aud_dist, spec_u8 = None, 0.0, None, None
    if audio is not None:
        raw = await audio.read()
        try:
            samples, sr = decode_wav_bytes(raw)
        except Exception:
            raise HTTPException(status_code=400, detail="Cloud serverless supports uncompressed .wav audio (or upload a camera-trap image).")
        feat_a, spec_u8 = extract_audio_features_np(samples, sr)
        xa_s = (feat_a - AUD_MEAN) / (AUD_SCALE + 1e-8)
        p_noise = float(1.0 / (1.0 + math.exp(-float(np.dot(NOISE_W, xa_s) + NOISE_B))))
        p_aud = softmax(AUD_W @ xa_s + AUD_B)
        aud_dist = cosine_min_dist(xa_s, AUD_CENTROIDS)

    p_vis, vis_dist = None, None
    if image is not None:
        feat_i = extract_image_features_bytes(await image.read())
        xi_s = (feat_i - IMG_MEAN) / (IMG_SCALE + 1e-8)
        p_vis = softmax(IMG_W @ xi_s + IMG_B)
        vis_dist = cosine_min_dist(xi_s, IMG_CENTROIDS)

    eco_vec = eco_plausibility(latitude, longitude, altitude_m)
    if p_aud is not None and p_vis is not None:
        p_mm = (0.78 * float(np.max(p_aud)) * p_aud + 0.22 * float(np.max(p_vis)) * p_vis) * (0.70 + 0.30 * eco_vec)
        p_mm = p_mm / (float(np.sum(p_mm)) + 1e-8)
        raw_nov = 0.45 * aud_dist + 0.15 * vis_dist + 0.40 * (1.0 - float(np.max(p_mm)))
        mode = "multimodal"
    elif p_aud is not None:
        p_mm = (p_aud * (0.75 + 0.25 * eco_vec))
        p_mm = p_mm / (float(np.sum(p_mm)) + 1e-8)
        raw_nov = 0.55 * aud_dist + 0.45 * (1.0 - float(np.max(p_mm)))
        mode = "audio_only"
    else:
        p_mm = (p_vis * (0.75 + 0.25 * eco_vec))
        p_mm = p_mm / (float(np.sum(p_mm)) + 1e-8)
        raw_nov = 0.55 * vis_dist + 0.45 * (1.0 - float(np.max(p_mm)))
        mode = "vision_only"

    nov_norm = float(np.clip((raw_nov - NOV_LO) / max(1e-6, NOV_HI - NOV_LO), 0.0, 1.0))
    mm_top = int(np.argmax(p_mm))
    mm_conf = float(p_mm[mm_top])
    t_noise = float(ARTIFACTS["thresholds"]["noise"])
    verdict = "NOISE" if (p_aud is not None and p_noise >= t_noise) else ("POSSIBLY_NEW" if nov_norm >= t_novel_high else ("KNOWN" if mm_conf >= t_conf else "UNCERTAIN"))
    aud_top = int(np.argmax(p_aud)) if p_aud is not None else None
    vis_top = int(np.argmax(p_vis)) if p_vis is not None else None

    result = {
        "mode": mode,
        "verdict": verdict,
        "pred_audio": KNOWN_SPECIES[aud_top] if aud_top is not None else None,
        "conf_audio": round(float(p_aud[aud_top]), 4) if aud_top is not None else None,
        "pred_vision": KNOWN_SPECIES[vis_top] if vis_top is not None else None,
        "conf_vision": round(float(p_vis[vis_top]), 4) if vis_top is not None else None,
        "pred_multimodal": KNOWN_SPECIES[mm_top],
        "pred_common": SPECIES_NOTES.get(KNOWN_SPECIES[mm_top], (KNOWN_SPECIES[mm_top], "", ""))[0],
        "conf_multimodal": round(mm_conf, 4),
        "noise_prob": round(p_noise, 4),
        "novelty_multimodal": round(nov_norm, 4),
        "eco_plausibility": round(float(eco_vec[mm_top]), 4),
        "altitude_m": altitude_m,
        "modality_conflict": (aud_top is not None and vis_top is not None and aud_top != vis_top),
        "probs": {KNOWN_SPECIES[c]: round(float(p_mm[c]), 4) for c in range(len(KNOWN_SPECIES))},
        "spectrogram": spec_u8,
    }
    result["explanation"] = generate_explanation(result)
    return result
