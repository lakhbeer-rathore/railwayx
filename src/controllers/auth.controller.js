const auth = require("../services/auth.service");
const { issueAccessToken, expiresIn } = require("../auth/tokens");
const sessions = require("../auth/sessions");
const { inTransaction } = require("../db/transaction");
const { HttpError } = require("../http");

function emailAddress(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 150 || !/^[^\s@\p{Cc}]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u.test(email)) {
    throw new HttpError(400, "Enter a valid email address");
  }
  return email;
}

function passwordValue(value, min) {
  if (typeof value !== "string" || [...value].length < min || Buffer.byteLength(value) > 256) {
    throw new HttpError(400, min === 1 ? "Enter your password" : "Use at least 12 characters and at most 256 UTF-8 bytes");
  }
  return value;
}

function validatedPassword(body) {
  const password = passwordValue(body?.password,12);
  if (body?.confirmPassword !== password) throw new HttpError(400, "Passwords must match");
  return password;
}

function personalDetails(body) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || /\p{Cc}/u.test(name) || [...name].length > 100) throw new HttpError(400, "Enter a name with 1 to 100 characters");
  const phone = typeof body?.phone === "string" ? body.phone.trim() : body?.phone;
  if (phone != null && phone !== "" && (typeof phone !== "string" || !/^\+?[0-9]{7,15}$/.test(phone))) {
    throw new HttpError(400, "Enter a mobile number with 7 to 15 digits");
  }
  if (Object.hasOwn(body, "role")) throw new HttpError(400, "This form does not accept a role");
  return { name,phone:phone || null };
}

function challengeId(body) {
  const id = body?.challengeId;
  if (!sessions.validUuid(id)) throw new HttpError(400, "Invalid verification request", "OTP_INVALID");
  return id;
}

function sessionResponse(res, data) {
  sessions.setCookie(res,data.refreshToken,data.expiresAt);
  return res.json({ success:true,data:{ user:data.user,accessToken:issueAccessToken(data.user.id,data.id),
    tokenType:"Bearer",expiresIn } });
}

async function register(req,res) {
  const data = await auth.register({ ...personalDetails(req.body),email:emailAddress(req.body?.email),
    password:validatedPassword(req.body) });
  return res.status(202).json({ success:true,data });
}

async function login(req,res) {
  const data = await auth.login(emailAddress(req.body?.email),passwordValue(req.body?.password,1));
  if (data.verificationRequired) return res.status(202).json({ success:true,data });
  return sessionResponse(res,data);
}

async function verify(req,res) {
  const otp = req.body?.otp;
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) throw new HttpError(400, "Enter the six-digit code");
  return res.json({ success:true,data:await auth.verifyChallenge(challengeId(req.body),otp) });
}

async function resend(req,res) {
  return res.status(202).json({ success:true,data:await auth.resend(challengeId(req.body)) });
}

async function forgot(req,res) {
  return res.status(202).json({ success:true,data:await auth.forgot(emailAddress(req.body?.email)) });
}

async function reset(req,res) {
  const token = req.body?.resetToken;
  if (!sessions.validToken(token)) throw new HttpError(400, "Invalid reset request", "RESET_INVALID");
  await auth.reset(token,validatedPassword(req.body));
  sessions.clearCookie(res);
  return res.status(204).end();
}

async function refresh(req,res) {
  sessions.protectCookie(req);
  const data = await sessions.rotateSession(sessions.readCookie(req));
  if (!data) throw new HttpError(401, "A valid refresh session is required");
  return sessionResponse(res,data);
}

async function logout(req,res) {
  sessions.protectCookie(req);
  await sessions.revokeToken(sessions.readCookie(req));
  sessions.clearCookie(res);
  return res.status(204).end();
}

async function logoutAll(req,res) {
  await inTransaction(async client => {
    await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
    await sessions.revokeAll(client,req.user.id);
  });
  sessions.clearCookie(res);
  return res.status(204).end();
}

function profile(req,res) {
  return res.json({ success:true,data:req.user });
}

async function updateProfile(req,res) {
  const { name,phone } = personalDetails(req.body);
  return res.json({ success:true,data:await auth.updateProfile(req.user.id,name,phone) });
}

async function changePassword(req,res) {
  await auth.changePassword(req.user.id,passwordValue(req.body?.currentPassword,1),validatedPassword(req.body));
  sessions.clearCookie(res);
  return res.status(204).end();
}

module.exports = { register,login,verify,resend,forgot,reset,refresh,logout,logoutAll,profile,updateProfile,changePassword };
