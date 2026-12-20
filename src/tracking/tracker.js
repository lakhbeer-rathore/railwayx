const config = require("./config");
const { getJourney, journeyStatuses } = require("./repository");
const { terminal } = require("./model");
const { timetableProvider } = require("./provider");
const { HttpError } = require("../http");
const { logger, safeErrorCode } = require("../observability/logger");

function createTracker({ clock = Date.now, autoTick = true, hasSubscribers, publish, closeRoom, provider }) {
  provider ??= timetableProvider(config, clock());
  const watched = new Map();
  let timer;
  let running;
  let stopped = false;

  async function read(journeyId) {
    const route = provider.prepare(await getJourney(journeyId));
    return { route, ...provider.snapshot(route, clock()) };
  }

  function watch(state) {
    const { id } = state.route;
    if (watched.has(id)) return watched.get(id);
    if (stopped || watched.size >= 256) throw new HttpError(503, "Tracking is at capacity", "TRACKING_CAPACITY");
    watched.set(id, state);
    return state;
  }

  function prune() {
    for (const id of watched.keys()) if (!hasSubscribers(id)) watched.delete(id);
  }

  async function advance() {
    prune();
    if (stopped || !watched.size) return;
    const ids = [...watched.keys()];
    const statuses = await journeyStatuses(ids);
    if (stopped) return;
    const now = clock();

    for (const id of ids) {
      const previous = watched.get(id);
      if (!previous || !hasSubscribers(id)) continue;
      if (!statuses.has(id)) {
        watched.delete(id);
        closeRoom(id);
        continue;
      }

      const route = { ...previous.route, status: statuses.get(id) };
      const { snapshot, simulated } = provider.snapshot(route, now);
      if (simulated < previous.simulated && !terminal(snapshot.movementStatus)) continue;
      if (!terminal(snapshot.movementStatus) && simulated !== previous.simulated) {
        publish(id, "tracking:position", snapshot);
      }

      if (snapshot.movementStatus !== "CANCELLED") {
        for (const event of provider.crossings(route, previous.simulated, simulated)) {
          const { kind, ...payload } = event;
          publish(id, `tracking:${kind}`, payload);
        }
      }
      if (terminal(snapshot.movementStatus)) {
        publish(id, snapshot.movementStatus === "COMPLETED" ? "tracking:completed" : "tracking:cancelled", snapshot);
        watched.delete(id);
        closeRoom(id);
        continue;
      }

      if (snapshot.estimatedArrivalAt !== previous.snapshot.estimatedArrivalAt ||
          snapshot.nextStation?.id !== previous.snapshot.nextStation?.id) publish(id, "tracking:eta", snapshot);
      watched.set(id, { route, snapshot, simulated });
    }
    prune();
  }

  function tick() {
    running ??= advance().finally(() => { running = undefined; });
    return running;
  }

  function schedule() {
    timer = setTimeout(async () => {
      try {
        await tick();
      } catch (error) {
        logger.error({ event: "tracking.failed", causeCode: safeErrorCode(error) }, "Tracking update failed");
      } finally {
        if (!stopped) schedule();
      }
    }, config.intervalMs).unref();
  }

  function start() {
    if (autoTick && !stopped && !timer) schedule();
  }

  async function stop() {
    stopped = true;
    clearTimeout(timer);
    watched.clear();
    // The scheduler or test caller already handles an in-flight tick's result.
    await running?.catch(() => {});
  }

  return { read, watch, prune, tick, start, stop };
}

module.exports = { createTracker };
