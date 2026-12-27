// Lightweight in-memory sliding-window rate limiter (no external dependency needed).
function createRateLimiter({ name = "api", windowMs = 60000, max = 20 } = {}) {
  const hits = new Map();

  // Periodically prune expired IP/user buckets so memory stays bounded.
  const sweepTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter(ts => ts > cutoff);
      if (fresh.length) hits.set(key, fresh);
      else hits.delete(key);
    }
  }, Math.max(30000, windowMs));
  if (typeof sweepTimer.unref === "function") sweepTimer.unref();

  return function rateLimitMiddleware(req, res, next) {
    const clientIp = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown")
      .split(",")[0]
      .trim();
    const subject = req.user?.id ? `u:${req.user.id}` : `ip:${clientIp}`;
    const key = `${name}:${subject}`;

    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) || []).filter(ts => ts > cutoff);

    res.setHeader("X-RateLimit-Limit", String(max));

    if (recent.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader("X-RateLimit-Remaining", "0");
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({
        error: `Too many requests (${name}). Please wait ${retryAfterSec}s and try again.`,
        retryAfterSec
      });
    }

    recent.push(now);
    hits.set(key, recent);
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - recent.length)));
    next();
  };
}

function getAdminEmails() {
  return String(process.env.ADMIN_EMAILS || "")
    .split(",")
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
}

function isUserAdmin(user) {
  if (!user) return false;
  if (user.admin === true) return true;
  const email = String(user.email || "").trim().toLowerCase();
  if (!email) return false;
  return getAdminEmails().includes(email);
}

function requireAdmin(req, res, next) {
  if (!req.user || !req.user.id) {
    return res.status(401).json({
      error: "Please sign in with an admin account.",
      requiresAuth: true
    });
  }
  if (!isUserAdmin(req.user)) {
    return res.status(403).json({
      error: "Admin access required. Add your email to ADMIN_EMAILS in .env or grant an admin custom claim."
    });
  }
  next();
}

function assertProductionSecrets(authSecret) {
  const isProd = process.env.NODE_ENV === "production";
  const insecureDefault = "boss-fights-dev-secret-change-in-prod";
  if (isProd) {
    if (!authSecret || authSecret === insecureDefault || authSecret.length < 32) {
      throw new Error(
        "Refusing to start in production: AUTH_SECRET must be set to a random string of at least 32 characters."
      );
    }
  } else if (!authSecret || authSecret === insecureDefault) {
    console.warn("WARNING: Using default development AUTH_SECRET. Set a strong random AUTH_SECRET before production.");
  }
}

module.exports = {
  createRateLimiter,
  getAdminEmails,
  isUserAdmin,
  requireAdmin,
  assertProductionSecrets
};
