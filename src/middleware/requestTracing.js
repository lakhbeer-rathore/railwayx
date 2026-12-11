const { randomUUID } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { logger } = require("../observability/logger");

function routeTemplate(req) {
  if (typeof req.route?.path === "string") return (req.logRouteBase ?? "") + req.route.path;
  return req.logRouteBase === "/tracking" ? "/tracking/*" : "unmatched";
}

function requestTracing(req, res, next) {
  req.requestId = randomUUID();
  res.set("X-Request-Id", req.requestId);
  const started = performance.now();

  function record(status) {
    logger.info({
      event: "http.request",
      requestId: req.requestId,
      method: req.method,
      route: routeTemplate(req),
      status,
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    }, "HTTP request completed");
  }

  res.once("finish", () => record(res.statusCode));
  res.once("close", () => { if (!res.writableFinished) record(499); });
  next();
}

module.exports = { requestTracing, routeTemplate };
