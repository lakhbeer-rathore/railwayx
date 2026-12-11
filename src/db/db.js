const { Pool } = require("pg");
const { boolean, integer, required } = require("../config/env");
const { logger, safeErrorCode } = require("../observability/logger");

const pool = new Pool({
  host: required("DB_HOST"),
  port: integer("DB_PORT", 5432, 1, 65535),
  user: required("DB_USER"),
  password: process.env.DB_PASSWORD,
  database: required("DB_NAME"),
  ssl: boolean("DB_SSL", false) ? { rejectUnauthorized: true } : false,
  max: integer("DB_POOL_MAX", 10, 1, 100),
  connectionTimeoutMillis: integer("DB_CONNECT_TIMEOUT_MS", 3000, 100, 30000),
  idleTimeoutMillis: integer("DB_IDLE_TIMEOUT_MS", 10000, 1000, 300000),
  statement_timeout: integer("DB_STATEMENT_TIMEOUT_MS", 15000, 500, 120000),
});

pool.on("error", error => logger.warn({
  event: "postgres.idle_error", causeCode: safeErrorCode(error),
}, "Idle PostgreSQL client disconnected"));

const connections = new Set();
pool.on("connect", client => {
  connections.add(client);
  client.once("end", () => connections.delete(client));
});

pool.forceClose = () => {
  for (const client of connections) {
    // A checked-out client can emit an error when its connection is closed.
    client.once("error", () => {});
    void client.end().catch(() => {});
  }
};

module.exports = pool;
