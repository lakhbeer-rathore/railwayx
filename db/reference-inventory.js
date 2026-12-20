const defaultTrains = "";

function templates() {
  const parsed = (process.env.REFERENCE_COACH_TEMPLATES || "SL:2x24,3A:2x24,2A:1x12")
    .split(",").map(value => /^(SL|3A|2A):([1-4])x([1-9]\d?)$/.exec(value.trim()));
  if (parsed.length !== 3 || parsed.some(match => !match || Number(match[3]) > 72) ||
      new Set(parsed.map(match => match[1])).size !== 3) {
    throw new Error("REFERENCE_COACH_TEMPLATES requires SL, 3A and 2A with 1–4 coaches and 1–72 berths each");
  }
  const prefixes = { SL: "S", "3A": "B", "2A": "A" };
  return parsed.flatMap(([, coachClass, count, capacity]) => Array.from({ length: Number(count) }, (_, index) =>
    [prefixes[coachClass] + (index + 1), coachClass, coachClass === "SL" ? "SLEEPER" : "AC", Number(capacity)]));
}

async function provisionReference(client, selectedNumbers) {
  const numbers = [...new Set(selectedNumbers || (process.env.REFERENCE_BOOKABLE_TRAINS ?? defaultTrains)
    .split(",").map(number => number.trim()).filter(Boolean))];
  if (numbers.length > (selectedNumbers ? 60 : 40) || numbers.some(number => !/^\d{1,8}$/.test(number))) {
    throw new Error("Invalid historical train selection");
  }
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(180024)");
    await client.query(`
      INSERT INTO coaches (train_id, coach_number, coach_class, coach_type, capacity)
      SELECT t.id, c->>0, c->>1, c->>2, (c->>3)::integer
      FROM trains t CROSS JOIN jsonb_array_elements($2::jsonb) AS c
      WHERE t.reference_number = ANY($1)
      ON CONFLICT (train_id, coach_number) DO NOTHING
    `, [numbers, JSON.stringify(templates())]);
    await client.query(`
      INSERT INTO seats (coach_id, seat_number, berth_type, seat_type)
      SELECT c.id, berth.number::text,
        (CASE WHEN c.coach_class = '2A' THEN ARRAY['LOWER','UPPER','LOWER','UPPER','SIDE LOWER','SIDE UPPER']
          ELSE ARRAY['LOWER','MIDDLE','UPPER','LOWER','MIDDLE','UPPER','SIDE LOWER','SIDE UPPER']
        END)[(berth.number - 1) % (CASE WHEN c.coach_class = '2A' THEN 6 ELSE 8 END) + 1],
        'BERTH'
      FROM coaches c JOIN trains t ON c.train_id = t.id
      CROSS JOIN LATERAL generate_series(1, c.capacity) AS berth(number)
      WHERE t.reference_number = ANY($1)
      ON CONFLICT (coach_id, seat_number) DO NOTHING
    `, [numbers]);
    const result = await client.query(`
      INSERT INTO train_journeys (train_id, journey_date, status, rac_capacity)
      SELECT t.id, (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date + days.n, 'SCHEDULED', 2
      FROM trains t CROSS JOIN generate_series(0, 29) AS days(n)
      WHERE t.reference_number = ANY($1)
      ON CONFLICT (train_id, journey_date) DO NOTHING
    `, [numbers]);
    const { rows } = await client.query("SELECT reference_number FROM trains WHERE reference_number = ANY($1) ORDER BY reference_number", [numbers]);
    await client.query("COMMIT");
    return { provisioned: rows.map(row => row.reference_number), journeysAdded: result.rowCount };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

module.exports = { provisionReference };
