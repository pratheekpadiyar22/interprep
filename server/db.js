const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "db.json");
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

const TRACKS_DEFAULT = [
  {
    name: "Finance",
    subs: [
      { name: "Investment Banking", open: true },
      { name: "Valuation Analyst", open: false },
      { name: "FP&A", open: true },
      { name: "Equity Research", open: false }
    ]
  },
  {
    name: "Audit and Tax",
    subs: [
      { name: "Statutory Audit", open: true },
      { name: "Internal Audit and Risk", open: false },
      { name: "Taxation", open: false }
    ]
  },
  {
    name: "Banking",
    subs: [
      { name: "Credit Analyst", open: true },
      { name: "Retail and Corporate Banking", open: false }
    ]
  },
  {
    name: "Analytics",
    subs: [
      { name: "Financial Data Analyst", open: true },
      { name: "Risk Analytics", open: false }
    ]
  }
];

/* Exact difficulty mapping for all 35 questions from the Dec 2026 PDF. */
const QUESTION_DIFFICULTY = {
  // Easy (10)
  IB1: "Easy", FP2: "Easy", FP5: "Easy", AU2: "Easy", AU4: "Easy",
  CR1: "Easy", CR4: "Easy", DA1: "Easy", DA3: "Easy", DA4: "Easy",
  // Medium (17)
  IB2: "Medium", IB3: "Medium", IB4: "Medium", IB7: "Medium",
  FP1: "Medium", FP3: "Medium", FP4: "Medium",
  AU1: "Medium", AU3: "Medium", AU5: "Medium", AU7: "Medium",
  CR2: "Medium", CR3: "Medium", CR5: "Medium",
  DA2: "Medium", DA5: "Medium", DA7: "Medium",
  // Hard (8)
  IB5: "Hard", IB6: "Hard", FP6: "Hard", FP7: "Hard",
  AU6: "Hard", CR6: "Hard", CR7: "Hard", DA6: "Hard"
};

const MAIN_TIMER_SECONDS = {
  HR: { Easy: 90, Medium: 120, Hard: 150 },
  Technical: { Easy: 90, Medium: 150, Hard: 210 },
  Case: { Easy: 180, Medium: 240, Hard: 300 }
};

const FOLLOW_UP_BASE_SECONDS = {
  Clarify: 45,
  Explain: 75,
  Calculate: 120
};

const CASE_FOLLOW_UP_BONUS_SECONDS = 30;

function getQuestionDifficulty(questionObj) {
  if (!questionObj) return "Medium";
  const mapped = QUESTION_DIFFICULTY[questionObj.id];
  if (mapped) return mapped;
  if (["Easy", "Medium", "Hard"].includes(questionObj.difficulty)) {
    return questionObj.difficulty;
  }
  return "Medium";
}

function getMainQuestionSeconds(questionObj) {
  const round = questionObj?.round || "Technical";
  const diff = getQuestionDifficulty(questionObj);
  const byRound = MAIN_TIMER_SECONDS[round] || MAIN_TIMER_SECONDS.Technical;
  return byRound[diff] || byRound.Medium;
}

function normalizeFollowUpType(rawType) {
  const clean = String(rawType || "").trim().toLowerCase();
  if (clean === "clarify") return "Clarify";
  if (clean === "explain") return "Explain";
  if (clean === "calculate") return "Calculate";
  return "Explain";
}

function getFollowUpSeconds(followUpType, round) {
  const normalized = normalizeFollowUpType(followUpType);
  const base = FOLLOW_UP_BASE_SECONDS[normalized] || FOLLOW_UP_BASE_SECONDS.Explain;
  return round === "Case" ? base + CASE_FOLLOW_UP_BONUS_SECONDS : base;
}

/* Local cache/fallback only (canonical 35 questions live in Firestore `questions` via server/seed.js). */
function createEmptyDb() {
  return {
    tracks: TRACKS_DEFAULT,
    questions: [],
    packages: [],
    reports: [],
    users: [],
    sessions: {},
    attempts: [],
    rematches: [],
    studentReports: {}
  };
}

function ensureDb() {
  if (IS_SERVERLESS) {
    // Vercel / serverless filesystem is read-only; Firestore is used in production.
    return createEmptyDb();
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial = createEmptyDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), "utf8");
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    return {
      tracks: TRACKS_DEFAULT,
      questions: parsed.questions || [],
      packages: parsed.packages || [],
      reports: parsed.reports || [],
      users: parsed.users || [],
      sessions: parsed.sessions || {},
      attempts: parsed.attempts || [],
      rematches: parsed.rematches || [],
      studentReports: parsed.studentReports || {}
    };
  } catch (_err) {
    const fallback = createEmptyDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(fallback, null, 2), "utf8");
    return fallback;
  }
}

let dbCache = ensureDb();

function persist() {
  if (IS_SERVERLESS) return;
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(dbCache, null, 2), "utf8");
  fs.renameSync(tmpPath, DB_PATH);
}

function getDb() {
  return dbCache;
}

module.exports = {
  getDb,
  persist,
  TRACKS_DEFAULT,
  QUESTION_DIFFICULTY,
  MAIN_TIMER_SECONDS,
  FOLLOW_UP_BASE_SECONDS,
  CASE_FOLLOW_UP_BONUS_SECONDS,
  getQuestionDifficulty,
  getMainQuestionSeconds,
  normalizeFollowUpType,
  getFollowUpSeconds
};
