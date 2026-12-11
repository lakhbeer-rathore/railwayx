require("dotenv").config({ quiet: true });

const app = require("./src/app");
const pool = require("./src/db/db");
const { startExpiryWorker } = require("./src/services/holds.service");
const { startRedis, stopRedis } = require("./src/redis/client");

function startServer({ port = Number(process.env.PORT || 3000), host } = {}) {
  let stopExpiry;
  let closing;
  const server = app.listen(port, host, () => {
    if (closing) return;
    console.log(`RailwayX server running on port ${server.address().port}`);
    startRedis();
    stopExpiry = startExpiryWorker();
  });

  function shutdown() {
    closing ??= (async () => {
      try {
        const drained = new Promise((resolve, reject) => {
          server.close(error => error ? reject(error) : resolve());
        });
        await Promise.all([drained, stopExpiry?.()]);
      } finally {
        stopRedis();
        await pool.end();
      }
    })();
    return closing;
  }

  return { server, shutdown };
}

if (require.main === module) {
  const { shutdown } = startServer();
  const stop = () => void shutdown().catch(() => {
    console.error("RailwayX shutdown failed");
    process.exitCode = 1;
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

module.exports = { startServer };
