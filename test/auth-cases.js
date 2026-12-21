// Auth cases share the isolated HTTP server and fixture with the reservation suite.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { test } = require("node:test");
const jwt = require("jsonwebtoken");

const invalidPasswords = ["rail1!x", "1234567!", "railway!", "railway1", "railway1 ",
  "rail1!" + "é".repeat(126)];

module.exports = function authCases({ request, jsonRequest, pool, getFixture, getOwnerToken, passenger, bookingRequest }) {
  const password = "rail1#! ";
  const resetPassword = "reset12!";
  const changedPassword = "change1!";
  const email = `auth-${crypto.randomBytes(8).toString("hex")}@example.invalid`;
  const registration = { name: "Second Rider", email, password, confirmPassword: password };
  const codes = new Map();
  require("../src/mail/transport").setTestSender(async ({ to, text }) => {
    const otp = /code is (\d{6})/.exec(text)?.[1];
    if (otp) codes.set(to, otp);
  });
  const verify = (challengeId, address, status = 200, otp = codes.get(address)) =>
    request("/auth/verify", status, jsonRequest({ challengeId, otp }));
  let user;
  let token;

  function publicProfile(data) {
    assert.deepEqual(Object.keys(data).sort(), ["created_at", "email", "email_verified_at", "id", "name", "phone", "role"]);
  }

  test("registration normalizes email, stores a hash, and exposes only a public profile", async () => {
    const response = await request("/auth/register", 202,
      jsonRequest({ ...registration, email: ` ${email.toUpperCase()} ` }));
    assert.equal(response.data.otp, undefined);
    assert.equal((await pool.query("SELECT id FROM users WHERE email=$1", [email])).rowCount, 0);
    user = (await verify(response.data.challengeId, email)).data.user;
    await verify(response.data.challengeId, email, 400);
    publicProfile(user);
    assert.equal(user.email, email);
    assert.equal(user.role, "USER");
    const result = await pool.query("SELECT password_hash, login_enabled FROM users WHERE id = $1", [user.id]);
    assert.match(result.rows[0].password_hash, /^scrypt-v1:[0-9a-f]{32}:[0-9a-f]{64}$/);
    assert.equal(result.rows[0].login_enabled, true);
  });

  test("case-variant duplicate registrations return 409 and concurrent registration has one winner", async () => {
    await request("/auth/register", 409, jsonRequest({ ...registration, email: email.toUpperCase() }));
    const competing = { ...registration, email: `race-${email}` };
    const result = await Promise.allSettled([
      request("/auth/register", 202, jsonRequest(competing)),
      request("/auth/register", 202, jsonRequest(competing)),
    ]);
    assert.equal(result.filter(entry => entry.status === "fulfilled").length, 1);
    assert.equal(result.find(entry => entry.status === "rejected").reason.actual, 429);
    await verify(result.find(entry => entry.status === "fulfilled").value.data.challengeId, competing.email);
    const saved = await pool.query("SELECT id FROM users WHERE email = $1", [competing.email]);
    assert.equal(saved.rowCount, 1);
  });

  test("invalid registration and attempted ADMIN self-assignment are rejected", async () => {
    for (const invalid of [{ name: " " }, { email: "invalid" }, { confirmPassword: "mismatch" }, { role: "ADMIN" }]) {
      await request("/auth/register", 400, jsonRequest({ ...registration, ...invalid }));
    }
    for (const password of invalidPasswords) {
      await request("/auth/register", 400, jsonRequest({ ...registration, password, confirmPassword: password }));
    }
  });

  test("login and profile work without disclosing password hashes", async () => {
    const { data } = await request("/auth/login", 200, jsonRequest({ email: email.toUpperCase(), password }));
    token = data.accessToken;
    assert.equal(data.expiresIn, 900);
    assert.equal(data.tokenType, "Bearer");
    publicProfile(data.user);
    assert.equal(data.user.id, user.id);
    const result = await request("/auth/me", 200, undefined, token);
    publicProfile(result.data);
    assert.equal(result.data.id, user.id);
    assert.equal(result.data.role, "USER");
    await request("/auth/login", 401, jsonRequest({ email, password: password.trim() }));
  });

  test("unknown, wrong-password and disabled legacy logins share a generic 401 response", async () => {
    const legacyEmail = `legacy-${email}`;
    await pool.query("INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)",
      ["Legacy fixture", legacyEmail, "unusable-old-placeholder"]);
    for (const [loginEmail, suppliedPassword] of [[email, "incorrect"], [`missing-${email}`, password],
      [legacyEmail, password]]) {
      const { requestId, ...error } = await request("/auth/login", 401, jsonRequest({
        email: loginEmail, password: suppliedPassword,
      }));
      assert.match(requestId, /^[a-f0-9-]{36}$/);
      assert.deepEqual(error, { success: false, code: "UNAUTHENTICATED", message: "Invalid email or password" });
    }
    await request("/auth/register", 409, jsonRequest({ ...registration, email: legacyEmail }));
  });

  test("missing, forged, expired and claim-invalid JWTs cannot access protected routes", async () => {
    const fixture = getFixture();
    await request("/auth/me", 401);
    await request("/auth/me", 401, undefined, "not-a-jwt");
    const signer = Buffer.from(process.env.JWT_SECRET, "hex");
    const claims = { algorithm: "HS256", subject: String(user.id), issuer: "railwayx", audience: "railwayx-api" };
    for (const invalid of [
      jwt.sign({}, crypto.randomBytes(32), { ...claims, expiresIn: 60 }),
      jwt.sign({}, signer, { ...claims, expiresIn: -1 }),
      jwt.sign({}, signer, { ...claims, algorithm: "HS384", expiresIn: 60 }),
      jwt.sign({}, signer, { ...claims, audience: "other", expiresIn: 60 }),
      jwt.sign({}, signer, { ...claims, issuer: "other", expiresIn: 60 }),
      jwt.sign({}, signer, claims),
    ]) {
      await request("/auth/me", 401, undefined, invalid);
    }
    await request("/bookings", 401, bookingRequest([passenger(fixture.seats[0])]), null);
    for (const path of ["/bookings", "/bookings/1", "/bookings/pnr/ABCDEFGHIJ"]) {
      await request(path, 401, undefined, null);
    }
    for (const action of ["confirm", "cancel"]) {
      await request(`/bookings/1/${action}`, 401, { method: "PATCH" }, null);
    }
  });

  test("current database role controls role gates and disabled accounts lose protected access", async () => {
    await request("/test-admin", 403, undefined, token);
    await pool.query("UPDATE users SET role = 'ADMIN' WHERE id = $1", [user.id]);
    await request("/test-admin", 200, undefined, token);
    const ownerHistory = await request("/bookings?limit=1", 200);
    await request(`/bookings/${ownerHistory.data[0].id}`, 404, undefined, token);
    await pool.query("UPDATE users SET role = 'USER' WHERE id = $1", [user.id]);
    await request("/test-admin", 403, undefined, token);
    await pool.query("UPDATE users SET login_enabled = false WHERE id = $1", [user.id]);
    try {
      await request("/auth/me", 401, undefined, token);
    } finally {
      await pool.query("UPDATE users SET login_enabled = true WHERE id = $1", [user.id]);
    }
  });

  test("booking ownership comes from the JWT and protects ID, PNR and transitions", async () => {
    const fixture = getFixture();
    const { data: booking } = await request("/bookings", 201,
      bookingRequest([passenger(fixture.seats[0])], fixture.journeys[1], { userId: fixture.userId }), token);
    assert.equal(booking.user_id, user.id);
    for (const path of [`/bookings/${booking.id}`, `/bookings/pnr/${booking.pnr}`]) {
      const { requestId, ...denied } = await request(path, 404, undefined, getOwnerToken());
      assert.match(requestId, /^[a-f0-9-]{36}$/);
      assert.deepEqual(denied, { success: false, code: "NOT_FOUND", message: "Booking not found" });
      assert.equal((await request(path, 200, undefined, token)).data.id, booking.id);
    }
    for (const action of ["confirm", "cancel"]) {
      await request(`/bookings/${booking.id}/${action}`, 404, { method: "PATCH" }, getOwnerToken());
    }
    assert.equal((await request(`/bookings/${booking.id}`, 200, undefined, token)).data.booking_status, "PENDING");
    await request(`/bookings/${booking.id}/confirm`, 200, { method: "PATCH" }, token);
    await request(`/bookings/${booking.id}/cancel`, 200, { method: "PATCH" }, token);
  });

  test("booking history is owner-only and paginated by descending ID", async () => {
    const other = await request("/bookings", 200, undefined, token);
    assert.equal(other.data.length, 1);
    assert.equal(other.data[0].user_id, user.id);
    assert.equal(other.data[0].passengers, undefined);
    assert.equal(other.nextBeforeId, null);
    const first = await request("/bookings?limit=2", 200);
    assert.equal(first.data.length, 2);
    assert.equal(first.nextBeforeId, first.data[1].id);
    const next = await request(`/bookings?limit=2&beforeId=${first.nextBeforeId}`, 200);
    assert.ok(next.data.length > 0);
    const fixture = getFixture();
    assert.ok([...first.data, ...next.data].every(row => row.user_id === fixture.userId));
    assert.ok(next.data.every(row => row.id < first.nextBeforeId));
    await request("/bookings?limit=51", 400);
    await request("/bookings?beforeId=0", 400);
  });

  test("OTP attempts, cooldown, resend, expiry and legacy verification are enforced", async () => {
    const address = `resend-${email}`;
    const created = (await request("/auth/register", 202, jsonRequest({ ...registration, email: address }))).data;
    const resend = () => jsonRequest({ challengeId: created.challengeId });
    await request("/auth/resend", 429, resend());
    const valid = codes.get(address);
    const incorrect = valid === "000000" ? "000001" : "000000";
    for (let attempt = 0; attempt < 5; attempt++) await verify(created.challengeId, address, 400, incorrect);
    await verify(created.challengeId, address, 400, valid);
    await pool.query("UPDATE auth_challenges SET created_at=clock_timestamp()-interval '65 seconds' WHERE id=$1", [created.challengeId]);
    const next = (await request("/auth/resend", 202, resend())).data;
    assert.notEqual(next.challengeId, created.challengeId);
    await verify(created.challengeId, address, 400);
    await pool.query("UPDATE auth_challenges SET expires_at=clock_timestamp() WHERE id=$1", [next.challengeId]);
    await verify(next.challengeId, address, 400);
    await pool.query("UPDATE users SET email_verified_at=NULL WHERE id=$1", [user.id]);
    const login = (await request("/auth/login", 202, jsonRequest({ email,password }))).data;
    assert.equal(login.verificationRequired, true);
    assert.equal(login.accessToken, undefined);
    await verify(login.challengeId,email);
  });

  test("refresh rotates cookies, requires CSRF protection and logout revokes bearer access", async () => {
    const login = await request("/auth/login", 200, { ...jsonRequest({ email,password }), captureHeaders:true });
    const header = login.headers.get("Set-Cookie");
    assert.match(header, /HttpOnly.*SameSite=Strict/i);
    assert.match(header, /Path=\/api\/auth/i);
    const cookie = header.split(";")[0];
    const post = value => ({ method:"POST",headers:{ Cookie:value,"X-RailwayX-CSRF":"1" },captureHeaders:true });
    await request("/auth/refresh",403,{ method:"POST",headers:{ Cookie:cookie } });
    const rotated = await request("/auth/refresh",200,post(cookie));
    const next = rotated.headers.get("Set-Cookie").split(";")[0];
    assert.notEqual(next,cookie);
    await request("/auth/refresh",401,post(cookie));
    await request("/auth/logout",204,post(next));
    await request("/auth/me",401,undefined,rotated.body.data.accessToken);
  });

  test("password reset is single use and invalidates every existing session", async () => {
    const forgotten = (await request("/auth/forgot",202,jsonRequest({ email }))).data;
    const missing = (await request("/auth/forgot",202,jsonRequest({ email:`missing-${email}` }))).data;
    assert.deepEqual(Object.keys(forgotten).sort(),Object.keys(missing).sort());
    assert.equal(forgotten.otp,undefined);
    const { resetToken } = (await verify(forgotten.challengeId,email)).data;
    const resetBody = (password, confirmPassword = password) => jsonRequest({ resetToken, password, confirmPassword });
    for (const password of invalidPasswords) await request("/auth/reset", 400, resetBody(password));
    await request("/auth/reset", 400, resetBody(resetPassword, "mismatch"));
    const body = resetBody(resetPassword);
    await request("/auth/reset",204,body);
    await request("/auth/reset",400,body);
    await request("/auth/me",401,undefined,token);
    await request("/auth/login",401,jsonRequest({ email,password }));
    await request("/auth/login",200,jsonRequest({ email,password:resetPassword }));
  });

  test("profile changes preserve verified email and password change requires the current password", async () => {
    const currentPassword = resetPassword;
    const { data } = await request("/auth/login",200,jsonRequest({ email,password:currentPassword }));
    const edited = await request("/auth/me",200,{ ...jsonRequest({ name:"Edited synthetic name",phone:null }),method:"PATCH" },data.accessToken);
    assert.equal(edited.data.name,"Edited synthetic name");
    assert.equal(edited.data.email,email);
    assert.ok(edited.data.email_verified_at);
    const update = (old, password = changedPassword, confirmPassword = password) =>
      jsonRequest({ currentPassword:old, password, confirmPassword });
    for (const password of invalidPasswords) {
      await request("/auth/password",400,update(currentPassword,password),data.accessToken);
    }
    await request("/auth/password",400,update(currentPassword,changedPassword,"mismatch"),data.accessToken);
    await request("/auth/password",400,update("wrong"),data.accessToken);
    await request("/auth/password",204,update(currentPassword),data.accessToken);
    await request("/auth/me",401,undefined,data.accessToken);
    await request("/auth/login",200,jsonRequest({ email,password:changedPassword }));
  });
};
