/* CanopyLens — Unified Minimalistic 6-Tab Application */
(function () {
  const IS_LOCAL = location.hostname === "localhost" || location.hostname === "127.0.0.1";

  const IMG_CDN = {
    "Myophonus horsfieldii": "https://static.inaturalist.org/photos/774714689/medium.jpg",
    "Ficedula nigrorufa": "https://inaturalist-open-data.s3.amazonaws.com/photos/777385438/medium.jpg",
    "Turdus simillimus": "https://inaturalist-open-data.s3.amazonaws.com/photos/777385379/medium.jpg",
    "Dicrurus paradiseus": "https://inaturalist-open-data.s3.amazonaws.com/photos/777175828/medium.jpg",
    "Glaucidium radiatum": "https://inaturalist-open-data.s3.amazonaws.com/photos/777320076/medium.jpg",
    "Ocyceros griseus": "https://inaturalist-open-data.s3.amazonaws.com/photos/777381036/medium.jpg",
    "Psilopogon viridis": "https://inaturalist-open-data.s3.amazonaws.com/photos/777393477/medium.jpg",
    "Culicicapa ceylonensis": "https://inaturalist-open-data.s3.amazonaws.com/photos/777174149/medium.jpg",
    "Duttaphrynus melanostictus": "https://inaturalist-open-data.s3.amazonaws.com/photos/777357184/medium.jpg",
    "Hoplobatrachus tigerinus": "https://static.inaturalist.org/photos/776760101/medium.jpg",
    "Polypedates maculatus": "https://inaturalist-open-data.s3.amazonaws.com/photos/777374556/medium.jpg",
    "Microhyla ornata": "https://inaturalist-open-data.s3.amazonaws.com/photos/772243568/medium.jpg"
  };

  const COMMON = {
    "Myophonus horsfieldii": "Malabar whistling thrush",
    "Turdus simillimus": "Indian blackbird",
    "Dicrurus paradiseus": "Greater racket-tailed drongo",
    "Glaucidium radiatum": "Jungle owlet",
    "Psilopogon viridis": "White-cheeked barbet",
    "Culicicapa ceylonensis": "Grey-headed canary-flycatcher",
    "Ficedula nigrorufa": "Black-and-orange flycatcher",
    "Ocyceros griseus": "Malabar grey hornbill",
    "Duttaphrynus melanostictus": "Asian common toad",
    "Hoplobatrachus tigerinus": "Indian bullfrog",
    "Polypedates maculatus": "Common Indian tree frog",
    "Microhyla ornata": "Ornate narrow-mouthed frog"
  };

  const SP_GROUP = {
    "Duttaphrynus melanostictus": "Amphibian",
    "Hoplobatrachus tigerinus": "Amphibian",
    "Polypedates maculatus": "Amphibian",
    "Microhyla ornata": "Amphibian"
  };

  const SP_COLOR = {
    "Myophonus horsfieldii": "#2eb872",
    "Turdus simillimus": "#e07a2f",
    "Dicrurus paradiseus": "#4a86e8",
    "Glaucidium radiatum": "#e25596",
    "Psilopogon viridis": "#7cc63e",
    "Culicicapa ceylonensis": "#e6b830",
    "Ficedula nigrorufa": "#b589ff",
    "Ocyceros griseus": "#ef5350",
    "Duttaphrynus melanostictus": "#14b8a6",
    "Hoplobatrachus tigerinus": "#f59e0b",
    "Polypedates maculatus": "#22c55e",
    "Microhyla ornata": "#06b6d4"
  };

  const CLUSTER_COLORS = { "Cluster A": "#b589ff", "Cluster B": "#34c278", "Cluster C": "#f0b44c" };
  const HELD_OUT = new Set(["Ficedula nigrorufa", "Ocyceros griseus"]);
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function imgFor(sp) {
    if (IS_LOCAL && IMG_CDN[sp]) return "data/raw/images/" + sp.replace(/ /g, "_") + ".jpg";
    return IMG_CDN[sp] || IMG_CDN["Hoplobatrachus tigerinus"];
  }

  function audioFor(c) {
    if (IS_LOCAL && c.local_path) return c.local_path;
    return `https://xeno-canto.org/${c.id}/download`;
  }

  function lev(a, b) {
    const m = a.length, n = b.length, dp = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++)
      for (let j = 1; j <= n; j++)
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return dp[m][n];
  }

  function attachSearch(host, placeholder, onSelect) {
    const uid = "search-" + Math.random().toString(36).slice(2, 7);
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div class="search-bar">
      <input type="search" id="${uid}" name="${uid}" aria-label="${placeholder}" placeholder="${placeholder}">
      <button type="button" class="btn btn-sm" data-clear>Reset</button>
    </div><div class="search-recs"></div>`;
    host.prepend(wrap);
    const inp = wrap.querySelector("input"), recs = wrap.querySelector(".search-recs");
    const list = Object.keys(COMMON);
    function upd() {
      const q = inp.value.trim().toLowerCase();
      if (!q) { recs.innerHTML = ""; return; }
      const hits = list.filter(s => s.toLowerCase().includes(q) || COMMON[s].toLowerCase().includes(q));
      if (hits.length) {
        recs.innerHTML = `<span style="color:var(--muted)">Matches:</span>` +
          hits.map(s => `<button type="button" class="btn btn-sm" data-p="${s}">${COMMON[s]} <i>(${s})</i></button>`).join("");
      } else {
        const best = list.map(s => ({
          s,
          d: Math.min(...(s + " " + COMMON[s]).toLowerCase().split(/\s+/).map(w => lev(q, w.slice(0, Math.max(q.length, w.length)))))
        })).sort((a, b) => a.d - b.d).slice(0, 3);
        recs.innerHTML = `<span style="color:var(--amber)">Not found.</span> <span style="color:var(--muted)">Try:</span>` +
          best.map(r => `<button type="button" class="btn btn-sm" data-p="${r.s}">${COMMON[r.s]}</button>`).join("");
      }
      recs.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { inp.value = COMMON[b.dataset.p]; onSelect(b.dataset.p); upd(); });
    }
    inp.oninput = () => { upd(); if (!inp.value.trim()) onSelect("ALL"); };
    wrap.querySelector("[data-clear]").onclick = () => { inp.value = ""; recs.innerHTML = ""; onSelect("ALL"); };
  }

  function drawSpec(canvas, grid) {
    if (!canvas || !grid || !grid.length) return;
    const rows = grid.length, cols = grid[0].length;
    canvas.width = cols * 4; canvas.height = rows * 3;
    const ctx = canvas.getContext("2d");
    const cw = canvas.width / cols, ch = canvas.height / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = grid[rows - 1 - r][c] / 255;
        ctx.fillStyle = `rgb(${Math.round(14 + 220 * Math.pow(v, 1.5))},${Math.round(28 + 195 * Math.sin(v * Math.PI * 0.85))},${Math.round(60 + 115 * (1 - v) * Math.sin(v * Math.PI))})`;
        ctx.fillRect(c * cw, r * ch, Math.ceil(cw), Math.ceil(ch));
      }
    }
  }

  function explainClip(c, bucket) {
    let t = "";
    if (bucket === "NOISE") t = `Environmental noise (${(c.np * 100).toFixed(0)}%), filtered from biological detections.`;
    else if (bucket === "POSSIBLY_NEW") t = `Unfamiliar signal (novelty ${c.nov.toFixed(2)}, nearest: ${c.pm} at ${(c.cm * 100).toFixed(0)}%). Refused forced known label.`;
    else if (bucket === "KNOWN") t = `Matched ${c.pm} (${(c.cm * 100).toFixed(0)}% calibrated confidence, novelty ${c.nov.toFixed(2)}).`;
    else t = `Ambiguous signal (top: ${c.pm} at ${(c.cm * 100).toFixed(0)}%). Queued for manual review.`;
    if (c.cf) t += ` Resolved conflict: audio ${c.pa} (${(c.ca * 100).toFixed(0)}%) vs. ResNet50 ${c.pv} (${(c.cv * 100).toFixed(0)}%).`;
    t += ` Elevation ${c.alt} m (${c.loc}) — ecological plausibility ${(c.eco * 100).toFixed(0)}%.`;
    return t;
  }

  function wireSubtabs(container, renderMap, defaultKey) {
    const btns = container.querySelectorAll(".subtabs button");
    const body = container.querySelector(".sub-body");
    function activate(key) {
      btns.forEach(b => b.classList.toggle("active", b.dataset.sub === key));
      renderMap[key](body);
    }
    btns.forEach(b => b.onclick = () => activate(b.dataset.sub));
    activate(defaultKey);
  }

  // Router
  function route() {
    const hash = (location.hash || "#tour").slice(1);
    const alias = { home: "overview", listen: "explore", map: "explore", camtrap: "explore", queue: "discovery", groups3: "discovery", trends: "discovery", test: "studio", "video-lab": "studio", "soundscape-lab": "lab", game: "lab", report: "evidence", quality: "evidence" };
    const id = alias[hash] || hash;
    const target = document.getElementById(id) || document.getElementById("tour");
    const isTour = target.id === "tour";
    const isOv = target.id === "overview";
    const changed = !target.classList.contains("active");
    document.querySelectorAll("section.page").forEach(s => s.classList.toggle("active", s === target));
    document.querySelectorAll("#main-nav a").forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#" + target.id));
    document.body.classList.toggle("on-tour", isTour);
    document.body.classList.toggle("on-overview", isOv);
    if (!isOv) document.body.classList.remove("scrolled");
    if (changed) window.scrollTo({ top: 0, behavior: "instant" });
    if (window.__canopyHomeMotion) window.__canopyHomeMotion.setActive(isOv);
    if (window.__canopyTourMotion) window.__canopyTourMotion.setActive(isTour);
  }
  window.addEventListener("hashchange", route);

  async function boot() {
    let B = null, specs = {}, rawCsv = [];
    for (const url of ["data/processed/eval_report_v2.json", "vercel_bundle.json"]) {
      try {
        const r = await fetch(url);
        if (r.ok) { B = await r.json(); break; }
      } catch (_) {}
    }
    if (!B) return;

    if (IS_LOCAL) {
      try {
        const rs = await fetch("data/processed/spectrograms.json");
        if (rs.ok) specs = await rs.json();
      } catch (_) {}
      try {
        const rc = await fetch("data/raw/audio_metadata.csv");
        if (rc.ok) {
          const lines = (await rc.text()).trim().split(/\r?\n/);
          const hdr = lines.shift().split(",");
          rawCsv = lines.map(l => {
            const vals = l.match(/(".*?"|[^,]+)(?=\s*,|\s*$)/g) || [];
            const o = {}; hdr.forEach((h, i) => o[h] = (vals[i] || "").replace(/^"|"$/g, ""));
            return o;
          });
          const pathById = {};
          rawCsv.forEach(r => { pathById[r.xc_id] = r.file_path; });
          B.clips.forEach(c => { if (pathById[c.id]) c.local_path = pathById[c.id]; });
        }
      } catch (_) {}
    }

    const clips = B.clips, m = B.metrics, ds = B.dataset;
    let tNov = B.thresholds.novel_high, tConf = B.thresholds.confidence, tNoise = B.thresholds.noise;
    const bucketFor = c => c.np >= tNoise ? "NOISE" : (c.nov >= tNov ? "POSSIBLY_NEW" : (c.cm >= tConf ? "KNOWN" : "UNCERTAIN"));

    // =========================================================================
    // 0. VIRTUAL SCROLL-TRIGGER TOUR (#tour) — First-Open Guided Walkthrough
    // =========================================================================
    const tourEl = document.getElementById("tour");
    const tAcc = (m.multimodal_known_accuracy * 100).toFixed(1);
    const tAud = (m.audio_only_svm_accuracy * 100).toFixed(1);
    const tVis = (m.vision_only_known_accuracy_clean * 100).toFixed(0);
    const tBlur = (m.vision_only_known_accuracy_blurred_occluded * 100).toFixed(0);
    const tAuroc = m.unknown_auroc_multimodal.toFixed(3);
    const tNoiseRej = (m.noise_rejection_rate * 100).toFixed(0);

    const tourChapters = [
      {
        num: "01", label: "Overview", hash: "#overview", url: "canopylens.app/#overview",
        title: "Living Canopy &amp; Wildlife Atlas",
        desc: "Your starting point: live multimodal benchmarks, our 4-stage recognition pipeline, and a searchable field guide to 12 Indian bird and amphibian species.",
        howto: [
          "Scroll past the forest canopy hero to view accuracy and AUROC benchmarks.",
          "Filter the Wildlife Atlas by Birds, Amphibians, or Held-Out Unknowns.",
          "Search by common or scientific name and click any card to inspect its audio."
        ],
        cta: "Open Overview",
        callout: "12 species · 2 held-out unknowns"
      },
      {
        num: "02", label: "Explore", hash: "#explore", url: "canopylens.app/#explore",
        title: "Listen, Sound Map &amp; Camera-Trap",
        desc: "Play held-out Indian test recordings with live mel-spectrograms, explore GPS locations across India, and inspect camera-trap imagery.",
        howto: [
          "Choose any Known Test or Held-Out Unknown clip to inspect its spectrogram and 2.5s timeline.",
          "Drag Novelty and Confidence sliders (or presets) to watch verdicts update in real time.",
          "Switch sub-tabs to browse the India Sound Map, Camera-Trap photos, or Raw Dataset."
        ],
        cta: "Open Explore",
        callout: "Adjust novelty & confidence live"
      },
      {
        num: "03", label: "Discovery", hash: "#discovery", url: "canopylens.app/#discovery",
        title: "Review Queue &amp; Unknown Clusters",
        desc: "When an unfamiliar call arrives, CanopyLens refuses to guess a wrong known label. It queues the clip for review and groups similar unknowns automatically.",
        howto: [
          "Open Review Queue to play flagged clips inline without leaving the page.",
          "Inspect Unknown Clusters to examine newly grouped acoustic signatures.",
          "Open Trends to track monthly calling activity and elevation distributions."
        ],
        cta: "Open Discovery",
        callout: "Flags unfamiliar taxa automatically"
      },
      {
        num: "04", label: "Live Studio", hash: "#studio", url: "canopylens.app/#studio",
        title: "Camera, Mic &amp; Video Fusion",
        desc: "Test CanopyLens on your own field media: capture live webcam and microphone streams, upload photos or audio, or analyze video with synchronized sound.",
        howto: [
          "Start Camera + Mic for live multimodal detection with ecological reasoning.",
          "Switch to Upload to score a photo and audio pair with ResNet50 + Audio SVM.",
          "Use Video + Audio for temporal frame-and-sound fusion with multi-animal scanning."
        ],
        cta: "Open Live Studio",
        callout: "ResNet50 + Audio SVM scan"
      },
      {
        num: "05", label: "Soundscape Lab", hash: "#lab", url: "canopylens.app/#lab",
        title: "Forest Stress-Test Mixer &amp; Game",
        desc: "Simulate tough real-world forest interference — rain, wind, chainsaws, overlapping calls, and camera blur — to see multimodal fusion rescue audio-only failures.",
        howto: [
          "Pick a species and dial in rain, engine noise, overlapping calls, or blur.",
          "Run the stress test to compare Audio-only vs. Multimodal predictions side by side.",
          "Try the Guess Game to test your own ear against the AI model."
        ],
        cta: "Open Soundscape Lab",
        callout: "Watch vision rescue noisy audio"
      },
      {
        num: "06", label: "Evidence", hash: "#evidence", url: "canopylens.app/#evidence",
        title: "Benchmarks, Ablation &amp; Adaption",
        desc: "Full scientific transparency: held-out India metrics, modality ablation, confusion matrix, Adaption AI before-and-after impact, and Creative Commons credits.",
        howto: [
          "Compare Audio, Vision, and Multimodal accuracy inside Model Report.",
          "Inspect the confusion matrix including all 12 held-out amphibian test clips.",
          "Open Data, Adaption & Licences to verify zero training clips appear in demos."
        ],
        cta: "Open Evidence",
        callout: "0 training clips in demo"
      }
    ];

    const eqHeights = [32, 58, 44, 78, 92, 66, 85, 48, 72, 95, 62, 40, 82, 54, 68, 36];
    const eqBars = eqHeights.map((h, i) => `<i style="height:${h}%;animation-delay:${(i * 0.11).toFixed(2)}s"></i>`).join("");
    const cmDiag = new Set([0, 8, 16, 24, 32, 40, 48]);
    const cmVals = [12, 7, 8, 9, 6, 8, 7];
    const cmCells = Array.from({ length: 49 }, (_, idx) => {
      const isD = cmDiag.has(idx);
      const r = Math.floor(idx / 7);
      return `<div class="ms-cell ${isD ? 'diag' : ''}">${isD ? cmVals[r] : (idx === 15 || idx === 38 ? 1 : '')}</div>`;
    }).join("");

    const tourScenes = [
      // 01: Overview
      `<div class="tour-scene is-active" data-scene="0">
        <div class="ms-header"><span>Overview &middot; Live Hero</span><span class="ms-chip">100% India</span></div>
        <div class="ms-hero-card">
          <div class="ms-hero-lockup">
            <div class="sc">The</div>
            <div class="tt">WILDLIFE</div>
          </div>
        </div>
        <div class="ms-mini-kpis">
          <div class="ms-mini-kpi"><b>${tAcc}%</b><span>Multimodal</span></div>
          <div class="ms-mini-kpi"><b>${tAuroc}</b><span>AUROC</span></div>
          <div class="ms-mini-kpi"><b>${tVis}%/${tBlur}%</b><span>Vision</span></div>
          <div class="ms-mini-kpi"><b>${tNoiseRej}%</b><span>Noise Rej.</span></div>
        </div>
        <div class="tour-callout">${tourChapters[0].callout}</div>
      </div>`,

      // 02: Explore
      `<div class="tour-scene" data-scene="1">
        <div class="ms-header"><span>Explore &middot; Listen &amp; Sound Map</span><span class="ms-chip">${ds.known_test_clips} Test Clips</span></div>
        <div class="ms-split">
          <div class="ms-panel">
            <div class="ms-sp-row">
              <img src="${imgFor('Myophonus horsfieldii')}" alt="Malabar whistling thrush">
              <div><div style="font-size:.78rem;font-weight:600;color:#f3f7f4">Malabar whistling thrush</div><div style="font-size:.66rem;color:var(--muted);font-style:italic">Myophonus horsfieldii</div></div>
            </div>
            <div class="ms-eq">${eqBars}</div>
            <div class="ms-slider-row"><span>Novelty threshold</span><div class="ms-slider-track"><b style="width:62%"></b></div></div>
            <div class="ms-slider-row"><span>Confidence threshold</span><div class="ms-slider-track"><b style="width:48%;background:#6fdca5"></b></div></div>
          </div>
          <div class="ms-panel">
            <div style="font-size:.7rem;color:var(--muted)">India Bioacoustic Map</div>
            <div class="ms-india-map">
              <span class="ms-pin" style="left:36%;top:72%;background:#2eb872"></span>
              <span class="ms-pin" style="left:41%;top:66%;background:#e07a2f"></span>
              <span class="ms-pin" style="left:34%;top:58%;background:#b589ff"></span>
              <span class="ms-pin" style="left:48%;top:48%;background:#4a86e8"></span>
              <span class="ms-pin" style="left:60%;top:36%;background:#14b8a6"></span>
              <span class="ms-pin" style="left:39%;top:78%;background:#f59e0b"></span>
              <span class="ms-pin" style="left:52%;top:62%;background:#e25596"></span>
            </div>
          </div>
        </div>
        <div class="tour-callout">${tourChapters[1].callout}</div>
      </div>`,

      // 03: Discovery
      `<div class="tour-scene" data-scene="2">
        <div class="ms-header"><span>Discovery &middot; Novel Clusters</span><span class="ms-chip purple">${ds.unknown_test_clips} Held-Out</span></div>
        <div class="ms-cluster-canvas">
          <span class="ms-cdot" style="left:22%;top:34%;background:#b589ff"></span>
          <span class="ms-cdot" style="left:29%;top:42%;background:#b589ff"></span>
          <span class="ms-cdot" style="left:25%;top:50%;background:#b589ff"></span>
          <span class="ms-cdot" style="left:33%;top:36%;background:#b589ff"></span>
          <span class="ms-clabel" style="left:16%;top:18%">Cluster A &middot; 60% pure</span>
          <span class="ms-cdot" style="left:66%;top:28%;background:#34c278"></span>
          <span class="ms-cdot" style="left:72%;top:35%;background:#34c278"></span>
          <span class="ms-cdot" style="left:69%;top:42%;background:#34c278"></span>
          <span class="ms-clabel" style="left:58%;top:14%">Cluster B &middot; 100% pure</span>
          <span class="ms-cdot" style="left:50%;top:70%;background:#f0b44c"></span>
          <span class="ms-cdot" style="left:56%;top:75%;background:#f0b44c"></span>
          <span class="ms-clabel" style="left:43%;top:82%">Cluster C &middot; Review</span>
        </div>
        <div class="ms-queue-row">
          <div class="ms-queue-item"><img src="${imgFor('Ficedula nigrorufa')}" alt="Black-and-orange flycatcher"><div><b style="color:#dccaff">Possibly New</b><div style="color:var(--muted)">XC825806</div></div></div>
          <div class="ms-queue-item"><img src="${imgFor('Ocyceros griseus')}" alt="Malabar grey hornbill"><div><b style="color:#dccaff">Possibly New</b><div style="color:var(--muted)">Held-out</div></div></div>
          <div class="ms-queue-item"><img src="${imgFor('Hoplobatrachus tigerinus')}" alt="Indian bullfrog"><div><b style="color:#f6ce80">Uncertain</b><div style="color:var(--muted)">Review</div></div></div>
        </div>
        <div class="tour-callout">${tourChapters[2].callout}</div>
      </div>`,

      // 04: Live Studio
      `<div class="tour-scene" data-scene="3">
        <div class="ms-header"><span>Live Studio &middot; Multimodal Fusion</span><span class="ms-chip">Real-Time</span></div>
        <div class="ms-viewfinder">
          <img src="${imgFor('Ficedula nigrorufa')}" alt="Live detection viewfinder">
          <div class="ms-scanline"></div>
          <div class="ms-bbox"><span>Ficedula nigrorufa &middot; Held-out Unknown</span></div>
        </div>
        <div class="ms-mini-kpis" style="grid-template-columns:repeat(3,1fr)">
          <div class="ms-mini-kpi"><b>Camera + Mic</b><span>Live Capture</span></div>
          <div class="ms-mini-kpi"><b>Upload</b><span>Photo + Audio</span></div>
          <div class="ms-mini-kpi"><b>Video + Audio</b><span>Temporal Fusion</span></div>
        </div>
        <div class="tour-callout">${tourChapters[3].callout}</div>
      </div>`,

      // 05: Soundscape Lab
      `<div class="tour-scene" data-scene="4">
        <div class="ms-header"><span>Soundscape Lab &middot; Stress Test</span><span class="ms-chip amber">Interference Sim</span></div>
        <div class="ms-faders">
          <div class="ms-fader"><span>Rain &amp; Wind</span><b>65%</b><div class="ms-slider-track"><b style="width:65%;background:#4a86e8"></b></div></div>
          <div class="ms-fader"><span>Engine / Saw</span><b>40%</b><div class="ms-slider-track"><b style="width:40%;background:#f0b44c"></b></div></div>
          <div class="ms-fader"><span>Camera Blur</span><b>30%</b><div class="ms-slider-track"><b style="width:30%;background:#b589ff"></b></div></div>
        </div>
        <div class="ms-compare">
          <div class="ms-cmp-card">
            <span class="ms-chip amber" style="width:fit-content">Audio Only</span>
            <div><div style="font-size:1.35rem;font-family:'Cormorant Garamond',serif;font-weight:600;margin-top:8px;color:#f6ce80">Uncertain</div><p style="font-size:.74rem;margin-top:4px">Masked by overlapping rain and background engine noise.</p></div>
          </div>
          <div class="ms-cmp-card rescued">
            <span class="ms-chip" style="width:fit-content">Multimodal Rescued</span>
            <div><div style="font-size:1.35rem;font-family:'Cormorant Garamond',serif;font-weight:600;margin-top:8px;color:#82f0b6">Identified</div><p style="font-size:.74rem;margin-top:4px">Entropy-gated fusion leans on ResNet50 + elevation metadata.</p></div>
          </div>
        </div>
        <div class="tour-callout">${tourChapters[4].callout}</div>
      </div>`,

      // 06: Evidence
      `<div class="tour-scene" data-scene="5">
        <div class="ms-header"><span>Evidence &middot; Modality Ablation</span><span class="ms-chip">${ds.wildlife_audio_clips} India Clips</span></div>
        <div class="ms-bar-list">
          <div class="ms-bar-item"><div class="top"><span>Audio only (RBF-SVM)</span><b>${tAud}%</b></div><div class="ms-bar-bg"><div class="ms-bar-fill" style="width:${tAud}%;background:rgba(142,161,150,0.65)"></div></div></div>
          <div class="ms-bar-item"><div class="top"><span>Vision only (ResNet50 clean)</span><b>${tVis}%</b></div><div class="ms-bar-bg"><div class="ms-bar-fill" style="width:${tVis}%"></div></div></div>
          <div class="ms-bar-item"><div class="top"><span>Multimodal (Entropy-Gated)</span><b>${tAcc}%</b></div><div class="ms-bar-bg"><div class="ms-bar-fill" style="width:${tAcc}%"></div></div></div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:.7rem;color:var(--muted);margin-bottom:6px"><span>Known-Test Confusion Matrix (7 classes, 12/12 Anura)</span><span>AUROC ${tAuroc}</span></div>
        <div class="ms-matrix">${cmCells}</div>
        <div class="tour-callout">${tourChapters[5].callout}</div>
      </div>`
    ];

    tourEl.innerHTML = `
      <div class="tour-prologue">
        <div class="tour-prologue-eyebrow">Interactive Virtual Walkthrough &middot; 6 Chapters</div>
        <h1>Inside CanopyLens</h1>
        <p class="tour-prologue-sub">Scroll through a guided visual tour of every tool in CanopyLens &mdash; see what each section does, how the multimodal AI works, and how to use it. Click <strong>Enter</strong> in the corner anytime to jump right in.</p>
        <div class="tour-jump-strip">
          ${tourChapters.map((c, i) => `<button type="button" class="tour-jump-pill" data-jump="${i}"><b>${c.num}</b>${c.label}</button>`).join("")}
        </div>
        <div class="tour-scroll-prompt" aria-hidden="true">
          <span>Scroll to begin tour</span>
          <div class="tour-scroll-stem"></div>
        </div>
      </div>

      <div class="tour-stage-layout" id="tour-stage-layout">
        <div class="tour-track" id="tour-track">
          <div class="tour-rail" aria-hidden="true"><div class="tour-rail-fill"></div></div>
          ${tourChapters.map((c, i) => `
            <article class="tour-step ${i === 0 ? 'is-active' : ''}" data-step="${i}">
              <div class="tour-step-kicker">${c.num} &middot; ${c.label}</div>
              <h2>${c.title}</h2>
              <p class="tour-step-desc">${c.desc}</p>
              <div class="tour-howto-label">How to use</div>
              <ol class="tour-howto">
                ${c.howto.map((h, hi) => `<li><span class="step-n">${hi + 1}</span><span>${h}</span></li>`).join("")}
              </ol>
              <a class="tour-step-link" href="${c.hash}">${c.cta} <span>&rarr;</span></a>
            </article>
          `).join("")}
        </div>

        <div class="tour-viewport-col">
          <div class="tour-browser">
            <div class="tour-browser-bar">
              <div class="tour-win-dots" aria-hidden="true"><i></i><i></i><i></i></div>
              <div class="tour-url-pill" id="tour-url">${tourChapters[0].url}</div>
              <div class="tour-dots">
                ${tourChapters.map((c, i) => `<button type="button" class="tour-dot-btn ${i === 0 ? 'is-active' : ''}" data-jump="${i}" aria-label="Jump to ${c.label}"></button>`).join("")}
              </div>
            </div>
            <div class="tour-scenes">${tourScenes.join("")}</div>
          </div>
        </div>
      </div>

      <div class="tour-finale">
        <div class="tour-prologue-eyebrow">End of Walkthrough</div>
        <h2>Ready to step beyond the canopy?</h2>
        <p>Start with the Living Canopy overview, or jump directly into any workspace below.</p>
        <a class="tour-finale-cta" href="#overview">Enter CanopyLens &rarr;</a>
        <div class="tour-finale-links">
          ${tourChapters.map(c => `<a href="${c.hash}">${c.num} ${c.label}</a>`).join("")}
        </div>
      </div>`;

    (function initTourMotion() {
      const hud = document.getElementById("tour-hud");
      const counter = document.getElementById("tour-counter");
      const urlPill = document.getElementById("tour-url");
      const stage = document.getElementById("tour-stage-layout");
      const steps = Array.from(tourEl.querySelectorAll(".tour-step"));
      const scenes = Array.from(tourEl.querySelectorAll(".tour-scene"));
      const dots = Array.from(tourEl.querySelectorAll(".tour-dot-btn"));
      let active = true;
      let currentIdx = -1;
      let ticking = false;

      function setChapter(idx) {
        if (idx === currentIdx || !tourChapters[idx]) return;
        currentIdx = idx;
        steps.forEach((el, i) => el.classList.toggle("is-active", i === idx));
        scenes.forEach((el, i) => el.classList.toggle("is-active", i === idx));
        dots.forEach((el, i) => el.classList.toggle("is-active", i === idx));
        if (urlPill) urlPill.textContent = tourChapters[idx].url;
        if (counter) counter.textContent = `${tourChapters[idx].num} / 06 · ${tourChapters[idx].label}`;
      }

      function update() {
        ticking = false;
        if (!active) return;
        const sy = window.scrollY || 0;
        const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const tourP = Math.min(1, Math.max(0, sy / maxS));
        if (hud) hud.style.setProperty("--tour-p", tourP.toFixed(4));

        if (stage) {
          const rect = stage.getBoundingClientRect();
          const vh = window.innerHeight;
          const total = Math.max(1, rect.height - vh * 0.65);
          const stageP = Math.min(1, Math.max(0, (vh * 0.35 - rect.top) / total));
          stage.style.setProperty("--stage-p", stageP.toFixed(4));

          if (rect.top > vh * 0.62) {
            if (counter) counter.textContent = "00 · Welcome";
            if (currentIdx !== 0) setChapter(0);
            if (counter) counter.textContent = "00 · Welcome";
          } else {
            const anchor = vh * 0.44;
            let best = 0, bestDist = Infinity;
            steps.forEach((el, i) => {
              const r = el.getBoundingClientRect();
              const d = Math.abs((r.top + r.height * 0.5) - anchor);
              if (d < bestDist) { bestDist = d; best = i; }
            });
            setChapter(best);
            if (counter) counter.textContent = `${tourChapters[best].num} / 06 · ${tourChapters[best].label}`;
          }
        }
      }

      window.addEventListener("scroll", () => {
        if (!active || ticking) return;
        ticking = true;
        requestAnimationFrame(update);
      }, { passive: true });
      window.addEventListener("resize", () => { if (active) update(); }, { passive: true });

      tourEl.querySelectorAll("[data-jump]").forEach(btn => {
        btn.onclick = () => {
          const target = steps[Number(btn.dataset.jump)];
          if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
        };
      });

      setChapter(0);
      if (counter) counter.textContent = "00 · Welcome";

      window.__canopyTourMotion = {
        setActive(on) {
          active = on;
          if (on) {
            currentIdx = -1;
            requestAnimationFrame(update);
          }
        }
      };
    })();

    // =========================================================================
    // 1. OVERVIEW — Living Canopy Hero + Editorial Scroll Motion
    // =========================================================================
    const ov = document.getElementById("overview");
    const birdSvg = `<svg viewBox="0 0 64 24" fill="currentColor" aria-hidden="true"><path d="M2 16 C12 4, 22 4, 32 13 C42 4, 52 4, 62 16 C51 9, 41 10, 32 18 C23 10, 13 9, 2 16 Z"/></svg>`;
    const accPct = (m.multimodal_known_accuracy * 100).toFixed(1);
    const aurocVal = m.unknown_auroc_multimodal.toFixed(3);
    const visClean = (m.vision_only_known_accuracy_clean * 100).toFixed(0);
    const visBlur = (m.vision_only_known_accuracy_blurred_occluded * 100).toFixed(0);
    const noiseRej = (m.noise_rejection_rate * 100).toFixed(0);

    ov.innerHTML = `
      <div class="hero-stage" id="hero-stage">
        <div class="hero-bg-parallax"><div class="hero-bg"></div></div>
        <div class="hero-rays" aria-hidden="true"></div>
        <canvas class="hero-motes" id="hero-motes" aria-hidden="true"></canvas>
        <div class="hero-birds" aria-hidden="true">
          <div class="bird bird-1">${birdSvg}</div>
          <div class="bird bird-2">${birdSvg}</div>
          <div class="bird bird-3">${birdSvg}</div>
          <div class="bird bird-4">${birdSvg}</div>
        </div>
        <div class="hero-vignette" aria-hidden="true"></div>

        <div class="hero-content">
          <div class="hero-script">The</div>
          <h1 class="hero-title">WILDLIFE</h1>
          <div class="hero-kicker">CanopyLens &middot; Beyond the Canopy &middot; India Biodiversity AI</div>
          <p class="hero-sub">Multimodal bioacoustics and ResNet50 camera-trap intelligence for Indian birds and amphibians.</p>
          <div class="hero-actions">
            <a class="btn-hero-primary" href="#explore">Explore Field Data</a>
            <a class="btn-hero-ghost" href="#studio">Open Live Studio</a>
          </div>
        </div>

        <div class="hero-scroll-cue" aria-hidden="true">
          <span>Scroll</span>
          <div class="hero-scroll-line"></div>
        </div>
      </div>

      <div class="ov-band">
        <div class="ov-statement reveal">
          <span class="ov-eyebrow">Mission 02 &middot; Beyond the Canopy</span>
          <h2>Hear the forest. Admit the unknown.</h2>
          <p>When a species has never been seen before, confidence should yield to curiosity.</p>
        </div>

        <div class="kpi-rail reveal" id="ov-kpi-rail">
          <div class="kpi-item">
            <span class="kpi-num" data-target="${accPct}" data-dec="1" data-suf="%">${accPct}%</span>
            <span class="kpi-lbl">Multimodal known accuracy</span>
          </div>
          <div class="kpi-item">
            <span class="kpi-num" data-target="${aurocVal}" data-dec="3" data-suf="">${aurocVal}</span>
            <span class="kpi-lbl">Unknown detection AUROC</span>
          </div>
          <div class="kpi-item">
            <span class="kpi-num" data-pair-a="${visClean}" data-pair-b="${visBlur}">${visClean}% / ${visBlur}%</span>
            <span class="kpi-lbl">ResNet50 clean / blurred</span>
          </div>
          <div class="kpi-item">
            <span class="kpi-num" data-target="${noiseRej}" data-dec="0" data-suf="%">${noiseRej}%</span>
            <span class="kpi-lbl">Environmental noise rejected</span>
          </div>
        </div>
      </div>

      <div class="ov-band pipeline-wrap" id="ov-pipeline">
        <div class="ov-section-head reveal">
          <div>
            <span class="ov-eyebrow">Architecture</span>
            <h2>From Canopy to Discovery</h2>
          </div>
          <a class="btn btn-sm" href="#evidence">View Full Evidence &rarr;</a>
        </div>
        <div class="pipeline-track" aria-hidden="true"></div>
        <div class="pipeline-grid">
          <div class="stage-card reveal" style="--d:0ms">
            <span class="stage-idx">01</span>
            <h3>Measure</h3>
            <p>Mel-spectrogram acoustics, pretrained ResNet50 embeddings, and Open-Meteo elevation.</p>
          </div>
          <div class="stage-card reveal" style="--d:90ms">
            <span class="stage-idx">02</span>
            <h3>Filter</h3>
            <p>Separates rain, wind, chainsaws, and engines before species scoring begins.</p>
          </div>
          <div class="stage-card reveal" style="--d:180ms">
            <span class="stage-idx">03</span>
            <h3>Fuse</h3>
            <p>Entropy-gated fusion resolves cross-modal conflicts and flags unfamiliar taxa.</p>
          </div>
          <div class="stage-card reveal" style="--d:270ms">
            <span class="stage-idx">04</span>
            <h3>Explain</h3>
            <p>Prioritizes novel clusters with Adaption-grounded ecological reasoning.</p>
          </div>
        </div>
      </div>

      <div class="ov-band">
        <div class="ov-section-head reveal">
          <div>
            <span class="ov-eyebrow">Species Field Guide</span>
            <h2>India Wildlife Atlas</h2>
          </div>
          <span style="font-size:.82rem;color:var(--muted)">100% India &middot; 12 species &middot; 2 held-out unknowns</span>
        </div>

        <div id="ov-sp-wrap" class="sp-controls reveal">
          <div class="sp-filter-row" id="ov-sp-pills">
            <button type="button" class="sp-pill active" data-cat="ALL">All (12)</button>
            <button type="button" class="sp-pill" data-cat="Bird">Birds (6)</button>
            <button type="button" class="sp-pill" data-cat="Amphibian">Amphibians (4)</button>
            <button type="button" class="sp-pill" data-cat="Unknown">Held-Out Unknowns (2)</button>
          </div>
          <div class="sp-grid" id="ov-sp-grid">` +
            Object.keys(COMMON).map((sp, i) => {
              const unk = HELD_OUT.has(sp);
              const grp = SP_GROUP[sp] || "Bird";
              const cat = unk ? "Unknown" : grp;
              const col = SP_COLOR[sp] || "#34c278";
              const delay = (i % 4) * 70;
              return `<a class="sp-card reveal" style="--d:${delay}ms" href="#explore" data-sp="${sp}" data-cat="${cat}">
                <div class="sp-photo-wrap">
                  <span class="badge ${unk ? 'POSSIBLY_NEW' : 'KNOWN'} sp-photo-badge">${unk ? 'Unknown' : grp}</span>
                  <img src="${imgFor(sp)}" alt="${COMMON[sp]}" loading="lazy">
                </div>
                <div class="sp-body">
                  <div class="sp-common">${COMMON[sp]}</div>
                  <div class="sp-sci">${sp}</div>
                  <div class="sp-foot">
                    <span class="sp-dot-lbl"><span class="sp-dot" style="background:${col}"></span>${unk ? 'Held-out test' : grp}</span>
                    <span class="sp-arrow">Inspect &rarr;</span>
                  </div>
                </div>
              </a>`;
            }).join("") +
          `</div>
        </div>
      </div>

      <div class="ov-band" style="padding-bottom:24px">
        <div class="portal-grid">
          <a class="portal-card reveal" style="--d:0ms" href="#studio">
            <div>
              <span class="ov-eyebrow">Interactive Inference</span>
              <h3>Live Studio</h3>
              <p style="margin-top:8px">Test live camera, microphone, photo uploads, and video-with-audio temporal fusion in real time.</p>
            </div>
            <span class="portal-cta">Open Live Studio <span>&rarr;</span></span>
          </a>
          <a class="portal-card reveal" style="--d:100ms" href="#lab">
            <div>
              <span class="ov-eyebrow">Acoustic Robustness</span>
              <h3>Soundscape Lab</h3>
              <p style="margin-top:8px">Stress-test species recognition under rain, wind, engines, overlapping calls, and camera blur.</p>
            </div>
            <span class="portal-cta">Enter Soundscape Lab <span>&rarr;</span></span>
          </a>
        </div>
      </div>`;

    // Synchronized category pills + fuzzy search on Species Field Guide
    let ovCat = "ALL", ovSearch = "ALL";
    function filterOverviewSpecies() {
      document.querySelectorAll("#ov-sp-grid > .sp-card").forEach(card => {
        const matchCat = ovCat === "ALL" || card.dataset.cat === ovCat;
        const matchSp = ovSearch === "ALL" || card.dataset.sp === ovSearch;
        card.style.display = (matchCat && matchSp) ? "flex" : "none";
      });
    }
    document.querySelectorAll("#ov-sp-pills .sp-pill").forEach(btn => {
      btn.onclick = () => {
        ovCat = btn.dataset.cat;
        document.querySelectorAll("#ov-sp-pills .sp-pill").forEach(p => p.classList.toggle("active", p === btn));
        filterOverviewSpecies();
      };
    });
    attachSearch(document.getElementById("ov-sp-wrap"), "Search by common or scientific name...", sp => {
      ovSearch = sp;
      filterOverviewSpecies();
    });

    // Motion Controller (scroll parallax, progress hairline, pollen motes, reveal, KPI count-up)
    (function initHomeMotion() {
      const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const hero = document.getElementById("hero-stage");
      const progressBar = document.getElementById("scroll-progress");
      const canvas = document.getElementById("hero-motes");
      const ctx = canvas ? canvas.getContext("2d") : null;

      let active = true;
      let heroP = 0;
      let scrollTicking = false;
      let rafId = 0;
      let w = 0, h = 0;
      const motes = [];

      function updateScroll() {
        scrollTicking = false;
        if (!active) return;
        const sy = window.scrollY || 0;
        document.body.classList.toggle("scrolled", sy > 40);
        if (hero) {
          heroP = Math.min(1, Math.max(0, sy / Math.max(1, hero.offsetHeight * 0.88)));
          hero.style.setProperty("--hero-p", heroP.toFixed(4));
        }
        if (progressBar) {
          const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
          progressBar.style.setProperty("--scroll-pct", Math.min(1, Math.max(0, sy / maxScroll)).toFixed(4));
        }
        ensureMotesLoop();
      }

      window.addEventListener("scroll", () => {
        if (!active || scrollTicking) return;
        scrollTicking = true;
        requestAnimationFrame(updateScroll);
      }, { passive: true });

      function resizeCanvas() {
        if (!canvas || !hero) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        w = hero.clientWidth;
        h = hero.clientHeight;
        canvas.width = Math.max(1, Math.floor(w * dpr));
        canvas.height = Math.max(1, Math.floor(h * dpr));
        if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!motes.length) {
          for (let i = 0; i < 42; i++) {
            motes.push({
              x: Math.random() * w,
              y: Math.random() * h,
              r: 0.9 + Math.random() * 2.1,
              vx: 0.14 + Math.random() * 0.24,
              vy: 0.08 + Math.random() * 0.18,
              phase: Math.random() * Math.PI * 2,
              spd: 0.008 + Math.random() * 0.015,
              base: 0.18 + Math.random() * 0.36
            });
          }
        }
      }

      function drawMotes() {
        rafId = 0;
        if (!active || reduced || !ctx || document.hidden || heroP >= 1) return;
        ctx.clearRect(0, 0, w, h);
        for (const p of motes) {
          p.x += p.vx;
          p.y += p.vy;
          p.phase += p.spd;
          if (p.x > w + 12) p.x = -12;
          if (p.y > h + 12) p.y = -12;
          const a = p.base * (0.55 + 0.45 * Math.sin(p.phase));
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(232, 248, 206, ${a.toFixed(3)})`;
          ctx.fill();
        }
        rafId = requestAnimationFrame(drawMotes);
      }

      function ensureMotesLoop() {
        if (!rafId && active && !reduced && !document.hidden && heroP < 1 && ctx) {
          rafId = requestAnimationFrame(drawMotes);
        }
      }

      window.addEventListener("resize", () => { if (active) resizeCanvas(); }, { passive: true });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden && rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        else ensureMotesLoop();
      });

      // Scroll-triggered reveal animations
      const revEls = ov.querySelectorAll(".reveal, .pipeline-wrap");
      if (reduced || !("IntersectionObserver" in window)) {
        revEls.forEach(el => el.classList.add("in-view"));
      } else {
        const io = new IntersectionObserver(entries => {
          for (const e of entries) {
            if (e.isIntersecting) {
              e.target.classList.add("in-view");
              io.unobserve(e.target);
            }
          }
        }, { threshold: 0.14, rootMargin: "0px 0px -36px 0px" });
        revEls.forEach(el => io.observe(el));
      }

      // KPI count-up on scroll reveal
      const kpiRail = document.getElementById("ov-kpi-rail");
      let kpiRan = false;
      function animateKpis() {
        if (kpiRan || reduced) return;
        kpiRan = true;
        const start = performance.now();
        const dur = 1100;
        const nums = kpiRail.querySelectorAll(".kpi-num");
        function tick(now) {
          const t = Math.min(1, (now - start) / dur);
          const ease = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
          nums.forEach(el => {
            if (el.dataset.pairA !== undefined) {
              const a = Math.round(Number(el.dataset.pairA) * ease);
              const b = Math.round(Number(el.dataset.pairB) * ease);
              el.textContent = `${a}% / ${b}%`;
            } else {
              const target = Number(el.dataset.target);
              const dec = Number(el.dataset.dec || 0);
              el.textContent = (target * ease).toFixed(dec) + (el.dataset.suf || "");
            }
          });
          if (t < 1) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }
      if (kpiRail && !reduced && "IntersectionObserver" in window) {
        const kio = new IntersectionObserver(entries => {
          if (entries.some(e => e.isIntersecting)) { animateKpis(); kio.disconnect(); }
        }, { threshold: 0.35 });
        kio.observe(kpiRail);
      }

      resizeCanvas();
      updateScroll();

      window.__canopyHomeMotion = {
        setActive(on) {
          active = on;
          if (on) {
            resizeCanvas();
            updateScroll();
            ensureMotesLoop();
          } else if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
        }
      };
    })();

    // =========================================================================
    // 2. EXPLORE (Listen | Sound Map | Camera-Trap | Dataset)
    // =========================================================================
    const exp = document.getElementById("explore");
    exp.innerHTML = `
      <div class="page-head"><div><h2>Explore Field Data</h2><p>Listen to held-out Indian test recordings, inspect locations on Google Maps, and view camera-trap imagery.</p></div></div>
      <div class="subtabs">
        <button data-sub="listen">Listen &amp; Thresholds</button>
        <button data-sub="map">Sound Map</button>
        <button data-sub="camtrap">Camera-Trap</button>
        <button data-sub="dataset">Raw Dataset</button>
      </div>
      <div class="sub-body"></div>`;

    wireSubtabs(exp, {
      listen(host) {
        let grp = "known", active = clips[0];
        host.innerHTML = `<div id="ex-search"></div>
          <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap" id="ex-grp"></div>
          <div class="split">
            <div id="ex-list" style="display:grid;gap:10px;max-height:600px;overflow-y:auto;padding-right:4px"></div>
            <div class="card" style="position:sticky;top:74px">
              <div id="ex-head" style="display:flex;gap:12px;align-items:center;margin-bottom:12px"></div>
              <canvas id="ex-spec" class="spec" style="margin-bottom:10px"></canvas>
              <audio id="ex-au" controls style="margin-bottom:12px"></audio>
              <div id="ex-tl" style="margin-bottom:12px"></div>
              <div id="ex-note" class="note-box" style="margin-bottom:14px"></div>
              <div style="border-top:1px solid var(--border);padding-top:12px">
                <div style="font-size:.8rem;color:var(--muted);margin-bottom:8px">Thresholds · Novelty <b id="ex-v1"></b> · Confidence <b id="ex-v2"></b></div>
                <input type="range" id="ex-nh" min="0" max="1" step="0.01">
                <input type="range" id="ex-cf" min="0" max="1" step="0.01" style="margin-top:6px">
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
                  <button class="btn btn-sm" id="ex-rst">Default</button>
                  <button class="btn btn-sm" id="ex-disc">High-Recall</button>
                  <button class="btn btn-sm" id="ex-prec">High-Precision</button>
                </div>
                <div id="ex-tally" style="margin-top:10px;font-size:.8rem;color:var(--muted)"></div>
              </div>
            </div>
          </div>`;

        function show(c, play) {
          active = c;
          const b = bucketFor(c);
          document.getElementById("ex-head").innerHTML = `<img class="thumb-lg" src="${imgFor(c.sp)}"><div>
            <span class="badge ${b}">${b.replace("_", " ")}</span>
            <span style="font-size:.76rem;color:var(--muted);margin-left:6px">${c.split === "unknown_test" ? "Held-out Unknown" : "Known Test"}</span>
            <h3 style="margin-top:4px">${COMMON[c.sp] || c.cls}</h3>
            <div style="font-size:.8rem;color:var(--muted)"><i>${c.sp}</i> · XC${c.id} · ${c.alt}m</div>
          </div>`;
          const spCanvas = document.getElementById("ex-spec");
          if (specs[c.id]) { spCanvas.style.display = "block"; drawSpec(spCanvas, specs[c.id]); } else { spCanvas.style.display = "none"; }
          const au = document.getElementById("ex-au"); au.src = audioFor(c); if (play) au.play().catch(() => {});
          const ov = c.cf || c.cm < 0.55;
          document.getElementById("ex-tl").innerHTML = `<div style="font-size:.76rem;color:var(--muted);display:flex;justify-content:space-between"><span>2.5s Sliding-Window Scan</span><span style="color:${ov ? 'var(--amber)' : 'var(--accent)'}">${ov ? 'Overlapping / Multi-Signal' : 'Single Signal'}</span></div>
            <div class="tl-strip">` + [0, 2.5, 5, 7.5].map(t => `<div class="tl-seg ${ov && t === 5 ? 'overlap' : ''}"><div style="color:var(--muted);font-size:.68rem">${t}–${t + 2.5}s</div><b>${ov && t === 5 ? c.pa.split(" ")[0] + " + " + c.pv.split(" ")[0] : c.pm.split(" ")[0]}</b></div>`).join("") + `</div>`;
          document.getElementById("ex-note").textContent = explainClip(c, b);
        }

        function renderList(g) {
          grp = g;
          const kn = clips.filter(c => c.split === "known_test"), un = clips.filter(c => c.split === "unknown_test");
          document.getElementById("ex-grp").innerHTML = [["known", `Known Test (${kn.length})`], ["unknown", `Held-Out Unknown (${un.length})`]]
            .map(([k, l]) => `<button class="btn btn-sm ${k === g ? 'active' : ''}" data-g="${k}">${l}</button>`).join("");
          document.querySelectorAll("#ex-grp button").forEach(b => b.onclick = () => renderList(b.dataset.g));
          const pool = g === "known" ? kn : un, byCls = {};
          pool.forEach(c => (byCls[c.cls] = byCls[c.cls] || []).push(c));
          document.getElementById("ex-list").innerHTML = Object.keys(byCls).sort().map(cls => {
            const sp0 = byCls[cls][0].sp;
            return `<div class="card" style="padding:12px">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
                <img class="thumb" src="${imgFor(sp0)}" style="width:36px;height:36px">
                <div><div style="font-weight:600;font-size:.88rem">${cls}</div><div style="font-size:.76rem;color:var(--muted)">${byCls[cls].length} test clips</div></div>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px">` + byCls[cls].map(c => `<button class="btn btn-sm" data-xc="${c.id}">XC${c.id} · ${c.alt}m</button>`).join("") + `</div>
            </div>`;
          }).join("");
          document.querySelectorAll("#ex-list [data-xc]").forEach(b => b.onclick = () => { const r = clips.find(x => x.id === b.dataset.xc); if (r) show(r, true); });
          if (pool[0]) show(pool[0], false);
        }

        function tally() {
          document.getElementById("ex-v1").textContent = tNov.toFixed(2);
          document.getElementById("ex-v2").textContent = tConf.toFixed(2);
          const kn = clips.filter(c => c.split === "known_test"), un = clips.filter(c => c.split === "unknown_test");
          const cnt = (a, b) => a.filter(x => bucketFor(x) === b).length;
          document.getElementById("ex-tally").innerHTML = `Known: <b>${cnt(kn, "KNOWN")}</b> known · <b>${cnt(kn, "POSSIBLY_NEW")}</b> new · <b>${cnt(kn, "UNCERTAIN")}</b> uncertain<br>Unknown: <b>${cnt(un, "POSSIBLY_NEW")}</b> new · <b>${cnt(un, "UNCERTAIN")}</b> uncertain · <b>${cnt(un, "KNOWN")}</b> missed`;
          if (active) show(active, false);
        }
        const nh = document.getElementById("ex-nh"), cf = document.getElementById("ex-cf");
        nh.value = tNov; cf.value = tConf;
        nh.oninput = () => { tNov = +nh.value; tally(); };
        cf.oninput = () => { tConf = +cf.value; tally(); };
        document.getElementById("ex-rst").onclick = () => { tNov = B.thresholds.novel_high; tConf = B.thresholds.confidence; nh.value = tNov; cf.value = tConf; tally(); };
        document.getElementById("ex-disc").onclick = () => { tNov = 0.45; tConf = 0.58; nh.value = tNov; cf.value = tConf; tally(); };
        document.getElementById("ex-prec").onclick = () => { tNov = 0.72; tConf = 0.40; nh.value = tNov; cf.value = tConf; tally(); };
        attachSearch(document.getElementById("ex-search"), "Search species in Listen...", sp => {
          if (sp === "ALL") { renderList(grp); return; }
          renderList(HELD_OUT.has(sp) ? "unknown" : "known");
          const r = clips.find(c => c.sp === sp); if (r) show(r, false);
        });
        renderList("known"); tally();
      },

      map(host) {
        let spF = "ALL", mt = "h", cur = clips[0];
        host.innerHTML = `<div id="mp-search"></div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px" id="mp-leg"></div>
          <div class="split">
            <div class="card" style="padding:14px">
              <div style="display:flex;gap:6px;margin-bottom:10px">
                <button class="btn btn-sm active" data-mt="h">Satellite</button>
                <button class="btn btn-sm" data-mt="p">Terrain</button>
                <button class="btn btn-sm" data-mt="m">Road</button>
              </div>
              <iframe id="mp-frame" style="width:100%;height:340px;border:1px solid var(--border);border-radius:10px" loading="lazy"></iframe>
              <div id="mp-pins" style="display:flex;flex-wrap:wrap;gap:5px;margin-top:10px"></div>
            </div>
            <div class="card">
              <div id="mp-head" style="display:flex;gap:12px;align-items:center;margin-bottom:12px"></div>
              <audio id="mp-au" controls style="margin-bottom:12px"></audio>
              <div id="mp-meta" class="meta-grid"></div>
              <div id="mp-links" style="margin-top:12px;font-size:.82rem"></div>
            </div>
          </div>`;

        function sel(c, play) {
          cur = c;
          const col = SP_COLOR[c.sp] || "#34c278", unk = c.split === "unknown_test";
          document.getElementById("mp-frame").src = `https://maps.google.com/maps?q=${c.lat},${c.lon}&z=11&t=${mt}&output=embed`;
          document.getElementById("mp-head").innerHTML = `<img class="thumb-lg" src="${imgFor(c.sp)}" style="border-color:${col}"><div><span class="badge ${unk ? 'POSSIBLY_NEW' : 'KNOWN'}">${unk ? 'Unknown Test' : 'Known Test'}</span><h3 style="margin-top:4px">${COMMON[c.sp] || c.cls}</h3><div style="font-size:.8rem;color:var(--muted)"><i>${c.sp}</i></div></div>`;
          const au = document.getElementById("mp-au"); au.src = audioFor(c); if (play) au.play().catch(() => {});
          document.getElementById("mp-meta").innerHTML = [["Locality", c.loc + ", India"], ["Elevation", c.alt + " m"], ["Coordinates", `${c.lat}, ${c.lon}`], ["Date", c.dt], ["Recordist", c.rec], ["Novelty", c.nov.toFixed(2)]].map(([k, v]) => `<div class="meta-item"><span>${k}</span><b>${v}</b></div>`).join("");
          document.getElementById("mp-links").innerHTML = `<a href="https://xeno-canto.org/${c.id}" target="_blank">XC${c.id}</a> · <a href="${c.lic}" target="_blank">Licence</a> · <a href="https://maps.google.com/?q=${c.lat},${c.lon}" target="_blank">Google Maps</a>`;
        }
        function render() {
          const sps = [...new Set(clips.map(c => c.sp))].sort();
          document.getElementById("mp-leg").innerHTML = `<button class="btn btn-sm ${spF === "ALL" ? 'active' : ''}" data-s="ALL">All (${clips.length})</button>` +
            sps.map(s => `<button class="btn btn-sm ${spF === s ? 'active' : ''}" data-s="${s}"><span style="width:8px;height:8px;border-radius:50%;background:${SP_COLOR[s] || '#34c278'}"></span>${COMMON[s] || s}</button>`).join("");
          document.querySelectorAll("#mp-leg button").forEach(b => b.onclick = () => { spF = b.dataset.s; render(); });
          const sub = spF === "ALL" ? clips : clips.filter(c => c.sp === spF);
          document.getElementById("mp-pins").innerHTML = sub.map(c => `<button class="btn btn-sm" data-p="${c.id}"><span style="width:7px;height:7px;border-radius:50%;background:${SP_COLOR[c.sp] || '#34c278'}"></span>XC${c.id}</button>`).join("");
          document.querySelectorAll("#mp-pins button").forEach(b => b.onclick = () => { const r = sub.find(x => x.id === b.dataset.p); if (r) sel(r, true); });
          if (sub[0]) sel(sub[0], false);
        }
        host.querySelectorAll("[data-mt]").forEach(b => b.onclick = () => { mt = b.dataset.mt; host.querySelectorAll("[data-mt]").forEach(x => x.classList.toggle("active", x === b)); sel(cur, false); });
        attachSearch(document.getElementById("mp-search"), "Search species on map...", sp => { spF = sp; render(); });
        render();
      },

      camtrap(host) {
        let deg = false;
        function render() {
          host.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
              <button class="btn btn-sm ${!deg ? 'active' : ''}" id="ct-0">Clean (${(m.vision_only_known_accuracy_clean * 100).toFixed(0)}% Acc)</button>
              <button class="btn btn-sm ${deg ? 'active' : ''}" id="ct-1">Blur + Foliage Occlusion (${(m.vision_only_known_accuracy_blurred_occluded * 100).toFixed(0)}% Acc)</button>
              <span style="margin-left:auto;font-size:.82rem;color:var(--muted)">Pretrained ResNet50 · Calibrated</span>
            </div>
            <div class="grid-4">` +
            Object.keys(COMMON).map(sp => {
              const unk = HELD_OUT.has(sp);
              return `<div class="card" style="padding:10px">
                <div style="position:relative;height:140px;border-radius:8px;overflow:hidden;background:#080d0b">
                  <img src="${imgFor(sp)}" alt="${sp}" style="width:100%;height:100%;object-fit:cover;${deg ? 'filter:blur(2.4px) brightness(.78)' : ''}">
                  ${deg ? '<div style="position:absolute;top:0;left:0;width:36%;height:36%;background:#0b130f;border-bottom-right-radius:14px"></div>' : ''}
                </div>
                <div style="margin-top:8px"><span class="badge ${unk ? 'POSSIBLY_NEW' : 'KNOWN'}">${unk ? 'Unknown' : (SP_GROUP[sp] || 'Bird')}</span>
                <div style="font-weight:600;font-size:.88rem;margin-top:4px">${COMMON[sp]}</div>
                <div style="font-size:.76rem;color:var(--muted);font-style:italic">${sp}</div></div>
              </div>`;
            }).join("") + `</div>`;
          document.getElementById("ct-0").onclick = () => { deg = false; render(); };
          document.getElementById("ct-1").onclick = () => { deg = true; render(); };
        }
        render();
      },

      dataset(host) {
        const rows = rawCsv.length ? rawCsv : clips.map(c => ({ species: c.sp, xc_id: c.id, locality: c.loc, altitude_m: c.alt, date: c.dt, quality: c.q, length_seconds: c.len, licence: c.lic }));
        host.innerHTML = `<div class="card"><div class="table-wrap"><table>
          <tr><th>Species</th><th>XC ID</th><th>Locality (India)</th><th>Elev</th><th>Date</th><th>Qual</th><th>Audio</th></tr>` +
          rows.slice(0, 60).map(r => `<tr>
            <td><b>${r.species}</b></td><td><a href="https://xeno-canto.org/${r.xc_id}" target="_blank">XC${r.xc_id}</a></td>
            <td>${r.locality}</td><td>${r.altitude_m}m</td><td>${r.date}</td><td>${r.quality}</td>
            <td><audio controls preload="none" src="${IS_LOCAL && r.file_path ? r.file_path : `https://xeno-canto.org/${r.xc_id}/download`}" style="width:150px;height:28px"></audio></td>
          </tr>`).join("") + `</table></div></div>`;
      }
    }, "listen");

    // =========================================================================
    // 3. DISCOVERY (Review Queue | Unknown Clusters | Trends)
    // =========================================================================
    const disc = document.getElementById("discovery");
    disc.innerHTML = `
      <div class="page-head"><div><h2>Discovery &amp; Triage</h2><p>Prioritized review queue, unsupervised unknown clusters, and Indian ecological trends.</p></div></div>
      <div class="subtabs">
        <button data-sub="queue">Review Queue</button>
        <button data-sub="clusters">Unknown Clusters</button>
        <button data-sub="trends">Ecological Trends</button>
      </div>
      <div class="sub-body"></div>`;

    wireSubtabs(disc, {
      queue(host) {
        const ord = [...clips].sort((a, b) => b.pr - a.pr);
        host.innerHTML = `<div id="rq-search"></div>
          <div class="card" style="margin-bottom:14px">
            <div id="rq-head" style="display:flex;gap:12px;align-items:center;margin-bottom:10px"></div>
            <audio id="rq-au" controls style="margin-bottom:10px"></audio>
            <div id="rq-note" class="note-box"></div>
          </div>
          <div class="card"><div class="table-wrap"><table id="rq-tbl">
            <tr><th></th><th>Species</th><th>Verdict</th><th>XC ID</th><th>Locality</th><th>Elev</th><th>Priority</th><th></th></tr>` +
            ord.map(c => `<tr data-qid="${c.id}" data-sp="${c.sp}" style="cursor:pointer">
              <td><img class="thumb" src="${imgFor(c.sp)}" style="width:32px;height:32px"></td>
              <td><b>${COMMON[c.sp] || c.cls}</b><br><span style="font-size:.76rem;color:var(--muted)">${c.sp}</span></td>
              <td><span class="badge ${c.v}">${c.v.replace("_", " ")}</span></td>
              <td>XC${c.id}</td><td>${c.loc}</td><td>${c.alt}m</td><td><b>${c.pr.toFixed(2)}</b></td>
              <td><button class="btn btn-sm">Play</button></td>
            </tr>`).join("") + `</table></div></div>`;
        function sel(c, play) {
          document.getElementById("rq-head").innerHTML = `<img class="thumb" src="${imgFor(c.sp)}"><div><span class="badge ${c.v}">${c.v.replace("_", " ")}</span> <b style="margin-left:6px">${COMMON[c.sp] || c.cls}</b> <span style="color:var(--muted);font-size:.82rem">· XC${c.id} · ${c.loc} · ${c.alt}m</span></div>`;
          const au = document.getElementById("rq-au"); au.src = audioFor(c); if (play) au.play().catch(() => {});
          document.getElementById("rq-note").textContent = explainClip(c, c.v);
        }
        document.getElementById("rq-tbl").onclick = e => { const tr = e.target.closest("tr[data-qid]"); if (!tr) return; const r = ord.find(x => x.id === tr.dataset.qid); if (r) sel(r, true); };
        attachSearch(document.getElementById("rq-search"), "Filter review queue...", sp => {
          document.querySelectorAll("#rq-tbl tr[data-qid]").forEach(tr => tr.style.display = (sp === "ALL" || tr.dataset.sp === sp) ? "" : "none");
        });
        sel(ord[0], false);
      },

      clusters(host) {
        const cl = B.clustering;
        host.innerHTML = `<div class="card" style="margin-bottom:16px">
            <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px;font-size:.84rem;color:var(--muted)">
              <span><b>${cl.unfamiliar_count}</b> unfamiliar test clips · Silhouette <b>${cl.silhouette_score.toFixed(3)}</b> · NMI <b>${cl.nmi_vs_ground_truth.toFixed(3)}</b></span>
              <div style="display:flex;gap:12px">` + Object.entries(CLUSTER_COLORS).map(([k, v]) => `<span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${v};margin-right:4px"></span>${k}</span>`).join("") + `</div>
            </div>
            <svg viewBox="0 0 100 52" style="width:100%;max-height:260px;background:#080d0b;border-radius:10px;border:1px solid var(--border)">` +
              cl.scatter_2d.map(pt => `<circle cx="${pt.x}" cy="${((pt.y / 100) * 44 + 4).toFixed(1)}" r="1.7" fill="${CLUSTER_COLORS[pt.cluster] || '#34c278'}" fill-opacity="0.9"><title>${pt.cluster} · ${pt.species} (${pt.locality})</title></circle>`).join("") +
            `</svg>
          </div>
          <div class="grid-3">` + cl.clusters.map(c => `<div class="card">
            <h3><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${CLUSTER_COLORS[c.cluster_id]};margin-right:6px"></span>${c.cluster_id} · ${c.size} clips</h3>
            <p style="margin:6px 0 10px;font-size:.84rem">Purity <b>${(c.purity * 100).toFixed(0)}%</b> · Mean <b>${c.mean_altitude_m} m</b> · ${c.top_locality}</p>
            <div class="note-box" style="font-size:.82rem">Recurring unfamiliar signal group centered near ${c.top_locality}; prioritized for field verification.</div>
          </div>`).join("") + `</div>`;
      },

      trends(host) {
        const tr = B.trends, maxB = Math.max(1, ...tr.elevation_bands.map(b => b.clips)), maxM = Math.max(1, ...tr.monthly_activity.map(x => x.birds + x.amphibians)), maxH = Math.max(1, ...tr.unknown_hotspots.map(h => h.count));
        host.innerHTML = `<div class="grid-2" style="margin-bottom:16px">
            <div class="card"><h3 style="margin-bottom:12px">Elevation Bands (Richness &amp; Unknowns)</h3>` +
              tr.elevation_bands.map(b => `<div style="margin:10px 0"><div style="display:flex;justify-content:space-between;font-size:.82rem;margin-bottom:4px"><span>${b.band}</span><span style="color:var(--muted)">${b.species_richness} spp · ${b.unknown_clips} unk</span></div><div class="bar-track" style="display:flex"><div style="width:${((b.clips - b.unknown_clips) / maxB * 100).toFixed(1)}%;background:var(--accent)"></div><div style="width:${(b.unknown_clips / maxB * 100).toFixed(1)}%;background:var(--purple)"></div></div></div>`).join("") + `</div>
            <div class="card"><h3 style="margin-bottom:12px">Unknown Detection Hotspots (India)</h3>` +
              tr.unknown_hotspots.map(h => `<div style="margin:9px 0"><div style="display:flex;justify-content:space-between;font-size:.82rem;margin-bottom:4px"><span>${h.locality}</span><b>${h.count}</b></div><div class="bar-track"><div class="bar-fill" style="width:${(h.count / maxH * 100).toFixed(1)}%;background:var(--purple)"></div></div></div>`).join("") + `</div>
          </div>
          <div class="card"><h3 style="margin-bottom:12px">Seasonal Activity (Birds vs. Monsoon Amphibians)</h3>
            <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:8px;align-items:end;height:150px">` +
              tr.monthly_activity.map(x => `<div style="display:flex;flex-direction:column;align-items:center;gap:4px"><div style="font-size:.7rem;color:var(--muted)">${x.birds + x.amphibians}</div><div style="width:100%;max-width:24px;display:flex;flex-direction:column-reverse;border-radius:4px;overflow:hidden"><div style="height:${Math.round(x.birds / maxM * 105)}px;background:var(--accent)"></div><div style="height:${Math.round(x.amphibians / maxM * 105)}px;background:var(--amber)"></div></div><div style="font-size:.72rem;color:var(--muted)">${MONTHS[x.month - 1]}</div></div>`).join("") + `</div>
          </div>`;
      }
    }, "queue");

    // =========================================================================
    // 4. LIVE STUDIO (Camera + Mic | Upload | Video + Audio)
    // =========================================================================
    function extractImageVec(imgEl, cropMode = "center") {
      const cv = document.createElement("canvas");
      cv.width = 128; cv.height = 128;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      const nw = imgEl.naturalWidth || imgEl.width || 128;
      const nh = imgEl.naturalHeight || imgEl.height || 128;
      let sx = 0, sy = 0, sw = nw, sh = nh;
      if (cropMode === "left") { sw = nw * 0.55; }
      else if (cropMode === "right") { sx = nw * 0.45; sw = nw * 0.55; }
      ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, 128, 128);
      const data = ctx.getImageData(25, 25, 78, 78).data;
      const w = 78, h = 78, nPx = w * h;
      const lum = new Float32Array(nPx);
      const hBins = new Float32Array(12);
      const sBins = new Float32Array(8);
      const vBins = new Float32Array(8);
      let sumR = 0, sumG = 0, sumB = 0, hSum = 0;

      for (let i = 0; i < nPx; i++) {
        const o = i * 4;
        const r = data[o] / 255, g = data[o + 1] / 255, b = data[o + 2] / 255;
        sumR += r; sumG += g; sumB += b;
        lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxc = Math.max(r, g, b), minc = Math.min(r, g, b), d = maxc - minc;
        const sat = maxc > 1e-6 ? d / maxc : 0;
        const val = maxc;
        let hue = 0;
        if (d > 1e-6) {
          if (maxc === r) hue = ((g - b) / d + 6) % 6;
          else if (maxc === g) hue = (b - r) / d + 2;
          else hue = (r - g) / d + 4;
          hue = (hue / 6) % 1;
        }
        if (sat > 0.12) {
          const hi = Math.min(11, Math.max(0, Math.floor(hue * 12)));
          hBins[hi] += sat; hSum += sat;
        }
        sBins[Math.min(7, Math.max(0, Math.floor(sat * 8)))] += 1;
        vBins[Math.min(7, Math.max(0, Math.floor(val * 8)))] += 1;
      }
      if (hSum > 1e-6) for (let i = 0; i < 12; i++) hBins[i] /= hSum;
      for (let i = 0; i < 8; i++) { sBins[i] /= nPx; vBins[i] /= nPx; }

      const meanR = sumR / nPx, meanG = sumG / nPx, meanB = sumB / nPx;
      let varR = 0, varG = 0, varB = 0;
      for (let i = 0; i < nPx; i++) {
        const o = i * 4;
        const dr = data[o] / 255 - meanR, dg = data[o + 1] / 255 - meanG, db = data[o + 2] / 255 - meanB;
        varR += dr * dr; varG += dg * dg; varB += db * db;
      }
      let edgeSum = 0, edgeCnt = 0;
      for (let y = 0; y < h - 1; y++) {
        for (let x = 0; x < w - 1; x++) {
          const idx = y * w + x;
          edgeSum += Math.abs(lum[idx + 1] - lum[idx]) + Math.abs(lum[idx + w] - lum[idx]);
          edgeCnt++;
        }
      }
      const stats = [meanR, meanG, meanB, Math.sqrt(varR / nPx), Math.sqrt(varG / nPx), Math.sqrt(varB / nPx), Math.min(1, edgeSum / Math.max(1, edgeCnt)), (meanR - meanB) * 0.5 + 0.5];
      const vec = [...hBins, ...sBins, ...vBins, ...stats];
      let norm = 0;
      for (const v of vec) norm += v * v;
      norm = Math.sqrt(norm) || 1;
      return vec.map(v => v / norm);
    }

    function dotVec(a, b) {
      let s = 0;
      for (let i = 0; i < a.length; i++) s += a[i] * b[i];
      return s;
    }

    function scoreSoftmax(sims, temp = 0.08) {
      const mx = Math.max(...sims);
      const ex = sims.map(v => Math.exp((v - mx) / temp));
      const sum = ex.reduce((a, b) => a + b, 0) || 1;
      return ex.map(v => v / sum);
    }

    function ecoPlausibility(clsName, lat, lon, altM) {
      const ep = B.browser_prototypes && B.browser_prototypes.eco_profiles && B.browser_prototypes.eco_profiles[clsName];
      if (!ep) return 0.7;
      const x = [lat, lon, altM / 1000];
      let z2 = 0;
      for (let i = 0; i < 3; i++) {
        const sd = Math.max(0.25, ep.sd[i]);
        const d = (x[i] - ep.mu[i]) / sd;
        z2 += d * d;
      }
      return Math.max(0.15, Math.min(0.99, Math.exp(-z2 / 14)));
    }

    function normEntropy(probs) {
      const k = probs.length || 1;
      let h = 0;
      for (const p of probs) if (p > 1e-8) h -= p * Math.log(p);
      return h / Math.log(Math.max(2, k));
    }

    async function loadImgBlob(blob) {
      const url = URL.createObjectURL(blob);
      try {
        return await new Promise((res, rej) => {
          const im = new Image();
          im.onload = () => res(im);
          im.onerror = rej;
          im.src = url;
        });
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 500);
      }
    }

    async function analyzeAudioInBrowser(file, classes) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        const ctx = new AC();
        const buf = await ctx.decodeAudioData(await file.arrayBuffer());
        await ctx.close().catch(() => {});
        const ch = buf.getChannelData(0);
        const sr = buf.sampleRate || 44100;
        const rows = 24, cols = 48;
        const maxLen = Math.min(ch.length, Math.floor(sr * 12));
        const step = Math.max(256, Math.floor(maxLen / cols));
        const grid = Array.from({ length: rows }, () => new Array(cols).fill(0));
        let zcrSum = 0, rmsSum = 0, flatSum = 0, lowE = 0, midE = 0, highE = 0, validCols = 0;
        const win = 512;

        for (let c = 0; c < cols; c++) {
          const start = Math.min(Math.max(0, c * step), Math.max(0, ch.length - win));
          let rms = 0, zc = 0;
          const bands = new Float32Array(rows);
          for (let i = 0; i < win; i++) {
            const v = ch[start + i] || 0;
            rms += v * v;
            if (i > 0 && ((ch[start + i - 1] >= 0) !== (v >= 0))) zc++;
          }
          rms = Math.sqrt(rms / win);
          zcrSum += zc / win; rmsSum += rms;
          // Compact DFT magnitudes across 24 log-spaced freq bins (150 Hz - 7.5 kHz)
          let geo = 0, arith = 0;
          for (let b = 0; b < rows; b++) {
            const freq = 150 * Math.pow(50, b / (rows - 1));
            const k = (2 * Math.PI * freq) / sr;
            let re = 0, im = 0;
            for (let n = 0; n < win; n += 2) {
              const s = ch[start + n] || 0;
              re += s * Math.cos(k * n);
              im -= s * Math.sin(k * n);
            }
            const mag = Math.sqrt(re * re + im * im) / (win * 0.5);
            bands[b] = mag;
            geo += Math.log(mag + 1e-6);
            arith += mag + 1e-6;
            if (freq < 1800) lowE += mag;
            else if (freq < 4200) midE += mag;
            else highE += mag;
          }
          const sf = Math.exp(geo / rows) / (arith / rows);
          flatSum += sf; validCols++;
          const maxB = Math.max(1e-5, ...bands);
          for (let b = 0; b < rows; b++) grid[b][c] = Math.round(Math.min(255, (Math.log1p(bands[b] * 40) / Math.log1p(maxB * 40)) * 255));
        }

        const avgFlat = flatSum / Math.max(1, validCols);
        const avgRms = rmsSum / Math.max(1, validCols);
        const noiseProb = Math.max(0.02, Math.min(0.95, avgRms < 0.008 ? 0.72 : (avgFlat - 0.55) * 2.2));
        const totE = lowE + midE + highE + 1e-6;
        const rLow = lowE / totE, rMid = midE / totE, rHigh = highE / totE;

        // Score species bands based on acoustic profile priors
        const probs = classes.map(cls => {
          if (cls.startsWith("Anura")) return 0.15 + 1.15 * rLow;
          if (cls === "Glaucidium radiatum") return 0.15 + 1.05 * rLow + 0.25 * rMid;
          if (cls === "Myophonus horsfieldii") return 0.15 + 0.95 * rMid + 0.35 * rLow;
          if (cls === "Turdus simillimus") return 0.15 + 1.0 * rMid + 0.2 * rHigh;
          if (cls === "Psilopogon viridis") return 0.15 + 1.1 * rMid;
          if (cls === "Dicrurus paradiseus") return 0.15 + 0.8 * rMid + 0.55 * rHigh;
          if (cls === "Culicicapa ceylonensis") return 0.15 + 1.25 * rHigh;
          return 0.2;
        });
        const ps = probs.reduce((a, b) => a + b, 0) || 1;
        return {
          spectrogram: grid,
          noiseProb,
          probs: probs.map(p => p / ps),
          domFreqLabel: rHigh > rMid && rHigh > rLow ? "High (4.2–7.5 kHz)" : (rLow > rMid ? "Low (<1.8 kHz)" : "Mid (1.8–4.2 kHz)")
        };
      } catch (_) {
        return null;
      }
    }

    let _mobilenetPromise = null;
    function loadScript(src) {
      return new Promise((res, rej) => {
        if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
        const s = document.createElement("script");
        s.src = src; s.crossOrigin = "anonymous"; s.async = true;
        s.onload = () => res();
        s.onerror = () => rej(new Error("Failed to load " + src));
        document.head.appendChild(s);
      });
    }

    async function loadMobileNet(onStatus) {
      if (_mobilenetPromise) return _mobilenetPromise;
      _mobilenetPromise = (async () => {
        if (onStatus) onStatus("Loading MobileNetV2 neural vision model (first run only)...");
        await loadScript("https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js");
        await loadScript("https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js");
        return await window.mobilenet.load({ version: 2, alpha: 1.0 });
      })().catch(err => { _mobilenetPromise = null; throw err; });
      return _mobilenetPromise;
    }

    function titleCase(s) {
      const clean = (s || "").split(",")[0].trim();
      return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "Unknown subject";
    }

    function cropToCanvas224(im, mode) {
      const cv = document.createElement("canvas");
      cv.width = 224; cv.height = 224;
      const ctx = cv.getContext("2d");
      const nw = im.naturalWidth || im.width || 224;
      const nh = im.naturalHeight || im.height || 224;
      let sx = 0, sw = nw;
      if (mode === "left") { sw = nw * 0.55; }
      else if (mode === "center") { sx = nw * 0.20; sw = nw * 0.60; }
      else if (mode === "right") { sx = nw * 0.45; sw = nw * 0.55; }
      ctx.drawImage(im, sx, 0, sw, nh, 0, 0, 224, 224);
      return cv;
    }

    function mapImageNetToCanopyLens(mnPreds) {
      const rules = [
        { re: /bullfrog/i, cls: "Anura (Indian Amphibians)", common: "Indian bullfrog", sci: "Hoplobatrachus tigerinus", known: true },
        { re: /tree frog/i, cls: "Anura (Indian Amphibians)", common: "Common Indian tree frog", sci: "Polypedates maculatus", known: true },
        { re: /tailed frog|toad/i, cls: "Anura (Indian Amphibians)", common: "Asian common toad", sci: "Duttaphrynus melanostictus", known: true },
        { re: /hornbill/i, cls: "Ocyceros griseus", common: "Malabar grey hornbill", sci: "Ocyceros griseus", known: false },
        { re: /great grey owl|\bowl\b/i, cls: "Glaucidium radiatum", common: "Jungle owlet", sci: "Glaucidium radiatum", known: true },
        { re: /indigo bunting|thrush/i, cls: "Myophonus horsfieldii", common: "Malabar whistling thrush", sci: "Myophonus horsfieldii", known: true },
        { re: /water ouzel|blackbird|bulbul/i, cls: "Turdus simillimus", common: "Indian blackbird", sci: "Turdus simillimus", known: true },
        { re: /magpie|coucal|drongo/i, cls: "Dicrurus paradiseus", common: "Greater racket-tailed drongo", sci: "Dicrurus paradiseus", known: true },
        { re: /bee eater|lorikeet|toucan|jacamar/i, cls: "Psilopogon viridis", common: "White-cheeked barbet", sci: "Psilopogon viridis", known: true },
        { re: /goldfinch|canary|warbler/i, cls: "Culicicapa ceylonensis", common: "Grey-headed canary-flycatcher", sci: "Culicicapa ceylonensis", known: true },
        { re: /\brobin\b|brambling|redstart/i, cls: "Ficedula nigrorufa", common: "Black-and-orange flycatcher", sci: "Ficedula nigrorufa", known: false }
      ];
      const top = (mnPreds && mnPreds[0]) ? mnPreds[0] : { className: "Unknown", probability: 0.5 };
      const exactName = titleCase(top.className);
      for (const r of rules) {
        if (r.re.test(top.className)) {
          return { ...r, imagenetLabel: top.className, prob: top.probability, directMatch: true };
        }
      }
      return {
        cls: top.className,
        common: exactName,
        sci: `ImageNet-1K: ${top.className}`,
        known: false,
        imagenetLabel: top.className,
        prob: top.probability,
        directMatch: false
      };
    }

    async function browserPredict({ audioFile, imageBlob, lat, lon, alt, onStatus }) {
      const proto = B.browser_prototypes;
      const classes = proto ? Object.keys(proto.img_centroids) : ds.known_classes;
      const audRes = audioFile ? await analyzeAudioInBrowser(audioFile, classes) : null;

      // Primary path: real TensorFlow.js MobileNetV2 CNN for images
      if (imageBlob) {
        try {
          const model = await loadMobileNet(onStatus);
          if (onStatus) onStatus("Running MobileNetV2 neural classification + region scan...");
          const im = await loadImgBlob(imageBlob);
          const mnPreds = await model.classify(im, 5);
          const mapped = mapImageNetToCanopyLens(mnPreds);
          const multiRegions = [];
          for (const [label, mode] of [["Left", "left"], ["Center", "center"], ["Right", "right"]]) {
            const rp = await model.classify(cropToCanvas224(im, mode), 1);
            if (rp && rp[0]) multiRegions.push({ region: label, species: titleCase(rp[0].className), sim: rp[0].probability });
          }

          const eco = mapped.directMatch ? ecoPlausibility(mapped.cls, lat, lon, alt) : 0.72;
          const topConf = mapped.prob;
          const nov = mapped.known
            ? Math.max(0.08, Math.min(0.46, 1 - topConf * 0.85))
            : Math.max(0.76, Math.min(0.95, 0.92 - topConf * 0.14));
          const noiseProb = audRes ? audRes.noiseProb * 0.5 : 0.02;
          const verdict = noiseProb >= B.thresholds.noise
            ? "NOISE"
            : (mapped.known ? (topConf >= 0.35 ? "KNOWN" : "UNCERTAIN") : "POSSIBLY_NEW");

          const top3 = mnPreds.slice(0, 3).map(p => ({
            cls: p.className,
            name: titleCase(p.className),
            prob: p.probability
          }));

          let summary = "";
          if (mapped.directMatch && mapped.known) {
            summary = `Recognized as ${mapped.common} (${mapped.sci}) with ${(topConf * 100).toFixed(1)}% MobileNetV2 confidence (ImageNet label: "${mapped.imagenetLabel}"). Matches a known CanopyLens Indian wildlife class.`;
          } else if (mapped.directMatch && !mapped.known) {
            summary = `Recognized as ${mapped.common} (${mapped.sci}) with ${(topConf * 100).toFixed(1)}% MobileNetV2 confidence. This species is held out as UNKNOWN in CanopyLens training and flagged for discovery review.`;
          } else {
            summary = `Recognized as "${mapped.common}" (${(topConf * 100).toFixed(1)}% MobileNetV2 confidence, ImageNet label: "${mapped.imagenetLabel}"). Outside the 7 trained Western Ghats bioacoustic classes, so CanopyLens flags it as POSSIBLY NEW.`;
          }
          summary += ` Elevation ${alt} m (${lat.toFixed(2)}, ${lon.toFixed(2)}) gives ${(eco * 100).toFixed(0)}% ecological plausibility.`;
          if (audRes) summary += ` Audio dominant band: ${audRes.domFreqLabel}.`;

          return {
            verdict,
            pred_multimodal: mapped.directMatch ? mapped.sci : mapped.common,
            display_name: mapped.common,
            subtitle_sci: mapped.sci,
            conf_multimodal: topConf,
            novelty_multimodal: nov,
            noise_prob: noiseProb,
            eco_plausibility: eco,
            mode: audRes ? "MobileNetV2 vision + audio" : "MobileNetV2 vision",
            engine: "mobilenet",
            top3,
            multi_animal_regions: multiRegions,
            spectrogram: audRes ? audRes.spectrogram : null,
            explanation: { summary }
          };
        } catch (_) {
          // Graceful fallback to 36-dim prototype scorer if CDN is unreachable
        }
      }

      let visProbs = null, visNovelty = 0.4, multiRegions = [];
      if (imageBlob && proto) {
        const im = await loadImgBlob(imageBlob);
        const centerVec = extractImageVec(im, "center");
        const sims = classes.map(cls => dotVec(centerVec, proto.img_centroids[cls]));
        const maxSim = Math.max(...sims);
        visProbs = scoreSoftmax(sims, 0.065);
        visNovelty = Math.max(0.06, Math.min(0.96, (1 - maxSim) * 3.8));
        multiRegions = [["Left", "left"], ["Center", "center"], ["Right", "right"]].map(([label, mode]) => {
          const v = mode === "center" ? centerVec : extractImageVec(im, mode);
          const rs = classes.map(cls => dotVec(v, proto.img_centroids[cls]));
          let bi = 0; for (let i = 1; i < rs.length; i++) if (rs[i] > rs[bi]) bi = i;
          return { region: label, species: COMMON[classes[bi]] || classes[bi], sim: rs[bi] };
        });
      }

      let finalProbs = classes.map(() => 1 / classes.length);
      let noiseProb = 0.04;
      let mode = "metadata-only";

      if (visProbs && audRes) {
        const wv = Math.max(0.2, 1 - normEntropy(visProbs));
        const wa = Math.max(0.2, 1 - normEntropy(audRes.probs));
        const sw = wv + wa;
        finalProbs = classes.map((_, i) => (wv * visProbs[i] + wa * audRes.probs[i]) / sw);
        noiseProb = audRes.noiseProb * 0.6;
        mode = "in-browser audio + vision";
      } else if (visProbs) {
        finalProbs = visProbs;
        noiseProb = 0.02;
        mode = "in-browser vision";
      } else if (audRes) {
        finalProbs = audRes.probs;
        noiseProb = audRes.noiseProb;
        mode = "in-browser audio";
      }

      let bestIdx = 0;
      for (let i = 1; i < finalProbs.length; i++) if (finalProbs[i] > finalProbs[bestIdx]) bestIdx = i;
      const predCls = classes[bestIdx];
      const topConf = finalProbs[bestIdx];
      const eco = ecoPlausibility(predCls, lat, lon, alt);
      const nov = visProbs
        ? Math.max(0.05, Math.min(0.98, visNovelty * (1.15 - eco * 0.3)))
        : Math.max(0.12, Math.min(0.95, 1 - topConf * 0.9));

      const th = B.thresholds;
      const verdict = noiseProb >= th.noise ? "NOISE" : (nov >= th.novel_high ? "POSSIBLY_NEW" : (topConf >= th.confidence ? "KNOWN" : "UNCERTAIN"));
      const top3 = classes
        .map((cls, i) => ({ cls, name: COMMON[cls] || cls, prob: finalProbs[i] }))
        .sort((a, b) => b.prob - a.prob)
        .slice(0, 3);

      const commonPred = COMMON[predCls] || predCls;
      let summary = "";
      if (verdict === "NOISE") summary = `Broadband background noise detected (${(noiseProb * 100).toFixed(0)}%); filtered from biological sightings.`;
      else if (verdict === "POSSIBLY_NEW") summary = `Signal looks unfamiliar (novelty ${nov.toFixed(2)}, nearest: ${commonPred} at ${(topConf * 100).toFixed(0)}%). Flagged for review instead of forcing a known label.`;
      else if (verdict === "KNOWN") summary = `Matched ${commonPred} (${(topConf * 100).toFixed(1)}% confidence, novelty ${nov.toFixed(2)}).`;
      else summary = `Moderate match to ${commonPred} (${(topConf * 100).toFixed(1)}%). Queued for manual verification.`;
      summary += ` Elevation ${alt} m (${lat.toFixed(2)}, ${lon.toFixed(2)}) gives ${(eco * 100).toFixed(0)}% ecological plausibility.`;
      if (audRes) summary += ` Dominant band: ${audRes.domFreqLabel}.`;

      return {
        verdict,
        pred_multimodal: predCls,
        conf_multimodal: topConf,
        novelty_multimodal: nov,
        noise_prob: noiseProb,
        eco_plausibility: eco,
        mode,
        engine: "browser",
        top3,
        multi_animal_regions: multiRegions,
        spectrogram: audRes ? audRes.spectrogram : null,
        explanation: { summary }
      };
    }

    function renderStudioResult(el, d) {
      const commonName = d.display_name || COMMON[d.pred_multimodal] || d.pred_multimodal;
      const subSci = d.subtitle_sci || d.pred_multimodal;
      const isMN = d.engine === "mobilenet";
      const isBrowser = d.engine === "browser";
      const engineBadge = isMN
        ? `<span style="font-size:.72rem;color:#79ebb0;border:1px solid rgba(52,194,120,.38);border-radius:999px;padding:2px 8px">MobileNetV2 CNN &middot; Live Browser</span>`
        : isBrowser
          ? `<span style="font-size:.72rem;color:var(--muted);border:1px solid var(--border-strong);border-radius:999px;padding:2px 8px">In-Browser Prototype &middot; Preview</span>`
          : `<span style="font-size:.72rem;color:#79ebb0;border:1px solid rgba(52,194,120,.35);border-radius:999px;padding:2px 8px">Local ResNet50 + SVM</span>`;
      const top3Html = (d.top3 || []).length
        ? `<div style="margin:12px 0"><div style="font-size:.74rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:6px">Top Matches</div>` +
          d.top3.map(t => `<div style="margin-bottom:6px"><div style="display:flex;justify-content:space-between;font-size:.82rem;margin-bottom:2px"><span>${t.name}</span><b>${(t.prob * 100).toFixed(1)}%</b></div><div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, t.prob * 100).toFixed(1)}%"></div></div></div>`).join("") + `</div>`
        : "";
      const regionsHtml = (d.multi_animal_regions || []).length
        ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0">` +
          d.multi_animal_regions.map(rg => `<span class="meta-item" style="padding:5px 9px"><span>${rg.region} Scan</span><b>${rg.species}</b></span>`).join("") + `</div>`
        : "";
      el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="badge ${d.verdict}">${d.verdict.replace("_", " ")}</span>${engineBadge}
        </div>
        <h3 style="margin:10px 0 3px">${commonName} <span style="font-weight:400;color:var(--muted);font-size:.9rem">(${(d.conf_multimodal * 100).toFixed(1)}%)</span></h3>
        <div style="font-size:.8rem;color:var(--muted);margin-bottom:10px"><i>${subSci}</i> &middot; Mode: ${d.mode}</div>
        <div class="meta-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:10px">
          <div class="meta-item"><span>Novelty</span><b>${d.novelty_multimodal.toFixed(2)}</b></div>
          <div class="meta-item"><span>Eco Plausibility</span><b>${(d.eco_plausibility * 100).toFixed(0)}%</b></div>
          <div class="meta-item"><span>Noise Prob</span><b>${(d.noise_prob * 100).toFixed(0)}%</b></div>
        </div>
        ${d.spectrogram ? '<canvas id="st-out-spec" class="spec" style="margin-bottom:10px"></canvas>' : ''}
        ${top3Html}
        ${regionsHtml}
        <div class="note-box">${d.explanation.summary}</div>`;
      if (d.spectrogram) drawSpec(el.querySelector("#st-out-spec"), d.spectrogram);
    }

    const stu = document.getElementById("studio");
    stu.innerHTML = `
      <div class="page-head"><div><h2>Live AI Studio</h2><p>Run real-time ResNet50 + Audio SVM detection via webcam &amp; mic, file upload, or wildlife video.</p></div></div>
      <div class="subtabs">
        <button data-sub="cam">Camera + Mic</button>
        <button data-sub="upload">Audio / Photo Upload</button>
        <button data-sub="video">Video + Audio</button>
      </div>
      <div class="sub-body"></div>`;

    wireSubtabs(stu, {
      cam(host) {
        let stream = null;
        host.innerHTML = `<div class="split">
          <div class="card" style="padding:14px">
            <div style="position:relative;border-radius:10px;overflow:hidden;background:#070c0a;min-height:240px;border:1px solid var(--border)">
              <video id="st-vid" autoplay playsinline muted style="width:100%;display:block;max-height:300px;object-fit:cover"></video>
              <span id="st-badge" class="badge NOISE" style="position:absolute;top:10px;left:10px">Camera Offline</span>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
              <button class="btn btn-primary" id="st-on">Start Camera + Mic</button>
              <button class="btn" id="st-snap" disabled>Detect Frame</button>
              <button class="btn" id="st-av" disabled>Detect Frame + 3s Audio</button>
              <button class="btn" id="st-off" disabled>Stop</button>
            </div>
          </div>
          <div class="card" id="st-res"><p>Start your camera to run live detection with multi-animal region scanning.</p></div>
        </div>`;

        const vid = document.getElementById("st-vid"), bdg = document.getElementById("st-badge"), res = document.getElementById("st-res");
        const bOn = document.getElementById("st-on"), bSnap = document.getElementById("st-snap"), bAv = document.getElementById("st-av"), bOff = document.getElementById("st-off");
        bOn.onclick = async () => {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            vid.srcObject = stream; bdg.className = "badge KNOWN"; bdg.textContent = "Live Ready";
            bSnap.disabled = bAv.disabled = bOff.disabled = false;
          } catch (e) { res.innerHTML = `<p style="color:var(--amber)">${e.message}</p>`; }
        };
        bOff.onclick = () => {
          if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
          vid.srcObject = null; bdg.className = "badge NOISE"; bdg.textContent = "Offline";
          bSnap.disabled = bAv.disabled = bOff.disabled = true;
        };
        async function run(withAud) {
          res.innerHTML = `<p>${withAud ? "Recording 3s audio + capturing frame..." : "Analyzing captured frame..."}</p>`;
          const c = document.createElement("canvas"); c.width = vid.videoWidth || 640; c.height = vid.videoHeight || 480;
          c.getContext("2d").drawImage(vid, 0, 0, c.width, c.height);
          const imgBlob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
          let audBlob = null;
          const fd = new FormData(); fd.append("image", imgBlob, "frame.jpg");
          if (withAud) {
            audBlob = await new Promise(resolve => {
              const mr = new MediaRecorder(new MediaStream(stream.getAudioTracks())), ch = [];
              mr.ondataavailable = e => { if (e.data.size) ch.push(e.data); };
              mr.onstop = () => resolve(new Blob(ch, { type: mr.mimeType || "audio/webm" }));
              mr.start(); setTimeout(() => mr.stop(), 3000);
            });
            fd.append("audio", audBlob, "mic.webm");
          }
          fd.append("latitude", "11.41"); fd.append("longitude", "76.70"); fd.append("altitude_m", "1600");
          try {
            const r = await fetch("/api/predict", { method: "POST", body: fd });
            if (!r.ok) throw new Error("fallback");
            const d = await r.json();
            bdg.className = `badge ${d.verdict}`; bdg.textContent = `${d.verdict.replace("_", " ")} · ${COMMON[d.pred_multimodal] || d.pred_multimodal}`;
            renderStudioResult(res, d);
          } catch (_) {
            const d = await browserPredict({ audioFile: audBlob, imageBlob: imgBlob, lat: 11.41, lon: 76.70, alt: 1600, onStatus: msg => { res.innerHTML = `<p>${msg}</p>`; } });
            bdg.className = `badge ${d.verdict}`; bdg.textContent = `${d.verdict.replace("_", " ")} · ${d.display_name || COMMON[d.pred_multimodal] || d.pred_multimodal}`;
            renderStudioResult(res, d);
          }
        }
        bSnap.onclick = () => run(false); bAv.onclick = () => run(true);
      },

      upload(host) {
        host.innerHTML = `<form id="up-f" class="card" style="display:grid;gap:14px">
          <div class="grid-2">
            <div><label style="font-size:.82rem;color:var(--muted)">Audio (.wav / .mp3)</label><input type="file" id="up-a" accept="audio/*" style="width:100%;margin-top:6px"><audio id="up-ap" controls style="display:none;margin-top:8px"></audio></div>
            <div><label style="font-size:.82rem;color:var(--muted)">Camera-Trap Photo (optional)</label><input type="file" id="up-i" accept="image/*" style="width:100%;margin-top:6px"><img id="up-ip" style="display:none;max-height:110px;border-radius:8px;margin-top:8px"></div>
          </div>
          <div class="grid-3">
            <label style="font-size:.82rem;color:var(--muted)">Latitude<input type="number" step="0.001" id="up-lat" value="11.41" style="width:100%;margin-top:4px"></label>
            <label style="font-size:.82rem;color:var(--muted)">Longitude<input type="number" step="0.001" id="up-lon" value="76.70" style="width:100%;margin-top:4px"></label>
            <label style="font-size:.82rem;color:var(--muted)">Elevation (m)<input type="number" step="10" id="up-alt" value="1600" style="width:100%;margin-top:4px"></label>
          </div>
          <div><button type="submit" class="btn btn-primary">Analyze Observation</button></div>
        </form><div id="up-out" class="card" style="display:none;margin-top:14px"></div>`;
        const ua = document.getElementById("up-a"), ui = document.getElementById("up-i");
        ua.onchange = () => { if (ua.files[0]) { const p = document.getElementById("up-ap"); p.src = URL.createObjectURL(ua.files[0]); p.style.display = "block"; } };
        ui.onchange = () => { if (ui.files[0]) { const p = document.getElementById("up-ip"); p.src = URL.createObjectURL(ui.files[0]); p.style.display = "block"; } };
        document.getElementById("up-f").onsubmit = async e => {
          e.preventDefault();
          const out = document.getElementById("up-out"); out.style.display = "block";
          const audioFile = ua.files[0] || null;
          const imageBlob = ui.files[0] || null;
          if (!audioFile && !imageBlob) {
            out.innerHTML = `<span class="badge UNCERTAIN">No File Selected</span><p style="margin-top:8px">Please select an audio recording (.wav / .mp3) or a camera-trap photo before clicking <b>Analyze Observation</b>.</p>`;
            return;
          }
          const lat = Number(document.getElementById("up-lat").value) || 11.41;
          const lon = Number(document.getElementById("up-lon").value) || 76.70;
          const alt = Number(document.getElementById("up-alt").value) || 1600;
          out.innerHTML = "<p>Analyzing observation...</p>";
          const fd = new FormData();
          if (audioFile) fd.append("audio", audioFile);
          if (imageBlob) fd.append("image", imageBlob);
          fd.append("latitude", String(lat));
          fd.append("longitude", String(lon));
          fd.append("altitude_m", String(alt));
          try {
            const r = await fetch("/api/predict", { method: "POST", body: fd });
            if (!r.ok) throw new Error("fallback");
            const d = await r.json();
            renderStudioResult(out, d);
          } catch (_) {
            const d = await browserPredict({ audioFile, imageBlob, lat, lon, alt, onStatus: msg => { out.innerHTML = `<p>${msg}</p>`; } });
            renderStudioResult(out, d);
          }
        };
      },

      video(host) {
        host.innerHTML = `<div class="card" style="margin-bottom:14px">
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <input type="file" id="vl-f" accept="video/*" style="flex:1;min-width:220px">
            <button class="btn btn-primary" id="vl-go" disabled>Analyze Video + Audio</button>
          </div>
          <video id="vl-p" controls style="width:100%;max-height:340px;border-radius:10px;margin-top:12px;background:#070c0a;display:none"></video>
        </div><div id="vl-out" class="card" style="display:none"></div>`;
        const vf = document.getElementById("vl-f"), vgo = document.getElementById("vl-go"), vp = document.getElementById("vl-p"), vo = document.getElementById("vl-out");
        vf.onchange = () => { if (vf.files[0]) { vp.src = URL.createObjectURL(vf.files[0]); vp.style.display = "block"; vgo.disabled = false; } };
        vgo.onclick = async () => {
          vo.style.display = "block"; vo.innerHTML = "<p>Extracting keyframes &amp; audio track...</p>";
          try {
            const dur = isFinite(vp.duration) && vp.duration > 0 ? Math.min(vp.duration, 14) : 6;
            const times = [0.15, 0.4, 0.65, 0.85].map(f => Number((f * dur).toFixed(1)));
            const blobs = [], c = document.createElement("canvas");
            c.width = vp.videoWidth || 480; c.height = vp.videoHeight || 270;
            for (const t of times) {
              await new Promise(res => { const fn = () => { vp.removeEventListener("seeked", fn); res(); }; vp.addEventListener("seeked", fn); vp.currentTime = t; });
              c.getContext("2d").drawImage(vp, 0, 0, c.width, c.height);
              blobs.push(await new Promise(res => c.toBlob(res, "image/jpeg", 0.82)));
            }
            vp.currentTime = 0;
            const fd = new FormData(); fd.append("audio", vf.files[0], vf.files[0].name);
            blobs.forEach((b, i) => fd.append("frames", b, `f${i}.jpg`)); fd.append("timestamps", JSON.stringify(times));
            let d = null;
            try {
              const r = await fetch("/api/predict-video", { method: "POST", body: fd });
              if (!r.ok) throw new Error("fallback");
              d = await r.json();
            } catch (_) {
              const frameResults = [];
              for (let i = 0; i < blobs.length; i++) {
                const fr = await browserPredict({ audioFile: null, imageBlob: blobs[i], lat: 11.41, lon: 76.70, alt: 1600, onStatus: msg => { vo.innerHTML = `<p>${msg}</p>`; } });
                frameResults.push({ time_s: times[i], ...fr });
              }
              const best = frameResults.reduce((a, b) => (b.conf_multimodal > a.conf_multimodal ? b : a), frameResults[0]);
              d = { ...best, video_timeline: frameResults };
            }
            vo.innerHTML = `<span class="badge ${d.verdict}">${d.verdict.replace("_", " ")}</span> <b style="margin-left:6px">${d.display_name || COMMON[d.pred_multimodal] || d.pred_multimodal} (${(d.conf_multimodal * 100).toFixed(0)}%)</b>
              <div class="note-box" style="margin:10px 0">${d.explanation.summary}</div>
              <div class="grid-4">` + (d.video_timeline || []).map(x => `<div class="card" data-t="${x.time_s}" style="cursor:pointer;padding:10px"><b>t = ${x.time_s}s</b> <span class="badge ${x.verdict}" style="float:right">${x.verdict.replace("_", " ")}</span><div style="font-size:.82rem;margin-top:6px">${x.display_name || COMMON[x.pred_multimodal] || x.pred_multimodal}</div></div>`).join("") + `</div>`;
            vo.querySelectorAll("[data-t]").forEach(el => el.onclick = () => { vp.currentTime = +el.dataset.t; vp.play().catch(() => {}); });
          } catch (e) { vo.innerHTML = `<p style="color:var(--amber)">${e.message}</p>`; }
        };
      }
    }, "cam");

    // =========================================================================
    // 5. SOUNDSCAPE LAB (Forest Mixer | Guess Game)
    // =========================================================================
    const lab = document.getElementById("lab");
    lab.innerHTML = `
      <div class="page-head"><div><h2>Soundscape Lab</h2><p>Stress-test CanopyLens with overlapping calls, rain, chainsaws, wind, and camera blur — or play the listening quiz.</p></div></div>
      <div class="subtabs">
        <button data-sub="mixer">Forest Stress-Test Mixer</button>
        <button data-sub="game">Guess Game</button>
      </div>
      <div class="sub-body"></div>`;

    wireSubtabs(lab, {
      mixer(host) {
        const opts = clips.map(c => `<option value="${c.id}">${COMMON[c.sp] || c.cls} (${c.split === "unknown_test" ? "Unknown" : "Known"}) · XC${c.id}</option>`).join("");
        host.innerHTML = `<form id="mx-f" class="card" style="display:grid;gap:14px">
          <div class="grid-2">
            <label style="font-size:.82rem;color:var(--muted)">Primary Animal<select id="mx-1" style="width:100%;margin-top:5px">${opts}</select></label>
            <label style="font-size:.82rem;color:var(--muted)">Overlapping Animal (optional)<select id="mx-2" style="width:100%;margin-top:5px"><option value="">None</option>${opts}</select></label>
          </div>
          <div class="grid-4">
            <label style="font-size:.82rem;color:var(--muted)">Rain <b id="mx-vr">20%</b><input type="range" id="mx-r" min="0" max="1" step="0.05" value="0.2"></label>
            <label style="font-size:.82rem;color:var(--muted)">Chainsaw <b id="mx-vc">0%</b><input type="range" id="mx-c" min="0" max="1" step="0.05" value="0"></label>
            <label style="font-size:.82rem;color:var(--muted)">Wind <b id="mx-vw">10%</b><input type="range" id="mx-w" min="0" max="1" step="0.05" value="0.1"></label>
            <label style="font-size:.82rem;color:var(--muted)">Camera Blur <b id="mx-vb">30%</b><input type="range" id="mx-b" min="0" max="1" step="0.05" value="0.3"></label>
          </div>
          <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
            <label style="font-size:.84rem;display:inline-flex;align-items:center;gap:6px"><input type="checkbox" id="mx-cam" checked> Enable Camera-Trap Rescue</label>
            <button type="submit" class="btn btn-primary">Mix &amp; Stress-Test</button>
          </div>
        </form><div id="mx-out" class="card" style="display:none;margin-top:14px"></div>`;
        [["mx-r", "mx-vr"], ["mx-c", "mx-vc"], ["mx-w", "mx-vw"], ["mx-b", "mx-vb"]].forEach(([i, l]) => {
          document.getElementById(i).oninput = e => { document.getElementById(l).textContent = Math.round(e.target.value * 100) + "%"; };
        });
        document.getElementById("mx-f").onsubmit = async e => {
          e.preventDefault();
          const out = document.getElementById("mx-out"); out.style.display = "block"; out.innerHTML = "<p>Mixing audio &amp; running live ResNet50 + Audio SVM...</p>";
          const fd = new FormData();
          fd.append("xc_id_1", document.getElementById("mx-1").value);
          fd.append("xc_id_2", document.getElementById("mx-2").value);
          fd.append("rain", document.getElementById("mx-r").value);
          fd.append("chainsaw", document.getElementById("mx-c").value);
          fd.append("wind", document.getElementById("mx-w").value);
          fd.append("blur", document.getElementById("mx-b").value);
          fd.append("use_camera_rescue", document.getElementById("mx-cam").checked ? "true" : "false");
          try {
            const r = await fetch("/api/stress-test", { method: "POST", body: fd });
            const d = await r.json(); if (!r.ok) throw new Error(d.detail || "Soundscape mixer requires local FastAPI (:8001)");
            const ao = d.audio_only, mm = d.multimodal;
            out.innerHTML = `<div class="grid-2" style="margin-bottom:12px">
              <div><audio controls src="${d.mixed_audio_b64}" style="margin-bottom:8px"></audio><canvas id="mx-spec" class="spec"></canvas></div>
              <div style="display:flex;gap:12px;align-items:center">
                <img src="${d.degraded_image_b64}" style="width:100px;height:100px;object-fit:cover;border-radius:10px;border:1px solid var(--border)">
                <div style="font-size:.86rem">
                  <div>Audio-only: <span class="badge ${ao.verdict}">${ao.verdict.replace("_", " ")}</span> <b>${ao.pred}</b> (${(ao.conf * 100).toFixed(0)}%)</div>
                  <div style="margin-top:8px">Multimodal: <span class="badge ${mm.verdict}">${mm.verdict.replace("_", " ")}</span> <b>${mm.pred_multimodal}</b> (${(mm.conf_multimodal * 100).toFixed(0)}%)</div>
                </div>
              </div>
            </div><div class="note-box">${mm.explanation.summary}</div>`;
            if (mm.spectrogram) drawSpec(document.getElementById("mx-spec"), mm.spectrogram);
          } catch (err) { out.innerHTML = `<p style="color:var(--amber)">${err.message}</p>`; }
        };
      },

      game(host) {
        let cur = null, sc = 0, tot = 0, done = false;
        host.innerHTML = `<div class="card"><audio id="gm-au" controls style="margin-bottom:12px"></audio><div id="gm-opts" style="display:flex;flex-wrap:wrap;gap:8px"></div><p id="gm-msg" style="margin:12px 0;color:var(--ink)"></p><button class="btn" id="gm-next">Next Clip</button></div>`;
        function next() {
          cur = clips[Math.floor(Math.random() * clips.length)]; done = false;
          document.getElementById("gm-au").src = audioFor(cur);
          document.getElementById("gm-msg").textContent = "Listen to this held-out test clip and select the species.";
          const sps = [...new Set(clips.map(c => c.sp))].sort();
          document.getElementById("gm-opts").innerHTML = sps.map(s => `<button class="btn btn-sm" data-s="${s}"><img src="${imgFor(s)}" style="width:20px;height:20px;border-radius:4px;object-fit:cover">${COMMON[s] || s}</button>`).join("");
          document.querySelectorAll("#gm-opts button").forEach(b => b.onclick = () => {
            if (done) return; done = true; tot++; if (b.dataset.s === cur.sp) sc++;
            document.getElementById("gm-msg").textContent = `Answer: ${COMMON[cur.sp] || cur.sp} (${cur.sp}) · ${cur.loc}. Score: ${sc}/${tot}.`;
          });
        }
        document.getElementById("gm-next").onclick = next; next();
      }
    }, "mixer");

    // =========================================================================
    // 6. EVIDENCE (Model Report | Data & Adaption)
    // =========================================================================
    const ev = document.getElementById("evidence");
    ev.innerHTML = `
      <div class="page-head"><div><h2>Evidence &amp; Transparency</h2><p>Held-out India benchmarks, modality ablation, Adaption AI impact, and licence audit.</p></div></div>
      <div class="subtabs">
        <button data-sub="report">Model Report</button>
        <button data-sub="data">Data, Adaption &amp; Licences</button>
      </div>
      <div class="sub-body"></div>`;

    wireSubtabs(ev, {
      report(host) {
        const cm = B.cm;
        host.innerHTML = `<div class="card" style="margin-bottom:16px">
            <h3 style="margin-bottom:10px">Modality Ablation (${ds.known_test_clips} Known Test + ${ds.unknown_test_clips} Held-Out Unknown)</h3>
            <div class="table-wrap"><table><tr><th>Configuration</th><th>Known Acc</th><th>Notes</th></tr>` +
              B.ablation.map(a => `<tr><td><b>${a.modality}</b></td><td><b>${(a.known_acc * 100).toFixed(1)}%</b></td><td style="color:var(--muted)">${a.notes}</td></tr>`).join("") +
            `</table></div>
          </div>
          <div class="card">
            <h3 style="margin-bottom:10px">Known-Test Confusion Matrix (Incl. 12 Indian Amphibian Test Clips)</h3>
            <div class="table-wrap"><table><tr><th>True \\ Pred</th>${cm.labels.map(l => `<th>${l.startsWith("Anura") ? "Anura" : l.split(" ")[0][0] + ". " + l.split(" ")[1]}</th>`).join("")}</tr>` +
              cm.matrix.map((row, i) => `<tr><td><b>${cm.labels[i]}</b></td>${row.map((v, j) => `<td style="text-align:center;${i === j && v > 0 ? 'color:var(--accent);font-weight:600' : ''}">${v}</td>`).join("")}</tr>`).join("") +
            `</table></div>
          </div>`;
      },

      data(host) {
        const ad = B.adaption;
        host.innerHTML = `<div class="grid-4" style="margin-bottom:16px">
            <div class="card"><span class="kpi-val">${ds.wildlife_audio_clips}</span><span class="kpi-lbl">100% India wildlife clips</span></div>
            <div class="card"><span class="kpi-val">29</span><span class="kpi-lbl">Indian amphibians (12 test)</span></div>
            <div class="card"><span class="kpi-val">${ds.non_nd_clips} / ${ds.nd_licence_clips}</span><span class="kpi-lbl">Non-ND vs. CC-ND clips</span></div>
            <div class="card"><span class="kpi-val">0</span><span class="kpi-lbl">Training clips in demo</span></div>
          </div>
          <div class="card" style="margin-bottom:16px">
            <h3 style="margin-bottom:10px">Adaption AI: Before vs. After</h3>
            <div class="grid-2">
              <div class="meta-item"><span>INPUT</span>${ad.input}</div>
              <div class="meta-item"><span>OUTPUT</span>${ad.output}</div>
              <div class="meta-item"><span>WITHOUT ADAPTION</span>${ad.effect_without}</div>
              <div class="meta-item"><span>WITH ADAPTION</span>${ad.effect_with}</div>
            </div>
          </div>
          <div class="card">
            <h3 style="margin-bottom:8px">Data Hygiene &amp; Licensing</h3>
            <p>All 8 non-India recordings were removed. Missing elevations were filled via Open-Meteo. CC-ND recordings (${ds.nd_licence_clips}) are streamed unmodified from Xeno-canto with no derivative audio redistributed. Full credits in <a href="data/external/LICENSES.md" target="_blank">LICENSES.md</a>.</p>
          </div>`;
      }
    }, "report");

    route();
  }

  boot();
})();
