/**
 * AIChatHistory.js
 * Mongoose schema for persistent session tracking and staged verbal confirmations.
 */
const mongoose = require("mongoose");

const chatMessageSchema = new mongoose.Schema({
  role: {
    type: String,
    enum: ["user", "assistant", "system"],
    required: true,
  },
  content: {
    type: String,
    required: true,
  },
  toolsExecuted: {
    type: [mongoose.Schema.Types.Mixed],
    default: undefined,
  },
  proposedAction: {
    type: mongoose.Schema.Types.Mixed,
    default: undefined,
  },
  actionStatus: {
    type: String,
    enum: ["pending", "confirmed", "cancelled"],
    default: undefined,
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

const pendingConfirmationSchema = new mongoose.Schema({
  proposalId: { type: String, required: true },
  actionType: {
    type: String,
    enum: [
      "SET_CUSTOMER_DUE",
      "CREATE_PAYMENT",
      "CREATE_CUSTOMER",
      "CREATE_PRODUCT",
      "UPDATE_PRODUCT",
      "UPDATE_PRODUCT_STOCK",
      "CREATE_PURCHASE",
      "DELETE_CUSTOMER",
      "DELETE_PRODUCT",
      "ADD_CUSTOMER",
      "UPDATE_CUSTOMER",
      "ADD_PRODUCT",
      "ADD_PAYMENT",
      "ADD_SALE",
      "ADD_PURCHASE"
    ],
    required: true,
  },
  stagedData: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  summary: {
    type: String,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 5 * 60 * 1000), // 5 min timeout
  },
});

const aiChatHistorySchema = new mongoose.Schema(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
      index: true,
    },
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    messages: [chatMessageSchema],
    pendingConfirmation: {
      type: pendingConfirmationSchema,
      default: null,
    },
    pendingDraft: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for quick session lookups per tenant
aiChatHistorySchema.index({ adminId: 1, sessionId: 1 });

module.exports = mongoose.models.AIChatHistory || mongoose.model("AIChatHistory", aiChatHistorySchema);
