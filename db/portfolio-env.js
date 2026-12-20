const { isolatedConfig, localDemoMode } = require("./setup");

// Protect local portfolio startup from a database override in an older terminal.
process.env.DB_NAME = isolatedConfig(localDemoMode()).database;
