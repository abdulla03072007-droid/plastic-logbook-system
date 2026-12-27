const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");

const { validateMobileNumber, validateMeaningfulText, validateEmail } = require("../../utils/validation");
const Customer = require("../../models/Customer");
const customerRoutes = require("../../routes/customerRoutes");

describe("Genuine details validation (mobile number, names, emails)", () => {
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

  it("accepts real Indian mobile numbers and normalizes +91 / 0 / spaces", () => {
    expect(validateMobileNumber("9840123456")).toEqual({ valid: true, value: "9840123456" });
    expect(validateMobileNumber("+91 98401-23456")).toEqual({ valid: true, value: "9840123456" });
    expect(validateMobileNumber("09965611744")).toEqual({ valid: true, value: "9965611744" });
  });

  it("rejects fake, repeated, short, alpha, or dummy sequential mobile numbers", () => {
    for (const bad of ["123", "1234567890", "9876543210", "9999999999", "9111111111", "5551234567", "98401234ab", "0000000000"]) {
      expect(validateMobileNumber(bad).valid).toBe(false);
    }
  });

  it("accepts real English/Tamil names and rejects numeric or placeholder strings", () => {
    expect(validateMeaningfulText("Abdul Rahim", "Customer name")).toEqual({ valid: true, value: "Abdul Rahim" });
    expect(validateMeaningfulText("சர்க்கரை 1kg", "Product name")).toEqual({ valid: true, value: "சர்க்கரை 1kg" });
    for (const bad of ["", "a", "12345", "aaa", "n/a", "dummy", "fake", "..."]) {
      expect(validateMeaningfulText(bad, "Customer name").valid).toBe(false);
    }
  });

  it("validates email formats cleanly", () => {
    expect(validateEmail("owner@smartshop.in", { required: true })).toEqual({ valid: true, value: "owner@smartshop.in" });
    expect(validateEmail("bad-email", { required: true }).valid).toBe(false);
    expect(validateEmail("a@b.c", { required: true }).valid).toBe(false);
  });

  it("blocks fake mobile numbers on POST /api/customers/add and PUT /api/customers/update/:id", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/customers", customerRoutes);

    const badAdd = await request(app)
      .post("/api/customers/add")
      .set("Authorization", `Bearer ${token}`)
      .send({
        customerName: "Ravi Kumar",
        shopName: "Ravi Stores",
        phoneNumber: "9876543210",
        address: "12 Anna Salai, Chennai",
      });
    expect(badAdd.status).toBe(400);
    expect(badAdd.body.message).toMatch(/dummy|real mobile/i);

    const badUpdate = await request(app)
      .put("/api/customers/update/507f1f77bcf86cd799439022")
      .set("Authorization", `Bearer ${token}`)
      .send({ phoneNumber: "9999999999" });
    expect(badUpdate.status).toBe(400);

    jest.spyOn(Customer, "findOne").mockReturnValue({ lean: async () => null });
    jest.spyOn(Customer.prototype, "save").mockResolvedValue(true);
    const okAdd = await request(app)
      .post("/api/customers/add")
      .set("Authorization", `Bearer ${token}`)
      .send({
        customerName: "Ravi Kumar",
        shopName: "Ravi Stores",
        phoneNumber: "+91 98401 23456",
        address: "12 Anna Salai, Chennai",
      });
    expect(okAdd.status).toBe(201);
  });
});
