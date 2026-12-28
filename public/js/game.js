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

    // Brand header
    ctx.fillStyle = "#2F5BEA";
    ctx.beginPath();
    ctx.arc(pad + 56, pad + 60, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 22px Inter, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("IP", pad + 56, pad + 68);

    ctx.textAlign = "left";
    ctx.fillStyle = "#172033";
    ctx.font = "700 26px Inter, Arial, sans-serif";
    ctx.fillText("InterPrep", pad + 98, pad + 69);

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

  global.InterPrepGame = {
    INTERVIEWERS,
    ROUNDS,
    getInterviewer,
    getInterviewerForTrackRound,
    computeBossHealth,
    getReactiveLine,
    computeBossMap,
    computeBadges,
    downloadResultCard
  };
})(window);
