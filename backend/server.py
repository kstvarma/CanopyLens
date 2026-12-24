#!/usr/bin/env python3
"""CanopyLens v3 Backend:
- Pretrained ResNet50 (PyTorch) + Calibrated Audio RBF-SVM + Entropy-Gated Multimodal Fusion
- Live Camera + Microphone Detection (POST /api/predict)
- Multi-Animal Patch Detection (left/right/center + full-frame ResNet50 scan)
- Video-with-Audio Temporal Multimodal Fusion (POST /api/predict-video)
- Forest Soundscape Simulator & Acoustic Stress-Test Lab (POST /api/stress-test)
- Grounded Ecological Reasoning Engine (+ Gemini 2.0 Flash if GEMINI_API_KEY is set)
"""

from __future__ import annotations

import base64
import csv
import io
import json
import math
import os
import sys
import tempfile
import urllib.request
import wave
from pathlib import Path
from typing import List, Optional

import joblib
import numpy as np
import torch
import torch.nn as nn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageFilter
from torchvision import models, transforms

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from train_eval import (  # noqa: E402
    cosine_min_distance,
    decode_audio_to_mono_16k,
    extract_audio_features,
)

# Load v2 calibrated models
V2 = joblib.load(ROOT / "data/processed/v2_models.joblib")
KNOWN_CLASSES: list[str] = V2["known_classes"]
AUD_SCALER = V2["aud_scaler"]
NOISE_CLF = V2["noise_clf"]
AUD_CLF = V2["aud_clf"]
AUD_CENTROIDS = V2["aud_centroids"]
IMG_SCALER = V2["img_scaler"]
IMG_CLF = V2["img_clf"]
IMG_CENTROIDS = V2["img_centroids"]
ECO_PROFILES = V2["eco_profiles"]
THRESHOLDS = V2["thresholds"]
NOV_LO = float(V2["novelty_norm"]["lo"])
NOV_HI = float(V2["novelty_norm"]["hi"])

EVAL_REPORT = json.loads((ROOT / "data/processed/eval_report_v2.json").read_text(encoding="utf-8"))
AUDIO_ROWS = list(csv.DictReader((ROOT / "data/raw/audio_metadata.csv").open(encoding="utf-8")))
AUDIO_BY_ID = {r["xc_id"]: r for r in AUDIO_ROWS}
NOISE_ROWS = list(csv.DictReader((ROOT / "data/raw/noise_metadata.csv").open(encoding="utf-8")))
NOISE_BY_CAT = {}
for nr in NOISE_ROWS:
    NOISE_BY_CAT.setdefault(nr["category"].lower(), []).append(ROOT / nr["file_path"])

# Lazy-loaded ResNet50 backbone
_RESNET = None
_DEVICE = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
_IMG_TF = transforms.Compose([
    transforms.Resize(256),
    transforms.CenterCrop(224),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])


def get_resnet():
    global _RESNET
    if _RESNET is None:
        m = models.resnet50(weights=models.ResNet50_Weights.DEFAULT)
        m.fc = nn.Identity()
        m.eval().to(_DEVICE)
        _RESNET = m
    return _RESNET


def embed_pil_images(imgs: list[Image.Image]) -> np.ndarray:
    model = get_resnet()
    xs = torch.stack([_IMG_TF(im.convert("RGB")) for im in imgs]).to(_DEVICE)
    with torch.no_grad():
        emb = model(xs).cpu().numpy().astype(np.float32)
    return emb / (np.linalg.norm(emb, axis=1, keepdims=True) + 1e-8)


def entropy_norm(probs: np.ndarray) -> float:
    k = len(probs)
    h = float(-np.sum(probs * np.log(probs + 1e-10)))
    return h / math.log(k)


def eco_plausibility(lat: Optional[float], lon: Optional[float], alt_m: Optional[float]) -> np.ndarray:
    if lat is None or lon is None:
        return np.ones(len(KNOWN_CLASSES), dtype=np.float32)
    vec = np.array([lat, lon, (alt_m if alt_m is not None else 800.0) / 1000.0], dtype=np.float32)
    sc = np.zeros(len(KNOWN_CLASSES), dtype=np.float32)
    for idx, c in enumerate(KNOWN_CLASSES):
        mu, sd = np.array(ECO_PROFILES[c]["mu"], dtype=np.float32), np.array(ECO_PROFILES[c]["sd"], dtype=np.float32)
        sc[idx] = math.exp(-0.5 * float(np.mean(((vec - mu) / sd) ** 2)))
    return sc


def load_env_key(name: str) -> Optional[str]:
    val = os.environ.get(name)
    if val:
        return val
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if "=" in line and not line.startswith("#"):
                k, v = line.split("=", 1)
                if k.strip() == name:
                    return v.strip().strip('"').strip("'")
    return None


def generate_ecological_explanation(payload: dict) -> dict:
    api_key = load_env_key("GEMINI_API_KEY")
    if api_key:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={api_key}"
        body = json.dumps({
            "contents": [{"parts": [{"text": "You are CanopyLens, an Indian biodiversity AI. Write a concise 2-3 sentence scientific explanation strictly grounded in this JSON: " + json.dumps(payload)}]}],
            "generationConfig": {"temperature": 0.3, "maxOutputTokens": 220},
        }).encode("utf-8")
        try:
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=10) as resp:
                txt = json.loads(resp.read().decode("utf-8"))["candidates"][0]["content"]["parts"][0]["text"].strip()
            return {"source": "Gemini 2.0 Flash Ecological LLM", "summary": txt}
        except Exception:
            pass

    verdict = payload["verdict"]
    top = payload.get("pred_multimodal") or payload.get("pred_audio") or payload.get("pred_vision") or "Unknown"
    conf = payload.get("conf_multimodal", 0.0)
    nov = payload.get("novelty_multimodal", 0.0)
    pn = payload.get("noise_prob", 0.0)
    eco = payload.get("eco_plausibility", 1.0)
    alt = payload.get("altitude_m")

    if verdict == "NOISE":
        txt = f"Classified as environmental noise (noise probability {pn*100:.0f}%), indicating non-biological background interference (rain, wind, or machinery)."
    elif verdict == "POSSIBLY_NEW":
        txt = f"Flagged as POSSIBLY NEW / UNFAMILIAR (novelty {nov:.2f}, closest known class: {top} at {conf*100:.0f}%). The multimodal ResNet50 + acoustic embedding sits far from all 7 known Indian wildlife centroids."
    elif verdict == "KNOWN":
        txt = f"Identified as known Indian wildlife {top} with {conf*100:.0f}% calibrated multimodal confidence and low novelty ({nov:.2f})."
    else:
        txt = f"Marked UNCERTAIN (top candidate {top} at {conf*100:.0f}% confidence, novelty {nov:.2f}). Signal evidence is ambiguous and queued for biologist verification."

    if payload.get("modality_conflict") and payload.get("pred_audio") and payload.get("pred_vision"):
        txt += f" Modality conflict resolved via entropy-gated fusion: audio favored {payload['pred_audio']} ({payload.get('conf_audio',0)*100:.0f}%) while ResNet50 vision favored {payload['pred_vision']} ({payload.get('conf_vision',0)*100:.0f}%)."
    if alt is not None:
        txt += f" At {int(round(float(alt)))} m elevation in India, ecological plausibility is {eco*100:.0f}%."
    return {"source": "CanopyLens Ecological Reasoning Engine (ResNet50 + SVM)", "summary": txt}


def analyze_overlapping_windows(samples: np.ndarray, sr: int = 16000) -> dict:
    win_len, hop_len = int(2.5 * sr), int(1.25 * sr)
    if len(samples) < win_len:
        samples = np.pad(samples, (0, win_len - len(samples)))
    segments, detected_species = [], set()
    noise_windows = 0
    for start in range(0, max(1, len(samples) - win_len + 1), hop_len):
        chunk = samples[start : start + win_len]
        feat, _ = extract_audio_features(chunk, sr=sr)
        xa_s = AUD_SCALER.transform(feat[None, :])
        pn = float(NOISE_CLF.predict_proba(xa_s)[0, 1])
        probs = AUD_CLF.predict_proba(xa_s)[0]
        order = np.argsort(probs)[::-1]
        t1, t2 = int(order[0]), int(order[1])
        p1, p2 = float(probs[t1]), float(probs[t2])
        is_n = pn >= 0.55
        if is_n:
            noise_windows += 1
            lbl, overlap = "Environmental Noise", False
        else:
            detected_species.add(KNOWN_CLASSES[t1])
            overlap = (p2 >= 0.20 and (p1 - p2) <= 0.30)
            if overlap:
                detected_species.add(KNOWN_CLASSES[t2])
                lbl = f"{KNOWN_CLASSES[t1]} + {KNOWN_CLASSES[t2]}"
            else:
                lbl = KNOWN_CLASSES[t1]
        segments.append({
            "start_s": round(start / sr, 2), "end_s": round((start + win_len) / sr, 2),
            "is_noise": is_n, "overlap": overlap,
            "top1": KNOWN_CLASSES[t1], "conf1": round(p1, 3),
            "top2": KNOWN_CLASSES[t2], "conf2": round(p2, 3),
            "noise_prob": round(pn, 3), "label": lbl,
        })
    return {
        "n_windows": len(segments),
        "unique_species_detected": sorted(detected_species),
        "has_overlapping_signals": any(s["overlap"] for s in segments) or len(detected_species) >= 2,
        "noise_windows": noise_windows,
        "segments": segments,
    }


def detect_multi_animal_patches(img: Image.Image) -> list[dict]:
    """Scan full frame + left/right crops with ResNet50 to detect multiple animals in one camera-trap frame."""
    w, h = img.size
    crops = [
        ("Full Frame", img),
        ("Left Region", img.crop((0, 0, int(w * 0.6), h))),
        ("Right Region", img.crop((int(w * 0.4), 0, w, h))),
    ]
    embs = embed_pil_images([c[1] for c in crops])
    probs = IMG_CLF.predict_proba(IMG_SCALER.transform(embs))
    detections = []
    for (region, _), pr in zip(crops, probs):
        idx = int(np.argmax(pr))
        detections.append({"region": region, "species": KNOWN_CLASSES[idx], "confidence": round(float(pr[idx]), 3)})
    return detections


def run_multimodal_core(
    samples: Optional[np.ndarray],
    pil_img: Optional[Image.Image],
    lat: Optional[float],
    lon: Optional[float],
    alt_m: Optional[float],
    t_novel_high: float,
    t_conf: float,
) -> dict:
    p_aud, p_noise, aud_dist, spec_u8, timeline = None, 0.0, None, None, None
    if samples is not None:
        feat_a, spec_u8 = extract_audio_features(samples)
        xa_s = AUD_SCALER.transform(feat_a[None, :])
        p_noise = float(NOISE_CLF.predict_proba(xa_s)[0, 1])
        p_aud = AUD_CLF.predict_proba(xa_s)[0]
        aud_dist = float(cosine_min_distance(xa_s, AUD_CENTROIDS)[0])
        timeline = analyze_overlapping_windows(samples)

    p_vis, vis_dist, multi_animal = None, None, []
    if pil_img is not None:
        emb_i = embed_pil_images([pil_img])
        p_vis = IMG_CLF.predict_proba(IMG_SCALER.transform(emb_i))[0]
        vis_dist = float(cosine_min_distance(emb_i, IMG_CENTROIDS)[0])
        multi_animal = detect_multi_animal_patches(pil_img)

    eco_vec = eco_plausibility(lat, lon, alt_m)
    if p_aud is not None and p_vis is not None:
        wa = 1.0 - entropy_norm(p_aud)
        wv = 1.0 - entropy_norm(p_vis)
        p_mm = (0.55 * wa * p_aud + 0.45 * wv * p_vis) * (0.85 + 0.15 * eco_vec)
        p_mm = p_mm / (float(np.sum(p_mm)) + 1e-8)
        raw_nov = 0.35 * aud_dist + 0.35 * vis_dist + 0.30 * (1.0 - float(np.max(p_mm)))
        mode = "multimodal"
    elif p_aud is not None:
        p_mm = p_aud * (0.85 + 0.15 * eco_vec)
        p_mm = p_mm / (float(np.sum(p_mm)) + 1e-8)
        raw_nov = 0.50 * aud_dist + 0.50 * (1.0 - float(np.max(p_mm)))
        mode = "audio_only"
    else:
        p_mm = p_vis * (0.85 + 0.15 * eco_vec)
        p_mm = p_mm / (float(np.sum(p_mm)) + 1e-8)
        raw_nov = 0.50 * vis_dist + 0.50 * (1.0 - float(np.max(p_mm)))
        mode = "vision_only"

    nov_norm = float(np.clip((raw_nov - NOV_LO) / max(1e-6, NOV_HI - NOV_LO), 0.0, 1.0))
    mm_top = int(np.argmax(p_mm))
    mm_conf = float(p_mm[mm_top])
    t_noise = float(THRESHOLDS["noise"])

    if p_aud is not None and p_noise >= t_noise and (p_vis is None or float(np.max(p_vis)) < 0.65):
        verdict = "NOISE"
    elif nov_norm >= t_novel_high:
        verdict = "POSSIBLY_NEW"
    elif mm_conf >= t_conf:
        verdict = "KNOWN"
    else:
        verdict = "UNCERTAIN"

    aud_top = int(np.argmax(p_aud)) if p_aud is not None else None
    vis_top = int(np.argmax(p_vis)) if p_vis is not None else None
    res = {
        "mode": mode,
        "verdict": verdict,
        "pred_audio": KNOWN_CLASSES[aud_top] if aud_top is not None else None,
        "conf_audio": round(float(p_aud[aud_top]), 4) if aud_top is not None else None,
        "pred_vision": KNOWN_CLASSES[vis_top] if vis_top is not None else None,
        "conf_vision": round(float(p_vis[vis_top]), 4) if vis_top is not None else None,
        "pred_multimodal": KNOWN_CLASSES[mm_top],
        "conf_multimodal": round(mm_conf, 4),
        "noise_prob": round(p_noise, 4),
        "novelty_multimodal": round(nov_norm, 4),
        "eco_plausibility": round(float(eco_vec[mm_top]), 4),
        "altitude_m": alt_m,
        "modality_conflict": (aud_top is not None and vis_top is not None and aud_top != vis_top),
        "multi_animal_regions": multi_animal,
        "probs": {KNOWN_CLASSES[c]: round(float(p_mm[c]), 4) for c in range(len(KNOWN_CLASSES))},
        "spectrogram": spec_u8,
        "timeline": timeline,
    }
    res["explanation"] = generate_ecological_explanation(res)
    return res


def samples_to_wav_b64(samples: np.ndarray, sr: int = 16000) -> str:
    clipped = np.clip(samples, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    return "data:audio/wav;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


app = FastAPI(title="CanopyLens v3 Multimodal Biodiversity API", version="3.5")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "backbone_vision": "ResNet50 (ImageNet-1K pretrained, calibrated)",
        "backbone_audio": "Calibrated RBF-SVM (136-dim mel/spectral)",
        "known_classes": KNOWN_CLASSES,
        "llm_mode": "gemini" if load_env_key("GEMINI_API_KEY") else "grounded_ecological_engine",
    }


@app.get("/api/report")
def get_report() -> dict:
    return EVAL_REPORT


@app.get("/api/timeline/{xc_id}")
def get_timeline(xc_id: str) -> dict:
    rec = AUDIO_BY_ID.get(str(xc_id))
    if not rec:
        raise HTTPException(status_code=404, detail=f"Unknown xc_id: {xc_id}")
    samples = decode_audio_to_mono_16k(ROOT / rec["file_path"], max_seconds=15.0)
    return {"xc_id": xc_id, "timeline": analyze_overlapping_windows(samples)}


@app.post("/api/explain")
def explain_existing(xc_id: Optional[str] = Form(None)) -> dict:
    rec = next((c for c in EVAL_REPORT["clips"] if c["id"] == str(xc_id)), None)
    if not rec:
        raw = AUDIO_BY_ID.get(str(xc_id or ""))
        if not raw:
            raise HTTPException(status_code=404, detail="Unknown xc_id")
        return {"xc_id": xc_id, "explanation": {"source": "CanopyLens Ecological Engine", "summary": f"Recording XC{xc_id} of {raw['species']} from {raw['locality']} ({raw['altitude_m']} m, India)."}}
    payload = {
        "verdict": rec["v"], "pred_multimodal": rec["pm"], "conf_multimodal": rec["cm"],
        "pred_audio": rec["pa"], "conf_audio": rec["ca"], "pred_vision": rec["pv"], "conf_vision": rec["cv"],
        "novelty_multimodal": rec["nov"], "noise_prob": rec["np"], "eco_plausibility": rec["eco"],
        "altitude_m": rec["alt"], "modality_conflict": rec["cf"],
    }
    return {"xc_id": xc_id, "explanation": generate_ecological_explanation(payload)}


@app.post("/api/predict")
async def predict_multimodal(
    audio: Optional[UploadFile] = File(None),
    image: Optional[UploadFile] = File(None),
    latitude: Optional[float] = Form(None),
    longitude: Optional[float] = Form(None),
    altitude_m: Optional[float] = Form(None),
    t_novel_high: float = Form(THRESHOLDS["novel_high"]),
    t_conf: float = Form(THRESHOLDS["confidence"]),
) -> dict:
    if audio is None and image is None:
        raise HTTPException(status_code=400, detail="Provide an audio clip, camera snapshot, or both.")
    samples = None
    if audio is not None:
        suffix = Path(audio.filename or "clip.wav").suffix or ".wav"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(await audio.read())
            tmp_path = Path(tmp.name)
        try:
            samples = decode_audio_to_mono_16k(tmp_path)
        finally:
            tmp_path.unlink(missing_ok=True)
    pil_img = Image.open(io.BytesIO(await image.read())).convert("RGB") if image is not None else None
    return run_multimodal_core(samples, pil_img, latitude, longitude, altitude_m, t_novel_high, t_conf)


@app.post("/api/predict-video")
async def predict_video_multimodal(
    audio: Optional[UploadFile] = File(None),
    frames: List[UploadFile] = File(default=[]),
    timestamps: str = Form("[]"),
    latitude: Optional[float] = Form(11.41),
    longitude: Optional[float] = Form(76.70),
    altitude_m: Optional[float] = Form(1500.0),
) -> dict:
    """Temporal multimodal fusion across video keyframes + synchronized audio track."""
    ts_list = json.loads(timestamps) if timestamps else []
    samples = None
    if audio is not None:
        suffix = Path(audio.filename or "vid.mp4").suffix or ".mp4"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(await audio.read())
            tmp_path = Path(tmp.name)
        try:
            samples = decode_audio_to_mono_16k(tmp_path, max_seconds=15.0)
        finally:
            tmp_path.unlink(missing_ok=True)

    pil_frames = [Image.open(io.BytesIO(await f.read())).convert("RGB") for f in frames[:6]]
    if not pil_frames and samples is None:
        raise HTTPException(status_code=400, detail="Provide video keyframes and/or audio track.")

    # Run per-keyframe temporal fusion
    timeline_fused = []
    sr = 16000
    for idx, img in enumerate(pil_frames):
        t_sec = float(ts_list[idx]) if idx < len(ts_list) else float(idx * 2.5)
        chunk = None
        if samples is not None:
            s0 = int(t_sec * sr)
            chunk = samples[s0 : s0 + int(2.5 * sr)]
            if len(chunk) < 4000:
                chunk = samples[: int(2.5 * sr)]
        r = run_multimodal_core(chunk, img, latitude, longitude, altitude_m, THRESHOLDS["novel_high"], THRESHOLDS["confidence"])
        timeline_fused.append({
            "time_s": round(t_sec, 1),
            "verdict": r["verdict"],
            "pred_audio": r["pred_audio"],
            "pred_vision": r["pred_vision"],
            "pred_multimodal": r["pred_multimodal"],
            "conf_multimodal": r["conf_multimodal"],
            "novelty": r["novelty_multimodal"],
            "conflict": r["modality_conflict"],
        })

    # Overall video summary using full audio + middle keyframe
    mid_img = pil_frames[len(pil_frames) // 2] if pil_frames else None
    overall = run_multimodal_core(samples, mid_img, latitude, longitude, altitude_m, THRESHOLDS["novel_high"], THRESHOLDS["confidence"])
    overall["video_timeline"] = timeline_fused
    return overall


@app.post("/api/stress-test")
def soundscape_stress_test(
    xc_id_1: str = Form(...),
    xc_id_2: Optional[str] = Form(""),
    rain: float = Form(0.0),
    chainsaw: float = Form(0.0),
    wind: float = Form(0.0),
    blur: float = Form(0.0),
    use_camera_rescue: bool = Form(True),
) -> dict:
    """Out-of-the-Box Feature: Forest Soundscape Simulator & Acoustic/Visual Stress-Test Lab."""
    r1 = AUDIO_BY_ID.get(str(xc_id_1))
    if not r1:
        raise HTTPException(status_code=404, detail=f"Unknown xc_id_1: {xc_id_1}")

    sr = 16000
    dur = sr * 6  # 6-second interactive soundscape
    def load_fixed(path: Path) -> np.ndarray:
        x = decode_audio_to_mono_16k(path, max_seconds=6.0)
        if len(x) < dur:
            x = np.tile(x, int(math.ceil(dur / max(1, len(x)))))[:dur]
        x = x[:dur]
        rms = float(np.sqrt(np.mean(x ** 2)) + 1e-8)
        return (x / rms) * 0.25

    mix = load_fixed(ROOT / r1["file_path"])
    sp2_name = None
    if xc_id_2 and xc_id_2 in AUDIO_BY_ID:
        r2 = AUDIO_BY_ID[xc_id_2]
        mix = mix + 0.85 * load_fixed(ROOT / r2["file_path"])
        sp2_name = r2["species"]

    for level, cat in [(rain, "rain"), (chainsaw, "chainsaw"), (wind, "wind")]:
        if level > 0.01 and NOISE_BY_CAT.get(cat):
            mix = mix + float(level) * 1.4 * load_fixed(NOISE_BY_CAT[cat][0])

    # Normalize mixed audio
    peak = float(np.max(np.abs(mix)) + 1e-8)
    mix = (mix / max(1.0, peak)) * 0.9

    # Load & optionally degrade species camera-trap image
    img_path = ROOT / "data/raw/images" / f"{r1['species'].replace(' ', '_')}.jpg"
    if not img_path.exists():
        img_path = ROOT / "data/raw/images" / "Hoplobatrachus_tigerinus.jpg"
    pil_img = Image.open(img_path).convert("RGB").resize((256, 256))
    if blur > 0.05:
        pil_img = pil_img.filter(ImageFilter.GaussianBlur(radius=blur * 5.0))
        arr = np.asarray(pil_img, dtype=np.uint8).copy()
        occ = int(256 * min(0.5, blur * 0.45))
        if occ > 8:
            arr[0:occ, 0:occ, :] = 15
        pil_img = Image.fromarray(arr)

    img_buf = io.BytesIO()
    pil_img.save(img_buf, format="JPEG", quality=82)
    img_b64 = "data:image/jpeg;base64," + base64.b64encode(img_buf.getvalue()).decode("ascii")

    lat, lon, alt = float(r1["latitude"]), float(r1["longitude"]), float(r1["altitude_m"])
    aud_only = run_multimodal_core(mix, None, lat, lon, alt, THRESHOLDS["novel_high"], THRESHOLDS["confidence"])
    mm_res = run_multimodal_core(mix, pil_img if use_camera_rescue else None, lat, lon, alt, THRESHOLDS["novel_high"], THRESHOLDS["confidence"])

    return {
        "true_species_1": r1["species"],
        "true_species_2": sp2_name,
        "mixed_audio_b64": samples_to_wav_b64(mix, sr),
        "degraded_image_b64": img_b64,
        "audio_only": {
            "verdict": aud_only["verdict"],
            "pred": aud_only["pred_multimodal"],
            "conf": aud_only["conf_multimodal"],
            "noise_prob": aud_only["noise_prob"],
            "novelty": aud_only["novelty_multimodal"],
        },
        "multimodal": mm_res,
    }


@app.get("/")
def index():
    return FileResponse(ROOT / "CanopyLens.html")


app.mount("/", StaticFiles(directory=str(ROOT)), name="static")
