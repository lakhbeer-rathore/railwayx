
const pool = require("../db/db");

async function getAllStations(limit, offset) {
  const result = await pool.query(
    "SELECT id, code, name, city, state FROM stations ORDER BY name, id LIMIT $1 OFFSET $2",
    [limit, offset]
  );

  return result.rows;
}

module.exports = { getAllStations };
