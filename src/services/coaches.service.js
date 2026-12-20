
const pool = require("../db/db");

async function getCoachesByTrainId(trainId) {
  const result = await pool.query(
    `SELECT c.id, c.train_id, c.coach_number, c.coach_class,
            c.coach_type, c.capacity
     FROM coaches c JOIN trains t ON t.id=c.train_id
     WHERE c.train_id = $1 AND t.catalog_visible
     ORDER BY coach_number`,
    [trainId]
  );

  return result.rows;
}

module.exports = { getCoachesByTrainId };
