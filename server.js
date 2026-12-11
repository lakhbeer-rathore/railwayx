require("dotenv").config({ quiet: true });

const app = require("./src/app");
const { createServer } = require("node:http");
const pool = require("./src/db/db");
const { startExpiryWorker } = require("./src/services/holds.service");
const { startRedis, stopRedis } = require("./src/redis/client");
const { attachTracking } = require("./src/tracking/socket");
const { logger } = require("./src/observability/logger");
const { checkPostgres } = require("./src/observability/health");

function startServer({ port = Number(process.env.PORT || 3000), host, trackingOptions } = {}) {
  let stopExpiry;
  let closing;
  const server = createServer(app);
  const { io, tracker } = attachTracking(server, trackingOptions);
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
    closing ??= (async () => {
      app.locals.shuttingDown = true;
      logger.info({ event: "server.stopping" }, "RailwayX shutdown started");
      try {
        // Socket.IO closes its transports and drains the attached HTTP server.
        await Promise.all([tracker.stop(), stopExpiry?.(), io.close()]);
      } finally {
        stopRedis();
        await pool.end();
        logger.info({ event: "server.stopped" }, "RailwayX shutdown complete");
      }
    })();
    return closing;
  }

  return { server, shutdown, tracker };
}

if (require.main === module) {
  const { shutdown } = startServer();
  const stop = () => void shutdown().catch(() => {
    logger.error({ event: "server.shutdown_failed" }, "RailwayX shutdown failed");
    process.exitCode = 1;
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

module.exports = { startServer };
