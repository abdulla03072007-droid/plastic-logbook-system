jest.mock("../../models/Customer", () => ({ find: jest.fn(), findOne: jest.fn() }));
jest.mock("../../models/Product", () => ({ find: jest.fn(), findOne: jest.fn() }));
jest.mock("../../models/Payment", () => ({ find: jest.fn(), findOne: jest.fn() }));
jest.mock("../../models/Purchase", () => ({ find: jest.fn(), findOne: jest.fn() }));

const Customer = require("../../models/Customer");
const Product = require("../../models/Product");
const Payment = require("../../models/Payment");
const { executeTool } = require("../../services/aiTools");

const queryResult = (result) => ({
  limit() { return this; },
  lean: async () => result,
});

describe("AI customer identity matching", () => {
  const adminId = "tenant-test-id";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not report a partial customer-name match as a confirmed balance", async () => {
    Customer.find
      .mockReturnValueOnce(queryResult([]))
      .mockReturnValueOnce(queryResult([{ _id: "abdulla-id", customerName: "Abdulla A" }]));

    const result = await executeTool("get_customer_balance", { customerName: "Abdul" }, adminId);

    expect(result).toMatchObject({
      found: false,
      ambiguous: true,
      matches: ["Abdulla A"],
    });
    expect(result.message).toMatch(/exact customer named "Abdul".*Abdulla A/i);
    expect(Payment.find).not.toHaveBeenCalled();
  });

  it("asks for confirmation of a similar customer during sale preparation", async () => {
    Customer.find
      .mockReturnValueOnce(queryResult([]))
      .mockReturnValueOnce(queryResult([{ _id: "abdulla-id", customerName: "Abdulla A" }]));
    Product.find.mockReturnValueOnce(queryResult([{
      _id: "rice-id",
      productName: "Rice Bag",
      price: 200,
      stockAvailable: 10,
    }]));

    const result = await executeTool("propose_sale", {
      customerName: "Abdul",
      productName: "Rice Bag",
      quantity: 1,
      totalBill: 200,
      paidAmount: 100,
    }, adminId);

    expect(result.valid).toBe(false);
    expect(result.pendingDraft.customerId).toBeUndefined();
    expect(result.pendingDraft.customerChoices).toEqual(["Abdulla A"]);
    expect(result.message).toMatch(/exact match.*Abdulla A/i);
  });

  it("queries pending payments only when a positive balance is actually due", async () => {
    Payment.find.mockReturnValue({
      sort() { return this; },
      limit() { return this; },
      lean: async () => [],
    });

    const result = await executeTool("list_pending_payments", {}, adminId);

    expect(Payment.find).toHaveBeenCalledWith(expect.objectContaining({
      adminId,
      paymentStatus: { $in: ["Pending", "Partial"] },
      $expr: { $gt: [{ $subtract: ["$totalBill", "$paidAmount"] }, 0] },
    }));
    expect(result.pending).toEqual([]);
    expect(result.message).toBe("There are no pending payments.");
  });

  it("asks only for a phone number when the customer name is known", async () => {
    const result = await executeTool("propose_add_customer", { customerName: "Sha" }, adminId);

    expect(result).toMatchObject({
      valid: false,
      pendingDraft: { type: "customer", customerName: "Sha", nextField: "phoneNumber" },
    });
    expect(result.message).toMatch(/phone number/i);
    expect(Customer.findOne).not.toHaveBeenCalled();
  });

  it("prepares a confirmation proposal using only customer name and phone", async () => {
    Customer.findOne.mockReturnValueOnce({ lean: async () => null });

    const result = await executeTool("propose_add_customer", {
      customerName: "Abdul",
      phoneNumber: "9840123456",
    }, adminId);

    expect(result).toMatchObject({
      valid: true,
      actionType: "ADD_CUSTOMER",
      requiresConfirmation: true,
      proposal: {
        customerName: "Abdul",
        phoneNumber: "9840123456",
        shopName: "",
        address: "",
      },
    });
    expect(result.summary).toContain("Abdul");
    expect(result.summary).toContain("9840123456");
  });

  it("blocks duplicate customer proposal when customer name or phone already exists", async () => {
    Customer.findOne.mockReturnValueOnce({
      lean: async () => ({
        _id: "existing-id",
        customerName: "Abdulla",
        shopName: "Abdulla Stores",
        phoneNumber: "9840123456",
        totalDue: 500,
      }),
    });

    const result = await executeTool("propose_add_customer", {
      customerName: "abdulla",
      phoneNumber: "9841223344",
    }, adminId);

    expect(result).toMatchObject({
      valid: false,
      duplicate: true,
    });
    expect(result.message).toMatch(/already registered/i);
    expect(result.message).toContain("Abdulla");
  });

  it("validates duplicate products, negative prices, and delete product proposals", async () => {
    Product.find.mockReturnValueOnce(queryResult([{ _id: "p1", productName: "Rice", price: 60, stockAvailable: 100 }]));
    const dup = await executeTool("propose_add_product", { productName: "Rice", price: 60, stockAvailable: 100 }, adminId);
    expect(dup).toMatchObject({ valid: false, duplicate: true });

    const neg = await executeTool("propose_add_product", { productName: "Tea", price: -20 }, adminId);
    expect(neg.valid).toBe(false);
    expect(neg.message).toMatch(/Invalid price/i);

    Product.find.mockReturnValueOnce(queryResult([{ _id: "p1", productName: "Rice", price: 60, stockAvailable: 100 }]));
    const upd = await executeTool("propose_update_product", { productName: "Rice", newPrice: 70 }, adminId);
    expect(upd).toMatchObject({ valid: true, actionType: "UPDATE_PRODUCT", proposal: { price: 70 } });

    Product.find.mockReturnValueOnce(queryResult([{ _id: "p1", productName: "Rice", price: 60, stockAvailable: 100 }]));
    const del = await executeTool("propose_delete_product", { productName: "Rice" }, adminId);
    expect(del).toMatchObject({ valid: true, actionType: "DELETE_PRODUCT", requiresConfirmation: true });

    Customer.find.mockReturnValueOnce(queryResult([{ _id: "c1", customerName: "Abdul", phoneNumber: "12344566342" }]));
    const updCust = await executeTool("propose_update_customer", { customerName: "Abdul", phoneNumber: "9965611744" }, adminId);
    expect(updCust).toMatchObject({
      valid: true,
      actionType: "UPDATE_CUSTOMER",
      proposal: { customerId: "c1", customerName: "Abdul", phoneNumber: "9965611744" },
    });
  });
});
