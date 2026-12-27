const express = require("express");
const router = express.Router();
const Product = require("../models/Product");
const authMiddleware = require("../middleware/authMiddleware");
const { escapeRegex } = require("../services/voiceCommandParser");
const { validateMeaningfulText } = require("../utils/validation");

router.use(authMiddleware);
// BULK IMPORT PRODUCTS (CSV / JSON array with duplicate skip)
router.post("/bulk-import", async (req, res) => {
  try {
    const incoming = Array.isArray(req.body?.products) ? req.body.products : [];
    if (incoming.length === 0) {
      return res.status(400).json({ success: false, message: "No products provided to import." });
    }
    if (incoming.length > 500) {
      return res.status(400).json({ success: false, message: "Please import up to 500 products at a time." });
    }

    const existingProducts = await Product.find({ adminId: req.admin.id }).select("productName").lean();
    const seenNames = new Set(existingProducts.map((p) => String(p.productName || "").trim().toLowerCase()));

    const docsToInsert = [];
    const skippedNames = [];
    const invalidRows = [];

    incoming.forEach((raw, idx) => {
      const nameCheck = validateMeaningfulText(raw?.productName, "Product name", { minLen: 2, minLetters: 2 });
      const typeCheck = validateMeaningfulText(raw?.productType || "General", "Product type", { minLen: 2, minLetters: 2 });
      const productName = nameCheck.valid ? nameCheck.value : "";
      const productType = typeCheck.valid ? typeCheck.value : "";
      const size = String(raw?.size || "Standard").trim() || "Standard";
      const price = Number(raw?.price);
      const quantity = raw?.quantity === undefined || raw?.quantity === "" ? 1 : Number(raw.quantity);
      const stockAvailable = raw?.stockAvailable === undefined || raw?.stockAvailable === "" ? 0 : Number(raw.stockAvailable);

      if (!productName || !productType || !Number.isFinite(price) || price <= 0 || !Number.isFinite(quantity) || quantity < 0 || !Number.isFinite(stockAvailable) || stockAvailable < 0) {
        invalidRows.push({ row: idx + 1, productName: String(raw?.productName || "").trim() || "(invalid row)" });
        return;
      }

      const key = productName.toLowerCase();
      if (seenNames.has(key)) {
        skippedNames.push(productName);
        return;
      }
      seenNames.add(key);
      docsToInsert.push({
        adminId: req.admin.id,
        productName,
        productType,
        size,
        quantity,
        price,
        stockAvailable,
      });
    });

    const created = docsToInsert.length > 0 ? await Product.insertMany(docsToInsert) : [];
    return res.status(201).json({
      success: true,
      createdCount: created.length,
      skippedCount: skippedNames.length,
      invalidCount: invalidRows.length,
      skippedNames,
      invalidRows,
      products: created,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ADD PROD
  router.post("/add", async (req, res) => {
  try {
    const data = req.body;

    // ✅ If array → insert many
    if (Array.isArray(data)) {
      for (const item of data) {
        if (!item?.productName || !item?.productType || !item?.size || item?.price == null || Number(item.price) <= 0) {
          return res.status(400).json({ message: "Each product needs name, type, size, and positive price" });
        }
        if ((item.quantity != null && Number(item.quantity) < 0) || (item.stockAvailable != null && Number(item.stockAvailable) < 0)) {
          return res.status(400).json({ message: "Quantity and stock cannot be negative" });
        }
      }
      const productsWithAdmin = data.map(p => ({ ...p, adminId: req.admin.id }));
      await Product.insertMany(productsWithAdmin);
      return res.json({ message: "Multiple products added" });
    }

    // ✅ If single object
    const {
      productName,
      productType,
      size,
      quantity,
      price,
      stockAvailable
    } = data;

    if (
      !productName ||
      !productType ||
      !size ||
      quantity === undefined || quantity === null || quantity === "" ||
      price === undefined || price === null || price === "" ||
      stockAvailable === undefined || stockAvailable === null || stockAvailable === ""
    ) {
      return res
        .status(400)
        .json({ message: "All fields are required" });
    }

    const nameCheck = validateMeaningfulText(productName, "Product name", { minLen: 2, minLetters: 2 });
    if (!nameCheck.valid) {
      return res.status(400).json({ message: nameCheck.message });
    }
    const typeCheck = validateMeaningfulText(productType, "Product type", { minLen: 2, minLetters: 2 });
    if (!typeCheck.valid) {
      return res.status(400).json({ message: typeCheck.message });
    }

    const numericPrice = Number(price);
    const numericQuantity = Number(quantity);
    const numericStock = Number(stockAvailable);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({ message: "Product price must be greater than 0" });
    }
    if (!Number.isFinite(numericQuantity) || numericQuantity < 0 || !Number.isFinite(numericStock) || numericStock < 0) {
      return res.status(400).json({ message: "Product quantity and stock cannot be negative" });
    }

    const cleanName = nameCheck.value;
    const existing = await Product.findOne({
      adminId: req.admin.id,
      productName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") }
    }).lean();
    if (existing) {
      return res.status(409).json({ message: `Product "${existing.productName}" already exists` });
    }

    const newProduct = new Product({
      ...data,
      productName: cleanName,
      price: numericPrice,
      quantity: numericQuantity,
      stockAvailable: numericStock,
      adminId: req.admin.id
    });
    await newProduct.save();

    res.json({ message: "Product added successfully" });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});


// GET ALL PRODUCTS
router.get("/", async (req, res) => {
  try {
    const { search } = req.query;
    const query = { adminId: req.admin.id };
    if (search) {
      const safeSearch = String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { productName: { $regex: safeSearch, $options: "i" } },
        { productType: { $regex: safeSearch, $options: "i" } },
        { size: { $regex: safeSearch, $options: "i" } },
      ];
    }
    const products = await Product.find(query).sort({
      createdAt: -1
    });

    res.status(200).json(products);

  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});
// UPDATE PRODUCT
router.put("/update/:id", async (req, res) => {
  try {
    const { productName, price, quantity, stockAvailable } = req.body || {};
    if (price !== undefined && (!Number.isFinite(Number(price)) || Number(price) <= 0)) {
      return res.status(400).json({ message: "Product price must be greater than 0" });
    }
    if (quantity !== undefined && (!Number.isFinite(Number(quantity)) || Number(quantity) < 0)) {
      return res.status(400).json({ message: "Product quantity cannot be negative" });
    }
    if (stockAvailable !== undefined && (!Number.isFinite(Number(stockAvailable)) || Number(stockAvailable) < 0)) {
      return res.status(400).json({ message: "Product stock cannot be negative" });
    }
    if (productName) {
      const nameCheck = validateMeaningfulText(productName, "Product name", { minLen: 2, minLetters: 2 });
      if (!nameCheck.valid) {
        return res.status(400).json({ message: nameCheck.message });
      }
      const cleanName = nameCheck.value;
      const duplicate = await Product.findOne({
        _id: { $ne: req.params.id },
        adminId: req.admin.id,
        productName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") }
      }).lean();
      if (duplicate) {
        return res.status(409).json({ message: `Product "${duplicate.productName}" already exists` });
      }
    }
    if (req.body?.productType !== undefined) {
      const typeCheck = validateMeaningfulText(req.body.productType, "Product type", { minLen: 2, minLetters: 2 });
      if (!typeCheck.valid) {
        return res.status(400).json({ message: typeCheck.message });
      }
    }

    const updatedProduct = await Product.findOneAndUpdate(
      { _id: req.params.id, adminId: req.admin.id },
      req.body,
      { new: true }
    );

    if (!updatedProduct) {
      return res.status(404).json({
        message: "Product not found"
      });
    }

    res.status(200).json({
      message: "Product updated successfully"
    });

  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});

/// DELETE PRODUCT
router.delete("/delete/:id", async (req, res) => {
  try {
    const deletedProduct = await Product.findOneAndDelete({
      _id: req.params.id,
      adminId: req.admin.id
    });

    if (!deletedProduct) {
      return res.status(404).json({
        message: "Product not found"
      });
    }

    res.status(200).json({
      message: "Product deleted successfully"
    });

  } catch (error) {
    res.status(500).json({
      message: error.message
    });
  }
});

module.exports = router;