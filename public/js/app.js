const state = {
  currentPage: "home",
  user: null,
  token: localStorage.getItem("ib_token") || null,
  tracks: [],
  selectedSubTrack: "Investment Banking",
  is2DMode: false,
  isMuted: false,
  interviewActive: false,
  entrancePlaying: false,
  session: null,
  attempts: [],
  rematches: []
};
window.AppState = state;

let timerInterval = null;
let toastTimer = null;
let alleyEnterTimer = null;
let lockedPromptShown = false;
let countdownStartedForPrompt = null;
let isSubmittingAnswer = false;
let blurGraceTimer = null;
let enteredFullscreenForInterview = false;
let fullscreenExitCount = 0;
let pausedRemainingSeconds = null;
let pausedTimerLabel = null;
let pausedAllowedSeconds = null;
let questionIntegrity = { pasteAttempts: 0, focusLossCount: 0, fullscreenExited: false };

function isFullscreenSupported() {
  const el = document.documentElement;
  const hasReq = Boolean(el && (typeof el.requestFullscreen === "function" || typeof el.webkitRequestFullscreen === "function"));
  const enabled = document.fullscreenEnabled !== false && document.webkitFullscreenEnabled !== false;
  return hasReq && enabled;
}

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function enterInterviewFullscreen() {
  if (!isFullscreenSupported()) return;
  const el = document.documentElement;
  if (getFullscreenElement()) {
    enteredFullscreenForInterview = true;
    try { navigator.keyboard?.lock?.(["Escape"]); } catch (_) {}
    return;
  }
  const req = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.();
  if (req && typeof req.then === "function") {
    req
      .then(() => {
        enteredFullscreenForInterview = true;
        try { navigator.keyboard?.lock?.(["Escape"]); } catch (_) {}
      })
      .catch(() => { enteredFullscreenForInterview = false; });
  } else {
    enteredFullscreenForInterview = Boolean(getFullscreenElement());
  }
}

function returnToInterviewFullscreen() {
  document.getElementById("fullscreen-warning-modal")?.classList.remove("open");
  if (blurGraceTimer) { clearTimeout(blurGraceTimer); blurGraceTimer = null; }
  enterInterviewFullscreen();
  if (pausedRemainingSeconds !== null && state.interviewActive && state.session) {
    const cleanPrompt = stripPromptNoise(state.session.activePromptText);
    const rem = pausedRemainingSeconds;
    const allowed = pausedAllowedSeconds || rem;
    const label = pausedTimerLabel || "Timer";
    pausedRemainingSeconds = null;
    if (countdownStartedForPrompt === cleanPrompt) {
      startQuestionCountdown(rem, label, allowed);
    } else {
      replayQuestionAudio();
    }
  }
}

function exitInterviewFullscreen() {
  enteredFullscreenForInterview = false;
  pausedRemainingSeconds = null;
  if (blurGraceTimer) { clearTimeout(blurGraceTimer); blurGraceTimer = null; }
  document.getElementById("fullscreen-warning-modal")?.classList.remove("open");
  try { navigator.keyboard?.unlock?.(); } catch (_) {}
  if (getFullscreenElement()) {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else if (document.webkitExitFullscreen) { try { document.webkitExitFullscreen(); } catch (_) {} }
  }
}

function clearSpokenAnswer() {
  const box = document.getElementById("answer-input");
  if (box) box.value = "";
}
let appConfig = { googleAuthEnabled: false, firestoreEnabled: false, allowDemoSignIn: true, firebase: null };
let firebaseAuthReady = false;
let emailAuthMode = "signin";

function setEmailAuthMode(mode) {
  emailAuthMode = mode === "signup" ? "signup" : "signin";
  const signInTab = document.getElementById("tab-email-signin");
  const signUpTab = document.getElementById("tab-email-signup");
  const nameGroup = document.getElementById("email-name-group");
  const nameInput = document.getElementById("signin-name");
  const passInput = document.getElementById("signin-password");
  const submitBtn = document.getElementById("btn-email-submit");

  if (signInTab) signInTab.classList.toggle("btn-warm", emailAuthMode === "signin");
  if (signUpTab) signUpTab.classList.toggle("btn-warm", emailAuthMode === "signup");
  if (nameGroup) nameGroup.style.display = (!firebaseAuthReady || emailAuthMode === "signup") ? "flex" : "none";
  if (nameInput) nameInput.required = (!firebaseAuthReady || emailAuthMode === "signup");
  if (passInput) passInput.autocomplete = emailAuthMode === "signup" ? "new-password" : "current-password";
  if (submitBtn) {
    submitBtn.textContent = firebaseAuthReady
      ? (emailAuthMode === "signup" ? "Create Account" : "Sign In with Email")
      : "Sign In Locally";
  }
}

function initFirebaseClient(config) {
  appConfig = config || appConfig;
  window.AppConfig = appConfig;
  const demoSection = document.getElementById("demo-signin-section");
  const emailTabs = document.getElementById("email-auth-tabs");
  const passGroup = document.getElementById("email-password-group");
  const passInput = document.getElementById("signin-password");
  const googleBtn = document.getElementById("btn-google-signin");
  const noteEl = document.getElementById("auth-config-note");

  if (appConfig.googleAuthEnabled && appConfig.firebase && window.firebase) {
    try {
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(appConfig.firebase);
      }
      firebaseAuthReady = true;
      // Show secure Firebase Email/Password auth alongside Google Sign-In.
      if (demoSection) demoSection.style.display = "block";
      if (emailTabs) emailTabs.style.display = "flex";
      if (passGroup) passGroup.style.display = "flex";
      if (passInput) passInput.required = true;
      setEmailAuthMode(emailAuthMode);
      if (noteEl) noteEl.textContent = "Private cloud sync enabled via Firestore.";
      if (googleBtn) googleBtn.disabled = false;
    } catch (err) {
      firebaseAuthReady = false;
      if (noteEl) noteEl.textContent = `Firebase init error: ${err.message}`;
    }
  } else {
    firebaseAuthReady = false;
    if (demoSection) demoSection.style.display = appConfig.allowDemoSignIn ? "block" : "none";
    if (emailTabs) emailTabs.style.display = "none";
    if (passGroup) passGroup.style.display = "none";
    if (passInput) passInput.required = false;
    setEmailAuthMode("signin");
    if (noteEl) {
      noteEl.textContent = appConfig.allowDemoSignIn
        ? "Google & Email/Password Auth activate once Firebase keys are added to .env. Using local practice sign-in for now."
        : "Sign-in is currently unavailable.";
    }
  }
}

async function exchangeFirebaseIdToken(idToken) {
  const data = await API.googleSignIn(idToken);
  state.token = data.token;
  localStorage.setItem("ib_token", data.token);
  const rep = await API.getReport().catch(() => null);
  if (rep?.attempts) state.attempts = rep.attempts;
  if (rep?.rematches) state.rematches = rep.rematches;
  applyAuthenticatedUser(data.user);
  Screens.renderTracks(state.tracks, state.selectedSubTrack, state.attempts);
  closeSignInModal();
  const label = data.storage === "firestore" ? "Firestore" : "your private session";
  showToast(`Signed in as ${data.user.name}. Progress saved to ${label}.`);
  if (sessionStorage.getItem("ib_after_login") === "tracks") {
    sessionStorage.removeItem("ib_after_login");
    navigateTo("tracks");
  }
}

async function handleGoogleSignIn() {
  SpeechEngine.unlock();
  if (!firebaseAuthReady || !window.firebase) {
    showToast("Add Firebase keys to .env to enable Google Sign-In, or use local sign-in below.");
    return;
  }
  const btn = document.getElementById("btn-google-signin");
  if (btn) btn.disabled = true;
  const provider = new window.firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const cred = await window.firebase.auth().signInWithPopup(provider);
    const idToken = await cred.user.getIdToken(true);
    await exchangeFirebaseIdToken(idToken);
  } catch (err) {
    const code = err?.code || "";
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return;
    // Android Chrome / in-app browsers often block popups — fall back to redirect sign-in.
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      try {
        showToast("Redirecting to Google sign-in...");
        await window.firebase.auth().signInWithRedirect(provider);
        return;
      } catch (redirectErr) {
        showToast(redirectErr.message || "Google sign-in redirect failed.");
        return;
      }
    }
    showToast(err.message || "Google sign-in failed.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

function updateFocusPointer() {
  const ptr = document.getElementById("nav-focus-pointer");
  const btn = document.querySelector(`.nav-link[data-page='${state.currentPage}']`);
  if (!ptr) return;
  if (!btn) {
    ptr.style.opacity = "0";
    return;
  }
  ptr.style.opacity = "1";
  ptr.style.width = `${btn.offsetWidth}px`;
  ptr.style.transform = `translateX(${btn.offsetLeft}px)`;
}

let authLoaded = false;
let resolveAuthReady = null;
const authReadyPromise = new Promise(resolve => { resolveAuthReady = resolve; });

function renderHomeStatsWidget() {
  const active = document.getElementById("hsg-active");
  const empty = document.getElementById("hsg-empty");
  const sparkEl = document.getElementById("hsg-sparkline");
  if (!active || !empty) return;
  if (!state.user) {
    active.style.display = "none";
    empty.style.display = "block";
    empty.textContent = "Sign in to track your scores and bosses beaten.";
    return;
  }
  const attempts = state.attempts || [];
  if (!attempts.length) {
    active.style.display = "none";
    empty.style.display = "block";
    empty.textContent = "No battles yet — hit START to face your first boss.";
    return;
  }
  const beaten = attempts.filter(a => a.defeated || Number(a.bestScore) >= 70).length;
  const best = Math.max(...attempts.map(a => Number(a.bestScore ?? a.total ?? 0)));

  const beatenEl = document.getElementById("hsg-beaten");
  const bestEl = document.getElementById("hsg-best");
  if (beatenEl) beatenEl.textContent = String(beaten);
  if (bestEl) bestEl.textContent = `${Math.round(best)}`;

  // Small SVG line graph of recent scores (up to last 8 attempts, real data only)
  if (sparkEl) {
    const recent = [...attempts]
      .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0))
      .slice(-8)
      .map(a => Math.max(0, Math.min(100, Number(a.bestScore ?? a.total ?? 0))));
    const w = 196;
    const h = 68;
    const pad = 6;
    const pts = recent.map((s, i) => {
      const x = recent.length === 1 ? w / 2 : pad + (i / (recent.length - 1)) * (w - pad * 2);
      const y = pad + (1 - s / 100) * (h - pad * 2);
      return { x, y, s };
    });
    const linePts = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const area = pts.length > 1
      ? `M ${pts[0].x.toFixed(1)} ${h - pad} L ${pts.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L ")} L ${pts[pts.length - 1].x.toFixed(1)} ${h - pad} Z`
      : "";
    sparkEl.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="68" role="img" aria-label="Recent score trend">
      <line x1="${pad}" y1="${pad + (1 - 70 / 100) * (h - pad * 2)}" x2="${w - pad}" y2="${pad + (1 - 70 / 100) * (h - pad * 2)}" stroke="rgba(78,125,103,0.45)" stroke-width="1" stroke-dasharray="3,3"/>
      ${area ? `<path d="${area}" fill="rgba(78,125,103,0.18)"/>` : ""}
      ${pts.length > 1 ? `<polyline points="${linePts}" fill="none" stroke="#4E7D67" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : ""}
      ${pts.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.2" fill="${p.s >= 70 ? "#4E7D67" : "#1B2A4A"}" stroke="#FFFFFF" stroke-width="1.2"/>`).join("")}
    </svg>`;
  }

  empty.style.display = "none";
  active.style.display = "block";
}

function updateHomeAlleyScroll() {
  // Home scroll-to-enter disabled; Home sits directly over the live 3D boardroom.
}

function navigateTo(page) {
  if (alleyEnterTimer) {
    clearTimeout(alleyEnterTimer);
    alleyEnterTimer = null;
  }
  if (page === "admin" && !state.user?.isAdmin) {
    showToast("Admin access required.");
    page = "home";
  }
  state.currentPage = page;
  document.querySelectorAll(".page-view").forEach(el => el.classList.remove("active"));
  document.getElementById(`view-${page}`)?.classList.add("active");
  document.querySelectorAll(".nav-link").forEach(b => {
    const isAct = b.dataset.page === page;
    b.classList.toggle("active", isAct);
    if (isAct) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });

  const scrim = document.getElementById("scene-scrim");
  const navWrap = document.getElementById("navbar-wrap");
  document.body.classList.toggle("home-mode", page === "home");
  document.body.classList.toggle("arena-mode", page === "tracks");
  document.body.classList.toggle("trophy-mode", page === "report");
  if (page === "home") {
    scrim.classList.remove("clear");
    window.scrollTo({ top: 0, behavior: "auto" });
    Boardroom3D.setDoorUnlocked(true);
    Boardroom3D.focusBoardroom(null);
    renderHomeStatsWidget();
  } else {
    scrim.classList.add("clear");
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  const inInterview = page === "boardroom" && state.interviewActive;
  navWrap.classList.toggle("nav-hidden", inInterview || state.entrancePlaying);
  document.body.classList.toggle("interview-locked", inInterview);
  document.body.classList.toggle("interview-3d", inInterview && !state.is2DMode);
  document.body.classList.toggle("interview-2d", inInterview && state.is2DMode);

  if (page === "boardroom") {
    document.getElementById("boardroom-idle-notice").style.display = state.interviewActive ? "none" : "block";
    document.getElementById("boardroom-active-hud").style.display = state.interviewActive ? "flex" : "none";
    const hudStrip = document.getElementById("boss-hud-strip");
    if (hudStrip) hudStrip.style.display = state.interviewActive ? "flex" : "none";
    const activeKey = state.interviewActive && state.session ? state.session.queue[state.session.index].persona : null;
    requestAnimationFrame(() => Boardroom3D.focusBoardroom(activeKey));
    BoardroomUI.syncPanelPostureUI(activeKey, "idle");
  } else if (page !== "home") {
    Boardroom3D.focusBoardroom(null);
  }

  if (page === "tracks") loadTracksFromServer();
  if (page === "report") loadReportScreen();
  if (page === "admin") loadAdminScreen();
  requestAnimationFrame(updateFocusPointer);
}

async function handleStartButton() {
  SpeechEngine.unlock();
  const label = document.getElementById("hero-start-label");
  if (!authLoaded) {
    if (label) label.textContent = "...";
    await authReadyPromise;
    if (label) label.textContent = "START";
  }
  if (!state.user) {
    sessionStorage.setItem("ib_after_login", "tracks");
    openSignInModal();
    return;
  }
  navigateTo("tracks");
}

function skipEntranceTransition() {
  Boardroom3D.skipEntrance();
  finishEntrance();
}

function finishEntrance() {
  if (!state.entrancePlaying) return;
  state.entrancePlaying = false;
  document.getElementById("entrance-overlay").classList.remove("active");
  document.getElementById("navbar-wrap").classList.remove("nav-hidden");
  navigateTo("tracks");
}

function toggle2DMode() {
  state.is2DMode = !state.is2DMode;
  document.getElementById("boardroom-2d").classList.toggle("active", state.is2DMode);
  document.getElementById("boardroom-canvas").style.opacity = state.is2DMode ? "0" : "1";
  const inInterview = state.currentPage === "boardroom" && state.interviewActive;
  document.body.classList.toggle("interview-3d", inInterview && !state.is2DMode);
  document.body.classList.toggle("interview-2d", inInterview && state.is2DMode);
  if (inInterview && state.session) {
    requestAnimationFrame(() => Boardroom3D.focusBoardroom(state.session.queue[state.session.index].persona));
  }
}

function openSignInModal() { document.getElementById("signin-modal").classList.add("open"); }
function closeSignInModal() { document.getElementById("signin-modal").classList.remove("open"); }
function handleBackdropClick(e, id) { if (e.target.id === id) document.getElementById(id).classList.remove("open"); }

async function handleSignInSubmit(e) {
  e.preventDefault();
  SpeechEngine.unlock();
  const name = document.getElementById("signin-name").value.trim();
  const email = document.getElementById("signin-email").value.trim();
  const password = document.getElementById("signin-password")?.value || "";
  if (!email) {
    showToast("Please enter a valid email address.");
    return;
  }

  // Use secure Firebase Email/Password authentication when Firebase is enabled.
  if (firebaseAuthReady && window.firebase) {
    if (password.length < 6) {
      showToast("Password must be at least 6 characters.");
      return;
    }
    const btn = document.getElementById("btn-email-submit");
    if (btn) btn.disabled = true;
    try {
      let cred;
      if (emailAuthMode === "signup") {
        cred = await window.firebase.auth().createUserWithEmailAndPassword(email, password);
        if (name) {
          await cred.user.updateProfile({ displayName: name });
        }
      } else {
        cred = await window.firebase.auth().signInWithEmailAndPassword(email, password);
      }
      const idToken = await cred.user.getIdToken(true);
      await exchangeFirebaseIdToken(idToken);
    } catch (err) {
      const code = err?.code || "";
      if (code === "auth/operation-not-allowed") {
        showToast("Enable Email/Password in Firebase Console → Authentication → Sign-in method.");
      } else if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
        showToast("Incorrect email or password. Try Create Account if you're new.");
      } else if (code === "auth/email-already-in-use") {
        showToast("Email already registered. Switch to Sign In.");
      } else {
        showToast(err.message || "Email sign-in failed.");
      }
    } finally {
      if (btn) btn.disabled = false;
    }
    return;
  }

  completeSignIn(name || "Student", email);
}

function quickSignIn(name) {
  handleGoogleSignIn(name);
}

async function completeSignIn(name, email) {
  try {
    const data = await API.signIn(name, email);
    state.token = data.token;
    localStorage.setItem("ib_token", data.token);
    applyAuthenticatedUser(data.user);
    closeSignInModal();
    if (sessionStorage.getItem("ib_after_login") === "tracks") {
      sessionStorage.removeItem("ib_after_login");
      navigateTo("tracks");
    } else {
      showToast(`Welcome, ${data.user.name}.`);
    }
  } catch (err) {
    showToast(err.message);
  }
}

function applyAuthenticatedUser(user) {
  state.user = user;
  renderAuthNav();
  renderHomeStatsWidget();
  Boardroom3D.setDoorUnlocked(Boolean(user));
  const adminNavBtn = document.getElementById("nav-admin-btn");
  if (adminNavBtn) {
    adminNavBtn.style.display = user?.isAdmin ? "" : "none";
  }
  if (!user?.isAdmin && state.currentPage === "admin") {
    navigateTo("home");
    return;
  }
  requestAnimationFrame(updateFocusPointer);
}

async function signOut() {
  SpeechEngine.stop(true);
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  exitInterviewFullscreen();
  try {
    if (firebaseAuthReady && window.firebase) {
      await window.firebase.auth().signOut();
    }
  } catch (_) {}
  try { await API.signOut(); } catch (_) {}
  state.token = null;
  localStorage.removeItem("ib_token");
  state.interviewActive = false;
  state.session = null;
  state.attempts = [];
  state.rematches = [];
  countdownStartedForPrompt = null;
  isSubmittingAnswer = false;
  fullscreenExitCount = 0;
  window.__lastRemainingSec = null;
  document.body.classList.remove("interview-locked", "interview-3d", "interview-2d");
  applyAuthenticatedUser(null);
  navigateTo("home");
}

function toggleAccountMenu() {
  const menu = document.getElementById("account-dropdown");
  const btn = document.getElementById("btn-account-menu");
  if (!menu) return;
  const open = !menu.classList.contains("open");
  menu.classList.toggle("open", open);
  if (btn) btn.setAttribute("aria-expanded", String(open));
}

function closeAccountMenu() {
  const menu = document.getElementById("account-dropdown");
  const btn = document.getElementById("btn-account-menu");
  if (menu) menu.classList.remove("open");
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function renderAuthNav() {
  const a = document.getElementById("nav-auth-area");
  if (!state.user) {
    a.innerHTML = "<button type='button' class='signin-quiet-link' onclick='openSignInModal()'>Sign in</button>";
    return;
  }
  const safeName = String(state.user.name || "Student").replace(/[<>&"']/g, "");
  const rawPhoto = String(state.user.photoURL || "");
  const safePhoto = /^https?:\/\//i.test(rawPhoto) ? rawPhoto.replace(/[<>"']/g, "") : "";
  const avatarInner = safePhoto
    ? `<img src='${safePhoto}' alt='' style='width:100%;height:100%;border-radius:50%;object-fit:cover;' referrerpolicy='no-referrer' />`
    : safeName.slice(0, 2).toUpperCase();
  const beatenCount = (state.attempts || []).filter(x => x.defeated || Number(x.bestScore) >= 70).length;
  const adminItem = state.user.isAdmin
    ? `<button type='button' role='menuitem' onclick="closeAccountMenu();navigateTo('admin')">Admin</button>`
    : "";
  a.innerHTML = `
    <div class='account-menu-wrap'>
      <button type='button' class='account-trigger' id='btn-account-menu' aria-haspopup='menu' aria-expanded='false' aria-label='Account menu for ${safeName}, ${beatenCount} bosses beaten' onclick='toggleAccountMenu()'>
        <span class='user-avatar'>${avatarInner}</span>
        <span class='beaten-badge-nav' title='Bosses beaten'>★ ${beatenCount}</span>
      </button>
      <div class='account-dropdown' id='account-dropdown' role='menu'>
        ${adminItem}
        <button type='button' role='menuitem' class='danger' onclick="closeAccountMenu();signOut()">Sign out</button>
      </div>
    </div>`;
}

async function loadTracksFromServer() {
  try {
    const [tracksRes, reportRes] = await Promise.all([
      API.getTracks(),
      state.user ? API.getReport().catch(() => null) : Promise.resolve(null)
    ]);
    state.tracks = tracksRes.tracks || [];
    if (reportRes?.attempts) {
      state.attempts = reportRes.attempts;
      if (reportRes.rematches) state.rematches = reportRes.rematches;
      renderAuthNav();
      renderHomeStatsWidget();
    }
    Screens.renderTracks(state.tracks, state.selectedSubTrack, state.attempts);
  } catch (err) {
    showToast(err.message);
  }
}

let introTypeTimer = null;
let vsTimer = null;
let vsDoneCallback = null;
let fireObserver = null;
let finaleTimer = null;
let finaleDoneCallback = null;

function playResultFinale(finalRes, onDone) {
  const overlay = document.getElementById("result-finale-overlay");
  const card = document.getElementById("finale-card");
  const portrait = document.getElementById("finale-boss-portrait");
  const headline = document.getElementById("finale-headline");
  const scoreEl = document.getElementById("finale-score");
  const game = window.InterPrepGame;

  if (!overlay || !card || Boardroom3D.prefersReducedMotion()) {
    if (typeof onDone === "function") onDone();
    return;
  }

  const score = Math.round(Number(finalRes?.bestScore ?? finalRes?.total ?? 0));
  const defeated = Boolean(finalRes?.defeated || score >= 70);
  const p = game ? game.getInterviewer(finalRes?.questionObj?.persona) : null;

  card.classList.toggle("victory", defeated);
  card.classList.toggle("player-loss", !defeated);
  overlay.classList.toggle("player-loss", !defeated);
  if (portrait && p?.portrait) { portrait.src = p.portrait; portrait.alt = p.name; }
  if (headline) headline.textContent = defeated ? "BOSS DEFEATED" : "DEFEATED";
  if (scoreEl) scoreEl.textContent = `${score} / 100`;

  finaleDoneCallback = onDone;
  overlay.classList.add("open");
  if (defeated && game && typeof game.playVictoryConfetti === "function") {
    game.playVictoryConfetti();
  }
  if (finaleTimer) clearTimeout(finaleTimer);
  finaleTimer = setTimeout(() => skipResultFinale(), 2600);
}

function skipResultFinale() {
  if (finaleTimer) { clearTimeout(finaleTimer); finaleTimer = null; }
  const overlay = document.getElementById("result-finale-overlay");
  if (overlay) overlay.classList.remove("open", "player-loss");
  const cb = finaleDoneCallback;
  finaleDoneCallback = null;
  if (typeof cb === "function") cb();
}

function observePixelFire() {
  if (!("IntersectionObserver" in window)) {
    document.querySelectorAll(".opponent-card-slot").forEach(el => el.classList.add("in-view"));
    return;
  }
  if (fireObserver) fireObserver.disconnect();
  fireObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      entry.target.classList.toggle("in-view", entry.isIntersecting);
    });
  }, { threshold: 0.1 });
  document.querySelectorAll(".opponent-card-slot").forEach(el => fireObserver.observe(el));
}
window.observePixelFire = observePixelFire;

document.addEventListener("visibilitychange", () => {
  document.body.classList.toggle("tab-paused", document.hidden);
});

function toggleCardFlip(btnEl, event) {
  if (event) event.stopPropagation();
  const card = btnEl?.closest?.(".opponent-card");
  if (!card) return;
  card.classList.toggle("flipped");
}

function typeBossIntro(subTrack) {
  const game = window.InterPrepGame;
  const box = document.getElementById("boss-intro-box");
  const avatar = document.getElementById("boss-intro-avatar");
  const nameEl = document.getElementById("boss-intro-name");
  const textEl = document.getElementById("boss-intro-text");
  if (!game || !box || !textEl) return;

  const roundMode = document.getElementById("round-select")?.value || "Full";
  const persona = game.getInterviewerForTrackRound(subTrack, roundMode === "Full" ? "Technical" : roundMode);
  if (avatar) { avatar.src = persona.portrait; avatar.alt = persona.name; avatar.style.borderColor = persona.accent; }
  if (nameEl) { nameEl.textContent = persona.name; nameEl.style.color = persona.accent; }
  box.style.display = "flex";
  box.style.borderLeftColor = persona.accent;

  if (introTypeTimer) { clearInterval(introTypeTimer); introTypeTimer = null; }
  const full = persona.introLine || "Ready to begin?";
  if (Boardroom3D.prefersReducedMotion()) {
    textEl.textContent = `"${full}"`;
    return;
  }
  let idx = 0;
  textEl.textContent = "\"";
  introTypeTimer = setInterval(() => {
    idx += 1;
    textEl.textContent = `"${full.slice(0, idx)}${idx >= full.length ? "\"" : ""}`;
    if (idx >= full.length) {
      clearInterval(introTypeTimer);
      introTypeTimer = null;
    }
  }, 24);
}

function showVsScreen(session, onDone) {
  const overlay = document.getElementById("vs-screen");
  const game = window.InterPrepGame;
  if (!overlay || !session || !game) {
    if (typeof onDone === "function") onDone();
    return;
  }
  const q = session.queue[session.index];
  const p = game.getInterviewer(q.persona);
  const diffMeta = game.getDifficultyMeta(session.difficulty || q.difficulty);

  const trackLbl = document.getElementById("vs-track-label");
  const portrait = document.getElementById("vs-boss-portrait");
  const bossName = document.getElementById("vs-boss-name");
  const bossRole = document.getElementById("vs-boss-role");
  const diffLbl = document.getElementById("vs-diff-label");
  if (trackLbl) trackLbl.textContent = `${session.subTrack} · ${q.round}`;
  if (portrait) { portrait.src = p.portrait; portrait.alt = p.name; }
  if (bossName) bossName.textContent = p.name;
  if (bossRole) bossRole.textContent = p.role;
  if (diffLbl) diffLbl.innerHTML = `${game.getSkullHtml(session.difficulty || q.difficulty)} <span>${diffMeta.name}</span>`;

  vsDoneCallback = onDone;
  overlay.classList.add("open");
  if (vsTimer) clearTimeout(vsTimer);
  vsTimer = setTimeout(() => skipVsScreen(), 2000);
}

function skipVsScreen() {
  if (vsTimer) { clearTimeout(vsTimer); vsTimer = null; }
  const overlay = document.getElementById("vs-screen");
  if (overlay) overlay.classList.remove("open");
  const cb = vsDoneCallback;
  vsDoneCallback = null;
  if (typeof cb === "function") cb();
}

function selectSubTrack(name) {
  state.selectedSubTrack = name;
  document.getElementById("selected-track-pill").textContent = `Selected: ${name}`;
  Screens.renderTracks(state.tracks, state.selectedSubTrack, state.attempts);
  typeBossIntro(name);
}

let pendingRematchQuestionId = null;
let micCheckPassed = false;

function isPracticeMode() {
  return Boolean(state.session?.practiceMode);
}

function toggleSessionMenu() {
  const menu = document.getElementById("session-menu");
  const btn = document.getElementById("btn-session-menu");
  if (!menu) return;
  const open = !menu.classList.contains("open");
  menu.classList.toggle("open", open);
  if (btn) btn.setAttribute("aria-expanded", String(open));
}

function closeSessionMenu() {
  const menu = document.getElementById("session-menu");
  const btn = document.getElementById("btn-session-menu");
  if (menu) menu.classList.remove("open");
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function downloadLatestResultCard() {
  Screens.downloadLatestResultCard();
}

function openInstructionsModal(rematchQuestionId = null) {
  pendingRematchQuestionId = rematchQuestionId;
  micCheckPassed = false;
  const startBtn = document.getElementById("btn-confirm-start");
  if (startBtn) startBtn.disabled = true;
  const statusEl = document.getElementById("mic-check-status");
  if (statusEl) statusEl.textContent = "Required before starting your session";
  const card = document.getElementById("mic-check-card");
  if (card) card.classList.remove("passed", "failed");
  const fill = document.getElementById("mic-level-fill");
  if (fill) fill.style.width = "0%";
  const roundMode = rematchQuestionId ? "Rematch" : (document.getElementById("round-select")?.value || "Full");
  const diff = document.getElementById("difficulty-select")?.value || "Standard";
  const meta = document.getElementById("instructions-meta");
  if (meta) {
    meta.textContent = rematchQuestionId
      ? "Scheduled Rematch · Pass the mic check to begin."
      : `${state.selectedSubTrack} · ${roundMode === "Full" ? "Full Session (HR → Technical → Case)" : roundMode + " Round"} · ${diff}`;
  }
  document.getElementById("instructions-modal")?.classList.add("open");
}

async function runPreInterviewMicCheck() {
  const btn = document.getElementById("btn-mic-check");
  const statusEl = document.getElementById("mic-check-status");
  const card = document.getElementById("mic-check-card");
  const fill = document.getElementById("mic-level-fill");
  const startBtn = document.getElementById("btn-confirm-start");
  if (btn) { btn.disabled = true; btn.textContent = "Checking..."; }
  if (statusEl) statusEl.textContent = "Listening briefly — say hello...";
  if (card) card.classList.remove("passed", "failed");
  try {
    const res = await SpeechEngine.runMicCheck(level => {
      if (fill) fill.style.width = `${Math.round(level * 100)}%`;
    });
    if (res.ok) {
      micCheckPassed = true;
      if (card) card.classList.add("passed");
      if (statusEl) statusEl.textContent = `✓ ${res.message}`;
      if (startBtn) startBtn.disabled = false;
      if (fill) fill.style.width = "100%";
      if (btn) btn.textContent = "Retest";
    } else {
      micCheckPassed = false;
      if (card) card.classList.add("failed");
      if (statusEl) statusEl.textContent = res.message;
      if (startBtn) startBtn.disabled = true;
      if (btn) btn.textContent = "Retry";
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

function closeInstructionsModal() {
  pendingRematchQuestionId = null;
  document.getElementById("instructions-modal")?.classList.remove("open");
}

function startInterviewSession(rematchQuestionId = null) {
  SpeechEngine.unlock();
  openInstructionsModal(rematchQuestionId);
}

async function confirmStartInterview() {
  if (!micCheckPassed) {
    showToast("Please pass the microphone check before starting.");
    return;
  }
  const rematchQuestionId = pendingRematchQuestionId;
  const practiceMode = Boolean(document.getElementById("practice-mode-toggle")?.checked);
  closeInstructionsModal();
  fullscreenExitCount = 0;
  pausedRemainingSeconds = null;
  SpeechEngine.unlock();
  if (!practiceMode) {
    enterInterviewFullscreen();
  }
  try {
    const data = await API.createSession({
      subTrack: state.selectedSubTrack,
      roundMode: document.getElementById("round-select").value,
      difficulty: document.getElementById("difficulty-select").value,
      rematchQuestionId,
      practiceMode
    });
    state.session = data.session;
    state.interviewActive = true;
    showVsScreen(state.session, () => {
      navigateTo("boardroom");
      loadCurrentBoss();
    });
  } catch (err) {
    exitInterviewFullscreen();
    showToast(err.message);
  }
}

function stripPromptNoise(text) {
  return String(text || "")
    .replace(/^\s*follow[\s-]*up\s*#?\d*\s*(\([^)]*\))?\s*[:\-–—]?\s*/i, "")
    .replace(/^\s*(?:(?:IB|FP|AU|CR|DA|Q)\s*\d+|\d+)\s*[\.\):\-–—]\s*/i, "")
    .replace(/\(\s*(?:best\s*:?\s*)?\d+\s*\/\s*100\s*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function startQuestionCountdown(remainingStartSeconds, label, totalAllowedSeconds = null) {
  if (timerInterval) clearInterval(timerInterval);
  const allowedSec = totalAllowedSeconds || remainingStartSeconds;
  if (state.session?.id && !totalAllowedSeconds) {
    API.startTimer(state.session.id).catch(() => {});
  }
  const endsAt = Date.now() + remainingStartSeconds * 1000;

  const renderTick = () => {
    const remainingSec = (endsAt - Date.now()) / 1000;
    pausedAllowedSeconds = allowedSec;
    pausedTimerLabel = label;
    window.__lastRemainingSec = Math.max(0, remainingSec);
    if (remainingSec <= 0) {
      BoardroomUI.updateTimerWidget({ remainingSec: 0, allowedSec, label, mode: "expired" });
      clearInterval(timerInterval);
      timerInterval = null;
      if (state.interviewActive && state.session) {
        if (isPracticeMode()) {
          showToast("Timer ended — relaxed practice mode keeps your session open.");
        } else {
          showToast("Time's up — submitting your answer.");
          submitBattleAnswer(true);
        }
      }
      return;
    }
    const mode = remainingSec <= 15 ? "warning" : "running";
    BoardroomUI.updateTimerWidget({ remainingSec, allowedSec, label, mode });
  };

  renderTick();
  timerInterval = setInterval(renderTick, 200);
}

function loadCurrentBoss() {
  const s = state.session;
  const q = s.queue[s.index];
  const p = SpeechEngine.PERSONAS[q.persona];
  const metaP = window.InterPrepGame?.getInterviewer(q.persona);
  const allowedSec = Number(s.activeTimeAllowedSeconds) || 120;
  const timerLabel = s.activeTimerLabel || q.difficulty || "Medium";
  const followUpsLeft = Math.max(0, 2 - s.followUpCount);
  const cleanPrompt = stripPromptNoise(s.activePromptText);

  const viewEl = document.getElementById("view-boardroom");
  if (viewEl) {
    viewEl.dataset.boss = q.persona;
    if (metaP?.accent) viewEl.style.setProperty("--boss-accent", metaP.accent);
    if (metaP?.accentSoft) viewEl.style.setProperty("--boss-accent-soft", metaP.accentSoft);
  }
  document.body.classList.add("interview-locked");
  document.body.classList.toggle("interview-3d", !state.is2DMode);
  document.body.classList.toggle("interview-2d", state.is2DMode);
  const activeHud = document.getElementById("boardroom-active-hud");
  if (activeHud) activeHud.style.display = "flex";

  document.getElementById("battle-meta-label").textContent = `${s.subTrack} · ${q.round} · ${q.difficulty || "Medium"}`;
  document.getElementById("battle-boss-name").textContent = s.isFollowUp ? `${p.name} · Follow-Up` : p.name;
  const portraitEl = document.getElementById("battle-boss-portrait");
  if (portraitEl && metaP?.portrait) {
    portraitEl.src = metaP.portrait;
    portraitEl.alt = metaP.name;
    portraitEl.style.borderColor = metaP.accent;
    portraitEl.style.display = "block";
  }
  const pracBadge = document.getElementById("practice-badge");
  if (pracBadge) pracBadge.style.display = s.practiceMode ? "inline-flex" : "none";
  document.getElementById("cloud-speaker-pill").textContent = `${p.role} · ${p.name}`;
  document.getElementById("active-question-text").textContent = cleanPrompt;
  document.getElementById("answer-input").value = "";
  document.getElementById("deliberation-status").textContent = "";

  const fuLabel = document.getElementById("followups-left-label");
  if (fuLabel) fuLabel.textContent = `Follow-ups left: ${followUpsLeft}`;

  const hudStrip = document.getElementById("boss-hud-strip");
  if (hudStrip) hudStrip.style.display = "flex";

  if (!s.isFollowUp) {
    BoardroomUI.showReactionLine(null, "", 0);
  }
  const hpState = window.InterPrepGame
    ? window.InterPrepGame.computeBossHealth(s.bestScore)
    : { hp: s.bestScore >= 0 ? Math.max(0, 100 - s.bestScore) : 100, defeated: s.bestScore >= 70 };
  BoardroomUI.updateHealthBar(hpState.hp, hpState.defeated, false);
  requestAnimationFrame(() => Boardroom3D.focusBoardroom(q.persona));
  BoardroomUI.syncPanelPostureUI(q.persona, "idle");

  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  BoardroomUI.updateTimerWidget({ remainingSec: allowedSec, allowedSec, label: timerLabel, mode: "reading" });

  // Ask ONLY the clean question aloud immediately, then start the countdown after it finishes.
  SpeechEngine.cancelMic();
  countdownStartedForPrompt = null;
  pausedRemainingSeconds = null;
  pausedAllowedSeconds = allowedSec;
  pausedTimerLabel = timerLabel;
  window.__lastRemainingSec = allowedSec;
  questionIntegrity = { pasteAttempts: 0, focusLossCount: 0, fullscreenExited: false };
  if (blurGraceTimer) { clearTimeout(blurGraceTimer); blurGraceTimer = null; }
  SpeechEngine.speak(cleanPrompt, q.persona, state.isMuted, () => {
    if (!state.interviewActive || !state.session || stripPromptNoise(state.session.activePromptText) !== cleanPrompt) return;
    if (countdownStartedForPrompt === cleanPrompt) return;
    countdownStartedForPrompt = cleanPrompt;
    startQuestionCountdown(allowedSec, timerLabel);
  });
}

async function exitInterviewToTracks() {
  SpeechEngine.stop(true);
  clearInterval(timerInterval);
  timerInterval = null;
  isSubmittingAnswer = false;
  countdownStartedForPrompt = null;
  fullscreenExitCount = 0;
  window.__lastRemainingSec = null;
  exitInterviewFullscreen();
  if (state.session && state.session.id) API.deleteSession(state.session.id).catch(() => {});
  state.interviewActive = false;
  state.session = null;
  document.body.classList.remove("interview-locked", "interview-3d", "interview-2d");
  navigateTo("tracks");
}

async function submitBattleAnswer(isAutoTimeout = false, isTabSwitch = false, endEntireInterview = false) {
  if (isSubmittingAnswer) return;
  SpeechEngine.unlock();
  const input = document.getElementById("answer-input");
  const rawText = input.value.trim();
  const text = rawText || (
    endEntireInterview
      ? "[Interview ended — candidate exited fullscreen before answering.]"
      : isTabSwitch
        ? "[No answer provided before switching tabs.]"
        : isAutoTimeout
          ? "[No answer provided before time expired.]"
          : ""
  );
  if (!text || !state.session) {
    showToast("Please type or speak an answer before submitting.");
    return;
  }
  if (text.length > 3000) {
    showToast("Answer exceeds the 3,000 character limit. Please shorten it.");
    return;
  }
  const btn = document.getElementById("btn-submit-answer");
  const status = document.getElementById("deliberation-status");
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  SpeechEngine.stop(true);
  isSubmittingAnswer = true;
  btn.disabled = true;
  btn.textContent = "Submit";
  status.textContent = endEntireInterview
    ? "Fullscreen exited — auto-submitting entire interview..."
    : isTabSwitch
      ? "Tab switch detected — auto-submitting..."
      : "The panel is deliberating...";

  try {
    const [data] = await Promise.all([
      API.submitAnswer(state.session.id, text, isAutoTimeout, isTabSwitch, { ...questionIntegrity }, endEntireInterview),
      new Promise(r => setTimeout(r, Boardroom3D.prefersReducedMotion() ? 250 : 700))
    ]);
    const prevBestScore = Number(state.session?.bestScore ?? -1);
    state.session = data.session;
    const activeKey = state.session.queue[state.session.index].persona;
    const reaction = data.lastScore >= 70 ? "strong" : "weak";
    Boardroom3D.setPanelReaction(activeKey, reaction);
    BoardroomUI.syncPanelPostureUI(activeKey, reaction);
    const nextHp = window.InterPrepGame
      ? window.InterPrepGame.computeBossHealth(data.bestScore)
      : { hp: Math.max(0, 100 - data.bestScore), defeated: data.bestScore >= 70 };
    if (Number(data.bestScore) > prevBestScore) {
      Boardroom3D.triggerHitFlash?.(activeKey);
    }
    BoardroomUI.updateHealthBar(nextHp.hp, nextHp.defeated, true);
    if (window.InterPrepGame) {
      const line = window.InterPrepGame.getReactiveLine(activeKey, data.lastScore);
      BoardroomUI.showReactionLine(activeKey, line, data.lastScore);
    }

    const reactionPause = Boardroom3D.prefersReducedMotion() ? 250 : 1200;
    setTimeout(() => {
      isSubmittingAnswer = false;
      btn.disabled = false;
      btn.textContent = "Submit";
      status.textContent = "";
      if (data.outcome === "followup" && !endEntireInterview) {
        showToast(
          isTabSwitch
            ? `Tab switch auto-submitted (${data.lastScore}/100). Follow-up incoming.`
            : `Score ${data.lastScore}/100 (< 70). Follow-up incoming.`
        );
        loadCurrentBoss();
      } else {
        clearInterval(timerInterval);
        SpeechEngine.stop();
        exitInterviewFullscreen();
        state.interviewActive = false;
        document.body.classList.remove("interview-locked", "interview-3d", "interview-2d");
        const sessionForFeedback = (endEntireInterview || data.interviewEndedEarly) ? null : state.session;
        if (data.interviewEndedEarly || endEntireInterview) {
          showToast("Fullscreen exited — entire interview auto-submitted and ended.");
        } else if (data.saved === false) {
          showToast("Sign in with Google to save this attempt to your private report.");
        } else if (isTabSwitch) {
          showToast("Tab switch detected — your answer was auto-submitted.");
        }
        Screens.renderFeedback(data.feedback, sessionForFeedback);
        playResultFinale(data.feedback, () => {
          navigateTo("feedback");
        });
      }
    }, reactionPause);
  } catch (err) {
    isSubmittingAnswer = false;
    btn.disabled = false;
    status.textContent = "";
    // Stage 3: if Gemini fails, KEEP the student's answer and clearly offer Retry.
    if (err.status === 503 || /retry/i.test(err.message)) {
      btn.textContent = "Retry Submit";
      showToast(err.message);
    } else {
      showToast(err.message);
    }
  }
}

async function advanceToNextBoss() {
  SpeechEngine.unlock();
  if (!isPracticeMode()) enterInterviewFullscreen();
  if (!state.session) return;
  try {
    const data = await API.nextBoss(state.session.id);
    state.session = data.session;
    state.interviewActive = true;
    showVsScreen(state.session, () => {
      navigateTo("boardroom");
      loadCurrentBoss();
    });
  } catch (err) {
    showToast(err.message);
  }
}

function replayQuestionAudio() {
  SpeechEngine.unlock();
  if (!state.session) return;
  const s = state.session;
  const q = s.queue[s.index];
  const cleanPrompt = stripPromptNoise(s.activePromptText);
  const allowedSec = Number(s.activeTimeAllowedSeconds) || 120;
  const timerLabel = s.activeTimerLabel || q.difficulty || "Medium";
  SpeechEngine.speak(cleanPrompt, q.persona, state.isMuted, () => {
    if (!state.interviewActive || !state.session || stripPromptNoise(state.session.activePromptText) !== cleanPrompt) return;
    if (countdownStartedForPrompt === cleanPrompt) return;
    countdownStartedForPrompt = cleanPrompt;
    startQuestionCountdown(allowedSec, timerLabel);
  });
}

function toggleMuteVoice() {
  SpeechEngine.unlock();
  state.isMuted = !state.isMuted;
  if (state.isMuted) SpeechEngine.stop();
  const btn = document.getElementById("btn-mute-voice");
  if (btn) btn.textContent = state.isMuted ? "🔇 Muted" : "🔊 Voice On";
}

function toggleSpeechRecognition() {
  // If user starts answering before read-aloud ends, ensure the countdown begins too.
  if (state.interviewActive && state.session) {
    const s = state.session;
    const q = s.queue[s.index];
    const cleanPrompt = stripPromptNoise(s.activePromptText);
    if (countdownStartedForPrompt !== cleanPrompt) {
      countdownStartedForPrompt = cleanPrompt;
      startQuestionCountdown(Number(s.activeTimeAllowedSeconds) || 120, s.activeTimerLabel || q.difficulty || "Medium");
    }
  }
  SpeechEngine.toggleMic(msg => showToast(msg || "Voice dictation unavailable on this browser."));
}

async function loadReportScreen() {
  if (!state.user) {
    state.attempts = [];
    state.rematches = [];
    Screens.renderReportAuthRequired();
    return;
  }
  try {
    const data = await API.getReport();
    state.attempts = data.attempts || [];
    state.rematches = data.rematches || [];
    renderAuthNav();
    renderHomeStatsWidget();
    Screens.renderReport(data, state.tracks);
  } catch (err) {
    if (err.status === 401 || err.requiresAuth) {
      Screens.renderReportAuthRequired();
      return;
    }
    showToast(err.message);
  }
}

function inspectAttempt(idx) {
  if (!state.attempts[idx]) return;
  state.session = null;
  Screens.renderFeedback(state.attempts[idx], null);
  navigateTo("feedback");
}

async function reportCurrentQuestion() {
  if (!state.session) return;
  const q = state.session.queue[state.session.index];
  try {
    await API.flagQuestion(q.id, `Flagged during ${q.subTrack} (${q.round}).`);
    showToast("Question flagged for Admin review.");
  } catch (err) {
    showToast(err.message);
  }
}

async function loadAdminScreen() {
  const qEl = document.getElementById("admin-questions-list");
  const repEl = document.getElementById("admin-reports-list");
  try {
    Screens.renderAdmin(await API.getAdminOverview());
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      const safeMsg = String(err.message || "Access denied.").replace(/[<>&"']/g, "");
      const msg = err.status === 401
        ? "<p style='color:var(--text-muted);font-size:0.88rem;'>Sign in with an admin account to manage questions and reports.</p>"
        : `<p style='color:var(--danger);font-size:0.88rem;'>${safeMsg}</p>`;
      if (qEl) qEl.innerHTML = msg;
      if (repEl) repEl.innerHTML = msg;
      return;
    }
    showToast(err.message);
  }
}

function toggleAdminEdit(id) {
  const panel = document.getElementById(`admin-edit-${id}`);
  if (!panel) return;
  panel.style.display = panel.style.display === "none" ? "flex" : "none";
}

async function saveAdminQuestion(id) {
  const question = document.getElementById(`ae-q-${id}`)?.value.trim();
  const difficulty = document.getElementById(`ae-diff-${id}`)?.value;
  const modelAnswer = document.getElementById(`ae-ma-${id}`)?.value.trim();
  try {
    await API.updateQuestion(id, { question, difficulty, modelAnswer });
    showToast(`Saved ${id} to Firestore.`);
    loadAdminScreen();
  } catch (err) {
    showToast(err.message);
  }
}

async function setAdminQuestionStatus(id, status) {
  try {
    await API.updateQuestion(id, { status });
    showToast(`Question ${id} marked as ${status}.`);
    loadAdminScreen();
  } catch (err) {
    showToast(err.message);
  }
}

async function resolveReport(id) {
  try {
    await API.resolveReport(id);
    loadAdminScreen();
    showToast("Report resolved.");
  } catch (err) {
    showToast(err.message || "Could not resolve report.");
  }
}

const GLASS_SHEEN_SELECTOR = ".glass-nav, .solid-card, .hero-left-block, .glass-modal, .stat-card, .question-cloud-card, .battle-topbar, .answer-box";
window.addEventListener("mousemove", e => {
  Boardroom3D.setMouseParallax((e.clientX / window.innerWidth - 0.5) * 2, -(e.clientY / window.innerHeight - 0.5) * 2);
  const glass = e.target.closest?.(GLASS_SHEEN_SELECTOR);
  if (glass) {
    const r = glass.getBoundingClientRect();
    glass.style.setProperty("--mx", `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
    glass.style.setProperty("--my", `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
  }
}, { passive: true });
window.addEventListener("scroll", () => {
  document.body.classList.toggle("nav-scrolled", window.scrollY > 24);
  updateHomeAlleyScroll();
}, { passive: true });
document.addEventListener("click", e => {
  if (!e.target.closest?.(".session-menu-wrap")) closeSessionMenu();
  if (!e.target.closest?.(".account-menu-wrap")) closeAccountMenu();
});
window.addEventListener("resize", () => {
  Boardroom3D.handleResize();
  updateFocusPointer();
  updateHomeAlleyScroll();
  if (state.currentPage === "boardroom" && state.interviewActive && state.session && !state.is2DMode) {
    Boardroom3D.focusBoardroom(state.session.queue[state.session.index].persona);
  }
});
/* ================= ANTI-CHEAT: FULLSCREEN LOCK, TAB-SWITCH, FOCUS-LOSS, VOICE-ONLY & NON-COPYABLE QUESTIONS ================= */
function handleFullscreenExitEvent() {
  if (!isFullscreenSupported() || isPracticeMode()) return;
  if (!getFullscreenElement() && enteredFullscreenForInterview) {
    enteredFullscreenForInterview = false;
    if (blurGraceTimer) { clearTimeout(blurGraceTimer); blurGraceTimer = null; }
    try { navigator.keyboard?.unlock?.(); } catch (_) {}
    if (!(state.currentPage === "boardroom" && state.interviewActive && state.session && !isSubmittingAnswer)) return;

    fullscreenExitCount += 1;
    questionIntegrity.fullscreenExited = true;
    questionIntegrity.focusLossCount += 1;

    if (fullscreenExitCount === 1) {
      // First exit: pause countdown, show warning & Return to Fullscreen button.
      if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
      pausedRemainingSeconds = typeof window.__lastRemainingSec === "number"
        ? window.__lastRemainingSec
        : (Number(state.session.activeTimeAllowedSeconds) || 120);
      document.getElementById("fullscreen-warning-modal")?.classList.add("open");
      return;
    }

    // Second exit: immediately end and auto-submit the entire interview.
    document.getElementById("fullscreen-warning-modal")?.classList.remove("open");
    showToast("Second fullscreen exit — auto-submitting the entire interview.");
    submitBattleAnswer(false, true, true);
  }
}
document.addEventListener("fullscreenchange", handleFullscreenExitEvent);
document.addEventListener("webkitfullscreenchange", handleFullscreenExitEvent);

// Enforce Voice-Only mode: block direct typing/editing inside the answer textarea.
document.addEventListener("beforeinput", e => {
  if (state.currentPage === "boardroom" && state.interviewActive && e.target.closest?.("#answer-input")) {
    e.preventDefault();
    showToast("Voice-Only Mode — tap 🎤 Speak to answer.");
  }
});

function isFsWarningOpen() {
  return Boolean(document.getElementById("fullscreen-warning-modal")?.classList.contains("open"));
}

document.addEventListener("visibilitychange", () => {
  if (blurGraceTimer) { clearTimeout(blurGraceTimer); blurGraceTimer = null; }
  // Suppress false auto-submit while the OS mic permission dialog is open, warning modal is active, or in relaxed practice mode.
  if (isPracticeMode() || SpeechEngine.isRequestingMicPermission() || isFsWarningOpen()) return;
  if (document.hidden && state.currentPage === "boardroom" && state.interviewActive && state.session && !isSubmittingAnswer) {
    questionIntegrity.focusLossCount += 1;
    showToast("Tab switch detected — auto-submitting your answer.");
    submitBattleAnswer(false, true);
  }
});

// Detect side-by-side window / second-app focus loss (e.g. clicking into a desktop AI app).
// Uses a 2s grace timer so brief browser prompts don't false-trigger.
window.addEventListener("blur", () => {
  if (!(state.currentPage === "boardroom" && state.interviewActive && state.session && !isSubmittingAnswer)) return;
  if (isPracticeMode() || SpeechEngine.isRequestingMicPermission() || isFsWarningOpen()) return;
  if (blurGraceTimer) clearTimeout(blurGraceTimer);
  blurGraceTimer = setTimeout(() => {
    blurGraceTimer = null;
    if (isPracticeMode() || SpeechEngine.isRequestingMicPermission() || isFsWarningOpen()) return;
    if (!document.hasFocus() && state.currentPage === "boardroom" && state.interviewActive && state.session && !isSubmittingAnswer) {
      questionIntegrity.focusLossCount += 1;
      showToast("Window lost focus — auto-submitting your answer.");
      submitBattleAnswer(false, true);
    }
  }, 2000);
});

window.addEventListener("focus", () => {
  if (blurGraceTimer) { clearTimeout(blurGraceTimer); blurGraceTimer = null; }
});

// Block pasting / drag-dropping external text (e.g. AI answers) into the answer box during an interview.
["paste", "drop"].forEach(evt => {
  document.addEventListener(evt, e => {
    if (!(state.currentPage === "boardroom" && state.interviewActive)) return;
    if (e.target.closest?.("#answer-input")) {
      e.preventDefault();
      questionIntegrity.pasteAttempts += 1;
      showToast("Pasting is disabled during the interview — type or speak your own answer.");
    }
  });
});

// Block copying, cutting, right-click, dragging, and selecting question text.
["copy", "cut", "contextmenu", "dragstart", "selectstart"].forEach(evt => {
  document.addEventListener(evt, e => {
    const insideQuestion = e.target.closest?.("#question-cloud, .question-cloud-card, #active-question-text");
    if (insideQuestion) {
      e.preventDefault();
    }
  });
});

// Block copy/select-all outside answer input + print/source/devtools shortcuts during an active interview.
document.addEventListener("keydown", e => {
  if (!(state.currentPage === "boardroom" && state.interviewActive)) return;
  const key = String(e.key || "").toLowerCase();
  const ctrlOrMeta = e.ctrlKey || e.metaKey;
  if (key === "f12" || (ctrlOrMeta && key === "p") || (ctrlOrMeta && key === "u") || (ctrlOrMeta && e.shiftKey && ["i", "j", "c"].includes(key))) {
    e.preventDefault();
    return;
  }
  const tag = (e.target?.tagName || "").toLowerCase();
  if (tag === "textarea" || tag === "input") return;
  if (ctrlOrMeta && ["c", "x", "a"].includes(key)) {
    e.preventDefault();
  }
});

document.addEventListener("click", e => {
  if (!e.target.closest?.(".session-menu-wrap")) closeSessionMenu();
});

window.addEventListener("DOMContentLoaded", async () => {
  document.body.classList.add("home-mode");
  Boardroom3D.init(toggle2DMode);
  Boardroom3D.setDoorUnlocked(true);
  Boardroom3D.focusBoardroom(null);
  updateFocusPointer();
  try {
    const [config, me, tracks] = await Promise.all([API.getConfig(), API.me(), API.getTracks()]);
    initFirebaseClient(config);
    state.tracks = tracks.tracks || [];
    if (me.user) {
      const rep = await API.getReport().catch(() => null);
      if (rep?.attempts) state.attempts = rep.attempts;
      if (rep?.rematches) state.rematches = rep.rematches;
    }
    Screens.renderTracks(state.tracks, state.selectedSubTrack, state.attempts);
    applyAuthenticatedUser(me.user || null);
    // Complete Android / mobile Google Sign-In redirect flow if returning from OAuth.
    if (firebaseAuthReady && window.firebase) {
      try {
        const redirectRes = await window.firebase.auth().getRedirectResult();
        if (redirectRes && redirectRes.user) {
          const idToken = await redirectRes.user.getIdToken(true);
          await exchangeFirebaseIdToken(idToken);
        }
      } catch (err) {
        if (err?.code && err.code !== "auth/null-user") {
          showToast(err.message || "Google sign-in redirect failed.");
        }
      }
    }
  } catch (_) {
    renderAuthNav();
    renderHomeStatsWidget();
  } finally {
    authLoaded = true;
    if (resolveAuthReady) resolveAuthReady();
  }
});