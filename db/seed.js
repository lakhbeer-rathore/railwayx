const { randomBytes, randomInt } = require("node:crypto");
const { hashPassword } = require("../src/auth/passwords");

async function seed(client, { password } = {}) {
  const suffix = randomBytes(4).toString("hex").toUpperCase();
  const from = `A${suffix}`;
  const via = `B${suffix}`;
  const to = `C${suffix}`;
  const dates = ["2030-03-01", "2030-03-02"];
  const email = `rider-${suffix.toLowerCase()}@example.invalid`;
  const passwordHash = password ? await hashPassword(password) : "disabled-fixture";
  const ids = async (sql, values) => (await client.query(sql, values)).rows.map(row => row.id);

  await client.query("BEGIN");
  try {
    const [userId] = await ids(`INSERT INTO users (name, email, password_hash, login_enabled, email_verified_at)
      VALUES ('Synthetic Rider', $1, $2, $3, CASE WHEN $3 THEN now() END) RETURNING id`, [email, passwordHash, Boolean(password)]);
    const [source, middle, destination] = await ids(`INSERT INTO stations (code, name, city, state)
      VALUES ($1, 'Synthetic Origin', 'Example City', 'Example State'),
             ($2, 'Synthetic Junction', 'Example City', 'Example State'),
             ($3, 'Synthetic Terminus', 'Example City', 'Example State') RETURNING id`, [from, via, to]);
    const trainNumber = randomInt(100000, 2000000000);
    const [train, otherTrain] = await ids(`INSERT INTO trains (train_number, name, type)
      VALUES ($1, 'Synthetic Express', 'EXPRESS'), ($2, 'Synthetic Local', 'LOCAL') RETURNING id`,
    [trainNumber, trainNumber + 1]);
    await client.query(`INSERT INTO train_stations
      (train_id, station_id, sequence, arrival_time, departure_time, arrival_day, departure_day)
      VALUES ($1, $2, 1, NULL, '22:00', 0, 0), ($1, $3, 2, '01:00', '01:10', 1, 1),
             ($1, $4, 3, '04:00', NULL, 1, 1)`, [train, source, middle, destination]);
    const [coach, secondCoach, otherClass, foreignCoach] = await ids(`INSERT INTO coaches
      (train_id, coach_number, coach_class, coach_type, capacity)
      VALUES ($1, 'S1', 'SL', 'SLEEPER', 10), ($1, 'S2', 'SL', 'SLEEPER', 1),
             ($1, 'B1', '3A', 'AC', 1), ($2, 'S1', 'SL', 'SLEEPER', 1) RETURNING id`, [train, otherTrain]);
    const seats = await ids(`INSERT INTO seats (coach_id, seat_number, seat_type)
      SELECT $1, n::text, 'BERTH' FROM generate_series(1, 10) AS n ORDER BY n RETURNING id`, [coach]);
    const [, acSeat, foreignSeat] = await ids(`INSERT INTO seats (coach_id, seat_number, seat_type)
      VALUES ($1, '1', 'BERTH'), ($2, '1', 'BERTH'), ($3, '1', 'BERTH') RETURNING id`,
    [secondCoach, otherClass, foreignCoach]);
    const journeys = await ids(`INSERT INTO train_journeys (train_id, journey_date, status)
      VALUES ($1, $2, 'SCHEDULED'), ($1, $3, 'SCHEDULED'), ($1, DATE '2030-03-03', 'CANCELLED') RETURNING id`,
    [train, ...dates]);

    await client.query("COMMIT");
    return { userId, email, from, via, to, dates, train, coach, secondCoach, foreignCoach, foreignSeat, acSeat, seats, journeys };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

module.exports = { seed };
