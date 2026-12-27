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

function loadServiceAccount() {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (rawJson) {
    return JSON.parse(rawJson);
  }

  const keyPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "").trim();
  if (keyPath) {
    const resolved = path.isAbsolute(keyPath) ? keyPath : path.resolve(process.cwd(), keyPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`FIREBASE_SERVICE_ACCOUNT_PATH not found: ${resolved}`);
    }
    return JSON.parse(fs.readFileSync(resolved, "utf8"));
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
    initError = "No Firebase Admin credentials configured (set FIREBASE_SERVICE_ACCOUNT_PATH, FIREBASE_SERVICE_ACCOUNT_JSON, or GOOGLE_APPLICATION_CREDENTIALS).";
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
