require("dotenv").config({ quiet: true });

function integerSetting(name, fallback, max) {
  const value = process.env[name] ?? String(fallback);
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max) {
    throw new Error(`${name} must be an integer from 1 to ${max}`);
  }
  return Number(value);
}

const url = process.env.REDIS_URL?.trim();
if (url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("REDIS_URL must be a valid Redis URL");
  }
  if (!["redis:", "rediss:"].includes(parsed.protocol) || !parsed.hostname ||
      !/^\/?\d*$/.test(parsed.pathname) || parsed.search || parsed.hash) {
    throw new Error("REDIS_URL must specify a Redis host and optional database number");
  }
}

const namespace = process.env.REDIS_NAMESPACE ?? "railwayx:local";
const searchVersion = process.env.REDIS_SEARCH_CACHE_VERSION ?? "1";
if (!/^[a-zA-Z0-9_-]+(?::[a-zA-Z0-9_-]+)*$/.test(namespace) || namespace.length > 100) {
  throw new Error("REDIS_NAMESPACE must contain 1–100 letters, digits, underscores, hyphens or namespace separators");
}
if (!/^[a-zA-Z0-9_-]{1,24}$/.test(searchVersion)) {
  throw new Error("REDIS_SEARCH_CACHE_VERSION must contain 1–24 letters, digits, underscores or hyphens");
}

module.exports = {
  url, namespace, searchVersion,
  connectTimeoutMs: integerSetting("REDIS_CONNECT_TIMEOUT_MS", 1000, 30000),
  commandTimeoutMs: integerSetting("REDIS_COMMAND_TIMEOUT_MS", 250, 10000),
  searchTtlSeconds: integerSetting("REDIS_SEARCH_TTL_SECONDS", 60, 3600),
  rateWindowSeconds: integerSetting("RATE_LIMIT_WINDOW_SECONDS", 60, 3600),
  limits: {
    register: integerSetting("RATE_LIMIT_REGISTER", 10, 10000),
    login: integerSetting("RATE_LIMIT_LOGIN", 20, 10000),
    search: integerSetting("RATE_LIMIT_SEARCH", 120, 10000),
    availability: integerSetting("RATE_LIMIT_AVAILABILITY", 120, 10000),
    booking: integerSetting("RATE_LIMIT_BOOKING", 30, 10000),
  },
};
