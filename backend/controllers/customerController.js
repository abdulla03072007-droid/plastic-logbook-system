const Customer = require("../models/Customer");
const { syncCustomerLedger } = require("../services/ledgerService");

// CREATE CUSTOMER
exports.createCustomer = async (req, res) => {
  try {
    const { customerName, shopName, phoneNumber, address, profileImage } = req.body;

    if (!customerName || !shopName || !phoneNumber || !address) {
      return res.status(400).json({ success: false, message: "All fields required" });
    }

    const newCustomer = new Customer({
      adminId: req.admin.id,
      customerName, shopName, phoneNumber, address,
      profileImage: profileImage || ""
    });

    await newCustomer.save();
    return res.status(201).json({ success: true, message: "Customer created!", customer: newCustomer });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// GET ALL CUSTOMERS (With Auto-Balance Sync)
exports.getAllCustomers = async (req, res) => {
  try {
    const { search } = req.query;
    let query = { adminId: req.admin.id };

    if (search) {
      const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { customerName: { $regex: safeSearch, $options: "i" } },
        { shopName: { $regex: safeSearch, $options: "i" } }
      ];
    }

    const customers = await Customer.find(query).sort({ customerName: 1 });
    const syncedCustomers = await Promise.all(
      customers.map(async (customer) =>
        (await syncCustomerLedger(req.admin.id, customer._id)) || customer
      )
    );

    return res.status(200).json({ success: true, customers: syncedCustomers });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Error fetching customers" });
  }
};

// GET SINGLE CUSTOMER
exports.getCustomerById = async (req, res) => {
  try {
    const { id } = req.params;
    const customer = await Customer.findOne({ _id: id, adminId: req.admin.id });
    if (!customer) return res.status(404).json({ success: false, message: "Not found" });
    return res.status(200).json({ success: true, customer });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// UPDATE CUSTOMER
exports.updateCustomer = async (req, res) => {
  try {
    const { id } = req.params;
    const { customerName, shopName, phoneNumber, address, profileImage } = req.body;
    let customer = await Customer.findOne({ _id: id, adminId: req.admin.id });
    if (!customer) return res.status(404).json({ success: false, message: "Not found" });

    if (customerName) customer.customerName = customerName;
    if (shopName) customer.shopName = shopName;
    if (phoneNumber) customer.phoneNumber = phoneNumber;
    if (address) customer.address = address;
    if (profileImage !== undefined) customer.profileImage = profileImage;

    await customer.save();
    return res.status(200).json({ success: true, message: "Updated!", customer });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// DELETE CUSTOMER
exports.deleteCustomer = async (req, res) => {
  try {
    const { id } = req.params;
    const customer = await Customer.findOneAndDelete({ _id: id, adminId: req.admin.id });
    if (!customer) return res.status(404).json({ success: false, message: "Not found" });
    return res.status(200).json({ success: true, message: "Deleted!" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
