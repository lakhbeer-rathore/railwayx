const auth = require("../services/auth.service");
const { issueAccessToken, expiresIn } = require("../auth/tokens");
const { HttpError } = require("../http");

function credentials(body, minBytes) {
  const { email, password } = body ?? {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (normalizedEmail.length > 150 ||
      !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(normalizedEmail) ||
      typeof password !== "string" || Buffer.byteLength(password) < minBytes ||
      Buffer.byteLength(password) > 256) {
    throw new HttpError(400, "Valid email and password are required");
  }
  return { email: normalizedEmail, password };
}

async function register(req, res) {
  const { email, password } = credentials(req.body, 12);
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  if (!name || name.includes("\u0000") || [...name].length > 100) {
    throw new HttpError(400, "Name must contain 1–100 characters");
  }
  if (Object.hasOwn(req.body, "role")) throw new HttpError(400, "Registration does not accept a role");

  const data = await auth.register({ name, email, password });
  return res.status(201).json({ success: true, data });
}

async function login(req, res) {
  const { email, password } = credentials(req.body, 1);
  const user = await auth.login(email, password);
  return res.json({
    success: true, data: { user, accessToken: issueAccessToken(user.id), tokenType: "Bearer", expiresIn },
  });
}

function profile(req, res) {
  return res.json({ success: true, data: req.user });
}

module.exports = { register, login, profile };
