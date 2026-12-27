const express = require("express");
const router = express.Router();
const {
  login,
  register,
  getCurrentAdmin,
  updateProfile,
  forgotPassword,
  resetPassword,
} = require("../controllers/authController");
const authMiddleware = require("../middleware/authMiddleware");
const { createRateLimiter } = require("../middleware/security");

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyPrefix: "auth",
  message: "Too many authentication attempts. Please try again in 15 minutes.",
});

// @route   POST /api/auth/register
router.post("/register", authLimiter, register);

// @route   POST /api/auth/login
router.post("/login", authLimiter, login);

// @route   POST /api/auth/forgot-password
router.post("/forgot-password", authLimiter, forgotPassword);

// @route   POST /api/auth/reset-password
router.post("/reset-password", authLimiter, resetPassword);

// @route   GET /api/auth/me
router.get("/me", authMiddleware, getCurrentAdmin);

// @route   PUT /api/auth/profile
router.put("/profile", authMiddleware, updateProfile);

module.exports = router;