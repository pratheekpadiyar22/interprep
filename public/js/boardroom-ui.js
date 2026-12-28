(function (global) {
  function updateOverlays(camera, threeReady) {
    const s = global.AppState;
    if (!threeReady || !camera || !s) return;

    const showTags = s.currentPage === "boardroom" && s.interviewActive && !s.is2DMode;
    const wH = window.innerWidth / 2;
    const hH = window.innerHeight / 2;
    const heads = {};
    const positions = global.Boardroom3D.getPersonaPositions();

    Object.entries(positions).forEach(([key, px]) => {
      const el = document.getElementById("tag-" + key);
      if (!el) return;
      if (!showTags) {
        el.classList.remove("visible");
        return;
      }
      const vec = new window.THREE.Vector3(px, 2.28, -1.28);
      vec.project(camera);
      if (vec.z > 1) {
        el.classList.remove("visible");
        return;
      }
      const sx = Math.max(54, Math.min(window.innerWidth - 54, vec.x * wH + wH));
      const sy = Math.max(56, Math.min(window.innerHeight - 80, -(vec.y * hH) + hH));
      heads[key] = { x: sx, y: sy };
      el.style.left = sx + "px";
      el.style.top = sy + "px";
      el.classList.add("visible");
    });

    const cloud = document.getElementById("question-cloud");
    if (!cloud) return;
    if (!(s.currentPage === "boardroom" && s.interviewActive && s.session)) {
      cloud.classList.remove("visible");
      return;
    }
    cloud.classList.add("visible");

    const key = s.session.queue[s.session.index].persona;
    let ax = window.innerWidth / 2;
    let ay = window.innerHeight * 0.44;
    if (!s.is2DMode && heads[key]) {
      ax = heads[key].x;
      ay = heads[key].y - 26;
    } else if (s.is2DMode) {
      const card = document.getElementById("p2d-" + key);
      if (card) {
        const r = card.getBoundingClientRect();
        ax = r.left + r.width / 2;
        ay = r.top - 10;
      }
    }

    const topBar = document.getElementById("battle-topbar");
    const hudStrip = document.getElementById("boss-hud-strip");
    const answerBox = document.getElementById("answer-box");
    const cardEl = cloud.querySelector(".question-cloud-card");
    const topAnchor = hudStrip && hudStrip.style.display !== "none" ? hudStrip : topBar;
    const topSafe = (topAnchor ? topAnchor.getBoundingClientRect().bottom : 64) + 8;
    const bottomSafe = (answerBox ? answerBox.getBoundingClientRect().top : window.innerHeight - 170) - 8;
    const availH = Math.max(88, bottomSafe - topSafe - 24);
    if (cardEl) cardEl.style.maxHeight = availH + "px";

    const halfW = (cloud.offsetWidth || 320) / 2;
    const ch = Math.min(cloud.offsetHeight || 140, Math.max(100, bottomSafe - topSafe));
    const cx = Math.max(halfW + 8, Math.min(window.innerWidth - halfW - 8, ax));
    const minY = topSafe + ch;
    const cy = Math.max(minY, Math.min(Math.max(minY, bottomSafe), ay));

    cloud.style.left = cx + "px";
    cloud.style.top = cy + "px";
    const tail = document.getElementById("cloud-tail");
    if (tail) {
      tail.style.transform = "translateX(" + Math.max(-(halfW - 26), Math.min(halfW - 26, ax - cx)) + "px)";
    }
  }

  function syncPanelPostureUI(speakingKey, reactionType) {
    ["hr", "banker", "audit"].forEach(k => {
      const isSpeaking = k === speakingKey;
      const card = document.getElementById("p2d-" + k);
      const tag = document.getElementById("tag-" + k);
      const posture = document.getElementById("p2d-posture-" + k);
      if (tag) tag.classList.toggle("speaking", isSpeaking);
      if (card) {
        card.classList.toggle("speaking", isSpeaking);
        card.classList.toggle("nodding", isSpeaking && reactionType === "strong");
        card.classList.toggle("folded", isSpeaking && reactionType === "weak");
      }
      if (posture) {
        if (isSpeaking && reactionType === "strong") posture.textContent = "Nodding · Strong Answer";
        else if (isSpeaking && reactionType === "weak") posture.textContent = "Arms Folded · Weak Answer";
        else if (isSpeaking) posture.textContent = "Leaning In · Speaking";
        else posture.textContent = "Listening";
      }
    });
  }

  let lastHp = 100;
  let dmgAnimTimer = null;
  let dmgPopupTimer = null;

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function showDamageNumber(dropAmount) {
    const popup = document.getElementById("boss-dmg-popup");
    if (!popup || dropAmount <= 0) return;
    popup.textContent = `-${Math.round(dropAmount)} HP`;
    popup.classList.remove("show");
    void popup.offsetWidth;
    popup.classList.add("show");
    clearTimeout(dmgPopupTimer);
    dmgPopupTimer = setTimeout(() => popup.classList.remove("show"), prefersReducedMotion() ? 1200 : 1400);
  }

  function updateHealthBar(hp, defeated, showDmgPopup = false) {
    const safeHp = Math.max(0, Math.min(100, Number(hp) || 0));
    const hud = document.getElementById("boss-health-hud");
    const fill = document.getElementById("boss-hp-fill");
    const ghost = document.getElementById("boss-hp-ghost");
    const text = document.getElementById("boss-hp-text");
    if (!fill || !text) return;

    const dropAmount = Math.max(0, lastHp - safeHp);
    const dropped = dropAmount > 0;
    const increased = safeHp > lastHp;
    lastHp = safeHp;

    fill.style.width = safeHp + "%";
    if (ghost) {
      if (increased) {
        ghost.style.transition = "none";
        ghost.style.width = safeHp + "%";
        void ghost.offsetWidth;
        ghost.style.transition = "";
      } else {
        ghost.style.width = safeHp + "%";
      }
    }
    fill.classList.toggle("defeated", defeated);
    if (hud) {
      hud.classList.toggle("defeated", defeated);
      if (dropped && !prefersReducedMotion()) {
        hud.classList.remove("taking-damage");
        void hud.offsetWidth;
        hud.classList.add("taking-damage");
        clearTimeout(dmgAnimTimer);
        dmgAnimTimer = setTimeout(() => hud.classList.remove("taking-damage"), 450);
      }
    }
    if (showDmgPopup && dropped) {
      showDamageNumber(dropAmount);
      const flame = document.getElementById("battle-flame-bar");
      if (flame && !prefersReducedMotion()) {
        flame.classList.remove("flaring");
        void flame.offsetWidth;
        flame.classList.add("flaring");
        setTimeout(() => flame.classList.remove("flaring"), 680);
      }
    }
    text.textContent = defeated ? "DEFEATED · 0 HP" : `${Math.round(safeHp)} HP`;
  }

  function showReactionLine(personaKey, line, score) {
    const box = document.getElementById("reaction-banner");
    if (!box) return;
    if (!line) {
      box.style.display = "none";
      box.textContent = "";
      return;
    }
    const p = global.InterPrepGame?.getInterviewer(personaKey);
    const band = score >= 70 ? "high" : score >= 50 ? "mid" : "low";
    box.className = `reaction-banner ${band}`;
    box.textContent = `${p ? p.name.split(" ")[0] : "Panel"}: "${line}"`;
    box.style.display = "block";
  }

  const RING_CIRCUMFERENCE = 2 * Math.PI * 18; // r = 18

  function formatRingTime(sec) {
    const safe = Math.max(0, Math.ceil(sec));
    const mm = String(Math.floor(safe / 60)).padStart(2, "0");
    const ss = String(safe % 60).padStart(2, "0");
    return mm + ":" + ss;
  }

  function updateTimerWidget({ remainingSec, allowedSec, label, mode }) {
    const hud = document.getElementById("boss-timer-hud");
    const ring = document.getElementById("timer-ring-progress");
    const ringTime = document.getElementById("timer-ring-time");
    const kindEl = document.getElementById("timer-kind-label");
    const subEl = document.getElementById("battle-timer");
    if (!hud || !ring || !ringTime) return;

    const safeAllowed = Math.max(1, Number(allowedSec) || 1);
    const safeRem = Math.max(0, Number(remainingSec) || 0);
    const ratio = Math.min(1, Math.max(0, safeRem / safeAllowed));

    hud.classList.remove("reading", "running", "warning", "expired");
    hud.classList.add(mode || "running");

    ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
    ringTime.textContent = formatRingTime(safeRem);

    if (kindEl) kindEl.textContent = label || "Timer";
    if (subEl) {
      const allowedStr = formatRingTime(safeAllowed);
      if (mode === "reading") subEl.textContent = `${allowedStr} allowed · Listening...`;
      else if (mode === "expired") subEl.textContent = `Time's up (${allowedStr} allowed)`;
      else subEl.textContent = `${allowedStr} allowed`;
    }
  }

  global.BoardroomUI = { updateOverlays, syncPanelPostureUI, updateHealthBar, updateTimerWidget, showReactionLine };
})(window);