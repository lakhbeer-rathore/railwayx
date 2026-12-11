const { Server } = require("socket.io");
const config = require("./config");
const { createTracker } = require("./tracker");
const { terminal } = require("./model");
const { HttpError, parseId } = require("../http");
const metrics = require("../observability/metrics");

const room = id => `journey:${id}`;
const subscribe = "journey:subscribe";
const unsubscribe = "journey:unsubscribe";

function originAllowed(req) {
  const origin = req.headers.origin;
  if (origin === undefined || config.allowedOrigins.has(origin)) return true;
  const protocol = req.socket.encrypted ? "https" : "http";
  return origin === `${protocol}://${req.headers.host}`;
}

function attachTracking(server, options) {
  const io = new Server(server, {
    serveClient: config.serveClient,
    maxHttpBufferSize: 4096,
    cors: { origin: (origin, done) => done(null, config.allowedOrigins.has(origin)) },
    allowRequest: (req, done) => done(null, originAllowed(req) && (io.engine?.clientsCount ?? 0) < 256),
  });
  const tracker = createTracker({
    ...options,
    hasSubscribers: id => io.sockets.adapter.rooms.has(room(id)),
    publish: (id, event, payload) => {
      const target = io.to(room(id));
      if (event === "tracking:position") target.volatile.emit(event, payload);
      else target.emit(event, payload);
    },
    closeRoom: id => io.in(room(id)).socketsLeave(room(id)),
  });

  io.on("connection", socket => {
    metrics.activeSockets++;
    const pending = new Map();
    let windowStart = Date.now();
    let eventCount = 0;

    function failure(ack, code, message) {
      const response = { ok: false, code, message };
      socket.emit("tracking:error", response);
      if (typeof ack === "function") ack(response);
    }

    socket.use((packet, next) => {
      const [event] = packet;
      const ack = packet.at(-1);
      if (Date.now() - windowStart >= 10000) {
        windowStart = Date.now();
        eventCount = 0;
      }
      if (++eventCount > 30) {
        failure(ack, "SOCKET_RATE_LIMIT", "Too many tracking messages");
        socket.disconnect(true);
      } else if (event !== subscribe && event !== unsubscribe) {
        failure(ack, "UNSUPPORTED_EVENT", "Tracking accepts subscription requests only");
      } else {
        next();
      }
    });

    socket.on(subscribe, async (payload, ack) => {
      const id = parseId(payload?.journeyId);
      if (!id) return failure(ack, "INVALID_JOURNEY", "Supply a positive journeyId");
      if (socket.rooms.has(room(id))) {
        if (typeof ack === "function") ack({ ok: true, journeyId: id });
        return;
      }
      if (pending.has(id)) return failure(ack, "SUBSCRIPTION_PENDING", "Subscription is in progress");
      if (socket.rooms.size - 1 + pending.size >= 5) {
        return failure(ack, "SUBSCRIPTION_LIMIT", "Subscribe to at most five journeys");
      }

      const token = Symbol();
      pending.set(id, token);
      try {
        let state = await tracker.read(id);
        if (!socket.connected || pending.get(id) !== token) return;
        if (!terminal(state.snapshot.movementStatus)) state = tracker.watch(state);
        socket.emit("tracking:snapshot", state.snapshot);
        if (!terminal(state.snapshot.movementStatus)) socket.join(room(id));
        if (typeof ack === "function") ack({ ok: true, journeyId: id });
      } catch (error) {
        if (socket.connected && pending.get(id) === token) {
          if (error instanceof HttpError) failure(ack, error.code, error.message);
          else failure(ack, "TRACKING_UNAVAILABLE", "Tracking is temporarily unavailable");
        }
      } finally {
        if (pending.get(id) === token) pending.delete(id);
      }
    });

    socket.on(unsubscribe, (payload, ack) => {
      const id = parseId(payload?.journeyId);
      if (!id) return failure(ack, "INVALID_JOURNEY", "Supply a positive journeyId");
      pending.delete(id);
      socket.leave(room(id));
      tracker.prune();
      if (typeof ack === "function") ack({ ok: true, journeyId: id });
    });

    socket.on("disconnect", () => {
      metrics.activeSockets--;
      pending.clear();
      tracker.prune();
    });
  });

  return { io, tracker };
}

module.exports = { attachTracking };
