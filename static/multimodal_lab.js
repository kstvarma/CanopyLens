/* CanopyLens v3 Interactive Labs:
   1. Live Camera + Microphone Detection HUD (inside #test)
   2. Video-with-Audio Temporal Multimodal Analyzer (#video-lab)
   3. Out-of-the-Box Feature: Forest Soundscape Simulator & Acoustic Stress-Test Lab (#soundscape-lab)
*/
(function () {
  function drawSpec(canvas, grid) {
    if (!canvas || !grid || !grid.length) return;
    const rows = grid.length, cols = grid[0].length;
    canvas.width = cols * 4; canvas.height = rows * 3;
    const ctx = canvas.getContext("2d");
    const cw = canvas.width / cols, ch = canvas.height / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = grid[rows - 1 - r][c] / 255;
        ctx.fillStyle = `rgb(${Math.round(18 + 235 * Math.pow(v, 1.45))},${Math.round(32 + 205 * Math.sin(v * Math.PI * 0.85))},${Math.round(78 + 135 * (1 - v) * Math.sin(v * Math.PI))})`;
        ctx.fillRect(c * cw, r * ch, Math.ceil(cw), Math.ceil(ch));
      }
    }
  }

  async function initLabs() {
    const nav = document.querySelector("nav");
    const main = document.querySelector("main");
    if (!nav || !main) return;

    // Add nav tabs for Video Lab & Forest Soundscape Simulator
    if (!nav.querySelector('a[href="#video-lab"]')) {
      nav.insertAdjacentHTML("beforeend", '<a href="#video-lab">Video + Audio</a><a href="#soundscape-lab">Soundscape Lab</a>');
    }
    if (!document.getElementById("video-lab")) {
      main.insertAdjacentHTML("beforeend", '<section id="video-lab"></section><section id="soundscape-lab"></section>');
    }

    // Load v2 test clips for Soundscape Simulator dropdowns
    let testClips = [];
    try {
      const r = await fetch("data/processed/eval_report_v2.json");
      if (r.ok) {
        const d = await r.json();
        testClips = d.clips || [];
      }
    } catch (_) {}

    // =========================================================================
    // 1. LIVE CAMERA + MICROPHONE DETECTION HUD (Injected into #test)
    // =========================================================================
    const testSec = document.getElementById("test");
    if (testSec && !document.getElementById("p3-live-cam-box")) {
      const camBox = document.createElement("div");
      camBox.id = "p3-live-cam-box";
      camBox.className = "box";
      camBox.style.cssText = "margin-bottom:16px;padding:16px;border:1px solid rgba(124,217,56,0.35)";
      camBox.innerHTML = `
        <h3 style="margin-top:0">Live Camera-Trap &amp; Microphone Detection (ResNet50 + Audio SVM)</h3>
        <p style="font-size:.88em;margin:4px 0 12px">Start your webcam &amp; mic to detect wildlife live (hold up a species photo or play a call — even a held-out unknown like <i>Ficedula nigrorufa</i>!).</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
          <button type="button" id="cam-start" class="cta">Start Live Camera + Mic</button>
          <button type="button" id="cam-snap" disabled>Capture Snapshot &amp; Detect (ResNet50)</button>
          <button type="button" id="cam-av" disabled>Capture Frame + 3s Audio &amp; Detect</button>
          <button type="button" id="cam-stop" disabled>Stop Camera</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;align-items:start">
          <div style="position:relative;border-radius:12px;overflow:hidden;background:#060e0a;border:1px solid var(--line);min-height:220px">
            <video id="cam-vid" autoplay playsinline muted style="width:100%;display:block;max-height:290px;object-fit:cover"></video>
            <div id="cam-hud" style="position:absolute;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;pointer-events:none">
              <span class="tag NOISE" id="cam-status">Camera Offline</span>
            </div>
          </div>
          <div id="cam-res" style="padding:12px;border-radius:10px;background:rgba(10,22,16,0.75);border:1px solid var(--line);min-height:220px">
            <p style="color:var(--mut);margin:0">Live detection results, multi-animal region scan, and Ecological AI reasoning will appear here.</p>
          </div>
        </div>`;
      testSec.insertBefore(camBox, testSec.querySelector("form") || testSec.lastElementChild);

      let stream = null;
      const vid = document.getElementById("cam-vid");
      const statusEl = document.getElementById("cam-status");
      const resEl = document.getElementById("cam-res");
      const btnStart = document.getElementById("cam-start");
      const btnSnap = document.getElementById("cam-snap");
      const btnAv = document.getElementById("cam-av");
      const btnStop = document.getElementById("cam-stop");

      btnStart.onclick = async () => {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
          vid.srcObject = stream;
          statusEl.className = "tag KNOWN";
          statusEl.textContent = "LIVE CAMERA + MIC READY";
          btnSnap.disabled = false; btnAv.disabled = false; btnStop.disabled = false;
        } catch (err) {
          resEl.innerHTML = `<p style="color:var(--UNCERTAIN)">Camera/Mic access error: ${err.message}</p>`;
        }
      };
      btnStop.onclick = () => {
        if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
        vid.srcObject = null;
        statusEl.className = "tag NOISE"; statusEl.textContent = "Camera Offline";
        btnSnap.disabled = true; btnAv.disabled = true; btnStop.disabled = true;
      };

      function grabFrameBlob() {
        const c = document.createElement("canvas");
        c.width = vid.videoWidth || 640; c.height = vid.videoHeight || 480;
        c.getContext("2d").drawImage(vid, 0, 0, c.width, c.height);
        return new Promise(res => c.toBlob(res, "image/jpeg", 0.85));
      }

      function record3sAudio() {
        return new Promise((resolve) => {
          const audStream = new MediaStream(stream.getAudioTracks());
          const rec = new MediaRecorder(audStream);
          const chunks = [];
          rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
          rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
          rec.start();
          setTimeout(() => rec.stop(), 3000);
        });
      }

      async function sendLive(withAudio) {
        if (!stream) return;
        resEl.innerHTML = withAudio ? "<p>Recording 3 seconds of live audio + capturing frame…</p>" : "<p>Running ResNet50 camera-trap inference…</p>";
        const imgBlob = await grabFrameBlob();
        const fd = new FormData();
        fd.append("image", imgBlob, "camera_frame.jpg");
        if (withAudio) {
          const audBlob = await record3sAudio();
          fd.append("audio", audBlob, "live_mic.webm");
        }
        fd.append("latitude", "11.41"); fd.append("longitude", "76.70"); fd.append("altitude_m", "1600");
        try {
          const r = await fetch("/api/predict", { method: "POST", body: fd });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || "Inference failed");
          statusEl.className = `tag ${d.verdict}`;
          statusEl.textContent = `${d.verdict.replace("_", " ")} · ${d.pred_multimodal} (${(d.conf_multimodal * 100).toFixed(0)}%)`;
          const regions = (d.multi_animal_regions || []).map(rg => `<span style="font-size:.78em;background:var(--soft);padding:3px 7px;border-radius:6px">${rg.region}: <b>${rg.species}</b> (${(rg.confidence * 100).toFixed(0)}%)</span>`).join(" ");
          resEl.innerHTML = `
            <div style="margin-bottom:8px"><span class="tag ${d.verdict}">${d.verdict.replace("_", " ")}</span> <b>${d.pred_multimodal}</b> (${(d.conf_multimodal * 100).toFixed(1)}%)</div>
            <div style="font-size:.82em;color:var(--mut);margin-bottom:8px">Mode: ${d.mode} · Novelty: <b>${d.novelty_multimodal.toFixed(2)}</b> · Eco plausibility: <b>${(d.eco_plausibility * 100).toFixed(0)}%</b></div>
            ${regions ? `<div style="margin-bottom:8px;display:flex;flex-wrap:wrap;gap:5px">${regions}</div>` : ""}
            <div style="padding:8px 10px;border-radius:8px;background:var(--soft);border-left:3px solid var(--g);font-size:.86em"><b>${d.explanation.source}:</b> ${d.explanation.summary}</div>`;
        } catch (err) {
          resEl.innerHTML = `<p style="color:var(--UNCERTAIN)">Error: ${err.message}</p>`;
        }
      }
      btnSnap.onclick = () => sendLive(false);
      btnAv.onclick = () => sendLive(true);
    }

    // =========================================================================
    // 2. VIDEO-WITH-AUDIO TEMPORAL MULTIMODAL ANALYZER (#video-lab)
    // =========================================================================
    const vidSec = document.getElementById("video-lab");
    if (vidSec) {
      vidSec.innerHTML = `<h2>Wildlife Video-with-Audio Multimodal Analyzer</h2>
        <p>Upload any wildlife video (<code>.mp4</code>, <code>.webm</code>, <code>.mov</code>) with sound. CanopyLens plays the video with audio, extracts temporal keyframes + the synchronized acoustic track, and runs frame-by-frame multimodal fusion &amp; conflict resolution.</p>
        <div class="box" style="margin-bottom:14px">
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <input type="file" id="vl-file" accept="video/*" style="flex:1;min-width:220px">
            <button type="button" id="vl-run" class="cta" disabled>Analyze Video + Audio Timeline</button>
          </div>
          <video id="vl-player" controls style="width:100%;max-height:360px;border-radius:12px;margin-top:12px;background:#060e0a;display:none"></video>
        </div>
        <div id="vl-out" class="box" style="display:none"></div>`;

      const vlFile = document.getElementById("vl-file");
      const vlRun = document.getElementById("vl-run");
      const vlPlayer = document.getElementById("vl-player");
      const vlOut = document.getElementById("vl-out");

      vlFile.onchange = () => {
        if (vlFile.files[0]) {
          vlPlayer.src = URL.createObjectURL(vlFile.files[0]);
          vlPlayer.style.display = "block";
          vlRun.disabled = false;
        }
      };

      async function captureVideoKeyframes(videoEl, count = 4) {
        const dur = isFinite(videoEl.duration) && videoEl.duration > 0 ? Math.min(videoEl.duration, 14) : 6;
        const times = Array.from({ length: count }, (_, i) => Number(((i + 0.5) * (dur / count)).toFixed(1)));
        const blobs = [];
        const c = document.createElement("canvas");
        c.width = videoEl.videoWidth || 480; c.height = videoEl.videoHeight || 270;
        const ctx = c.getContext("2d");
        for (const t of times) {
          await new Promise(res => {
            const onSeek = () => { videoEl.removeEventListener("seeked", onSeek); res(); };
            videoEl.addEventListener("seeked", onSeek);
            videoEl.currentTime = t;
          });
          ctx.drawImage(videoEl, 0, 0, c.width, c.height);
          const b = await new Promise(res => c.toBlob(res, "image/jpeg", 0.82));
          blobs.push(b);
        }
        videoEl.currentTime = 0;
        return { times, blobs };
      }

      vlRun.onclick = async () => {
        if (!vlFile.files[0]) return;
        vlOut.style.display = "block";
        vlOut.innerHTML = "<p>Extracting video keyframes &amp; synchronized audio track for temporal multimodal fusion…</p>";
        try {
          const { times, blobs } = await captureVideoKeyframes(vlPlayer, 4);
          const fd = new FormData();
          fd.append("audio", vlFile.files[0], vlFile.files[0].name);
          blobs.forEach((b, i) => fd.append("frames", b, `frame_${i}.jpg`));
          fd.append("timestamps", JSON.stringify(times));
          const r = await fetch("/api/predict-video", { method: "POST", body: fd });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || "Video analysis failed");
          vlOut.innerHTML = `
            <div style="margin-bottom:10px">
              <span class="tag ${d.verdict}">${d.verdict.replace("_", " ")}</span>
              <b>Overall Video Verdict: ${d.pred_multimodal}</b> (${(d.conf_multimodal * 100).toFixed(1)}% · Novelty ${d.novelty_multimodal.toFixed(2)})
            </div>
            <div style="padding:10px;border-radius:10px;background:var(--soft);border-left:3px solid var(--g);margin-bottom:12px">
              <b>${d.explanation.source}:</b> ${d.explanation.summary}
            </div>
            <h3 style="margin-bottom:8px">Synchronized Video + Audio Timeline (Click any moment to seek)</h3>
            <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">` +
            (d.video_timeline || []).map(item => `
              <div class="box" data-seek="${item.time_s}" style="cursor:pointer;padding:10px">
                <div style="display:flex;justify-content:space-between;margin-bottom:4px">
                  <b>t = ${item.time_s}s</b>
                  <span class="tag ${item.verdict}">${item.verdict.replace("_", " ")}</span>
                </div>
                <div style="font-size:.84em"><b>Fused:</b> ${item.pred_multimodal} (${(item.conf_multimodal * 100).toFixed(0)}%)</div>
                <div style="font-size:.78em;color:var(--mut)">Audio: ${item.pred_audio || "—"} · Vision: ${item.pred_vision || "—"}</div>
                ${item.conflict ? '<div style="font-size:.74em;color:var(--UNCERTAIN);margin-top:3px">Conflict resolved</div>' : ''}
              </div>`).join("") + `</div>`;
          vlOut.querySelectorAll("[data-seek]").forEach(el => {
            el.onclick = () => { vlPlayer.currentTime = parseFloat(el.dataset.seek); vlPlayer.play().catch(() => {}); };
          });
        } catch (err) {
          vlOut.innerHTML = `<p style="color:var(--UNCERTAIN)">Error: ${err.message}</p>`;
        }
      };
    }

    // =========================================================================
    // 3. OUT-OF-THE-BOX FEATURE: FOREST SOUNDSCAPE SIMULATOR & STRESS-TEST LAB
    // =========================================================================
    const labSec = document.getElementById("soundscape-lab");
    if (labSec) {
      const spOpts = testClips.map(c => `<option value="${c.id}">${c.sp} (${c.split === "unknown_test" ? "HELD-OUT UNKNOWN" : "Known Test"}) · XC${c.id}</option>`).join("");
      labSec.innerHTML = `<h2>Forest Soundscape Simulator &amp; Acoustic Stress-Test Lab</h2>
        <p><b>Try to break CanopyLens live!</b> Mix up to <b>2 overlapping Indian wildlife calls</b> with real monsoon rain, chainsaw logging, wind, and camera-trap foliage blur — then hear the exact mixed forest audio and watch whether <b>Camera-Trap Multimodal Rescue</b> saves the identification or honestly flags uncertainty/unknowns.</p>
        <form id="ss-form" class="box" style="display:grid;gap:12px">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px">
            <label><b>Animal 1 (Primary Species)</b><select id="ss-sp1" style="width:100%;margin-top:6px">${spOpts}</select></label>
            <label><b>Animal 2 (Optional Overlapping Call)</b><select id="ss-sp2" style="width:100%;margin-top:6px"><option value="">None (Single species)</option>${spOpts}</select></label>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px">
            <label>Monsoon Rain: <b id="ss-v-rain">20%</b><input type="range" id="ss-rain" min="0" max="1" step="0.05" value="0.2" style="width:100%"></label>
            <label>Chainsaw / Logging: <b id="ss-v-chain">0%</b><input type="range" id="ss-chain" min="0" max="1" step="0.05" value="0" style="width:100%"></label>
            <label>High-Altitude Wind: <b id="ss-v-wind">10%</b><input type="range" id="ss-wind" min="0" max="1" step="0.05" value="0.1" style="width:100%"></label>
            <label>Camera Blur &amp; Occlusion: <b id="ss-v-blur">30%</b><input type="range" id="ss-blur" min="0" max="1" step="0.05" value="0.3" style="width:100%"></label>
          </div>
          <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
            <label style="display:inline-flex;align-items:center;gap:6px"><input type="checkbox" id="ss-cam" checked> Enable Camera-Trap Multimodal Rescue (ResNet50)</label>
            <button type="submit" class="cta">Mix Forest Soundscape &amp; Stress-Test AI</button>
          </div>
        </form>
        <div id="ss-out" class="box" style="display:none;margin-top:14px"></div>`;

      [["ss-rain", "ss-v-rain"], ["ss-chain", "ss-v-chain"], ["ss-wind", "ss-v-wind"], ["ss-blur", "ss-v-blur"]].forEach(([i, l]) => {
        const el = document.getElementById(i);
        if (el) el.oninput = () => { document.getElementById(l).textContent = Math.round(el.value * 100) + "%"; };
      });

      document.getElementById("ss-form").onsubmit = async e => {
        e.preventDefault();
        const out = document.getElementById("ss-out");
        out.style.display = "block";
        out.innerHTML = "<p>Synthesizing real forest audio mix, applying camera-trap blur/occlusion &amp; running live ResNet50 + Audio SVM stress-test…</p>";
        const fd = new FormData();
        fd.append("xc_id_1", document.getElementById("ss-sp1").value);
        fd.append("xc_id_2", document.getElementById("ss-sp2").value);
        fd.append("rain", document.getElementById("ss-rain").value);
        fd.append("chainsaw", document.getElementById("ss-chain").value);
        fd.append("wind", document.getElementById("ss-wind").value);
        fd.append("blur", document.getElementById("ss-blur").value);
        fd.append("use_camera_rescue", document.getElementById("ss-cam").checked ? "true" : "false");
        try {
          const r = await fetch("/api/stress-test", { method: "POST", body: fd });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || "Stress-test failed");
          const ao = d.audio_only, mm = d.multimodal;
          out.innerHTML = `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-bottom:14px">
              <div style="background:rgba(10,22,16,.75);padding:12px;border-radius:10px;border:1px solid var(--line)">
                <div style="font-size:.8rem;color:var(--mut);margin-bottom:6px">HEAR THE MIXED FOREST AUDIO (${d.true_species_1}${d.true_species_2 ? " + " + d.true_species_2 : ""})</div>
                <audio controls src="${d.mixed_audio_b64}"></audio>
                <canvas id="ss-spec" style="width:100%;max-height:95px;margin-top:8px;border-radius:8px"></canvas>
              </div>
              <div style="background:rgba(10,22,16,.75);padding:12px;border-radius:10px;border:1px solid var(--line);display:flex;gap:12px;align-items:center">
                <img src="${d.degraded_image_b64}" alt="Degraded camera-trap" style="width:110px;height:110px;object-fit:cover;border-radius:10px;border:1px solid var(--line)">
                <div>
                  <div style="font-size:.78rem;color:var(--mut)">SIMULATED CAMERA-TRAP INPUT</div>
                  <div style="margin-top:6px"><b>Audio-Only Verdict:</b><br><span class="tag ${ao.verdict}">${ao.verdict.replace("_", " ")}</span> ${ao.pred} (${(ao.conf * 100).toFixed(0)}% · noise ${(ao.noise_prob * 100).toFixed(0)}%)</div>
                  <div style="margin-top:8px"><b>Multimodal Rescue Verdict:</b><br><span class="tag ${mm.verdict}">${mm.verdict.replace("_", " ")}</span> ${mm.pred_multimodal} (${(mm.conf_multimodal * 100).toFixed(0)}% · nov ${mm.novelty_multimodal.toFixed(2)})</div>
                </div>
              </div>
            </div>
            <div style="padding:10px 12px;border-radius:10px;background:var(--soft);border-left:3px solid var(--g)">
              <b>${mm.explanation.source}:</b> ${mm.explanation.summary}
            </div>`;
          if (mm.spectrogram) drawSpec(document.getElementById("ss-spec"), mm.spectrogram);
        } catch (err) {
          out.innerHTML = `<p style="color:var(--UNCERTAIN)">Error: ${err.message}</p>`;
        }
      };
    }

    if (typeof window.route === "function") window.route();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => setTimeout(initLabs, 500));
  } else {
    setTimeout(initLabs, 500);
  }
})();
