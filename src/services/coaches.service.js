
const pool = require("../db/db");

async function getCoachesByTrainId(trainId) {
  const result = await pool.query(
    `SELECT id, train_id, coach_number, coach_class,
            coach_type, capacity
     FROM coaches
     WHERE train_id = $1
     ORDER BY coach_number`,
    [trainId]
  );

  return result.rows;
}

module.exports = { getCoachesByTrainId };
