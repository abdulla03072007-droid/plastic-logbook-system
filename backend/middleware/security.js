/**
 * security.js — Lightweight security headers, origin-aware CORS config,
 * and sliding-window rate limiting middleware with zero open handles.
 */

const DEFAULT_DEV_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5000",
  "http://127.0.0.1:5000",
  "capacitor://localhost",
  "http://localhost",
  "https://localhost",
];

const parseAllowedOrigins = () => {
  const raw = String(process.env.CORS_ORIGINS || "").trim();
  if (raw) {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [...DEFAULT_DEV_ORIGINS, "https://plastic-logbook-system.onrender.com"];
};

const buildCorsOptions = () => ({
  origin: (origin, callback) => {
    // Allow non-browser clients (curl, server-to-server, mobile native WebViews without Origin)
    if (!origin) return callback(null, true);
    const allowed = parseAllowedOrigins();
    if (allowed.includes("*") || allowed.includes(origin)) {
      return callback(null, true);
    }
    if (process.env.NODE_ENV !== "production" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      return callback(null, true);
    }
    return callback(new Error("CORS origin not allowed"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "x-tenant-id"],
});

const securityHeaders = (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Permissions-Policy", "camera=(), geolocation=()");
  next();
};

const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 100,
  keyPrefix = "global",
  message = "Too many requests. Please try again later.",
} = {}) => {
  const buckets = new Map();

  return (req, res, next) => {
    if (process.env.NODE_ENV === "test" && process.env.FORCE_RATE_LIMIT !== "1") {
      return next();
    }

    const now = Date.now();
    if (buckets.size > 2000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }

    const clientIp =
      req.ip ||
      req.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket?.remoteAddress ||
      "unknown";
    const actor = req.admin?.id ? `:${req.admin.id}` : "";
    const key = `${keyPrefix}:${clientIp}${actor}`;

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));

    if (entry.count > max) {
      res.setHeader("Retry-After", String(resetSeconds));
      return res.status(429).json({
        success: false,
        message,
      });
    }

    return next();
  };
};

module.exports = {
  buildCorsOptions,
  securityHeaders,
  createRateLimiter,
  parseAllowedOrigins,
};
