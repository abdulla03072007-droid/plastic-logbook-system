const Admin = require("../models/Admin");
const Customer = require("../models/Customer");
const Product = require("../models/Product");
const Purchase = require("../models/Purchase");
const Payment = require("../models/Payment");
const AiMemory = require("../models/AiMemory");
const AIChatHistory = require("../models/AIChatHistory");

// GET ALL TENANTS (Admins)
exports.getTenants = async (req, res) => {
  try {
    const tenants = await Admin.find().select("-password").sort({ createdAt: -1 });

    // Enhance with basic stats
    const tenantsWithStats = await Promise.all(
      tenants.map(async (tenant) => {
        const customerCount = await Customer.countDocuments({ adminId: tenant._id });
        const productCount = await Product.countDocuments({ adminId: tenant._id });
        const purchaseCount = await Purchase.countDocuments({ adminId: tenant._id });
        const paymentCount = await Payment.countDocuments({ adminId: tenant._id });

        return {
          ...tenant.toObject(),
          stats: {
            customers: customerCount,
            products: productCount,
            purchases: purchaseCount,
            payments: paymentCount,
          }
        };
      })
    );

    return res.status(200).json({
      success: true,
      tenants: tenantsWithStats
    });
  } catch (error) {
    console.error("Error fetching tenants:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// INITIAL SETUP: Make current user super admin IF NONE EXISTS
exports.setupSuperAdmin = async (req, res) => {
  try {
    const superAdminCount = await Admin.countDocuments({ isSuperAdmin: true });
    
    if (superAdminCount > 0) {
      return res.status(403).json({
        success: false,
        message: "A Super Admin already exists. Setup is locked."
      });
    }

    const admin = await Admin.findByIdAndUpdate(
      req.admin.id,
      { isSuperAdmin: true },
      { new: true }
    ).select("-password");

    return res.status(200).json({
      success: true,
      message: "You are now the Super Admin.",
      admin
    });
  } catch (error) {
    console.error("Error setting up super admin:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// DELETE TENANT
exports.deleteTenant = async (req, res) => {
  try {
    const { id } = req.params;

    // Prevent self-deletion
    if (id === req.admin.id) {
      return res.status(400).json({
        success: false,
        message: "You cannot delete your own Super Admin account."
      });
    }

    const tenant = await Admin.findById(id);
    if (!tenant) {
      return res.status(404).json({
        success: false,
        message: "Tenant not found"
      });
    }

    // Delete associated data across all tenant collections
    await Promise.all([
      Customer.deleteMany({ adminId: id }),
      Product.deleteMany({ adminId: id }),
      Purchase.deleteMany({ adminId: id }),
      Payment.deleteMany({ adminId: id }),
      AiMemory.deleteMany({ adminId: id }),
      AIChatHistory.deleteMany({ adminId: id }),
    ]);

    await Admin.findByIdAndDelete(id);

    return res.status(200).json({
      success: true,
      message: "Tenant and all associated data removed successfully."
    });
  } catch (error) {
    console.error("Error deleting tenant:", error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// RESET TENANT PASSWORD
exports.resetTenantPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body || {};

    if (!newPassword || typeof newPassword !== "string" || newPassword.trim().length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters.",
      });
    }

    const tenant = await Admin.findById(id);
    if (!tenant) {
      return res.status(404).json({
        success: false,
        message: "Tenant not found.",
      });
    }

    tenant.password = newPassword.trim();
    await tenant.save();

    return res.status(200).json({
      success: true,
      message: `Password reset for "${tenant.username}".`,
    });
  } catch (error) {
    console.error("Error resetting tenant password:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// GET READ-ONLY TENANT STORE OVERVIEW
exports.getTenantOverview = async (req, res) => {
  try {
    const { id } = req.params;
    const tenant = await Admin.findById(id).select("-password").lean();
    if (!tenant) {
      return res.status(404).json({
        success: false,
        message: "Tenant not found.",
      });
    }

    const [products, customers, recentPayments, recentPurchases] = await Promise.all([
      Product.find({ adminId: id }).sort({ createdAt: -1 }).limit(50).lean(),
      Customer.find({ adminId: id }).sort({ totalDue: -1, createdAt: -1 }).limit(50).lean(),
      Payment.find({ adminId: id }).sort({ createdAt: -1 }).limit(20).lean(),
      Purchase.find({ adminId: id }).sort({ createdAt: -1 }).limit(20).lean(),
    ]);

    const totalPendingDue = customers.reduce((sum, c) => sum + Math.max(0, Number(c.totalDue || 0)), 0);

    return res.status(200).json({
      success: true,
      tenant,
      summary: {
        productCount: products.length,
        customerCount: customers.length,
        paymentCount: recentPayments.length,
        purchaseCount: recentPurchases.length,
        totalPendingDue,
      },
      products,
      customers,
      recentPayments,
      recentPurchases,
    });
  } catch (error) {
    console.error("Error fetching tenant overview:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
