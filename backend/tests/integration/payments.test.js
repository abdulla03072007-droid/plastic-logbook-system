process.env.JWT_SECRET = "test_jwt_secret_payments";
require("../setup");

const request = require("supertest");
const app = require("../../app");
const Customer = require("../../models/Customer");

describe("Payments API - Integration Tests", () => {
  let token;
  let customer;

  beforeEach(async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: `payadmin_${Date.now()}`, password: "Pay@1234" });
    token = res.body.token;

    await request(app)
      .post("/api/customers/add")
      .set("Authorization", `Bearer ${token}`)
      .send({
        customerName: "Ravi",
        shopName: "Ravi Plastics",
        phoneNumber: "9840123456",
        address: "Chennai",
      });

    const listRes = await request(app)
      .get("/api/customers/")
      .set("Authorization", `Bearer ${token}`);
    customer = listRes.body[0];
  });

  it("computes the correct running due balance on a new customer's first payment", async () => {
    const addRes = await request(app)
      .post("/api/payments/add")
      .set("Authorization", `Bearer ${token}`)
      .send({
        customerId: customer._id,
        customerName: customer.customerName,
        shopName: customer.shopName,
        totalBill: 500,
        paidAmount: 200,
        paymentDate: "2026-12-10",
      });

    expect(addRes.statusCode).toBe(201);
    expect(addRes.body.payment.dueAmount).toBe(300);
    expect(addRes.body.customerTotalDue).toBe(300);

    const updatedCustomer = await Customer.findById(customer._id);
    expect(updatedCustomer.totalDue).toBe(300);
    expect(updatedCustomer.openingBalance).toBe(0);
  });

  it("updates running balance cleanly on edit and delete", async () => {
    const first = await request(app)
      .post("/api/payments/add")
      .set("Authorization", `Bearer ${token}`)
      .send({
        customerId: customer._id,
        customerName: customer.customerName,
        shopName: customer.shopName,
        totalBill: 500,
        paidAmount: 100,
        paymentDate: "2026-12-10",
      });
    expect(first.body.customerTotalDue).toBe(400);

    const updated = await request(app)
      .put(`/api/payments/update/${first.body.payment._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ totalBill: 500, paidAmount: 350 });
    expect(updated.statusCode).toBe(200);
    expect(updated.body.customerTotalDue).toBe(150);

    const del = await request(app)
      .delete(`/api/payments/delete/${first.body.payment._id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(del.statusCode).toBe(200);

    const afterDelete = await Customer.findById(customer._id);
    expect(afterDelete.totalDue).toBe(0);
  });
});
