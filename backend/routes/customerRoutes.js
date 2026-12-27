const express = require("express");
const router = express.Router();
const Customer = require("../models/Customer");
const authMiddleware = require("../middleware/authMiddleware");
const { escapeRegex } = require("../services/voiceCommandParser");
const { validateMobileNumber, validateMeaningfulText } = require("../utils/validation");

router.use(authMiddleware);

// ADD CUSTOMER
router.post("/add", async (req, res) => {
  console.log("DEBUG: add customer body:", req.body);
  try {
    const {
      customerName,
      shopName,
      phoneNumber,
      address,
    } = req.body;

    console.log("DEBUG: variables:", { customerName, shopName, phoneNumber, address });

    if (!customerName || !shopName || !phoneNumber || !address) {
      const missing = [];
      if (!customerName) missing.push("customerName");
      if (!shopName) missing.push("shopName");
      if (!phoneNumber) missing.push("phoneNumber");
      if (!address) missing.push("address");
      return res.status(400).json({
        message: "Missing fields: " + missing.join(", ")
      });
    }

    const nameCheck = validateMeaningfulText(customerName, "Customer name", { minLen: 2, minLetters: 2 });
    if (!nameCheck.valid) return res.status(400).json({ message: nameCheck.message });
    const shopCheck = validateMeaningfulText(shopName, "Shop name", { minLen: 2, minLetters: 2 });
    if (!shopCheck.valid) return res.status(400).json({ message: shopCheck.message });
    const phoneCheck = validateMobileNumber(phoneNumber);
    if (!phoneCheck.valid) return res.status(400).json({ message: phoneCheck.message });
    const addrCheck = validateMeaningfulText(address, "Address", { minLen: 3, minLetters: 2 });
    if (!addrCheck.valid) return res.status(400).json({ message: addrCheck.message });

    const existing = await Customer.findOne({
      adminId: req.admin.id,
      $or: [
        { customerName: { $regex: new RegExp(`^${escapeRegex(nameCheck.value)}$`, "i") } },
        { phoneNumber: phoneCheck.value }
      ]
    }).lean();

    if (existing) {
      return res.status(409).json({
        message: `Customer "${existing.customerName}" already exists (Phone: ${existing.phoneNumber}).`
      });
    }

    const newCustomer = new Customer({
      customerName: nameCheck.value,
      shopName: shopCheck.value,
      phoneNumber: phoneCheck.value,
      address: addrCheck.value,
      adminId: req.admin.id
    });

    await newCustomer.save();

    res.status(201).json({
      message: "Customer added successfully"
    });

  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});


// GET ALL CUSTOMERS (supports optional ?page=&limit= pagination while staying array-compatible by default)
router.get("/", async (req, res) => {
  try {
    const query = { adminId: req.admin.id };
    if (req.query.search) {
      const safeSearch = escapeRegex(String(req.query.search).trim());
      query.$or = [
        { customerName: { $regex: safeSearch, $options: "i" } },
        { shopName: { $regex: safeSearch, $options: "i" } },
        { phoneNumber: { $regex: safeSearch, $options: "i" } },
      ];
    }

    if (req.query.page !== undefined) {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
      const [customers, total] = await Promise.all([
        Customer.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
        Customer.countDocuments(query),
      ]);
      return res.status(200).json({
        success: true,
        customers,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    }

    const customers = await Customer.find(query).sort({ createdAt: -1 }).limit(1000);
    return res.status(200).json(customers);
  } catch (error) {
    return res.status(500).json({
      message: error.message
    });
  }
});
// UPDATE CUSTOMER
router.put("/update/:id", async (req, res) => {
  try {
    const payload = { ...(req.body || {}) };
    if (payload.customerName !== undefined) {
      const nameCheck = validateMeaningfulText(payload.customerName, "Customer name", { minLen: 2, minLetters: 2 });
      if (!nameCheck.valid) return res.status(400).json({ message: nameCheck.message });
      payload.customerName = nameCheck.value;
    }
    if (payload.shopName !== undefined && String(payload.shopName).trim() !== "") {
      const shopCheck = validateMeaningfulText(payload.shopName, "Shop name", { minLen: 2, minLetters: 2 });
      if (!shopCheck.valid) return res.status(400).json({ message: shopCheck.message });
      payload.shopName = shopCheck.value;
    }
    if (payload.phoneNumber !== undefined) {
      const phoneCheck = validateMobileNumber(payload.phoneNumber);
      if (!phoneCheck.valid) return res.status(400).json({ message: phoneCheck.message });
      payload.phoneNumber = phoneCheck.value;
    }
    if (payload.address !== undefined && String(payload.address).trim() !== "") {
      const addrCheck = validateMeaningfulText(payload.address, "Address", { minLen: 3, minLetters: 2 });
      if (!addrCheck.valid) return res.status(400).json({ message: addrCheck.message });
      payload.address = addrCheck.value;
    }

    if (payload.customerName || payload.phoneNumber) {
      const dupOr = [];
      if (payload.customerName) {
        dupOr.push({ customerName: { $regex: new RegExp(`^${escapeRegex(payload.customerName)}$`, "i") } });
      }
      if (payload.phoneNumber) {
        dupOr.push({ phoneNumber: payload.phoneNumber });
      }
      const existing = await Customer.findOne({
        _id: { $ne: req.params.id },
        adminId: req.admin.id,
        $or: dupOr,
      }).lean();
      if (existing) {
        return res.status(409).json({
          message: `Customer "${existing.customerName}" already exists (Phone: ${existing.phoneNumber}).`
        });
      }
    }

    const updatedCustomer = await Customer.findOneAndUpdate(
      { _id: req.params.id, adminId: req.admin.id },
      payload,
      { new: true }
    );

    if (!updatedCustomer) {
      return res.status(404).json({
        message: "Customer not found"
      });
    }

    res.status(200).json({
      message: "Customer updated successfully",
      updatedCustomer
    });

  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});
// DELETE CUSTOMER
router.delete("/delete/:id", async (req, res) => {
  try {
    const deletedCustomer = await Customer.findOneAndDelete({
      _id: req.params.id,
      adminId: req.admin.id
    });

    if (!deletedCustomer) {
      return res.status(404).json({
        message: "Customer not found"
      });
    }

    res.status(200).json({
      message: "Customer deleted successfully"
    });

  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});

module.exports = router;