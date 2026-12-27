const {
  getDb,
  persist,
  TRACKS_DEFAULT,
  getQuestionDifficulty,
  getMainQuestionSeconds
} = require("./db");
const { isFirestoreEnabled, getFirestore } = require("./firebase");

const REPORT_CRITERIA = [
  "Accuracy",
  "Structure",
  "Relevance and examples",
  "Reasoning",
  "Communication"
];

function assertOwnerKey(ownerKey) {
  const clean = String(ownerKey || "").trim();
  if (!clean) throw new Error("Missing student owner key.");
  return clean;
}

function computeReportSummary(attempts, rematches) {
  const totalAttempts = attempts.length;
  const passedCount = attempts.filter(a => a.defeated).length;
  const passRate = totalAttempts ? Math.round((passedCount / totalAttempts) * 100) : 0;

  const skillAverages = REPORT_CRITERIA.map(name => ({
    name,
    pct: totalAttempts
      ? Math.round(
          (attempts.reduce((acc, a) => acc + (a.ratings?.[name] || 0), 0) / (totalAttempts * 4)) * 100
        )
      : 0
  }));

  const weakestArea = totalAttempts
    ? [...skillAverages].sort((a, b) => a.pct - b.pct)[0].name
    : "—";

  return {
    totalAttempts,
    passRate,
    weakestArea,
    skillAverages,
    rematches,
    attempts
  };
}

/* ================= USERS (top-level `users/{uid}`) ================= */
async function upsertStudent(user) {
  if (!user || !user.id) return null;
  const profile = {
    id: user.id,
    uid: user.id,
    name: user.name || "Student",
    email: String(user.email || "").toLowerCase(),
    photoURL: user.photoURL || null,
    provider: user.provider || "google.com",
    updatedAt: new Date().toISOString()
  };

  if (isFirestoreEnabled()) {
    await getFirestore().collection("users").doc(user.id).set(profile, { merge: true });
    return profile;
  }

  const db = getDb();
  const existing = db.users.find(u => u.id === user.id || (profile.email && u.email === profile.email));
  if (existing) Object.assign(existing, profile);
  else db.users.push({ ...profile, createdAt: profile.updatedAt });
  persist();
  return profile;
}

async function getStudentById(uid) {
  if (!uid) return null;
  if (isFirestoreEnabled()) {
    const snap = await getFirestore().collection("users").doc(uid).get();
    return snap.exists ? snap.data() : null;
  }
  return getDb().users.find(u => u.id === uid) || null;
}

/* ================= SESSIONS (top-level `sessions/{sessionId}`) ================= */
async function saveSession(session) {
  if (!session || !session.id) return null;
  if (isFirestoreEnabled()) {
    await getFirestore().collection("sessions").doc(session.id).set(session);
    return session;
  }
  const db = getDb();
  db.sessions[session.id] = session;
  persist();
  return session;
}

async function getSessionById(sessionId) {
  if (!sessionId) return null;
  if (isFirestoreEnabled()) {
    const snap = await getFirestore().collection("sessions").doc(sessionId).get();
    return snap.exists ? snap.data() : null;
  }
  return getDb().sessions[sessionId] || null;
}

async function deleteSessionById(sessionId) {
  if (!sessionId) return;
  if (isFirestoreEnabled()) {
    await getFirestore().collection("sessions").doc(sessionId).delete();
    return;
  }
  const db = getDb();
  delete db.sessions[sessionId];
  persist();
}

/* ================= ATTEMPTS & REMATCHES (top-level, strictly scoped by `ownerKey`) ================= */
async function getAttempts(ownerKey) {
  const uid = assertOwnerKey(ownerKey);
  if (isFirestoreEnabled()) {
    const snap = await getFirestore()
      .collection("attempts")
      .where("ownerKey", "==", uid)
      .get();
    return snap.docs
      .map(d => d.data())
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
      .slice(0, 200);
  }
  return getDb().attempts.filter(a => a.ownerKey === uid);
}

function formatDueLabel(rematch) {
  const dueAtMs = Number(rematch?.dueAtMs);
  if (!Number.isFinite(dueAtMs)) return rematch?.dueIn || "In 2 days";
  const remainingMs = dueAtMs - Date.now();
  if (remainingMs <= 0) return "Due now";
  const hours = Math.ceil(remainingMs / (60 * 60 * 1000));
  if (hours <= 24) return hours === 1 ? "In 1 hour" : `In ${hours} hours`;
  const days = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
  return days === 1 ? "In 1 day" : `In ${days} days`;
}

async function getRematches(ownerKey) {
  const uid = assertOwnerKey(ownerKey);
  let rows = [];
  if (isFirestoreEnabled()) {
    const snap = await getFirestore()
      .collection("rematches")
      .where("ownerKey", "==", uid)
      .get();
    rows = snap.docs
      .map(d => d.data())
      .sort((a, b) => (a.dueAtMs || 0) - (b.dueAtMs || 0));
  } else {
    rows = getDb().rematches.filter(r => r.ownerKey === uid);
  }
  return rows.map(r => ({
    ...r,
    dueIn: formatDueLabel(r),
    isDue: Number.isFinite(Number(r?.dueAtMs)) ? Date.now() >= Number(r.dueAtMs) : false
  }));
}

function rematchDocId(uid, questionId) {
  return `${uid}__${questionId}`;
}

async function recordAttemptOutcome(ownerKey, attempt, currentQ, defeated) {
  const uid = assertOwnerKey(ownerKey);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dueAtMs = nowMs + 2 * 24 * 60 * 60 * 1000;

  const storedAttempt = {
    ...attempt,
    ownerKey: uid,
    createdAtMs: nowMs,
    createdAt: nowIso
  };

  const rematchPayload = {
    ownerKey: uid,
    id: currentQ.id,
    subTrack: currentQ.subTrack,
    round: currentQ.round,
    question: currentQ.question,
    dueIn: "In 2 days",
    dueAtMs,
    dueAt: new Date(dueAtMs).toISOString(),
    lastScore: storedAttempt.bestScore,
    updatedAtMs: nowMs,
    updatedAt: nowIso
  };

  if (isFirestoreEnabled()) {
    const fsDb = getFirestore();
    const batch = fsDb.batch();
    batch.set(fsDb.collection("attempts").doc(storedAttempt.id), storedAttempt);
    const rRef = fsDb.collection("rematches").doc(rematchDocId(uid, currentQ.id));
    if (defeated) batch.delete(rRef);
    else batch.set(rRef, rematchPayload, { merge: true });
    await batch.commit();
  } else {
    const db = getDb();
    db.attempts.unshift(storedAttempt);
    if (defeated) {
      db.rematches = db.rematches.filter(r => !(r.ownerKey === uid && r.id === currentQ.id));
    } else {
      const idx = db.rematches.findIndex(r => r.ownerKey === uid && r.id === currentQ.id);
      if (idx >= 0) db.rematches[idx] = { ...db.rematches[idx], ...rematchPayload };
      else db.rematches.push(rematchPayload);
    }
    persist();
  }

  await buildAndSaveReport(uid, { saveSnapshot: false });
  return storedAttempt;
}

async function buildAndSaveReport(ownerKey, { saveSnapshot = false } = {}) {
  const uid = assertOwnerKey(ownerKey);
  const [attempts, rematches] = await Promise.all([getAttempts(uid), getRematches(uid)]);
  const summary = computeReportSummary(attempts, rematches);
  const nowIso = new Date().toISOString();
  const storage = isFirestoreEnabled() ? "firestore" : "local";

  if (saveSnapshot && isFirestoreEnabled()) {
    await getFirestore().collection("users").doc(uid).set({
      lastReport: {
        totalAttempts: summary.totalAttempts,
        passRate: summary.passRate,
        weakestArea: summary.weakestArea,
        updatedAt: nowIso
      }
    }, { merge: true });
  }

  return { ...summary, storage, updatedAt: nowIso };
}

async function getSavedReportHistory(_ownerKey) {
  return [];
}

/* ================= REPORTS (top-level `reports/{reportId}`, flagged question reports) ================= */
async function createQuestionReport(ownerKey, questionId, reason) {
  const report = {
    id: `rep-${Date.now()}`,
    ownerKey: assertOwnerKey(ownerKey),
    questionId,
    reason: String(reason || "Flagged by candidate."),
    status: "Open",
    createdAt: new Date().toISOString()
  };

  if (isFirestoreEnabled()) {
    await getFirestore().collection("reports").doc(report.id).set(report);
    return report;
  }

  const db = getDb();
  db.reports.unshift(report);
  persist();
  return report;
}

async function getQuestionReports() {
  if (isFirestoreEnabled()) {
    const snap = await getFirestore().collection("reports").get();
    return snap.docs
      .map(d => d.data())
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  }
  return getDb().reports;
}

async function resolveQuestionReport(id) {
  if (isFirestoreEnabled()) {
    const ref = getFirestore().collection("reports").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update({ status: "Resolved", resolvedAt: new Date().toISOString() });
    return { ...snap.data(), status: "Resolved" };
  }
  const db = getDb();
  const report = db.reports.find(r => r.id === id);
  if (!report) return null;
  report.status = "Resolved";
  persist();
  return report;
}

/* ================= TRACKS & QUESTIONS (top-level `tracks` & `questions`) ================= */
async function getTracksCatalog() {
  if (isFirestoreEnabled()) {
    const snap = await getFirestore().collection("tracks").get();
    if (!snap.empty) {
      return snap.docs
        .map(d => d.data())
        .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
        .map(({ name, subs }) => ({ name, subs }));
    }
  }
  return TRACKS_DEFAULT;
}

async function getQuestionsCatalog() {
  if (isFirestoreEnabled()) {
    const snap = await getFirestore().collection("questions").get();
    return snap.docs
      .map(d => {
        const data = d.data();
        return { ...data, id: data.id || d.id, difficulty: getQuestionDifficulty(data) };
      })
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  return getDb().questions;
}

async function getPackagesCatalog() {
  if (isFirestoreEnabled()) {
    const snap = await getFirestore().collection("packages").get();
    return snap.docs.map(d => ({ ...d.data(), id: d.data().id || d.id }));
  }
  return getDb().packages;
}

async function updatePackageStatus(id, status) {
  if (!["Approved", "Rejected"].includes(status)) {
    throw new Error("Status must be Approved or Rejected.");
  }
  if (isFirestoreEnabled()) {
    const ref = getFirestore().collection("packages").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update({ status, updatedAt: new Date().toISOString() });
    return { ...snap.data(), id, status };
  }
  return null;
}

async function saveGeneratedQuestion(questionObj, ownerKey = null) {
  const difficulty = getQuestionDifficulty(questionObj);
  const record = {
    ...questionObj,
    difficulty,
    mainTimeSeconds: getMainQuestionSeconds({ ...questionObj, difficulty }),
    aiGenerated: true,
    ...(ownerKey ? { generatedFor: ownerKey } : {}),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  if (isFirestoreEnabled()) {
    await getFirestore().collection("questions").doc(record.id).set(record);
    return record;
  }

  const db = getDb();
  db.questions.push(record);
  persist();
  return record;
}

async function updateQuestion(id, patch) {
  const allowed = {};
  if (typeof patch.question === "string" && patch.question.trim()) allowed.question = patch.question.trim();
  if (["Easy", "Medium", "Hard"].includes(patch.difficulty)) allowed.difficulty = patch.difficulty;
  if (Array.isArray(patch.expectedPoints)) {
    allowed.expectedPoints = patch.expectedPoints.map(x => String(x || "").trim()).filter(Boolean);
  }
  if (typeof patch.coreError === "string") allowed.coreError = patch.coreError.trim();
  if (typeof patch.modelAnswer === "string" && patch.modelAnswer.trim()) allowed.modelAnswer = patch.modelAnswer.trim();
  if (Array.isArray(patch.followUps)) {
    allowed.followUps = patch.followUps.map(x => String(x || "").trim()).filter(Boolean).slice(0, 2);
  }
  allowed.updatedAt = new Date().toISOString();

  if (isFirestoreEnabled()) {
    const ref = getFirestore().collection("questions").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    const merged = { ...snap.data(), ...allowed, id };
    merged.mainTimeSeconds = getMainQuestionSeconds(merged);
    await ref.set(merged, { merge: true });
    return merged;
  }

  const db = getDb();
  const q = db.questions.find(x => x.id === id);
  if (!q) return null;
  Object.assign(q, allowed);
  persist();
  return q;
}

async function checkAndIncrementDailySubmission(uid, maxPerDay = 30) {
  const id = assertOwnerKey(uid);
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)

  if (isFirestoreEnabled()) {
    const fsDb = getFirestore();
    const ref = fsDb.collection("users").doc(id);
    return fsDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data() : {};
      const prev = data.dailySubmissions || { date: today, count: 0 };
      const currentCount = prev.date === today ? Number(prev.count || 0) : 0;
      if (currentCount >= maxPerDay) {
        return { allowed: false, count: currentCount, limit: maxPerDay };
      }
      const nextCount = currentCount + 1;
      tx.set(ref, { dailySubmissions: { date: today, count: nextCount } }, { merge: true });
      return { allowed: true, count: nextCount, limit: maxPerDay };
    });
  }

  const db = getDb();
  let u = db.users.find(x => x.id === id);
  if (!u) { u = { id }; db.users.push(u); }
  const prev = u.dailySubmissions || { date: today, count: 0 };
  const currentCount = prev.date === today ? Number(prev.count || 0) : 0;
  if (currentCount >= maxPerDay) {
    return { allowed: false, count: currentCount, limit: maxPerDay };
  }
  u.dailySubmissions = { date: today, count: currentCount + 1 };
  persist();
  return { allowed: true, count: currentCount + 1, limit: maxPerDay };
}

module.exports = {
  REPORT_CRITERIA,
  computeReportSummary,
  upsertStudent,
  getStudentById,
  saveSession,
  getSessionById,
  deleteSessionById,
  getAttempts,
  getRematches,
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
};
