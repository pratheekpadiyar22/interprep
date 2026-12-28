(function (global) {
  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escJsArg(val) {
    return String(val ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/[\r\n]/g, " ")
      .replace(/</g, "\\x3c");
  }

  let latestFeedbackResult = null;
  let latestReportAttempts = [];

  function renderBossMapHtml(tracks, attempts) {
    const map = global.InterPrepGame ? global.InterPrepGame.computeBossMap(tracks, attempts) : [];
    if (!map.length) return "<p class='empty-copy'>No open tracks available yet.</p>";
    return `<div class="boss-map-grid">
      ${map.map(item => `
        <div class="boss-map-row">
          <div class="boss-map-track">
            <span class="boss-map-name">${esc(item.name)}</span>
            <span class="boss-map-group">${esc(item.group)}</span>
          </div>
          <div class="boss-map-path">
            ${item.rounds.map((r, idx) => `
              <span class="boss-node ${r.beaten ? "beaten" : ""}" title="${esc(r.round)}${r.beaten ? " — Beaten (70+)" : ""}">
                <span class="boss-node-dot">${r.beaten ? "✓" : idx + 1}</span>
                <span class="boss-node-label">${esc(r.round)}</span>
              </span>
              ${idx < item.rounds.length - 1 ? `<span class="boss-arrow" aria-hidden="true">→</span>` : ""}
            `).join("")}
          </div>
        </div>
      `).join("")}
    </div>`;
  }

  function renderTracks(tracks, selectedSubTrack, attempts = []) {
    const game = global.InterPrepGame;
    const roundMode = document.getElementById("round-select")?.value || "Full";
    const diffLabel = document.getElementById("difficulty-select")?.value || "Standard";

    const openSubs = [];
    const comingSoon = [];
    (tracks || []).forEach(t => {
      (t.subs || []).forEach(s => {
        if (s.open) openSubs.push({ ...s, group: t.name });
        else comingSoon.push({ ...s, group: t.name });
      });
    });

    const cardsHtml = openSubs.map(s => {
      const sel = selectedSubTrack === s.name;
      const persona = game
        ? game.getInterviewerForTrackRound(s.name, roundMode === "Full" ? "Technical" : roundMode)
        : { name: "Daniel Mercer", role: "Banker", personality: "Brisk & analytical", difficulty: "Tough", accent: "#4F46E5", accentSoft: "#EEF2FF", portrait: "" };
      const mapItem = game ? game.computeBossMap(tracks, attempts).find(x => x.name === s.name) : null;
      const beatenCount = mapItem ? mapItem.rounds.filter(r => r.beaten).length : 0;

      const isAmber = persona.key === "audit";
      const stripTextColor = isAmber ? "#172033" : "#FFFFFF";
      const stripBg = isAmber ? "#F59E0B" : persona.accent;
      const shownDiff = diffLabel === "Standard" ? persona.difficulty : diffLabel;
      const diffMeta = game ? game.getDifficultyMeta(shownDiff) : { count: 1, fire: "sm", name: shownDiff };
      const skullHtml = game ? game.getSkullHtml(shownDiff) : "";
      const stats = game ? game.getTrackStats(s.name, roundMode, attempts) : { bestScore: null, stamp: null };

      const statusStamp = stats.stamp === "defeated"
        ? `<span class="boss-stamp defeated" aria-label="Defeated">★ DEFEATED</span>`
        : stats.stamp === "rematch"
          ? `<span class="boss-stamp rematch" aria-label="Rematch">REMATCH</span>`
          : "";

      return `
        <div class="opponent-card-slot ${sel ? "selected" : ""}" data-fire="${esc(diffMeta.fire)}">
          <div class="pixel-fire" aria-hidden="true">
            <span class="pf-col c1"></span>
            <span class="pf-col c2"></span>
            <span class="pf-col c3"></span>
            <span class="pf-col c4"></span>
            <span class="pf-col c5"></span>
            <span class="pf-col c6"></span>
            <span class="pf-col c7"></span>
          </div>
          <div class="opponent-flip-wrap">
            <div class="opponent-card ${sel ? "selected" : ""}"
              role="button"
              tabindex="0"
              style="--strip-bg:${esc(stripBg)};--strip-fg:${esc(stripTextColor)};"
              aria-pressed="${sel ? "true" : "false"}"
              onclick="selectSubTrack('${escJsArg(s.name)}')"
              onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectSubTrack('${escJsArg(s.name)}');}">
              <div class="card-face card-front">
                ${sel ? `<span class="challenger-stamp" aria-hidden="true">CHALLENGER READY</span>` : statusStamp}
                <div class="opponent-top">
                  <div class="opponent-portrait-frame">
                    <img class="opponent-portrait" src="${esc(persona.portrait)}" alt="${esc(persona.name)}" />
                  </div>
                  <div class="opponent-id">
                    <div class="opponent-track">${esc(s.name)}</div>
                    <div class="opponent-role">${esc(persona.role)}</div>
                    <div class="opponent-meta-row">
                      <span class="opponent-diff-pill">${skullHtml}<span>${esc(diffMeta.name)}</span></span>
                      <span class="opponent-beaten-pill">${beatenCount}/3</span>
                    </div>
                  </div>
                </div>
                <div class="opponent-name-strip">
                  <span>${esc(persona.name)}</span>
                  <button type="button" class="card-flip-btn" onclick="toggleCardFlip(this, event)" aria-label="Show stats for ${esc(s.name)}">↺ Stats</button>
                </div>
                <p class="opponent-personality">${esc(persona.personality)}</p>
                ${mapItem ? `
                  <div class="opponent-mini-map">
                    ${mapItem.rounds.map((r, i) => `
                      <span class="mini-node ${r.beaten ? "beaten" : ""}">${r.beaten ? "✓ " : ""}${esc(r.round)}</span>
                      ${i < 2 ? `<span class="mini-arrow" aria-hidden="true">→</span>` : ""}
                    `).join("")}
                  </div>
                ` : ""}
              </div>

              <div class="card-face card-back">
                <div class="opponent-name-strip">
                  <span>${esc(persona.name)}</span>
                  <button type="button" class="card-flip-btn" onclick="toggleCardFlip(this, event)" aria-label="Back to card front">↺ Front</button>
                </div>
                <div class="card-back-stats">
                  <div class="cb-stat">
                    <span class="cb-label">STRENGTH</span>
                    <span class="cb-value">${esc(persona.strength || "Structured judgment")}</span>
                  </div>
                  <div class="cb-stat">
                    <span class="cb-label">STYLE</span>
                    <span class="cb-value">${esc(persona.style || persona.personality)}</span>
                  </div>
                  <div class="cb-stat">
                    <span class="cb-label">MY BEST SCORE</span>
                    <span class="cb-value cb-score">${stats.bestScore !== null ? `${Math.round(stats.bestScore)} / 100` : "Not attempted"}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>`;
    }).join("");

    const soonHtml = comingSoon.length
      ? `<div class="coming-soon-strip">
          <span class="coming-soon-label">Coming soon:</span>
          ${comingSoon.map(s => `<span class="badge">${esc(s.name)}</span>`).join("")}
        </div>`
      : "";

    const gridEl = document.getElementById("tracks-grid");
    gridEl.classList.toggle("has-selection", openSubs.some(s => s.name === selectedSubTrack));
    gridEl.innerHTML = cardsHtml + soonHtml;
    if (typeof global.observePixelFire === "function") {
      global.observePixelFire();
    }

    const bossMapContainer = document.getElementById("tracks-boss-map");
    if (bossMapContainer) {
      bossMapContainer.innerHTML = renderBossMapHtml(tracks, attempts);
    }
  }

  function computeTopTwoFixes(res) {
    const fixes = [];
    if (res.missedPoints && res.missedPoints.length) {
      res.missedPoints.slice(0, 2).forEach(m => {
        fixes.push({ title: m, detail: "Include this point directly and support it with reasoning or numbers." });
      });
    }
    if (fixes.length < 2 && res.weights && res.ratings) {
      const sorted = Object.entries(res.weights)
        .map(([name, w]) => ({ name, rating: Number(res.ratings[name] ?? 0), weight: w, evidence: res.evidence?.[name] || "" }))
        .sort((a, b) => a.rating - b.rating || b.weight - a.weight);
      for (const item of sorted) {
        if (fixes.length >= 2) break;
        if (!fixes.some(f => f.title === item.name)) {
          fixes.push({
            title: `Strengthen ${item.name} (${item.rating}/4)`,
            detail: item.evidence || `Weight: ${item.weight}% of this round's score.`
          });
        }
      }
    }
    return fixes.slice(0, 2);
  }

  function renderFeedback(res, session) {
    latestFeedbackResult = res;
    const game = global.InterPrepGame;
    const persona = game ? game.getInterviewer(res.questionObj?.persona) : null;
    const score = Number(res.bestScore ?? res.total ?? 0);
    const defeated = Boolean(res.defeated || score >= 70);

    const sub = document.getElementById("feedback-sub");
    if (sub) sub.textContent = res.feedback || "Criterion-by-criterion marking against the locked rubric.";
    document.getElementById("feedback-empty").style.display = "none";
    document.getElementById("feedback-content").style.display = "grid";

    const scoreEl = document.getElementById("fb-total-score");
    if (scoreEl) scoreEl.textContent = `${Math.round(score)}`;

    const heroCard = document.getElementById("fb-hero-card");
    if (heroCard) {
      heroCard.classList.toggle("defeated", defeated);
      heroCard.classList.toggle("rematch", !defeated);
    }

    const badge = document.getElementById("fb-outcome-badge");
    badge.textContent = defeated ? "Boss defeated" : "Rematch";
    badge.className = `badge ${defeated ? "badge-success" : "badge-danger"}`;

    const metaEl = document.getElementById("fb-boss-meta");
    if (metaEl) {
      metaEl.textContent = `${res.questionObj?.subTrack || ""} · ${res.questionObj?.round || ""}${persona ? " · " + persona.name : ""}`;
    }

    const evalBadge = document.getElementById("fb-evaluator-badge");
    if (evalBadge) {
      if (res.evaluator) {
        const isGemini = String(res.evaluator).startsWith("Gemini");
        const isGuardrail = res.evaluator === "Guardrail";
        evalBadge.style.display = "inline-flex";
        evalBadge.textContent = res.evaluator;
        evalBadge.title = res.evaluatorError ? `Fallback reason: ${res.evaluatorError}` : "";
        evalBadge.className = `badge ${isGemini ? "badge-gold" : isGuardrail ? "badge-danger" : ""}`;
      } else {
        evalBadge.style.display = "none";
      }
    }

    const cap = document.getElementById("fb-cap-notice");
    cap.style.display = res.cappedAt50 ? "block" : "none";
    if (res.cappedAt50) cap.textContent = "Technical Guardrail Applied: Core concept error capped score at 50.";

    // Top 2 things to fix
    const topFixesEl = document.getElementById("fb-top-fixes");
    if (topFixesEl) {
      const fixes = computeTopTwoFixes(res);
      topFixesEl.innerHTML = fixes.length
        ? fixes.map((f, i) => `
            <div class="fix-item">
              <span class="fix-num">${i + 1}</span>
              <div>
                <div class="fix-title">${esc(f.title)}</div>
                <div class="fix-detail">${esc(f.detail)}</div>
              </div>
            </div>`).join("")
        : `<p class="empty-copy" style="color:var(--success);margin:0;">Strong round — every expected point landed.</p>`;
    }

    // Full rubric
    document.getElementById("fb-criteria-list").innerHTML = Object.entries(res.weights || {}).map(([c, w]) => `
      <div class="criterion-row">
        <div class="criterion-head"><span>${esc(c)} (${esc(w)}%)</span><span style="color:var(--primary);font-weight:700;">${esc(res.ratings[c])} / 4</span></div>
        <div class="criterion-bar"><div class="criterion-fill" style="width:${(res.ratings[c] / 4) * 100}%;"></div></div>
        <div class="criterion-evidence">${esc(res.evidence[c])}</div>
      </div>`).join("");

    document.getElementById("fb-missed-list").innerHTML = (res.missedPoints || []).length
      ? res.missedPoints.map(m => `<li>${esc(m)}</li>`).join("")
      : "<li style='color:var(--success);list-style:none;'>All expected points addressed!</li>";

    document.getElementById("fb-model-answer").textContent = res.questionObj?.modelAnswer || "";

    const shareBtn = `<button class="btn" onclick="downloadLatestResultCard()">↓ Share Card</button>`;
    const rematchQid = res.questionObj?.id;
    const rematchBtn = !defeated && rematchQid
      ? `<button class="btn btn-gold" onclick="startInterviewSession('${escJsArg(rematchQid)}')">Rematch?</button>`
      : "";
    document.getElementById("feedback-actions").innerHTML = session && session.index + 1 < session.queue.length
      ? `${shareBtn}${rematchBtn}<button class="btn" onclick="navigateTo('report')">View Report</button><button class="btn ${defeated ? "btn-gold" : ""}" onclick="advanceToNextBoss()">Next Boss: ${esc(session.queue[session.index + 1].round)} →</button>`
      : `${shareBtn}${rematchBtn}<button class="btn" onclick="navigateTo('tracks')">New Track</button><button class="btn ${defeated ? "btn-gold" : ""}" onclick="navigateTo('report')">Trophy Room →</button>`;
  }

  function downloadLatestResultCard() {
    if (!latestFeedbackResult || !global.InterPrepGame) return;
    const r = latestFeedbackResult;
    const p = global.InterPrepGame.getInterviewer(r.questionObj?.persona);
    const score = Number(r.bestScore ?? r.total ?? 0);
    global.InterPrepGame.downloadResultCard({
      score,
      bossName: p.name,
      bossRole: p.role,
      track: r.questionObj?.subTrack || "Finance",
      round: r.questionObj?.round || "Interview",
      dateLabel: new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
      defeated: Boolean(r.defeated || score >= 70),
      accent: p.accent
    });
  }

  function renderProgressChart() {
    const container = document.getElementById("rep-progress-chart");
    if (!container) return;
    const trackFilter = document.getElementById("chart-filter-track")?.value || "All";
    const roundFilter = document.getElementById("chart-filter-round")?.value || "All";

    const filtered = [...latestReportAttempts]
      .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0))
      .filter(a => (trackFilter === "All" || a.questionObj?.subTrack === trackFilter))
      .filter(a => (roundFilter === "All" || a.questionObj?.round === roundFilter));

    if (!filtered.length) {
      container.innerHTML = `<div class="chart-empty">
        <div class="chart-empty-icon">📈</div>
        <div class="chart-empty-title">No attempts match yet</div>
        <p class="empty-copy" style="margin:0;">Complete an interview round to see your score trend climb toward 70+.</p>
      </div>`;
      return;
    }

    const w = 640;
    const h = 210;
    const padL = 38;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;

    const pts = filtered.map((a, i) => {
      const score = Math.max(0, Math.min(100, Number(a.bestScore ?? a.total ?? 0)));
      const x = filtered.length === 1 ? padL + innerW / 2 : padL + (i / (filtered.length - 1)) * innerW;
      const y = padT + (1 - score / 100) * innerH;
      return { x, y, score, label: `${i + 1}`, round: a.questionObj?.round || "", sub: a.questionObj?.subTrack || "" };
    });

    const passY = padT + (1 - 70 / 100) * innerH;
    const poly = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPath = pts.length > 1
      ? `M ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L ")} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : "";

    const isTrophy = typeof document !== "undefined" && document.body?.classList?.contains("trophy-mode");
    const lineColor = isTrophy ? "#C8921E" : "#2F5BEA";
    const fillColor = isTrophy ? "rgba(229,181,59,0.20)" : "rgba(47,91,234,0.09)";
    const axisColor = isTrophy ? "#1B2A4A" : "#5B6475";
    const gridColor = isTrophy ? "#EFE3C2" : "#E2E8F0";

    container.innerHTML = `
      <svg class="progress-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Score progress chart">
        ${[0, 25, 50, 75, 100].map(val => {
          const y = padT + (1 - val / 100) * innerH;
          return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="${gridColor}" stroke-width="1"/>
                  <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="${axisColor}">${val}</text>`;
        }).join("")}
        <line x1="${padL}" y1="${passY}" x2="${w - padR}" y2="${passY}" stroke="#15803D" stroke-width="1.5" stroke-dasharray="5,4"/>
        <text x="${w - padR}" y="${passY - 5}" text-anchor="end" font-size="10.5" font-weight="600" fill="#15803D">Pass 70</text>
        ${areaPath ? `<path d="${areaPath}" fill="${fillColor}"/>` : ""}
        ${pts.length > 1 ? `<polyline points="${poly}" fill="none" stroke="${lineColor}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
        ${pts.map(p => `
          <g>
            <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="${p.score >= 70 ? "#15803D" : lineColor}" stroke="#FFFFFF" stroke-width="2">
              <title>Attempt ${esc(p.label)}: ${esc(p.score)}/100 (${esc(p.sub)} · ${esc(p.round)})</title>
            </circle>
            <text x="${p.x.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10.5" fill="${axisColor}">#${esc(p.label)}</text>
          </g>
        `).join("")}
      </svg>`;
  }

  function renderBadges(attempts) {
    const el = document.getElementById("rep-badges");
    if (!el || !global.InterPrepGame) return;
    const badges = global.InterPrepGame.computeBadges(attempts);
    el.innerHTML = badges.map(b => `
      <div class="achievement-card ${b.unlocked ? "unlocked" : "locked"}">
        <div class="achievement-icon" aria-hidden="true">${b.icon}</div>
        <div>
          <div class="achievement-title">${esc(b.title)}</div>
          <div class="achievement-desc">${esc(b.desc)}</div>
        </div>
        <span class="badge ${b.unlocked ? "badge-success" : ""}">${b.unlocked ? "Unlocked" : "Locked"}</span>
      </div>`).join("");
  }

  function renderReportAuthRequired() {
    const guard = document.getElementById("report-auth-guard");
    const content = document.getElementById("report-content");
    const badge = document.getElementById("rep-storage-badge");
    if (guard) guard.style.display = "block";
    if (content) content.style.display = "none";
    if (badge) badge.style.display = "none";
  }

  function renderReport(data, tracks = []) {
    const guard = document.getElementById("report-auth-guard");
    const content = document.getElementById("report-content");
    const badge = document.getElementById("rep-storage-badge");
    if (guard) guard.style.display = "none";
    if (content) content.style.display = "block";
    if (badge) {
      badge.style.display = "inline-flex";
      const isCloud = data.storage === "firestore";
      badge.textContent = isCloud ? "🔒 Private · Firestore" : "🔒 Private · Local Dev";
      badge.className = `badge ${isCloud ? "badge-success" : "badge-gold"}`;
      badge.title = data.owner?.email ? `Viewing private records for ${data.owner.email}` : "";
    }
    latestReportAttempts = data.attempts || [];

    document.getElementById("rep-total-attempts").textContent = data.totalAttempts;
    document.getElementById("rep-pass-rate").textContent = `${data.passRate}%`;
    document.getElementById("rep-weakest").textContent = data.weakestArea;

    // Populate chart track filter options once from tracks + attempts
    const trackSel = document.getElementById("chart-filter-track");
    if (trackSel) {
      const prev = trackSel.value || "All";
      const names = new Set();
      (tracks || []).forEach(t => (t.subs || []).forEach(s => { if (s.open) names.add(s.name); }));
      latestReportAttempts.forEach(a => { if (a.questionObj?.subTrack) names.add(a.questionObj.subTrack); });
      trackSel.innerHTML = `<option value="All">All Tracks</option>${[...names].map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}`;
      if ([...trackSel.options].some(o => o.value === prev)) trackSel.value = prev;
    }

    renderBadges(latestReportAttempts);
    renderProgressChart();

    const bossMapEl = document.getElementById("rep-boss-map");
    if (bossMapEl) {
      bossMapEl.innerHTML = renderBossMapHtml(tracks, latestReportAttempts);
    }

    document.getElementById("rep-skill-bars").innerHTML = (data.skillAverages || []).map(i => `
      <div style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:5px;">
          <span>${esc(i.name)}</span><span style="color:var(--primary);font-weight:700;">${esc(i.pct)}%</span>
        </div>
        <div class="criterion-bar"><div class="criterion-fill" style="width:${Number(i.pct) || 0}%;"></div></div>
      </div>`).join("");

    document.getElementById("rep-rematches").innerHTML = (data.rematches || []).length
      ? data.rematches.map(r => `
        <div class="list-item">
          <div>
            <div style="font-weight:600;">${esc(r.subTrack)} · ${esc(r.round)}</div>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:3px;">${esc(String(r.question || "").slice(0, 70))}...</div>
            <div style="font-size:0.75rem;color:var(--danger);margin-top:4px;">Last: ${esc(r.lastScore)}/100 · ${esc(r.dueIn)}</div>
          </div>
          <button class="btn btn-gold btn-sm" onclick="startInterviewSession('${escJsArg(r.id)}')">Rematch</button>
        </div>`).join("")
      : "<p style='color:var(--text-muted);font-size:0.88rem;'>No failed bosses waiting for a rematch.</p>";

    document.getElementById("rep-history").innerHTML = latestReportAttempts.length
      ? latestReportAttempts.map((a, idx) => `
        <div class="list-item">
          <div>
            <div style="font-weight:600;">${esc(a.questionObj.subTrack)} · ${esc(a.questionObj.round)} <span style="color:var(--text-dim);font-weight:400;">(${esc(a.timestamp)})</span></div>
            <div style="font-size:0.82rem;color:var(--text-muted);margin-top:3px;">${esc(a.questionObj.question)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="badge ${a.defeated ? "badge-success" : "badge-danger"}">${esc(a.bestScore)}/100</span>
            <button class="btn btn-sm" onclick="inspectAttempt(${idx})">Inspect</button>
          </div>
        </div>`).join("")
      : "<p style='color:var(--text-muted);font-size:0.88rem;'>No battles completed yet.</p>";
  }

  function renderAdmin(data) {
    const qEl = document.getElementById("admin-questions-list");
    if (qEl) {
      const qs = data.questions || [];
      qEl.innerHTML = qs.length
        ? qs.map(q => {
          const st = q.aiGenerated ? (q.status || "pending") : "approved";
          const stBadgeClass = st === "approved" ? "badge-success" : st === "rejected" ? "badge-danger" : "badge-gold";
          const verHtml = q.aiGenerated && q.verification
            ? `<div style="font-size:0.74rem;color:var(--text-muted);padding:6px 9px;border-radius:8px;background:var(--surface-subtle);">
                <strong>2nd AI Check:</strong> ${esc(q.verification.summary || "")}
                ${q.verification.issues?.length ? `<div style="color:var(--danger);margin-top:2px;">Issues: ${q.verification.issues.map(x => esc(x)).join("; ")}</div>` : ""}
              </div>`
            : "";
          const approveRejectBtns = q.aiGenerated
            ? `${st !== "approved" ? `<button class="btn btn-gold btn-sm" onclick="setAdminQuestionStatus('${escJsArg(q.id)}','approved')">Approve</button>` : ""}
               ${st !== "rejected" ? `<button class="btn btn-danger btn-sm" onclick="setAdminQuestionStatus('${escJsArg(q.id)}','rejected')">Reject</button>` : ""}`
            : "";
          return `
          <div class="list-item" style="flex-direction:column;align-items:stretch;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:0.84rem;">${esc(q.id)} · ${esc(q.subTrack)} · ${esc(q.round)} (${esc(q.difficulty)})${q.aiGenerated ? " · AI" : ""}</strong>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                ${q.aiGenerated ? `<span class="badge ${stBadgeClass}">${esc(st)}</span>` : ""}
                ${approveRejectBtns}
                <button class="btn btn-sm" onclick="toggleAdminEdit('${escJsArg(q.id)}')">Edit</button>
              </div>
            </div>
            <div style="font-size:0.82rem;color:var(--text-muted);">${esc(q.question)}</div>
            ${verHtml}
            <div id="admin-edit-${esc(q.id)}" style="display:none;gap:8px;flex-direction:column;margin-top:4px;">
              <textarea class="form-textarea" id="ae-q-${esc(q.id)}" rows="2">${esc(q.question || "")}</textarea>
              <select class="form-select" id="ae-diff-${esc(q.id)}">
                <option value="Easy" ${q.difficulty === "Easy" ? "selected" : ""}>Easy</option>
                <option value="Medium" ${q.difficulty === "Medium" ? "selected" : ""}>Medium</option>
                <option value="Hard" ${q.difficulty === "Hard" ? "selected" : ""}>Hard</option>
              </select>
              <textarea class="form-textarea" id="ae-ma-${esc(q.id)}" rows="2" placeholder="Model answer">${esc(q.modelAnswer || "")}</textarea>
              <button class="btn btn-gold btn-sm" onclick="saveAdminQuestion('${escJsArg(q.id)}')">Save Changes</button>
            </div>
          </div>`;
        }).join("")
        : "<p style='color:var(--text-muted);font-size:0.88rem;'>No questions loaded.</p>";
    }

    const repEl = document.getElementById("admin-reports-list");
    if (repEl) {
      repEl.innerHTML = (data.reports || []).length
        ? data.reports.map(r => `
          <div class="list-item">
            <div>
              <div style="font-weight:600;">Question ID: ${esc(r.questionId)}</div>
              <div style="font-size:0.82rem;color:var(--text-muted);margin-top:3px;">${esc(r.reason)}</div>
            </div>
            ${r.status === "Open"
              ? `<button class="btn btn-sm" onclick="resolveReport('${escJsArg(r.id)}')">Resolve</button>`
              : "<span class='badge badge-success'>Resolved</span>"}
          </div>`).join("")
        : "<p style='color:var(--text-muted);font-size:0.88rem;'>No student reports yet.</p>";
    }
  }

  global.Screens = {
    renderTracks,
    renderFeedback,
    renderReport,
    renderReportAuthRequired,
    renderAdmin,
    renderProgressChart,
    downloadLatestResultCard
  };
})(window);
