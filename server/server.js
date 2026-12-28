require("dotenv").config();
const crypto = require("crypto");
const path = require("path");
const express = require("express");
const {
  getDb,
  persist,
  getQuestionDifficulty,
  getMainQuestionSeconds,
  normalizeFollowUpType,
  getFollowUpSeconds
} = require("./db");
const { RUBRIC_WEIGHTS, evaluateAnswerAgainstRubric, generateInterviewQuestionWithGemini, verifyGeneratedQuestionWithGemini, transcribeAudio, GeminiUnavailableError } = require("./evaluator");
const { isElevenLabsEnabled, synthesizeWithElevenLabs } = require("./tts");
const {
  createRateLimiter,
  isUserAdmin,
  requireAdmin,
  assertProductionSecrets
} = require("./security");
const {
  getFirebaseStatus,
  isFirestoreEnabled,
  isGoogleAuthEnabled,
  verifyFirebaseIdToken
} = require("./firebase");
const {
  upsertStudent,
  getStudentById,
  saveSession,
  getSessionById,
  deleteSessionById,
  getAttempts,
  recordAttemptOutcome,
  buildAndSaveReport,
  getSavedReportHistory,
  createQuestionReport,
  getQuestionReports,
  resolveQuestionReport,
  getTracksCatalog,
  getQuestionsCatalog,
  saveGeneratedQuestion,
  updateQuestion,
  checkAndIncrementDailySubmission
} = require("./studentStore");

const MAX_ANSWER_CHARS = 3000;
const MAX_DAILY_SUBMISSIONS = 30;
const TIMER_GRACE_SECONDS = 15;

const PORT = process.env.PORT || 3000;
const AUTH_SECRET = process.env.AUTH_SECRET || "boss-fights-dev-secret-change-in-prod";
assertProductionSecrets(AUTH_SECRET);

const authLimiter = createRateLimiter({ name: "auth", windowMs: 60000, max: 20 });
const ttsLimiter = createRateLimiter({ name: "tts", windowMs: 60000, max: 20 });
const sttLimiter = createRateLimiter({ name: "transcribe", windowMs: 60000, max: 12 });
const answerLimiter = createRateLimiter({ name: "answer", windowMs: 60000, max: 15 });
const reportLimiter = createRateLimiter({ name: "reports", windowMs: 60000, max: 10 });

const app = express();
app.use("/api/transcribe", express.json({ limit: "12mb" }));
app.use(express.json({ limit: "1mb" }));

/* =========================================================
   HMAC AUTH TOKEN HELPERS
   ========================================================= */
function signToken(payloadObj) {
  const body = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", AUTH_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac("sha256", AUTH_SECRET).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(";").forEach(pair => {
    const idx = pair.indexOf("=");
    if (idx > 0) {
      out[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  });
  return out;
}

function setSessionCookie(res, token) {
  const isProd = process.env.NODE_ENV === "production";
  const parts = [
    `ib_token=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    "Max-Age=604800"
  ];
  if (isProd) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

async function attachUser(req, _res, next) {
  const authHeader = req.headers.authorization || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const cookieToken = parseCookies(req.headers.cookie).ib_token;
  const rawToken = bearer || cookieToken;

  req.user = null;
  req.ownerKey = null;

  if (rawToken) {
    // 1. Verify HMAC app session token
    const payload = verifyToken(rawToken);
    if (payload && payload.id) {
      try {
        const stored = await getStudentById(payload.id);
        req.user = stored
          ? { ...stored, admin: Boolean(stored.admin || payload.admin) }
          : {
              id: payload.id,
              uid: payload.uid || payload.id,
              name: payload.name || "Student",
              email: payload.email || "",
              photoURL: payload.photoURL || null,
              provider: payload.provider || "local",
              admin: Boolean(payload.admin)
            };
        req.ownerKey = req.user.id;
      } catch (err) {
        console.warn("Student lookup failed:", err.message);
      }
    } else if (isGoogleAuthEnabled()) {
      // 2. Also accept a direct verified Firebase ID token in Authorization: Bearer
      try {
        req.user = await verifyFirebaseIdToken(rawToken);
        req.ownerKey = req.user.id;
      } catch {
        req.user = null;
        req.ownerKey = null;
      }
    }
  }

  next();
}

function requireStudent(req, res, next) {
  if (!req.user || !req.user.id) {
    return res.status(401).json({
      error: "Please sign in to access your private attempts, rematches, and report.",
      requiresAuth: true
    });
  }
  next();
}

app.use("/api", attachUser);

function sanitizeQuestionForBattle(q) {
  return {
    id: q.id,
    subTrack: q.subTrack,
    round: q.round,
    difficulty: getQuestionDifficulty(q),
    persona: q.persona,
    question: q.question
  };
}

function serializeSession(session) {
  const activeQ = session.queue[session.index];
  const isFollowUp = Boolean(session.isFollowUp);
  const questionDifficulty = getQuestionDifficulty(activeQ);
  const followUpType = isFollowUp ? normalizeFollowUpType(session.followUpType) : null;
  const activeTimeAllowedSeconds = isFollowUp
    ? getFollowUpSeconds(followUpType, activeQ?.round)
    : getMainQuestionSeconds(activeQ);

  return {
    id: session.id,
    subTrack: session.subTrack,
    difficulty: session.difficulty,
    queue: session.queue.map(sanitizeQuestionForBattle),
    index: session.index,
    followUpCount: session.followUpCount,
    bestScore: session.bestScore,
    activePromptText: session.activePromptText,
    isFollowUp,
    followUpType,
    followUpSource: isFollowUp ? (session.followUpSource || "bank-fallback") : null,
    activeTimerLabel: isFollowUp ? followUpType : questionDifficulty,
    activeTimeAllowedSeconds,
    practiceMode: Boolean(session.practiceMode),
    questionStartedAt: session.questionStartedAt
  };
}

/* =========================================================
   PUBLIC CONFIG (SAFE CLIENT SETTINGS ONLY)
   ========================================================= */
app.get("/api/health", (_req, res) => {
  const fb = getFirebaseStatus();
  res.json({
    ok: true,
    firestoreEnabled: fb.firestoreEnabled,
    googleAuthEnabled: fb.googleAuthEnabled,
    uptimeSec: Math.round(process.uptime())
  });
});

app.get("/api/config", (_req, res) => {
  const status = getFirebaseStatus();
  const groqConfigured = Boolean((process.env.GROQ_API_KEY || "").trim());
  const sttProvider = isElevenLabsEnabled()
    ? "elevenlabs"
    : groqConfigured
      ? "groq"
      : (process.env.GEMINI_API_KEY || "").trim()
        ? "gemini"
        : "browser";
  res.json({
    googleAuthEnabled: status.googleAuthEnabled,
    firestoreEnabled: status.firestoreEnabled,
    allowDemoSignIn: !status.googleAuthEnabled || process.env.ALLOW_DEMO_SIGNIN === "true",
    sttProvider,
    ttsProvider: isElevenLabsEnabled() ? "elevenlabs" : "browser",
    firebase: status.publicConfig
  });
});

/* =========================================================
   AUTH ROUTES (GOOGLE SIGN-IN + LOCAL DEV FALLBACK)
   ========================================================= */
app.get("/api/auth/me", (req, res) => {
  res.json({
    user: req.user ? { ...req.user, isAdmin: isUserAdmin(req.user) } : null,
    storage: isFirestoreEnabled() ? "firestore" : "local"
  });
});

app.post("/api/auth/google", authLimiter, async (req, res) => {
  if (!isGoogleAuthEnabled()) {
    return res.status(503).json({
      error: "Google Sign-In is not configured yet. Add Firebase env variables to .env and restart the server."
    });
  }

  const idToken = String(req.body?.idToken || "").trim();
  if (!idToken) {
    return res.status(400).json({ error: "Missing Google/Firebase ID token." });
  }

  let verified;
  try {
    verified = await verifyFirebaseIdToken(idToken);
  } catch (err) {
    console.error("Google ID token verification failed:", err.code || "", err.message);
    return res.status(401).json({ error: `Invalid or expired Google sign-in token (${err.code || err.message}).` });
  }

  try {
    const student = await upsertStudent(verified);
    const sessionToken = signToken({
      id: student.id,
      uid: student.uid,
      email: student.email,
      name: student.name,
      photoURL: student.photoURL,
      provider: student.provider,
      admin: verified.admin === true
    });
    setSessionCookie(res, sessionToken);
    return res.json({
      token: sessionToken,
      user: { ...student, isAdmin: isUserAdmin({ ...student, admin: verified.admin === true }) },
      storage: isFirestoreEnabled() ? "firestore" : "local"
    });
  } catch (err) {
    console.error("Firestore student profile save failed:", err.code || "", err.message);
    const isMissingDb = err.code === 5 || /NOT_FOUND/i.test(String(err.message || ""));
    return res.status(503).json({
      error: isMissingDb
        ? "Google Sign-In succeeded, but Firestore database '(default)' has not been created yet in Firebase Console (project interprep-c9ccf)."
        : `Google Sign-In succeeded, but saving to Firestore failed: ${err.message}`
    });
  }
});

app.post("/api/auth/signin", authLimiter, async (req, res) => {
  if (isGoogleAuthEnabled() && process.env.ALLOW_DEMO_SIGNIN !== "true") {
    return res.status(403).json({
      error: "Demo sign-in is disabled. Please use Continue with Google."
    });
  }

  const name = String(req.body?.name || "").trim() || "Student";
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!email) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }

  try {
    const db = getDb();
    let existing = db.users.find(u => u.email === email);
    const uid = existing?.id || `usr-${crypto.createHash("sha256").update(email).digest("hex").slice(0, 12)}`;
    const user = await upsertStudent({
      id: uid,
      uid,
      name,
      email,
      photoURL: existing?.photoURL || null,
      provider: "local"
    });

    const token = signToken({
      id: user.id,
      uid: user.uid,
      email: user.email,
      name: user.name,
      provider: user.provider
    });
    setSessionCookie(res, token);
    res.json({
      token,
      user,
      storage: isFirestoreEnabled() ? "firestore" : "local"
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/auth/signout", (_req, res) => {
  res.setHeader("Set-Cookie", "ib_token=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0");
  res.json({ ok: true });
});

app.post("/api/tts", ttsLimiter, async (req, res) => {
  const text = String(req.body?.text || "").trim();
  const persona = String(req.body?.persona || "banker").trim();
  if (!text) {
    return res.status(400).json({ error: "Text is required." });
  }
  try {
    const { audio, cached } = await synthesizeWithElevenLabs(text, persona);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("X-TTS-Cache", cached ? "HIT" : "MISS");
    return res.send(audio);
  } catch (err) {
    console.warn("ElevenLabs TTS failed:", err.message);
    return res.status(err.status || 502).json({ error: err.message });
  }
});

app.post("/api/transcribe", sttLimiter, async (req, res) => {
  const audioBase64 = String(req.body?.audioBase64 || "").trim();
  const mimeType = String(req.body?.mimeType || "audio/webm").trim();
  if (!audioBase64) {
    return res.status(400).json({ error: "No audio data received." });
  }
  try {
    const result = await transcribeAudio(audioBase64, mimeType);
    return res.json(result);
  } catch (err) {
    console.error("Audio transcription failed:", err.message);
    return res.status(502).json({ error: `Transcription failed: ${err.message}` });
  }
});

/* =========================================================
   TRACKS & RUBRIC METADATA
   ========================================================= */
app.get("/api/tracks", async (_req, res) => {
  try {
    const tracks = await getTracksCatalog();
    res.json({
      tracks,
      rubricWeights: RUBRIC_WEIGHTS
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* =========================================================
   INTERVIEW BOSS SESSION ROUTES (AUTHORITATIVE STATE)
   ========================================================= */
app.post("/api/sessions", async (req, res) => {
  const {
    subTrack = "Investment Banking",
    roundMode = "Full",
    difficulty = "Standard",
    rematchQuestionId = null,
    practiceMode = false
  } = req.body || {};

  let allQuestions = [];
  try {
    allQuestions = await getQuestionsCatalog();
  } catch (err) {
    console.error("Firestore questions lookup failed:", err.message);
    return res.status(503).json({ error: "Question bank unavailable right now." });
  }

  let attemptedIds = new Set();
  if (req.user) {
    try {
      const priorAttempts = await getAttempts(req.user.id);
      priorAttempts.forEach(a => {
        const qid = a.questionObj?.id || a.questionId;
        if (qid) attemptedIds.add(qid);
      });
    } catch (err) {
      console.warn("Could not load prior attempts for question selection:", err.message);
    }
  }

  const pickRandom = list => list[Math.floor(Math.random() * list.length)];
  const mapSessionDiff = d => (d === "Tough" ? "Hard" : d === "Stress" ? "Hard" : "Medium");
  // Only canonical seeded questions or admin-approved AI questions may be shown to students.
  const isApprovedForStudents = q => !q.aiGenerated || q.status === "approved";

  async function pickOrReuseApprovedForRound(roundName) {
    const approvedMatches = allQuestions.filter(
      q => q.subTrack === subTrack && q.round === roundName && isApprovedForStudents(q)
    );
    const unattempted = approvedMatches.filter(q => !attemptedIds.has(q.id));
    if (unattempted.length > 0) {
      return pickRandom(unattempted);
    }

    // No unattempted approved question left: queue a new AI-generated draft for Admin review
    // (verified by a second independent Gemini call) and reuse an older approved question now.
    const allForRound = allQuestions.filter(q => q.subTrack === subTrack && q.round === roundName);
    try {
      const draft = await generateInterviewQuestionWithGemini({
        subTrack,
        round: roundName,
        difficulty: mapSessionDiff(difficulty),
        existingQuestions: allForRound
      });
      const verification = await verifyGeneratedQuestionWithGemini(draft);
      const saved = await saveGeneratedQuestion(draft, req.user?.id || null, verification);
      allQuestions.push(saved);
      console.log(`AI question ${saved.id} saved as "${saved.status}" (independent check: ${verification.summary})`);
    } catch (err) {
      console.warn(`AI draft/verification skipped for ${subTrack}/${roundName}:`, err.message);
    }

    return approvedMatches.length ? pickRandom(approvedMatches) : null;
  }

  let queue = [];
  if (rematchQuestionId) {
    const rq = allQuestions.find(q => q.id === rematchQuestionId && isApprovedForStudents(q));
    if (!rq) return res.status(404).json({ error: "Rematch question not found." });
    queue = [rq];
  } else if (roundMode === "Full") {
    for (const r of ["HR", "Technical", "Case"]) {
      const picked = await pickOrReuseApprovedForRound(r);
      if (picked) queue.push(picked);
    }
  } else {
    const approvedMatches = allQuestions.filter(
      q => q.subTrack === subTrack && q.round === roundMode && isApprovedForStudents(q)
    );
    const shuffle = arr => [...arr].sort(() => Math.random() - 0.5);
    const unattempted = shuffle(approvedMatches.filter(q => !attemptedIds.has(q.id)));
    if (unattempted.length > 0) {
      queue = [...unattempted, ...shuffle(approvedMatches.filter(q => attemptedIds.has(q.id)))];
    } else {
      await pickOrReuseApprovedForRound(roundMode);
      queue = shuffle(approvedMatches);
    }
  }

  if (!queue.length) {
    return res.status(400).json({ error: "No questions available for the selected track and round." });
  }

  const sessionOwner = req.ownerKey || `guest:${crypto.randomUUID().slice(0, 8)}`;
  const session = {
    id: `sess-${crypto.randomUUID().slice(0, 10)}`,
    ownerKey: sessionOwner,
    isGuestSession: !req.ownerKey,
    subTrack: queue[0].subTrack,
    difficulty,
    queue,
    index: 0,
    followUpCount: 0,
    bestScore: -1,
    bestResult: null,
    activePromptText: queue[0].question,
    isFollowUp: false,
    followUpType: null,
    followUpSource: null,
    questionCompleted: false,
    practiceMode: Boolean(practiceMode),
    activeTimeAllowedSeconds: getMainQuestionSeconds(queue[0]),
    conversation: [{ role: "interviewer", text: queue[0].question }],
    questionStartedAt: Date.now(),
    createdAt: new Date().toISOString()
  };

  try {
    await saveSession(session);
    res.status(201).json({ session: serializeSession(session) });
  } catch (err) {
    console.error("Failed to save new session:", err.message);
    res.status(500).json({ error: "Could not start session right now. Please try again." });
  }
});

app.post("/api/sessions/:id/timer-start", async (req, res) => {
  try {
    const session = await getSessionById(req.params.id);
    const canAccess = session && (session.ownerKey === req.ownerKey || (session.isGuestSession && !req.ownerKey));
    if (!canAccess) {
      return res.status(404).json({ error: "Active battle session not found." });
    }
    if (!session.timerStartedAt) {
      session.timerStartedAt = Date.now();
      await saveSession(session);
    }
    return res.json({
      timerStartedAt: session.timerStartedAt,
      activeTimeAllowedSeconds: session.activeTimeAllowedSeconds
    });
  } catch (err) {
    console.error("Failed to start session timer:", err.message);
    return res.status(500).json({ error: "Could not start timer." });
  }
});

app.post("/api/sessions/:id/answer", answerLimiter, async (req, res) => {
  try {
    const session = await getSessionById(req.params.id);
    const canAccess = session && (session.ownerKey === req.ownerKey || (session.isGuestSession && !req.ownerKey));
    if (!canAccess) {
      return res.status(404).json({ error: "Active battle session not found." });
    }
    if (session.questionCompleted) {
      return res.status(409).json({ error: "This question is already completed. Advance to the next boss." });
    }

    const rawAnswer = String(req.body?.answerText || "").trim();
    const timedOut = Boolean(req.body?.timedOut);
    const tabSwitched = Boolean(req.body?.tabSwitched);
    const endInterview = Boolean(req.body?.endInterview);
    const answerText = rawAnswer || (
      endInterview
        ? "[Interview ended — candidate exited fullscreen before answering.]"
        : tabSwitched
          ? "[No answer provided before switching tabs.]"
          : timedOut
            ? "[No answer provided before time expired.]"
            : ""
    );
    if (!answerText) {
      return res.status(400).json({ error: "Answer text cannot be empty." });
    }
    if (answerText.length > MAX_ANSWER_CHARS) {
      return res.status(400).json({
        error: `Answer is too long (${answerText.length} chars). Maximum allowed is ${MAX_ANSWER_CHARS} characters.`
      });
    }

    // Daily submission limit (30 submissions / day per signed-in student).
    if (req.user) {
      const quota = await checkAndIncrementDailySubmission(req.user.id, MAX_DAILY_SUBMISSIONS);
      if (!quota.allowed) {
        return res.status(429).json({
          error: `Daily submission limit reached (${MAX_DAILY_SUBMISSIONS}/day). Please come back tomorrow.`
        });
      }
    }

    // Server checks elapsed time with a short grace window.
    const startedAt = Number(session.timerStartedAt || session.questionStartedAt || Date.now());
    const allowedSec = Number(session.activeTimeAllowedSeconds) || 120;
    const timeTakenSeconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    const submittedLate = timeTakenSeconds > allowedSec + TIMER_GRACE_SECONDS;

    const currentQ = session.queue[session.index];
    if (!Array.isArray(session.conversation) || !session.conversation.length) {
      session.conversation = [{ role: "interviewer", text: currentQ.question }];
    }
    const conversationForMarking = [
      ...session.conversation,
      { role: "student", text: answerText }
    ];

    let evalResult;
    try {
      evalResult = await evaluateAnswerAgainstRubric(currentQ, answerText, {
        conversation: conversationForMarking,
        followUpCount: session.followUpCount
      });
    } catch (err) {
      if (err instanceof GeminiUnavailableError || err?.retryable) {
        return res.status(503).json({
          error: err.message,
          retryable: true
        });
      }
      throw err;
    }

    // Persist the student's turn in session history before deciding next step.
    session.conversation = conversationForMarking;
    const rawIntegrity = req.body?.integrity || {};
    const integrity = {
      timedOut,
      tabSwitched,
      pasteAttempts: Math.max(0, Math.min(999, Math.round(Number(rawIntegrity.pasteAttempts) || 0))),
      focusLossCount: Math.max(0, Math.min(999, Math.round(Number(rawIntegrity.focusLossCount) || 0))),
      fullscreenExited: Boolean(rawIntegrity.fullscreenExited || endInterview),
      interviewEndedEarly: endInterview,
      practiceMode: Boolean(session.practiceMode),
      voiceOnly: true
    };
    evalResult.timeTakenSeconds = timeTakenSeconds;
    evalResult.submittedLate = submittedLate;
    evalResult.timedOut = timedOut;
    evalResult.tabSwitched = tabSwitched;
    evalResult.integrity = integrity;

    if (evalResult.total > session.bestScore) {
      session.bestScore = evalResult.total;
      session.bestResult = {
        ...evalResult,
        conversation: [...session.conversation]
      };
    }

    // Game Rules: 70+ defeats the boss; otherwise up to 2 follow-ups before rematch. Best total counts.
    if (session.bestScore >= 70) {
      const finalRes = {
        id: `att-${crypto.randomUUID().slice(0, 8)}`,
        ...session.bestResult,
        bestScore: session.bestScore,
        defeated: true,
        conversation: [...session.conversation]
      };
      let saved = false;
      if (req.user) {
        await recordAttemptOutcome(req.user.id, finalRes, currentQ, true);
        saved = true;
      }
      session.questionCompleted = true;
      if (endInterview) {
        session.index = session.queue.length - 1;
        session.interviewEnded = true;
      }
      await saveSession(session);
      return res.json({
        outcome: "completed",
        defeated: true,
        interviewEndedEarly: endInterview,
        saved,
        storage: isFirestoreEnabled() ? "firestore" : "local",
        lastScore: evalResult.total,
        bestScore: session.bestScore,
        feedback: finalRes,
        session: serializeSession(session)
      });
    }

    if (session.followUpCount < 2 && !endInterview) {
      const usedFallback = evalResult.followUpSource === "bank-fallback" || !evalResult.followUp;
      const followUpPrompt = evalResult.followUp || currentQ.followUps[session.followUpCount] || "Push deeper on your reasoning—try again.";
      const followUpSource = usedFallback ? "bank-fallback" : evalResult.followUpSource;
      // Server alone converts type -> seconds. Missing/invalid type or stored backup -> Explain.
      const followUpType = usedFallback ? "Explain" : normalizeFollowUpType(evalResult.followUpType);
      const timeAllowedSeconds = getFollowUpSeconds(followUpType, currentQ.round);

      session.followUpCount += 1;
      session.isFollowUp = true;
      session.followUpType = followUpType;
      session.followUpSource = followUpSource;
      session.activeTimeAllowedSeconds = timeAllowedSeconds;
      session.conversation.push({
        role: "interviewer",
        text: followUpPrompt,
        source: followUpSource,
        followUpType,
        timeAllowedSeconds
      });
      session.activePromptText = followUpPrompt;
      session.timerStartedAt = null;
      session.questionStartedAt = Date.now();
      await saveSession(session);
      return res.json({
        outcome: "followup",
        defeated: false,
        lastScore: evalResult.total,
        bestScore: session.bestScore,
        followUp: followUpPrompt,
        followUpType,
        timeAllowedSeconds,
        followUpSource,
        evaluator: evalResult.evaluator,
        session: serializeSession(session)
      });
    }

    const finalRes = {
      id: `att-${crypto.randomUUID().slice(0, 8)}`,
      ...session.bestResult,
      bestScore: session.bestScore,
      defeated: false,
      conversation: [...session.conversation]
    };
    let saved = false;
    if (req.user) {
      await recordAttemptOutcome(req.user.id, finalRes, currentQ, false);
      saved = true;
    }

    session.questionCompleted = true;
    if (endInterview) {
      // End the ENTIRE interview immediately — no remaining bosses or next button.
      session.index = session.queue.length - 1;
      session.interviewEnded = true;
    }
    await saveSession(session);
    return res.json({
      outcome: "completed",
      defeated: false,
      interviewEndedEarly: endInterview,
      saved,
      storage: isFirestoreEnabled() ? "firestore" : "local",
      lastScore: evalResult.total,
      bestScore: session.bestScore,
      feedback: finalRes,
      session: serializeSession(session)
    });
  } catch (err) {
    console.error("Answer submission failed:", err.message);
    return res.status(500).json({ error: "Could not process your answer right now. Please retry.", retryable: true });
  }
});

app.post("/api/sessions/:id/next", async (req, res) => {
  try {
    const session = await getSessionById(req.params.id);
    const canAccess = session && (session.ownerKey === req.ownerKey || (session.isGuestSession && !req.ownerKey));
    if (!canAccess) {
      return res.status(404).json({ error: "Battle session not found." });
    }
    if (session.index + 1 >= session.queue.length) {
      return res.status(400).json({ error: "No remaining bosses in this session." });
    }

    session.index += 1;
    session.followUpCount = 0;
    session.bestScore = -1;
    session.bestResult = null;
    session.activePromptText = session.queue[session.index].question;
    session.isFollowUp = false;
    session.followUpType = null;
    session.followUpSource = null;
    session.questionCompleted = false;
    session.activeTimeAllowedSeconds = getMainQuestionSeconds(session.queue[session.index]);
    session.timerStartedAt = null;
    session.conversation = [{ role: "interviewer", text: session.queue[session.index].question }];
    session.questionStartedAt = Date.now();
    await saveSession(session);
    res.json({ session: serializeSession(session) });
  } catch (err) {
    console.error("Failed to advance to next boss:", err.message);
    res.status(500).json({ error: "Could not advance to the next boss." });
  }
});

app.delete("/api/sessions/:id", async (req, res) => {
  try {
    const session = await getSessionById(req.params.id);
    const canAccess = session && (session.ownerKey === req.ownerKey || (session.isGuestSession && !req.ownerKey));
    if (canAccess) {
      await deleteSessionById(req.params.id);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("Failed to delete session:", err.message);
    res.status(500).json({ error: "Could not close session." });
  }
});

/* =========================================================
   PRIVATE PER-STUDENT PERFORMANCE REPORT (FIRESTORE SCOPED)
   ========================================================= */
app.get("/api/report", requireStudent, async (req, res) => {
  try {
    const [report, savedReports] = await Promise.all([
      buildAndSaveReport(req.user.id, { saveSnapshot: false }),
      getSavedReportHistory(req.user.id)
    ]);
    res.json({
      ...report,
      savedReports,
      owner: {
        name: req.user.name,
        email: req.user.email,
        photoURL: req.user.photoURL || null
      }
    });
  } catch (err) {
    console.error("Failed to load student report:", err.message);
    res.status(500).json({ error: "Failed to load your report from storage." });
  }
});

app.post("/api/reports", requireStudent, reportLimiter, async (req, res) => {
  const { questionId, reason } = req.body || {};
  if (!questionId) return res.status(400).json({ error: "questionId is required." });

  try {
    const report = await createQuestionReport(req.user.id, questionId, reason);
    res.status(201).json({ report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* =========================================================
   ADMIN REVIEW CONSOLE ROUTES (PROTECTED — ADMIN ONLY)
   ========================================================= */
app.get("/api/admin/overview", requireAdmin, async (_req, res) => {
  try {
    const [questions, reports] = await Promise.all([
      getQuestionsCatalog(),
      getQuestionReports()
    ]);
    res.json({
      questions,
      reports
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/admin/questions/:id", requireAdmin, async (req, res) => {
  try {
    const updated = await updateQuestion(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: "Question not found." });
    res.json({ question: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/admin/reports/:id", requireAdmin, async (req, res) => {
  try {
    const report = await resolveQuestionReport(req.params.id);
    if (!report) return res.status(404).json({ error: "Report not found." });
    res.json({ report });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* =========================================================
   STATIC FRONTEND HOSTING
   ========================================================= */
const publicDir = path.join(__dirname, "..", "public");
app.use(express.static(publicDir));
app.get("*", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

if (require.main === module) {
  app.listen(PORT, () => {
    const fb = getFirebaseStatus();
    console.log(`Interview Boss Fights full-stack server running at http://localhost:${PORT}`);
    console.log(`Storage: ${fb.firestoreEnabled ? "Firestore (per-student isolation)" : "Local JSON fallback"} | Google Sign-In: ${fb.googleAuthEnabled ? "enabled" : "not configured yet"}`);
  });
}

module.exports = app;
