/**
 * AIMemory.js
 * Mongoose schema for persistent, explicit AI business rules, preferences, and context.
 */
const mongoose = require("mongoose");

const aiMemorySchema = new mongoose.Schema(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
      index: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
    },
    value: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: ["preference", "business_rule", "context"],
      default: "business_rule",
    },
    isEnabled: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate keys per admin
aiMemorySchema.index({ adminId: 1, key: 1 }, { unique: true });

// Prevent storing passwords or sensitive security credentials
aiMemorySchema.statics.isForbidden = function (key, value) {
  const sensitiveRegex = /(password|pin|secret|token|bearer|cvv|private_key)/i;
  return sensitiveRegex.test(key) || sensitiveRegex.test(value);
};
aiMemorySchema.statics.isSensitive = aiMemorySchema.statics.isForbidden;

module.exports = mongoose.models.AIMemory || mongoose.models.AiMemory || mongoose.model("AIMemory", aiMemorySchema);
