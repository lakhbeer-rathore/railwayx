const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const net = require("node:net");
const { setTimeout: delay } = require("node:timers/promises");
const { after, before, test } = require("node:test");
const { createClient } = require("redis");
const { isolatedConfig } = require("../db/setup");

if (process.env.TEST_REDIS_URL) {
  redisCases(process.env.TEST_REDIS_URL);
} else {
  test("isolated Redis integration", { skip: "Set TEST_REDIS_URL to run the live Redis suite" }, () => {});
}

function redisCases(targetUrl) {
  const target = new URL(targetUrl);
  assert.equal(target.protocol, "redis:", "Live outage tests require loopback TCP Redis");
  assert.equal(target.hostname, "127.0.0.1", "Use a dedicated loopback Redis instance");

  process.env.DB_NAME = isolatedConfig("test").database;
  process.env.NODE_ENV = "test";
  process.env.LOG_LEVEL = "warn";
  process.env.TRUSTED_PROXY_CIDRS = "";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.JWT_ACCESS_TTL_SECONDS = "900";
  process.env.SEAT_EXPIRY_SWEEP_MS = "300000";
  process.env.REDIS_NAMESPACE = `railwayx:test:${randomBytes(8).toString("hex")}`;
  process.env.REDIS_SEARCH_CACHE_VERSION = "1";
  process.env.REDIS_SEARCH_TTL_SECONDS = "3";
  process.env.REDIS_COMMAND_TIMEOUT_MS = "150";
  process.env.REDIS_CONNECT_TIMEOUT_MS = "200";
  process.env.RATE_LIMIT_WINDOW_SECONDS = "3";
  process.env.RATE_LIMIT_SEARCH = "12";
  process.env.RATE_LIMIT_AVAILABILITY = "2";
  process.env.RATE_LIMIT_LOGIN = "2";
  process.env.RATE_LIMIT_REGISTER = "2";
  process.env.RATE_LIMIT_BOOKING = "2";

  const connections = new Map();
  let offline = false;
  const proxy = net.createServer(incoming => {
    if (offline) {
      incoming.destroy();
      return;
    }
    const outgoing = net.createConnection({ host: target.hostname, port: Number(target.port || 6379) });
    connections.set(incoming, outgoing);
    incoming.on("error", () => outgoing.destroy());
    outgoing.on("error", () => incoming.destroy());
    incoming.on("close", () => {
      connections.delete(incoming);
      outgoing.destroy();
    });
    outgoing.on("close", () => incoming.destroy());
    incoming.pipe(outgoing).pipe(incoming);
  });
  proxy.on("error", error => { throw error; });

  const inspector = createClient({ url: targetUrl, socket: { connectTimeout: 1000, reconnectStrategy: false } });
  inspector.on("error", () => {});
  let running;
  let pool;
  let command;
  let fixture;
  let ownerToken;
  let secondUser;
  let secondToken;
  let expireHolds;
  let startup;

  function setOffline(value) {
    offline = value;
    if (value) for (const socket of connections.keys()) socket.destroy();
  }

  async function until(predicate) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await delay(25);
    }
    assert.fail("Timed out waiting for Redis state");
  }

  before(async () => {
    await inspector.connect();
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const routed = new URL(targetUrl);
    routed.port = String(proxy.address().port);
    process.env.REDIS_URL = routed.toString();

    const { startServer } = require("../server");
    pool = require("../src/db/db");
    command = require("../src/redis/client").redisCommand;
    ({ expireHolds } = require("../src/services/holds.service"));
    const { issueAccessToken } = require("../src/auth/tokens");
    const { createSession } = require("../src/auth/sessions");
    const { seed } = require("../db/seed");
    const db = await pool.connect();
    try {
      assert.equal((await db.query("SELECT current_database() AS name")).rows[0].name, process.env.DB_NAME);
      const options = { password: randomBytes(24).toString("hex") };
      fixture = await seed(db, options);
      secondUser = await seed(db, options);
      ownerToken = issueAccessToken(fixture.userId,(await createSession(db,fixture.userId)).id);
      secondToken = issueAccessToken(secondUser.userId,(await createSession(db,secondUser.userId)).id);
    } finally {
      db.release();
    }
    setOffline(true);
    running = startServer({ port: 0, host: "127.0.0.1" });
    await once(running.server, "listening");
    try {
      startup = { readiness: (await request("/ready")).body, search: (await request(search())).body };
    } finally {
      setOffline(false);
    }
    await until(async () => await command(redis => redis.ping()) === "PONG");
  });

  after(async () => {
    try {
      if (running) await running.shutdown();
      else if (pool) await pool.end();
    } finally {
      setOffline(true);
      if (proxy.listening) await new Promise(resolve => proxy.close(resolve));
      if (inspector.isOpen) inspector.destroy();
    }
  });

  async function request(path, status = 200, options) {
    const response = await fetch(`http://127.0.0.1:${running.server.address().port}/api${path}`, {
      signal: AbortSignal.timeout(8000), ...options,
    });
    const body = await response.json();
    assert.equal(response.status, status, `${path}: ${body.message ?? ""}`);
    return { body, headers: response.headers };
  }

  function search(date = fixture.dates[0], from = fixture.from, to = fixture.to) {
    return `/trains/search?${new URLSearchParams({ from, to, date })}`;
  }

  function key(date = fixture.dates[0], from = fixture.from, to = fixture.to) {
    return `${process.env.REDIS_NAMESPACE}:search:v1:${from}:${to}:${date}`;
  }

  async function rename(name) {
    await pool.query("UPDATE trains SET name = $2 WHERE id = $1", [fixture.train, name]);
  }

  function rateKey(bucket, identity = "127.0.0.1") {
    const hash = createHash("sha256").update(String(identity)).digest("hex");
    return `${process.env.REDIS_NAMESPACE}:rate:${bucket}:${hash}`;
  }

  function post(body, token, extraHeaders) {
    return {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extraHeaders },
      body: JSON.stringify(body),
    };
  }

  function reserve(seatId, token, status = 201, allowWaitlist = false) {
    return request("/bookings", status, post({
      journeyId: fixture.journeys[0], passengers: [{ name: "Redis test rider", age: 32, seatId }],
      allowWaitlist,
    }, token));
  }

  function availability() {
    return `/journeys/${fixture.journeys[0]}/seats?coachId=${fixture.coach}`;
  }

  test("Redis connectivity, cache miss/hit, normalized keys and separate dates", async () => {
    assert.equal(await command(redis => redis.ping()), "PONG");
    assert.equal(await inspector.get(key()), null);
    const first = (await request(search())).body;
    assert.equal(first.count, 1);
    assert.deepEqual(JSON.parse(await inspector.get(key())), first.data);
    assert.ok(await inspector.ttl(key()) > 0);
    await rename("Redis cache fixture");
    assert.deepEqual((await request(search(undefined, ` ${fixture.from.toLowerCase()} `))).body, first);
    const other = (await request(search(fixture.dates[1]))).body;
    assert.equal(other.data[0].name, "Redis cache fixture");
    assert.notEqual(other.data[0].journey_id, first.data[0].journey_id);
    assert.ok(await inspector.get(key(fixture.dates[1])));
    const overnight = (await request(search(undefined, fixture.via))).body;
    assert.equal(overnight.data[0].departure_day, 1);
    assert.ok(await inspector.get(key(undefined, fixture.via)));
  });

  test("startup with configured Redis unreachable serves PostgreSQL and reconnects", async () => {
    assert.deepEqual(startup.readiness.dependencies, { postgres: "up", redis: "down" });
    assert.equal(startup.readiness.status, "degraded");
    assert.equal(startup.search.data[0].journey_id, fixture.journeys[0]);
    assert.equal(await command(redis => redis.ping()), "PONG");
  });

  test("cache TTL and targeted invalidation expose schedule edits", async () => {
    await request(search());
    await rename("After cache expiry");
    await until(async () => await inspector.get(key()) === null);
    assert.equal((await request(search())).body.data[0].name, "After cache expiry");
    await rename("After targeted invalidation");
    await inspector.del(key()); // Only this run's explicit fixture key.
    assert.equal((await request(search())).body.data[0].name, "After targeted invalidation");
  });

  test("malformed and mismatched Redis values fall back to PostgreSQL", async () => {
    const correct = (await request(search())).body.data;
    const wrong = [{ ...correct[0], journey_date: fixture.dates[1] }];
    const extra = [{ ...correct[0], passengers: ["Invalid cache fixture"] }];
    for (const value of ["{", JSON.stringify(wrong), JSON.stringify(extra)]) {
      await inspector.setEx(key(), 3, value);
      assert.deepEqual((await request(search())).body.data, correct);
      assert.deepEqual(JSON.parse(await inspector.get(key())), correct);
    }
  });

  test("cache falls back during Redis outage and recovers after reconnect", async () => {
    assert.equal((await request("/ready")).body.dependencies.redis, "up");
    await request(search());
    setOffline(true);
    try {
      await until(async () => await command(redis => redis.ping()) === undefined);
      const ready = (await request("/ready")).body;
      assert.equal(ready.status, "degraded");
      assert.deepEqual(ready.dependencies, { postgres: "up", redis: "down" });
      await rename("During Redis outage");
      assert.equal((await request(search())).body.data[0].name, "During Redis outage");
      await inspector.del(key());
    } finally {
      setOffline(false);
    }
    await until(async () => await command(redis => redis.ping()) === "PONG");
    await request(search());
    assert.equal(JSON.parse(await inspector.get(key()))[0].name, "During Redis outage");
  });

  test("Redis enforces public endpoint limits and ignores forwarded client IPs", async () => {
    for (let index = 0; index < 2; index++) await request(availability());
    const rejected = await request(availability(), 429, { headers: { "X-Forwarded-For": "198.51.100.7" } });
    assert.equal(rejected.body.code, "RATE_LIMIT_EXCEEDED");
    assert.ok(Number(rejected.headers.get("Retry-After")) > 0);
    assert.equal(await inspector.get(rateKey("availability")), "3");
    await until(async () => await inspector.get(rateKey("search")) === null);
    for (let index = 0; index < 12; index++) await request(search());
    await request(search(), 429);
    await until(async () => await inspector.get(rateKey("availability")) === null);
    await request(availability());
  });

  test("registration and login remain bounded before and during Redis loss", async () => {
    for (let index = 0; index < 2; index++) await request("/auth/register", 400, post({}));
    await request("/auth/register", 429, post({}));
    assert.equal(await inspector.get(rateKey("register")), "2");
    await request("/auth/login", 400, post({}));
    assert.equal(await inspector.get(rateKey("login")), "1");

    setOffline(true);
    try {
      await until(async () => await command(redis => redis.ping()) === undefined);
      await request("/auth/login", 400, post({}, null, { "X-Forwarded-For": "198.51.100.8" }));
      await request("/auth/login", 429, post({}, null, { "X-Forwarded-For": "198.51.100.9" }));
      await request("/auth/register", 429, post({}));
      await delay(3100);
      await request("/auth/login", 400, post({}));
      await request("/auth/register", 400, post({}));
    } finally {
      setOffline(false);
    }
    await until(async () => await command(redis => redis.ping()) === "PONG");
  });

  test("booking rate limits use verified user identity and expire", async () => {
    const invalid = { journeyId: 0, userId: secondUser.userId };
    await request("/bookings", 400, post(invalid, ownerToken));
    await request("/bookings", 400, post(invalid, ownerToken));
    await request("/bookings", 429, post({ ...invalid, userId: 9999 }, ownerToken));
    await request("/bookings", 400, post({}, secondToken));
    assert.equal(await inspector.get(rateKey("booking", fixture.userId)), "3");
    assert.equal(await inspector.get(rateKey("booking", secondUser.userId)), "1");
    await until(async () => await inspector.get(rateKey("booking", fixture.userId)) === null);
    await request("/bookings", 400, post(invalid, ownerToken));
  });

  test("Redis outage preserves concurrency, confirmation, expiry and queue promotion", async () => {
    await pool.query("UPDATE train_journeys SET rac_capacity = 0 WHERE id = $1", [fixture.journeys[0]]);
    setOffline(true);
    try {
      await until(async () => await command(redis => redis.ping()) === undefined);
      const competing = await Promise.allSettled([
        reserve(fixture.acSeat, ownerToken), reserve(fixture.acSeat, ownerToken),
      ]);
      const successes = competing.filter(result => result.status === "fulfilled");
      assert.equal(successes.length, 1);
      assert.equal(competing.find(result => result.status === "rejected").reason.actual, 409);
      const held = successes[0].value.body.data;
      const { body: { data: queued } } = await reserve(fixture.acSeat, secondToken, 201, true);
      assert.equal(queued.booking_status, "WAITLISTED");
      await pool.query("UPDATE booking_passengers SET hold_expires_at = now() WHERE booking_id = $1", [held.id]);
      await expireHolds();
      const read = async (id, token) => (await request(`/bookings/${id}`, 200, {
        headers: { Authorization: `Bearer ${token}` },
      })).body.data;
      assert.equal((await read(held.id, ownerToken)).booking_status, "EXPIRED");
      const promoted = await read(queued.id, secondToken);
      assert.equal(promoted.booking_status, "CONFIRMED");
      assert.equal(promoted.passengers[0].seat_id, fixture.acSeat);
      const { body: { data: pending } } = await reserve(fixture.seats[0], ownerToken);
      await request(`/bookings/${pending.id}/confirm`, 200, {
        method: "PATCH", headers: { Authorization: `Bearer ${ownerToken}` },
      });
      assert.equal((await read(pending.id, ownerToken)).booking_status, "CONFIRMED");
      for (let index = 0; index < 3; index++) await request(availability());
    } finally {
      setOffline(false);
    }
    await until(async () => await command(redis => redis.ping()) === "PONG");
  });

  test("a connected but stalled Redis response cannot block train search", async () => {
    await rename("During stalled Redis responses");
    const sockets = [...connections.values()];
    assert.ok(sockets.length > 0);
    for (const socket of sockets) socket.pause();
    try {
      const started = performance.now();
      const result = await request(search(fixture.dates[1]));
      const elapsed = performance.now() - started;
      assert.equal(result.body.data[0].name, "During stalled Redis responses");
      assert.ok(elapsed >= 100 && elapsed < 3000, `request duration was ${elapsed} ms`);
    } finally {
      for (const socket of sockets) socket.resume();
    }
    await until(async () => await command(redis => redis.ping()) === "PONG");
  });

  test("application shutdown drains HTTP and closes Redis during reconnect", async () => {
    const port = running.server.address().port;
    setOffline(true);
    await until(async () => await command(redis => redis.ping()) === undefined);
    await running.shutdown();
    await until(() => connections.size === 0);
    assert.equal(running.server.listening, false);
    assert.equal(await command(redis => redis.ping()), undefined);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/api/health`));
  });
}
