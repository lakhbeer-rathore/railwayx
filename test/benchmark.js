const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const os = require("node:os");
const { setTimeout: delay } = require("node:timers/promises");
const { Client } = require("pg");
const { isolatedConfig } = require("../db/setup");

async function main() {
  assert.ok(process.env.TEST_DB_NAME, "Set a dedicated TEST_DB_NAME ending in _test");
  const db = isolatedConfig("test");
  const redis = new URL(process.env.TEST_REDIS_URL || "");
  assert.equal(redis.protocol, "redis:");
  assert.equal(redis.hostname, "127.0.0.1");
  Object.assign(process.env, {
    DB_NAME: db.database,
    DB_SSL: "false",
    NODE_ENV: "test",
    JWT_SECRET: randomBytes(32).toString("hex"),
    LOG_LEVEL: "silent",
    REDIS_URL: redis.toString(),
    REDIS_NAMESPACE: `railwayx:benchmark:${randomBytes(8).toString("hex")}`,
    REDIS_SEARCH_TTL_SECONDS: "120",
    RATE_LIMIT_SEARCH: "120",
    RATE_LIMIT_AVAILABILITY: "120",
    RATE_LIMIT_BOOKING: "30",
    SEAT_EXPIRY_SWEEP_MS: "300000",
  });

  const { seed } = require("../db/seed");
  const fixtureDb = new Client({ ...db, connectionTimeoutMillis: 5000 });
  await fixtureDb.connect();
  let fixture;
  let journeys;
  try {
    assert.equal((await fixtureDb.query("SELECT current_database() AS name")).rows[0].name, db.database);
    fixture = await seed(fixtureDb, { password: randomBytes(24).toString("hex") });
    ({ rows: journeys } = await fixtureDb.query(`
      INSERT INTO train_journeys (train_id, journey_date)
      SELECT $1, date '2031-01-01' + offset_days FROM generate_series(0, 23) AS offset_days
      RETURNING id, to_char(journey_date, 'YYYY-MM-DD') AS date
    `, [fixture.train]));
  } finally {
    await fixtureDb.end();
  }

  const { startServer } = require("../server");
  const { issueAccessToken } = require("../src/auth/tokens");
  const { redisCommand } = require("../src/redis/client");
  const pool = require("../src/db/db");
  const { createSession } = require("../src/auth/sessions");
  const metrics = require("../src/observability/metrics");
  const { server, shutdown } = startServer({ port: 0, host: "127.0.0.1" });
  try {
    await once(server, "listening");
    const token = issueAccessToken(fixture.userId,(await createSession(pool,fixture.userId)).id);
    const base = `http://127.0.0.1:${server.address().port}/api`;
    for (let i = 0; i < 100 && await redisCommand(client => client.ping()) !== "PONG"; i++) await delay(50);
    assert.equal(await redisCommand(client => client.ping()), "PONG");

    async function send(path, options) {
      const response = await fetch(base + path, { signal: AbortSignal.timeout(10000), ...options });
      return { status: response.status, body: await response.json() };
    }

    const searchRoute = date => "/trains/search?" + new URLSearchParams({ from: fixture.from, to: fixture.to, date });
    const reserve = id => send("/bookings", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ journeyId: id, passengers: [{ name: "Synthetic QA", age: 30, seatId: fixture.acSeat }] }),
    });

    const booking = await reserve(fixture.journeys[0]);
    assert.equal(booking.status, 201);
    const concurrency = 4;
    async function measure(name, count, work) {
      const latencies = [];
      const statuses = {};
      let next = 0;
      const started = performance.now();
      await Promise.all(Array.from({ length: concurrency }, async () => {
        while (next < count) {
          const index = next++;
          const requestStarted = performance.now();
          const { status } = await work(index);
          latencies.push(performance.now() - requestStarted);
          statuses[status] = (statuses[status] ?? 0) + 1;
        }
      }));
      latencies.sort((left, right) => left - right);
      const percentile = fraction => Number(latencies[Math.ceil(count * fraction) - 1].toFixed(2));
      const succeeded = (statuses[200] ?? 0) + (statuses[201] ?? 0);
      return { name, requests: count, concurrency, succeeded, failed: count - succeeded, statuses,
        medianMs: count % 2 ? percentile(0.5)
          : Number(((latencies[count / 2 - 1] + latencies[count / 2]) / 2).toFixed(2)),
        p95Ms: percentile(0.95), requestsPerSecond: Number((count * 1000 / (performance.now() - started)).toFixed(2)) };
    }

    const cold = await measure("cold_search", 24, i => send(searchRoute(journeys[i].date)));
    assert.equal(metrics.searchCacheMisses, 24);
    const warm = await measure("warm_search", 24, () => send(searchRoute(journeys[0].date)));
    assert.equal(metrics.searchCacheHits, 24);
    const availability = await measure("availability", 24, () =>
      send(`/journeys/${fixture.journeys[0]}/seats?coachId=${fixture.coach}`));
    const lookup = await measure("booking_lookup", 24, () =>
      send(`/bookings/${booking.body.data.id}`, { headers: { Authorization: `Bearer ${token}` } }));
    for (const operation of [cold, warm, availability, lookup]) assert.equal(operation.failed, 0, operation.name);

    const grouped = journeys.slice(0, 3).map(row => row.id);
    const races = await measure("reservation_contention", 12, i => reserve(grouped[Math.floor(i / concurrency)]));
    assert.deepEqual(races.statuses, { 201: 3, 409: 9 });
    const invariant = await pool.query(`
      SELECT j.id, count(DISTINCT b.id)::int AS bookings,
             count(bp.id)::int AS passengers,
             count(bp.id) FILTER (WHERE bp.seat_assignment_status='HELD' AND bp.seat_id=$2)::int AS held
      FROM train_journeys j LEFT JOIN bookings b ON b.journey_id=j.id
      LEFT JOIN booking_passengers bp ON bp.booking_id=b.id
      WHERE j.id=ANY($1::integer[]) GROUP BY j.id
    `, [grouped, fixture.acSeat]);
    assert.equal(invariant.rowCount, 3);
    assert.ok(invariant.rows.every(row => row.bookings === 1 && row.passengers === 1 && row.held === 1));
    console.log(JSON.stringify({
      environment: { node: process.version, platform: os.platform(), release: os.release(), arch: os.arch(),
        cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, ramGiB: (os.totalmem() / 2 ** 30).toFixed(1) },
      operations: [cold, warm, availability, lookup, races],
      invariant: "One committed booking and held assignment per contention journey",
    }, null, 2));
  } finally {
    await shutdown();
  }
}

main().catch(error => {
  console.error("Benchmark failed:", error.name, error.code ?? "");
  process.exitCode = 1;
});
