const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");

const derive = promisify(scrypt);
const settings = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const format = /^scrypt-v1:([0-9a-f]{32}):([0-9a-f]{64})$/;
const dummySalt = randomBytes(16);
const dummyKey = randomBytes(32);

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 32, settings);
  return `scrypt-v1:${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password, encoded) {
  const fields = typeof encoded === "string" ? format.exec(encoded) : null;
  const salt = fields ? Buffer.from(fields[1], "hex") : dummySalt;
  const expected = fields ? Buffer.from(fields[2], "hex") : dummyKey;
  const actual = await derive(password, salt, expected.length, settings);
  return timingSafeEqual(actual, expected) && fields !== null;
}

module.exports = { hashPassword, verifyPassword };
