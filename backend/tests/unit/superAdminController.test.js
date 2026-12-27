const Admin = require("../../models/Admin");
const Customer = require("../../models/Customer");
const Product = require("../../models/Product");
const Purchase = require("../../models/Purchase");
const Payment = require("../../models/Payment");
const AiMemory = require("../../models/AiMemory");
const AIChatHistory = require("../../models/AIChatHistory");
const superAdminController = require("../../controllers/superAdminController");

const mockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
  return res;
};

describe("superAdminController unit tests", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("rejects short passwords and hashes valid new passwords in resetTenantPassword", async () => {
    const saveMock = jest.fn().mockResolvedValue(true);
    const tenantDoc = { _id: "t1", username: "abdul", password: "old", save: saveMock };
    jest.spyOn(Admin, "findById").mockResolvedValue(tenantDoc);

    const badRes = mockRes();
    await superAdminController.resetTenantPassword({ params: { id: "t1" }, body: { newPassword: "123" } }, badRes);
    expect(badRes.statusCode).toBe(400);
    expect(saveMock).not.toHaveBeenCalled();

    const okRes = mockRes();
    await superAdminController.resetTenantPassword({ params: { id: "t1" }, body: { newPassword: "newpass123" } }, okRes);
    expect(okRes.statusCode).toBe(200);
    expect(tenantDoc.password).toBe("newpass123");
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  it("returns tenant store overview with products, customers, and pending due total", async () => {
    jest.spyOn(Admin, "findById").mockReturnValue({
      select: () => ({ lean: async () => ({ _id: "t1", username: "abdul", email: "a@b.com" }) }),
    });
    const chain = (data) => ({
      sort: () => ({ limit: () => ({ lean: async () => data }) }),
    });
    jest.spyOn(Product, "find").mockReturnValue(chain([{ _id: "p1", productName: "PVC Pipe", price: 100, stockAvailable: 10 }]));
    jest.spyOn(Customer, "find").mockReturnValue(chain([{ _id: "c1", customerName: "Ravi", totalDue: 250 }]));
    jest.spyOn(Payment, "find").mockReturnValue(chain([{ _id: "pay1", customerName: "Ravi", paidAmount: 100 }]));
    jest.spyOn(Purchase, "find").mockReturnValue(chain([]));

    const res = mockRes();
    await superAdminController.getTenantOverview({ params: { id: "t1" } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.summary).toMatchObject({ productCount: 1, customerCount: 1, totalPendingDue: 250 });
  });

  it("deletes all tenant collections including Payment, AiMemory, and AIChatHistory", async () => {
    jest.spyOn(Admin, "findById").mockResolvedValue({ _id: "t1", username: "abdul" });
    jest.spyOn(Admin, "findByIdAndDelete").mockResolvedValue(true);
    const cDel = jest.spyOn(Customer, "deleteMany").mockResolvedValue({ deletedCount: 1 });
    const pDel = jest.spyOn(Product, "deleteMany").mockResolvedValue({ deletedCount: 1 });
    const purDel = jest.spyOn(Purchase, "deleteMany").mockResolvedValue({ deletedCount: 0 });
    const payDel = jest.spyOn(Payment, "deleteMany").mockResolvedValue({ deletedCount: 2 });
    const memDel = jest.spyOn(AiMemory, "deleteMany").mockResolvedValue({ deletedCount: 1 });
    const histDel = jest.spyOn(AIChatHistory, "deleteMany").mockResolvedValue({ deletedCount: 1 });

    const res = mockRes();
    await superAdminController.deleteTenant({ params: { id: "t1" }, admin: { id: "sup1" } }, res);
    expect(res.statusCode).toBe(200);
    expect(cDel).toHaveBeenCalledWith({ adminId: "t1" });
    expect(pDel).toHaveBeenCalledWith({ adminId: "t1" });
    expect(purDel).toHaveBeenCalledWith({ adminId: "t1" });
    expect(payDel).toHaveBeenCalledWith({ adminId: "t1" });
    expect(memDel).toHaveBeenCalledWith({ adminId: "t1" });
    expect(histDel).toHaveBeenCalledWith({ adminId: "t1" });
  });
});
