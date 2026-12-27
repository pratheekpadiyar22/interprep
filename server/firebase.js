const fs = require("fs");
const path = require("path");

let admin = null;
let appInstance = null;
let firestoreDb = null;
let adminAuth = null;
let initAttempted = false;
let initError = null;

function getPublicFirebaseConfig() {
  const apiKey = (process.env.FIREBASE_API_KEY || "").trim();
  const authDomain = (process.env.FIREBASE_AUTH_DOMAIN || "").trim();
  const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
  const storageBucket = (process.env.FIREBASE_STORAGE_BUCKET || "").trim();
  const messagingSenderId = (process.env.FIREBASE_MESSAGING_SENDER_ID || "").trim();
  const appId = (process.env.FIREBASE_APP_ID || "").trim();

  if (!apiKey || !authDomain || !projectId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain,
    projectId,
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
    appId
  };
}

function parseServiceAccountJson(raw, sourceName) {
  let text = String(raw || "").trim();
  if (!text) return null;

  // Strip accidental "FIREBASE_SERVICE_ACCOUNT=" prefix if pasted from .env.
  if (text.startsWith(`${sourceName}=`)) {
    text = text.slice(sourceName.length + 1).trim();
  }

  // Strip UTF-8 BOM if present.
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1).trim();
  }

  const tryParse = str => {
    try {
      return { ok: true, value: JSON.parse(str), err: null };
    } catch (e) {
      return { ok: false, value: null, err: e?.message || "parse error" };
    }
  };

  let parsed = tryParse(text);

  // Handle outer wrapping quotes (single or double).
  if (!parsed.ok && ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"')))) {
    const unwrapped = text.slice(1, -1).trim();
    parsed = tryParse(unwrapped);
    if (parsed.ok) text = unwrapped;
  }

  // Handle double-encoded JSON string (e.g. "\"{\\\"type\\\":...}\"").
  if (parsed.ok && typeof parsed.value === "string") {
    const inner = tryParse(parsed.value.trim());
    if (inner.ok) parsed = inner;
  }

  // Handle hosting panels that expand "\n" inside private_key into literal newlines.
  if (!parsed.ok) {
    const repaired = text.replace(
      /("private_key"\s*:\s*")([\s\S]*?)(")/,
      (_match, prefix, keyBody, suffix) => `${prefix}${keyBody.replace(/\r\n/g, "\\n").replace(/\r/g, "\\n").replace(/\n/g, "\\n")}${suffix}`
    );
    parsed = tryParse(repaired);
  }

  // Handle base64-encoded JSON if provided.
  if (!parsed.ok && /^[A-Za-z0-9+/=\s]+$/.test(text) && text.length > 100) {
    try {
      const decoded = Buffer.from(text.replace(/\s+/g, ""), "base64").toString("utf8").trim();
      if (decoded.startsWith("{")) {
        parsed = tryParse(decoded);
      }
    } catch (_) {}
  }

  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object") {
    // Safe structural diagnostic only — NEVER log raw JSON, snippets, or secret values!
    const diag = `len=${text.length}, startsBrace=${text.startsWith("{")}, endsBrace=${text.endsWith("}")}`;
    throw new Error(`${sourceName} is not valid JSON (${diag}).`);
  }

  const acct = parsed.value;
  if (typeof acct.private_key === "string") {
    // Normalize double-escaped (\\n) or CRLF line breaks into real PEM newlines.
    acct.private_key = acct.private_key
      .replace(/\\r\\n/g, "\n")
      .replace(/\\n/g, "\n")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n");
  }

  if (!acct.client_email || !acct.private_key) {
    throw new Error(`${sourceName} JSON is missing required fields (client_email / private_key).`);
  }

  return acct;
}

function loadServiceAccount() {
  // 1. Primary (for deployed hosts): full JSON in FIREBASE_SERVICE_ACCOUNT env var.
  const rawEnv = (process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (rawEnv) {
    return parseServiceAccountJson(rawEnv, "FIREBASE_SERVICE_ACCOUNT");
  }

  // 2. Legacy env var alias (kept for backwards compatibility).
  const legacyJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (legacyJson) {
    return parseServiceAccountJson(legacyJson, "FIREBASE_SERVICE_ACCOUNT_JSON");
  }

  // 3. Local development fallback ONLY (never load key files in production).
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  const explicitPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "").trim();
  if (explicitPath) {
    const resolved = path.isAbsolute(explicitPath) ? explicitPath : path.resolve(process.cwd(), explicitPath);
    if (fs.existsSync(resolved)) {
      return parseServiceAccountJson(fs.readFileSync(resolved, "utf8"), "serviceAccountKey.json");
    }
    throw new Error(`Local Firebase key file not found at FIREBASE_SERVICE_ACCOUNT_PATH.`);
  }

  const localCandidates = [
    path.resolve(process.cwd(), "serviceAccountKey.json"),
    path.resolve(__dirname, "..", "serviceAccountKey.json")
  ];
  for (const candidate of localCandidates) {
    if (fs.existsSync(candidate)) {
      return parseServiceAccountJson(fs.readFileSync(candidate, "utf8"), "serviceAccountKey.json");
    }
  }

  return null;
}

function initFirebaseAdmin() {
  if (initAttempted) return Boolean(appInstance);
  initAttempted = true;

  const serviceAccount = (() => {
    try {
      return loadServiceAccount();
    } catch (err) {
      initError = err.message;
      console.warn("Firebase Admin service account error:", err.message);
      return undefined;
    }
  })();

  const hasAdc = Boolean((process.env.GOOGLE_APPLICATION_CREDENTIALS || "").trim());
  const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim() || serviceAccount?.project_id || undefined;

  // Don't fail startup when Firebase credentials aren't configured yet.
  if (serviceAccount === undefined) return false;
  if (!serviceAccount && !hasAdc) {
    initError = "No Firebase Admin credentials configured (set FIREBASE_SERVICE_ACCOUNT env var with the full JSON, or use serviceAccountKey.json locally).";
    return false;
  }

  try {
    const { initializeApp, getApps, getApp, cert, applicationDefault } = require("firebase-admin/app");
    const { getFirestore: getAdminFirestore } = require("firebase-admin/firestore");
    const { getAuth: getAdminAuthInstance } = require("firebase-admin/auth");

    const options = serviceAccount
      ? {
          credential: cert(serviceAccount),
          ...(projectId ? { projectId } : {})
        }
      : {
          credential: applicationDefault(),
          ...(projectId ? { projectId } : {})
        };

    appInstance = getApps().length ? getApp() : initializeApp(options);
    firestoreDb = getAdminFirestore(appInstance);
    adminAuth = getAdminAuthInstance(appInstance);
    // Avoid failing writes on optional undefined fields
    firestoreDb.settings({ ignoreUndefinedProperties: true });
    console.log(`Firebase Admin initialized (project: ${projectId || "default"})`);
    return true;
  } catch (err) {
    initError = err.message;
    console.warn("Firebase Admin unavailable; falling back to local JSON storage:", err.message);
    appInstance = null;
    firestoreDb = null;
    adminAuth = null;
    return false;
  }
}

function isFirestoreEnabled() {
  initFirebaseAdmin();
  return Boolean(firestoreDb);
}

function isGoogleAuthEnabled() {
  initFirebaseAdmin();
  return Boolean(adminAuth && getPublicFirebaseConfig());
}

function getFirestore() {
  initFirebaseAdmin();
  return firestoreDb;
}

function getAdminAuth() {
  initFirebaseAdmin();
  return adminAuth;
}

function getFirebaseStatus() {
  const firestoreEnabled = isFirestoreEnabled();
  const publicConfig = getPublicFirebaseConfig();
  return {
    firestoreEnabled,
    googleAuthEnabled: Boolean(adminAuth && publicConfig),
    publicConfig,
    ...(initError && !firestoreEnabled ? { note: initError } : {})
  };
}

async function verifyFirebaseIdToken(idToken) {
  const auth = getAdminAuth();
  if (!auth) {
    throw new Error("Firebase Admin Auth is not configured on the server.");
  }
  const decoded = await auth.verifyIdToken(idToken, true);
  return {
    id: decoded.uid,
    uid: decoded.uid,
    email: String(decoded.email || "").toLowerCase(),
    name: String(decoded.name || (decoded.email ? decoded.email.split("@")[0] : "Student")),
    photoURL: decoded.picture || null,
    provider: decoded.firebase?.sign_in_provider || "google.com",
    admin: decoded.admin === true
  };
}

module.exports = {
  getPublicFirebaseConfig,
  getFirebaseStatus,
  isFirestoreEnabled,
  isGoogleAuthEnabled,
  getFirestore,
  getAdminAuth,
  verifyFirebaseIdToken
};
