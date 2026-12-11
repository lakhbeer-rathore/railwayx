// Auth cases share the isolated HTTP server and fixture with the reservation suite.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { test } = require("node:test");
const jwt = require("jsonwebtoken");

module.exports = function authCases({ request, jsonRequest, pool, getFixture, getOwnerToken, passenger, bookingRequest }) {
  const password = crypto.randomBytes(24).toString("hex");
  const email = `auth-${crypto.randomBytes(8).toString("hex")}@example.invalid`;
  const registration = { name: "Second Rider", email, password };
  let user;
  let token;

  function publicProfile(data) {
    assert.deepEqual(Object.keys(data).sort(), ["created_at", "email", "id", "name", "role"]);
  }

  test("registration normalizes email, stores a hash, and exposes only a public profile", async () => {
    const response = await request("/auth/register", 201,
      jsonRequest({ ...registration, email: ` ${email.toUpperCase()} ` }));
    user = response.data;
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
      request("/auth/register", 201, jsonRequest(competing)),
      request("/auth/register", 201, jsonRequest(competing)),
    ]);
    assert.equal(result.filter(entry => entry.status === "fulfilled").length, 1);
    assert.equal(result.find(entry => entry.status === "rejected").reason.actual, 409);
    const saved = await pool.query("SELECT id FROM users WHERE email = $1", [competing.email]);
    assert.equal(saved.rowCount, 1);
  });

  test("invalid registration and attempted ADMIN self-assignment are rejected", async () => {
    for (const invalid of [{ name: " " }, { email: "invalid" }, { password: "short" },
      { password: "x".repeat(257) }, { role: "ADMIN" }]) {
      await request("/auth/register", 400, jsonRequest({ ...registration, ...invalid }));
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
};
