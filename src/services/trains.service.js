const pool = require("../db/db");

async function getAllTrains(limit, offset) {
  const result = await pool.query(
    `SELECT id, train_number, reference_number, name, type, speed,
       CASE WHEN reference_number IS NULL THEN running_days ELSE ARRAY[]::integer[] END AS running_days
     FROM trains
     ORDER BY train_number LIMIT $1 OFFSET $2`,
    [limit, offset]
  );

  return result.rows;
}

async function getTrainById(id) {
  const result = await pool.query(
    `SELECT id, train_number, reference_number, name, type, speed,
       CASE WHEN reference_number IS NULL THEN running_days ELSE ARRAY[]::integer[] END AS running_days
     FROM trains
     WHERE id = $1`,
    [id]
  );

  return result.rows[0] || null;
}

module.exports = { getAllTrains,getTrainById };
