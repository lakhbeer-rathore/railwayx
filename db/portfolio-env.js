const { isolatedConfig } = require("./setup");

// Protect local portfolio startup from a database override in an older terminal.
process.env.DB_NAME = isolatedConfig("reservation").database;
process.env.REDIS_NAMESPACE = "railwayx:reservation:local";
