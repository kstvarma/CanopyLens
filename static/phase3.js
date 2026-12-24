/* CanopyLens Phase 3+: Premium Multimodal Open-Set AI, Overlapping Signals, SSL Clusters,
   Biodiversity Trends, Camera-Trap Gallery, Modality Ablation & Ecological LLM UI */
(function () {
  const COMMON_ALL = {
    "Myophonus horsfieldii": "Malabar whistling thrush (Bird)",
    "Turdus simillimus": "Indian blackbird (Bird)",
    "Dicrurus paradiseus": "Greater racket-tailed drongo (Bird)",
    "Glaucidium radiatum": "Jungle owlet (Bird)",
    "Psilopogon viridis": "White-cheeked barbet (Bird)",
    "Culicicapa ceylonensis": "Grey-headed canary-flycatcher (Bird)",
    "Ficedula nigrorufa": "Black-and-orange flycatcher (Bird)",
    "Ocyceros griseus": "Malabar grey hornbill (Bird)",
    "Duttaphrynus melanostictus": "Asian common toad (Land animal)",
    "Hoplobatrachus tigerinus": "Indian bullfrog (Land animal)",
    "Polypedates maculatus": "Common Indian tree frog (Land animal)",
    "Microhyla ornata": "Ornate narrow-mouthed frog (Land animal)"
  };
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const CLUSTER_COLORS = {
    "Cluster A": "#b580ff",
    "Cluster B": "#36d37c",
    "Cluster C": "#f6b73c",
    "Environmental Noise": "#8f9e96"
  };

  function audioUrl(p) {
    const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";
    return isLocal ? p.file_path : `https://xeno-canto.org/${p.xc_id}/download`;
  }
  function imgPath(sp) {
    return "data/raw/images/" + sp.replace(/ /g, "_") + ".jpg";
  }

  function drawSpectrogram(canvas, grid) {
    if (!canvas || !grid || !grid.length) return;
    const rows = grid.length, cols = grid[0].length;
    canvas.width = cols * 4;
    canvas.height = rows * 3;
    const ctx = canvas.getContext("2d");
    const cw = canvas.width / cols, ch = canvas.height / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = grid[rows - 1 - r][c] / 255;
        const R = Math.round(18 + 235 * Math.pow(v, 1.45));
        const G = Math.round(32 + 205 * Math.sin(v * Math.PI * 0.85));
        const B = Math.round(78 + 135 * (1 - v) * Math.sin(v * Math.PI));
        ctx.fillStyle = `rgb(${R},${G},${B})`;
        ctx.fillRect(c * cw, r * ch, Math.ceil(cw), Math.ceil(ch));
      }
    }
  }

  function renderTimelineHTML(tl) {
    if (!tl || !tl.segments || !tl.segments.length) return "";
    const badge = tl.has_overlapping_signals
      ? `<span class="tag UNCERTAIN">Overlapping / Multi-Species Detected</span>`
      : `<span class="tag KNOWN">Single Dominant Signal</span>`;
    return `<div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:rgba(10,22,16,0.75);border:1px solid var(--line)">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px">
        <b style="font-size:.86rem">Overlapping Signal Timeline (2.5s sliding windows)</b>
        <div>${badge} <span style="font-size:.8rem;color:var(--mut);margin-left:6px">Species: ${tl.unique_species_detected.length} · Noise windows: ${tl.noise_windows}/${tl.n_windows}</span></div>
      </div>
      <div class="tl-strip">` +
        tl.segments.slice(0, 10).map(s => {
          const cls = s.is_noise ? "noise" : (s.overlap ? "overlap" : "");
          const shortLbl = s.is_noise ? "Noise" : (s.overlap ? `${s.top1.split(" ")[1]} + ${s.top2.split(" ")[1]}` : s.top1.split(" ")[1]);
          return `<div class="tl-seg ${cls}" title="${s.label} (p1=${(s.conf1*100).toFixed(0)}%, noise=${(s.noise_prob*100).toFixed(0)}%)">
            <div style="color:var(--mut);font-size:.7rem">${s.start_s}–${s.end_s}s</div>
            <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${shortLbl}</div>
          </div>`;
        }).join("") +
      `</div></div>`;
  }

  async function initPhase3() {
    let preds, report, specs, camtrap;
    try {
      const [r1, r2, r3, r4] = await Promise.all([
        fetch("data/processed/predictions.json"),
        fetch("data/processed/eval_report.json"),
        fetch("data/processed/spectrograms.json"),
        fetch("data/processed/camera_trap_samples.json")
      ]);
      if (!r1.ok || !r2.ok) return;
      preds = await r1.json();
      report = await r2.json();
      specs = r3.ok ? await r3.json() : {};
      camtrap = r4.ok ? await r4.json() : [];
    } catch (e) {
      return;
    }

    const predById = {};
    preds.forEach(p => { predById[p.xc_id] = p; });

    // --- 0. Add Trends & Camera-Trap nav tabs and sections ---
    const nav = document.querySelector("nav");
    const main = document.querySelector("main");
    if (nav && !nav.querySelector('a[href="#trends"]')) {
      nav.insertAdjacentHTML("beforeend", '<a href="#trends">Trends</a><a href="#camtrap">Camera-Trap</a>');
    }
    if (main && !document.getElementById("trends")) {
      main.insertAdjacentHTML("beforeend", `<section id="trends"></section><section id="camtrap"></section>`);
    }

    // --- 1. Upgrade #home stats & 12-species gallery (Birds + Amphibians) ---
    const statsEl = document.getElementById("stats");
    if (statsEl) {
      statsEl.innerHTML = [
        [preds.length, "verified wildlife clips (birds + amphibians)"],
        [report.dataset.species_images, "iNaturalist camera-trap images"],
        [(report.metrics.multimodal_known_accuracy * 100).toFixed(1) + "%", "multimodal known accuracy"],
        [report.metrics.unknown_auroc_audio_only.toFixed(2), "unknown detection AUROC"]
      ].map(([n, l]) => `<div class="box"><span class="num">${n}</span>${l}</div>`).join("");
    }
    const homeGrid = document.querySelector("#wg-home-species .grid");
    if (homeGrid) {
      const counts = {};
      preds.forEach(p => { counts[p.species] = (counts[p.species] || 0) + 1; });
      const heldSet = new Set(report.dataset.held_out_unknown_species);
      homeGrid.innerHTML = Object.keys(COMMON_ALL).map(sp => {
        const isUnk = heldSet.has(sp);
        return `<div class="box" style="display:flex;align-items:center;gap:12px;padding:12px">
          <img src="${imgPath(sp)}" alt="${sp}" style="width:56px;height:56px;object-fit:cover;border-radius:10px;border:1px solid var(--line)">
          <div style="min-width:0">
            <span class="tag ${isUnk ? 'POSSIBLY_NEW' : 'KNOWN'}">${isUnk ? 'Held-out Unknown' : 'Known'}</span>
            <div style="font-weight:700;margin-top:3px">${sp}</div>
            <div style="font-size:.86em;color:var(--mut)">${COMMON_ALL[sp]} · ${counts[sp] || 0} clips</div>
          </div>
        </div>`;
      }).join("");
    }

    // --- 2. Upgrade #listen: strip legacy ESC-50 listeners, live spectrograms, threshold presets & overlapping timeline ---
    function stripListeners(el) {
      if (!el || !el.parentNode) return el;
      const clone = el.cloneNode(true);
      el.parentNode.replaceChild(clone, el);
      return clone;
    }
    const nhInput = stripListeners(document.getElementById("nh"));
    const cfInput = stripListeners(document.getElementById("cf"));
    const resetBtn = stripListeners(document.getElementById("reset"));
    const v1El = document.getElementById("v1");
    const v2El = document.getElementById("v2");
    const tallyEl = document.getElementById("tally");
    const specCanvas = document.getElementById("spec");
    const auEl = document.getElementById("au");
    const barsEl = document.getElementById("bars");
    const verdictEl = document.getElementById("verdict");
    const nowEl = document.getElementById("now");

    let tNov = report.thresholds.novel_high;
    let tConf = report.thresholds.confidence;
    const tNoise = report.thresholds.noise;
    let activePred = preds[0];

    // Add threshold presets right next to Reset button
    if (resetBtn && !document.getElementById("p3-presets")) {
      resetBtn.insertAdjacentHTML("afterend", `
        <span id="p3-presets" style="display:inline-flex;gap:6px;margin-left:8px;flex-wrap:wrap">
          <button type="button" data-preset="discovery">High-Recall Discovery</button>
          <button type="button" data-preset="precision">High-Precision Known</button>
        </span>`);
      document.getElementById("p3-presets").querySelectorAll("button").forEach(b => {
        b.onclick = () => {
          if (b.dataset.preset === "discovery") { tNov = 0.42; tConf = 0.62; }
          else { tNov = 0.72; tConf = 0.40; }
          if (nhInput) nhInput.value = tNov;
          if (cfInput) cfInput.value = tConf;
          updateTally();
        };
      });
    }

    function bucketFor(p) {
      if (p.noise_prob >= tNoise) return "NOISE";
      if (p.novelty_multimodal >= tNov) return "POSSIBLY_NEW";
      if (p.conf_multimodal >= tConf) return "KNOWN";
      return "UNCERTAIN";
    }

    function updateTally() {
      if (!v1El || !v2El || !tallyEl) return;
      v1El.textContent = tNov.toFixed(2);
      v2El.textContent = tConf.toFixed(2);
      const groups = [
        ["Known species (187 clips)", preds.filter(p => p.split !== "unknown_test")],
        ["Held-out unknown (40 clips)", preds.filter(p => p.split === "unknown_test")]
      ];
      const buckets = ["KNOWN", "POSSIBLY_NEW", "UNCERTAIN", "NOISE"];
      tallyEl.innerHTML = groups.map(([label, arr]) => {
        const parts = buckets.map(b => `${b}: <b>${arr.filter(x => bucketFor(x) === b).length}</b>`).join(" · ");
        return `<p style="margin:6px 0"><b>${label}</b> — ${parts}</p>`;
      }).join("");
      if (activePred) renderPhase3ListenDetails(activePred);
    }

    async function renderPhase3ListenDetails(p) {
      activePred = p;
      if (specCanvas && specs[p.xc_id]) drawSpectrogram(specCanvas, specs[p.xc_id]);
      const b = bucketFor(p);
      if (nowEl) nowEl.textContent = `Now showing: ${p.species} (${COMMON_ALL[p.species] || ""}) · XC${p.xc_id}`;
      if (verdictEl) {
        verdictEl.innerHTML = `<div style="display:flex;align-items:center;gap:12px;margin:8px 0">
          <img src="${imgPath(p.species)}" alt="${p.species}" style="width:64px;height:64px;object-fit:cover;border-radius:10px;border:1px solid var(--line)">
          <div>
            <span class="tag ${b}">${b.replace("_", " ")}</span>
            <span style="margin-left:6px;font-size:.85em;color:var(--mut)">Novelty: <b>${p.novelty_multimodal.toFixed(2)}</b> · Eco plausibility: <b>${(p.eco_plausibility * 100).toFixed(0)}%</b> · Elev: <b>${Math.round(p.altitude_m)}m</b></span>
            <div style="margin-top:4px"><b>True:</b> ${p.species} · <b>Model top:</b> ${p.pred_multimodal} (${(p.conf_multimodal * 100).toFixed(0)}%)</div>
          </div>
        </div>`;
      }
      if (barsEl) {
        const top5 = Object.entries(p.probs_multimodal).sort((a, b) => b[1] - a[1]).slice(0, 5);
        barsEl.innerHTML =
          top5.map(([sp, pr]) => `<div class="bar"><span style="font-size:.85em">${sp}</span><div><span style="display:block;width:${(pr * 100).toFixed(1)}%"></span></div>${(pr * 100).toFixed(0)}%</div>`).join("") +
          `<div id="p3-tl-box"></div>` +
          `<div id="p3-llm-box" style="margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--soft);border-left:3px solid var(--g);font-size:.9em"><i>Loading ecological AI explanation…</i></div>`;

        // Fetch ecological explanation & overlapping multi-species timeline in parallel
        const fd = new FormData();
        fd.append("xc_id", p.xc_id);
        fetch("/api/explain", { method: "POST", body: fd }).then(r => r.ok ? r.json() : null).then(data => {
          const box = document.getElementById("p3-llm-box");
          if (box && data) box.innerHTML = `<b>${data.explanation.source}:</b> ${data.explanation.summary}`;
        }).catch(() => {});

        fetch(`/api/timeline/${p.xc_id}`).then(r => r.ok ? r.json() : null).then(data => {
          const box = document.getElementById("p3-tl-box");
          if (box && data && data.timeline) box.innerHTML = renderTimelineHTML(data.timeline);
        }).catch(() => {});
      }
    }

    if (nhInput && cfInput) {
      nhInput.value = tNov;
      cfInput.value = tConf;
      nhInput.oninput = () => { tNov = parseFloat(nhInput.value); updateTally(); };
      cfInput.oninput = () => { tConf = parseFloat(cfInput.value); updateTally(); };
      if (resetBtn) {
        resetBtn.onclick = () => {
          tNov = report.thresholds.novel_high;
          tConf = report.thresholds.confidence;
          nhInput.value = tNov;
          cfInput.value = tConf;
          updateTally();
        };
      }
      updateTally();
    }

    if (auEl) {
      const obs = new MutationObserver(() => {
        const src = auEl.getAttribute("src") || "";
        const m = src.match(/\/(\d+)\.[a-z0-9]+$/i) || src.match(/xeno-canto\.org\/(\d+)\/download/i);
        if (m && predById[m[1]]) renderPhase3ListenDetails(predById[m[1]]);
      });
      obs.observe(auEl, { attributes: true, attributeFilter: ["src"] });
      if (preds[0]) renderPhase3ListenDetails(preds[0]);
    }

    // --- 3. Upgrade #groups3: Interactive 2D Self-Supervised Cluster Scatter Plot + Cluster Cards ---
    const g3 = document.getElementById("groups3");
    if (g3 && report.clustering) {
      const cl = report.clustering;
      const pts = cl.scatter_2d || [];
      g3.innerHTML = `<h2>Unknown Biological Clusters (Self-Supervised Learning)</h2>
        <p>${cl.method}. Separating <b>${cl.unfamiliar_count}</b> unfamiliar biological observations from environmental noise artefacts — Silhouette: <b>${cl.silhouette_score.toFixed(3)}</b>, NMI: <b>${cl.nmi_vs_ground_truth.toFixed(3)}</b>.</p>
        <div class="box" style="margin-bottom:14px">
          <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:.84rem;margin-bottom:8px;color:var(--mut)">` +
            Object.entries(CLUSTER_COLORS).map(([lbl, col]) => `<span><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${col};margin-right:5px"></span>${lbl}</span>`).join("") +
          `</div>
          <svg id="p3-ssl-svg" viewBox="0 0 100 56" style="width:100%;max-height:280px;background:rgba(7,17,12,0.85);border-radius:10px;border:1px solid var(--line)">` +
            [20, 40, 60, 80].map(v => `<line x1="${v}" y1="0" x2="${v}" y2="56" stroke="rgba(134,212,114,0.1)" stroke-width="0.25"/>`).join("") +
            pts.map(pt => {
              const col = CLUSTER_COLORS[pt.cluster] || "#7cd938";
              const yScaled = (pt.y / 100) * 50 + 3;
              const isNoise = pt.kind === "noise_artefact";
              return `<circle data-ssl-id="${pt.id}" data-kind="${pt.kind}" cx="${pt.x}" cy="${yScaled.toFixed(2)}" r="${isNoise ? 1.15 : 1.7}" fill="${col}" fill-opacity="${isNoise ? 0.55 : 0.9}" stroke="#07110c" stroke-width="0.25" style="cursor:${isNoise ? 'default' : 'pointer'}"><title>${pt.cluster} · ${pt.species} (${pt.locality})</title></circle>`;
            }).join("") +
          `</svg>
          <div id="p3-ssl-info" style="font-size:.85rem;color:var(--mut);margin-top:6px">Click any biological dot (purple/green/amber) to open and play it in Listen. Grey dots show environmental noise artefacts separated in latent space.</div>
        </div>
        <div class="grid">` + cl.clusters.map(c => {
          const sampleIds = c.xc_ids.slice(0, 6);
          return `<div class="box" style="padding:14px">
            <h3 style="margin-top:0"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${CLUSTER_COLORS[c.cluster_id]};margin-right:6px"></span>${c.cluster_id} (${c.size} clips)</h3>
            <p style="font-size:.86em;color:var(--mut);margin:4px 0 8px">Mean elevation: <b>${c.mean_altitude_m} m</b> · Hotspot: <b>${c.top_locality}</b> · Purity (eval): <b>${(c.purity * 100).toFixed(0)}%</b></p>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">` +
              sampleIds.map(id => {
                const pr = predById[id];
                return `<button type="button" data-cl-xc="${id}" style="font-size:.8em">XC${id}${pr ? ` · ${Math.round(pr.altitude_m)}m` : ""}</button>`;
              }).join("") +
            `</div>
            <div style="font-size:.84em;padding:8px;border-radius:8px;background:var(--soft)">
              <b>AI Cluster Brief:</b> Recurring unfamiliar vocalization pattern near ${c.top_locality} (~${c.mean_altitude_m} m); high priority for field biologist verification.
            </div>
          </div>`;
        }).join("") + `</div>`;

      const openClip = id => {
        const pr = predById[id];
        if (pr && auEl) {
          auEl.src = audioUrl(pr);
          auEl.play().catch(() => {});
          renderPhase3ListenDetails(pr);
          location.hash = "listen";
        }
      };
      g3.querySelectorAll("button[data-cl-xc]").forEach(b => b.onclick = () => openClip(b.dataset.clXc));
      const sslSvg = document.getElementById("p3-ssl-svg");
      if (sslSvg) {
        sslSvg.onclick = e => {
          const c = e.target.closest("circle[data-ssl-id]");
          if (c && c.dataset.kind === "biological") openClip(c.dataset.sslId);
        };
      }
    }

    // --- 4. New #trends section: Biodiversity Trends & Ecological Correlations ---
    const trendsSec = document.getElementById("trends");
    if (trendsSec && report.trends) {
      const tr = report.trends;
      const maxClipsBand = Math.max(1, ...tr.elevation_bands.map(b => b.clips));
      const maxMo = Math.max(1, ...tr.monthly_activity.map(m => m.birds + m.amphibians));
      const maxHot = Math.max(1, ...tr.unknown_hotspots.map(h => h.count));

      trendsSec.innerHTML = `<h2>Biodiversity Trends &amp; Ecological Correlations</h2>
        <p>Correlating acoustic detections, elevation bands (via Open-Meteo), seasonal vocalization activity across birds and amphibians, and unknown-species hotspots in the Western Ghats.</p>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
          <div class="box">
            <h3>Species Richness &amp; Unknowns by Elevation Band</h3>
            <p style="font-size:.84rem;color:var(--mut);margin:0 0 10px">Montane Shola (1,500+ m) concentrates endemic unknowns like <i>Ficedula nigrorufa</i>.</p>` +
            tr.elevation_bands.map(b => `
              <div style="margin:10px 0">
                <div style="display:flex;justify-content:space-between;font-size:.84rem;margin-bottom:4px">
                  <b>${b.band}</b>
                  <span style="color:var(--mut)">${b.species_richness} species · ${b.clips} clips · <b style="color:var(--POSSIBLY_NEW)">${b.unknown_clips} unknown</b></span>
                </div>
                <div style="height:10px;background:rgba(255,255,255,0.06);border-radius:999px;overflow:hidden;display:flex">
                  <div style="width:${((b.clips - b.unknown_clips) / maxClipsBand * 100).toFixed(1)}%;background:linear-gradient(90deg,#2fb56b,#7cd938)"></div>
                  <div style="width:${(b.unknown_clips / maxClipsBand * 100).toFixed(1)}%;background:#b580ff"></div>
                </div>
              </div>`).join("") +
          `</div>
          <div class="box">
            <h3>Unknown-Species Detection Hotspots</h3>
            <p style="font-size:.84rem;color:var(--mut);margin:0 0 10px">Top Western Ghats localities yielding held-out unfamiliar observations.</p>` +
            tr.unknown_hotspots.map(h => `
              <div style="margin:8px 0">
                <div style="display:flex;justify-content:space-between;font-size:.84rem;margin-bottom:3px">
                  <span>${h.locality}</span><b>${h.count} clips</b>
                </div>
                <div style="height:8px;background:rgba(255,255,255,0.06);border-radius:999px;overflow:hidden">
                  <div style="width:${(h.count / maxHot * 100).toFixed(1)}%;height:100%;background:linear-gradient(90deg,#8b5cf6,#cfa8ff)"></div>
                </div>
              </div>`).join("") +
          `</div>
        </div>
        <div class="box" style="margin-top:14px">
          <h3>Seasonal / Monthly Vocalization Activity (Birds vs. Amphibians)</h3>
          <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:8px;align-items:end;height:170px;padding-top:16px">` +
            tr.monthly_activity.map(m => {
              const hBird = Math.round((m.birds / maxMo) * 120);
              const hAmph = Math.round((m.amphibians / maxMo) * 120);
              return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px">
                <div style="font-size:.72rem;color:var(--mut)">${m.birds + m.amphibians}</div>
                <div style="width:100%;max-width:28px;display:flex;flex-direction:column-reverse;border-radius:6px;overflow:hidden">
                  <div style="height:${hBird}px;background:#36d37c" title="Birds: ${m.birds}"></div>
                  <div style="height:${hAmph}px;background:#f6b73c" title="Amphibians: ${m.amphibians}"></div>
                </div>
                <div style="font-size:.75rem;color:var(--mut)">${MONTHS[m.month - 1]}</div>
              </div>`;
            }).join("") +
          `</div>
          <div style="display:flex;gap:16px;font-size:.82rem;color:var(--mut);margin-top:10px">
            <span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#36d37c;margin-right:5px"></span>Birds</span>
            <span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#f6b73c;margin-right:5px"></span>Land Animals (Amphibians)</span>
          </div>
        </div>`;
    }

    // --- 5. New #camtrap section: Camera-Trap Observations Gallery (Clean vs Blurred/Occluded Stress Test) ---
    const ctSec = document.getElementById("camtrap");
    if (ctSec && camtrap.length) {
      let degradedMode = false;
      function renderCamTrap() {
        ctSec.innerHTML = `<h2>Camera-Trap Observations &amp; Robustness Stress Test</h2>
          <p>Research-grade iNaturalist wildlife imagery across all 12 Western Ghats birds &amp; amphibians. Toggle <b>Blur + Foliage Occlusion</b> to inspect model resilience on degraded field camera-trap frames.</p>
          <div style="margin:10px 0 14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <button type="button" id="ct-clean" aria-pressed="${!degradedMode}">Clean Camera-Trap View</button>
            <button type="button" id="ct-deg" aria-pressed="${degradedMode}">Simulated Blur + Partial Occlusion</button>
            <span style="font-size:.85rem;color:var(--mut);margin-left:auto">Clean Vision Acc: <b>${(report.metrics.vision_only_known_accuracy_clean * 100).toFixed(0)}%</b> · Blurred+Occluded: <b>${(report.metrics.vision_only_known_accuracy_blurred_occluded * 100).toFixed(0)}%</b></span>
          </div>
          <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">` +
          camtrap.map(c => {
            const pred = degradedMode ? c.pred_degraded : c.pred_clean;
            const conf = degradedMode ? c.conf_degraded : c.conf_clean;
            const match = !c.is_unknown && pred === c.species;
            const badge = c.is_unknown ? `<span class="tag POSSIBLY_NEW">Held-out Unknown</span>` : (match ? `<span class="tag KNOWN">Matched</span>` : `<span class="tag UNCERTAIN">Needs Audio Fusion</span>`);
            return `<div class="box" style="padding:10px;overflow:hidden">
              <div style="position:relative;border-radius:10px;overflow:hidden;height:150px;background:#08120d">
                <img src="${c.file_path}" alt="${c.species}" style="width:100%;height:100%;object-fit:cover;${degradedMode ? 'filter:blur(2.5px) brightness(0.82)' : ''}">
                ${degradedMode ? '<div style="position:absolute;top:0;left:0;width:36%;height:36%;background:rgba(12,24,16,0.92);border-bottom-right-radius:18px;font-size:.68rem;padding:4px;color:var(--mut)">Foliage occlusion</div>' : ''}
              </div>
              <div style="margin-top:8px">
                ${badge}
                <div style="font-weight:700;margin-top:4px;font-size:.92rem">${c.species}</div>
                <div style="font-size:.8rem;color:var(--mut)">${COMMON_ALL[c.species] || ""}</div>
                <div style="font-size:.8rem;margin-top:5px">Vision pred: <b>${pred}</b> (${(conf * 100).toFixed(0)}%)</div>
                <div style="font-size:.76rem;color:var(--mut);margin-top:2px">${c.observed_on || "—"} · <a href="${c.obs_url}" target="_blank">iNat #${c.obs_id}</a></div>
              </div>
            </div>`;
          }).join("") + `</div>`;
        document.getElementById("ct-clean").onclick = () => { degradedMode = false; renderCamTrap(); };
        document.getElementById("ct-deg").onclick = () => { degradedMode = true; renderCamTrap(); };
      }
      renderCamTrap();
    }

    // --- 6. Replace legacy #quality tab with Real Dataset Preprocessing & Integration Report ---
    const qualSec = document.getElementById("quality");
    if (qualSec) {
      qualSec.innerHTML = `<h2>Data Preprocessing &amp; Integration Report</h2>
        <p>Heterogeneous bioacoustic, visual, and ecological metadata ingested, cleaned, and verified for the Western Ghats &amp; India biodiversity pipeline.</p>
        <div class="grid">
          <div class="box"><span class="num">227</span>Verified wildlife audio clips (12 species)</div>
          <div class="box"><span class="num">40</span>Environmental noise clips (rain, wind, chainsaw, engine)</div>
          <div class="box"><span class="num">240</span>Creative Commons iNaturalist images (20/species)</div>
          <div class="box"><span class="num">100%</span>Elevation &amp; coordinate completeness (Open-Meteo)</div>
        </div>
        <div class="box">
          <h3>Automated Data Hygiene &amp; Attribution</h3>
          <ul style="margin:8px 0 0;padding-left:20px;color:#cde0d4">
            <li><b>Coordinate &amp; Date Filtering:</b> Dropped records lacking valid GPS coordinates or dates (including 118 coordinate-redacted records for <i>Gracula religiosa</i> and <i>Copsychus malabaricus</i>).</li>
            <li><b>Diversity Sampling:</b> Capped recordings at &le; 3 per recordist to prevent recordist/microphone leakage across train &amp; test splits.</li>
            <li><b>Elevation Enrichment:</b> Filled 23 missing <code>altitude_m</code> entries using the Open-Meteo Elevation API.</li>
            <li><b>Audio Integrity Verification:</b> Every downloaded clip verified decodable via macOS <code>afinfo</code>/<code>afconvert</code> (0 corrupt files retained).</li>
            <li><b>Open Licensing:</b> All recordist and iNaturalist observer licences logged in <a href="data/external/LICENSES.md" target="_blank">data/external/LICENSES.md</a>.</li>
          </ul>
        </div>`;
    }

    // --- 7. Upgrade #report with KPI Cards + Modality Ablation Table + 10x10 Confusion Matrix ---
    const repSec = document.getElementById("report");
    if (repSec) {
      const m = report.metrics;
      const cm = report.confusion_matrix_known_test;
      const abl = report.ablation || [];
      repSec.innerHTML = `<h2>Model Report (Multimodal Open-Set Evaluation)</h2>
        <p>Evaluated on <b>${report.dataset.wildlife_audio_clips}</b> wildlife clips (birds + amphibians), <b>${report.dataset.noise_audio_clips}</b> environmental noise clips, and <b>${report.dataset.species_images}</b> iNaturalist images. Held-out unknown species (never trained): <code>${report.dataset.held_out_unknown_species.join("</code>, <code>")}</code>.</p>
        <div class="grid">
          <div class="box"><span class="num">${(m.multimodal_known_accuracy * 100).toFixed(1)}%</span>Multimodal Known Accuracy</div>
          <div class="box"><span class="num">${m.unknown_auroc_audio_only.toFixed(3)}</span>Unknown Detection AUROC</div>
          <div class="box"><span class="num">${(m.noise_rejection_rate * 100).toFixed(0)}%</span>Noise Rejection Rate</div>
          <div class="box"><span class="num">${(m.unknown_flagged_non_known_rate * 100).toFixed(1)}%</span>Unknown Flagged Non-Known</div>
        </div>
        <h3>Modality Ablation Study</h3>
        <div class="box scroll"><table>
          <tr><th>Modality Configuration</th><th>Known Test Accuracy</th><th>Details</th></tr>` +
          abl.map(a => `<tr><td><b>${a.modality}</b></td><td><b>${(a.known_acc * 100).toFixed(1)}%</b></td><td style="color:var(--mut)">${a.notes}</td></tr>`).join("") +
        `</table></div>
        <h3 style="margin-top:18px">Known-Species Test Confusion Matrix (Multimodal)</h3>
        <div class="box scroll"><table style="font-size:.82em">
          <tr><th>True \\ Pred</th>${cm.labels.map(l => `<th>${l.split(" ")[0][0]}. ${l.split(" ")[1]}</th>`).join("")}</tr>` +
          cm.matrix.map((row, idx) => `<tr><td><b>${cm.labels[idx]}</b></td>${row.map((v, j) => `<td style="text-align:center;${idx === j && v > 0 ? 'background:var(--soft);font-weight:700;color:#96f05c' : ''}">${v}</td>`).join("")}</tr>`).join("") +
        `</table></div>`;
    }

    // --- 8. Upgrade #test ("Test a sound") to Multimodal Upload + Overlapping Timeline + Ecological AI ---
    const testSec = document.getElementById("test");
    if (testSec) {
      testSec.innerHTML = `<h2>Multimodal Analyzer (Audio + Camera-Trap + Ecological AI)</h2>
        <p>Upload a wildlife audio recording, an optional camera-trap photo, and Western Ghats coordinates/elevation. Runs open-set multimodal fusion, sliding-window overlapping signal detection, conflict resolution, and ecological AI reasoning.</p>
        <form id="p3-mm-form" class="box" style="padding:16px;display:grid;gap:12px">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px">
            <div>
              <label><b>1. Wildlife Audio (.wav / .mp3)</b></label>
              <input type="file" id="p3-audio" accept="audio/*" style="margin-top:6px;width:100%">
              <audio id="p3-au-prev" controls style="width:100%;margin-top:8px;display:none"></audio>
            </div>
            <div>
              <label><b>2. Camera-Trap Photo (optional)</b></label>
              <input type="file" id="p3-image" accept="image/*" style="margin-top:6px;width:100%">
              <img id="p3-img-prev" alt="Preview" style="max-height:110px;border-radius:10px;margin-top:8px;display:none;border:1px solid var(--line)">
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px">
            <label>Latitude <input type="number" step="0.001" id="p3-lat" value="11.41" style="width:100%;margin-top:4px"></label>
            <label>Longitude <input type="number" step="0.001" id="p3-lon" value="76.70" style="width:100%;margin-top:4px"></label>
            <label>Elevation (m) <input type="number" step="10" id="p3-alt" value="1600" style="width:100%;margin-top:4px"></label>
          </div>
          <div><button type="submit" class="cta" style="padding:10px 18px">Analyze Observation (Multimodal + Ecological AI)</button></div>
        </form>
        <div id="p3-mm-out" class="box" style="margin-top:14px;padding:16px;display:none"></div>`;

      const auIn = document.getElementById("p3-audio");
      const imgIn = document.getElementById("p3-image");
      const auPrev = document.getElementById("p3-au-prev");
      const imgPrev = document.getElementById("p3-img-prev");
      const outBox = document.getElementById("p3-mm-out");

      auIn.onchange = () => { if (auIn.files[0]) { auPrev.src = URL.createObjectURL(auIn.files[0]); auPrev.style.display = "block"; } };
      imgIn.onchange = () => { if (imgIn.files[0]) { imgPrev.src = URL.createObjectURL(imgIn.files[0]); imgPrev.style.display = "block"; } };

      document.getElementById("p3-mm-form").onsubmit = async e => {
        e.preventDefault();
        if (!auIn.files[0] && !imgIn.files[0]) {
          outBox.style.display = "block";
          outBox.innerHTML = "<p>Please select at least an audio recording or a camera-trap photo.</p>";
          return;
        }
        outBox.style.display = "block";
        outBox.innerHTML = "<p>Running multimodal open-set inference, overlapping signal scan &amp; ecological reasoning…</p>";
        const fd = new FormData();
        if (auIn.files[0]) fd.append("audio", auIn.files[0]);
        if (imgIn.files[0]) fd.append("image", imgIn.files[0]);
        fd.append("latitude", document.getElementById("p3-lat").value);
        fd.append("longitude", document.getElementById("p3-lon").value);
        fd.append("altitude_m", document.getElementById("p3-alt").value);
        try {
          const resp = await fetch("/api/predict", { method: "POST", body: fd });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.detail || "Inference failed");
          const top5 = Object.entries(data.probs).sort((a, b) => b[1] - a[1]).slice(0, 5);
          outBox.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px">
              <span class="tag ${data.verdict}" style="font-size:1em">${data.verdict.replace("_", " ")}</span>
              <b>${data.pred_multimodal}</b> (${data.pred_common})
              <span style="color:var(--mut)">Mode: ${data.mode} · Confidence: ${(data.conf_multimodal * 100).toFixed(1)}% · Novelty: ${data.novelty_multimodal.toFixed(2)} · Noise: ${(data.noise_prob * 100).toFixed(1)}% · Eco plausibility: ${(data.eco_plausibility * 100).toFixed(0)}%</span>
            </div>
            ${data.modality_conflict ? `<p style="color:var(--UNCERTAIN);font-weight:600">Modality conflict detected (Audio: ${data.pred_audio} vs Vision: ${data.pred_vision}) — resolved via confidence + ecological fusion.</p>` : ""}
            ${data.spectrogram ? `<canvas id="p3-pred-spec" style="width:100%;max-height:110px;border-radius:10px;margin:8px 0"></canvas>` : ""}
            ${data.timeline ? renderTimelineHTML(data.timeline) : ""}
            <div style="padding:10px 12px;border-radius:10px;background:var(--soft);border-left:3px solid var(--g);margin:10px 0">
              <b>${data.explanation.source}:</b> ${data.explanation.summary}
            </div>
            <div>${top5.map(([sp, pr]) => `<div class="bar"><span style="font-size:.85em">${sp}</span><div><span style="display:block;width:${(pr * 100).toFixed(1)}%"></span></div>${(pr * 100).toFixed(0)}%</div>`).join("")}</div>`;
          if (data.spectrogram) drawSpectrogram(document.getElementById("p3-pred-spec"), data.spectrogram);
        } catch (err) {
          outBox.innerHTML = `<p style="color:var(--UNCERTAIN)">Error: ${err.message}</p>`;
        }
      };
    }

    if (typeof window.route === "function") window.route();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => setTimeout(initPhase3, 350));
  } else {
    setTimeout(initPhase3, 350);
  }
})();
