/**
 * aiTools.js - Safe, Tenant-Isolated Business Intelligence & Action Tools
 * Directly grounded in MongoDB collections (Product, Customer, Payment, Purchase).
 * 
 * Strict Security Rules:
 * 1. EVERY query strictly filtered by adminId.
 * 2. Model never constructs arbitrary database queries.
 * 3. Read queries execute with sensible limits and pagination.
 * 4. Write operations ONLY generate structured proposals (propose_*).
 * 5. Explicit human button click in UI required to commit any mutation.
 */

const mongoose = require("mongoose");
const Customer = require("../models/Customer");
const Product = require("../models/Product");
const Payment = require("../models/Payment");
const Purchase = require("../models/Purchase");
const { escapeRegex } = require("./voiceCommandParser");
const { getBusinessDate } = require("./businessDate");
const { validateMobileNumber, validateMeaningfulText } = require("../utils/validation");

const toObjectId = (id) =>
  mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(id) : id;

const findExactCustomer = async (adminId, name) => {
  const q = String(name || "").trim();
  if (!q) return { customer: null, similar: [] };
  const exact = await Customer.find({
    adminId,
    customerName: { $regex: `^${escapeRegex(q)}$`, $options: "i" },
  }).limit(2).lean();
  if (exact.length === 1) return { customer: exact[0], similar: [] };
  if (exact.length > 1) return { customer: null, similar: exact };
  const similar = await Customer.find({
    adminId,
    customerName: { $regex: `^${escapeRegex(q)}`, $options: "i" },
  }).limit(6).lean();
  return { customer: null, similar };
};

const findExactProduct = async (adminId, name) => {
  const q = String(name || "").trim();
  if (!q) return { product: null, similar: [] };
  const exact = await Product.find({
    adminId,
    productName: { $regex: `^${escapeRegex(q)}$`, $options: "i" },
  }).limit(2).lean();
  if (exact.length === 1) return { product: exact[0], similar: [] };
  if (exact.length > 1) return { product: null, similar: exact };
  const similar = await Product.find({
    adminId,
    productName: { $regex: `^${escapeRegex(q)}`, $options: "i" },
  }).limit(6).lean();
  return { product: null, similar };
};

// ── BUSINESS TOOL DEFINITIONS ────────────────────────────────────────────────
const TOOL_DEFINITIONS = [
  // ── 1. PRODUCTS & STOCK ──────────────────────────────────────────────────
  {
    name: "list_all_products",
    description: "Get list of all inventory products with name, type, size, unit price, available stock, and stock value. Supports optional minPrice / maxPrice filters (e.g. products priced below ₹100).",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Maximum products to return (default 50, max 50)" },
        maxPrice: { type: "number", description: "Optional exclusive/inclusive upper price filter (products with price < maxPrice or <= maxPrice; set strictBelow: true for strictly below)" },
        minPrice: { type: "number", description: "Optional minimum price filter" },
        strictBelow: { type: "boolean", description: "When true with maxPrice, match strictly price < maxPrice (e.g. 'below ₹100')" },
      },
    },
  },
  {
    name: "check_product_stock",
    description: "Read-only query: Check current available stock, size, and selling price for a specific product. Use when user asks to check, view, or query stock (e.g. 'check stock for X', 'how much stock is left').",
    parameters: {
      type: "object",
      properties: {
        productName: { type: "string", description: "Name or partial name of the product" },
      },
      required: ["productName"],
    },
  },
  {
    name: "search_products",
    description: "Search products in the catalog by name, category, or size.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search keyword" },
      },
      required: ["query"],
    },
  },
  {
    name: "list_low_stock_products",
    description: "List all products that have low stock (equal or below the given threshold, default 10).",
    parameters: {
      type: "object",
      properties: {
        threshold: { type: "number", description: "Stock threshold, default is 10" },
      },
    },
  },
  {
    name: "list_highest_stock_products",
    description: "List products with the highest available inventory stock.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Number of products (default 5)" },
      },
    },
  },
  {
    name: "get_inventory_valuation",
    description: "Calculate each product's stock value (price × stock), total inventory value, highest-priced product, and highest-stock product from real MongoDB inventory.",
    parameters: {
      type: "object",
      properties: {},
    },
  },

  // ── 2. CUSTOMERS & BALANCES ──────────────────────────────────────────────
  {
    name: "list_all_customers",
    description: "List all customers with shop names, phone numbers, and current outstanding balances.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max customers to return (default 20)" },
        sort: { type: "string", enum: ["name", "latest"] },
      },
    },
  },
  {
    name: "get_customer_balance",
    description: "Look up a customer's real current balance, due amount, shop details, and recent payment history.",
    parameters: {
      type: "object",
      properties: {
        customerName: { type: "string", description: "Name or partial name of customer" },
      },
      required: ["customerName"],
    },
  },
  {
    name: "list_top_debtors",
    description: "Get list of customers with the highest outstanding due/balance (who owes money).",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Maximum customers to return (default 5, max 15)" },
      },
    },
  },
  {
    name: "search_customers",
    description: "Search customer directory by name, shop name, or phone number.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search keyword" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_customer_history",
    description: "Get complete transaction ledger history for a specific customer.",
    parameters: {
      type: "object",
      properties: {
        customerName: { type: "string", description: "Name of customer" },
        limit: { type: "number", description: "Max transactions to return (default 10)" },
      },
      required: ["customerName"],
    },
  },

  // ── 3. PAYMENTS & TRANSACTIONS ────────────────────────────────────────────
  {
    name: "list_recent_payments",
    description: "Fetch recent payment and credit billing transactions recorded in the system.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max transactions to return (default 10)" },
      },
    },
  },
  {
    name: "list_pending_payments",
    description: "List transactions where payment is still pending or partially paid.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max transactions (default 10)" },
      },
    },
  },

  // ── 4. SALES & PURCHASES ─────────────────────────────────────────────────
  {
    name: "get_daily_summary",
    description: "Get validated sales numbers for a specific date: total billed, collections, and new dues.",
    parameters: {
      type: "object",
      properties: {
        date: { type: "string", description: "Date in YYYY-MM-DD format (defaults to today)" },
      },
    },
  },
  {
    name: "get_monthly_summary",
    description: "Get monthly revenue, total collections, and transaction count for a given month and year.",
    parameters: {
      type: "object",
      properties: {
        year: { type: "number", description: "Year e.g. 2026" },
        month: { type: "number", description: "Month 1-12 (defaults to current month)" },
      },
    },
  },
  {
    name: "get_top_selling_products",
    description: "Summarize itemized products sold, ordered by units sold.",
    parameters: { type: "object", properties: { limit: { type: "number" } } },
  },
  {
    name: "get_total_collected",
    description: "Sum payments actually collected from customers.",
    parameters: { type: "object", properties: { period: { type: "string", enum: ["all", "today", "month"] } } },
  },
  {
    name: "list_recent_purchases",
    description: "Get recent raw material or inward stock purchases recorded from suppliers.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Number of records (default 5, max 20)" },
      },
    },
  },

  // ── 5. COMPREHENSIVE BUSINESS OVERVIEW & REPORTS ──────────────────────────
  {
    name: "get_business_overview",
    description: "Get a 360-degree business summary: total customers, total products, total stock, total pending receivables, and supplier purchases.",
    parameters: {
      type: "object",
      properties: {},
    },
  },

  // ── 6. PROPOSALS FOR TWO-PHASE WRITE OPERATIONS ───────────────────────────
  {
    name: "propose_sale",
    description: "Prepare an itemized customer sale with catalog product, quantity, total bill, paid amount, due balance and stock decrement. Never commits without explicit user confirmation.",
    parameters: {
      type: "object",
      properties: {
        customerName: { type: "string", description: "Registered customer who bought the product" },
        productName: { type: "string", description: "Exact or unambiguous catalog product name" },
        quantity: { type: "number", description: "Positive whole-number quantity sold" },
        totalBill: { type: "number", description: "Sale total in INR; if omitted, use catalog price times quantity" },
        paidAmount: { type: "number", description: "Amount received in INR" },
      },
      required: ["customerName", "productName", "quantity"],
    },
  },
  {
    name: "propose_payment",
    description: "Prepare a payment entry proposal for human confirmation. Calculates previous balance, bill, paid amount, and resultant balance. NEVER commits without UI confirmation.",
    parameters: {
      type: "object",
      properties: {
        customerName: { type: "string", description: "Name of customer" },
        paidAmount: { type: "number", description: "Amount paid in INR" },
        totalBill: { type: "number", description: "New bill or invoice amount in INR (default 0)" },
        paymentDate: { type: "string", description: "Payment date in YYYY-MM-DD format" },
      },
      required: ["customerName", "paidAmount"],
    },
  },
  {
    name: "propose_add_customer",
    description: "Prepare a new customer record proposal for human confirmation. NEVER commits without UI confirmation.",
    parameters: {
      type: "object",
      properties: {
        customerName: { type: "string", description: "Customer full name" },
        shopName: { type: "string", description: "Shop or business name" },
        phoneNumber: { type: "string", description: "Contact phone number" },
        address: { type: "string", description: "Physical shop or delivery address" },
      },
      required: ["customerName", "phoneNumber"],
    },
  },
  {
    name: "propose_update_customer",
    description: "Write action proposal: Update an existing customer's phone number, shop name, address, or name. Call this tool DIRECTLY when asked to change/update a customer's details. NEVER commits without UI confirmation.",
    parameters: {
      type: "object",
      properties: {
        customerName: { type: "string", description: "Exact or unambiguous existing customer name" },
        phoneNumber: { type: "string", description: "Updated phone number" },
        shopName: { type: "string", description: "Updated shop or business name" },
        address: { type: "string", description: "Updated physical address" },
        newCustomerName: { type: "string", description: "Optional renamed customer name" },
      },
      required: ["customerName"],
    },
  },
  {
    name: "propose_add_product",
    description: "Prepare a new product catalog proposal for human confirmation. NEVER commits without UI confirmation.",
    parameters: {
      type: "object",
      properties: {
        productName: { type: "string", description: "Product name" },
        productType: { type: "string", description: "Category/Type e.g. Bag, Pipe, Container" },
        size: { type: "string", description: "Size/Dimensions e.g. 20mm, 1kg, 50x70" },
        price: { type: "number", description: "Unit selling price in INR" },
        quantity: { type: "number", description: "Total quantity added" },
        stockAvailable: { type: "number", description: "Initial available stock" },
      },
      required: ["productName", "productType", "size", "price"],
    },
  },
  {
    name: "propose_update_product",
    description: "Write action proposal: Update an existing product's price, stock (absolute newStock or relative stockDelta), size, type, or name. Call this tool DIRECTLY for any price/product update (it reads current price/stock automatically; do NOT call check_product_stock first). Validates product exists and values are valid (price > 0, stock >= 0). NEVER commits without UI confirmation.",
    parameters: {
      type: "object",
      properties: {
        productName: { type: "string", description: "Exact or unambiguous existing product name" },
        newPrice: { type: "number", description: "New selling price in INR (must be > 0)" },
        newStock: { type: "number", description: "New absolute stock quantity (must be >= 0)" },
        stockDelta: { type: "number", description: "Relative stock change (positive to increase, negative to reduce)" },
        newSize: { type: "string", description: "Optional updated size/unit" },
        newProductType: { type: "string", description: "Optional updated product category/type" },
        newProductName: { type: "string", description: "Optional renamed product name" },
      },
      required: ["productName"],
    },
  },
  {
    name: "propose_update_stock",
    description: "Write action proposal: Prepare a stock adjustment proposal to set or adjust product inventory (supports absolute newStock OR relative delta like +20 or -10). Call this tool DIRECTLY whenever the user asks to set, update, increase, add, decrease, or reduce stock (it reads current stock automatically; do NOT call check_product_stock first). NEVER commits without UI confirmation.",
    parameters: {
      type: "object",
      properties: {
        productName: { type: "string", description: "Name of the product" },
        newStock: { type: "number", description: "New absolute available stock count (must be >= 0)" },
        delta: { type: "number", description: "Relative stock change (e.g. 20 to increase by 20, -10 to reduce by 10)" },
        reason: { type: "string", description: "Reason for adjustment (e.g. inward arrival, recount)" },
      },
      required: ["productName"],
    },
  },
  {
    name: "propose_delete_product",
    description: "Write action proposal: Prepare deletion of a product from inventory. ALWAYS requires explicit user confirmation before deleting.",
    parameters: {
      type: "object",
      properties: {
        productName: { type: "string", description: "Name of the product to delete" },
      },
      required: ["productName"],
    },
  },
  {
    name: "propose_add_purchase",
    description: "Prepare a supplier inward purchase entry proposal for human confirmation. NEVER commits without UI confirmation.",
    parameters: {
      type: "object",
      properties: {
        companyName: { type: "string", description: "Supplier company name" },
        productName: { type: "string", description: "Name of item purchased" },
        quantity: { type: "number", description: "Quantity purchased" },
        price: { type: "number", description: "Unit purchase price" },
        paidAmount: { type: "number", description: "Amount paid to supplier" },
        purchaseDate: { type: "string", description: "Date YYYY-MM-DD" },
      },
      required: ["companyName", "productName", "quantity", "price"],
    },
  },

  // ── 7. UI NAVIGATION ACTIONS ──────────────────────────────────────────────
  {
    name: "navigate_to_page",
    description: "Navigate the user's app screen to a specific logbook page (optionally pre-filtering by a customer or product search term). Use when the user asks to open, view, or go to a section like Payments, Customers, Products, Purchases, Reports, Dashboard, or Profile.",
    parameters: {
      type: "object",
      properties: {
        page: {
          type: "string",
          enum: ["dashboard", "products", "customers", "payments", "purchases", "reports", "profile"],
          description: "Target page name",
        },
        search: {
          type: "string",
          description: "Optional search query to pre-fill on the target page (e.g., customer or product name)",
        },
      },
      required: ["page"],
    },
  },
];

/**
 * Execute a backend tool safely with tenant isolation.
 */
const executeTool = async (name, args = {}, adminIdRaw) => {
  const adminId = toObjectId(adminIdRaw);

  switch (name) {
    // ── PRODUCTS ──────────────────────────────────────────────────────────
    case "list_all_products": {
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 50);
      const query = { adminId };
      const priceFilter = {};
      if (args.maxPrice != null && Number.isFinite(Number(args.maxPrice))) {
        priceFilter[args.strictBelow === false ? "$lte" : "$lt"] = Number(args.maxPrice);
      }
      if (args.minPrice != null && Number.isFinite(Number(args.minPrice))) {
        priceFilter.$gte = Number(args.minPrice);
      }
      if (Object.keys(priceFilter).length > 0) {
        query.price = priceFilter;
      }

      const products = await Product.find(query)
        .sort({ productName: 1 })
        .limit(limit)
        .lean();

      const totalInventoryValue = products.reduce(
        (sum, p) => sum + Number(p.price || 0) * Number(p.stockAvailable || 0),
        0
      );

      return {
        totalFound: products.length,
        totalInventoryValue: `₹${totalInventoryValue.toLocaleString("en-IN")}`,
        message: products.length > 0
          ? `Found ${products.length} product${products.length === 1 ? "" : "s"}: ${products.map((p) => `${p.productName} (Price: ₹${p.price}, Stock: ${p.stockAvailable}, Value: ₹${(Number(p.price || 0) * Number(p.stockAvailable || 0)).toLocaleString("en-IN")})`).join("; ")}.`
          : "No products matched that criteria in your inventory.",
        products: products.map((p) => ({
          name: p.productName,
          type: p.productType,
          size: p.size,
          price: `₹${p.price}`,
          unitPrice: Number(p.price || 0),
          stockAvailable: p.stockAvailable,
          stockValue: `₹${(Number(p.price || 0) * Number(p.stockAvailable || 0)).toLocaleString("en-IN")}`,
          lowStock: p.stockAvailable <= 10,
        })),
      };
    }

    case "check_stock":
    case "check_product_stock": {
      const q = (args.productName || "").trim();
      let product = await Product.findOne({
        adminId,
        productName: { $regex: `^${escapeRegex(q)}$`, $options: "i" },
      }).lean();
      if (!product) {
        product = await Product.findOne({
          adminId,
          productName: { $regex: new RegExp(escapeRegex(q), "i") },
        }).lean();
      }
      if (!product && /s$/i.test(q)) {
        const singular = q.replace(/s$/i, "");
        product = await Product.findOne({ adminId, productName: { $regex: `^${escapeRegex(singular)}$`, $options: "i" } }).lean();
      }

      if (!product) {
        return {
          found: false,
          message: `Product "${q}" was not found in your catalog.`,
        };
      }

      return {
        found: true,
        productId: product._id,
        productName: product.productName,
        productType: product.productType,
        size: product.size,
        price: `₹${product.price}`,
        stockAvailable: product.stockAvailable,
        isLowStock: Number(product.stockAvailable) <= 10,
        message: `Product "${product.productName}" has ${product.stockAvailable} units in stock (Price: ₹${product.price}).`,
      };
    }

    case "search_products": {
      const q = (args.query || "").trim();
      const products = await Product.find({
        adminId,
        $or: [
          { productName: { $regex: escapeRegex(q), $options: "i" } },
          { productType: { $regex: escapeRegex(q), $options: "i" } },
          { size: { $regex: escapeRegex(q), $options: "i" } },
        ],
      })
        .limit(10)
        .lean();

      return {
        query: q,
        count: products.length,
        message: products.length > 0
          ? `Found ${products.length} matching products: ${products.map(p => `${p.productName} (Stock: ${p.stockAvailable}, Price: ₹${p.price})`).join(', ')}.`
          : `No products matching "${q}" found in your catalog.`,
        products: products.map((p) => ({
          name: p.productName,
          type: p.productType,
          size: p.size,
          price: `₹${p.price}`,
          stock: p.stockAvailable,
        })),
      };
    }

    case "list_low_stock_products": {
      const threshold = Number(args.threshold) || 10;
      const products = await Product.find({
        adminId,
        stockAvailable: { $lte: threshold },
      })
        .sort({ stockAvailable: 1 })
        .limit(15)
        .lean();

      return {
        threshold,
        count: products.length,
        message: products.length > 0
          ? `Found ${products.length} products with low stock (<= ${threshold} units): ${products.map(p => `${p.productName} (${p.stockAvailable} left)`).join(', ')}.`
          : `All products currently have healthy inventory levels above ${threshold} units.`,
        products: products.map((p) => ({
          name: p.productName,
          size: p.size,
          stock: p.stockAvailable,
          price: `₹${p.price}`,
        })),
      };
    }

    case "list_highest_stock_products": {
      const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 15);
      const products = await Product.find({ adminId })
        .sort({ stockAvailable: -1 })
        .limit(limit)
        .lean();

      return {
        count: products.length,
        message: products.length > 0
          ? `Products with highest stock: ${products.map(p => `${p.productName} (${p.stockAvailable} units)`).join(', ')}.`
          : "No inventory products found.",
        products: products.map((p) => ({
          name: p.productName,
          size: p.size,
          stock: p.stockAvailable,
          price: `₹${p.price}`,
        })),
      };
    }

    case "get_inventory_valuation": {
      const products = await Product.find({ adminId }).sort({ productName: 1 }).lean();
      if (!products.length) {
        return {
          count: 0,
          totalInventoryValue: 0,
          formattedTotalValue: "₹0",
          products: [],
          message: "No products found in your inventory.",
        };
      }

      const items = products.map((p) => {
        const price = Number(p.price || 0);
        const stock = Number(p.stockAvailable || 0);
        const stockValue = price * stock;
        return {
          name: p.productName,
          size: p.size,
          price,
          formattedPrice: `₹${price.toLocaleString("en-IN")}`,
          stockAvailable: stock,
          stockValue,
          formattedStockValue: `₹${stockValue.toLocaleString("en-IN")}`,
        };
      });

      const totalInventoryValue = items.reduce((sum, item) => sum + item.stockValue, 0);
      const highestPriceProduct = [...items].sort((a, b) => b.price - a.price)[0];
      const highestStockProduct = [...items].sort((a, b) => b.stockAvailable - a.stockAvailable)[0];

      return {
        count: items.length,
        totalInventoryValue,
        formattedTotalValue: `₹${totalInventoryValue.toLocaleString("en-IN")}`,
        highestPriceProduct,
        highestStockProduct,
        products: items,
        message: `Inventory Valuation (${items.length} products): ${items.map((i) => `${i.name}: ${i.formattedPrice} × ${i.stockAvailable} = ${i.formattedStockValue}`).join("; ")}. Total Inventory Value: ₹${totalInventoryValue.toLocaleString("en-IN")}. Highest price: ${highestPriceProduct.name} (${highestPriceProduct.formattedPrice}). Highest stock: ${highestStockProduct.name} (${highestStockProduct.stockAvailable}).`,
      };
    }

    // ── CUSTOMERS ─────────────────────────────────────────────────────────
    case "list_all_customers": {
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 50);
      const customers = await Customer.find({ adminId })
        .sort(args.sort === "latest" ? { createdAt: -1 } : { customerName: 1 })
        .limit(limit)
        .lean();

      return {
        count: customers.length,
        message: customers.length > 0
          ? `You have ${customers.length} registered customers. Top customers: ${customers.slice(0, 5).map(c => `${c.customerName} (${c.shopName || 'Shop'}, Due: ₹${Number(c.totalDue || 0).toLocaleString('en-IN')})`).join(', ')}.`
          : "No customers registered yet.",
        customers: customers.map((c) => ({
          name: c.customerName,
          shop: c.shopName,
          phone: c.phoneNumber,
          totalDue: `₹${Number(c.totalDue || 0).toLocaleString("en-IN")}`,
        })),
      };
    }

    case "get_customer_balance": {
      const q = (args.customerName || "").trim();
      const { customer, similar } = await findExactCustomer(adminId, q);

      if (!customer) {
        return {
          found: false,
          ambiguous: similar.length > 0,
          matches: similar.map((entry) => entry.customerName),
          message: similar.length
            ? `I couldn't find an exact customer named "${q}". Did you mean ${similar.map((entry) => entry.customerName).join(", ")}?`
            : `Customer "${q}" was not found in records.`,
        };
      }

      const recentTx = await Payment.find({
        adminId,
        customerId: customer._id,
      })
        .sort({ createdAt: -1 })
        .limit(3)
        .lean();

      return {
        found: true,
        customerId: customer._id,
        customerName: customer.customerName,
        shopName: customer.shopName,
        phoneNumber: customer.phoneNumber,
        totalDue: Number(customer.totalDue || 0),
        formattedDue: `₹${Number(customer.totalDue || 0).toLocaleString("en-IN")}`,
        message: `Customer ${customer.customerName} (${customer.shopName || 'Shop'}) has an outstanding balance of ₹${Number(customer.totalDue || 0).toLocaleString("en-IN")}.`,
        recentTransactions: recentTx.map((t) => ({
          date: t.paymentDate,
          bill: t.totalBill,
          paid: t.paidAmount,
          dueAfter: t.dueAmount,
          status: t.paymentStatus,
        })),
      };
    }

    case "list_top_debtors": {
      const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 15);
      const debtors = await Customer.find({
        adminId,
        totalDue: { $gt: 0 },
      })
        .sort({ totalDue: -1 })
        .limit(limit)
        .select("customerName shopName phoneNumber totalDue")
        .lean();

      const totalPending = debtors.reduce((sum, c) => sum + (c.totalDue || 0), 0);

      return {
        count: debtors.length,
        totalPendingAcrossListed: `₹${totalPending.toLocaleString("en-IN")}`,
        message: debtors.length > 0
          ? `Top pending customer balances (Total: ₹${totalPending.toLocaleString("en-IN")}): ${debtors.map(d => `${d.customerName}: ₹${Number(d.totalDue).toLocaleString("en-IN")}`).join(', ')}.`
          : "Great news! There are no outstanding customer balances right now.",
        debtors: debtors.map((d) => ({
          name: d.customerName,
          shop: d.shopName,
          phone: d.phoneNumber,
          due: `₹${Number(d.totalDue).toLocaleString("en-IN")}`,
        })),
      };
    }

    case "search_customers": {
      const q = (args.query || "").trim();
      const exactNameMatches = q ? await Customer.find({
        adminId,
        customerName: { $regex: `^${escapeRegex(q)}$`, $options: "i" },
      }).limit(10).lean() : [];
      const customers = exactNameMatches.length ? exactNameMatches : await Customer.find({
        adminId,
        $or: [
          { customerName: { $regex: escapeRegex(q), $options: "i" } },
          { shopName: { $regex: escapeRegex(q), $options: "i" } },
          { phoneNumber: { $regex: escapeRegex(q), $options: "i" } },
        ],
      })
        .limit(10)
        .lean();

      return {
        count: customers.length,
        query: q,
        exactNameMatch: exactNameMatches.length > 0,
        message: customers.length
          ? `Found ${customers.length} matching customer${customers.length === 1 ? "" : "s"}: ${customers.map((c) => `${c.customerName}, phone ${c.phoneNumber}, balance ₹${Number(c.totalDue || 0).toLocaleString("en-IN")}`).join("; ")}.`
          : `No customer records matched "${q}".`,
        customers: customers.map((c) => ({
          name: c.customerName,
          shop: c.shopName,
          phone: c.phoneNumber,
          totalDue: `₹${Number(c.totalDue || 0).toLocaleString("en-IN")}`,
        })),
      };
    }

    case "get_customer_history": {
      const q = (args.customerName || "").trim();
      if (!q) return { found: false, message: "Please tell me which customer's payment history you want." };
      const { customer, similar } = await findExactCustomer(adminId, q);

      if (!customer) {
        return {
          found: false,
          message: similar.length
            ? `I couldn't find an exact customer named "${q}". Did you mean ${similar.map((entry) => entry.customerName).join(", ")}?`
            : `Customer "${q}" not found.`,
        };
      }

      const limit = Math.min(Number(args.limit) || 10, 25);
      const history = await Payment.find({ adminId, customerId: customer._id })
        .sort({ paymentDate: -1, createdAt: -1 })
        .limit(limit)
        .lean();

      return {
        customerName: customer.customerName,
        shopName: customer.shopName,
        currentBalance: `₹${Number(customer.totalDue || 0).toLocaleString("en-IN")}`,
        totalTransactions: history.length,
        message: history.length
          ? `${customer.customerName} has ${history.length} recent transactions. Current balance: ₹${Number(customer.totalDue || 0).toLocaleString("en-IN")}.`
          : `No payment history found for ${customer.customerName}. Current balance: ₹${Number(customer.totalDue || 0).toLocaleString("en-IN")}.`,
        history: history.map((t) => ({
          date: t.paymentDate,
          billed: t.totalBill,
          paid: t.paidAmount,
          dueRemaining: t.dueAmount,
          status: t.paymentStatus,
        })),
      };
    }

    // ── PAYMENTS & SALES ──────────────────────────────────────────────────
    case "list_recent_payments": {
      const limit = Math.min(Number(args.limit) || 10, 25);
      const payments = await Payment.find({ adminId })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

      return {
        count: payments.length,
        message: payments.length
          ? `Latest payment records: ${payments.slice(0, 5).map((p) => `${p.customerName}: paid ₹${Number(p.paidAmount || 0).toLocaleString("en-IN")} on ${p.paymentDate}`).join("; ")}.`
          : "No payment records found.",
        payments: payments.map((p) => ({
          customer: p.customerName,
          shop: p.shopName,
          date: p.paymentDate,
          bill: `₹${p.totalBill}`,
          paid: `₹${p.paidAmount}`,
          status: p.paymentStatus,
        })),
      };
    }

    case "list_pending_payments": {
      const limit = Math.min(Number(args.limit) || 10, 25);
      const rawPending = await Payment.find({
        adminId,
        paymentStatus: { $in: ["Pending", "Partial"] },
        $expr: { $gt: [{ $subtract: ["$totalBill", "$paidAmount"] }, 0] },
      })
        .sort({ paymentDate: -1 })
        .limit(limit * 3)
        .lean();

      let pending = rawPending;
      if (rawPending.length > 0) {
        const customerIds = [...new Set(rawPending.map((p) => p.customerId).filter(Boolean))];
        const customersWithDue = await Customer.find({
          adminId,
          _id: { $in: customerIds },
          totalDue: { $gt: 0 },
        })
          .select("_id totalDue")
          .lean();
        if (customersWithDue) {
          const dueMap = new Map(customersWithDue.map((c) => [String(c._id), Number(c.totalDue)]));
          pending = rawPending.filter((p) => dueMap.has(String(p.customerId))).slice(0, limit);
        }
      }

      return {
        count: pending.length,
        message: pending.length
          ? `${pending.length} pending or partial payment records: ${pending.slice(0, 8).map((p) => `${p.customerName}: ₹${Math.max(0, Number(p.totalBill || 0) - Number(p.paidAmount || 0)).toLocaleString("en-IN")} due`).join("; ")}.`
          : "There are no pending payments.",
        pending: pending.map((p) => ({
          customer: p.customerName,
          shop: p.shopName,
          date: p.paymentDate,
          due: `₹${Math.max(0, Number(p.totalBill || 0) - Number(p.paidAmount || 0))}`,
          status: p.paymentStatus,
        })),
      };
    }

    case "get_daily_summary": {
      const dateStr = args.date || getBusinessDate();
      const payments = await Payment.find({
        adminId,
        paymentDate: dateStr,
      }).lean();

      const totalBilled = payments.reduce((sum, p) => sum + Number(p.totalBill || 0), 0);
      const totalCollected = payments.reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);
      const totalNewDue = payments.reduce((sum, p) => sum + Number(p.totalBill || 0) - Number(p.paidAmount || 0), 0);

      return {
        date: dateStr,
        transactionCount: payments.length,
        totalSalesBilled: `₹${totalBilled.toLocaleString("en-IN")}`,
        totalCashCollected: `₹${totalCollected.toLocaleString("en-IN")}`,
        totalNewDue: `₹${totalNewDue.toLocaleString("en-IN")}`,
        message: payments.length > 0
          ? `Today's Sales Summary (${dateStr}): ${payments.length} transactions, Total Billed: ₹${totalBilled.toLocaleString("en-IN")}, Cash Collected: ₹${totalCollected.toLocaleString("en-IN")}, New Due: ₹${totalNewDue.toLocaleString("en-IN")}.`
          : `No transactions recorded for today (${dateStr}). Total Sales: ₹0.`,
      };
    }

    case "get_monthly_summary": {
      const [businessYear, businessMonth] = getBusinessDate().split("-").map(Number);
      const targetYear = Number(args.year) || businessYear;
      const requestedMonth = args.month ? Number(args.month) : businessMonth;
      if (!Number.isInteger(requestedMonth) || requestedMonth < 1 || requestedMonth > 12) {
        return { message: "Please provide a month from 1 to 12." };
      }
      const targetMonth = requestedMonth - 1;

      const month = String(targetMonth + 1).padStart(2, "0");
      const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
      const payments = await Payment.find({
        adminId,
        paymentDate: { $gte: `${targetYear}-${month}-01`, $lte: `${targetYear}-${month}-${String(lastDay).padStart(2, "0")}` },
      }).lean();

      const totalBilled = payments.reduce((sum, p) => sum + Number(p.totalBill || 0), 0);
      const totalCollected = payments.reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);

      const monthNames = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
      ];

      return {
        year: targetYear,
        month: monthNames[targetMonth],
        transactionCount: payments.length,
        totalSales: `₹${totalBilled.toLocaleString("en-IN")}`,
        totalCollected: `₹${totalCollected.toLocaleString("en-IN")}`,
        message: payments.length > 0
          ? `Monthly Summary for ${monthNames[targetMonth]} ${targetYear}: ${payments.length} transactions, Total Sales: ₹${totalBilled.toLocaleString("en-IN")}, Cash Collected: ₹${totalCollected.toLocaleString("en-IN")}.`
          : `No transactions found for ${monthNames[targetMonth]} ${targetYear}.`,
      };
    }

    case "get_top_selling_products": {
      const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 20);
      const products = await Payment.aggregate([
        { $match: { adminId, "items.0": { $exists: true } } },
        { $unwind: "$items" },
        { $group: { _id: "$items.productName", unitsSold: { $sum: "$items.quantity" }, salesTotal: { $sum: "$items.lineTotal" } } },
        { $sort: { unitsSold: -1, salesTotal: -1 } },
        { $limit: limit },
      ]);
      return {
        products: products.map((p) => ({ name: p._id, unitsSold: p.unitsSold, salesTotal: p.salesTotal })),
        message: products.length
          ? `Top products by units sold: ${products.map((p) => `${p._id} (${p.unitsSold})`).join(", ")}.`
          : "There are no itemized sales to rank yet.",
      };
    }

    case "get_total_collected": {
      const period = ["today", "month"].includes(args.period) ? args.period : "all";
      const match = { adminId };
      if (period === "today") match.paymentDate = getBusinessDate();
      if (period === "month") match.paymentDate = { $regex: `^${getBusinessDate().slice(0, 7)}` };
      const [summary] = await Payment.aggregate([
        { $match: match },
        { $group: { _id: null, total: { $sum: "$paidAmount" }, count: { $sum: 1 } } },
      ]);
      const total = Number(summary?.total || 0);
      return {
        period,
        totalCollected: total,
        transactionCount: Number(summary?.count || 0),
        message: `Total collected${period === "today" ? " today" : period === "month" ? " this month" : ""}: ₹${total.toLocaleString("en-IN")}.`,
      };
    }

    case "list_recent_purchases": {
      const limit = Math.min(Number(args.limit) || 5, 20);
      const purchases = await Purchase.find({ adminId })
        .sort({ purchaseDate: -1, createdAt: -1 })
        .limit(limit)
        .lean();

      return {
        count: purchases.length,
        message: purchases.length > 0
          ? `Retrieved ${purchases.length} recent supplier purchases. Latest: ${purchases.slice(0, 3).map(p => `${p.companyName}: Total ₹${p.grandTotal.toLocaleString("en-IN")}`).join(', ')}.`
          : "No purchase records found.",
        purchases: purchases.map((p) => ({
          supplier: p.companyName,
          date: p.purchaseDate,
          grandTotal: `₹${p.grandTotal.toLocaleString("en-IN")}`,
          paid: `₹${(p.paidAmount || 0).toLocaleString("en-IN")}`,
          due: `₹${(p.dueAmount || 0).toLocaleString("en-IN")}`,
          itemCount: p.items ? p.items.length : 0,
        })),
      };
    }

    case "get_business_overview": {
      const [productCount, customerCount, customers, payments, purchases] = await Promise.all([
        Product.countDocuments({ adminId }),
        Customer.countDocuments({ adminId }),
        Customer.find({ adminId }).select("totalDue").lean(),
        Payment.find({ adminId }).lean(),
        Purchase.find({ adminId }).lean(),
      ]);

      const totalPendingReceivables = customers.reduce((sum, c) => sum + (c.totalDue || 0), 0);
      const totalLifetimeSales = payments.reduce((sum, p) => sum + (p.totalBill || 0), 0);
      const totalLifetimeCollected = payments.reduce((sum, p) => sum + (p.paidAmount || 0), 0);
      const totalPurchasesCost = purchases.reduce((sum, p) => sum + (p.grandTotal || 0), 0);

      return {
        totalProductsCataloged: productCount,
        totalCustomersRegistered: customerCount,
        totalOutstandingReceivables: `₹${totalPendingReceivables.toLocaleString("en-IN")}`,
        totalLifetimeSalesBilled: `₹${totalLifetimeSales.toLocaleString("en-IN")}`,
        totalLifetimeCollected: `₹${totalLifetimeCollected.toLocaleString("en-IN")}`,
        totalSupplierPurchases: `₹${totalPurchasesCost.toLocaleString("en-IN")}`,
        message: `Business Overview: ${productCount} Products cataloged, ${customerCount} Customers registered. Total Pending Receivables: ₹${totalPendingReceivables.toLocaleString("en-IN")}, Lifetime Sales: ₹${totalLifetimeSales.toLocaleString("en-IN")}, Lifetime Collected: ₹${totalLifetimeCollected.toLocaleString("en-IN")}, Supplier Purchases: ₹${totalPurchasesCost.toLocaleString("en-IN")}.`,
      };
    }

    // ── TWO-PHASE WRITE PROPOSALS ──────────────────────────────────────────
    case "propose_sale": {
      const draft = {
        type: "sale",
        customerName: (args.customerName || "").trim() || null,
        productName: (args.productName || "").trim() || null,
        quantity: args.quantity == null ? null : Number(args.quantity),
        totalBill: args.totalBill == null ? null : Number(args.totalBill),
        paidAmount: args.paidAmount == null ? 0 : Number(args.paidAmount),
        source: args.source || "",
      };
      const missing = [];
      if (!draft.customerName) missing.push("customer");
      if (!draft.productName) missing.push("product");
      if (!Number.isInteger(draft.quantity) || draft.quantity <= 0) missing.push("quantity");

      if (draft.customerName) {
        const { customer, similar } = await findExactCustomer(adminId, draft.customerName);
        if (!customer && !similar.length) {
          missing.push("customer");
          draft.customerNotFound = true;
        } else if (!customer) {
          missing.push("customer");
          draft.customerChoices = similar.map((c) => c.customerName);
        } else {
          draft.customerId = customer._id;
          draft.customerName = customer.customerName;
          draft.shopName = customer.shopName;
          draft.previousBalance = Number(customer.totalDue) || 0;
        }
      }

      if (draft.productName) {
        const { product, similar } = await findExactProduct(adminId, draft.productName);
        if (!product && !similar.length) {
          missing.push("product");
          draft.productNotFound = true;
        } else if (!product) {
          missing.push("product");
          draft.productChoices = similar.map((p) => p.productName);
        } else {
          draft.productId = product._id;
          draft.productName = product.productName;
          draft.unitPrice = Number(product.price) || 0;
          draft.stockAvailable = Number(product.stockAvailable) || 0;
        }
      }

      if (missing.length) {
        const needs = [...new Set(missing)];
        const prompt = needs.includes("customer")
          ? (draft.customerChoices
            ? `I couldn't find an exact match for ${draft.customerName}. Did you mean ${draft.customerChoices.join(" or ")}?`
            : `I couldn't identify a registered customer named ${draft.customerName || "that"}. Which registered customer should I use?`)
          : needs.includes("product")
            ? (draft.productChoices
              ? `I couldn't find an exact match for ${draft.productName}. Did you mean ${draft.productChoices.join(", ")}?`
              : `I couldn't match ${draft.productName || "the product"} to your catalog. What is the exact product name?`)
            : "Which catalog product and how many units should I record?";
        const quantityPrompt = needs.includes("quantity") ? " How many units did the customer buy?" : "";
        return {
          valid: false,
          message: `${prompt}${quantityPrompt}`,
          pendingDraft: draft,
          needsClarification: true,
        };
      }

      if (!Number.isFinite(draft.paidAmount) || draft.paidAmount < 0) {
        return { valid: false, message: "Please tell me a valid non-negative amount received.", pendingDraft: draft, needsClarification: true };
      }
      if (draft.quantity > draft.stockAvailable) {
        return { valid: false, message: `Only ${draft.stockAvailable} units of ${draft.productName} are in stock. How many should I record?`, pendingDraft: { ...draft, quantity: null }, needsClarification: true };
      }

      const totalBill = draft.totalBill == null ? draft.unitPrice * draft.quantity : draft.totalBill;
      if (!Number.isFinite(totalBill) || totalBill <= 0) {
        return { valid: false, message: "I need a valid sale total or a catalog price to calculate the bill.", pendingDraft: draft, needsClarification: true };
      }
      if (draft.paidAmount > totalBill) {
        return { valid: false, message: "The amount received cannot exceed this sale's bill. Please confirm the bill and payment amounts.", pendingDraft: draft, needsClarification: true };
      }

      const resultingBalance = draft.previousBalance + totalBill - draft.paidAmount;
      const proposal = {
        customerId: draft.customerId,
        customerName: draft.customerName,
        shopName: draft.shopName,
        productId: draft.productId,
        productName: draft.productName,
        quantity: draft.quantity,
        unitPrice: totalBill / draft.quantity,
        catalogPrice: draft.unitPrice,
        stockBeforeSale: draft.stockAvailable,
        stockAfterSale: draft.stockAvailable - draft.quantity,
        totalBill,
        paidAmount: draft.paidAmount,
        previousBalance: draft.previousBalance,
        dueAmount: totalBill - draft.paidAmount,
        resultingBalance,
        paymentDate: args.paymentDate || getBusinessDate(),
      };
      return {
        valid: true,
        actionType: "ADD_SALE",
        requiresConfirmation: true,
        summary: `Record ${draft.quantity} × ${draft.productName} for ${draft.customerName}: bill ₹${totalBill.toLocaleString("en-IN")}, paid ₹${draft.paidAmount.toLocaleString("en-IN")}, due ₹${(totalBill - draft.paidAmount).toLocaleString("en-IN")}`,
        proposal,
      };
    }

    case "propose_payment": {
      const q = (args.customerName || "").trim();
      if (!q || !Number.isFinite(Number(args.paidAmount)) || Number(args.paidAmount) < 0 || (args.totalBill != null && (!Number.isFinite(Number(args.totalBill)) || Number(args.totalBill) < 0))) {
        return { valid: false, message: "Please tell me the customer's name and a valid non-negative amount received." };
      }
      const { customer, similar } = await findExactCustomer(adminId, q);

      if (!customer) {
        return {
          valid: false,
          message: similar.length
            ? `I couldn't find an exact customer named "${q}". Did you mean ${similar.map((entry) => entry.customerName).join(", ")}?`
            : `Cannot record payment: Customer "${q}" was not found. Please verify the name or add them first.`,
        };
      }

      const prevBalance = Number(customer.totalDue) || 0;
      const bill = Number(args.totalBill) || 0;
      const paid = Number(args.paidAmount) || 0;
      const newBalance = prevBalance + bill - paid;

      return {
        valid: true,
        actionType: "ADD_PAYMENT",
        requiresConfirmation: true,
        summary: `Receive ₹${paid.toLocaleString("en-IN")} payment from ${customer.customerName} (${customer.shopName})`,
        proposal: {
          customerId: customer._id,
          customerName: customer.customerName,
          shopName: customer.shopName,
          previousBalance: prevBalance,
          newBill: bill,
          paymentReceived: paid,
          resultingBalance: newBalance,
          paymentDate: args.paymentDate || getBusinessDate(),
        },
      };
    }

    case "propose_add_customer": {
      const name = (args.customerName || "").trim();
      const missing = [
        ["customerName", name],
        ["phoneNumber", (args.phoneNumber || "").trim()],
      ].filter(([, value]) => !value).map(([key]) => key);
      if (missing.length) {
        const labels = { customerName: "customer's name", phoneNumber: "phone number" };
        const nextField = missing[0];
        const questions = {
          customerName: "What is the customer's name?",
          phoneNumber: "What phone number should I add?",
        };
        return {
          valid: false,
          message: `${questions[nextField] || `Please provide the ${labels[nextField]}.`} Nothing has been saved.`,
          pendingDraft: { type: "customer", ...args, customerName: name, nextField },
        };
      }
      const phoneCheck = validateMobileNumber(args.phoneNumber);
      if (!phoneCheck.valid) {
        return {
          valid: false,
          message: `${phoneCheck.message} Nothing has been saved.`,
          pendingDraft: { type: "customer", ...args, customerName: name, phoneNumber: null, nextField: "phoneNumber" },
        };
      }
      const nameCheck = validateMeaningfulText(name, "Customer name", { minLen: 2, minLetters: 2 });
      if (!nameCheck.valid) {
        return {
          valid: false,
          message: `${nameCheck.message} Nothing has been saved.`,
          pendingDraft: { type: "customer", ...args, customerName: null, nextField: "customerName" },
        };
      }
      const shopCheck = validateMeaningfulText(args.shopName, "Shop name", { minLen: 2, minLetters: 2, allowEmpty: true });
      if (!shopCheck.valid) {
        return { valid: false, message: `${shopCheck.message} Nothing has been saved.` };
      }
      const addrCheck = validateMeaningfulText(args.address, "Address", { minLen: 3, minLetters: 2, allowEmpty: true });
      if (!addrCheck.valid) {
        return { valid: false, message: `${addrCheck.message} Nothing has been saved.` };
      }

      const phone = phoneCheck.value;
      const validName = nameCheck.value;
      const existing = await Customer.findOne({
        adminId,
        $or: [
          { customerName: { $regex: new RegExp(`^${escapeRegex(validName)}$`, "i") } },
          { phoneNumber: phone },
        ],
      }).lean();

      if (existing) {
        return {
          valid: false,
          duplicate: true,
          existingCustomer: {
            customerId: existing._id,
            customerName: existing.customerName,
            shopName: existing.shopName,
            phoneNumber: existing.phoneNumber,
            totalDue: Number(existing.totalDue || 0),
          },
          message: `Customer "${existing.customerName}" is already registered (Shop: ${existing.shopName || "—"}, Phone: ${existing.phoneNumber}, Current Balance: ₹${Number(existing.totalDue || 0).toLocaleString("en-IN")}). No duplicate customer was created.`,
        };
      }

      const similarQuery = typeof Customer.find === "function"
        ? Customer.find({
            adminId,
            customerName: { $regex: new RegExp(`^${escapeRegex(validName)}\\b`, "i") },
          })
        : null;
      const similar = similarQuery && typeof similarQuery.limit === "function"
        ? await similarQuery.limit(3).lean()
        : [];

      return {
        valid: true,
        actionType: "ADD_CUSTOMER",
        requiresConfirmation: true,
        warning: similar.length
          ? `Note: Similar customer "${similar[0].customerName}" (${similar[0].phoneNumber}) already exists.`
          : null,
        summary: `Add customer ${validName} with phone number ${phone}`,
        proposal: {
          customerName: validName,
          shopName: shopCheck.value,
          phoneNumber: phone,
          address: addrCheck.value,
        },
      };
    }

    case "propose_update_customer": {
      const name = (args.customerName || "").trim();
      if (!name) {
        return { valid: false, message: "Which customer would you like to update?" };
      }

      const { customer, similar } = await findExactCustomer(adminId, name);
      if (!customer) {
        return {
          valid: false,
          message: similar.length
            ? `I couldn't find an exact customer named "${name}". Did you mean ${similar.map((c) => c.customerName).join(", ")}?`
            : `Cannot update customer: Customer "${name}" was not found.`,
        };
      }

      const updates = {};
      const summaryParts = [];
      const nextPhone = args.phoneNumber != null ? String(args.phoneNumber).trim() : "";
      const nextShop = args.shopName != null ? String(args.shopName).trim() : "";
      const nextAddress = args.address != null ? String(args.address).trim() : "";
      const nextName = args.newCustomerName != null ? String(args.newCustomerName).trim() : "";

      if (nextPhone) {
        const phoneCheck = validateMobileNumber(nextPhone);
        if (!phoneCheck.valid) {
          return { valid: false, message: `${phoneCheck.message} Nothing was changed.` };
        }
        updates.phoneNumber = phoneCheck.value;
        summaryParts.push(`phone ${customer.phoneNumber || "—"} → ${phoneCheck.value}`);
      }
      if (nextShop) {
        const shopCheck = validateMeaningfulText(nextShop, "Shop name", { minLen: 2, minLetters: 2 });
        if (!shopCheck.valid) return { valid: false, message: `${shopCheck.message} Nothing was changed.` };
        updates.shopName = shopCheck.value;
        summaryParts.push(`shop "${shopCheck.value}"`);
      }
      if (nextAddress) {
        const addrCheck = validateMeaningfulText(nextAddress, "Address", { minLen: 3, minLetters: 2 });
        if (!addrCheck.valid) return { valid: false, message: `${addrCheck.message} Nothing was changed.` };
        updates.address = addrCheck.value;
        summaryParts.push(`address "${addrCheck.value}"`);
      }
      if (nextName) {
        const nameCheck = validateMeaningfulText(nextName, "Customer name", { minLen: 2, minLetters: 2 });
        if (!nameCheck.valid) return { valid: false, message: `${nameCheck.message} Nothing was changed.` };
        updates.newCustomerName = nameCheck.value;
        summaryParts.push(`name "${nameCheck.value}"`);
      }

      if (summaryParts.length === 0) {
        return {
          valid: false,
          message: `What would you like to update for "${customer.customerName}" (phone number, shop name, or address)? Nothing was changed.`,
        };
      }

      return {
        valid: true,
        actionType: "UPDATE_CUSTOMER",
        requiresConfirmation: true,
        summary: `Update customer "${customer.customerName}": ${summaryParts.join(", ")}`,
        proposal: {
          customerId: customer._id,
          customerName: customer.customerName,
          currentPhone: customer.phoneNumber,
          ...updates,
        },
      };
    }

    case "propose_add_product": {
      const nameCheck = validateMeaningfulText(args.productName, "Product name", { minLen: 2, minLetters: 2 });
      if (!nameCheck.valid) {
        return {
          valid: false,
          message: `${nameCheck.message} Nothing has been saved.`,
          pendingDraft: { type: "product", ...args, productName: "", nextField: "productName" },
        };
      }
      const name = nameCheck.value;
      if (args.price != null && args.price !== "" && (!Number.isFinite(Number(args.price)) || Number(args.price) <= 0)) {
        return {
          valid: false,
          message: `Invalid price for "${name}": Product price must be greater than ₹0 (cannot be negative or zero). Nothing has been saved.`,
        };
      }
      if (args.price == null || args.price === "") {
        return {
          valid: false,
          message: `What is the selling price for ${name}? Nothing has been saved.`,
          pendingDraft: { type: "product", ...args, productName: name, nextField: "price" },
        };
      }

      const initialStock = args.stockAvailable ?? args.quantity ?? 0;
      if (!Number.isFinite(Number(initialStock)) || Number(initialStock) < 0) {
        return {
          valid: false,
          message: `Invalid stock for "${name}": Initial stock cannot be negative. Nothing has been saved.`,
        };
      }

      const { product: existing } = await findExactProduct(adminId, name);
      if (existing) {
        return {
          valid: false,
          duplicate: true,
          existingProduct: {
            productId: existing._id,
            productName: existing.productName,
            price: existing.price,
            stockAvailable: existing.stockAvailable,
          },
          message: `Duplicate product: "${existing.productName}" already exists in your inventory (Price: ₹${existing.price}, Stock: ${existing.stockAvailable}). Nothing has been saved.`,
        };
      }

      return {
        valid: true,
        actionType: "ADD_PRODUCT",
        requiresConfirmation: true,
        summary: `Add product "${name}" (${args.size || "Standard"}) at ₹${Number(args.price)}, stock ${Number(initialStock)}`,
        proposal: {
          productName: name,
          productType: (args.productType || "General").trim(),
          size: (args.size || "Standard").trim(),
          price: Number(args.price),
          quantity: Number(args.quantity ?? initialStock) || 0,
          stockAvailable: Number(initialStock),
        },
      };
    }

    case "propose_update_product": {
      const name = (args.productName || "").trim();
      if (!name) {
        return { valid: false, message: "Which product would you like to update?" };
      }

      const { product, similar } = await findExactProduct(adminId, name);
      if (!product) {
        return {
          valid: false,
          message: similar.length
            ? `I couldn't find an exact product named "${name}". Did you mean ${similar.map((p) => p.productName).join(", ")}?`
            : `Cannot update product: Product "${name}" does not exist in inventory.`,
        };
      }

      const updates = {};
      const summaryParts = [];

      if (args.newPrice != null && args.newPrice !== "") {
        const nextPrice = Number(args.newPrice);
        if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
          return {
            valid: false,
            message: `Invalid price for "${product.productName}": Price must be greater than ₹0 (cannot be negative or zero). Nothing was changed.`,
          };
        }
        updates.price = nextPrice;
        summaryParts.push(`price ₹${product.price} → ₹${nextPrice}`);
      }

      const currentStock = Number(product.stockAvailable) || 0;
      if (args.newStock != null && args.newStock !== "") {
        const targetStock = Number(args.newStock);
        if (!Number.isFinite(targetStock) || targetStock < 0) {
          return {
            valid: false,
            message: `Invalid stock for "${product.productName}": Stock cannot be negative. Nothing was changed.`,
          };
        }
        updates.stockAvailable = targetStock;
        summaryParts.push(`stock ${currentStock} → ${targetStock}`);
      } else if (args.stockDelta != null && args.stockDelta !== "") {
        const delta = Number(args.stockDelta);
        if (!Number.isFinite(delta)) {
          return { valid: false, message: "Please provide a valid stock adjustment amount." };
        }
        const targetStock = currentStock + delta;
        if (targetStock < 0) {
          return {
            valid: false,
            message: `Cannot reduce stock below zero: "${product.productName}" currently has ${currentStock} units, so reducing by ${Math.abs(delta)} would result in ${targetStock}. Nothing was changed.`,
          };
        }
        updates.stockAvailable = targetStock;
        summaryParts.push(`stock ${currentStock} → ${targetStock}`);
      }

      if (args.newSize) {
        updates.size = String(args.newSize).trim();
        summaryParts.push(`size "${updates.size}"`);
      }
      if (args.newProductType) {
        updates.productType = String(args.newProductType).trim();
        summaryParts.push(`type "${updates.productType}"`);
      }
      if (args.newProductName) {
        updates.productName = String(args.newProductName).trim();
        summaryParts.push(`name "${updates.productName}"`);
      }

      if (summaryParts.length === 0) {
        return {
          valid: false,
          message: `What would you like to update for "${product.productName}" (price, stock, size, or name)? Nothing was changed.`,
        };
      }

      return {
        valid: true,
        actionType: "UPDATE_PRODUCT",
        requiresConfirmation: true,
        summary: `Update "${product.productName}": ${summaryParts.join(", ")}`,
        proposal: {
          productId: product._id,
          productName: product.productName,
          currentPrice: product.price,
          currentStock,
          ...updates,
        },
      };
    }

    case "propose_update_stock": {
      const name = (args.productName || "").trim();
      if (!name) {
        return { valid: false, message: "Which product's stock would you like to update?" };
      }

      const { product, similar } = await findExactProduct(adminId, name);
      if (!product) {
        return {
          valid: false,
          message: similar.length
            ? `I couldn't find an exact product named "${name}". Did you mean ${similar.map((p) => p.productName).join(", ")}?`
            : `Cannot update stock: Product "${name}" does not exist in inventory.`,
        };
      }

      const currentStock = Number(product.stockAvailable) || 0;
      let targetStock;
      if (args.newStock != null && args.newStock !== "") {
        targetStock = Number(args.newStock);
      } else if (args.delta != null && args.delta !== "") {
        const delta = Number(args.delta);
        if (!Number.isFinite(delta)) {
          return { valid: false, message: "Please provide a valid stock adjustment quantity." };
        }
        targetStock = currentStock + delta;
      } else {
        return {
          valid: false,
          message: `Please tell me the new stock quantity or how many units to add/reduce for "${product.productName}".`,
        };
      }

      if (!Number.isFinite(targetStock) || targetStock < 0) {
        return {
          valid: false,
          message: `Cannot reduce stock below zero: "${product.productName}" currently has ${currentStock} units, so the resulting stock (${targetStock}) cannot be negative.`,
        };
      }

      return {
        valid: true,
        actionType: "UPDATE_PRODUCT_STOCK",
        requiresConfirmation: true,
        summary: `Update stock for "${product.productName}" from ${currentStock} to ${targetStock} units`,
        proposal: {
          productId: product._id,
          productName: product.productName,
          currentStock,
          newStock: targetStock,
          reason: args.reason || "Inventory update",
        },
      };
    }

    case "propose_delete_product": {
      const name = (args.productName || "").trim();
      if (!name) {
        return { valid: false, message: "Which product do you want to delete?" };
      }
      const { product, similar } = await findExactProduct(adminId, name);
      if (!product) {
        return {
          valid: false,
          message: similar.length
            ? `I couldn't find an exact product named "${name}". Did you mean ${similar.map((p) => p.productName).join(", ")}?`
            : `Cannot delete: Product "${name}" was not found in inventory.`,
        };
      }
      return {
        valid: true,
        actionType: "DELETE_PRODUCT",
        requiresConfirmation: true,
        summary: `Delete product "${product.productName}" (Price: ₹${product.price}, Stock: ${product.stockAvailable}) from inventory`,
        proposal: {
          productId: product._id,
          productName: product.productName,
        },
      };
    }

    case "propose_add_purchase": {
      const company = (args.companyName || "").trim();
      const product = (args.productName || "").trim();
      const qty = Number(args.quantity);
      const unitPrice = Number(args.price);
      if (!company || !product || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
        return {
          valid: false,
          message: "Please provide the supplier company name, product name, positive quantity, and unit price.",
        };
      }
      const grandTotal = qty * unitPrice;
      const paid = Number(args.paidAmount) || 0;
      const due = grandTotal - paid;

      return {
        valid: true,
        actionType: "ADD_PURCHASE",
        requiresConfirmation: true,
        summary: `Purchase ${qty} units of "${product}" from ${company} for ₹${grandTotal.toLocaleString("en-IN")}`,
        proposal: {
          companyName: company,
          productName: product,
          quantity: qty,
          price: unitPrice,
          grandTotal,
          paidAmount: paid,
          dueAmount: due,
          purchaseDate: args.purchaseDate || getBusinessDate(),
        },
      };
    }

    case "navigate_to_page": {
      const pageMap = {
        dashboard: "/dashboard",
        products: "/products",
        customers: "/customers",
        payments: "/payments",
        purchases: "/purchases",
        reports: "/reports",
        profile: "/profile",
      };
      const pageKey = String(args.page || "").toLowerCase().trim();
      const path = pageMap[pageKey];
      if (!path) {
        return { navigated: false, message: `Unknown page "${args.page}".` };
      }
      const search = String(args.search || "").trim();
      return {
        navigated: true,
        uiAction: { type: "NAVIGATE", page: pageKey, path, search },
        message: search ? `Navigating to ${pageKey} filtered by "${search}".` : `Navigating to ${pageKey}.`,
      };
    }

    default:
      throw new Error(`Unrecognized tool: ${name}`);
  }
};

module.exports = {
  TOOL_DEFINITIONS,
  executeTool,
};
