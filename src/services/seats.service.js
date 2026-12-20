// const pool = require("../db/db");

// async function getSeatsByCoachId(coachId) {
//   const result = await pool.query(
//     `SELECT id, coach_id, seat_number, berth_type, seat_type
//      FROM seats
//      WHERE coach_id = $1
//      ORDER BY id`,
//     [coachId]
//   );

//   return result.rows;
// }


const pool = require("../db/db");

async function getSeatsByTrainAndCoach(trainId, coachId) {
  const result = await pool.query(
    `SELECT
       s.id,
       s.coach_id,
       s.seat_number,
       s.berth_type,
       s.seat_type
     FROM seats s
     JOIN coaches c ON c.id = s.coach_id
     JOIN trains t ON t.id=c.train_id
     WHERE c.train_id = $1
       AND c.id = $2
       AND t.catalog_visible
     ORDER BY s.id`,
    [trainId, coachId]
  );

  return result.rows;
}

module.exports = { getSeatsByTrainAndCoach };


// module.exports = { getSeatsByCoachId };
