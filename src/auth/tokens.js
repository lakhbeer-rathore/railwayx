const jwt = require("jsonwebtoken");
require("dotenv").config({ quiet: true });

const hexSecret = process.env.JWT_SECRET || "";
const ttl = process.env.JWT_ACCESS_TTL_SECONDS ?? "900";
if (!/^[0-9a-f]{64}$/i.test(hexSecret)) {
  throw new Error("JWT_SECRET must contain a 32-byte random key encoded as 64 hex characters");
}
if (!/^\d+$/.test(ttl) || Number(ttl) < 60 || Number(ttl) > 3600) {
  throw new Error("JWT_ACCESS_TTL_SECONDS must be between 60 and 3600");
}

const secret = Buffer.from(hexSecret, "hex");
const expiresIn = Number(ttl);
const issuer = "railwayx";
const audience = "railwayx-api";

function issueAccessToken(userId) {
  return jwt.sign({}, secret, {
    algorithm: "HS256", issuer, audience, subject: String(userId), expiresIn,
  });
}

function verifyAccessToken(token) {
  return jwt.verify(token, secret, {
    algorithms: ["HS256"], issuer, audience, maxAge: expiresIn,
  });
}

module.exports = { issueAccessToken, verifyAccessToken, expiresIn };
