const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");

const Purchase = require("../../models/Purchase");
const Product = require("../../models/Product");
const Customer = require("../../models/Customer");
const Payment = require("../../models/Payment");
const purchaseController = require("../../controllers/purchaseController");
const ledgerService = require("../../services/ledgerService");
const paymentRoutes = require("../../routes/paymentRoutes");
const productRoutes = require("../../routes/productRoutes");

const mockRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(data) { this.body = data; return this; },
});

describe("Purchase stock sync, supplier payments, itemized billing, and bulk CSV import", () => {
  const prevSecret = process.env.JWT_SECRET;
  let token;

  beforeAll(() => {
    process.env.JWT_SECRET = "unit-test-secret";
    token = jwt.sign({ id: "507f1f77bcf86cd799439011" }, process.env.JWT_SECRET);
  });

  afterAll(() => {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("increments matched product stock when adding a purchase bill", async () => {
    jest.spyOn(Product, "findOne").mockReturnValue({
      lean: async () => ({ _id: "prod-1", productName: "Sugar", stockAvailable: 100 }),
    });
    const incSpy = jest.spyOn(Product, "findOneAndUpdate").mockResolvedValue({
      _id: "prod-1",
      productName: "Sugar",
      stockAvailable: 125,
    });
    jest.spyOn(Purchase.prototype, "save").mockImplementation(async function save() {
      return this;
    });

    const res = mockRes();
    await purchaseController.addPurchase(
      {
        admin: { id: "507f1f77bcf86cd799439011" },
        body: {
          companyName: "Metro Foods",
          purchaseDate: "2026-12-23",
          items: [{ productName: "Sugar", quantity: 25, price: 40 }],
          paidAmount: 500,
          syncStock: true,
        },
      },
      res
    );

    expect(res.statusCode).toBe(201);
    expect(incSpy).toHaveBeenCalledWith(
      { _id: "prod-1", adminId: "507f1f77bcf86cd799439011" },
      { $inc: { stockAvailable: 25 } },
      { new: true }
    );
    expect(res.body.stockUpdatedCount).toBe(1);
    expect(res.body.purchase.dueAmount).toBe(500);
  });

  it("records partial supplier payments via paySupplierDue", async () => {
    const purchaseDoc = {
      _id: "pur-1",
      grandTotal: 1000,
      paidAmount: 400,
      dueAmount: 600,
      save: jest.fn().mockResolvedValue(true),
    };
    jest.spyOn(Purchase, "findOne").mockResolvedValue(purchaseDoc);

    const res = mockRes();
    await purchaseController.paySupplierDue(
      { admin: { id: "507f1f77bcf86cd799439011" }, params: { id: "pur-1" }, body: { amount: 350 } },
      res
    );

    expect(res.statusCode).toBe(200);
    expect(purchaseDoc.paidAmount).toBe(750);
    expect(purchaseDoc.dueAmount).toBe(250);
    expect(purchaseDoc.save).toHaveBeenCalledTimes(1);
  });

  it("rolls back deducted stock if an itemized payment fails mid-bill due to low stock", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/payments", paymentRoutes);

    jest.spyOn(Customer, "findOne").mockResolvedValue({
      _id: "cust-1",
      customerName: "Ravi",
      shopName: "Ravi Traders",
      totalDue: 0,
    });

    const incSpy = jest.spyOn(Product, "findOneAndUpdate")
      .mockResolvedValueOnce({ _id: "p1", productName: "Rice", price: 60, stockAvailable: 8 })
      .mockResolvedValueOnce(null);
    jest.spyOn(Product, "findOne").mockReturnValue({
      lean: async () => ({ _id: "p2", productName: "Oil", stockAvailable: 1 }),
    });
    const rollbackSpy = jest.spyOn(Product, "updateOne").mockResolvedValue({ modifiedCount: 1 });

    const response = await request(app)
      .post("/api/payments/add")
      .set("Authorization", `Bearer ${token}`)
      .send({
        customerId: "cust-1",
        customerName: "Ravi",
        paidAmount: 0,
        items: [
          { productId: "p1", quantity: 2 },
          { productId: "p2", quantity: 5 },
        ],
      });

    expect(response.status).toBe(409);
    expect(incSpy).toHaveBeenCalledTimes(2);
    expect(rollbackSpy).toHaveBeenCalledWith(
      { _id: "p1", adminId: "507f1f77bcf86cd799439011" },
      { $inc: { stockAvailable: 2 } }
    );
  });

  it("creates an itemized payment and calculates line totals cleanly", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/payments", paymentRoutes);

    const customerDoc = {
      _id: "507f1f77bcf86cd799439022",
      customerName: "Ravi",
      shopName: "Ravi Traders",
      totalDue: 0,
      openingBalance: 0,
      save: jest.fn().mockResolvedValue(true),
    };
    jest.spyOn(Customer, "findOne").mockResolvedValue(customerDoc);
    jest.spyOn(Product, "findOneAndUpdate").mockResolvedValue({
      _id: "507f1f77bcf86cd799439033",
      productName: "Rice",
      price: 60,
      stockAvailable: 95,
    });
    const savedPaymentDoc = {
      _id: "507f1f77bcf86cd799439044",
      customerId: customerDoc._id,
      customerName: "Ravi",
      totalBill: 300,
      paidAmount: 150,
      dueAmount: 150,
      items: [{ productId: "507f1f77bcf86cd799439033", productName: "Rice", quantity: 5, unitPrice: 60, lineTotal: 300 }],
      save: jest.fn().mockResolvedValue(true),
    };
    jest.spyOn(Payment.prototype, "save").mockImplementation(async function save() {
      savedPaymentDoc.totalBill = this.totalBill;
      savedPaymentDoc.items = this.items;
      return this;
    });
    jest.spyOn(Payment, "find").mockReturnValue({
      sort: async () => [savedPaymentDoc],
    });
    jest.spyOn(Payment, "findOne").mockResolvedValue(savedPaymentDoc);

    const response = await request(app)
      .post("/api/payments/add")
      .set("Authorization", `Bearer ${token}`)
      .send({
        customerId: customerDoc._id,
        customerName: "Ravi",
        paidAmount: 150,
        items: [{ productId: "507f1f77bcf86cd799439033", quantity: 5 }],
      });

    expect(response.status).toBe(201);
    expect(response.body.payment.totalBill).toBe(300);
    expect(response.body.payment.items).toHaveLength(1);
    expect(customerDoc.totalDue).toBe(150);
  });

  it("skips duplicate and invalid rows on product bulk-import", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/products", productRoutes);

    jest.spyOn(Product, "find").mockReturnValue({
      select: () => ({ lean: async () => [{ productName: "Sugar" }] }),
    });
    const insertSpy = jest.spyOn(Product, "insertMany").mockResolvedValue([
      { _id: "np1", productName: "Wheat", price: 50, stockAvailable: 100 },
    ]);

    const response = await request(app)
      .post("/api/products/bulk-import")
      .set("Authorization", `Bearer ${token}`)
      .send({
        products: [
          { productName: "Sugar", productType: "Grocery", size: "1 kg", quantity: 1, price: 45, stockAvailable: 200 },
          { productName: "Wheat", productType: "Grocery", size: "1 kg", quantity: 1, price: 50, stockAvailable: 100 },
          { productName: "BadRow", price: -10, stockAvailable: 5 },
        ],
      });

    expect(response.status).toBe(201);
    expect(response.body.createdCount).toBe(1);
    expect(response.body.skippedCount).toBe(1);
    expect(response.body.invalidCount).toBe(1);
    expect(insertSpy).toHaveBeenCalledTimes(1);
  });
});
