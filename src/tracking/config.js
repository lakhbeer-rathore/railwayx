const { integer, origins } = require("../config/env");
const { trackingDemoEnabled } = require("../config/runtime");

const mode = process.env.TRACKING_MODE ?? "timetable";
if (!["timetable", "demo"].includes(mode)) throw new Error("TRACKING_MODE must be timetable or demo");
if (mode === "demo" && !trackingDemoEnabled) throw new Error("TRACKING_MODE=demo requires TRACKING_DEMO_ENABLED");
const allowedOrigins = origins("TRACKING_ALLOWED_ORIGINS");

module.exports = {
  mode, allowedOrigins, serveClient: trackingDemoEnabled,
  intervalMs: integer("TRACKING_INTERVAL_MS", 2000, 50, 60000),
  timeScale: integer("TRACKING_TIME_SCALE", 1, 1, 600),
  delayMinutes: integer("TRACKING_DELAY_MINUTES", 0, 0, 1440),
  demoLeadMs: integer("TRACKING_DEMO_LEAD_SECONDS", 10, 0, 300) * 1000,
};
