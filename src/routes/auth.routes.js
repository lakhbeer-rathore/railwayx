const express = require("express");
const auth = require("../controllers/auth.controller");
const { authenticate } = require("../middleware/auth");
const { rateLimit } = require("../middleware/rateLimit");

const router = express.Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.post("/register", rateLimit("register"), auth.register);
router.post("/login", rateLimit("login"), auth.login);
router.post("/verify", rateLimit("otp"), auth.verify);
router.post("/resend", rateLimit("otp"), auth.resend);
router.post("/forgot", rateLimit("otp"), auth.forgot);
router.post("/reset", rateLimit("otp"), auth.reset);
router.post("/refresh", rateLimit("refresh"), auth.refresh);
router.post("/logout", auth.logout);
router.post("/logout-all", authenticate, auth.logoutAll);
router.get("/me", authenticate, auth.profile);
router.patch("/me", authenticate, auth.updateProfile);
router.post("/password", authenticate, rateLimit("login"), auth.changePassword);

module.exports = router;
