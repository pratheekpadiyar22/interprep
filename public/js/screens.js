(function (global) {
  function renderTracks(tracks, selectedSubTrack) {
    document.getElementById("tracks-grid").innerHTML = tracks.map(t => `
      <div class="solid-card track-card">
        <h3><span>${t.name}</span><span class="badge">${t.subs.filter(x => x.open).length} Open</span></h3>
        <div class="subtrack-list">
          ${t.subs.map(s => {
            const sel = selectedSubTrack === s.name;
            const fn = s.open ? `selectSubTrack('${s.name}')` : "showToast('Coming soon after launch.')";
            return `
              <button class="subtrack-item ${s.open ? "" : "locked"} ${sel ? "selected" : ""}" onclick="${fn}">
                <span>${s.name}</span>
                <span class="badge ${s.open ? (sel ? "badge-gold" : "badge-success") : ""}">
                  ${s.open ? (sel ? "Selected" : "Launch Ready") : "Coming soon"}
                </span>
              </button>`;
          }).join("")}
        </div>
      </div>`).join("");
  }

  function renderFeedback(res, session) {
    const sub = document.getElementById("feedback-sub");
    if (sub) sub.textContent = res.feedback || "Criterion-by-criterion marking against the locked rubric.";
    document.getElementById("feedback-empty").style.display = "none";
    document.getElementById("feedback-content").style.display = "grid";
    document.getElementById("fb-total-score").textContent = `${res.bestScore} / 100`;

    const badge = document.getElementById("fb-outcome-badge");
    badge.textContent = res.defeated ? "Boss Defeated (70+)" : "Rematch Scheduled (< 70)";
    badge.className = `badge ${res.defeated ? "badge-success" : "badge-danger"}`;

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

    document.getElementById("fb-criteria-list").innerHTML = Object.entries(res.weights).map(([c, w]) => `
      <div class="criterion-row">
        <div class="criterion-head"><span>${c} (${w}%)</span><span style="color:var(--gold-text);font-weight:700;">${res.ratings[c]} / 4</span></div>
        <div class="criterion-bar"><div class="criterion-fill" style="width:${(res.ratings[c] / 4) * 100}%;"></div></div>
        <div class="criterion-evidence">${res.evidence[c]}</div>
      </div>`).join("");

    document.getElementById("fb-missed-list").innerHTML = res.missedPoints.length
      ? res.missedPoints.map(m => `<li>${m}</li>`).join("")
      : "<li style='color:var(--success);list-style:none;'>All expected points addressed!</li>";

    document.getElementById("fb-model-answer").textContent = res.questionObj.modelAnswer;
    document.getElementById("feedback-actions").innerHTML = session && session.index + 1 < session.queue.length
      ? `<button class="btn" onclick="navigateTo('report')">View Report</button><button class="btn btn-gold" onclick="advanceToNextBoss()">Next Boss: ${session.queue[session.index + 1].round} →</button>`
      : `<button class="btn" onclick="navigateTo('tracks')">New Track</button><button class="btn btn-gold" onclick="navigateTo('report')">Open Full Report →</button>`;
  }

  function renderReportAuthRequired() {
    const guard = document.getElementById("report-auth-guard");
    const content = document.getElementById("report-content");
    const badge = document.getElementById("rep-storage-badge");
    if (guard) guard.style.display = "block";
    if (content) content.style.display = "none";
    if (badge) badge.style.display = "none";
  }

  function renderReport(data) {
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
    document.getElementById("rep-total-attempts").textContent = data.totalAttempts;
    document.getElementById("rep-pass-rate").textContent = `${data.passRate}%`;
    document.getElementById("rep-weakest").textContent = data.weakestArea;

    document.getElementById("rep-skill-bars").innerHTML = (data.skillAverages || []).map(i => `
      <div style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:5px;">
          <span>${i.name}</span><span style="color:var(--gold-text);font-weight:700;">${i.pct}%</span>
        </div>
        <div class="criterion-bar"><div class="criterion-fill" style="width:${i.pct}%;"></div></div>
      </div>`).join("");

    document.getElementById("rep-rematches").innerHTML = (data.rematches || []).length
      ? data.rematches.map(r => `
        <div class="list-item">
          <div>
            <div style="font-weight:600;">${r.subTrack} · ${r.round}</div>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:3px;">${r.question.slice(0, 70)}...</div>
            <div style="font-size:0.75rem;color:var(--danger);margin-top:4px;">Last: ${r.lastScore}/100 · ${r.dueIn}</div>
          </div>
          <button class="btn btn-gold btn-sm" onclick="startInterviewSession('${r.id}')">Rematch</button>
        </div>`).join("")
      : "<p style='color:var(--text-muted);font-size:0.88rem;'>No failed bosses waiting for a rematch.</p>";

    document.getElementById("rep-history").innerHTML = (data.attempts || []).length
      ? data.attempts.map((a, idx) => `
        <div class="list-item">
          <div>
            <div style="font-weight:600;">${a.questionObj.subTrack} · ${a.questionObj.round} <span style="color:var(--text-dim);font-weight:400;">(${a.timestamp})</span></div>
            <div style="font-size:0.82rem;color:var(--text-muted);margin-top:3px;">${a.questionObj.question}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="badge ${a.defeated ? "badge-success" : "badge-danger"}">${a.bestScore}/100</span>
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
        ? qs.map(q => `
          <div class="list-item" style="flex-direction:column;align-items:stretch;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:0.84rem;">${q.id} · ${q.subTrack} · ${q.round} (${q.difficulty})${q.aiGenerated ? " · AI" : ""}</strong>
              <button class="btn btn-sm" onclick="toggleAdminEdit('${q.id}')">Edit</button>
            </div>
            <div style="font-size:0.82rem;color:var(--text-muted);">${q.question}</div>
            <div id="admin-edit-${q.id}" style="display:none;gap:8px;flex-direction:column;margin-top:4px;">
              <textarea class="form-textarea" id="ae-q-${q.id}" rows="2">${String(q.question || "").replace(/</g, "&lt;")}</textarea>
              <select class="form-select" id="ae-diff-${q.id}">
                <option value="Easy" ${q.difficulty === "Easy" ? "selected" : ""}>Easy</option>
                <option value="Medium" ${q.difficulty === "Medium" ? "selected" : ""}>Medium</option>
                <option value="Hard" ${q.difficulty === "Hard" ? "selected" : ""}>Hard</option>
              </select>
              <textarea class="form-textarea" id="ae-ma-${q.id}" rows="2" placeholder="Model answer">${String(q.modelAnswer || "").replace(/</g, "&lt;")}</textarea>
              <button class="btn btn-gold btn-sm" onclick="saveAdminQuestion('${q.id}')">Save Changes</button>
            </div>
          </div>`).join("")
        : "<p style='color:var(--text-muted);font-size:0.88rem;'>No questions loaded.</p>";
    }

    const repEl = document.getElementById("admin-reports-list");
    if (repEl) {
      repEl.innerHTML = (data.reports || []).length
        ? data.reports.map(r => `
          <div class="list-item">
            <div>
              <div style="font-weight:600;">Question ID: ${r.questionId}</div>
              <div style="font-size:0.82rem;color:var(--text-muted);margin-top:3px;">${r.reason}</div>
            </div>
            ${r.status === "Open"
              ? `<button class="btn btn-sm" onclick="resolveReport('${r.id}')">Resolve</button>`
              : "<span class='badge badge-success'>Resolved</span>"}
          </div>`).join("")
        : "<p style='color:var(--text-muted);font-size:0.88rem;'>No student reports yet.</p>";
    }
  }

  global.Screens = { renderTracks, renderFeedback, renderReport, renderReportAuthRequired, renderAdmin };
})(window);