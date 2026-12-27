const jwt = require("jsonwebtoken");
const Admin = require("../models/Admin");

const authMiddleware = (req, res, next) => {
  console.log(`Auth Middleware: ${req.method} ${req.path}`);
  try {
    const token = req.headers.authorization?.split(" ")[1];

    if (!token) {
      console.log("No token provided");
      return res.status(401).json({
        success: false,
        message: "No token provided. Please login."
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    console.log("Token decoded successfully:", decoded.id);

    const requestedTenantId = String(req.headers?.["x-tenant-id"] || "").trim();
    if (requestedTenantId && requestedTenantId !== String(decoded.id)) {
      if (!/^[a-f\d]{24}$/i.test(requestedTenantId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid tenant identifier.",
        });
      }

      return Promise.all([
        Admin.findById(decoded.id).select("isSuperAdmin").lean(),
        Admin.findById(requestedTenantId).select("_id username").lean(),
      ])
        .then(([caller, targetTenant]) => {
          if (!caller || !caller.isSuperAdmin) {
            return res.status(403).json({
              success: false,
              message: "Super Admin privileges required for store switching.",
            });
          }
          if (!targetTenant) {
            return res.status(404).json({
              success: false,
              message: "Target store account not found.",
            });
          }
          req.admin = {
            ...decoded,
            id: String(targetTenant._id),
            actorId: String(decoded.id),
            isImpersonating: true,
          };
          return next();
        })
        .catch((err) => {
          console.error("Tenant switch verification error:", err.message);
          return res.status(500).json({
            success: false,
            message: "Server error verifying store access.",
          });
        });
    }

    req.admin = decoded;
    next();
  } catch (error) {
    console.error("JWT Verification Failed:", error.message);
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token"
    });
  }
};

module.exports = authMiddleware;
