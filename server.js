require("dotenv").config();

const app = require("./src/app");
const { startExpiryWorker } = require("./src/services/holds.service");

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(`RailwayX server running on port ${PORT}`);
  server.once("close", startExpiryWorker());
});
