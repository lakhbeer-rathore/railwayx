const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const net = require("node:net");
const { setTimeout: delay } = require("node:timers/promises");
const { after, before, test } = require("node:test");
const { Client } = require("pg");
const { isolatedConfig } = require("../db/setup");
const { seed } = require("../db/seed");

const target = isolatedConfig("test");
process.env.DB_NAME = target.database;
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.REDIS_URL = "";
process.env.HEALTH_TIMEOUT_MS = "500";
process.env.DB_CONNECT_TIMEOUT_MS = "4500";
process.env.SEAT_EXPIRY_SWEEP_MS = "300000";
process.env.LOG_LEVEL = "info";
process.env.NODE_ENV = "test";
process.env.HTTP_JSON_LIMIT_BYTES = "2048";
process.env.HTTP_ALLOWED_ORIGINS = "https://console.example";
process.env.TRUSTED_PROXY_CIDRS = "";
process.env.TRACKING_DEMO_ENABLED = "true";

let mode = "online";
const sockets = new Map();
const proxy = net.createServer(incoming => {
  if (mode === "offline") return incoming.destroy();
  const upstream = net.createConnection({ host: target.host, port: Number(target.port) });
  incoming.setNoDelay(true);
  upstream.setNoDelay(true);
  sockets.set(incoming, upstream);
  incoming.on("error", () => upstream.destroy());
  upstream.on("error", () => incoming.destroy());
  incoming.on("close", () => { sockets.delete(incoming); upstream.destroy(); });
  upstream.on("close", () => incoming.destroy());
  incoming.pipe(upstream).pipe(incoming);
  if (mode === "stall") upstream.pause();
});
function setMode(next) {
  mode = next;
  for (const [incoming, upstream] of sockets) {
    if (next === "offline") incoming.destroy();
    else if (next === "stall") upstream.pause();
    else upstream.resume();
  }
}

let running;
let fixture;
let base;
let logging;
let pool;
before(async () => {
  const db = new Client(target);
  await db.connect();
  try {
    const identity = await db.query("SELECT current_database() AS name");
    assert.equal(identity.rows[0].name, target.database);
    fixture = await seed(db, { password: randomBytes(24).toString("hex") });
  } finally {
    await db.end();
  }
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  process.env.DB_HOST = "127.0.0.1";
  process.env.DB_PORT = String(proxy.address().port);
  logging = require("../src/observability/logger");
  pool = require("../src/db/db");
  assert.equal(pool.options.port, proxy.address().port);
  assert.equal(pool.options.host, "127.0.0.1");
  await pool.query("SELECT 1");
  running = require("../server").startServer({ port: 0, host: "127.0.0.1" });
  await once(running.server, "listening");
  base = `http://127.0.0.1:${running.server.address().port}`;
  await waitForReady();
});

after(async () => {
  try {
    setMode("online");
    if (running) await running.shutdown();
    else if (pool) await pool.end();
  } finally {
    setMode("offline");
    if (proxy.listening) await new Promise(resolve => proxy.close(resolve));
  }
});

async function request(path, status, options) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(5000), ...options });
  const body = await response.json();
  assert.equal(response.status, status, path);
  return { headers: response.headers, body };
}

async function waitForReady() {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(base + "/api/ready");
    await res.text();
    if (res.status === 200) return;
    await delay(40);
  }
  assert.fail("PostgreSQL did not recover through the test proxy");
}

test("request tracing generates unique IDs and logs only route templates and metadata", async t => {
  const seen = [];
  t.mock.method(logging.logger, "info", record => { if (record.event === "http.request") seen.push(record); });
  const first = await request(`/api/trains/${fixture.train}?passenger=demo-passenger-secret`, 200, {
    headers: { "X-Request-Id": "untrusted-id", Authorization: "Bearer demo-jwt-secret", Cookie: "session=demo-cookie-secret" },
  });
  const second = await request("/api/auth/login", 400, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "demo-body-secret" }),
  });
  const id = first.headers.get("x-request-id");
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.notEqual(id, second.headers.get("x-request-id"));
  assert.equal(second.headers.get("x-request-id"), second.body.requestId);
  const recorded = seen.find(record => record.requestId === id);
  assert.equal(recorded.route, "/api/trains/:id");
  assert.equal(recorded.method, "GET");
  assert.equal(recorded.status, 200);
  assert.ok(recorded.durationMs >= 0);
  assert.doesNotMatch(JSON.stringify(seen), /demo-.*-secret|untrusted-id/);
});

test("structured logger redacts sensitive fields as a second layer", () => {
  let output = "";
  const logger = logging.createLogger({ write(line) { output += line; } });
  logger.info({ event: "redaction.test", req: { headers: { authorization: "Bearer hidden-a" } },
    password: "hidden-b", passengers: [{ name: "hidden-c" }], accessToken: "hidden-d", token: "hidden-e" });
  assert.equal(JSON.parse(output).event, "redaction.test");
  assert.doesNotMatch(output, /hidden-/);
});

test("liveness survives PostgreSQL outages and readiness distinguishes disabled Redis", async () => {
  const live = await request("/api/health", 200);
  assert.equal(live.body.status, "alive");
  assert.ok(live.body.uptimeSeconds >= 0);
  const ready = await request("/api/ready", 200);
  assert.equal(ready.body.status, "ready");
  assert.deepEqual(ready.body.dependencies, { postgres: "up", redis: "disabled" });

  setMode("offline");
  try {
    const down = await request("/api/ready", 503);
    assert.equal(down.body.code, "NOT_READY");
    assert.equal(down.body.dependencies.postgres, "down");
    assert.equal(down.body.requestId, down.headers.get("x-request-id"));
    assert.equal((await request("/api/health", 200)).body.status, "alive");
  } finally {
    setMode("online");
  }
  await pool.query("SELECT 1");
  await waitForReady();
});

test("readiness bounds a stalled PostgreSQL probe and recovers", async () => {
  await request("/api/ready", 200);
  setMode("stall");
  try {
    const started = performance.now();
    const down = await request("/api/ready", 503);
    assert.equal(down.body.dependencies.postgres, "down");
    assert.ok(performance.now() - started < 2200);
  } finally {
    setMode("online");
  }
  await pool.query("SELECT 1");
  await waitForReady();
});

test("unknown routes, malformed JSON and oversized bodies use the request error contract", async () => {
  const missing = await request("/unknown", 404);
  assert.equal(missing.body.code, "NOT_FOUND");
  assert.equal(missing.body.requestId, missing.headers.get("x-request-id"));
  const headers = { "Content-Type": "application/json" };
  const malformed = await request("/api/auth/register", 400, { method: "POST", headers, body: "{" });
  assert.equal(malformed.body.code, "INVALID_JSON");
  const big = await request("/api/auth/register", 413, {
    method: "POST", headers, body: JSON.stringify({ name: "x".repeat(4096) }),
  });
  assert.equal(big.body.code, "PAYLOAD_TOO_LARGE");
});

test("unexpected database errors expose only a generic correlated error", async t => {
  const captured = [];
  t.mock.method(logging.logger, "error", record => captured.push(record));
  t.mock.method(pool, "query", async () => {
    throw Object.assign(new Error("private SQL and passenger details"), { code: "23514" });
  });
  const failed = await request(`/api/trains/${fixture.train}`, 500);
  assert.deepEqual(failed.body, {
    success: false, message: "Internal server error", code: "INTERNAL_ERROR",
    requestId: failed.headers.get("x-request-id"),
  });
  assert.equal(captured[0].requestId, failed.body.requestId);
  assert.equal(captured[0].route, "/api/trains/:id");
  assert.equal(captured[0].causeCode, "23514");
  assert.doesNotMatch(JSON.stringify(captured), /private SQL|passenger details/);
});

test("Helmet keeps demo assets same-origin and HTTP CORS allows only configured browser origins", async () => {
  const response = await fetch(base + "/tracking/");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-powered-by"), null);
  assert.equal(response.headers.get("strict-transport-security"), null);
  const policy = response.headers.get("content-security-policy");
  assert.match(policy, /script-src 'self'/);
  assert.match(policy, /connect-src 'self'/);
  assert.doesNotMatch(policy, /upgrade-insecure-requests|unsafe-inline/);
  assert.match(await response.text(), /\/socket.io\/socket.io.js/);

  const preflight = await fetch(base + "/api/bookings", {
    method: "OPTIONS", headers: {
      Origin: "https://console.example", "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization, content-type",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://console.example");
  const denied = await request("/api/health", 403, { headers: { Origin: "https://other.example" } });
  assert.equal(denied.body.code, "ORIGIN_NOT_ALLOWED");
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  const same = await request("/api/health", 200, { headers: { Origin: base } });
  assert.equal(same.headers.get("access-control-allow-origin"), base);
});
