process.env.JWT_SECRET = "test_jwt_secret_sales";
require("../setup");

const request = require("supertest");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const app = require("../../app");
const Admin = require("../../models/Admin");
const Customer = require("../../models/Customer");
const Product = require("../../models/Product");
const Payment = require("../../models/Payment");
const AIChatHistory = require("../../models/AIChatHistory");
const { parseSaleText, parseVoiceCommand } = require("../../services/voiceCommandParser");

describe("AI itemized voice sales", () => {
  let adminId;
  let token;
  let customer;
  let product;
  let originalFetch;

  beforeEach(async () => {
    adminId = new mongoose.Types.ObjectId();
    await Admin.create({
      _id: adminId,
      username: `sales_${Date.now()}`,
      email: `sales_${Date.now()}@example.com`,
      password: "password123",
    });
    token = jwt.sign({ id: adminId.toString() }, process.env.JWT_SECRET, { expiresIn: "1h" });
    customer = await Customer.create({
      adminId,
      customerName: "Abdul",
      shopName: "Abdul Stores",
      phoneNumber: "9840123456",
      address: "Chennai",
      totalDue: 0,
    });
    product = await Product.create({
      adminId,
      productName: "Blue Bag",
      productType: "Bag",
      size: "Medium",
      price: 250,
      quantity: 10,
      stockAvailable: 10,
    });

    originalFetch = global.fetch;
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: "Please review the sale and confirm it." }] } }] }),
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("identifies the customer and amounts, asks for missing item details, and saves only after confirmation", async () => {
    const parsed = parseSaleText("Abdul bought a product for 500 rupees and paid 250 rupees");
    expect(parsed).toMatchObject({ customerName: "Abdul", productName: null, quantity: null, totalBill: 500, paidAmount: 250 });

    const sessionId = "voice-sale-confirmation";
    const first = await request(app)
      .post("/api/ai/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ sessionId, message: "Abdul bought a product for 500 rupees and paid 250 rupees" });
    expect(first.statusCode).toBe(200);
    expect(first.body.awaitingConfirmation).toBe(false);
    expect(first.body.reply).toMatch(/product|units/i);
    expect(await Payment.countDocuments({ adminId })).toBe(0);

    const followupParsed = parseVoiceCommand("Blue Bag, 2 pieces", {
      type: "sale", customerName: "Abdul", productName: null, quantity: null, totalBill: 500, paidAmount: 250,
    });
    expect(followupParsed.toolArgs).toMatchObject({ productName: "Blue Bag", quantity: 2, totalBill: 500, paidAmount: 250 });

    const proposal = await request(app)
      .post("/api/ai/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ sessionId, message: "Blue Bag, 2 pieces" });
    expect(proposal.statusCode).toBe(200);
    expect(proposal.body.awaitingConfirmation).toBe(true);
    expect(proposal.body.proposedAction).toMatchObject({
      actionType: "ADD_SALE",
      proposal: { customerName: "Abdul", productName: "Blue Bag", quantity: 2, totalBill: 500, paidAmount: 250, dueAmount: 250 },
    });
    expect(await Payment.countDocuments({ adminId })).toBe(0);
    expect((await Customer.findById(customer._id)).totalDue).toBe(0);
    expect((await Product.findById(product._id)).stockAvailable).toBe(10);

    const confirmation = await request(app)
      .post("/api/ai/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ sessionId, message: "yes" });
    expect(confirmation.statusCode).toBe(200);
    expect(confirmation.body.confirmedAction.status).toBe("confirmed");
    const saved = await Payment.findOne({ adminId, idempotencyKey: proposal.body.proposedAction.proposalId });
    expect(saved).not.toBeNull();
    expect(saved.items).toHaveLength(1);
    expect(saved.items[0].productId.toString()).toBe(product._id.toString());
    expect(saved.items[0].quantity).toBe(2);
    expect(saved.totalBill).toBe(500);
    expect(saved.paidAmount).toBe(250);
    expect(saved.totalBill - saved.paidAmount).toBe(250);
    expect((await Customer.findById(customer._id)).totalDue).toBe(250);
    expect((await Product.findById(product._id)).stockAvailable).toBe(8);

    // Replaying the same confirmation is idempotent and does not decrement stock again.
    const repeated = await request(app)
      .post("/api/ai/execute-action")
      .set("Authorization", `Bearer ${token}`)
      .send({ actionType: "ADD_SALE", details: proposal.body.proposedAction.proposal, idempotencyKey: proposal.body.proposedAction.proposalId, proposalId: proposal.body.proposedAction.proposalId, sessionId });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.body.duplicate).toBe(true);
    expect(await Payment.countDocuments({ adminId })).toBe(1);
    expect((await Product.findById(product._id)).stockAvailable).toBe(8);
  });

  it("cancels a prepared sale without changing customer balance, stock, or payment records", async () => {
    const sessionId = "voice-sale-cancel";
    await AIChatHistory.create({
      adminId,
      sessionId,
      messages: [],
      pendingConfirmation: {
        proposalId: "proposal-cancel",
        actionType: "ADD_SALE",
        details: { customerId: customer._id, productId: product._id },
        summary: "sale proposal",
      },
    });
    const response = await request(app)
      .post("/api/ai/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ sessionId, message: "no" });
    expect(response.statusCode).toBe(200);
    expect(response.body.confirmedAction.status).toBe("cancelled");
    expect(await Payment.countDocuments({ adminId })).toBe(0);
    expect((await Customer.findById(customer._id)).totalDue).toBe(0);
    expect((await Product.findById(product._id)).stockAvailable).toBe(10);
  });
});
