const express = require("express");
const path = require("node:path");
const stationsRoutes = require("./routes/stations.routes")
const trainsRoutes = require("./routes/trains.routes")
const trainSearchRoutes = require("./routes/trainSearch.routes");
const coachesRoutes = require("./routes/coaches.routes");
const seatsRoutes = require("./routes/seats.routes");
const journeysRoutes = require("./routes/journeys.routes");
const bookingsRoutes = require("./routes/bookings.routes");
const authRoutes = require("./routes/auth.routes");
const trackingRoutes = require("./routes/tracking.routes");
const { handleError, notFound } = require("./http");
const { requestTracing } = require("./middleware/requestTracing");
const { liveness, readiness } = require("./observability/health");
const config = require("./config/runtime");
const { headers, httpCors } = require("./middleware/security");
const { metricsView, metricsEnabled } = require("./observability/metricsRoute");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", config.trustedProxies.length ? config.trustedProxies : false);

app.use(requestTracing);
app.use(headers, httpCors);
app.use(express.json({ limit: config.jsonLimitBytes }));
function mount(prefix, router) {
  app.use(prefix, (req, res, next) => {
    req.logRouteBase = prefix;
    next();
  }, router);
}
mount("/api/auth", authRoutes);
mount("/api/tracking", trackingRoutes);
mount("/api/bookings", bookingsRoutes);
mount("/api/trains/search", trainSearchRoutes);
mount("/api/trains", trainsRoutes);
mount("/api/stations", stationsRoutes);
mount("/api/coaches", coachesRoutes);
mount("/api/seats", seatsRoutes);
mount("/api/journeys", journeysRoutes);
if (config.trackingDemoEnabled) {
  const demo = express.static(path.join(__dirname, "../public/tracking"));
  mount("/tracking", demo);
}
if (config.apiDocsEnabled) mount("/docs", require("./routes/docs.routes"));

app.get("/api/health", liveness);
app.get("/api/ready", readiness);
if (metricsEnabled) app.get("/api/metrics", metricsView);

app.use(notFound, handleError);

module.exports = app;
