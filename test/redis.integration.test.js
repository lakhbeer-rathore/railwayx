const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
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
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.JWT_ACCESS_TTL_SECONDS = "900";
  process.env.SEAT_EXPIRY_SWEEP_MS = "300000";
  process.env.REDIS_NAMESPACE = `railwayx:test:${randomBytes(8).toString("hex")}`;
  process.env.REDIS_SEARCH_CACHE_VERSION = "1";
  process.env.REDIS_SEARCH_TTL_SECONDS = "3";
  process.env.REDIS_COMMAND_TIMEOUT_MS = "150";
  process.env.REDIS_CONNECT_TIMEOUT_MS = "200";

  const connections = new Set();
  let offline = false;
  const proxy = net.createServer(incoming => {
    if (offline) {
      incoming.destroy();
      return;
    }
    const outgoing = net.createConnection({ host: target.hostname, port: Number(target.port || 6379) });
    connections.add(incoming);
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

  function setOffline(value) {
    offline = value;
    if (value) for (const socket of connections) socket.destroy();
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
    const { seed } = require("../db/seed");
    const db = await pool.connect();
    try {
      assert.equal((await db.query("SELECT current_database() AS name")).rows[0].name, process.env.DB_NAME);
      fixture = await seed(db);
    } finally {
      db.release();
    }
    running = startServer({ port: 0, host: "127.0.0.1" });
    await once(running.server, "listening");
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
    assert.equal(response.status, status, JSON.stringify(body));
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
    await request(search());
    setOffline(true);
    try {
      await until(async () => await command(redis => redis.ping()) === undefined);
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

  test("application shutdown drains HTTP and closes Redis", async () => {
    const port = running.server.address().port;
    await running.shutdown();
    await until(() => connections.size === 0);
    assert.equal(running.server.listening, false);
    assert.equal(await command(redis => redis.ping()), undefined);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/api/health`));
  });
}
