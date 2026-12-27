const mongoose = require("mongoose");

const purchaseSchema = new mongoose.Schema(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true
    },
    companyName: {
      type: String,
      required: true,
      trim: true
    },
    purchaseDate: {
      type: String,
      required: true
    },
    items: [
      {
        productId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Product",
          default: null
        },
        productName: {
          type: String,
          required: true,
          trim: true
        },
        quantity: {
          type: Number,
          required: true,
          min: 1
        },
        price: {
          type: Number,
          required: true,
          min: 0
        },
        itemTotal: {
          type: Number,
          required: true,
          min: 0
        }
      }
    ],
    syncStock: {
      type: Boolean,
      default: true
    },
    grandTotal: {
      type: Number,
      required: true,
      min: 0
    },
    paidAmount: {
      type: Number,
      default: 0
    },
    dueAmount: {
      type: Number,
      default: 0
    }
  },
  {
    timestamps: true
  }
);

purchaseSchema.index({ adminId: 1, purchaseDate: -1 });

module.exports = mongoose.model("Purchase", purchaseSchema);
