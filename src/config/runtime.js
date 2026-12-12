const { isIP } = require("node:net");
const { integer, boolean, origins } = require("./env");

const nodeEnv = process.env.NODE_ENV ?? "development";
if (!["development", "test", "production"].includes(nodeEnv)) {
  throw new Error("NODE_ENV must be development, test or production");
}
const production = nodeEnv === "production";
const trustedProxies = (process.env.TRUSTED_PROXY_CIDRS ?? "").split(",").map(value => value.trim()).filter(Boolean);
for (const entry of trustedProxies) {
  const [address, prefix, ...rest] = entry.split("/");
  const version = isIP(address);
  if (!version || rest.length || (prefix !== undefined &&
      (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (version === 4 ? 32 : 128)))) {
    throw new Error("TRUSTED_PROXY_CIDRS must contain literal IPs or non-zero CIDR prefixes");
  }
}

module.exports = {
  production, trustedProxies,
  port: integer("PORT", 3000, 1, 65535),
  jsonLimitBytes: integer("HTTP_JSON_LIMIT_BYTES", 65536, 1024, 1048576),
  allowedOrigins: origins("HTTP_ALLOWED_ORIGINS"),
  trackingDemoEnabled: boolean("TRACKING_DEMO_ENABLED", !production),
  apiDocsEnabled: boolean("API_DOCS_ENABLED", !production),
  shutdownTimeoutMs: integer("SHUTDOWN_TIMEOUT_MS", 10000, 100, 60000),
  httpRequestTimeoutMs: integer("HTTP_REQUEST_TIMEOUT_MS", 30000, 1000, 120000),
};
