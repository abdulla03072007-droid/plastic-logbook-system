const Admin = require("../models/Admin");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { validateEmail, validateMeaningfulText, validateMobileNumber, validateUpiId } = require("../utils/validation");

// Generate JWT Token
const generateToken = (adminId) => {
  return jwt.sign({ id: adminId }, process.env.JWT_SECRET, {
    expiresIn: "7d"
  });
};

// LOGIN
exports.login = async (req, res) => {
  try {
    const { username, password } = req.body;

    // Validate input
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required"
      });
    }

    // Find admin
    const admin = await Admin.findOne({ username });

    if (!admin) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }

    // Check password
    const isPasswordValid = await admin.matchPassword(password);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }

    // Generate token
    const token = generateToken(admin._id);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      admin: {
        id: admin._id,
        username: admin.username,
        email: admin.email,
        isSuperAdmin: admin.isSuperAdmin,
        shopName: admin.shopName || "",
        phoneNumber: admin.phoneNumber || "",
        shopAddress: admin.shopAddress || "",
        gstin: admin.gstin || "",
        upiId: admin.upiId || "",
      }
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// REGISTER
exports.register = async (req, res) => {
  try {
    const { username, password, email } = req.body;

    // Validate input
    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required"
      });
    }

    const userCheck = validateMeaningfulText(username, "Username", { minLen: 3, minLetters: 2 });
    if (!userCheck.valid) {
      return res.status(400).json({ success: false, message: userCheck.message });
    }
    const emailCheck = validateEmail(email, { required: false });
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, message: emailCheck.message });
    }

    // Check if admin exists
    const existingAdmin = await Admin.findOne({ username: userCheck.value });

    if (existingAdmin) {
      return res.status(400).json({
        success: false,
        message: "Username already exists"
      });
    }

    // Create new admin
    const newAdmin = new Admin({
      username: userCheck.value,
      password,
      ...(emailCheck.value ? { email: emailCheck.value } : {})
    });

    await newAdmin.save();

    // Generate token
    const token = generateToken(newAdmin._id);

    return res.status(201).json({
      success: true,
      message: "Admin registered successfully",
      token,
      admin: {
        id: newAdmin._id,
        username: newAdmin.username,
        email: newAdmin.email,
        isSuperAdmin: newAdmin.isSuperAdmin
      }
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// GET CURRENT ADMIN
exports.getCurrentAdmin = async (req, res) => {
  try {
    const admin = await Admin.findById(req.admin.id).select("-password");

    return res.status(200).json({
      success: true,
      admin
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// UPDATE PROFILE
exports.updateProfile = async (req, res) => {
  try {
    const { username, email, password, shopName, phoneNumber, shopAddress, gstin, upiId } = req.body;
    const adminId = req.admin.id;

    let updateData = {};
    if (username) {
      const userCheck = validateMeaningfulText(username, "Username", { minLen: 3, minLetters: 2 });
      if (!userCheck.valid) {
        return res.status(400).json({ success: false, message: userCheck.message });
      }
      updateData.username = userCheck.value;
    }
    if (email) {
      const emailCheck = validateEmail(email, { required: true });
      if (!emailCheck.valid) {
        return res.status(400).json({ success: false, message: emailCheck.message });
      }
      updateData.email = emailCheck.value;
    } else if (email === "") {
      // If email is empty string, set to undefined so sparse index works
      updateData.email = null;
    }

    if (shopName !== undefined) {
      const shopCheck = validateMeaningfulText(shopName, "Shop name", { minLen: 2, minLetters: 2, allowEmpty: true });
      if (!shopCheck.valid) return res.status(400).json({ success: false, message: shopCheck.message });
      updateData.shopName = shopCheck.value;
    }
    if (phoneNumber !== undefined) {
      if (String(phoneNumber).trim() === "") {
        updateData.phoneNumber = "";
      } else {
        const phoneCheck = validateMobileNumber(phoneNumber);
        if (!phoneCheck.valid) return res.status(400).json({ success: false, message: phoneCheck.message });
        updateData.phoneNumber = phoneCheck.value;
      }
    }
    if (shopAddress !== undefined) {
      const addrCheck = validateMeaningfulText(shopAddress, "Shop address", { minLen: 3, minLetters: 2, allowEmpty: true });
      if (!addrCheck.valid) return res.status(400).json({ success: false, message: addrCheck.message });
      updateData.shopAddress = addrCheck.value;
    }
    if (gstin !== undefined) {
      const cleanGstin = String(gstin || "").trim().toUpperCase();
      if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
        return res.status(400).json({ success: false, message: "Enter a valid 15-character GSTIN or leave it blank." });
      }
      updateData.gstin = cleanGstin;
    }
    if (upiId !== undefined) {
      const upiCheck = validateUpiId(upiId, { required: false });
      if (!upiCheck.valid) return res.status(400).json({ success: false, message: upiCheck.message });
      updateData.upiId = upiCheck.value;
    }

    if (password) {
      const bcrypt = require("bcryptjs");
      const salt = await bcrypt.genSalt(10);
      updateData.password = await bcrypt.hash(password, salt);
    }

    const updatedAdmin = await Admin.findByIdAndUpdate(
      adminId,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select("-password");

    if (!updatedAdmin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      admin: updatedAdmin
    });
  } catch (error) {
    console.log("Profile update error:", error);
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "Username or email already exists"
      });
    }
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// FORGOT PASSWORD (issues short-lived hashed reset token when username & registered email match)
exports.forgotPassword = async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();

    if (!username || !email) {
      return res.status(400).json({
        success: false,
        message: "Username and registered email are required.",
      });
    }

    const admin = await Admin.findOne({ username });
    if (!admin || !admin.email || String(admin.email).trim().toLowerCase() !== email) {
      return res.status(400).json({
        success: false,
        message: "Username and registered email did not match any account.",
      });
    }

    const rawToken = crypto.randomBytes(12).toString("hex");
    admin.resetPasswordTokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    admin.resetPasswordExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await admin.save();

    const response = {
      success: true,
      message: "Password reset code generated (valid for 15 minutes).",
    };

    if (process.env.NODE_ENV !== "production") {
      response.resetToken = rawToken;
    }

    return res.status(200).json(response);
  } catch (error) {
    console.log("Forgot password error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// RESET PASSWORD
exports.resetPassword = async (req, res) => {
  try {
    const token = String(req.body?.token || "").trim();
    const newPassword = String(req.body?.newPassword || "");

    if (!token || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "A valid reset token and a new password (at least 6 characters) are required.",
      });
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const admin = await Admin.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() },
    });

    if (!admin) {
      return res.status(400).json({
        success: false,
        message: "Reset token is invalid or has expired.",
      });
    }

    admin.password = newPassword;
    admin.resetPasswordTokenHash = null;
    admin.resetPasswordExpiresAt = null;
    await admin.save();

    return res.status(200).json({
      success: true,
      message: "Password reset successful. You can now sign in.",
    });
  } catch (error) {
    console.log("Reset password error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
