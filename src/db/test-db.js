
// const pool = require("./db");

// async function testConnection() {
//   try {
//     const result = await pool.query(
//       "SELECT current_database(), NOW()"
//     );

//     console.log("Database connected successfully!");
//     console.log("Database:", result.rows[0].current_database);
//     console.log("Time:", result.rows[0].now);
//   } catch (error) {
//     console.error("Database connection failed:");
//     console.error(error.message);
//   } finally {
//     await pool.end();
//   }
// }

// testConnection();



const pool = require("./db");

async function testConnection() {
  try {
    const result = await pool.query(
      "SELECT * FROM trains ORDER BY id"
    );

    console.table(result.rows);
  } catch (error) {
    console.error("Error:", error.message);
  } finally {
    await pool.end();
  }
}

testConnection();
