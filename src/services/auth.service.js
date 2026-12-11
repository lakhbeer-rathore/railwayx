const pool = require("../db/db");
const { hashPassword, verifyPassword } = require("../auth/passwords");
const { HttpError } = require("../http");

const profileFields = "id, name, email, role, created_at";

async function register({ name, email, password }) {
  const passwordHash = await hashPassword(password);
  try {
    const result = await pool.query(`
      INSERT INTO users (name, email, password_hash, login_enabled)
      VALUES ($1, $2, $3, true)
      RETURNING ${profileFields}
    `, [name, email, passwordHash]);
    return result.rows[0];
  } catch (error) {
    if (error.code === "23505" &&
        ["users_email_key", "uq_users_normalized_email"].includes(error.constraint)) {
      throw new HttpError(409, "An account already uses this email");
    }
    throw error;
  }
}

async function login(email, password) {
  const result = await pool.query(`
    SELECT ${profileFields}, password_hash FROM users
    WHERE lower(btrim(email)) = $1 AND login_enabled
  `, [email]);
  const { password_hash: passwordHash, ...profile } = result.rows[0] ?? {};
  if (!await verifyPassword(password, passwordHash)) {
    throw new HttpError(401, "Invalid email or password");
  }
  return profile;
}

async function getActiveProfile(userId) {
  const result = await pool.query(
    `SELECT ${profileFields} FROM users WHERE id = $1 AND login_enabled`, [userId]
  );
  return result.rows[0];
}

module.exports = { register, login, getActiveProfile };
