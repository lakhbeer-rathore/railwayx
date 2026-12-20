const { randomBytes, randomUUID, createHash } = require("node:crypto");
const pool = require("../db/db");
const config = require("../config/runtime");
const { integer } = require("../config/env");
const { HttpError } = require("../http");

const ttl = integer("REFRESH_TTL_SECONDS", 604800, 3600, 2592000);
const cookieName = config.production ? "__Secure-railwayx_refresh" : "railwayx_refresh";
const cookieOptions = { httpOnly: true, sameSite: "strict", secure: config.production, path: "/api/auth" };
const opaqueToken = () => randomBytes(32).toString("base64url");
const validToken = token => typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
const digest = token => createHash("sha256").update(token).digest();
const validUuid = id => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

function readCookie(req) {
  return (req.get("Cookie") || "").split(";").map(part => part.trim())
    .find(part => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
}

function protectCookie(req) {
  if (req.get("X-RailwayX-CSRF") !== "1") throw new HttpError(403, "Missing session request header", "CSRF_HEADER_REQUIRED");
}

function setCookie(res, refreshToken, expiresAt) {
  res.cookie(cookieName, refreshToken, { ...cookieOptions, expires: expiresAt });
}

function clearCookie(res) {
  res.clearCookie(cookieName, cookieOptions);
}

async function createSession(client, userId) {
  const id = randomUUID();
  const refreshToken = opaqueToken();
  const { rows: [row] } = await client.query(`
    INSERT INTO auth_sessions (id,user_id,refresh_hash,expires_at)
    VALUES ($1,$2,$3,clock_timestamp()+$4*interval '1 second')
    RETURNING expires_at`, [id,userId,digest(refreshToken),ttl]);
  return { id, refreshToken, expiresAt: row.expires_at };
}

async function rotateSession(token) {
  if (!validToken(token)) return null;
  const refreshToken = opaqueToken();
  const { rows: [row] } = await pool.query(`
    UPDATE auth_sessions s SET refresh_hash=$2
    FROM users u WHERE s.refresh_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
      AND u.id=s.user_id AND u.login_enabled AND u.email_verified_at IS NOT NULL
    RETURNING s.id AS session_id,s.expires_at,u.id,u.name,u.email,u.phone,u.role,u.created_at,u.email_verified_at
  `, [digest(token),digest(refreshToken)]);
  if (!row) return null;
  const { session_id: id, expires_at: expiresAt, ...user } = row;
  return { id, expiresAt, refreshToken, user };
}

async function revokeToken(token) {
  if (validToken(token)) await pool.query(`UPDATE auth_sessions SET revoked_at=clock_timestamp()
    WHERE refresh_hash=$1 AND revoked_at IS NULL`, [digest(token)]);
}

async function revokeAll(client, userId) {
  await client.query("UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL", [userId]);
}

module.exports = { opaqueToken, validToken, digest, validUuid, readCookie, protectCookie, setCookie,
  clearCookie, createSession, rotateSession, revokeToken, revokeAll };
