const { createHmac, randomInt, randomUUID, timingSafeEqual } = require("node:crypto");
const pool = require("../db/db");
const { inTransaction } = require("../db/transaction");
const { hashPassword, verifyPassword } = require("../auth/passwords");
const { createSession, revokeAll, digest, opaqueToken } = require("../auth/sessions");
const { sendMail, notify } = require("../mail/transport");
const { HttpError } = require("../http");

const profileFields = "id, name, email, phone, role, created_at, email_verified_at";
const otpTtl = 300;
const cooldown = 60;
const resendLimit = 5;
const otpRoot = process.env.OTP_SECRET || process.env.JWT_SECRET;
if (!/^[0-9a-f]{64}$/i.test(otpRoot || "")) throw new Error("OTP_SECRET must be a 32-byte hexadecimal key");
const otpKey = createHmac("sha256", Buffer.from(otpRoot, "hex")).update("railwayx-email-otp-v1").digest();

function otpDigest(id, otp) {
  return createHmac("sha256", otpKey).update(id).update(":").update(otp).digest();
}

async function accountByEmail(client, email) {
  return (await client.query(`SELECT ${profileFields}, password_hash, login_enabled
    FROM users WHERE lower(btrim(email))=$1`, [email])).rows[0];
}

function accountConflict(error) {
  if (error.code !== "23505") throw error;
  if (error.constraint === "users_phone_key") return new HttpError(409, "An account already uses this mobile number", "PHONE_IN_USE");
  if (["users_email_key", "uq_users_normalized_email"].includes(error.constraint)) {
    return new HttpError(409, "An account already uses this email", "EMAIL_IN_USE");
  }
  throw error;
}

async function issueChallenge(email, purpose, start, previousId) {
  const result = await inTransaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,180027))", [email]);
    const { rows: [volume] } = await client.query(`
      SELECT count(*)::int AS count,
        coalesce(bool_or(created_at > clock_timestamp() - $2 * interval '1 second'
          AND purpose=$3),false) AS cooling
      FROM auth_challenges WHERE email=$1 AND created_at>clock_timestamp()-interval '1 hour'
    `, [email,cooldown,purpose]);
    if (volume.cooling || volume.count >= resendLimit) {
      throw new HttpError(429, "Wait before requesting another code", "OTP_THROTTLED");
    }
    if (previousId) {
      const { rows: [old] } = await client.query(`
        SELECT purpose, draft, user_id FROM auth_challenges
        WHERE id=$1 AND email=$2 AND consumed_at IS NULL
          AND created_at>clock_timestamp()-interval '30 minutes' FOR UPDATE
      `, [previousId,email]);
      if (!old) throw new HttpError(400, "Start a new verification request", "OTP_INVALID");
      start = old;
    }
    if (purpose === "REGISTER" && await accountByEmail(client,email)) {
      throw new HttpError(409, "An account already uses this email", "EMAIL_IN_USE");
    }
    await client.query(`UPDATE auth_challenges SET consumed_at=clock_timestamp(),draft=NULL
      WHERE email=$1 AND purpose=$2 AND consumed_at IS NULL`, [email,purpose]);
    const id = randomUUID();
    const otp = String(randomInt(1000000)).padStart(6,"0");
    await client.query(`INSERT INTO auth_challenges(id,purpose,email,user_id,draft,otp_digest,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp()+$7*interval '1 second')`,
    [id,purpose,email,start.user_id ?? null,start.draft ?? null,otpDigest(id,otp),otpTtl]);
    return { id,otp,deliver: purpose !== "RESET" || Boolean(start.user_id) };
  });
  if (result.deliver) {
    const subject = purpose === "RESET" ? "RailwayX password reset code" : "RailwayX email verification code";
    const message = { to: email, subject,
      text: `Your RailwayX code is ${result.otp}. It expires in 5 minutes. If you did not request this code, you can ignore this message.` };
    if (purpose === "RESET") {
      // Keep the recovery response independent of SMTP latency and success.
      void notify(message);
    } else {
      try {
        await sendMail(message);
      } catch {
        throw new HttpError(503, "Code delivery is temporarily unavailable. Try again shortly.", "OTP_DELIVERY_FAILED");
      }
    }
  }
  return { challengeId: result.id, expiresIn: otpTtl, resendAfter: cooldown };
}

async function register({ name,email,password,phone }) {
  if (await accountByEmail(pool,email)) throw new HttpError(409, "An account already uses this email", "EMAIL_IN_USE");
  return issueChallenge(email, "REGISTER", { draft: { name,phone,passwordHash: await hashPassword(password) } });
}

async function resend(id) {
  const { rows: [row] } = await pool.query("SELECT email,purpose FROM auth_challenges WHERE id=$1 AND consumed_at IS NULL", [id]);
  if (!row) throw new HttpError(400, "Start a new verification request", "OTP_INVALID");
  return issueChallenge(row.email,row.purpose,null,id);
}

async function verifyChallenge(id, otp) {
  let result;
  try {
    result = await inTransaction(async client => {
      const { rows: [row] } = await client.query(`
        SELECT *, expires_at>clock_timestamp() AS current FROM auth_challenges WHERE id=$1 FOR UPDATE
      `, [id]);
      if (!row || row.consumed_at || row.attempts >= 5 || !row.current) return null;
      if (!timingSafeEqual(row.otp_digest,otpDigest(id,otp)) || (row.purpose === "RESET" && !row.user_id)) {
        await client.query("UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1", [id]);
        return null;
      }
      await client.query("UPDATE auth_challenges SET consumed_at=clock_timestamp(),draft=NULL WHERE id=$1", [id]);
      if (row.purpose === "REGISTER") {
        const { name,phone,passwordHash } = row.draft;
        const { rows: [user] } = await client.query(`
          INSERT INTO users(name,email,phone,password_hash,login_enabled,email_verified_at)
          VALUES($1,$2,$3,$4,true,clock_timestamp()) RETURNING ${profileFields}
        `, [name,row.email,phone,passwordHash]);
        return { user,welcome:true };
      }
      if (row.purpose === "VERIFY") {
        const { rows: [user] } = await client.query(`
          UPDATE users SET email_verified_at=coalesce(email_verified_at,clock_timestamp())
          WHERE id=$1 AND login_enabled RETURNING ${profileFields}
        `, [row.user_id]);
        return user ? { user } : null;
      }
      if (!(await client.query("SELECT 1 FROM users WHERE id=$1 AND login_enabled FOR UPDATE", [row.user_id])).rowCount) return null;
      const resetToken = opaqueToken();
      await client.query("DELETE FROM auth_reset_grants WHERE user_id=$1", [row.user_id]);
      await client.query(`INSERT INTO auth_reset_grants(token_hash,user_id,expires_at)
        VALUES($1,$2,clock_timestamp()+interval '5 minutes')`, [digest(resetToken),row.user_id]);
      return { resetToken };
    });
  } catch (error) {
    throw accountConflict(error);
  }
  if (!result) throw new HttpError(400, "The code is incorrect, expired or already used", "OTP_INVALID");
  if (result.welcome) await notify({ to: result.user.email, subject: "Welcome to RailwayX",
    text: "Your email is verified. You can now sign in to RailwayX and make demonstration reservations." });
  return result.resetToken ? { resetToken: result.resetToken, expiresIn: 300 } : { user: result.user };
}

async function login(email,password) {
  const account = await accountByEmail(pool,email);
  if (!await verifyPassword(password,account?.login_enabled ? account.password_hash : undefined)) {
    throw new HttpError(401, "Invalid email or password");
  }
  if (!account.email_verified_at) {
    return { verificationRequired:true, ...await issueChallenge(email,"VERIFY",{ user_id:account.id }) };
  }
  return inTransaction(async client => {
    const { rows: [user] } = await client.query(`
      SELECT ${profileFields} FROM users WHERE id=$1 AND password_hash=$2 AND login_enabled
        AND email_verified_at IS NOT NULL FOR SHARE
    `, [account.id,account.password_hash]);
    if (!user) throw new HttpError(401, "Invalid email or password");
    return { user, ...await createSession(client,user.id) };
  });
}

async function forgot(email) {
  const user = await accountByEmail(pool,email);
  return issueChallenge(email,"RESET",{ user_id:user?.login_enabled ? user.id : null });
}

async function reset(resetToken,password) {
  const tokenHash = digest(resetToken);
  const { rows: [grant] } = await pool.query(`SELECT user_id FROM auth_reset_grants
    WHERE token_hash=$1 AND expires_at>clock_timestamp()`, [tokenHash]);
  const invalid = () => new HttpError(400, "The password reset request is invalid or expired", "RESET_INVALID");
  if (!grant) throw invalid();
  const passwordHash = await hashPassword(password);
  const user = await inTransaction(async client => {
    const { rowCount } = await client.query("SELECT 1 FROM users WHERE id=$1 AND login_enabled FOR UPDATE", [grant.user_id]);
    if (!rowCount) throw invalid();
    const redeemed = await client.query(`DELETE FROM auth_reset_grants
      WHERE token_hash=$1 AND user_id=$2 AND expires_at>clock_timestamp()`, [tokenHash,grant.user_id]);
    if (!redeemed.rowCount) throw invalid();
    const { rows: [user] } = await client.query(`
      UPDATE users SET password_hash=$2,email_verified_at=coalesce(email_verified_at,clock_timestamp())
      WHERE id=$1 RETURNING email`, [grant.user_id,passwordHash]);
    await revokeAll(client,grant.user_id);
    return user;
  });
  await notify({ to:user.email,subject:"RailwayX password changed",
    text:"Your RailwayX password was changed and all existing sessions were signed out." });
}

async function getActiveProfile(userId, sessionId) {
  const { rows } = await pool.query(`SELECT ${profileFields} FROM users u
    WHERE u.id=$1 AND u.login_enabled AND u.email_verified_at IS NOT NULL
      AND EXISTS(SELECT 1 FROM auth_sessions s WHERE s.user_id=u.id AND s.id=$2
        AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())`, [userId,sessionId]);
  return rows[0];
}

async function updateProfile(userId, name, phone) {
  try {
    const { rows } = await pool.query(`UPDATE users SET name=$2,phone=$3 WHERE id=$1
      RETURNING ${profileFields}`, [userId,name,phone]);
    return rows[0];
  } catch (error) {
    throw accountConflict(error);
  }
}

async function changePassword(userId,currentPassword,newPassword) {
  const invalid = () => new HttpError(400,"Current password is incorrect","INVALID_CURRENT_PASSWORD");
  const { rows:[account] } = await pool.query("SELECT password_hash FROM users WHERE id=$1 AND login_enabled", [userId]);
  if (!await verifyPassword(currentPassword,account?.password_hash)) throw invalid();
  const passwordHash = await hashPassword(newPassword);
  const user = await inTransaction(async client => {
    const { rows:[row] } = await client.query(`UPDATE users SET password_hash=$2
      WHERE id=$1 AND password_hash=$3 AND login_enabled RETURNING email`, [userId,passwordHash,account.password_hash]);
    if (!row) throw invalid();
    await client.query("DELETE FROM auth_reset_grants WHERE user_id=$1", [userId]);
    await revokeAll(client,userId);
    return row;
  });
  await notify({ to:user.email,subject:"RailwayX password changed",
    text:"Your RailwayX password was changed and all existing sessions were signed out." });
}

module.exports = { register, resend, verifyChallenge, forgot, reset, login, getActiveProfile, updateProfile, changePassword };
