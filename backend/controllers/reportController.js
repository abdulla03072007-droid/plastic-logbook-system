const Payment = require("../models/Payment");
const Customer = require("../models/Customer");
const Product = require("../models/Product");
const Purchase = require("../models/Purchase");
const { getBusinessDate } = require("../services/businessDate");

// GET DAILY SALES REPORT
exports.getDailySalesReport = async (req, res) => {
  try {
    const today = new Date();
    const date = getBusinessDate(today);

    const payments = await Payment.find({
      adminId: req.admin.id,
      paymentDate: date,
    });

    const totalSales = payments.reduce((sum, payment) => sum + Number(payment.totalBill || 0), 0);
    const totalPaid = payments.reduce((sum, payment) => sum + Number(payment.paidAmount || 0), 0);
    const totalDue = payments.reduce((sum, payment) => sum + Number(payment.totalBill || 0) - Number(payment.paidAmount || 0), 0);

    return res.status(200).json({
      success: true,
      report: {
        date,
        totalTransactions: payments.length,
        totalSales,
        totalPaid,
        totalDue,
        payments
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

// GET MONTHLY SALES REPORT
exports.getMonthlySalesReport = async (req, res) => {
  try {
    const today = new Date();
    const month = getBusinessDate(today).slice(0, 7);

    const payments = await Payment.find({
      adminId: req.admin.id,
      paymentDate: { $regex: `^${month}` },
    });

    const totalSales = payments.reduce((sum, payment) => sum + Number(payment.totalBill || 0), 0);
    const totalPaid = payments.reduce((sum, payment) => sum + Number(payment.paidAmount || 0), 0);
    const totalDue = payments.reduce((sum, payment) => sum + Number(payment.totalBill || 0) - Number(payment.paidAmount || 0), 0);

    return res.status(200).json({
      success: true,
      report: {
        month,
        totalTransactions: payments.length,
        totalSales,
        totalPaid,
        totalDue,
        payments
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

// GET CREDIT PENDING REPORT
exports.getCreditPendingReport = async (req, res) => {
  try {
    const pendingPayments = await Payment.find({
      adminId: req.admin.id,
      paymentStatus: { $in: ["Pending", "Partial"] }
    }).sort({ createdAt: -1 });

    const customers = await Customer.find({ adminId: req.admin.id }).select("totalDue").lean();
    const totalCreditAmount = customers.reduce((sum, customer) => sum + Math.max(0, Number(customer.totalDue || 0)), 0);

    return res.status(200).json({
      success: true,
      report: {
        totalPendingTransactions: pendingPayments.length,
        totalCreditAmount,
        payments: pendingPayments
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

// GET DASHBOARD STATS
exports.getDashboardStats = async (req, res) => {
  try {
    const totalProducts = await Product.countDocuments({ adminId: req.admin.id });
    const totalCustomers = await Customer.countDocuments({ adminId: req.admin.id });

    const todaysSales = await Payment.find({
      adminId: req.admin.id,
      paymentDate: getBusinessDate()
    });

    const totalSalesToday = todaysSales.reduce((sum, p) => sum + Number(p.totalBill || 0), 0);
    const totalPaidToday = todaysSales.reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);

    const customersWithDue = await Customer.find({ adminId: req.admin.id, totalDue: { $gt: 0 } }).select("totalDue").lean();
    const totalCreditPending = customersWithDue.reduce((sum, customer) => sum + Number(customer.totalDue || 0), 0);

    const pendingPayments = await Payment.find({
      adminId: req.admin.id,
      paymentStatus: { $in: ["Pending", "Partial"] }
    });

    const allPurchases = await Purchase.find({ adminId: req.admin.id });
    const totalPurchaseSpent = allPurchases.reduce((sum, p) => sum + Number(p.grandTotal || 0), 0);

    // Recent activity (last 5 payments, last 5 purchases)
    const recentPayments = await Payment.find({ adminId: req.admin.id }).sort({ createdAt: -1 }).limit(5);
    const recentPurchases = await Purchase.find({ adminId: req.admin.id }).sort({ createdAt: -1 }).limit(5);
    const lowStockProducts = await Product.find({ adminId: req.admin.id, stockAvailable: { $lte: 10 } }).limit(5);

    return res.status(200).json({
      success: true,
      stats: {
        totalProducts,
        totalCustomers,
        todaysSales: totalSalesToday,
        todaysPaid: totalPaidToday,
        creditPending: totalCreditPending,
        totalPurchaseSpent,
        recentPayments,
        recentPurchases,
        lowStockProducts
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

// GET SALES VS PURCHASES CASHFLOW & TOP-SELLING PRODUCTS ANALYTICS
exports.getBusinessAnalytics = async (req, res) => {
  try {
    const todayIso = getBusinessDate(new Date());
    const currentMonth = todayIso.slice(0, 7);

    const [payments, purchases] = await Promise.all([
      Payment.find({ adminId: req.admin.id }).lean(),
      Purchase.find({ adminId: req.admin.id }).lean(),
    ]);

    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
        new Date(Date.now() - i * 86400000)
      );
      const salesInflow = payments
        .filter((p) => p.paymentDate === iso)
        .reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);
      const salesBilled = payments
        .filter((p) => p.paymentDate === iso)
        .reduce((sum, p) => sum + Number(p.totalBill || 0), 0);
      const purchaseExpense = purchases
        .filter((p) => p.purchaseDate === iso)
        .reduce((sum, p) => sum + Number(p.grandTotal || 0), 0);

      days.push({
        iso,
        salesInflow,
        salesBilled,
        purchaseExpense,
        netCashflow: salesInflow - purchaseExpense,
      });
    }

    const monthlySalesBilled = payments
      .filter((p) => String(p.paymentDate || "").startsWith(currentMonth))
      .reduce((sum, p) => sum + Number(p.totalBill || 0), 0);
    const monthlyCollections = payments
      .filter((p) => String(p.paymentDate || "").startsWith(currentMonth))
      .reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);
    const monthlyPurchases = purchases
      .filter((p) => String(p.purchaseDate || "").startsWith(currentMonth))
      .reduce((sum, p) => sum + Number(p.grandTotal || 0), 0);
    const totalSupplierDue = purchases.reduce((sum, p) => sum + Math.max(0, Number(p.dueAmount || 0)), 0);

    const productTotals = new Map();
    for (const pay of payments) {
      for (const item of pay.items || []) {
        const key = String(item.productName || "").trim();
        if (!key) continue;
        const prev = productTotals.get(key) || { productName: key, unitsSold: 0, revenue: 0 };
        prev.unitsSold += Number(item.quantity || 0);
        prev.revenue += Number(item.lineTotal || (Number(item.quantity || 0) * Number(item.unitPrice || 0)));
        productTotals.set(key, prev);
      }
    }
    const topProducts = [...productTotals.values()]
      .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold)
      .slice(0, 8);

    return res.status(200).json({
      success: true,
      analytics: {
        currentMonth,
        monthlySalesBilled,
        monthlyCollections,
        monthlyPurchases,
        monthlyNetCashflow: monthlyCollections - monthlyPurchases,
        totalSupplierDue,
        days,
        topProducts,
      },
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
