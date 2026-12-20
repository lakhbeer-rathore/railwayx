require("dotenv").config({ quiet: true });

const config = require("./src/config/runtime");
const app = require("./src/app");
const { createServer } = require("node:http");
const pool = require("./src/db/db");
const { startExpiryWorker } = require("./src/services/holds.service");
const { startMailWorker } = require("./src/mail/outbox");
const { startRedis, stopRedis } = require("./src/redis/client");
const { logger, safeErrorCode } = require("./src/observability/logger");
const { checkPostgres } = require("./src/observability/health");

function startServer({ port = config.port, host } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid HTTP listen port");
  let stopExpiry;
  let stopMail;
  let closing;
  const server = createServer({
    requestTimeout: config.httpRequestTimeoutMs,
    headersTimeout: Math.min(config.httpRequestTimeoutMs, 10000),
    connectionsCheckingInterval: 1000,
  }, app);
  app.locals.shuttingDown = false;
  server.listen(port, host, () => {
    if (closing) return;
    logger.info({ event: "server.started", port: server.address().port }, "RailwayX server started");
    startRedis();
    void checkPostgres();
    stopExpiry = startExpiryWorker();
    stopMail = startMailWorker();
  });

  function shutdown() {
    if (!closing) {
      app.locals.shuttingDown = true;
      logger.info({ event: "server.stopping" }, "RailwayX shutdown started");
      let timer;
      const deadline = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          server.closeAllConnections();
          stopRedis();
          pool.forceClose();
          reject(Object.assign(new Error("Shutdown deadline exceeded"), { code: "SHUTDOWN_TIMEOUT" }));
        }, config.shutdownTimeoutMs);
      });
      async function drain() {
        try {
          const closed = new Promise((resolve,reject) => server.close(error => {
            if (error && error.code !== "ERR_SERVER_NOT_RUNNING") reject(error);
            else resolve();
          }));
          await Promise.all([stopExpiry?.(), stopMail?.(), closed]);
        } finally {
          stopRedis();
          await pool.end();
        }
        logger.info({ event: "server.stopped" }, "RailwayX shutdown complete");
      }
      closing = Promise.race([drain(), deadline]).finally(() => clearTimeout(timer));
    }
    return closing;
  }

  return { server, shutdown };
}

if (require.main === module) {
  const { server, shutdown } = startServer();
  const stop = () => void shutdown().catch(error => {
    logger.error({ event: "server.shutdown_failed", causeCode: safeErrorCode(error) }, "RailwayX shutdown failed");
    if (error.code === "SHUTDOWN_TIMEOUT") process.exit(1);
    process.exitCode = 1;
  });
  server.once("error", error => {
    logger.error({ event: "server.listen_failed", causeCode: safeErrorCode(error) }, "RailwayX could not listen");
    process.exitCode = 1;
    stop();
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

module.exports = { startServer };
