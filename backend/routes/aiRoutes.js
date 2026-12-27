/**
 * aiRoutes.js
 * Express router for Natural Conversational Voice AI Assistant.
 * Powered by Gemini via the backend and MongoDB Atlas.
 * Protected by JWT authMiddleware. Gemini credentials stay on the backend.
 */
const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const { chatWithGemini, checkGeminiHealth, resolveModelSelection } = require("../services/geminiService");
const { synthesizeConsistentSpeech } = require("../services/tamilTtsService");
const { executeAction, toggleMemory } = require("../controllers/aiController");
const AIChatHistory = require("../models/AIChatHistory");
const AiMemory = require("../models/AiMemory");
const Payment = require("../models/Payment");

// Per-tenant sliding-window rate limiter (30 AI requests / minute)
const aiRateLimits = new Map();
const checkAiRateLimit = (adminId) => {
  const key = String(adminId || "anon");
  const now = Date.now();
  const recent = (aiRateLimits.get(key) || []).filter((ts) => now - ts < 60000);
  if (recent.length >= 30) return false;
  recent.push(now);
  aiRateLimits.set(key, recent);
  return true;
};

const summarizeToolsForHistory = (toolsExecuted = []) => {
  if (!Array.isArray(toolsExecuted) || toolsExecuted.length === 0) return undefined;
  return toolsExecuted
    .filter((t) => t && t.name)
    .map((t) => ({
      name: t.name,
      result: t.result?.products
        ? {
            products: t.result.products.slice(0, 50),
            formattedTotalValue: t.result.formattedTotalValue,
            totalInventoryValue: t.result.totalInventoryValue,
          }
        : undefined,
    }));
};

const markMessageProposalStatus = (sessionDoc, proposalId, status) => {
  if (!sessionDoc?.messages || !proposalId) return;
  for (let i = sessionDoc.messages.length - 1; i >= 0; i -= 1) {
    if (sessionDoc.messages[i]?.proposedAction?.proposalId === proposalId) {
      sessionDoc.messages[i].actionStatus = status;
      break;
    }
  }
};

// ── 0. GEMINI API HEALTH CHECK ───────────────────────────────────────────────
router.get("/health", async (req, res) => {
  try {
    const health = await checkGeminiHealth();
    return res.status(health.healthy ? 200 : 503).json({
      success: health.healthy,
      provider: "gemini",
      ...health,
    });
  } catch (err) {
    return res.status(503).json({
      success: false,
      provider: "gemini",
      status: "offline",
      message: err.message,
    });
  }
});

// ── 1. NATURAL CONVERSATIONAL VOICE & TEXT CHAT ─────────────────────────────
router.post("/chat", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  if (!checkAiRateLimit(adminId)) {
    return res.status(429).json({
      success: false,
      message: "Too many AI requests. Please wait a moment before sending another message.",
    });
  }
  const { message, language = "en-IN", includeAudio = false, model = null, preferFastText = false } = req.body;
  const sessionId = typeof req.body.sessionId === "string" && req.body.sessionId.trim()
    ? req.body.sessionId.trim()
    : "default_session";

  if (!message || typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ success: false, message: "A non-empty message is required." });
  }

  const trimmed = message.trim();

  try {
    // 1. Fetch user session and persistent memories in parallel to avoid sequential DB round trips
    const [existingSession, memories] = await Promise.all([
      AIChatHistory.findOne({ adminId, sessionId, isActive: true }),
      AiMemory.find({ adminId, isEnabled: true }).lean().catch(() => []),
    ]);

    let sessionDoc = existingSession;
    if (!sessionDoc) {
      sessionDoc = new AIChatHistory({
        adminId,
        sessionId,
        messages: [],
        pendingConfirmation: null,
      });
    }

    // 2. Append user message
    sessionDoc.messages.push({
      role: "user",
      content: trimmed,
      timestamp: new Date(),
    });

    if (sessionDoc.pendingConfirmation) {
      const normalizedAnswer = trimmed.toLowerCase().replace(/[.!?\s]+$/g, "").trim();
      const isConfirm = /^(?:yes|confirm|save|save it|do it|okay|ok|ஆம்|ஆமாம்|சரி|உறுதி|சேமி)$/i.test(normalizedAnswer);
      const isCancel = /^(?:no|cancel|cancel it|don't save|do not save|இல்லை|வேண்டாம்|ரத்து)$/i.test(normalizedAnswer);
      if (isConfirm || isCancel) {
        const pending = sessionDoc.pendingConfirmation;
        if (isCancel) {
          sessionDoc.pendingConfirmation = null;
          sessionDoc.pendingDraft = null;
          markMessageProposalStatus(sessionDoc, pending.proposalId, "cancelled");
          const reply = language.startsWith("ta") ? "சரி, ரத்து செய்துவிட்டேன். எதுவும் சேமிக்கப்படவில்லை." : "Okay, cancelled. Nothing was saved.";
          sessionDoc.messages.push({ role: "assistant", content: reply, language, timestamp: new Date() });
          await sessionDoc.save();
          return res.status(200).json({ success: true, sessionId, reply, awaitingConfirmation: false, confirmedAction: { proposalId: pending.proposalId, status: "cancelled" } });
        }

        if (pending.expiresAt && new Date(pending.expiresAt).getTime() < Date.now()) {
          sessionDoc.pendingConfirmation = null;
          const reply = language.startsWith("ta") ? "இந்த உறுதிப்படுத்தல் காலாவதியாகிவிட்டது. மீண்டும் விபரங்களைச் சொல்லுங்கள்." : "That confirmation expired. Please repeat the transaction details to prepare a fresh proposal.";
          sessionDoc.messages.push({ role: "assistant", content: reply, language, timestamp: new Date() });
          await sessionDoc.save();
          return res.status(200).json({ success: true, sessionId, reply, awaitingConfirmation: false });
        }

        const captured = {
          statusCode: 200,
          body: null,
          status(code) { this.statusCode = code; return this; },
          json(body) { this.body = body; return this; },
        };
        await executeAction({
          admin: req.admin,
          body: {
            actionType: pending.actionType,
            details: pending.details || pending.stagedData,
            idempotencyKey: pending.proposalId,
          },
        }, captured);
        const result = captured.body || { success: false, message: "Could not execute the confirmed action." };
        if (captured.statusCode < 300 && result.success) {
          sessionDoc.pendingConfirmation = null;
          sessionDoc.pendingDraft = null;
          markMessageProposalStatus(sessionDoc, pending.proposalId, "confirmed");
        }
        const reply = result.message || (result.success ? "Confirmed and saved." : "The action could not be saved.");
        sessionDoc.messages.push({ role: "assistant", content: reply, language, timestamp: new Date() });
        await sessionDoc.save();
        // The chat request itself succeeded; keep its HTTP status stable at 200
        // even when the internal create action returns 201.
        return res.status(200).json({
          success: Boolean(result.success),
          sessionId,
          reply,
          awaitingConfirmation: Boolean(sessionDoc.pendingConfirmation),
          confirmedAction: result.success ? { proposalId: pending.proposalId, actionType: pending.actionType, status: "confirmed" } : null,
          actionResult: result,
        });
      }
    }

    // 3. Generate a natural response through Gemini using the backend API key.
    const aiResponse = await chatWithGemini({
      messages: sessionDoc.messages,
      memories,
      adminId,
      language,
      pendingDraft: sessionDoc.pendingDraft,
      preferFastText: Boolean(preferFastText) || !includeAudio,
      model: model ? resolveModelSelection(model) : null,
    });

    if (Object.prototype.hasOwnProperty.call(aiResponse, "pendingDraft")) {
      sessionDoc.pendingDraft = aiResponse.pendingDraft;
    }

    // 5. Stage write proposal if one was prepared
    let stagedAction = null;
    if (aiResponse.proposedAction && aiResponse.proposedAction.valid) {
      const payload = aiResponse.proposedAction.proposal || {};
      const proposalId = crypto.randomUUID();
      aiResponse.proposedAction.proposalId = proposalId;
      stagedAction = {
        proposalId,
        actionType: aiResponse.proposedAction.actionType,
        stagedData: payload,
        details: payload,
        summary: aiResponse.proposedAction.summary,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      };
      sessionDoc.pendingConfirmation = stagedAction;
    }

    // 6. Save assistant response to persistent conversation history
    const normalizedTools = aiResponse.toolsExecuted || (aiResponse.toolExecuted ? [aiResponse.toolExecuted] : []);
    sessionDoc.messages.push({
      role: "assistant",
      content: aiResponse.reply,
      toolsExecuted: summarizeToolsForHistory(normalizedTools),
      proposedAction: aiResponse.proposedAction?.valid ? aiResponse.proposedAction : undefined,
      actionStatus: stagedAction ? "pending" : undefined,
      timestamp: new Date(),
    });

    // Keep active session window bounded to last 20 messages
    if (sessionDoc.messages.length > 30) {
      sessionDoc.messages = sessionDoc.messages.slice(-20);
    }

    let audio = aiResponse.audio || null;
    const audioAttempted = Boolean(audio || (includeAudio && aiResponse.reply));
    if (!audio && includeAudio && aiResponse.reply) {
      const [, ttsAudio] = await Promise.all([
        sessionDoc.save(),
        synthesizeConsistentSpeech({
          text: aiResponse.reply,
          language,
          timeoutMs: 8000,
        }).catch((ttsErr) => {
          console.warn("[Inline TTS Skipped]:", ttsErr.message);
          return null;
        }),
      ]);
      audio = ttsAudio;
    } else {
      await sessionDoc.save();
    }

    return res.status(200).json({
      success: true,
      sessionId: sessionDoc.sessionId,
      reply: aiResponse.reply,
      audio,
      audioAttempted,
      awaitingConfirmation: !!stagedAction,
      stagedAction,
      proposedAction: aiResponse.proposedAction,
      toolExecuted: aiResponse.toolExecuted,
      toolsExecuted: aiResponse.toolsExecuted || (aiResponse.toolExecuted ? [aiResponse.toolExecuted] : []),
      uiAction: aiResponse.uiAction || null,
    });
  } catch (error) {
    console.error("Natural AI Chat Route Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "AI Assistant processing error.",
    });
  }
});

// ── 2. CONVERSATION HISTORY MANAGEMENT ───────────────────────────────────────
router.get("/conversation", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  try {
    const session = await AIChatHistory.findOne({ adminId, isActive: true })
      .sort({ updatedAt: -1 })
      .lean();
    return res.status(200).json({
      success: true,
      sessionId: session ? session.sessionId : null,
      messages: session ? session.messages : [],
      pendingConfirmation: session ? session.pendingConfirmation : null,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete("/conversation", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  try {
    await AIChatHistory.updateMany({ adminId }, { isActive: false, pendingConfirmation: null, pendingDraft: null });
    return res.status(200).json({ success: true, message: "Conversation history cleared." });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/session/:sessionId", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  const { sessionId } = req.params;

  try {
    const session = await AIChatHistory.findOne({ adminId, sessionId, isActive: true }).lean();
    if (!session) {
      return res.status(200).json({
        success: true,
        sessionId: null,
        messages: [],
        pendingConfirmation: null,
      });
    }

    return res.status(200).json({
      success: true,
      sessionId: session.sessionId,
      messages: session.messages,
      pendingConfirmation: session.pendingConfirmation,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete("/session/:sessionId", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  const { sessionId } = req.params;

  try {
    await AIChatHistory.findOneAndUpdate(
      { adminId, sessionId },
      { isActive: false, pendingConfirmation: null, pendingDraft: null }
    );
    return res.status(200).json({ success: true, message: "Session history reset." });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ── 3. EXPLICIT AI MEMORIES & BUSINESS PREFERENCES ───────────────────────────
router.get("/memories", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  try {
    const memories = await AiMemory.find({ adminId }).sort({ createdAt: -1 }).lean();
    return res.status(200).json({ success: true, count: memories.length, memories });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/memories", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  const { key, value, category = "business_rule" } = req.body;

  if (!key || !value) {
    return res.status(400).json({ success: false, message: "Both key and value are required." });
  }

  if (AiMemory.isForbidden(key, value)) {
    return res.status(400).json({
      success: false,
      message: "Security violation: Passwords or sensitive credentials cannot be stored as memories.",
    });
  }

  try {
    const memory = await AiMemory.findOneAndUpdate(
      { adminId, key: key.trim() },
      { value: value.trim(), category, isEnabled: true },
      { upsert: true, new: true }
    );
    return res.status(201).json({ success: true, message: "Memory saved.", memory });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.patch("/memories/:id", authMiddleware, toggleMemory);

router.delete("/memories/:id", authMiddleware, async (req, res) => {
  const adminId = req.admin?.id;
  try {
    await AiMemory.findOneAndDelete({ _id: req.params.id, adminId });
    return res.status(200).json({ success: true, message: "Memory removed." });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// ── 4. CONFIRMED ACTION EXECUTION (2-PHASE COMMIT) ───────────────────────────
router.post("/execute-action", authMiddleware, async (req, res) => {
  const { sessionId, proposalId } = req.body;
  if (!sessionId || !proposalId) {
    return res.status(400).json({ success: false, message: "A pending action must be confirmed from its conversation before it can be saved." });
  }

  const session = await AIChatHistory.findOne({
    adminId: req.admin.id,
    sessionId,
    isActive: true,
    "pendingConfirmation.proposalId": proposalId,
  });
  if (!session?.pendingConfirmation) {
    const priorPayment = await Payment.findOne({ adminId: req.admin.id, idempotencyKey: proposalId });
    if (priorPayment) {
      return res.status(200).json({ success: true, duplicate: true, payment: priorPayment, message: "This confirmed action was already saved." });
    }
    return res.status(409).json({ success: false, message: "This action is no longer awaiting confirmation. Prepare a new proposal before saving." });
  }
  if (session.pendingConfirmation.expiresAt && new Date(session.pendingConfirmation.expiresAt).getTime() < Date.now()) {
    session.pendingConfirmation = null;
    session.pendingDraft = null;
    await session.save();
    return res.status(409).json({ success: false, message: "This confirmation expired. Prepare the action again before saving." });
  }

  // The client may confirm a proposal, but only the tenant-scoped server copy is executable.
  req.body.actionType = session.pendingConfirmation.actionType;
  req.body.details = session.pendingConfirmation.details || session.pendingConfirmation.stagedData;
  req.body.idempotencyKey = session.pendingConfirmation.proposalId;
  await executeAction(req, res);
  if (res.statusCode < 300 && req.body.sessionId && req.body.proposalId) {
    AIChatHistory.updateOne(
      {
        adminId: req.admin.id,
        sessionId: req.body.sessionId,
        "messages.proposedAction.proposalId": req.body.proposalId,
      },
      { $set: { pendingConfirmation: null, pendingDraft: null, "messages.$.actionStatus": "confirmed" } }
    ).catch((error) => console.error("AI confirmation cleanup failed:", error.message));
  }
});

router.post("/cancel-action", authMiddleware, async (req, res) => {
  const { sessionId, proposalId } = req.body;
  if (!sessionId || !proposalId) {
    return res.status(400).json({ success: false, message: "Session and proposal identifiers are required." });
  }
  try {
    await AIChatHistory.updateOne(
      { adminId: req.admin.id, sessionId },
      { $set: { pendingConfirmation: null, pendingDraft: null } }
    );
    await AIChatHistory.updateOne(
      { adminId: req.admin.id, sessionId, "messages.proposedAction.proposalId": proposalId },
      { $set: { "messages.$.actionStatus": "cancelled" } }
    );
    return res.status(200).json({ success: true, message: "Action cancelled." });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/tts", authMiddleware, async (req, res) => {
  if (!checkAiRateLimit(req.admin?.id)) {
    return res.status(429).json({ success: false, message: "Too many TTS requests. Please wait a moment." });
  }
  const { text, language = "ta-IN" } = req.body || {};
  if (!text || typeof text !== "string" || !text.trim()) {
    return res.status(400).json({ success: false, message: "Text is required for TTS." });
  }
  try {
    const audio = await synthesizeConsistentSpeech({ text, language, timeoutMs: 8000 });
    return res.status(200).json({ success: true, ...audio });
  } catch (err) {
    console.warn("[TTS Warning]:", err.message);
    const status = err.statusCode === 429 ? 429 : 503;
    return res.status(status).json({ success: false, message: err.message });
  }
});

module.exports = router;
