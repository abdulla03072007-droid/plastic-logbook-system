const mongoose = require("mongoose");

const customerSchema = new mongoose.Schema(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true
    },
    customerName: {
      type: String,
      required: true,
      trim: true
    },

    shopName: {
      type: String,
      default: "",
      trim: true
    },

    phoneNumber: {
      type: String,
      required: true
    },

    address: {
      type: String,
      default: "",
      trim: true
    },
    profileImage: {
      type: String,
      default: ""
    },
    totalDue: {
      type: Number,
      default: 0
    },
    openingBalance: {
      type: Number,
      default: undefined,
    },
  },
  {
    timestamps: true
  }
);

customerSchema.index({ adminId: 1, customerName: 1 });
customerSchema.index({ adminId: 1, totalDue: -1 });

module.exports = mongoose.model(
  "Customer",
  customerSchema
);
