const Admin = require("../../models/Admin");
const Product = require("../../models/Product");
const Payment = require("../../models/Payment");
const Purchase = require("../../models/Purchase");
const authController = require("../../controllers/authController");
const purchaseController = require("../../controllers/purchaseController");
const reportController = require("../../controllers/reportController");
const { validateUpiId } = require("../../utils/validation");

const mockRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(data) { this.body = data; return this; },
});

describe("Store UPI profile, AI purchase bill scanner, and business analytics", () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  });

  it("validates UPI IDs and saves store business details via updateProfile", async () => {
    expect(validateUpiId("muruganshop@okicici", { required: true })).toEqual({
      valid: true,
      value: "muruganshop@okicici",
    });
    expect(validateUpiId("bad-upi", { required: true }).valid).toBe(false);

    const badRes = mockRes();
    await authController.updateProfile(
      { admin: { id: "a1" }, body: { upiId: "not-a-upi" } },
      badRes
    );
    expect(badRes.statusCode).toBe(400);

    const updateSpy = jest.spyOn(Admin, "findByIdAndUpdate").mockReturnValue({
      select: async () => ({
        _id: "a1",
        username: "murugan",
        shopName: "Murugan Traders",
        phoneNumber: "9840123456",
        upiId: "muruganshop@okicici",
      }),
    });

    const okRes = mockRes();
    await authController.updateProfile(
      {
        admin: { id: "a1" },
        body: {
          shopName: "Murugan Traders",
          phoneNumber: "+91 98401 23456",
          upiId: "muruganshop@okicici",
        },
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(updateSpy).toHaveBeenCalled();
    expect(okRes.body.admin.upiId).toBe("muruganshop@okicici");
  });

  it("scans supplier bill photos with Gemini Vision and matches catalog products", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                companyName: "Metro Wholesale",
                purchaseDate: "2026-12-24",
                paidAmount: 1000,
                items: [{ productName: "Sugar", quantity: 20, price: 42 }],
              }),
            }],
          },
        }],
      }),
    }));
    jest.spyOn(Product, "find").mockReturnValue({
      select: () => ({
        lean: async () => [{ _id: "prod-sugar", productName: "Sugar", price: 45 }],
      }),
    });

    const res = mockRes();
    await purchaseController.scanPurchaseBill(
      {
        admin: { id: "a1" },
        body: { imageBase64: "data:image/jpeg;base64,AAAA", mimeType: "image/jpeg" },
      },
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.extracted.companyName).toBe("Metro Wholesale");
    expect(res.body.extracted.items[0]).toMatchObject({
      productId: "prod-sugar",
      productName: "Sugar",
      quantity: 20,
      price: 42,
    });
  });

  it("computes monthly cashflow and top-selling products in getBusinessAnalytics", async () => {
    const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    jest.spyOn(Payment, "find").mockReturnValue({
      lean: async () => [
        {
          paymentDate: todayIso,
          totalBill: 1200,
          paidAmount: 900,
          items: [
            { productName: "Basmati Rice", quantity: 5, unitPrice: 120, lineTotal: 600 },
            { productName: "Sugar", quantity: 10, unitPrice: 50, lineTotal: 500 },
          ],
        },
      ],
    });
    jest.spyOn(Purchase, "find").mockReturnValue({
      lean: async () => [
        { purchaseDate: todayIso, grandTotal: 500, dueAmount: 200 },
      ],
    });

    const res = mockRes();
    await reportController.getBusinessAnalytics({ admin: { id: "a1" } }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.analytics.monthlyCollections).toBe(900);
    expect(res.body.analytics.monthlyPurchases).toBe(500);
    expect(res.body.analytics.monthlyNetCashflow).toBe(400);
    expect(res.body.analytics.totalSupplierDue).toBe(200);
    expect(res.body.analytics.topProducts[0]).toMatchObject({
      productName: "Basmati Rice",
      unitsSold: 5,
      revenue: 600,
    });
  });
});
