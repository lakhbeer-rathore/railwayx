require("dotenv").config({ quiet: true });

function integer(name, fallback, min, max) {
  const raw = process.env[name] ?? String(fallback);
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return Number(raw);
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function boolean(name, fallback) {
  const value = process.env[name] ?? String(fallback);
  if (value !== "true" && value !== "false") throw new Error(`${name} must be true or false`);
  return value === "true";
}

function origins(name) {
  const values = (process.env[name] ?? "").split(",").map(value => value.trim()).filter(Boolean);
  for (const value of values) {
    try {
      const parsed = new URL(value);
      if (["http:", "https:"].includes(parsed.protocol) && parsed.origin === value) continue;
    } catch {
      // Configuration errors report the variable name only.
    }
    throw new Error(`${name} must contain exact HTTP(S) origins`);
  }
  return new Set(values);
}

module.exports = { integer, required, boolean, origins };
