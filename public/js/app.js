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

async function handleGoogleSignIn() {
  SpeechEngine.unlock();
  if (!firebaseAuthReady || !window.firebase) {
    showToast("Add Firebase keys to .env to enable Google Sign-In, or use local sign-in below.");
    return;
  }
  const btn = document.getElementById("btn-google-signin");
  if (btn) btn.disabled = true;
  try {
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const cred = await window.firebase.auth().signInWithPopup(provider);
    const idToken = await cred.user.getIdToken(true);
    const data = await API.googleSignIn(idToken);
    state.token = data.token;
    localStorage.setItem("ib_token", data.token);
    applyAuthenticatedUser(data.user);
    closeSignInModal();
    const label = data.storage === "firestore" ? "Firestore" : "your private session";
    showToast(`Signed in as ${data.user.name}. Progress saved to ${label}.`);
  } catch (err) {
    if (err?.code === "auth/popup-closed-by-user") return;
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
  if (!ptr || !btn) return;
  ptr.style.width = `${btn.offsetWidth}px`;
  ptr.style.transform = `translateX(${btn.offsetLeft - 3}px)`;
}

function updateHomeAlleyScroll() {
  if (state.currentPage !== "home" || state.entrancePlaying) return;
  const track = document.getElementById("alley-scroll-track");
  if (!track) return;
  const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
  const p = Math.min(1, Math.max(0, window.scrollY / maxScroll));

  Boardroom3D.setScrollProgress(p);

  const hero = document.getElementById("hero-left-block");
  const fadeOut = Math.max(0, Math.min(1, 1 - p / 0.18));
  if (hero) {
    hero.style.opacity = String(fadeOut);
    hero.style.transform = `translateY(${-p * 110}px)`;
    hero.style.pointerEvents = fadeOut > 0.15 ? "auto" : "none";
  }

  // Once the user glides through the open doors into the meeting room, shift to Tracks
  if (state.user) {
    lockedPromptShown = false;
    if (p >= 0.94) {
      if (!alleyEnterTimer) {
        alleyEnterTimer = setTimeout(() => {
          alleyEnterTimer = null;
          if (state.currentPage === "home" && !state.entrancePlaying && state.user) {
            navigateTo("tracks");
          }
        }, 280);
      }
    } else if (alleyEnterTimer && p < 0.90) {
      clearTimeout(alleyEnterTimer);
      alleyEnterTimer = null;
    }
  } else if (p >= 0.95 && !lockedPromptShown) {
    lockedPromptShown = true;
    showToast("Executive door is locked. Sign in to enter.");
  } else if (p < 0.72) {
    lockedPromptShown = false;
  }
}

function navigateTo(page) {
  if (alleyEnterTimer) {
    clearTimeout(alleyEnterTimer);
    alleyEnterTimer = null;
  }
  state.currentPage = page;
  document.querySelectorAll(".page-view").forEach(el => el.classList.remove("active"));
  document.getElementById(`view-${page}`)?.classList.add("active");
  document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.page === page));

  const scrim = document.getElementById("scene-scrim");
  const navWrap = document.getElementById("navbar-wrap");
  if (page === "home") {
    scrim.classList.remove("clear");
    window.scrollTo({ top: 0, behavior: "auto" });
    Boardroom3D.resetToOutsideDoor();
    updateHomeAlleyScroll();
  } else {
    scrim.classList.add("clear");
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  navWrap.classList.toggle("nav-hidden", (page === "boardroom" && state.interviewActive) || state.entrancePlaying);

  if (page === "boardroom") {
    document.getElementById("boardroom-idle-notice").style.display = state.interviewActive ? "none" : "block";
    document.getElementById("boardroom-active-hud").style.display = state.interviewActive ? "block" : "none";
    const hudStrip = document.getElementById("boss-hud-strip");
    if (hudStrip) hudStrip.style.display = state.interviewActive ? "flex" : "none";
    const activeKey = state.interviewActive && state.session ? state.session.queue[state.session.index].persona : null;
    Boardroom3D.focusBoardroom(activeKey);
    BoardroomUI.syncPanelPostureUI(activeKey, "idle");
  } else if (page !== "home") {
    Boardroom3D.focusBoardroom(null);
  }

  if (page === "tracks") loadTracksFromServer();
  if (page === "report") loadReportScreen();
  if (page === "admin") loadAdminScreen();
  requestAnimationFrame(updateFocusPointer);
}

function handleStartButton() {
  SpeechEngine.unlock();
  if (!state.user) {
    showToast("Executive door is locked. Sign in to enter.");
    openSignInModal();
    return;
  }
  if (state.entrancePlaying) return;
  state.entrancePlaying = true;

  document.getElementById("navbar-wrap").classList.add("nav-hidden");
  const hero = document.getElementById("hero-left-block");
  if (hero) { hero.style.opacity = "0"; hero.style.pointerEvents = "none"; }
  document.getElementById("scene-scrim").classList.add("clear");
  document.getElementById("entrance-overlay").classList.add("active");

  const l1 = document.getElementById("callout-line-1");
  const l2 = document.getElementById("callout-line-2");
  l1.textContent = "Walking the Corporate Alley";
  l2.textContent = "Approaching Executive Tower · 24F";

  Boardroom3D.playThreeSecondEntrance(
    p => {
      if (p > 0.72) {
        l1.textContent = "Final Boss Is Waiting";
        l2.textContent = "Panelists Seated at the Table";
      } else if (p > 0.42) {
        l1.textContent = "Entering Interview Shortly";
        l2.textContent = "Glass Executive Doors Opening";
      }
    },
    () => finishEntrance()
  );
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
      const data = await API.googleSignIn(idToken);
      state.token = data.token;
      localStorage.setItem("ib_token", data.token);
      applyAuthenticatedUser(data.user);
      closeSignInModal();
      const label = data.storage === "firestore" ? "Firestore" : "your private session";
      showToast(`Signed in as ${data.user.name}. Progress saved to ${label}.`);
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
    showToast(`Door unlocked for ${data.user.name}. Press Start to enter.`);
  } catch (err) {
    showToast(err.message);
  }
}

function applyAuthenticatedUser(user) {
  state.user = user;
  renderAuthNav();
  Boardroom3D.setDoorUnlocked(Boolean(user));
  document.getElementById("hero-signin-btn").style.display = user ? "none" : "inline-flex";
  document.getElementById("hero-start-btn").textContent = user ? "Enter Boardroom →" : "Start →";
  document.getElementById("door-status-pill").innerHTML = user
    ? "<span>🔓</span><span>Door Unlocked · Scroll Alley or Enter</span>"
    : "<span>🔒</span><span>Door Locked · Sign In to Unlock</span>";
  updateHomeAlleyScroll();
}

async function signOut() {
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
  applyAuthenticatedUser(null);
  navigateTo("home");
}

function renderAuthNav() {
  const a = document.getElementById("nav-auth-area");
  if (!state.user) {
    a.innerHTML = "<button class='btn btn-gold btn-sm' onclick='openSignInModal()'>Sign In</button>";
    return;
  }
  const safeName = String(state.user.name || "Student").replace(/[<>&"']/g, "");
  const firstName = safeName.split(" ")[0];
  const avatarInner = state.user.photoURL
    ? `<img src='${state.user.photoURL.replace(/'/g, "")}' alt='' style='width:100%;height:100%;border-radius:50%;object-fit:cover;' referrerpolicy='no-referrer' />`
    : safeName.slice(0, 2).toUpperCase();
  a.innerHTML = `<div class='user-pill'><span class='user-avatar'>${avatarInner}</span><span>${firstName}</span></div><button class='btn btn-sm' onclick='signOut()'>Out</button>`;
}

async function loadTracksFromServer() {
  try {
    const data = await API.getTracks();
    state.tracks = data.tracks || [];
    Screens.renderTracks(state.tracks, state.selectedSubTrack);
  } catch (err) {
    showToast(err.message);
  }
}

function selectSubTrack(name) {
  state.selectedSubTrack = name;
  document.getElementById("selected-track-pill").textContent = `Selected: ${name}`;
  Screens.renderTracks(state.tracks, state.selectedSubTrack);
}

async function startInterviewSession(rematchQuestionId = null) {
  SpeechEngine.unlock();
  try {
    const data = await API.createSession({
      subTrack: state.selectedSubTrack,
      roundMode: document.getElementById("round-select").value,
      difficulty: document.getElementById("difficulty-select").value,
      rematchQuestionId
    });
    state.session = data.session;
    state.interviewActive = true;
    navigateTo("boardroom");
    loadCurrentBoss();
  } catch (err) {
    showToast(err.message);
  }
}

function stripPromptNoise(text) {
  return String(text || "")
    .replace(/^\s*follow[\s-]*up\s*#?\d*\s*(\([^)]*\))?\s*[:\-–—]?\s*/i, "")
    .replace(/^\s*(?:(?:IB|FP|AU|Q)\s*\d+|\d+)\s*[\.\):\-–—]\s*/i, "")
    .replace(/\(\s*(?:best\s*:?\s*)?\d+\s*\/\s*100\s*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function startQuestionCountdown(allowedSeconds, label) {
  if (timerInterval) clearInterval(timerInterval);
  const endsAt = Date.now() + allowedSeconds * 1000;

  const renderTick = () => {
    const remainingSec = (endsAt - Date.now()) / 1000;
    if (remainingSec <= 0) {
      BoardroomUI.updateTimerWidget({ remainingSec: 0, allowedSec: allowedSeconds, label, mode: "expired" });
      clearInterval(timerInterval);
      timerInterval = null;
      return;
    }
    const mode = remainingSec <= 15 ? "warning" : "running";
    BoardroomUI.updateTimerWidget({ remainingSec, allowedSec: allowedSeconds, label, mode });
  };

  renderTick();
  timerInterval = setInterval(renderTick, 200);
}

function loadCurrentBoss() {
  const s = state.session;
  const q = s.queue[s.index];
  const p = SpeechEngine.PERSONAS[q.persona];
  const allowedSec = Number(s.activeTimeAllowedSeconds) || 120;
  const timerLabel = s.activeTimerLabel || q.difficulty || "Medium";
  const followUpsLeft = Math.max(0, 2 - s.followUpCount);
  const cleanPrompt = stripPromptNoise(s.activePromptText);

  document.getElementById("battle-meta-label").textContent = `${s.subTrack} · ${q.round} · ${q.difficulty || "Medium"}`;
  document.getElementById("battle-boss-name").textContent = s.isFollowUp ? `Follow-Up · ${timerLabel}` : `${q.round} Round`;
  document.getElementById("cloud-speaker-pill").textContent = `${p.role} · ${p.name}`;
  document.getElementById("active-question-text").textContent = cleanPrompt;
  document.getElementById("answer-input").value = "";
  document.getElementById("deliberation-status").textContent = "";

  const fuLabel = document.getElementById("followups-left-label");
  if (fuLabel) fuLabel.textContent = `Follow-ups left: ${followUpsLeft}`;

  const hudStrip = document.getElementById("boss-hud-strip");
  if (hudStrip) hudStrip.style.display = "flex";

  BoardroomUI.updateHealthBar(s.bestScore >= 0 ? Math.max(0, 100 - s.bestScore) : 100, s.bestScore >= 70);
  Boardroom3D.focusBoardroom(q.persona);
  BoardroomUI.syncPanelPostureUI(q.persona, "idle");

  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  BoardroomUI.updateTimerWidget({ remainingSec: allowedSec, allowedSec, label: timerLabel, mode: "reading" });

  // Ask ONLY the clean question aloud immediately, then start the countdown after it finishes.
  countdownStartedForPrompt = null;
  SpeechEngine.speak(cleanPrompt, q.persona, state.isMuted, () => {
    if (!state.interviewActive || !state.session || stripPromptNoise(state.session.activePromptText) !== cleanPrompt) return;
    if (countdownStartedForPrompt === cleanPrompt) return;
    countdownStartedForPrompt = cleanPrompt;
    startQuestionCountdown(allowedSec, timerLabel);
  });
}

async function exitInterviewToTracks() {
  SpeechEngine.stop();
  clearInterval(timerInterval);
  if (state.session && state.session.id) API.deleteSession(state.session.id).catch(() => {});
  state.interviewActive = false;
  state.session = null;
  navigateTo("tracks");
}

async function submitBattleAnswer() {
  SpeechEngine.unlock();
  const text = document.getElementById("answer-input").value.trim();
  if (!text || !state.session) {
    showToast("Please type or speak an answer before submitting.");
    return;
  }
  const btn = document.getElementById("btn-submit-answer");
  const status = document.getElementById("deliberation-status");
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  SpeechEngine.stop();
  btn.disabled = true;
  status.textContent = "The panel is deliberating...";

  try {
    const [data] = await Promise.all([
      API.submitAnswer(state.session.id, text),
      new Promise(r => setTimeout(r, Boardroom3D.prefersReducedMotion() ? 250 : 700))
    ]);
    state.session = data.session;
    const activeKey = state.session.queue[state.session.index].persona;
    const reaction = data.lastScore >= 70 ? "strong" : "weak";
    Boardroom3D.setPanelReaction(activeKey, reaction);
    BoardroomUI.syncPanelPostureUI(activeKey, reaction);
    BoardroomUI.updateHealthBar(Math.max(0, 100 - data.bestScore), data.bestScore >= 70);

    const reactionPause = Boardroom3D.prefersReducedMotion() ? 250 : 1100;
    setTimeout(() => {
      btn.disabled = false;
      status.textContent = "";
      if (data.outcome === "followup") {
        showToast(`Score ${data.lastScore}/100 (< 70). Follow-up incoming.`);
        loadCurrentBoss();
      } else {
        clearInterval(timerInterval);
        SpeechEngine.stop();
        state.interviewActive = false;
        if (data.saved === false) {
          showToast("Sign in with Google to save this attempt to your private report.");
        }
        Screens.renderFeedback(data.feedback, state.session);
        navigateTo("feedback");
      }
    }, reactionPause);
  } catch (err) {
    btn.disabled = false;
    status.textContent = "";
    showToast(err.message);
  }
}

async function advanceToNextBoss() {
  SpeechEngine.unlock();
  if (!state.session) return;
  try {
    const data = await API.nextBoss(state.session.id);
    state.session = data.session;
    state.interviewActive = true;
    navigateTo("boardroom");
    loadCurrentBoss();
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
  document.getElementById("btn-mute-voice").textContent = state.isMuted ? "🔇 Muted" : "🔊 Voice On";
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
    Screens.renderReport(data);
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
  const pkgEl = document.getElementById("admin-packages-list");
  const repEl = document.getElementById("admin-reports-list");
  try {
    Screens.renderAdmin(await API.getAdminOverview());
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      const msg = err.status === 401
        ? "<p style='color:var(--text-muted);font-size:0.88rem;'>Sign in with an admin account to review packages and reports.</p>"
        : `<p style='color:var(--danger);font-size:0.88rem;'>${err.message}</p>`;
      if (pkgEl) pkgEl.innerHTML = msg;
      if (repEl) repEl.innerHTML = msg;
      return;
    }
    showToast(err.message);
  }
}

async function updatePackageStatus(id, status) {
  await API.updatePackage(id, status);
  loadAdminScreen();
  showToast(`Package ${status.toLowerCase()}.`);
}

async function resolveReport(id) {
  await API.resolveReport(id);
  loadAdminScreen();
  showToast("Report resolved.");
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
window.addEventListener("scroll", updateHomeAlleyScroll, { passive: true });
window.addEventListener("resize", () => { Boardroom3D.handleResize(); updateFocusPointer(); updateHomeAlleyScroll(); });
window.addEventListener("DOMContentLoaded", async () => {
  Boardroom3D.init(toggle2DMode);
  updateFocusPointer();
  updateHomeAlleyScroll();
  try {
    const [config, me, tracks] = await Promise.all([API.getConfig(), API.me(), API.getTracks()]);
    initFirebaseClient(config);
    state.tracks = tracks.tracks || [];
    Screens.renderTracks(state.tracks, state.selectedSubTrack);
    applyAuthenticatedUser(me.user || null);
  } catch (_) {
    renderAuthNav();
  }
});