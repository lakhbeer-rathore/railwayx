const jwt = require("jsonwebtoken");
const { integer } = require("../config/env");

const hexSecret = process.env.JWT_SECRET || "";
if (!/^[0-9a-f]{64}$/i.test(hexSecret)) {
  throw new Error("JWT_SECRET must contain a 32-byte random key encoded as 64 hex characters");
}
const secret = Buffer.from(hexSecret, "hex");
const expiresIn = integer("JWT_ACCESS_TTL_SECONDS", 900, 60, 3600);
const issuer = "railwayx";
const audience = "railwayx-api";

function issueAccessToken(userId, sessionId) {
  return jwt.sign({ sid: sessionId }, secret, {
    algorithm: "HS256", issuer, audience, subject: String(userId), expiresIn,
  });
}

function verifyAccessToken(token) {
  return jwt.verify(token, secret, {
    algorithms: ["HS256"], issuer, audience, maxAge: expiresIn,
  });
}

module.exports = { issueAccessToken, verifyAccessToken, expiresIn };
