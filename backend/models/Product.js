const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true
    },
    productName: {
      type: String,
      required: true,
      trim: true
    },

    productType: {
      type: String,
      required: true
    },

    size: {
      type: String,
      required: true
    },

    quantity: {
      type: Number,
      required: true
    },

    price: {
      type: Number,
      required: true
    },

    stockAvailable: {
      type: Number,
      required: true
    }
  },
  {
    timestamps: true
  }
);

productSchema.index({ adminId: 1, productName: 1 });
productSchema.index({ adminId: 1, price: 1 });

module.exports = mongoose.model("Product", productSchema);