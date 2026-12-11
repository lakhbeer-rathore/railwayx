const { createClient } = require("redis");
const config = require("../config/redis");

let client;
let stopping = false;

function startRedis() {
  if (!config.url || client || stopping) return;

  const connection = createClient({
    url: config.url,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 128,
    disableClientInfo: true,
    socket: { connectTimeout: config.connectTimeoutMs },
  });
  client = connection;

  let outageReported = false;
  connection.on("error", () => {
    if (!stopping && !outageReported) console.warn("Redis unavailable; using fallback policies");
    outageReported = true;
  });
  connection.on("ready", () => { outageReported = false; });
  void connection.connect().catch(() => {});
}

async function redisCommand(operation) {
  if (!client?.isReady || stopping) return undefined;

  const controller = new AbortController();
  let timer;
  try {
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => {
        resolve(undefined);
        controller.abort();
      }, config.commandTimeoutMs);
    });
    return await Promise.race([
      operation(client.withCommandOptions({ abortSignal: controller.signal })),
      timeout,
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function stopRedis() {
  stopping = true;
  // Shutdown is independent of the network, including a reconnect in progress.
  if (client?.isOpen) client.destroy();
  client = undefined;
}

module.exports = { startRedis, redisCommand, stopRedis };
