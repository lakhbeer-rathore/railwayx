require("dotenv").config({ quiet: true });

const app = require("./src/app");
const { createServer } = require("node:http");
const pool = require("./src/db/db");
const { startExpiryWorker } = require("./src/services/holds.service");
const { startRedis, stopRedis } = require("./src/redis/client");
const { attachTracking } = require("./src/tracking/socket");
const { logger, safeErrorCode } = require("./src/observability/logger");
const { checkPostgres } = require("./src/observability/health");
const config = require("./src/config/runtime");
const { requestTracing } = require("./src/middleware/requestTracing");

function startServer({ port = config.port, host, trackingOptions } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid HTTP listen port");
  let stopExpiry;
  let closing;
  const server = createServer({
    requestTimeout: config.httpRequestTimeoutMs,
    headersTimeout: Math.min(config.httpRequestTimeoutMs, 10000),
    connectionsCheckingInterval: 1000,
  }, app);
  const { io, tracker } = attachTracking(server, trackingOptions);
  // Socket.IO intercepts transport HTTP before Express, so trace at the HTTP boundary.
  server.prependListener("request", (req, res) => {
    if (req.url.startsWith("/socket.io/")) req.logRouteBase = "/socket.io";
    requestTracing(req, res, () => {});
  });
  app.locals.tracker = tracker;
  app.locals.shuttingDown = false;
  server.listen(port, host, () => {
    if (closing) return;
    logger.info({ event: "server.started", port: server.address().port }, "RailwayX server started");
    startRedis();
    void checkPostgres();
    stopExpiry = startExpiryWorker();
    tracker.start();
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
          // Socket.IO closes its transports and drains the attached HTTP server.
          await Promise.all([tracker.stop(), stopExpiry?.(), io.close()]);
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

  return { server, shutdown, tracker };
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
