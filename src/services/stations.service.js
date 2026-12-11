
const pool = require("../db/db");

async function getAllStations() {
  const result = await pool.query(
    "SELECT id, code, name, city, state FROM stations ORDER BY name"
  );

  return result.rows;
}

module.exports = { getAllStations };
