const { randomUUID } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { logger } = require("../observability/logger");
const metrics = require("../observability/metrics");

function routeTemplate(req) {
  if (typeof req.route?.path === "string") return (req.logRouteBase ?? "") + req.route.path;
  if (req.logRouteBase === "/tracking") return "/tracking/*";
  return req.logRouteBase === "/socket.io" ? "/socket.io/*" : "unmatched";
}

function requestTracing(req, res, next) {
  if (req.requestId) return next();
  req.requestId = randomUUID();
  res.setHeader("X-Request-Id", req.requestId);
  const started = performance.now();

  function record(status) {
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    metrics.requests++;
    if (status >= 500) metrics.serverErrors++;
    else if (status >= 400) metrics.clientErrors++;
    metrics.requestDurationMsTotal += durationMs;
    logger.info({
      event: "http.request",
      requestId: req.requestId,
      method: req.method,
      route: routeTemplate(req),
      status,
      durationMs,
    }, "HTTP request completed");
  }

  res.once("finish", () => record(res.statusCode));
  res.once("close", () => { if (!res.writableFinished) record(499); });
  next();
}

module.exports = { requestTracing, routeTemplate };
