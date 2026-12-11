const { timingSafeEqual } = require("node:crypto");
const metrics = require("./metrics");
const { HttpError } = require("../http");
require("../config/env");

const token = process.env.METRICS_TOKEN || "";
if (token && !/^[a-f0-9]{64}$/i.test(token)) {
  throw new Error("METRICS_TOKEN must be empty or contain 64 hex characters");
}
const expected = Buffer.from(token, "hex");

function metricsView(req, res) {
  res.set("Cache-Control", "no-store");
  const credentials = /^Bearer ([a-f0-9]{64})$/i.exec(req.get("Authorization") ?? "")?.[1];
  if (!expected.length || !credentials || !timingSafeEqual(Buffer.from(credentials, "hex"), expected)) {
    res.set("WWW-Authenticate", "Bearer");
    throw new HttpError(401, "A valid metrics token is required");
  }
  return res.json({ uptimeSeconds: Math.floor(process.uptime()), ...metrics });
}

module.exports = { metricsView, metricsEnabled: expected.length > 0 };
