const express = require("express");
const router = express.Router();
const Payment = require("../models/Payment");
const Customer = require("../models/Customer");
const Product = require("../models/Product");
const authMiddleware = require("../middleware/authMiddleware");
const { syncCustomerLedger, ensureOpeningBalance } = require("../services/ledgerService");
const { getBusinessDate } = require("../services/businessDate");

router.use(authMiddleware);

const validAmounts = (totalBill, paidAmount) =>
  Number.isFinite(Number(totalBill)) && Number.isFinite(Number(paidAmount)) &&
  Number(totalBill) >= 0 && Number(paidAmount) >= 0 &&
  (Number(totalBill) > 0 || Number(paidAmount) > 0);

router.post("/add", async (req, res) => {
  try {
    const { customerId, customerName, shopName, totalBill, paidAmount, paymentDate, items } = req.body;
    if (!customerId || !customerName) {
      return res.status(400).json({ success: false, message: "Select a customer and enter a valid bill or payment amount." });
    }
    const customer = await Customer.findOne({ _id: customerId, adminId: req.admin.id });
    if (!customer) return res.status(404).json({ success: false, message: "Customer not found." });

    const normalizedItems = [];
    let itemsBillTotal = 0;
    const deductedStock = [];

    if (Array.isArray(items) && items.length > 0) {
      for (const rawItem of items) {
        const qty = Number(rawItem?.quantity);
        if (!rawItem?.productId || !Number.isFinite(qty) || qty <= 0) {
          return res.status(400).json({ success: false, message: "Each billed product needs a valid selection and quantity above 0." });
        }
      }

      try {
        for (const rawItem of items) {
          const qty = Number(rawItem.quantity);
          const product = await Product.findOneAndUpdate(
            { _id: rawItem.productId, adminId: req.admin.id, stockAvailable: { $gte: qty } },
            { $inc: { stockAvailable: -qty } },
            { new: true }
          );
          if (!product) {
            const existingProd = await Product.findOne({ _id: rawItem.productId, adminId: req.admin.id }).lean();
            const avail = existingProd ? existingProd.stockAvailable : 0;
            const err = new Error(
              existingProd
                ? `Insufficient stock for ${existingProd.productName} (available: ${avail}, requested: ${qty}).`
                : "Selected product was not found."
            );
            err.statusCode = existingProd ? 409 : 404;
            throw err;
          }
          deductedStock.push({ productId: product._id, quantity: qty });
          const unitPrice = rawItem.unitPrice !== undefined && Number(rawItem.unitPrice) >= 0
            ? Number(rawItem.unitPrice)
            : Number(product.price || 0);
          const lineTotal = unitPrice * qty;
          itemsBillTotal += lineTotal;
          normalizedItems.push({
            productId: product._id,
            productName: product.productName,
            quantity: qty,
            unitPrice,
            lineTotal,
          });
        }
      } catch (stockErr) {
        for (const d of deductedStock) {
          await Product.updateOne({ _id: d.productId, adminId: req.admin.id }, { $inc: { stockAvailable: d.quantity } }).catch(() => {});
        }
        return res.status(stockErr.statusCode || 400).json({ success: false, message: stockErr.message });
      }
    }

    const effectiveBill = normalizedItems.length > 0 && (totalBill === undefined || totalBill === null || totalBill === "")
      ? itemsBillTotal
      : Number(totalBill ?? 0);

    if (!validAmounts(effectiveBill, paidAmount ?? 0)) {
      for (const d of deductedStock) {
        await Product.updateOne({ _id: d.productId, adminId: req.admin.id }, { $inc: { stockAvailable: d.quantity } }).catch(() => {});
      }
      return res.status(400).json({ success: false, message: "Select a customer and enter a valid bill or payment amount." });
    }

    // Capture opening balance from prior records BEFORE inserting this new payment
    const opening = await ensureOpeningBalance(customer, req.admin.id);

    const effectivePaid = Number(paidAmount ?? 0);
    const payment = new Payment({
      adminId: req.admin.id,
      customerId,
      customerName: customer.customerName,
      shopName: customer.shopName || shopName || "",
      ...(normalizedItems.length > 0 ? { items: normalizedItems } : {}),
      totalBill: effectiveBill,
      paidAmount: effectivePaid,
      dueAmount: (Number(customer.totalDue) || opening || 0) + effectiveBill - effectivePaid,
      paymentDate: paymentDate || getBusinessDate(),
      paymentStatus: effectivePaid >= effectiveBill && effectiveBill > 0 ? "Paid" : effectivePaid > 0 ? "Partial" : "Pending",
    });
    await payment.save();
    let updatedCustomer;
    try {
      updatedCustomer = await syncCustomerLedger(req.admin.id, customerId);
      if (!updatedCustomer) throw new Error("Customer balance could not be updated.");
    } catch (error) {
      await Payment.deleteOne({ _id: payment._id, adminId: req.admin.id }).catch(() => {});
      for (const d of deductedStock) {
        await Product.updateOne({ _id: d.productId, adminId: req.admin.id }, { $inc: { stockAvailable: d.quantity } }).catch(() => {});
      }
      await syncCustomerLedger(req.admin.id, customerId).catch(() => {});
      throw error;
    }
    const updatedPayment = await Payment.findOne({ _id: payment._id, adminId: req.admin.id });
    return res.status(201).json({ success: true, message: "Payment added successfully", payment: updatedPayment, customerTotalDue: updatedCustomer.totalDue });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/", async (req, res) => {
  try {
    const { search, status } = req.query;
    const query = { adminId: req.admin.id };
    if (search) {
      const safeSearch = String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { customerName: { $regex: safeSearch, $options: "i" } },
        { shopName: { $regex: safeSearch, $options: "i" } },
      ];
    }
    if (status) query.paymentStatus = status;

    if (req.query.page !== undefined) {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
      const [payments, total] = await Promise.all([
        Payment.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
        Payment.countDocuments(query),
      ]);
      return res.status(200).json({
        success: true,
        payments,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    }

    const payments = await Payment.find(query).sort({ createdAt: -1 }).limit(1000);
    return res.status(200).json({ success: true, payments });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put("/update/:id", async (req, res) => {
  try {
    const payment = await Payment.findOne({ _id: req.params.id, adminId: req.admin.id });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });

    const totalBill = req.body.totalBill === undefined ? payment.totalBill : req.body.totalBill;
    const paidAmount = req.body.paidAmount === undefined ? payment.paidAmount : req.body.paidAmount;
    if (!validAmounts(totalBill, paidAmount)) {
      return res.status(400).json({ success: false, message: "Bill and payment amounts must be valid non-negative amounts, and not both zero." });
    }
    const beforeUpdate = payment.toObject();
    payment.totalBill = Number(totalBill);
    payment.paidAmount = Number(paidAmount);
    const transactionDue = Number(totalBill) - Number(paidAmount);
    payment.paymentStatus = transactionDue <= 0 ? "Paid" : Number(paidAmount) > 0 ? "Partial" : "Pending";
    if (req.body.paymentDate) payment.paymentDate = req.body.paymentDate;
    await payment.save();

    let updatedCustomer;
    try {
      updatedCustomer = await syncCustomerLedger(req.admin.id, payment.customerId);
      if (!updatedCustomer) throw new Error("Customer balance could not be updated.");
    } catch (error) {
      payment.set(beforeUpdate);
      await payment.save().catch(() => {});
      await syncCustomerLedger(req.admin.id, payment.customerId).catch(() => {});
      throw error;
    }
    const updatedPayment = await Payment.findOne({ _id: payment._id, adminId: req.admin.id });
    return res.status(200).json({ success: true, message: "Payment updated successfully", payment: updatedPayment, updatedPayment, customerTotalDue: updatedCustomer?.totalDue });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete("/delete/:id", async (req, res) => {
  try {
    const payment = await Payment.findOne({ _id: req.params.id, adminId: req.admin.id });
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });

    const restocked = [];
    for (const item of payment.items || []) {
      const product = await Product.findOneAndUpdate(
        { _id: item.productId, adminId: req.admin.id },
        { $inc: { stockAvailable: Number(item.quantity) } },
        { new: true }
      );
      if (!product) {
        for (const prior of restocked) {
          await Product.updateOne({ _id: prior.productId, adminId: req.admin.id }, { $inc: { stockAvailable: -prior.quantity } });
        }
        return res.status(409).json({ success: false, message: `Could not restore stock for ${item.productName}; payment was not deleted.` });
      }
      restocked.push({ productId: item.productId, quantity: Number(item.quantity) });
    }

    try {
      const customer = await Customer.findOne({ _id: payment.customerId, adminId: req.admin.id });
      if (customer) await ensureOpeningBalance(customer, req.admin.id);
      await Payment.deleteOne({ _id: payment._id, adminId: req.admin.id });
      await syncCustomerLedger(req.admin.id, payment.customerId);
    } catch (error) {
      await payment.save().catch(() => {});
      for (const item of restocked) {
        await Product.updateOne({ _id: item.productId, adminId: req.admin.id }, { $inc: { stockAvailable: -item.quantity } }).catch(() => {});
      }
      await syncCustomerLedger(req.admin.id, payment.customerId).catch(() => {});
      throw error;
    }
    return res.status(200).json({ success: true, message: "Payment deleted successfully." });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
