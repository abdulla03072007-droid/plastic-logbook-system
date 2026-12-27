/**
 * aiController.js - Conversational AI Controller
 * Manages explicit AI memories and safe confirmed action execution.
 */
const mongoose = require("mongoose");
const AiMemory = require("../models/AiMemory");
const Customer = require("../models/Customer");
const Product = require("../models/Product");
const Payment = require("../models/Payment");
const Purchase = require("../models/Purchase");
const { getBusinessDate } = require("../services/businessDate");
const { ensureOpeningBalance } = require("../services/ledgerService");
const { escapeRegex } = require("../services/voiceCommandParser");
const { validateMobileNumber, validateMeaningfulText } = require("../utils/validation");

// ── 1. AI MEMORIES CRUD ───────────────────────────────────────────────────────
exports.getMemories = async (req, res) => {
  const adminId = req.admin?.id;
  try {
    const memories = await AiMemory.find({ adminId }).sort({ createdAt: -1 }).lean();
    return res.status(200).json({ success: true, count: memories.length, memories });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.addMemory = async (req, res) => {
  const adminId = req.admin?.id;
  const { key, value, category = "note" } = req.body;

  if (!key || !value) {
    return res.status(400).json({ success: false, message: "Both key and value are required." });
  }

  // Sensitive keyword check
  if (AiMemory.isSensitive(key, value)) {
    return res.status(400).json({
      success: false,
      message: "Sensitive data (passwords, tokens, secrets) cannot be stored in AI memories.",
    });
  }

  try {
    const memory = await AiMemory.findOneAndUpdate(
      { adminId, key: key.trim() },
      { value: value.trim(), category, isEnabled: true },
      { upsert: true, new: true }
    );

    return res.status(201).json({ success: true, message: "Memory saved successfully.", memory });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.toggleMemory = async (req, res) => {
  const adminId = req.admin?.id;
  const { id } = req.params;
  const { isEnabled } = req.body;

  if (typeof isEnabled !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "isEnabled must be a boolean.",
    });
  }

  try {
    const memory = await AiMemory.findOneAndUpdate(
      { _id: id, adminId },
      { isEnabled },
      { new: true }
    );
    if (!memory) {
      return res.status(404).json({ success: false, message: "Memory not found." });
    }
    return res.status(200).json({ success: true, memory });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteMemory = async (req, res) => {
  const adminId = req.admin?.id;
  const { id } = req.params;
  try {
    const deleted = await AiMemory.findOneAndDelete({ _id: id, adminId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Memory not found." });
    }
    return res.status(200).json({ success: true, message: "Memory removed." });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ── 5. SAFE EXECUTE CONFIRMED ACTION ──────────────────────────────────────────
exports.executeAction = async (req, res) => {
  const adminId = req.admin?.id;
  const { actionType, details, idempotencyKey } = req.body;

  if (!actionType || !details) {
    return res.status(400).json({ success: false, message: "Action type and details are required." });
  }

  try {
    switch (actionType) {
      case "ADD_PAYMENT": {
        const { customerId, customerName, shopName, newBill, paymentReceived, paymentDate } = details;
        if (!customerId || !customerName) {
          return res.status(400).json({ success: false, message: "Customer details missing for payment." });
        }

        // Prevent duplicate payment: check if identical payment was recorded in last 30 seconds
        const thirtySecsAgo = new Date(Date.now() - 30000);
        if (!Number.isFinite(Number(newBill)) || !Number.isFinite(Number(paymentReceived)) || Number(newBill) < 0 || Number(paymentReceived) < 0 || (Number(newBill) === 0 && Number(paymentReceived) === 0)) {
          return res.status(400).json({ success: false, message: "Bill and payment amounts must be valid non-negative amounts, and at least one must be greater than zero." });
        }

        const duplicateCheck = idempotencyKey
          ? await Payment.findOne({ adminId, idempotencyKey: String(idempotencyKey) })
          : await Payment.findOne({
              adminId,
              customerId,
              totalBill: Number(newBill) || 0,
              paidAmount: Number(paymentReceived) || 0,
              createdAt: { $gte: thirtySecsAgo },
            });

        if (duplicateCheck) {
          if (idempotencyKey && duplicateCheck.idempotencyKey === String(idempotencyKey)) {
            return res.status(200).json({
              success: true,
              duplicate: true,
              payment: duplicateCheck,
              message: `This payment was already recorded for ${duplicateCheck.customerName}.`,
            });
          }
          return res.status(409).json({
            success: false,
            message: "Duplicate payment detected. This transaction was already recorded seconds ago.",
          });
        }

        const customer = await Customer.findOne({ _id: customerId, adminId });
        if (!customer) {
          return res.status(404).json({ success: false, message: "Customer record not found." });
        }
        await ensureOpeningBalance(customer, adminId);

        const prevBalance = Number(customer.totalDue) || 0;
        const bill = Number(newBill) || 0;
        const paid = Number(paymentReceived) || 0;
        const newRunningBalance = prevBalance + bill - paid;

        const newPayment = new Payment({
          adminId,
          ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey) } : {}),
          customerId,
          customerName,
          shopName: shopName || customer.shopName,
          totalBill: bill,
          paidAmount: paid,
          dueAmount: newRunningBalance,
          paymentDate: paymentDate || getBusinessDate(),
          paymentStatus: bill - paid <= 0 ? "Paid" : paid > 0 ? "Partial" : "Pending",
        });

        await newPayment.save();
        let updatedCustomer;
        try {
          updatedCustomer = await Customer.findOneAndUpdate(
            { _id: customerId, adminId },
            { $inc: { totalDue: bill - paid } },
            { new: true }
          );
          if (!updatedCustomer) throw new Error("Customer balance could not be updated.");
        } catch (error) {
          await Payment.deleteOne({ _id: newPayment._id, adminId }).catch(() => {});
          throw error;
        }
        const calculatedDue = Number(updatedCustomer?.totalDue) || 0;

        return res.status(201).json({
          success: true,
          message: `Payment of ₹${paid.toLocaleString("en-IN")} recorded for ${customerName}! New balance: ₹${calculatedDue.toLocaleString("en-IN")}.`,
          payment: newPayment,
        });
      }

      case "ADD_SALE": {
        const { customerId, customerName, shopName, productId, productName, quantity, unitPrice, totalBill, paidAmount, paymentDate } = details;
        const qty = Number(quantity);
        const bill = Number(totalBill);
        const paid = Number(paidAmount);
        if (!customerId || !productId || !Number.isInteger(qty) || qty <= 0 || !Number.isFinite(bill) || bill <= 0 || !Number.isFinite(paid) || paid < 0) {
          return res.status(400).json({ success: false, message: "Sale needs a customer, catalog product, positive whole quantity, valid bill, and non-negative payment." });
        }
        if (!idempotencyKey) {
          return res.status(400).json({ success: false, message: "Sale confirmation key is missing. Please prepare the sale again." });
        }

        const alreadySaved = await Payment.findOne({ adminId, idempotencyKey: String(idempotencyKey) });
        if (alreadySaved) {
          return res.status(200).json({
            success: true,
            message: `This sale was already saved for ${alreadySaved.customerName}.`,
            payment: alreadySaved,
            duplicate: true,
          });
        }

        const customer = await Customer.findOne({ _id: customerId, adminId });
        if (!customer) return res.status(404).json({ success: false, message: "Customer record not found." });
        await ensureOpeningBalance(customer, adminId);
        const currentProduct = await Product.findOne({ _id: productId, adminId }).lean();
        if (!currentProduct || currentProduct.productName !== productName) {
          return res.status(409).json({ success: false, message: "The selected product changed or is no longer available. Please prepare the sale again." });
        }

        const billTotal = bill;
        const previousBalance = Number(customer.totalDue) || 0;
        if (Number(details.previousBalance) !== previousBalance) {
          return res.status(409).json({ success: false, message: "The customer's balance changed after this proposal. Please prepare the sale again so the confirmation shows the current balance." });
        }
        const resultingBalance = previousBalance + billTotal - paid;
        if (paid > billTotal) {
          return res.status(400).json({ success: false, message: "The amount received cannot exceed this sale's bill." });
        }

        let stockReserved = false;
        let paymentSaved = false;
        let customerUpdated = false;
        let payment;
        try {
          const updatedProduct = await Product.findOneAndUpdate(
            { _id: productId, adminId, stockAvailable: { $gte: qty } },
            { $inc: { stockAvailable: -qty } },
            { new: true }
          );
          if (!updatedProduct) {
            return res.status(409).json({ success: false, message: `There are not enough ${productName} units in stock. Please check stock and prepare the sale again.` });
          }
          stockReserved = true;

          payment = new Payment({
            adminId,
            customerId,
            customerName: customer.customerName,
            shopName: customer.shopName || shopName,
            items: [{
              productId,
              productName: currentProduct.productName,
              quantity: qty,
              unitPrice: Number(unitPrice) || billTotal / qty,
              lineTotal: billTotal,
            }],
            idempotencyKey: String(idempotencyKey),
            totalBill: billTotal,
            paidAmount: paid,
            dueAmount: resultingBalance,
            paymentDate: paymentDate || getBusinessDate(),
            paymentStatus: paid >= billTotal ? "Paid" : paid > 0 ? "Partial" : "Pending",
          });
          await payment.save();
          paymentSaved = true;

          const updatedCustomer = await Customer.findOneAndUpdate(
            { _id: customerId, adminId },
            { $inc: { totalDue: billTotal - paid } },
            { new: true }
          );
          if (!updatedCustomer) throw new Error("Customer balance could not be updated.");
          customerUpdated = true;

          return res.status(201).json({
            success: true,
            message: `Sale saved: ${qty} × ${currentProduct.productName} for ${customer.customerName}. Bill ₹${billTotal.toLocaleString("en-IN")}, paid ₹${paid.toLocaleString("en-IN")}, due ₹${(billTotal - paid).toLocaleString("en-IN")}; customer balance ₹${(Number(updatedCustomer.totalDue) || 0).toLocaleString("en-IN")}. Stock remaining: ${updatedProduct.stockAvailable}.`,
            payment,
            customerTotalDue: updatedCustomer.totalDue,
            productStock: updatedProduct.stockAvailable,
          });
        } catch (error) {
          if (customerUpdated) {
            await Customer.updateOne({ _id: customerId, adminId }, { $inc: { totalDue: -(billTotal - paid) } }).catch(() => {});
          }
          if (paymentSaved && payment) await Payment.deleteOne({ _id: payment._id, adminId }).catch(() => {});
          if (stockReserved) await Product.updateOne({ _id: productId, adminId }, { $inc: { stockAvailable: qty } }).catch(() => {});
          if (error.code === 11000) {
            const prior = await Payment.findOne({ adminId, idempotencyKey: String(idempotencyKey) });
            if (prior) return res.status(200).json({ success: true, duplicate: true, payment: prior, message: "This sale was already saved." });
          }
          throw error;
        }
      }

      case "ADD_CUSTOMER": {
        const { customerName, shopName, phoneNumber, address } = details;
        const nameCheck = validateMeaningfulText(customerName, "Customer name", { minLen: 2, minLetters: 2 });
        if (!nameCheck.valid) {
          return res.status(400).json({ success: false, message: nameCheck.message });
        }
        const phoneCheck = validateMobileNumber(phoneNumber);
        if (!phoneCheck.valid) {
          return res.status(400).json({ success: false, message: phoneCheck.message });
        }
        const shopCheck = validateMeaningfulText(shopName, "Shop name", { minLen: 2, minLetters: 2, allowEmpty: true });
        if (!shopCheck.valid) {
          return res.status(400).json({ success: false, message: shopCheck.message });
        }
        const addrCheck = validateMeaningfulText(address, "Address", { minLen: 3, minLetters: 2, allowEmpty: true });
        if (!addrCheck.valid) {
          return res.status(400).json({ success: false, message: addrCheck.message });
        }

        const cleanName = nameCheck.value;
        const cleanPhone = phoneCheck.value;
        const existingCustomer = await Customer.findOne({
          adminId,
          $or: [
            { customerName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") } },
            { phoneNumber: cleanPhone },
          ],
        }).lean();

        if (existingCustomer) {
          return res.status(409).json({
            success: false,
            duplicate: true,
            message: `Customer "${existingCustomer.customerName}" already exists (Phone: ${existingCustomer.phoneNumber}). Nothing was saved.`,
          });
        }

        const newCust = new Customer({
          adminId,
          customerName: cleanName,
          shopName: shopCheck.value,
          phoneNumber: cleanPhone,
          address: addrCheck.value,
          totalDue: 0,
        });

        await newCust.save();

        return res.status(201).json({
          success: true,
          message: `Customer ${cleanName} successfully added!`,
          customer: newCust,
        });
      }

      case "UPDATE_CUSTOMER": {
        const { customerId, customerName, newCustomerName, phoneNumber, shopName, address } = details;
        let customer = null;
        if (customerId && mongoose.Types.ObjectId.isValid(customerId)) {
          customer = await Customer.findOne({ _id: customerId, adminId });
        }
        if (!customer && customerName) {
          customer = await Customer.findOne({
            adminId,
            customerName: { $regex: new RegExp(`^${escapeRegex(customerName.trim())}$`, "i") },
          });
        }

        if (!customer) {
          return res.status(404).json({ success: false, message: "Customer record not found." });
        }

        if (phoneNumber && String(phoneNumber).trim()) {
          const phoneCheck = validateMobileNumber(phoneNumber);
          if (!phoneCheck.valid) {
            return res.status(400).json({ success: false, message: phoneCheck.message });
          }
          customer.phoneNumber = phoneCheck.value;
        }
        if (shopName !== undefined && String(shopName).trim()) {
          const shopCheck = validateMeaningfulText(shopName, "Shop name", { minLen: 2, minLetters: 2 });
          if (!shopCheck.valid) return res.status(400).json({ success: false, message: shopCheck.message });
          customer.shopName = shopCheck.value;
        }
        if (address !== undefined && String(address).trim()) {
          const addrCheck = validateMeaningfulText(address, "Address", { minLen: 3, minLetters: 2 });
          if (!addrCheck.valid) return res.status(400).json({ success: false, message: addrCheck.message });
          customer.address = addrCheck.value;
        }
        if (newCustomerName && String(newCustomerName).trim()) {
          const nameCheck = validateMeaningfulText(newCustomerName, "Customer name", { minLen: 2, minLetters: 2 });
          if (!nameCheck.valid) return res.status(400).json({ success: false, message: nameCheck.message });
          customer.customerName = nameCheck.value;
        }

        await customer.save();

        return res.status(200).json({
          success: true,
          message: `Updated customer "${customer.customerName}" (Phone: ${customer.phoneNumber}).`,
          customer,
        });
      }

      case "ADD_PRODUCT": {
        const { productName, productType, size, price, quantity, stockAvailable } = details;
        if (!productName || !productType || !size || price === undefined) {
          return res.status(400).json({ success: false, message: "All product fields are required." });
        }

        const numericPrice = Number(price);
        if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
          return res.status(400).json({ success: false, message: "Product price must be greater than ₹0." });
        }

        const numericStock = Number(stockAvailable ?? quantity ?? 0);
        if (!Number.isFinite(numericStock) || numericStock < 0) {
          return res.status(400).json({ success: false, message: "Product stock cannot be negative." });
        }

        const cleanProductName = productName.trim();
        const duplicateProduct = await Product.findOne({
          adminId,
          productName: { $regex: new RegExp(`^${escapeRegex(cleanProductName)}$`, "i") },
        }).lean();

        if (duplicateProduct) {
          return res.status(409).json({
            success: false,
            duplicate: true,
            message: `Product "${duplicateProduct.productName}" already exists in inventory. Nothing was saved.`,
          });
        }

        const newProd = new Product({
          adminId,
          productName: cleanProductName,
          productType: productType.trim(),
          size: size.trim(),
          price: numericPrice,
          quantity: Number(quantity ?? numericStock) || 0,
          stockAvailable: numericStock,
        });

        await newProd.save();

        return res.status(201).json({
          success: true,
          message: `Product "${newProd.productName}" (${newProd.size}) added at ₹${newProd.price} with stock ${newProd.stockAvailable}!`,
          product: newProd,
        });
      }

      case "UPDATE_PRODUCT": {
        const { productId, productName, newProductName, price, stockAvailable, size, productType } = details;
        let product = null;
        if (productId && mongoose.Types.ObjectId.isValid(productId)) {
          product = await Product.findOne({ _id: productId, adminId });
        }
        if (!product && productName) {
          product = await Product.findOne({
            adminId,
            productName: { $regex: new RegExp(`^${escapeRegex(productName.trim())}$`, "i") },
          });
        }

        if (!product) {
          return res.status(404).json({ success: false, message: "Product record not found in inventory." });
        }

        if (price !== undefined) {
          const nextPrice = Number(price);
          if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
            return res.status(400).json({ success: false, message: "Invalid price. Product price must be greater than ₹0." });
          }
          product.price = nextPrice;
        }

        if (stockAvailable !== undefined) {
          const nextStock = Number(stockAvailable);
          if (!Number.isFinite(nextStock) || nextStock < 0) {
            return res.status(400).json({ success: false, message: "Invalid stock value. Stock cannot be negative." });
          }
          product.stockAvailable = nextStock;
        }

        if (size) product.size = String(size).trim();
        if (productType) product.productType = String(productType).trim();
        if (newProductName) product.productName = String(newProductName).trim();

        await product.save();

        return res.status(200).json({
          success: true,
          message: `Updated "${product.productName}": Price ₹${product.price}, Stock ${product.stockAvailable}.`,
          product,
        });
      }

      case "DELETE_PRODUCT": {
        const { productId, productName } = details;
        let deleted = null;
        if (productId && mongoose.Types.ObjectId.isValid(productId)) {
          deleted = await Product.findOneAndDelete({ _id: productId, adminId });
        }
        if (!deleted && productName) {
          deleted = await Product.findOneAndDelete({
            adminId,
            productName: { $regex: new RegExp(`^${escapeRegex(productName.trim())}$`, "i") },
          });
        }
        if (!deleted) {
          return res.status(404).json({ success: false, message: "Product record not found in inventory." });
        }
        return res.status(200).json({
          success: true,
          message: `Product "${deleted.productName}" deleted from inventory.`,
          product: deleted,
        });
      }

      case "UPDATE_PRODUCT_STOCK": {
        const { productId, productName, newStock } = details;
        const targetStock = Number(newStock);

        if (isNaN(targetStock) || targetStock < 0) {
          return res.status(400).json({ success: false, message: "Invalid stock value. Stock cannot be negative." });
        }

        let product;
        if (productId && mongoose.Types.ObjectId.isValid(productId)) {
          product = await Product.findOne({ _id: productId, adminId });
        }
        if (!product && productName) {
          product = await Product.findOne({
            adminId,
            productName: { $regex: new RegExp(`^${productName.trim()}$`, "i") },
          });
        }

        if (!product) {
          return res.status(404).json({ success: false, message: "Product record not found in inventory." });
        }

        const oldStock = product.stockAvailable;
        product.stockAvailable = targetStock;
        await product.save();

        return res.status(200).json({
          success: true,
          message: `Stock for "${product.productName}" updated from ${oldStock} to ${targetStock} units.`,
          product,
        });
      }

      case "ADD_PURCHASE":
      case "CREATE_PURCHASE": {
        const { companyName, productName, quantity, price, grandTotal, paidAmount, purchaseDate } = details;
        if (!companyName || !productName) {
          return res.status(400).json({ success: false, message: "Company name and product name are required for purchase." });
        }

        const qty = Number(quantity) || 1;
        const unitPrice = Number(price) || 0;
        const total = Number(grandTotal) || (qty * unitPrice);
        const paid = Number(paidAmount) || 0;
        const due = total - paid;

        // Duplicate check within 30s
        const thirtySecsAgo = new Date(Date.now() - 30000);
        const duplicate = await Purchase.findOne({
          adminId,
          companyName: companyName.trim(),
          grandTotal: total,
          createdAt: { $gte: thirtySecsAgo },
        });

        if (duplicate) {
          return res.status(409).json({ success: false, message: "Duplicate purchase detected within 30 seconds." });
        }

        const newPurchase = new Purchase({
          adminId,
          companyName: companyName.trim(),
          purchaseDate: purchaseDate || getBusinessDate(),
          items: [
            {
              productName: productName.trim(),
              quantity: qty,
              price: unitPrice,
              itemTotal: qty * unitPrice,
            },
          ],
          grandTotal: total,
          paidAmount: paid,
          dueAmount: due,
        });

        await newPurchase.save();

        // Optionally update existing product stock if present in inventory
        await Product.findOneAndUpdate(
          { adminId, productName: { $regex: new RegExp(`^${productName.trim()}$`, "i") } },
          { $inc: { stockAvailable: qty } }
        );

        return res.status(201).json({
          success: true,
          message: `Purchase of ${qty}x "${productName}" from ${companyName} for ₹${total.toLocaleString("en-IN")} recorded.`,
          purchase: newPurchase,
        });
      }

      default:
        return res.status(400).json({ success: false, message: `Unsupported action type: ${actionType}` });
    }
  } catch (err) {
    console.error("Execute Action Error:", err);
    return res.status(500).json({ success: false, message: "Action failed: " + err.message });
  }
};
