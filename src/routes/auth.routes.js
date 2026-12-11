const express = require("express");
const auth = require("../controllers/auth.controller");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.post("/register", auth.register);
router.post("/login", auth.login);
router.get("/me", authenticate, auth.profile);

module.exports = router;
