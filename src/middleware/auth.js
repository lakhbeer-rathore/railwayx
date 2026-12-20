const { HttpError, parseId } = require("../http");
const { verifyAccessToken } = require("../auth/tokens");
const { validUuid } = require("../auth/sessions");
const { getActiveProfile } = require("../services/auth.service");

function unauthorized(res) {
  res.set("WWW-Authenticate", "Bearer");
  return new HttpError(401, "A valid access token is required");
}

async function authenticate(req, res, next) {
  res.set("Cache-Control", "no-store");
  const match = /^Bearer ([A-Za-z0-9._-]+)$/i.exec(req.get("Authorization") ?? "");
  if (!match) throw unauthorized(res);

  let claims;
  try {
    claims = verifyAccessToken(match[1]);
  } catch {
    throw unauthorized(res);
  }

  const id = typeof claims.sub === "string" && parseId(claims.sub);
  if (!id || !Number.isInteger(claims.exp) || !validUuid(claims.sid)) throw unauthorized(res);
  req.user = await getActiveProfile(id, claims.sid);
  if (!req.user) throw unauthorized(res);
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) throw unauthorized(res);
    if (!roles.includes(req.user.role)) throw new HttpError(403, "Insufficient role");
    next();
  };
}

module.exports = { authenticate, requireRole };
