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

function handleError(error, req, res, next) {
  if (res.headersSent) return next(error);

  const status = error instanceof HttpError ? error.status
    : error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error("Request failed", error.code || error.name);
  const message = error instanceof HttpError ? error.message
    : error.type === "entity.parse.failed" ? "Malformed JSON body"
    : status === 413 ? "Request body is too large"
    : status < 500 ? "Invalid request" : "Internal server error";
  return res.status(status).json({
    success: false, message,
    ...(error instanceof HttpError && error.code ? { code: error.code } : {}),
  });
}

module.exports = { HttpError, parseId, handleError };
