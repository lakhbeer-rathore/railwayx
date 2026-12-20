
const pool = require("../db/db");

async function getAllStations(limit, offset, query = "") {
  const result = await pool.query(
    `SELECT id, code, name, city, state FROM stations
     WHERE catalog_visible AND ($3 = '' OR strpos(lower(code), lower($3)) > 0 OR strpos(lower(name), lower($3)) > 0)
     ORDER BY (upper(code) = upper($3)) DESC, name, id LIMIT $1 OFFSET $2`,
    [limit, offset, query]
  );

  return result.rows;
}

module.exports = { getAllStations };
