const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true
    },
    customerName: {
      type: String,
      required: true,
      trim: true
    },

    items: {
      type: [
        {
          productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
          productName: { type: String, required: true, trim: true },
          quantity: { type: Number, required: true, min: 1 },
          unitPrice: { type: Number, required: true, min: 0 },
          lineTotal: { type: Number, required: true, min: 0 },
        },
      ],
      default: undefined,
    },

    idempotencyKey: {
      type: String,
      trim: true,
    },

    shopName: {
      type: String,
      default: "",
      trim: true
    },

    totalBill: {
      type: Number,
      required: true
    },

    paidAmount: {
      type: Number,
      required: true
    },



    dueAmount: {
      type: Number,
      required: true
    },

    paymentDate: {
      type: String,
      required: true
    },

    paymentStatus: {
      type: String,
      required: true
    }
  },
  {
    timestamps: true
  }
);

paymentSchema.index(
  { adminId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);
paymentSchema.index({ adminId: 1, paymentDate: -1 });
paymentSchema.index({ adminId: 1, customerId: 1, createdAt: -1 });

module.exports = mongoose.model(
  "Payment",
  paymentSchema
);
