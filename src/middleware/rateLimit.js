const { createHash } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const config = require("../config/redis");
const { redisCommand } = require("../redis/client");
const { HttpError } = require("../http");

const windowMs = config.rateWindowSeconds * 1000;
const authCounters = new Map();
const maxAuthCounters = 4096;

// Count and set an expiry in one operation. Rejections do not extend the window.
const increment = `
  local count = redis.call('INCR', KEYS[1])
  local ttl = redis.call('PTTL', KEYS[1])
  if ttl < 0 then
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
    ttl = tonumber(ARGV[1])
  end
  return { count, ttl }
`;

function localAuthLimit(key, limit) {
  const now = performance.now();
  // Entries are inserted in expiration order because all windows have the same duration.
  for (const [expiredKey, counter] of authCounters) {
    if (counter.expiresAt > now) break;
    authCounters.delete(expiredKey);
  }
  let current = authCounters.get(key);
  if (!current) {
    if (authCounters.size >= maxAuthCounters) {
      return authCounters.values().next().value.expiresAt - now;
    }
    current = { count: 0, expiresAt: now + windowMs };
    authCounters.set(key, current);
  }
  if (current.count >= limit) return current.expiresAt - now;
  current.count++;
  return 0;
}

function reject(res, retryMs) {
  res.set("Retry-After", String(Math.max(1, Math.ceil(retryMs / 1000))));
  throw new HttpError(429, "Too many requests. Try again later.", "RATE_LIMIT_EXCEEDED");
}

function rateLimit(bucket) {
  const limit = config.limits[bucket];
  const authRoute = ["register", "login", "otp", "refresh"].includes(bucket);
  return async (req, res, next) => {
    const identity = bucket === "booking"
      ? String(req.user.id)
      : (req.ip ?? req.socket.remoteAddress ?? "unknown").replace(/^::ffff:/i, "");
    const hash = createHash("sha256").update(identity).digest("hex");
    const key = `${config.namespace}:rate:${bucket}:${hash}`;

    if (authRoute) {
      const retryMs = localAuthLimit(key, limit);
      if (retryMs > 0) reject(res, retryMs);
    }
    const counter = await redisCommand(redis => redis.eval(increment, {
      keys: [key], arguments: [String(windowMs)],
    }));
    if (Array.isArray(counter) && counter[0] > limit) reject(res, counter[1]);
    next();
  };
}

module.exports = { rateLimit };
