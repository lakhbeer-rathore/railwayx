const pino = require("pino");
require("../config/env");

const level = process.env.LOG_LEVEL ?? "info";
if (!["fatal", "error", "warn", "info", "debug", "trace", "silent"].includes(level)) {
  throw new Error("LOG_LEVEL must be fatal, error, warn, info, debug, trace or silent");
}

function createLogger(destination) {
  return pino({
    level,
    base: { service: "railwayx" },
    redact: {
      paths: [
        "password", "password_hash", "confirmPassword", "currentPassword",
        "accessToken", "refreshToken", "resetToken", "otp", "smtpPassword", "otpSecret",
        "token", "authorization", "cookie",
        "cookies", "passengers", "body", "headers", "req", "res", "err", "request", "response",
        "database", "redisUrl", "jwtSecret",
      ],
      remove: true,
    },
  }, destination);
}

function safeErrorCode(error) {
  return typeof error?.code === "string" &&
    /^(?:[0-9A-Z]{5}|E[A-Z0-9_]{2,30})$/.test(error.code) ? error.code : "UNKNOWN";
}

module.exports = { logger: createLogger(), createLogger, safeErrorCode };
