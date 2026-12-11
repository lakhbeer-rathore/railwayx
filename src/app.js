const express = require("express");
const stationsRoutes = require("./routes/stations.routes")
const trainsRoutes = require("./routes/trains.routes")
const trainSearchRoutes = require("./routes/trainSearch.routes");
const coachesRoutes = require("./routes/coaches.routes");
const seatsRoutes = require("./routes/seats.routes");
const journeysRoutes = require("./routes/journeys.routes");
const bookingsRoutes = require("./routes/bookings.routes");
const authRoutes = require("./routes/auth.routes");
const { handleError } = require("./http");

const app = express();

app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/bookings", bookingsRoutes);
app.use("/api/trains/search",trainSearchRoutes);
app.use("/api/trains",trainsRoutes);
app.use("/api/stations", stationsRoutes);
app.use("/api/coaches",coachesRoutes);
app.use("/api/seats",seatsRoutes);
app.use("/api/journeys",journeysRoutes);


app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "RailwayX backend is running",
  });
});

app.use(handleError);

module.exports = app;
