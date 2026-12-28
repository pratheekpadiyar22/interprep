(function (global) {
  // Clean vector portraits matching the 3D boardroom interviewers (no external assets needed).
  function makePortraitSvg({ bg, ring, suit, tie, skin, hair, glasses, beard }) {
    const glassesMarkup = glasses
      ? `<g fill="none" stroke="#334155" stroke-width="2.4">
          <circle cx="49" cy="52" r="7.5"/>
          <circle cx="71" cy="52" r="7.5"/>
          <line x1="56.5" y1="52" x2="63.5" y2="52"/>
        </g>`
      : "";
    const beardMarkup = beard
      ? `<path d="M40 58 C40 76, 80 76, 80 58 C78 68, 70 72, 60 72 C50 72, 42 68, 40 58Z" fill="${hair}" opacity="0.9"/>`
      : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
      <rect width="120" height="120" rx="60" fill="${bg}"/>
      <circle cx="60" cy="60" r="57" fill="none" stroke="${ring}" stroke-width="4" opacity="0.35"/>
      <path d="M18 118 C22 86, 38 78, 60 78 C82 78, 98 86, 102 118Z" fill="${suit}"/>
      <polygon points="52,79 68,79 60,103" fill="#FFFFFF"/>
      <polygon points="57,82 63,82 65,112 60,118 55,112" fill="${tie}"/>
      <rect x="52" y="68" width="16" height="14" rx="6" fill="${skin}"/>
      <circle cx="60" cy="51" r="21" fill="${skin}"/>
      <path d="M39 48 C39 28, 81 28, 81 48 C75 38, 45 38, 39 48Z" fill="${hair}"/>
      ${beardMarkup}
      <circle cx="49" cy="52" r="2.2" fill="#1E293B"/>
      <circle cx="71" cy="52" r="2.2" fill="#1E293B"/>
      ${glassesMarkup}
      <path d="M53 62 Q60 66 67 62" fill="none" stroke="#7C4F38" stroke-width="2" stroke-linecap="round"/>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  const INTERVIEWERS = {
    hr: {
      key: "hr",
      name: "Rohan Kulkarni",
      role: "HR Lead",
      shortRole: "HR",
      personality: "Warm, reassuring & values-driven",
      difficulty: "Balanced",
      strength: "Storytelling & ownership",
      style: "Conversational & empathetic",
      introLine: "Relax, tell me who you really are — and what you owned.",
      accent: "#0D9488",
      accentSoft: "#F0FDFA",
      badgeClass: "badge-rohan",
      roundHint: "HR",
      portrait: makePortraitSvg({
        bg: "#E6FAF7",
        ring: "#0D9488",
        suit: "#2A3B58",
        tie: "#0D9488",
        skin: "#CFA282",
        hair: "#334155",
        glasses: true,
        beard: false
      }),
      reactions: {
        low: [
          "Take a breath — anchor that in one real situation you owned.",
          "I'm not hearing the 'why' yet. Walk me through your personal role."
        ],
        mid: [
          "Good start — tighten the structure and land the takeaway clearly.",
          "Promising example. Spell out what changed because of your action."
        ],
        high: [
          "Warm, grounded, and genuine. That resonated well with me.",
          "Clear ownership and self-awareness — strong HR answer."
        ]
      }
    },
    banker: {
      key: "banker",
      name: "Daniel Mercer",
      role: "VP, Investment Banking",
      shortRole: "Banker",
      personality: "Brisk, crisp & numbers-first",
      difficulty: "Tough",
      strength: "Valuation & speed math",
      style: "Rapid-fire & commercial",
      introLine: "Keep it sharp. Give me the driver, then the number.",
      accent: "#4F46E5",
      accentSoft: "#EEF2FF",
      badgeClass: "badge-daniel",
      roundHint: "Technical",
      portrait: makePortraitSvg({
        bg: "#EAEDFF",
        ring: "#4F46E5",
        suit: "#1E2C44",
        tie: "#4F46E5",
        skin: "#D4A88A",
        hair: "#64748B",
        glasses: false,
        beard: false
      }),
      reactions: {
        low: [
          "Too vague — walk me through the exact line-item mechanics.",
          "That misses the core driver. Cut the filler and rebuild it."
        ],
        mid: [
          "Halfway there — tighten the bridge from assumption to number.",
          "Decent intuition, but I need sharper precision on the trade-off."
        ],
        high: [
          "Crisp, commercial, and right on the numbers. Well handled.",
          "Clean walkthrough — that's desk-ready thinking."
        ]
      }
    },
    audit: {
      key: "audit",
      name: "Vikram Deshmukh",
      role: "Audit Partner",
      shortRole: "Audit",
      personality: "Measured, sceptical & evidence-led",
      difficulty: "Stress",
      strength: "Standards & audit judgement",
      style: "Probing & sceptical",
      introLine: "Convince me with evidence, not confident guesses.",
      accent: "#D97706",
      accentSoft: "#FFFBEB",
      badgeClass: "badge-vikram",
      roundHint: "Technical",
      portrait: makePortraitSvg({
        bg: "#FFF5DB",
        ring: "#D97706",
        suit: "#333C4D",
        tie: "#D97706",
        skin: "#C49574",
        hair: "#1F2937",
        glasses: true,
        beard: true
      }),
      reactions: {
        low: [
          "I'm sceptical — where is your audit evidence for that claim?",
          "You're asserting, not verifying. Check the standard and rethink."
        ],
        mid: [
          "Partially supported, though I'd still test the key risk area.",
          "Better, but an auditor needs the procedure, not just the intent."
        ],
        high: [
          "Thorough and defensible — that stands up to partner review.",
          "Sound judgement and proper scepticism. Nicely reasoned."
        ]
      }
    }
  };

  const ROUNDS = ["HR", "Technical", "Case"];

  function getInterviewer(key) {
    return INTERVIEWERS[key] || INTERVIEWERS.banker;
  }

  function getInterviewerForTrackRound(subTrack, round) {
    if (round === "HR") return INTERVIEWERS.hr;
    if (subTrack === "Statutory Audit") return INTERVIEWERS.audit;
    return INTERVIEWERS.banker;
  }

  // Exact Boss Health math: Damage = min(100, bestScore / 70 * 100), HP reaches 0 at score 70.
  function computeBossHealth(bestScore) {
    const score = Number(bestScore);
    if (!Number.isFinite(score) || score <= 0) {
      return { hp: 100, damagePct: 0, defeated: false };
    }
    const damagePct = Math.min(100, Math.round((score / 70) * 100));
    const hp = Math.max(0, 100 - damagePct);
    return { hp, damagePct, defeated: score >= 70 };
  }

  function getReactiveLine(personaKey, score) {
    const p = getInterviewer(personaKey);
    const num = Number(score) || 0;
    const band = num >= 70 ? "high" : num >= 50 ? "mid" : "low";
    const lines = p.reactions[band];
    return lines[Math.floor(Math.random() * lines.length)];
  }

  // Boss Map: HR -> Technical -> Case completion per open sub-track from existing attempt data.
  function computeBossMap(tracks, attempts) {
    const beaten = {};
    (attempts || []).forEach(a => {
      const sub = a.questionObj?.subTrack;
      const rnd = a.questionObj?.round;
      const score = Number(a.bestScore ?? a.total ?? 0);
      if (sub && rnd && (a.defeated || score >= 70)) {
        if (!beaten[sub]) beaten[sub] = {};
        beaten[sub][rnd] = true;
      }
    });

    const openSubs = [];
    (tracks || []).forEach(t => {
      (t.subs || []).forEach(s => {
        if (s.open) {
          openSubs.push({
            name: s.name,
            group: t.name,
            rounds: ROUNDS.map(r => ({
              round: r,
              beaten: Boolean(beaten[s.name]?.[r])
            }))
          });
        }
      });
    });
    return openSubs;
  }

  // Badges computed directly from existing attempt history.
  function computeBadges(attempts) {
    const list = Array.isArray(attempts) ? attempts : [];
    const firstBossDown = list.some(a => a.defeated || Number(a.bestScore) >= 70);

    // Full house: all 3 rounds beaten in at least one sub-track
    const byTrack = {};
    list.forEach(a => {
      const sub = a.questionObj?.subTrack;
      const rnd = a.questionObj?.round;
      if (sub && rnd && (a.defeated || Number(a.bestScore) >= 70)) {
        if (!byTrack[sub]) byTrack[sub] = new Set();
        byTrack[sub].add(rnd);
      }
    });
    const fullHouse = Object.values(byTrack).some(set => set.has("HR") && set.has("Technical") && set.has("Case"));

    // Comeback: beat a question/boss previously failed (< 70 before >= 70 chronologically)
    const chronological = [...list].sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
    const failedIds = new Set();
    let comeback = false;
    chronological.forEach(a => {
      const qid = a.questionObj?.id || a.questionId;
      if (!qid) return;
      const passed = Boolean(a.defeated || Number(a.bestScore) >= 70);
      if (!passed) failedIds.add(qid);
      else if (failedIds.has(qid)) comeback = true;
    });

    return [
      {
        id: "first-boss",
        title: "First boss down",
        desc: "Score 70 or more in any round",
        icon: "🏆",
        unlocked: firstBossDown
      },
      {
        id: "full-house",
        title: "Full house",
        desc: "Beat HR, Technical & Case in one track",
        icon: "👑",
        unlocked: fullHouse
      },
      {
        id: "comeback",
        title: "Comeback",
        desc: "Beat a boss you previously failed",
        icon: "🔥",
        unlocked: comeback
      }
    ];
  }

  // Shareable Result Card PNG (NO transcript, email, or personal details!)
  function downloadResultCard({ score, bossName, bossRole, track, round, dateLabel, defeated, accent }) {
    const w = 1200;
    const h = 630;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    // Clean light background
    ctx.fillStyle = "#F7F9FC";
    ctx.fillRect(0, 0, w, h);

    // Subtle accent bar at top
    const barColor = defeated ? "#15803D" : (accent || "#2F5BEA");
    ctx.fillStyle = barColor;
    ctx.fillRect(0, 0, w, 12);

    // Main white card
    const pad = 64;
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 24);
    } else {
      ctx.rect(pad, pad, w - pad * 2, h - pad * 2);
    }
    ctx.fill();
    ctx.stroke();

    // Brand header: crisp 8x8 pixel flame + Pixelify Sans InterPrep wordmark
    const flameGrid = [
      [3,0,"#E01E26"],[2,1,"#E01E26"],[3,1,"#E01E26"],
      [2,2,"#E01E26"],[3,2,"#E01E26"],[4,2,"#E01E26"],[6,2,"#E01E26"],
      [1,3,"#E01E26"],[2,3,"#E01E26"],[3,3,"#E01E26"],[4,3,"#E01E26"],[5,3,"#E01E26"],[6,3,"#E01E26"],
      [0,4,"#E01E26"],[1,4,"#E01E26"],[2,4,"#E01E26"],[3,4,"#FF8A00"],[4,4,"#FF8A00"],[5,4,"#E01E26"],[6,4,"#E01E26"],[7,4,"#E01E26"],
      [0,5,"#E01E26"],[1,5,"#E01E26"],[2,5,"#FF8A00"],[3,5,"#FFD84D"],[4,5,"#FFD84D"],[5,5,"#FF8A00"],[6,5,"#E01E26"],[7,5,"#E01E26"],
      [0,6,"#E01E26"],[1,6,"#E01E26"],[2,6,"#FF8A00"],[3,6,"#FFD84D"],[4,6,"#FFD84D"],[5,6,"#FF8A00"],[6,6,"#E01E26"],[7,6,"#E01E26"],
      [1,7,"#E01E26"],[2,7,"#E01E26"],[3,7,"#FF8A00"],[4,7,"#FF8A00"],[5,7,"#E01E26"],[6,7,"#E01E26"]
    ];
    const fx = pad + 32;
    const fy = pad + 34;
    const ps = 6;
    flameGrid.forEach(([px, py, col]) => {
      ctx.fillStyle = col;
      ctx.fillRect(fx + px * ps, fy + py * ps, ps, ps);
    });

    ctx.textAlign = "left";
    ctx.font = "700 42px 'Pixelify Sans', monospace";
    ctx.fillStyle = "#172033";
    ctx.fillText("Inter", fx + 62, fy + 40);
    const interW = ctx.measureText("Inter").width;
    ctx.fillStyle = "#E01E26";
    ctx.fillText("Prep", fx + 62 + interW, fy + 40);

    // Status pill
    const statusText = defeated ? "BOSS DEFEATED" : "REMATCH";
    ctx.fillStyle = defeated ? "#ECFDF3" : "#FEF2F2";
    ctx.strokeStyle = defeated ? "#15803D" : "#C62828";
    ctx.lineWidth = 2;
    const pillW = defeated ? 228 : 168;
    const pillX = w - pad - 44 - pillW;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(pillX, pad + 36, pillW, 48, 24);
    else ctx.rect(pillX, pad + 36, pillW, 48);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = defeated ? "#15803D" : "#C62828";
    ctx.font = "700 18px Inter, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(statusText, pillX + pillW / 2, pad + 66);

    // Score hero
    ctx.textAlign = "left";
    ctx.fillStyle = "#172033";
    ctx.font = "800 124px Inter, Arial, sans-serif";
    ctx.fillText(String(Math.round(Number(score) || 0)), pad + 44, pad + 260);
    const numW = ctx.measureText(String(Math.round(Number(score) || 0))).width;
    ctx.fillStyle = "#5B6475";
    ctx.font = "600 42px Inter, Arial, sans-serif";
    ctx.fillText("/ 100", pad + 60 + numW, pad + 246);

    // Details grid (strictly no transcript, email, or personal info)
    const infoY = pad + 340;
    const cols = [
      { label: "BOSS", value: `${bossName || "Panelist"}` },
      { label: "TRACK", value: `${track || "Finance"}` },
      { label: "ROUND", value: `${round || "Interview"}` }
    ];
    cols.forEach((col, i) => {
      const cx = pad + 44 + i * 330;
      ctx.fillStyle = "#5B6475";
      ctx.font = "700 15px Inter, Arial, sans-serif";
      ctx.fillText(col.label, cx, infoY);
      ctx.fillStyle = "#172033";
      ctx.font = "700 24px Inter, Arial, sans-serif";
      ctx.fillText(col.value.slice(0, 22), cx, infoY + 34);
    });

    // Divider & footer date
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad + 44, h - pad - 82);
    ctx.lineTo(w - pad - 44, h - pad - 82);
    ctx.stroke();

    ctx.fillStyle = "#5B6475";
    ctx.font = "500 18px Inter, Arial, sans-serif";
    ctx.fillText(`${bossRole || "Placement Panel"}`, pad + 44, h - pad - 42);
    ctx.textAlign = "right";
    ctx.fillText(`${dateLabel || new Date().toLocaleDateString()}`, w - pad - 44, h - pad - 42);

    const safeTrack = String(track || "interprep").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `interprep-${safeTrack}-${Math.round(Number(score) || 0)}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Crisp pixel skull SVG (renders identically on Windows & Android)
  const PIXEL_SKULL_SVG = `<svg class="pixel-skull" viewBox="0 0 12 12" width="13" height="13" shape-rendering="crispEdges" aria-hidden="true">
    <rect x="3" y="1" width="6" height="1" fill="#FFF4E0"/>
    <rect x="2" y="2" width="8" height="5" fill="#FFF4E0"/>
    <rect x="3" y="7" width="6" height="2" fill="#FFF4E0"/>
    <rect x="4" y="9" width="1" height="2" fill="#FFF4E0"/>
    <rect x="7" y="9" width="1" height="2" fill="#FFF4E0"/>
    <rect x="3" y="4" width="2" height="2" fill="#6E1017"/>
    <rect x="7" y="4" width="2" height="2" fill="#6E1017"/>
    <rect x="5" y="6" width="2" height="1" fill="#6E1017"/>
  </svg>`;

  function getDifficultyMeta(diffLabel) {
    const d = String(diffLabel || "Standard").toLowerCase();
    if (d === "stress") return { count: 3, fire: "lg", name: "Stress" };
    if (d === "tough") return { count: 2, fire: "md", name: "Tough" };
    return { count: 1, fire: "sm", name: d === "balanced" ? "Balanced" : "Standard" };
  }

  function getSkullHtml(diffLabel) {
    const meta = getDifficultyMeta(diffLabel);
    return `<span class="skull-row" aria-label="${meta.count} skull difficulty">${PIXEL_SKULL_SVG.repeat(meta.count)}</span>`;
  }

  function getTrackStats(subTrack, roundMode, attempts) {
    const relevant = (attempts || []).filter(a => a.questionObj?.subTrack === subTrack);
    const inScope = roundMode && roundMode !== "Full"
      ? relevant.filter(a => a.questionObj?.round === roundMode)
      : relevant;
    const bestScore = inScope.length
      ? Math.max(...inScope.map(a => Number(a.bestScore ?? a.total ?? 0)))
      : (relevant.length ? Math.max(...relevant.map(a => Number(a.bestScore ?? a.total ?? 0))) : null);

    let stamp = null;
    if (roundMode && roundMode !== "Full") {
      if (inScope.some(a => a.defeated || Number(a.bestScore) >= 70)) stamp = "defeated";
      else if (inScope.length > 0) stamp = "rematch";
    } else {
      const beatenRounds = new Set(
        relevant.filter(a => a.defeated || Number(a.bestScore) >= 70).map(a => a.questionObj?.round)
      );
      if (beatenRounds.has("HR") && beatenRounds.has("Technical") && beatenRounds.has("Case")) {
        stamp = "defeated";
      } else if (relevant.length > 0 && relevant.some(a => !a.defeated && Number(a.bestScore) < 70)) {
        stamp = "rematch";
      } else if (beatenRounds.size > 0) {
        stamp = "defeated";
      }
    }
    return { bestScore, stamp, totalAttempts: relevant.length };
  }

  // Lightweight pixel confetti burst (26 particles mobile / 42 desktop; skipped under reduced-motion)
  function playVictoryConfetti() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.getElementById("confetti-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width = window.innerWidth;
    const h = canvas.height = window.innerHeight;
    canvas.style.display = "block";

    const isMobile = w < 640;
    const count = isMobile ? 26 : 42;
    const colors = ["#F5C542", "#FF6B00", "#15803D", "#2F5BEA", "#FFF4E0", "#B3202A"];
    const particles = Array.from({ length: count }, () => ({
      x: w * (0.2 + Math.random() * 0.6),
      y: h * 0.28 + (Math.random() - 0.5) * 40,
      vx: (Math.random() - 0.5) * (isMobile ? 7 : 10),
      vy: -5 - Math.random() * (isMobile ? 5 : 7),
      size: Math.random() > 0.5 ? 8 : 6,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    const started = performance.now();
    const duration = 1550;

    function tick(now) {
      const elapsed = now - started;
      if (elapsed >= duration) {
        ctx.clearRect(0, 0, w, h);
        canvas.style.display = "none";
        return;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = Math.max(0, 1 - elapsed / duration);
      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.28;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      });
      ctx.globalAlpha = 1;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  global.InterPrepGame = {
    INTERVIEWERS,
    ROUNDS,
    getInterviewer,
    getInterviewerForTrackRound,
    getDifficultyMeta,
    getSkullHtml,
    getTrackStats,
    computeBossHealth,
    getReactiveLine,
    computeBossMap,
    computeBadges,
    playVictoryConfetti,
    downloadResultCard
  };
})(window);
