const Customer = require("../models/Customer");
const Payment = require("../models/Payment");

const transactionDelta = (payment) => Number(payment.totalBill || 0) - Number(payment.paidAmount || 0);
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const paymentQueryForCustomer = (adminId, customer) => ({
  adminId,
  $or: [
    { customerId: customer._id },
    {
      customerId: { $exists: false },
      customerName: { $regex: new RegExp(`^${escapeRegex(customer.customerName.trim())}$`, "i") },
    },
  ],
});

const ensureOpeningBalance = async (customer, adminId) => {
  if (customer.openingBalance !== undefined && customer.openingBalance !== null) {
    return Number(customer.openingBalance) || 0;
  }
  const payments = await Payment.find(paymentQueryForCustomer(adminId, customer)).select("totalBill paidAmount").lean();
  const recordedDelta = payments.reduce((sum, payment) => sum + transactionDelta(payment), 0);
  customer.openingBalance = (Number(customer.totalDue) || 0) - recordedDelta;
  await customer.save();
  return customer.openingBalance;
};

const syncCustomerLedger = async (adminId, customerId) => {
  const customer = await Customer.findOne({ _id: customerId, adminId });
  if (!customer) return null;

  let balance = await ensureOpeningBalance(customer, adminId);
  const payments = await Payment.find(paymentQueryForCustomer(adminId, customer)).sort({ createdAt: 1, _id: 1 });
  for (const payment of payments) {
    if (!payment.customerId) payment.customerId = customer._id;
    balance += transactionDelta(payment);
    payment.dueAmount = balance;
    const transactionDue = Number(payment.totalBill || 0) - Number(payment.paidAmount || 0);
    payment.paymentStatus = transactionDue <= 0 ? "Paid" : Number(payment.paidAmount || 0) > 0 ? "Partial" : "Pending";
    await payment.save();
  }

  customer.totalDue = balance;
  await customer.save();
  return customer;
};

module.exports = { syncCustomerLedger, ensureOpeningBalance, transactionDelta };
