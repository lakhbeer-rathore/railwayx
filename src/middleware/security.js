const helmet = require("helmet");
const cors = require("cors");
const config = require("../config/runtime");
const { HttpError } = require("../http");

const directives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  scriptSrcAttr: ["'none'"],
  styleSrc: ["'self'"],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'none'"],
  frameAncestors: ["'none'"],
  upgradeInsecureRequests: config.production ? [] : null,
};

const headers = helmet({
  contentSecurityPolicy: { directives },
  strictTransportSecurity: config.production ? undefined : false,
});

const docsCsp = helmet.contentSecurityPolicy({
  directives: { ...directives, styleSrc: ["'self'", "'unsafe-inline'"] },
});

const corsHeaders = cors({
  origin: true,
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-RailwayX-CSRF"],
  exposedHeaders: ["X-Request-Id", "Retry-After", "WWW-Authenticate"],
  maxAge: 600,
});

function httpCors(req, res, next) {
  const origin = req.get("Origin");
  res.vary("Origin");
  if (!origin) return next();
  if (origin !== `${req.protocol}://${req.get("Host")}` && !config.allowedOrigins.has(origin)) {
    throw new HttpError(403, "Origin is not allowed", "ORIGIN_NOT_ALLOWED");
  }
  corsHeaders(req, res, next);
}

module.exports = { headers, httpCors, docsCsp };
