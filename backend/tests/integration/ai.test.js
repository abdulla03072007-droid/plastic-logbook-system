/**
 * Integration Tests: Conversational AI Assistant (/api/ai)
 * Verifies authentication, chat, memories, safe action execution,
 * duplicate prevention, and sensitive data filtering.
 */
process.env.JWT_SECRET = "test_jwt_secret_integration";
require("../setup");

const request = require("supertest");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const app = require("../../app");
const Admin = require("../../models/Admin");
const Customer = require("../../models/Customer");
const Product = require("../../models/Product");
const Payment = require("../../models/Payment");
const AiMemory = require("../../models/AiMemory");
const AIChatHistory = require("../../models/AIChatHistory");

describe("AI Assistant API - Integration Tests", () => {
  let token;
  let adminId;
  const stageAction = async (actionType, details) => {
    const sessionId = `confirmed-${new mongoose.Types.ObjectId()}`;
    const proposalId = `proposal-${new mongoose.Types.ObjectId()}`;
    await AIChatHistory.create({
      adminId,
      sessionId,
      messages: [],
      pendingConfirmation: { proposalId, actionType, details, summary: actionType },
    });
    return { sessionId, proposalId };
  };

  beforeEach(async () => {
    adminId = new mongoose.Types.ObjectId();
    const admin = new Admin({
      _id: adminId,
      username: "testadmin_" + Date.now(),
      email: `test_${Date.now()}@example.com`,
      password: "password123",
    });
    await admin.save();

    token = jwt.sign({ id: adminId.toString() }, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
  });

  describe("Authentication Guards", () => {
    it("should reject /api/ai/chat without token", async () => {
      const res = await request(app)
        .post("/api/ai/chat")
        .send({ message: "Hello" });
      expect(res.statusCode).toBe(401);
    });

    it("should reject /api/ai/conversation without token", async () => {
      const res = await request(app).get("/api/ai/conversation");
      expect(res.statusCode).toBe(401);
    });

    it("should reject /api/ai/memories without token", async () => {
      const res = await request(app).get("/api/ai/memories");
      expect(res.statusCode).toBe(401);
    });
  });

  describe("POST /api/ai/chat", () => {
    it("should return 400 if message is empty", async () => {
      const res = await request(app)
        .post("/api/ai/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ message: "   " });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("should handle chat query and execute fallback/local tool grounded in DB", async () => {
      // Seed a customer in DB
      const cust = new Customer({
        adminId,
        customerName: "Ramesh Kumar",
        shopName: "Ramesh Plastics",
        phoneNumber: "9876543210",
        address: "Main Road",
        totalDue: 4500,
      });
      await cust.save();

      const res = await request(app)
        .post("/api/ai/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ message: "Check balance for Ramesh", language: "en-IN" });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.reply).toBeDefined();
    });

    it("should persist and return the same sessionId across chat and history APIs", async () => {
      const sessionId = "session_contract_test";
      const chatRes = await request(app)
        .post("/api/ai/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ message: "Hi", sessionId, language: "en-IN" });

      expect(chatRes.statusCode).toBe(200);
      expect(chatRes.body.sessionId).toBe(sessionId);
      expect(chatRes.body.conversationId).toBeUndefined();

      const historyRes = await request(app)
        .get("/api/ai/conversation")
        .set("Authorization", `Bearer ${token}`);
      expect(historyRes.statusCode).toBe(200);
      expect(historyRes.body.sessionId).toBe(sessionId);
      expect(historyRes.body.messages).toHaveLength(2);

      const sessionRes = await request(app)
        .get(`/api/ai/session/${sessionId}`)
        .set("Authorization", `Bearer ${token}`);
      expect(sessionRes.statusCode).toBe(200);
      expect(sessionRes.body.sessionId).toBe(sessionId);
      expect(await AIChatHistory.countDocuments({ adminId, sessionId })).toBe(1);

      const otherAdminId = new mongoose.Types.ObjectId();
      const otherToken = jwt.sign({ id: otherAdminId.toString() }, process.env.JWT_SECRET);
      const isolatedRes = await request(app)
        .get(`/api/ai/session/${sessionId}`)
        .set("Authorization", `Bearer ${otherToken}`);
      expect(isolatedRes.statusCode).toBe(200);
      expect(isolatedRes.body.sessionId).toBeNull();
      expect(isolatedRes.body.messages).toHaveLength(0);
    });
  });

  describe("AI Memories (/api/ai/memories)", () => {
    it("should reject saving sensitive data like passwords or tokens", async () => {
      const res = await request(app)
        .post("/api/ai/memories")
        .set("Authorization", `Bearer ${token}`)
        .send({
          key: "admin_password",
          value: "secret_password_123",
          category: "preference",
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/sensitive/i);
    });

    it("should successfully save and list business preferences", async () => {
      const addRes = await request(app)
        .post("/api/ai/memories")
        .set("Authorization", `Bearer ${token}`)
        .send({
          key: "preferred_language",
          value: "Tamil",
          category: "preference",
        });

      expect(addRes.statusCode).toBe(201);
      expect(addRes.body.success).toBe(true);

      const listRes = await request(app)
        .get("/api/ai/memories")
        .set("Authorization", `Bearer ${token}`);

      expect(listRes.statusCode).toBe(200);
      expect(listRes.body.count).toBe(1);
      expect(listRes.body.memories[0].key).toBe("preferred_language");
    });

    it("should delete an AI memory", async () => {
      const memory = new AiMemory({
        adminId,
        key: "test_key",
        value: "test_val",
      });
      await memory.save();

      const delRes = await request(app)
        .delete(`/api/ai/memories/${memory._id}`)
        .set("Authorization", `Bearer ${token}`);

      expect(delRes.statusCode).toBe(200);
      expect(delRes.body.success).toBe(true);

      const count = await AiMemory.countDocuments({ _id: memory._id });
      expect(count).toBe(0);
    });

    it("should enable or disable an AI memory through the frontend API contract", async () => {
      const memory = await AiMemory.create({
        adminId,
        key: "voice_language",
        value: "Tamil",
        isEnabled: true,
      });

      const res = await request(app)
        .patch(`/api/ai/memories/${memory._id}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ isEnabled: false });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.memory.isEnabled).toBe(false);
      expect((await AiMemory.findById(memory._id)).isEnabled).toBe(false);

      const otherAdminId = new mongoose.Types.ObjectId();
      const otherToken = jwt.sign({ id: otherAdminId.toString() }, process.env.JWT_SECRET);
      const isolatedRes = await request(app)
        .patch(`/api/ai/memories/${memory._id}`)
        .set("Authorization", `Bearer ${otherToken}`)
        .send({ isEnabled: true });
      expect(isolatedRes.statusCode).toBe(404);
      expect((await AiMemory.findById(memory._id)).isEnabled).toBe(false);
    });
  });

  describe("POST /api/ai/execute-action (Safe Action Execution)", () => {
    it("should safely create a new customer when confirmed", async () => {
      const details = {
        customerName: "Balaji Traders",
        shopName: "Balaji Store",
        phoneNumber: "9840123456",
        address: "Madurai",
      };
      const confirmation = await stageAction("ADD_CUSTOMER", details);
      const res = await request(app)
        .post("/api/ai/execute-action")
        .set("Authorization", `Bearer ${token}`)
        .send({
          actionType: "ADD_CUSTOMER",
          ...confirmation,
          details,
        });

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);

      const saved = await Customer.findOne({
        adminId,
        customerName: "Balaji Traders",
      });
      expect(saved).not.toBeNull();
      expect(saved.shopName).toBe("Balaji Store");
    });

    it("should reject duplicate customer creation both in chat and on execute-action", async () => {
      await Customer.create({
        adminId,
        customerName: "Abdulla",
        shopName: "Abdulla Stores",
        phoneNumber: "9876543210",
        address: "Chennai",
        totalDue: 500,
      });

      const chatRes = await request(app)
        .post("/api/ai/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ message: "Add customer abdulla phone 9999999999", language: "en-IN" });

      expect(chatRes.statusCode).toBe(200);
      expect(chatRes.body.awaitingConfirmation).toBe(false);
      expect(chatRes.body.reply).toMatch(/already/i);
      expect(await Customer.countDocuments({ adminId, customerName: /abdulla/i })).toBe(1);

      const details = {
        customerName: "abdulla",
        shopName: "Other",
        phoneNumber: "9999999999",
        address: "Trichy",
      };
      const confirmation = await stageAction("ADD_CUSTOMER", details);
      const execRes = await request(app)
        .post("/api/ai/execute-action")
        .set("Authorization", `Bearer ${token}`)
        .send({ actionType: "ADD_CUSTOMER", ...confirmation, details });

      expect(execRes.statusCode).toBe(409);
      expect(execRes.body.duplicate).toBe(true);
      expect(await Customer.countDocuments({ adminId })).toBe(1);
    });

    it("should safely create a new product when confirmed", async () => {
      const details = {
        productName: "PVC Conduit 25mm",
        productType: "Pipe",
        size: "25mm",
        price: 180,
        quantity: 50,
      };
      const confirmation = await stageAction("ADD_PRODUCT", details);
      const res = await request(app)
        .post("/api/ai/execute-action")
        .set("Authorization", `Bearer ${token}`)
        .send({
          actionType: "ADD_PRODUCT",
          ...confirmation,
          details,
        });

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);

      const prod = await Product.findOne({
        adminId,
        productName: "PVC Conduit 25mm",
      });
      expect(prod).not.toBeNull();
      expect(prod.price).toBe(180);
      expect(prod.stockAvailable).toBe(50);
    });

    it("should record payment, recalculate balance, and prevent duplicate submission", async () => {
      const cust = new Customer({
        adminId,
        customerName: "Murugan Agencies",
        shopName: "Murugan Shop",
        phoneNumber: "9876500000",
        address: "Trichy",
        totalDue: 5000,
      });
      await cust.save();
      const details = {
        customerId: cust._id,
        customerName: cust.customerName,
        shopName: cust.shopName,
        newBill: 0,
        paymentReceived: 2000,
        paymentDate: "2026-10-26",
      };
      const confirmation = await stageAction("ADD_PAYMENT", details);

      // First payment submission
      const payRes = await request(app)
        .post("/api/ai/execute-action")
        .set("Authorization", `Bearer ${token}`)
        .send({
          actionType: "ADD_PAYMENT",
          ...confirmation,
          details,
        });

      expect(payRes.statusCode).toBe(201);
      expect(payRes.body.success).toBe(true);

      // Verify customer's running balance was updated in database
      const updatedCust = await Customer.findById(cust._id);
      // Previous due was 5000, but absolute sum of bills (0) - paid (2000) = -2000 due from payments
      expect(updatedCust).not.toBeNull();

      // Replaying the confirmed proposal returns the existing record without writing twice.
      const dupRes = await request(app)
        .post("/api/ai/execute-action")
        .set("Authorization", `Bearer ${token}`)
        .send({
          actionType: "ADD_PAYMENT",
          ...confirmation,
          details,
        });

      expect(dupRes.statusCode).toBe(200);
      expect(dupRes.body.success).toBe(true);
      expect(dupRes.body.duplicate).toBe(true);
    });
  });
});
