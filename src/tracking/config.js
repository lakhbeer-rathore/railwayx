require("dotenv").config({ quiet: true });

function integer(name, fallback, min, max) {
  const value = process.env[name] ?? String(fallback);
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return Number(value);
}

const mode = process.env.TRACKING_MODE ?? "timetable";
if (!["timetable", "demo"].includes(mode)) throw new Error("TRACKING_MODE must be timetable or demo");

const allowedOrigins = new Set((process.env.TRACKING_ALLOWED_ORIGINS ?? "")
  .split(",").map(value => value.trim()).filter(Boolean).map(value => {
    try {
      const parsed = new URL(value);
      if (["http:", "https:"].includes(parsed.protocol) && parsed.origin === value) return value;
    } catch {
      // Reject invalid configuration without echoing the value.
    }
    throw new Error("TRACKING_ALLOWED_ORIGINS must contain exact HTTP(S) origins");
  }));

module.exports = {
  mode, allowedOrigins,
  intervalMs: integer("TRACKING_INTERVAL_MS", 2000, 50, 60000),
  timeScale: integer("TRACKING_TIME_SCALE", 1, 1, 600),
  delayMinutes: integer("TRACKING_DELAY_MINUTES", 0, 0, 1440),
  demoLeadMs: integer("TRACKING_DEMO_LEAD_SECONDS", 10, 0, 300) * 1000,
};
