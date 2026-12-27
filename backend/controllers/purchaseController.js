const Purchase = require("../models/Purchase");
const Product = require("../models/Product");
const { escapeRegex } = require("../services/voiceCommandParser");
const { validateMeaningfulText } = require("../utils/validation");

const findMatchingProduct = async (adminId, item) => {
  if (item.productId) {
    const byId = await Product.findOne({ _id: item.productId, adminId }).lean();
    if (byId) return byId;
  }
  const cleanName = String(item.productName || "").trim();
  if (!cleanName) return null;
  return await Product.findOne({
    adminId,
    productName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") },
  }).lean();
};

const normalizePurchaseItems = (items) => {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "Company name, date, and at least one item are required." };
  }
  let grandTotal = 0;
  const processedItems = [];
  for (const item of items) {
    const productNameCheck = validateMeaningfulText(item?.productName, "Product name", { minLen: 2, minLetters: 2 });
    if (!productNameCheck.valid) return { error: productNameCheck.message };
    const productName = productNameCheck.value;
    const quantity = Number(item?.quantity);
    const price = Number(item?.price);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { error: `Quantity for "${productName}" must be greater than 0.` };
    }
    if (!Number.isFinite(price) || price < 0) {
      return { error: `Price for "${productName}" cannot be negative.` };
    }
    const itemTotal = quantity * price;
    grandTotal += itemTotal;
    processedItems.push({
      productId: item.productId || null,
      productName,
      quantity,
      price,
      itemTotal,
    });
  }
  return { processedItems, grandTotal };
};

/**
 * Applies (+1) or reverses (-1) stock changes for matched inventory products.
 * Rolls back prior adjustments if a reversal would push stock negative.
 */
const applyPurchaseStockDelta = async (adminId, items, direction = 1) => {
  const applied = [];
  const unmatched = [];

  try {
    for (const item of items) {
      const product = await findMatchingProduct(adminId, item);
      if (!product) {
        unmatched.push(item.productName);
        continue;
      }
      if (!item.productId) {
        item.productId = product._id;
      }
      const delta = Number(item.quantity) * direction;
      const filter = direction < 0
        ? { _id: product._id, adminId, stockAvailable: { $gte: Number(item.quantity) } }
        : { _id: product._id, adminId };

      const updated = await Product.findOneAndUpdate(
        filter,
        { $inc: { stockAvailable: delta } },
        { new: true }
      );
      if (!updated) {
        const err = new Error(
          `Cannot reverse ${item.quantity} units of "${product.productName}" (only ${product.stockAvailable} in stock).`
        );
        err.statusCode = 409;
        throw err;
      }
      applied.push({ productId: product._id, delta });
    }
    return { applied, unmatched };
  } catch (err) {
    for (const entry of applied) {
      await Product.updateOne(
        { _id: entry.productId, adminId },
        { $inc: { stockAvailable: -entry.delta } }
      ).catch(() => {});
    }
    throw err;
  }
};

// @desc    Add a new purchase bill
// @route   POST /api/purchases/add
exports.addPurchase = async (req, res) => {
  try {
    const { companyName, purchaseDate, items, paidAmount, syncStock = true } = req.body;

    const companyCheck = validateMeaningfulText(companyName, "Company name", { minLen: 2, minLetters: 2 });
    if (!companyCheck.valid || !purchaseDate) {
      return res.status(400).json({ message: !companyCheck.valid ? companyCheck.message : "Purchase date is required." });
    }

    const { error, processedItems, grandTotal } = normalizePurchaseItems(items);
    if (error) {
      return res.status(400).json({ message: error });
    }

    const paid = Number(paidAmount) || 0;
    if (!Number.isFinite(paid) || paid < 0) {
      return res.status(400).json({ message: "Paid amount cannot be negative." });
    }
    const dueAmount = grandTotal - paid;
    const shouldSyncStock = syncStock !== false;

    let stockSyncResult = { applied: [], unmatched: [] };
    if (shouldSyncStock) {
      stockSyncResult = await applyPurchaseStockDelta(req.admin.id, processedItems, 1);
    }

    const newPurchase = new Purchase({
      adminId: req.admin.id,
      companyName: String(companyName).trim(),
      purchaseDate,
      items: processedItems,
      syncStock: shouldSyncStock,
      grandTotal,
      paidAmount: paid,
      dueAmount,
    });

    let savedPurchase;
    try {
      savedPurchase = await newPurchase.save();
    } catch (saveErr) {
      for (const entry of stockSyncResult.applied) {
        await Product.updateOne(
          { _id: entry.productId, adminId: req.admin.id },
          { $inc: { stockAvailable: -entry.delta } }
        ).catch(() => {});
      }
      throw saveErr;
    }

    res.status(201).json({
      message: "Purchase bill recorded successfully",
      purchase: savedPurchase,
      stockUpdatedCount: stockSyncResult.applied.length,
      unmatchedItems: stockSyncResult.unmatched,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message || "Error adding purchase bill" });
  }
};

// @desc    Get all purchase bills
// @route   GET /api/purchases
exports.getPurchases = async (req, res) => {
  try {
    const purchases = await Purchase.find({ adminId: req.admin.id }).sort({ createdAt: -1 });
    res.status(200).json(purchases);
  } catch (err) {
    res.status(500).json({ message: "Error fetching purchase bills", error: err.message });
  }
};

// @desc    Update a purchase bill
// @route   PUT /api/purchases/update/:id
exports.updatePurchase = async (req, res) => {
  try {
    const { id } = req.params;
    const { companyName, purchaseDate, items, paidAmount, syncStock } = req.body;

    const companyCheck = validateMeaningfulText(companyName, "Company name", { minLen: 2, minLetters: 2 });
    if (!companyCheck.valid || !purchaseDate) {
      return res.status(400).json({ message: !companyCheck.valid ? companyCheck.message : "Purchase date is required." });
    }

    const existing = await Purchase.findOne({ _id: id, adminId: req.admin.id });
    if (!existing) {
      return res.status(404).json({ message: "Purchase bill not found" });
    }

    const { error, processedItems, grandTotal } = normalizePurchaseItems(items);
    if (error) {
      return res.status(400).json({ message: error });
    }

    const paid = Number(paidAmount) || 0;
    if (!Number.isFinite(paid) || paid < 0) {
      return res.status(400).json({ message: "Paid amount cannot be negative." });
    }
    const dueAmount = grandTotal - paid;
    const nextSyncStock = syncStock === undefined ? existing.syncStock !== false : Boolean(syncStock);

    let reversed = { applied: [] };
    if (existing.syncStock !== false) {
      reversed = await applyPurchaseStockDelta(req.admin.id, existing.items || [], -1);
    }

    let appliedNext = { applied: [], unmatched: [] };
    try {
      if (nextSyncStock) {
        appliedNext = await applyPurchaseStockDelta(req.admin.id, processedItems, 1);
      }

      const updatedPurchase = await Purchase.findOneAndUpdate(
        { _id: id, adminId: req.admin.id },
        {
          companyName: String(companyName).trim(),
          purchaseDate,
          items: processedItems,
          syncStock: nextSyncStock,
          grandTotal,
          paidAmount: paid,
          dueAmount,
        },
        { new: true, runValidators: true }
      );

      res.status(200).json({
        message: "Purchase bill updated successfully",
        purchase: updatedPurchase,
        stockUpdatedCount: appliedNext.applied.length,
        unmatchedItems: appliedNext.unmatched,
      });
    } catch (innerErr) {
      for (const entry of appliedNext.applied) {
        await Product.updateOne(
          { _id: entry.productId, adminId: req.admin.id },
          { $inc: { stockAvailable: -entry.delta } }
        ).catch(() => {});
      }
      for (const entry of reversed.applied) {
        await Product.updateOne(
          { _id: entry.productId, adminId: req.admin.id },
          { $inc: { stockAvailable: -entry.delta } }
        ).catch(() => {});
      }
      throw innerErr;
    }
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message || "Error updating purchase bill" });
  }
};

// @desc    Record an additional payment against a supplier purchase due
// @route   POST /api/purchases/:id/pay
exports.paySupplierDue = async (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: "Payment amount must be greater than 0." });
    }

    const purchase = await Purchase.findOne({ _id: req.params.id, adminId: req.admin.id });
    if (!purchase) {
      return res.status(404).json({ success: false, message: "Purchase bill not found." });
    }

    purchase.paidAmount = Number(purchase.paidAmount || 0) + amount;
    purchase.dueAmount = Math.max(0, Number(purchase.grandTotal || 0) - purchase.paidAmount);
    await purchase.save();

    return res.status(200).json({
      success: true,
      message: "Supplier payment recorded.",
      purchase,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || "Failed to record supplier payment." });
  }
};

// @desc    Delete a purchase bill
// @route   DELETE /api/purchases/delete/:id
exports.deletePurchase = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await Purchase.findOne({ _id: id, adminId: req.admin.id });
    if (!existing) {
      return res.status(404).json({ message: "Purchase bill not found" });
    }

    let reversed = { applied: [] };
    if (existing.syncStock !== false) {
      reversed = await applyPurchaseStockDelta(req.admin.id, existing.items || [], -1);
    }

    try {
      await Purchase.deleteOne({ _id: existing._id, adminId: req.admin.id });
    } catch (delErr) {
      for (const entry of reversed.applied) {
        await Product.updateOne(
          { _id: entry.productId, adminId: req.admin.id },
          { $inc: { stockAvailable: -entry.delta } }
        ).catch(() => {});
      }
      throw delErr;
    }

    res.status(200).json({ message: "Purchase bill deleted successfully" });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: err.message || "Error deleting purchase bill" });
  }
};

// @desc    Scan supplier purchase bill image using Gemini Vision and match catalog products
// @route   POST /api/purchases/scan-bill
exports.scanPurchaseBill = async (req, res) => {
  try {
    const { imageBase64, mimeType = "image/jpeg" } = req.body || {};
    if (!imageBase64 || typeof imageBase64 !== "string") {
      return res.status(400).json({ success: false, message: "Bill image is required." });
    }
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(String(mimeType || ""))) {
      return res.status(400).json({ success: false, message: "Unsupported image format. Upload JPEG, PNG, or WebP." });
    }

    const { extractPurchaseBillFromImage } = require("../services/geminiService");
    const extracted = await extractPurchaseBillFromImage({ imageBase64, mimeType });

    const catalog = await Product.find({ adminId: req.admin.id }).select("_id productName price").lean();
    const matchedItems = (extracted.items || []).map((item) => {
      const lower = item.productName.toLowerCase();
      const match = catalog.find((p) => String(p.productName || "").trim().toLowerCase() === lower)
        || catalog.find((p) => String(p.productName || "").trim().toLowerCase().includes(lower) || lower.includes(String(p.productName || "").trim().toLowerCase()));
      return {
        productId: match ? match._id : null,
        productName: match ? match.productName : item.productName,
        quantity: item.quantity,
        price: item.price > 0 ? item.price : Number(match?.price || 0),
      };
    });

    return res.status(200).json({
      success: true,
      extracted: {
        ...extracted,
        items: matchedItems,
      },
    });
  } catch (err) {
    return res.status(502).json({
      success: false,
      message: err.message || "Could not scan supplier bill image.",
    });
  }
};
