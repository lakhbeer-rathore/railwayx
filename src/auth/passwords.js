const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const { integer } = require("../config/env");
const { HttpError } = require("../http");

const derive = promisify(scrypt);
const settings = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const format = /^scrypt-v1:([0-9a-f]{32}):([0-9a-f]{64})$/;
const dummySalt = randomBytes(16);
const dummyKey = randomBytes(32);
const maxConcurrent = integer("AUTH_SCRYPT_CONCURRENCY", 2, 1, 8);
let active = 0;

async function deriveKey(password, salt, length) {
  if (active >= maxConcurrent) throw new HttpError(503, "Authentication is busy", "AUTH_BUSY");
  active++;
  try {
    return await derive(password, salt, length, settings);
  } finally {
    active--;
  }
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 32);
  return `scrypt-v1:${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password, encoded) {
  const fields = typeof encoded === "string" ? format.exec(encoded) : null;
  const salt = fields ? Buffer.from(fields[1], "hex") : dummySalt;
  const expected = fields ? Buffer.from(fields[2], "hex") : dummyKey;
  const actual = await deriveKey(password, salt, expected.length);
  return timingSafeEqual(actual, expected) && fields !== null;
}

module.exports = { hashPassword, verifyPassword };
