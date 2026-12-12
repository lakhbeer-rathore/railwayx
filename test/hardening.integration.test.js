const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");
const { setTimeout: delay } = require("node:timers/promises");
const { after, before, test } = require("node:test");
const { Client } = require("pg");
const { io } = require("socket.io-client");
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
process.env.SHUTDOWN_TIMEOUT_MS = "1000";
process.env.METRICS_TOKEN = randomBytes(32).toString("hex");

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
let expectedForcedShutdown = false;
let startup;
before(async () => {
  const db = new Client(target);
  await db.connect();
  try {
    const identity = await db.query("SELECT current_database() AS name");
    assert.equal(identity.rows[0].name, target.database);
    fixture = await seed(db, { password: randomBytes(24).toString("hex") });
    await seed(db);
    await seed(db);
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
  setMode("offline");
  running = require("../server").startServer({ port: 0, host: "127.0.0.1" });
  await once(running.server, "listening");
  base = `http://127.0.0.1:${running.server.address().port}`;
  try {
    startup = { ready: await request("/api/ready", 503), live: await request("/api/health", 200) };
  } finally {
    setMode("online");
  }
  await pool.query("SELECT 1");
  await waitForReady();
});

after(async () => {
  try {
    setMode("online");
    if (running) {
      if (expectedForcedShutdown) await assert.rejects(running.shutdown(), { code: "SHUTDOWN_TIMEOUT" });
      else await running.shutdown();
    }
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

test("startup without PostgreSQL stays live and recovers readiness without a restart", async () => {
  assert.equal(startup.live.body.status, "alive");
  assert.equal(startup.ready.body.dependencies.postgres, "down");
  assert.equal((await request("/api/ready", 200)).body.dependencies.postgres, "up");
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
  const clientAsset = await fetch(base + "/socket.io/socket.io.js");
  assert.equal(clientAsset.status, 200);
  assert.match(clientAsset.headers.get("x-request-id"), /^[a-f0-9-]{36}$/);
  await clientAsset.text();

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

test("catalog pagination is bounded and stable, including duplicate station names", async () => {
  const collection = await request("/api/stations?limit=4", 200);
  assert.ok(collection.body.count <= 4);
  assert.equal(collection.body.page, 1);
  assert.equal(collection.body.limit, 4);
  assert.equal(collection.body.nextPage, 2);
  const next = (await request("/api/stations?page=2&limit=4", 200)).body;
  const values = [...collection.body.data, ...next.data];
  assert.equal(new Set(values.map(row => row.id)).size, 8);
  const expected = await pool.query("SELECT id FROM stations ORDER BY name, id LIMIT 8");
  assert.deepEqual(values.map(row => row.id), expected.rows.map(row => row.id));

  const trains = (await request("/api/trains?limit=3", 200)).body;
  assert.ok(trains.data.every((row, index, rows) => !index || row.train_number > rows[index - 1].train_number));
  const empty = (await request("/api/trains?page=1000&limit=100", 200)).body;
  assert.equal(empty.nextPage, null);
  for (const query of ["page=0", "page=1001", "limit=101", "limit=1&limit=2"]) {
    await request(`/api/trains?${query}`, 400);
  }
});

test("metrics require a dedicated token and report only aggregate observations", async () => {
  const { issueAccessToken } = require("../src/auth/tokens");
  const token = issueAccessToken(fixture.userId);
  await request("/api/metrics", 401);
  await request("/api/metrics", 401, { headers: { Authorization: `Bearer ${token}` } });
  const headers = { Authorization: `Bearer ${process.env.METRICS_TOKEN}` };
  const snapshot = () => request("/api/metrics", 200, { headers });
  const first = await snapshot();
  assert.equal(first.headers.get("cache-control"), "no-store");

  const search = new URLSearchParams({ from: fixture.from, to: fixture.to, date: fixture.dates[0] });
  await request(`/api/trains/search?${search}`, 200);
  const socket = io(base, { transports: ["websocket"], reconnection: false, timeout: 3000 });
  try {
    await once(socket, "connect", { signal: AbortSignal.timeout(4000) });
    const latest = (await snapshot()).body;
    assert.ok(latest.requests > first.body.requests);
    assert.ok(latest.requestDurationMsTotal >= first.body.requestDurationMsTotal);
    assert.equal(latest.searchCacheBypasses, first.body.searchCacheBypasses + 1);
    assert.equal(latest.activeSockets, 1);
    for (const value of Object.values(latest)) assert.equal(typeof value, "number");
  } finally {
    socket.disconnect();
  }
});

test("startup rejects invalid required settings without echoing configured secrets", () => {
  const cases = [
    ["PORT", "65536"], ["DB_HOST", ""], ["DB_POOL_MAX", "0"], ["JWT_SECRET", "private-invalid-fixture"],
    ["JWT_ACCESS_TTL_SECONDS", "59"], ["HTTP_JSON_LIMIT_BYTES", "0"], ["SHUTDOWN_TIMEOUT_MS", "nope"],
    ["TRUSTED_PROXY_CIDRS", "0.0.0.0/0"], ["HTTP_ALLOWED_ORIGINS", "*"], ["METRICS_TOKEN", "private-invalid-fixture"],
  ];
  for (const [name, value] of cases) {
    const result = spawnSync(process.execPath, ["-e", "require('./server')"], {
      env: { ...process.env, [name]: value }, encoding: "utf8", timeout: 6000,
    });
    assert.equal(result.status, 1, name);
    assert.match(result.stderr, new RegExp(name));
    assert.doesNotMatch(result.stderr, /private-invalid-fixture/);
  }
});

test("test setup rejects the application database and a non-loopback host", () => {
  const previous = process.env.TEST_DB_NAME;
  const host = process.env.DB_HOST;
  try {
    process.env.TEST_DB_NAME = process.env.DB_NAME;
    assert.throws(() => isolatedConfig("test"), /distinct/);
    process.env.TEST_DB_NAME = "railwayx_isolation_test";
    process.env.DB_HOST = "db.example.invalid";
    assert.throws(() => isolatedConfig("test"), /local/);
  } finally {
    if (previous === undefined) delete process.env.TEST_DB_NAME;
    else process.env.TEST_DB_NAME = previous;
    process.env.DB_HOST = host;
  }
});

test("shutdown is idempotent and closes unfinished HTTP and PostgreSQL work by its deadline", async () => {
  const http = running.server;
  const socket = net.createConnection({ host: "127.0.0.1", port: http.address().port });
  socket.on("error", () => {});
  const closed = new Promise(resolve => socket.once("close", resolve));
  await once(socket, "connect");
  const accepted = once(http, "request", { signal: AbortSignal.timeout(4000) });
  socket.write("POST /api/auth/login HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 20\r\n\r\n{");
  await accepted;
  const client = await pool.connect();
  client.on("error", () => {});
  setMode("stall");
  const query = client.query("SELECT 1").finally(() => client.release(true));
  const interrupted = assert.rejects(query);
  expectedForcedShutdown = true;
  const initiated = performance.now();
  const pending = running.shutdown();
  assert.equal(running.shutdown(), pending);
  await assert.rejects(pending, { code: "SHUTDOWN_TIMEOUT" });
  await interrupted;
  await closed;
  assert.ok(performance.now() - initiated < 4000);
  assert.equal(http.listening, false);
});
