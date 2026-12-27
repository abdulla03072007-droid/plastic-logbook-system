const Product = require("../models/Product");
const { escapeRegex } = require("../services/voiceCommandParser");

// CREATE PRODUCT
exports.createProduct = async (req, res) => {
  try {
    const { productName, productType, size, quantity, price, stockAvailable } = req.body;

    // Validate input
    if (!productName || !productType || !size || price === undefined || price === null || price === "") {
      return res.status(400).json({
        success: false,
        message: "All required fields must be provided"
      });
    }

    const numericPrice = Number(price);
    const numericQuantity = Number(quantity ?? 0);
    const numericStock = Number(stockAvailable ?? 0);
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      return res.status(400).json({
        success: false,
        message: "Product price must be greater than 0"
      });
    }
    if (!Number.isFinite(numericQuantity) || numericQuantity < 0 || !Number.isFinite(numericStock) || numericStock < 0) {
      return res.status(400).json({
        success: false,
        message: "Product quantity and stock cannot be negative"
      });
    }

    const cleanName = String(productName).trim();
    const existing = await Product.findOne({
      adminId: req.admin.id,
      productName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") }
    }).lean();
    if (existing) {
      return res.status(409).json({
        success: false,
        message: `Product "${existing.productName}" already exists`
      });
    }

    const newProduct = new Product({
      adminId: req.admin.id,
      productName: cleanName,
      productType: String(productType).trim(),
      size: String(size).trim(),
      quantity: numericQuantity,
      price: numericPrice,
      stockAvailable: numericStock
    });

    await newProduct.save();

    return res.status(201).json({
      success: true,
      message: "Product created successfully",
      product: newProduct
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// GET ALL PRODUCTS
exports.getAllProducts = async (req, res) => {
  try {
    const { search } = req.query;

    let query = { adminId: req.admin.id };
    if (search) {
      query.$and = [
        { adminId: req.admin.id },
        {
          $or: [
            { productName: { $regex: search, $options: "i" } },
            { productType: { $regex: search, $options: "i" } },
            { size: { $regex: search, $options: "i" } }
          ]
        }
      ];
    }

    const products = await Product.find(query).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      products
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// GET SINGLE PRODUCT
exports.getProductById = async (req, res) => {
  try {
    const { id } = req.params;

    const product = await Product.findOne({ _id: id, adminId: req.admin.id });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found"
      });
    }

    return res.status(200).json({
      success: true,
      product
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// UPDATE PRODUCT
exports.updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const { productName, productType, size, quantity, price, stockAvailable } = req.body;

    let product = await Product.findOne({ _id: id, adminId: req.admin.id });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found"
      });
    }

    if (price !== undefined) {
      const numericPrice = Number(price);
      if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
        return res.status(400).json({ success: false, message: "Product price must be greater than 0" });
      }
      product.price = numericPrice;
    }
    if (quantity !== undefined) {
      const numericQuantity = Number(quantity);
      if (!Number.isFinite(numericQuantity) || numericQuantity < 0) {
        return res.status(400).json({ success: false, message: "Product quantity cannot be negative" });
      }
      product.quantity = numericQuantity;
    }
    if (stockAvailable !== undefined) {
      const numericStock = Number(stockAvailable);
      if (!Number.isFinite(numericStock) || numericStock < 0) {
        return res.status(400).json({ success: false, message: "Product stock cannot be negative" });
      }
      product.stockAvailable = numericStock;
    }

    if (productName) {
      const cleanName = String(productName).trim();
      const duplicate = await Product.findOne({
        _id: { $ne: product._id },
        adminId: req.admin.id,
        productName: { $regex: new RegExp(`^${escapeRegex(cleanName)}$`, "i") }
      }).lean();
      if (duplicate) {
        return res.status(409).json({ success: false, message: `Product "${duplicate.productName}" already exists` });
      }
      product.productName = cleanName;
    }
    if (productType) product.productType = productType;
    if (size) product.size = size;

    await product.save();

    return res.status(200).json({
      success: true,
      message: "Product updated successfully",
      product
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// DELETE PRODUCT
exports.deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;

    const product = await Product.findOneAndDelete({ _id: id, adminId: req.admin.id });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Product deleted successfully"
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};
