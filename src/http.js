const { randomUUID } = require("node:crypto");
const { logger, safeErrorCode } = require("./observability/logger");
const { routeTemplate } = require("./middleware/requestTracing");

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parseId(value) {
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

const codes = {
  400: "INVALID_REQUEST", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND",
  409: "CONFLICT", 413: "PAYLOAD_TOO_LARGE", 415: "UNSUPPORTED_MEDIA_TYPE",
  422: "UNPROCESSABLE_REQUEST", 429: "RATE_LIMIT_EXCEEDED",
  500: "INTERNAL_ERROR", 503: "SERVICE_UNAVAILABLE",
};

function handleError(error, req, res, _next) {
  const known = error instanceof HttpError;
  const status = known ? error.status
    : Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
  const invalidJson = error.type === "entity.parse.failed";
  const code = (known && error.code) || (invalidJson ? "INVALID_JSON" : codes[status]) || "CLIENT_ERROR";
  const message = known ? error.message
    : invalidJson ? "Malformed JSON body"
    : status === 413 ? "Request body is too large"
    : status < 500 ? "Invalid request" : "Internal server error";
  const requestId = req.requestId ?? randomUUID();

  if (status >= 500 || res.headersSent) {
    logger.error({ event: "http.error", requestId, method: req.method, route: routeTemplate(req), status,
      code, causeCode: safeErrorCode(error) }, "HTTP request failed");
  }
  if (res.headersSent) return res.destroy();
  return res.set("X-Request-Id", requestId).status(status).json({ success: false, message, code, requestId });
}

function notFound(req, res, next) {
  next(new HttpError(404, "Route not found"));
}

module.exports = { HttpError, parseId, handleError, notFound };
