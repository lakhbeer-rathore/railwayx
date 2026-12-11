const pool = require("../db/db");
const { redisCommand } = require("../redis/client");
const redisConfig = require("../config/redis");
const { integer } = require("../config/env");
const { logger } = require("./logger");

const timeoutMs = integer("HEALTH_TIMEOUT_MS", 750, 50, 10000);
let postgresProbe;
let redisProbe;
let lastPostgresStatus;

function bounded(probe, fallback, onTimeout) {
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      resolve(fallback);
      onTimeout?.();
    }, timeoutMs);
  });
  return Promise.race([probe, deadline]).finally(() => clearTimeout(timer));
}

function checkPostgres() {
  if (!postgresProbe) {
    let client;
    let expired = false;
    const query = pool.connect().then(async connection => {
      if (expired) {
        connection.release();
        return "down";
      }
      client = connection;
      // pg-pool's idle error listener is absent while a client is checked out.
      // A timed-out client keeps this listener until its destroyed socket closes.
      const onProbeError = () => {};
      connection.on("error", onProbeError);
      let failure;
      try {
        await connection.query("SELECT 1");
        return "up";
      } catch (error) {
        failure = error;
        return "down";
      } finally {
        if (client) {
          client = undefined;
          connection.off("error", onProbeError);
          connection.release(failure);
        }
      }
    }, () => "down");
    postgresProbe = bounded(query, "down", () => {
      expired = true;
      if (client) {
        const connection = client;
        client = undefined;
        connection.release(true);
      }
    }).then(status => {
      if (status !== lastPostgresStatus) {
        lastPostgresStatus = status;
        logger[status === "up" ? "info" : "warn"]({ event: "postgres.status", status }, "PostgreSQL readiness changed");
      }
      return status;
    });
    // Keep sharing the same probe even when the HTTP deadline beats the query.
    void query.then(() => { postgresProbe = undefined; });
  }
  return postgresProbe;
}

function checkRedis() {
  if (!redisConfig.url) return "disabled";
  if (!redisProbe) {
    const ping = redisCommand(redis => redis.ping()).then(result => result === "PONG" ? "up" : "down");
    redisProbe = bounded(ping, "down");
    void ping.then(() => { redisProbe = undefined; });
  }
  return redisProbe;
}

function liveness(req, res) {
  return res.set("Cache-Control", "no-store").json({
    success: true, message: "RailwayX backend is running", status: "alive", uptimeSeconds: Math.floor(process.uptime()),
  });
}

async function readiness(req, res) {
  res.set("Cache-Control", "no-store");
  const dependencies = req.app.locals.shuttingDown ? undefined
    : await Promise.all([checkPostgres(), checkRedis()]);
  const [postgres, redis] = dependencies ?? [];
  const success = postgres === "up" && !req.app.locals.shuttingDown;
  return res.status(success ? 200 : 503).json({
    success,
    status: success ? (redis === "down" ? "degraded" : "ready") : "not_ready",
    uptimeSeconds: Math.floor(process.uptime()),
    ...(dependencies ? { dependencies: { postgres, redis } } : {}),
    ...(!success ? { code: "NOT_READY", message: "RailwayX is not ready", requestId: req.requestId } : {}),
  });
}

module.exports = { checkPostgres, liveness, readiness };
