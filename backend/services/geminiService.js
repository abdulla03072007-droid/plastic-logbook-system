/**
 * geminiService.js
 * Dedicated, Natural Language Gemini AI Business Assistant for Smart Logbook.
 *
 * Strict AI Policy:
 * - Gemini is the ONLY AI inference provider.
 * - Gemini is called only by the authenticated backend; its API key is never sent to the browser.
 * - Real natural language synthesis via Gemini (gemini-3.5-flash-lite by default).
 * - 100% grounded in authorized MongoDB Atlas business records.
 * - Bilingual: Tamil (தமிழ்), Indian English (en-IN), and Tanglish.
 */

const WebSocket = require("ws");
const { TOOL_DEFINITIONS, executeTool } = require("./aiTools");
const { parseVoiceCommand } = require("./voiceCommandParser");

const getGeminiModel = () =>
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

const isLiveModel = (model = getGeminiModel()) =>
  /live|native-audio/i.test(String(model || ""));

const GEMINI_MODEL_OPTIONS = [
  { id: "gemini-4-live", label: "Gemini 4 Live (Fast Voice)", transport: "websocket", supportsThinkingLevel: true, defaultVoice: "Aoede" },
  { id: "gemini-3.1-flash-live-preview", label: "Gemini 3.1 Flash Live", transport: "websocket", supportsThinkingLevel: true, defaultVoice: "Aoede" },
  { id: "gemini-3.8-live", label: "Gemini 3.8 Live", transport: "websocket", supportsThinkingLevel: false, defaultVoice: "Aoede" },
  { id: "gemini-2.5-flash-native-audio-latest", label: "Gemini 2.5 Native Audio Live", transport: "websocket", supportsThinkingLevel: false, defaultVoice: "Aoede" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite (Fast Text)", transport: "rest" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash (Fast Tools)", transport: "rest" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite", transport: "rest" },
];

const KNOWN_MODEL_MAP = new Map(GEMINI_MODEL_OPTIONS.map((m) => [m.id, m]));

const resolveModelSelection = (requestedModel) => {
  const cleaned = String(requestedModel || "").replace(/^models\//, "").trim();
  if (!cleaned) return getGeminiModel();
  if (KNOWN_MODEL_MAP.has(cleaned)) return cleaned;
  if (/^[a-z0-9._-]+$/i.test(cleaned)) return cleaned;
  return getGeminiModel();
};

const buildLiveGenerationConfig = (model) => {
  const cleanModel = String(model || "").replace(/^models\//, "").trim();
  const meta = KNOWN_MODEL_MAP.get(cleanModel);
  const supportsThinking = meta
    ? meta.supportsThinkingLevel !== false
    : /gemini-4-live|gemini-3\.1-flash-live/i.test(cleanModel);
  const voiceName = process.env.GEMINI_TTS_VOICE || meta?.defaultVoice || "Aoede";

  return {
    responseModalities: ["AUDIO"],
    ...(supportsThinking ? { thinkingConfig: { thinkingLevel: "MINIMAL" } } : {}),
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName },
      },
    },
  };
};

const getGeminiTtsModel = () =>
  process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts";

const pcmToWavBase64 = (pcmBase64, sampleRate = 24000, channels = 1, bitsPerSample = 16) => {
  const pcm = Buffer.from(pcmBase64, "base64");
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString("base64");
};

const ttsCache = new Map();
const MAX_TTS_CACHE = 100;
const ttsCooldownUntil = new Map();
const DEFAULT_TTS_429_COOLDOWN_MS = 15 * 60 * 1000;
const MAX_TTS_429_COOLDOWN_MS = 60 * 60 * 1000;

const resetTtsState = () => {
  ttsCache.clear();
  ttsCooldownUntil.clear();
};

const parseRetryDelayMs = (errText) => {
  const match = String(errText || "").match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (!match) return DEFAULT_TTS_429_COOLDOWN_MS;
  const parsedMs = Number(match[1]) * 1000;
  if (!Number.isFinite(parsedMs) || parsedMs <= 0) return DEFAULT_TTS_429_COOLDOWN_MS;
  return Math.min(Math.max(parsedMs, 60 * 1000), MAX_TTS_429_COOLDOWN_MS);
};

const getCachedTts = (cacheKey) => {
  if (!ttsCache.has(cacheKey)) return null;
  const val = ttsCache.get(cacheKey);
  ttsCache.delete(cacheKey);
  ttsCache.set(cacheKey, val);
  return val;
};

const setCachedTts = (cacheKey, value) => {
  if (ttsCache.size >= MAX_TTS_CACHE) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(cacheKey, value);
};

const synthesizeSpeechWithGemini = async ({ text, language = "ta-IN", timeoutMs = 24000 }) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured on the backend.");
  const isTa = String(language || "").startsWith("ta") || /[\u0B80-\u0BFF]/.test(String(text || ""));
  const cleanText = String(text || "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, " ")
    .replace(/[•#_`]/g, " ")
    .replace(/₹\s*/g, isTa ? "ரூபாய் " : "rupees ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);

  if (!cleanText) throw new Error("Text is required for speech synthesis.");

  const cacheKey = `${isTa ? "ta" : "en"}:${cleanText}`;
  const cached = getCachedTts(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const candidateModels = [
    ...new Set([
      getGeminiTtsModel(),
      "gemini-3.8-flash-lite-tts",
      "gemini-3.8-flash-tts",
      "gemini-3.1-flash-tts-preview",
      "gemini-2.5-flash-preview-tts",
    ]),
  ];
  const now = Date.now();
  const activeModels = candidateModels.filter((model) => (ttsCooldownUntil.get(model) || 0) <= now);
  if (activeModels.length === 0) {
    const rateErr = new Error("Gemini TTS quota temporarily exhausted; cooldown active.");
    rateErr.statusCode = 429;
    throw rateErr;
  }

  let lastError;
  let sawRateLimit = false;
  const perModelTimeoutMs = Math.min(Math.max(Number(timeoutMs) || 1800, 1000), 1800);

  const getTtsVoiceForModel = () => process.env.GEMINI_TTS_VOICE || "Aoede";

  const requestTtsAudio = async (model, promptText) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), perModelTimeoutMs);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: promptText }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: getTtsVoiceForModel(model) },
                },
              },
            },
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timeoutId);
      return res;
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  };

  const geminiStartMs = Date.now();
  for (const model of activeModels) {
    if (Date.now() - geminiStartMs >= 2000) break;
    try {
      let res = await requestTtsAudio(model, cleanText);

      if (!res.ok) {
        let errText = await res.text();
        if (res.status === 400 && /only be used for TTS/i.test(errText)) {
          res = await requestTtsAudio(model, `Say cleanly: ${cleanText}`);
          if (!res.ok) errText = await res.text();
        }
        if (!res.ok) {
          lastError = new Error(`Gemini TTS HTTP ${res.status}: ${errText}`);
          if (res.status === 429) {
            sawRateLimit = true;
            ttsCooldownUntil.set(model, Date.now() + parseRetryDelayMs(errText));
          } else if (res.status === 400 || res.status === 404 || res.status === 503) {
            ttsCooldownUntil.set(model, Date.now() + 5 * 60 * 1000);
          }
          continue;
        }
      }

      const data = await res.json();
      const inlineData = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (!inlineData?.data) {
        lastError = new Error("Gemini TTS returned empty audio.");
        continue;
      }

      const rawMime = String(inlineData.mimeType || "audio/wav");
      let payload;
      if (/audio\/L16/i.test(rawMime)) {
        const rateMatch = rawMime.match(/rate=(\d+)/i);
        const rate = rateMatch ? Number(rateMatch[1]) : 24000;
        payload = {
          audioBase64: pcmToWavBase64(inlineData.data, rate),
          mimeType: "audio/wav",
          model,
        };
      } else {
        payload = {
          audioBase64: inlineData.data,
          mimeType: rawMime,
          model,
        };
      }

      ttsCooldownUntil.delete(model);
      setCachedTts(cacheKey, payload);
      return payload;
    } catch (err) {
      if (err.name === "AbortError") {
        lastError = new Error("Gemini TTS timed out.");
        ttsCooldownUntil.set(model, Date.now() + 10 * 60 * 1000);
        break;
      } else {
        lastError = err;
      }
    }
  }

  if (lastError && sawRateLimit && !lastError.statusCode) {
    lastError.statusCode = 429;
  }
  throw lastError || new Error("Gemini TTS failed.");
};

// ── 1. HEALTH CHECK ──────────────────────────────────────────────────────────
const verifyLiveModelSocket = (targetModel, apiKey, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const cleanModel = String(targetModel || "").replace(/^models\//, "");
    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
    const ws = new WebSocket(url);
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      if (err) reject(err);
      else resolve(true);
    };
    const timer = setTimeout(() => finish(new Error("Live API handshake timed out.")), timeoutMs);

    ws.on("open", () => {
      ws.send(JSON.stringify({
        setup: {
          model: `models/${cleanModel}`,
          generationConfig: buildLiveGenerationConfig(cleanModel),
        },
      }));
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.setupComplete) finish(null);
      } catch {}
    });

    ws.on("close", (code, reason) => {
      if (!settled) {
        finish(new Error(`Live API closed (${code}): ${reason?.toString("utf8") || "unavailable"}`));
      }
    });

    ws.on("error", (err) => finish(err));
  });

const checkGeminiHealth = async () => {
  const targetModel = getGeminiModel();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { healthy: false, status: "not_configured", message: "GEMINI_API_KEY is not configured on the backend.", targetModel };
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
      method: "GET",
      headers: { "x-goog-api-key": apiKey },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      return {
        healthy: false,
        status: "error",
        message: `Gemini returned HTTP ${res.status}`,
        model: targetModel,
      };
    }

    const data = await res.json();
    const installedModels = (data.models || []).map((m) => m.name.replace(/^models\//, ""));
    let modelExists = installedModels.includes(targetModel);

    if (!modelExists && isLiveModel(targetModel)) {
      try {
        await verifyLiveModelSocket(targetModel, apiKey, 5000);
        modelExists = true;
      } catch (liveErr) {
        return {
          healthy: false,
          status: "model_unavailable",
          message: `Gemini Live model ${targetModel} failed WebSocket check: ${liveErr.message}`,
          targetModel,
          modelFound: false,
          availableModels: installedModels,
        };
      }
    }

    return {
      healthy: modelExists,
      status: modelExists ? "online" : "model_unavailable",
      ...(!modelExists ? { message: `Gemini API is reachable, but model ${targetModel} is not available for this key.` } : {}),
      targetModel,
      modelFound: modelExists,
      ...(isLiveModel(targetModel) ? { transport: "websocket" } : {}),
      availableModels: installedModels,
      modelOptions: GEMINI_MODEL_OPTIONS,
    };
  } catch (err) {
    clearTimeout(timeoutId);
    return {
      healthy: false,
      status: "offline",
      message:
        err.name === "AbortError"
          ? "Connection to Gemini timed out (6s)."
          : `Cannot reach the Gemini API (${err.message}). Check backend network access and API configuration.`,
      model: targetModel,
    };
  }
};

// ── 2. COMPACT SYSTEM INSTRUCTIONS ───────────────────────────────────────────
const buildSystemInstruction = (memories = [], language = "en-IN") => {
  const isTa = language.startsWith("ta");
  const memoryBlock =
    memories.length > 0
      ? `\nActive business rules & memories:\n${memories.map((m) => `• ${m.key}: ${m.value}`).join("\n")}`
      : "";

  return `You are an agentic AI business assistant for Smart Logbook (multi-tenant all-product inventory, customers, sales, payments, and supplier purchases for any retail or wholesale store).
Language: ${isTa ? "Tamil (தமிழ்) — reply naturally in Tamil" : "Indian English / Tanglish — reply naturally and concisely"}.
Today's Date (IST): ${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}.

BEHAVIOR & TOOL RULES:
1. You have live tools connected to MongoDB and UI navigation. ALWAYS call the appropriate tools to inspect real business data (stock, customer balances, payments, purchases, inventory valuation, daily/monthly reports) before answering any data question. Never invent or guess figures.
2. You can chain multiple tool calls in one request (for example: check product stock AND customer balance first, then call propose_sale or propose_payment with exact verified IDs/prices).
3. For any write/mutation (recording a sale, logging a payment, adding a customer, updating a customer's phone/shop/address with propose_update_customer, adding a product, updating a product's price/details with propose_update_product, updating stock with propose_update_stock, deleting a product with propose_delete_product, adding a purchase), ALWAYS call the matching propose_* tool DIRECTLY (never stop after check_product_stock without calling propose_*). Never claim a change was saved until the user confirms the Action Proposal card.
4. If required information (such as price when adding a product, or target amount for an update) is missing, ask the user clearly instead of guessing.
5. Use navigate_to_page when the user asks to open or jump to a page (dashboard, products, customers, payments, purchases, reports, profile).
6. If a balance is zero, state clearly that all payments are cleared. Keep replies concise, helpful, and direct.
7. Identity: Present yourself strictly as the Smart Shop AI Business Assistant. Never mention Gemini, Google, or underlying AI model names to the user.
${memoryBlock}`.trim();
};

// ── 3. INTENT DETECTION TO FIND THE MATCHING BUSINESS TOOL ────────────────────
const TOOL_ROUTES = [
  // Products & Stock (check general/list queries before single-product stock queries)
  {
    name: "list_low_stock_products",
    pattern: /\b(low stock|running low|out of stock|less stock|low inventory|stock low|low stock products)\b|குறைந்த\s*(?:சரக்கு|இருப்பு)|இருப்பு\s*குறைவாக/i,
    extract: () => ({ threshold: 10 }),
  },
  {
    name: "list_highest_stock_products",
    pattern: /\b(highest stock|most stock|top stock|high stock|maximum stock|அதிகமான சரக்கு)\b/i,
    extract: () => ({ limit: 5 }),
  },
  {
    name: "list_all_products",
    pattern: /\b(all products|show products|list products|how many products|product list|inventory list|all items|all stock|show inventory|stock status)\b|எல்லா\s*பொருள்|சரக்கு\s*பட்டியல்|சரக்கு\s*இருப்பு\s*(?:நிலவரம்|என்ன|காட்டு)/i,
    extract: () => ({}),
  },
  {
    name: "check_product_stock",
    pattern: /\b(check stock|stock check|stock for|how much stock|stock of|stock level|how many .+ available|stock pannu|stock paru|check paru|check pannu)\b|(.+?)\s+(?:சரக்கு\s*இருப்பு|stock)\s*(?:எவ்வளவு|இருக்கு)/i,
    extract: (msg, history) => {
      const m = msg.match(/(?:stock for|stock of|stock check|check stock|how many)\s+(.+?)(?:\s+are)?(?:\s+available)?[?!.,]*$/i)
        || msg.match(/(.+?)\s+(?:சரக்கு\s*இருப்பு|stock)\s*(?:எவ்வளவு|இருக்கு)/i)
        || msg.match(/(?:stock pannu|check paru|check pannu|stock paru)\s+(.+)/i);
      if (m) return { productName: m[1].trim().replace(/^for\s+/i, "").replace(/[?!.,]+$/, "") };
      // Avoid reusing the current user message as previous context when history already includes it
      const priorUsers = history.filter((h) => h.role === "user" && h.content?.trim() !== msg.trim());
      const prev = priorUsers[priorUsers.length - 1];
      return prev ? { productName: prev.content.replace(/check|stock|price|how much/gi, "").trim() } : {};
    },
  },
  {
    name: "search_products",
    pattern: /\b(find product|search product|find item|product named|item named)\b|\bfind\s+(?!customer\b)[\p{L}\p{N}][\p{L}\p{N}\s'-]*/iu,
    extract: (msg) => {
      const cleaned = msg.replace(/[?!.,]+$/, "").trim();
      const m = cleaned.match(/(?:find|search|named?|for)\s+([a-zA-Z0-9\s'-]+)$/i);
      return m ? { query: m[1].trim() } : { query: cleaned.replace(/\b(?:find|search|show|list|product|item)\b/gi, "").trim() };
    },
  },

  // Customers & Balances (check aggregate debtors/pending lists before individual balance lookup)
  {
    name: "list_top_debtors",
    pattern: /\b(top debtors|biggest dues|highest due|who owes|who has dues|outstanding customers|overdue customers|pending balance|who has not paid)\b|பாக்கி\s*உள்ளவர்கள்|யாருக்கெல்லாம்\s*பாக்கி|யாருக்கு\s*(?:எல்லாம்\s*)?பாக்கி|அதிக\s*பாக்கி|பாக்கி\s*அதிகம்/i,
    extract: () => ({}),
  },
  {
    name: "get_customer_balance",
    pattern: /\b(balance of|balance for|due of|due for|customer balance|how much does .+ owe|how much balance does|what is .+ balance|balance paru|balance check|outstanding of|dues of)\b|பாக்கி/i,
    extract: (msg, history) => {
      const m = msg.match(/(?:balance of|balance for|due of|due for|outstanding of|dues of|how much does|how much balance does|what is)\s+([\p{L}\s'-]+?)(?:\s+owe|\s+pay|\s+have|(?:'s)?\s+balance|[?!.,]|$)/iu)
        || msg.match(/^(.+?)\s+எவ்வளவு(?:\s+பணம்)?\s+பாக்கி/iu)
        || msg.match(/([\p{L}\s]+?)\s+(?:balance|due|பாக்கி|outstanding)/iu);
      if (m) return { customerName: m[1].trim() };
      // Follow-up pronoun resolution (e.g. "his balance", "her due")
      if (/\b(his|her|their|he|she)\b/i.test(msg)) {
        for (let i = history.length - 1; i >= 0; i--) {
          const match = history[i].content?.match(/([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
          if (match && !["Customer", "Product", "Stock", "Payment"].includes(match[1])) {
            return { customerName: match[1] };
          }
        }
      }
      return null;
    },
  },
  {
    name: "list_pending_payments",
    pattern: /\b(show|list|check|what are|who has|view)?\s*(?:the\s+)?pending payments\b|\bpending payments\b|நிலுவை கட்டணங்கள்|பாக்கி கட்டணங்கள்/i,
    extract: () => ({ limit: 10 }),
  },
  {
    name: "list_all_customers",
    pattern: /\b(all customers|show customers|list customers|customer list|how many customers|all clients)\b|வாடிக்கையாளர் பட்டியல்|எல்லா\s+customers?.*காட்டு/i,
    extract: () => ({}),
  },
  {
    name: "list_all_customers",
    pattern: /\b(latest|recent|newest) customers\b|\bshow my latest customers\b/i,
    extract: () => ({ sort: "latest", limit: 10 }),
  },
  {
    name: "search_customers",
    pattern: /\b(find customer|search customer|look up customer|phone number of|what is .+ phone number)\b/i,
    extract: (msg) => {
      const match = msg.match(/(?:find customer|search customer|look up customer|phone number of|what is)\s+([\p{L}\p{N}][\p{L}\p{N}\s'-]*?)(?:'s?\s+phone(?:\s+number)?|\s+phone(?:\s+number)?|[?.,!]|$)/iu);
      return { query: match?.[1]?.trim() || msg.replace(/find|search|customer|phone|number|what is|show/gi, "").trim() };
    },
  },

  // Payments & Sales
  {
    name: "get_daily_summary",
    pattern: /\b(today(?:'s)?\s+(?:(?:total|overall)\s+)?(?:sales|collection|collections)(?:\s+(?:and\s+)?(?:collections?|sales))?|daily\s+(?:sales|collection|summary)|sales\s+today|today\s+summary|today\s+report|(?:how much|what(?:'s| is| was))\s+.+\s+(?:collected|collection|sales)\s+today)\b|இன்றைய?\s+(?:மொத்த\s+)?விற்பனை|இன்றைய\s+sales\s+report/i,
    extract: () => ({}),
  },
  {
    name: "get_monthly_summary",
    pattern: /\b(monthly summary|this month|month report|monthly report|monthly sales|monthly collection|monthly total|monthly payment|மாத சுருக்கம்|மாத விற்பனை)\b/i,
    extract: () => ({}),
  },
  {
    name: "get_top_selling_products",
    pattern: /\b(top[- ]selling products|best[- ]selling products|most sold products|best sellers)\b/i,
    extract: () => ({ limit: 5 }),
  },
  {
    name: "get_total_collected",
    pattern: /\b(total collected payments|total payments collected|total collected|overall collections)\b/i,
    extract: () => ({ period: "all" }),
  },
  {
    name: "list_recent_payments",
    pattern: /\b(payment record|payments received|recent payments|payment log|payment list|கட்டணம் வரலாறு|payment paru)\b/i,
    extract: () => ({}),
  },
  {
    name: "get_customer_history",
    pattern: /\b(payment history|transactions for|show payments for|history of)\b|\b[\p{L}][\p{L}'-]*'s\s+payment history\b/iu,
    extract: (msg) => {
      const match = msg.match(/(?:payment history(?: for)?|transactions for|show payments for|history of)\s+([\p{L}\s'-]+?)(?:[?!.,]|$)/iu)
        || msg.match(/(?:show\s+)?([\p{L}][\p{L}'-]*)'s\s+payment history/iu);
      return { customerName: match?.[1]?.trim() || "" };
    },
  },
  {
    name: "get_business_overview",
    pattern: /\b(business summary|overview|business report|business status|overall summary|performance|வியாபார சுருக்கம்|tell me about my business|how is my business)\b/i,
    extract: () => ({}),
  },

  // Purchases
  {
    name: "list_recent_purchases",
    pattern: /\b(purchase history|purchase record|purchase log|bought|purchased|purchases|purchase paru)\b|கொள்முதல்\s*(?:வரலாறு|பட்டியல்|விபரம்)|சமீபத்திய\s*கொள்முதல்/i,
    extract: () => ({}),
  },

  // Write Proposals
  {
    name: "propose_payment",
    pattern: /\b(record payment|add payment|paid me|received payment|[a-z][\p{L}'-]*\s+paid\b|கட்டணம் பதிவு|payment add pannu)\b/iu,
    extract: (msg, history) => {
      const customerMatch = msg.match(/(?:from|for|payment for)\s+([a-zA-Z\s]+?)(?:\s+(?:rs|rupees|₹|\d)|[.,?!]|$)/i)
        || msg.match(/([a-zA-Z\s]+?)\s+(?:paid|just paid|கொடுத்தார்)/i);
      const amountMatch = msg.match(/(?:rs\.?|rupees|₹)\s*(\d+(?:,\d+)*(?:\.\d+)?)|(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:rs|rupees|₹)/i)
        || msg.match(/\b(\d+(?:,\d+)*(?:\.\d+)?)\b/);
      let customerName = customerMatch ? customerMatch[1].trim() : null;
      if (!customerName && /\b(he|she|they|him)\b/i.test(msg)) {
        for (let i = history.length - 1; i >= 0; i--) {
          const match = history[i].content?.match(/([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
          if (match && !["Customer", "Payment"].includes(match[1])) {
            customerName = match[1];
            break;
          }
        }
      }
      return {
        customerName,
        paidAmount: amountMatch ? parseFloat((amountMatch[1] || amountMatch[2] || amountMatch[0]).replace(/,/g, "")) : null,
      };
    },
  },
  {
    name: "propose_add_customer",
    pattern: /\badd\s+(?:a\s+)?(?:new\s+)?customer|\bnew customer|\bcreate customer|\bregister customer|புதிய வாடிக்கையாளர்|customer add pannu|பெயரில்.*customer.*சேர்க்க/i,
    extract: (msg) => {
      const field = (name, until) => {
        const re = new RegExp(`(?:${name})\\s*(?:name)?\\s*[:=-]?\\s*(.+?)(?=\\s+(?:${until})\\b|[,;]|$)`, "i");
        return msg.match(re)?.[1]?.trim() || "";
      };
      const start = msg.match(/(?:add|new|register|create)\s+(?:a\s+)?(?:new\s+)?customer\s+(.+)/i)?.[1] || "";
      const tamilName = msg.match(/(.+?)\s+என்ற\s+பெயரில்/i)?.[1]?.replace(/^.*?புதிய\s*/i, "").trim();
      const customerName = (tamilName || start.replace(/^(?:called|named)\s+/i, "")).replace(/[,;].*$/, "").replace(/\s+(?:shop|phone|address)\b.*$/i, "").trim();
      const phoneNumber = msg.match(/(?:phone|mobile|number)\s*[:=-]?\s*([+\d()\s-]{7,20})/i)?.[1]?.trim() || "";
      return {
        customerName,
        shopName: field("shop", "phone|mobile|number|address") || field("shop name", "phone|mobile|number|address"),
        phoneNumber,
        address: field("address", "$"),
      };
    },
  },
  {
    name: "propose_add_product",
    pattern: /\badd\s+(?:a\s+)?(?:new\s+)?product|\b(new product|create product|add item|புதிய பொருள்|product add pannu)\b/i,
    extract: (msg) => {
      const start = msg.match(/(?:add|new|create)\s+(?:a\s+)?(?:new\s+)?(?:product|item)\s+(.+)/i)?.[1]?.replace(/^(?:called|named)\s+/i, "") || "";
      const productName = start.replace(/[,;].*$/, "").replace(/\s+(?:price|size|type|stock|quantity)\b.*$/i, "").replace(/[?!.,]+$/, "").trim();
      const price = msg.match(/(?:price|at|for)\s*(?:₹|rs\.?|rupees?)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i)?.[1];
      const size = msg.match(/size\s*[:=-]?\s*([^,;]+?)(?=\s+(?:price|type|stock|quantity)\b|[,;]|$)/i)?.[1]?.trim();
      const productType = msg.match(/type\s*[:=-]?\s*([^,;]+?)(?=\s+(?:size|price|stock|quantity)\b|[,;]|$)/i)?.[1]?.trim();
      const quantity = msg.match(/(?:stock|quantity)\s*[:=-]?\s*(\d+)/i)?.[1];
      return { productName, productType, size, price: price ? Number(price.replace(/,/g, "")) : null, quantity: quantity ? Number(quantity) : null };
    },
  },
  {
    name: "propose_update_product",
    pattern: /\b(?:change|update|set)\s+(?!stock\b)[a-zA-Z0-9\s]+?\s+price\s+to\b|விலையை\s*(?:₹|rs\.?|rupees?)?\s*-?\d/i,
    extract: (msg) => {
      const en = msg.match(/\b(?:change|update|set)\s+(?:the\s+)?(?:price\s+(?:of|for)\s+)?([a-zA-Z0-9\s]+?)\s+price\s+to\s*(?:₹|rs\.?|rupees?)?\s*(-?\d[\d,]*(?:\.\d{1,2})?)/i);
      const ta = msg.match(/^(.+?)\s+விலையை\s*(?:₹|rs\.?|rupees?)?\s*(-?\d[\d,]*(?:\.\d{1,2})?)/i);
      const rawName = (en?.[1] || ta?.[1] || "").replace(/^(?:product|item)\s+/i, "").trim();
      const rawPrice = en?.[2] || ta?.[2];
      return {
        productName: rawName || null,
        newPrice: rawPrice != null ? Number(String(rawPrice).replace(/,/g, "")) : null,
      };
    },
  },
  {
    name: "propose_update_stock",
    pattern: /\b(update stock|add stock|stock update|increase stock|decrease stock|reduce stock|சரக்கு சேர்|stock update pannu)\b|\b(?:increase|reduce|decrease)\s+[a-zA-Z0-9\s]+\s+stock\s+by\b|\badd\s+\d+(?:\s*(?:kg|units?|pcs?|pieces?|litres?|l))?\s+to\s+[a-zA-Z0-9\s]+\s+stock\b|இருப்பை\s+\d+\s*(?:அதிகரி|கூட்டு|குறை)/i,
    extract: (msg) => {
      const isIncrease = /\b(?:increase|add)\b|அதிகரி|கூட்டு/i.test(msg);
      const isDecrease = /\b(?:reduce|decrease)\b|குறை/i.test(msg);
      const addToMatch = msg.match(/\badd\s+(\d+(?:\.\d+)?)\s*(?:units?|kg|pcs?|pieces?|litres?|l)?\s+to\s+([a-zA-Z0-9\s]+?)\s+stock\b/i);
      if (addToMatch) {
        return { productName: addToMatch[2].trim(), delta: Number(addToMatch[1]) };
      }
      const enDelta = msg.match(/\b(?:increase|reduce|decrease)\s+([a-zA-Z0-9\s]+?)\s+stock\s+by\s+(-?\d+(?:\.\d+)?)/i);
      if (enDelta) {
        const qty = Number(enDelta[2]);
        return { productName: enDelta[1].trim(), delta: isDecrease ? -Math.abs(qty) : Math.abs(qty) };
      }
      const taDelta = msg.match(/^(.+?)\s+இருப்பை\s+(-?\d+(?:\.\d+)?)\s*(?:அதிகரி|கூட்டு|குறை)/i);
      if (taDelta) {
        const qty = Number(taDelta[2]);
        return { productName: taDelta[1].trim(), delta: isDecrease ? -Math.abs(qty) : Math.abs(qty) };
      }
      const productMatch = msg.match(/(?:for|of|product)\s+([a-zA-Z0-9\s]+?)(?:\s+(?:by|add|reduce|to)|\s+\d|[.,?!]|$)/i)
        || msg.match(/\b(?:update|set)\s+([a-zA-Z0-9\s]+?)\s+stock\s+to\s+(-?\d+(?:\.\d+)?)/i);
      const qtyMatch = msg.match(/(?:by|add|reduce|to)\s+(-?\d+(?:\.\d+)?)|(-?\d+(?:\.\d+)?)\s+(?:units|kg|pcs|pieces)/i);
      const qty = qtyMatch ? Number(qtyMatch[1] || qtyMatch[2]) : null;
      if ((isIncrease || isDecrease) && qty != null) {
        return {
          productName: productMatch ? productMatch[1].trim() : null,
          delta: isDecrease ? -Math.abs(qty) : Math.abs(qty),
        };
      }
      return {
        productName: productMatch ? productMatch[1].trim() : null,
        newStock: qty,
      };
    },
  },
];

const detectToolCall = (userMsg, history = []) => {
  const trimmed = userMsg.trim();
  for (const route of TOOL_ROUTES) {
    if (route.pattern.test(trimmed)) {
      const args = route.extract ? route.extract(trimmed, history) : {};
      return { toolName: route.name, toolArgs: args || {} };
    }
  }
  return null;
};

const buildAlternatingContents = (messages = []) => {
  const cleanMessages = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      content: String(m.content || "").trim(),
    }))
    .filter((m) => m.content.length > 0);

  const contents = cleanMessages.map((m) => ({ role: m.role, parts: [{ text: m.content }] }));
  const alternatingContents = [];
  for (const turn of contents) {
    const previous = alternatingContents[alternatingContents.length - 1];
    if (previous?.role === turn.role) previous.parts.push(...turn.parts);
    else alternatingContents.push(turn);
  }
  return alternatingContents;
};

const callGeminiAgentStep = async ({
  systemInstruction,
  contents,
  tools,
  temperature = 0.2,
  maxOutputTokens = 400,
  timeoutMs = 15000,
  modelOverride = null,
}) => {
  const model = modelOverride || getGeminiModel();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured on the backend.");
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
          contents,
          ...(tools?.length ? { tools } : {}),
          generationConfig: {
            temperature,
            maxOutputTokens,
          },
        }),
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Gemini HTTP ${res.status}: ${err}`);
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((part) => part.text || "").join("").trim();
    return { parts, text };
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === "AbortError") {
      throw new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  }
};

const MAX_TOOL_ROUNDS = 5;

const runGeminiLiveSession = ({
  model,
  apiKey,
  systemInstruction,
  contents,
  tools,
  adminId,
  language = "en-IN",
  timeoutMs = 25000,
}) =>
  new Promise((resolve, reject) => {
    const cleanModel = String(model || "").replace(/^models\//, "");
    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
    const ws = new WebSocket(url);
    const isTa = language.startsWith("ta");

    const toolsExecuted = [];
    let proposedAction = null;
    let uiAction = null;
    let pendingDraft = null;
    let transcriptText = "";
    const pcmChunks = [];
    let pcmRate = 24000;
    let awaitingToolReply = false;
    let settled = false;

    const buildAudioPayload = () => {
      if (pcmChunks.length === 0) return null;
      const pcmBase64 = Buffer.concat(pcmChunks).toString("base64");
      return {
        audioBase64: pcmToWavBase64(pcmBase64, pcmRate),
        mimeType: "audio/wav",
        model: cleanModel,
      };
    };

    const finishSuccess = (overrideReply) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      const reply = (overrideReply !== undefined ? overrideReply : transcriptText).trim();
      resolve({
        usedTools: toolsExecuted.length > 0,
        reply,
        audio: buildAudioPayload(),
        toolExecuted: toolsExecuted[toolsExecuted.length - 1] || null,
        toolsExecuted,
        proposedAction,
        uiAction,
        pendingDraft,
      });
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      if (proposedAction?.valid) {
        return resolve({
          usedTools: true,
          reply: isTa
            ? "விவரங்களைச் சரிபார்த்து, சேமிக்க உறுதிசெய்யவும்."
            : `${proposedAction.summary}. Please review the details and confirm to save.`,
          audio: buildAudioPayload(),
          toolExecuted: toolsExecuted[toolsExecuted.length - 1] || null,
          toolsExecuted,
          proposedAction,
          uiAction,
          pendingDraft: null,
        });
      }
      if (transcriptText.trim()) {
        return resolve({
          usedTools: toolsExecuted.length > 0,
          reply: transcriptText.trim(),
          audio: buildAudioPayload(),
          toolExecuted: toolsExecuted[toolsExecuted.length - 1] || null,
          toolsExecuted,
          proposedAction,
          uiAction,
          pendingDraft,
        });
      }
      reject(err);
    };

    const timer = setTimeout(
      () => finishError(new Error(`Gemini Live request timed out after ${Math.round(timeoutMs / 1000)}s.`)),
      timeoutMs
    );

    ws.on("open", () => {
      const liveInstruction = systemInstruction
        ? `${systemInstruction}\nKeep spoken replies brief (1-2 short sentences).`
        : "Keep spoken replies brief (1-2 short sentences).";

      ws.send(
        JSON.stringify({
          setup: {
            model: `models/${cleanModel}`,
            systemInstruction: { parts: [{ text: liveInstruction }] },
            ...(tools?.length ? { tools } : {}),
            generationConfig: buildLiveGenerationConfig(cleanModel),
            outputAudioTranscription: {},
          },
        })
      );
    });

    ws.on("message", async (raw) => {
      if (settled) return;
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.setupComplete) {
        ws.send(
          JSON.stringify({
            clientContent: {
              turns: contents,
              turnComplete: true,
            },
          })
        );
        return;
      }

      if (msg.toolCall?.functionCalls?.length) {
        awaitingToolReply = true;
        const functionResponses = [];

        for (const fn of msg.toolCall.functionCalls) {
          let result;
          try {
            result = await executeTool(fn.name, fn.args || {}, adminId);
          } catch (toolErr) {
            result = { error: toolErr.message };
          }

          toolsExecuted.push({ name: fn.name, args: fn.args || {}, result });

          if (result?.uiAction) {
            uiAction = result.uiAction;
          }

          if (fn.name.startsWith("propose_")) {
            if (result?.valid) {
              proposedAction = result;
              pendingDraft = null;
            } else if (result?.pendingDraft) {
              pendingDraft = result.pendingDraft;
            }
          }

          functionResponses.push({
            id: fn.id,
            name: fn.name,
            response: { result },
          });
        }

        if (proposedAction?.valid) {
          const confirmReply = isTa
            ? "விவரங்களைச் சரிபார்த்து, சேமிக்க உறுதிசெய்யவும்."
            : `${proposedAction.summary}. Please review the details and confirm to save.`;
          pendingDraft = null;
          finishSuccess(confirmReply);
          return;
        }

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ toolResponse: { functionResponses } }));
        }
        return;
      }

      if (msg.serverContent?.outputTranscription?.text) {
        awaitingToolReply = false;
        transcriptText += msg.serverContent.outputTranscription.text;
      }

      const parts = msg.serverContent?.modelTurn?.parts || [];
      for (const part of parts) {
        if (part.text) {
          awaitingToolReply = false;
          transcriptText += part.text;
        }
        if (part.inlineData?.data && /audio\/pcm/i.test(part.inlineData.mimeType || "")) {
          awaitingToolReply = false;
          const rateMatch = String(part.inlineData.mimeType).match(/rate=(\d+)/i);
          if (rateMatch) pcmRate = Number(rateMatch[1]);
          pcmChunks.push(Buffer.from(part.inlineData.data, "base64"));
        }
      }

      if (msg.serverContent?.turnComplete && !awaitingToolReply) {
        finishSuccess();
      }
    });

    ws.on("close", (code, reason) => {
      if (!settled) {
        if (transcriptText.trim() || proposedAction?.valid) {
          finishSuccess();
        } else {
          finishError(new Error(`Gemini Live closed (${code}): ${reason?.toString("utf8") || "closed"}`));
        }
      }
    });

    ws.on("error", (err) => finishError(err));
  });

const runGeminiAgentLoop = async ({
  messages = [],
  memories = [],
  adminId,
  language = "en-IN",
  modelOverride = null,
}) => {
  const isTa = language.startsWith("ta");
  const systemInstruction = buildSystemInstruction(memories, language);
  const contents = buildAlternatingContents(messages.slice(-6));
  const tools = [{ functionDeclarations: TOOL_DEFINITIONS }];

  const model = modelOverride || getGeminiModel();
  if (isLiveModel(model)) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not configured on the backend.");
    return await runGeminiLiveSession({
      model,
      apiKey,
      systemInstruction,
      contents,
      tools,
      adminId,
      language,
      timeoutMs: 25000,
    });
  }

  const toolsExecuted = [];
  let proposedAction = null;
  let uiAction = null;
  let pendingDraft = null;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let step;
    try {
      step = await callGeminiAgentStep({
        systemInstruction,
        contents,
        tools,
        temperature: 0.2,
        maxOutputTokens: isTa ? 450 : 380,
        timeoutMs: 18000,
        modelOverride: model,
      });
    } catch (err) {
      // If a valid proposal was already staged before the follow-up narration failed, still return it safely.
      if (proposedAction?.valid) {
        return {
          usedTools: true,
          reply: isTa
            ? "விவரங்களைச் சரிபார்த்து, சேமிக்க உறுதிசெய்யவும்."
            : `${proposedAction.summary}. Please review the details and confirm to save.`,
          toolExecuted: toolsExecuted[toolsExecuted.length - 1] || null,
          toolsExecuted,
          proposedAction,
          uiAction,
          pendingDraft: null,
        };
      }
      throw err;
    }

    const functionCalls = (step.parts || []).filter((p) => p.functionCall);
    if (functionCalls.length === 0) {
      return {
        usedTools: toolsExecuted.length > 0,
        reply: step.text,
        toolExecuted: toolsExecuted[toolsExecuted.length - 1] || null,
        toolsExecuted,
        proposedAction,
        uiAction,
        pendingDraft,
      };
    }

    contents.push({ role: "model", parts: step.parts });

    const responseParts = [];
    for (const part of functionCalls) {
      const fn = part.functionCall;
      let result;
      try {
        result = await executeTool(fn.name, fn.args || {}, adminId);
      } catch (toolErr) {
        result = { error: toolErr.message };
      }

      toolsExecuted.push({ name: fn.name, args: fn.args || {}, result });

      if (result?.uiAction) {
        uiAction = result.uiAction;
      }

      if (fn.name.startsWith("propose_")) {
        if (result?.valid) {
          proposedAction = result;
          pendingDraft = null;
        } else if (result?.pendingDraft) {
          pendingDraft = result.pendingDraft;
        }
      }

      responseParts.push({
        functionResponse: {
          name: fn.name,
          ...(fn.id ? { id: fn.id } : {}),
          response: { result },
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });

    // Return confirmation immediately once a valid write proposal is staged,
    // avoiding an extra Gemini round-trip just for boilerplate confirmation copy.
    if (proposedAction?.valid) {
      return {
        usedTools: true,
        reply: isTa
          ? "விவரங்களைச் சரிபார்த்து, சேமிக்க உறுதிசெய்யவும்."
          : `${proposedAction.summary}. Please review and confirm to save.`,
        toolExecuted: toolsExecuted[toolsExecuted.length - 1] || null,
        toolsExecuted,
        proposedAction,
        uiAction,
        pendingDraft: null,
      };
    }
  }

  return {
    usedTools: toolsExecuted.length > 0,
    reply: proposedAction?.summary || (isTa ? "தகவல்களைப் பெற்றுள்ளேன்." : "Done."),
    toolExecuted: toolsExecuted[toolsExecuted.length - 1] || null,
    toolsExecuted,
    proposedAction,
    uiAction,
    pendingDraft,
  };
};

// ── 4. GEMINI GENERATE CONTENT CALL ──────────────────────────────────────────
const callGemini = async ({ messages, numPredict = 40, temperature = 0.2, timeoutMs = 30000, modelOverride = null }) => {
  const model = modelOverride || getGeminiModel();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured on the backend.");
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  // Clean and sanitize messages: ensure strictly { role, content } and valid roles
  const cleanMessages = messages.filter((m) => m.role !== "system").map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    content: String(m.content || "").trim(),
  })).filter((m) => m.content.length > 0);
  const systemInstruction = messages.filter((m) => m.role === "system")
    .map((m) => String(m.content || "").trim()).filter(Boolean).join("\n\n");
  const contents = cleanMessages.map((m) => ({ role: m.role, parts: [{ text: m.content }] }));
  const alternatingContents = [];
  for (const turn of contents) {
    const previous = alternatingContents[alternatingContents.length - 1];
    if (previous?.role === turn.role) previous.parts.push(...turn.parts);
    else alternatingContents.push(turn);
  }

  if (isLiveModel(model)) {
    const liveRes = await runGeminiLiveSession({
      model,
      apiKey,
      systemInstruction,
      contents: alternatingContents,
      tools: null,
      timeoutMs: Math.max(timeoutMs, 20000),
    });
    if (!liveRes.reply) throw new Error("Gemini Live returned an empty response.");
    return liveRes.reply;
  }

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
        contents: alternatingContents,
        generationConfig: {
          temperature,
          maxOutputTokens: numPredict,
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Gemini HTTP ${res.status}: ${err}`);
    }

    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((part) => part.text || "").join("").trim();
    if (!text) throw new Error("Gemini returned an empty response.");
    return text;
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === "AbortError") {
      throw new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  }
};

const formatGroundedReply = (toolName, result, isTamil) => {
  if (!result || result.error) return isTamil ? "தகவலைப் பெற முடியவில்லை. மீண்டும் முயற்சிக்கவும்." : result?.error || "I couldn't retrieve that information. Please try again.";
  if (!isTamil) {
    if (["list_all_products", "search_products"].includes(toolName) && result.products?.length) {
      return `Products (${result.products.length}): ${result.products.map((product) => `${product.name} — ${product.price}, ${product.stockAvailable ?? product.stock} in stock${product.stockValue ? ` (Value: ${product.stockValue})` : ""}`).join("; ")}.${result.totalInventoryValue ? ` Total Inventory Value: ${result.totalInventoryValue}.` : ""}`;
    }
    if (toolName === "get_inventory_valuation" && result.message) {
      return result.message;
    }
    if (toolName === "search_customers" && result.customers?.length) {
      const people = result.customers.map((customer) => `${customer.name}, phone ${customer.phone}, due ${customer.totalDue}`).join("; ");
      return result.exactNameMatch
        ? `Customer ${result.customers[0].name}: phone ${result.customers[0].phone}, due ${result.customers[0].totalDue}.`
        : `No exact customer name matched "${result.query}". Possible matches: ${people}.`;
    }
    if (toolName === "list_all_customers" && result.customers?.length) {
      return `Customers (${result.customers.length}): ${result.customers.map((customer) => `${customer.name}, phone ${customer.phone}, due ${customer.totalDue}`).join("; ")}.`;
    }
    if (toolName === "get_customer_history" && result.history) {
      const transactions = result.history.map((transaction) => `${transaction.date}: billed ₹${transaction.billed}, paid ₹${transaction.paid}, due ₹${transaction.dueRemaining} (${transaction.status})`).join("; ");
      return `${result.customerName}: ${result.totalTransactions} recent transactions${transactions ? ` — ${transactions}` : ""}. Current balance ${result.currentBalance}.`;
    }
    if (toolName === "list_recent_payments" && result.payments) {
      return result.payments.length
        ? `Recent payments: ${result.payments.map((payment) => `${payment.customer}: bill ${payment.bill}, paid ${payment.paid}, ${payment.date}`).join("; ")}.`
        : "No payment records found.";
    }
    if (toolName === "list_pending_payments" && result.pending) {
      return result.pending.length
        ? `Pending payments: ${result.pending.map((payment) => `${payment.customer}: ${payment.due} due`).join("; ")}.`
        : "There are no pending payments.";
    }
    if (toolName === "get_top_selling_products" && result.products) {
      return result.products.length
        ? `Top products by units sold: ${result.products.map((product) => `${product.name} (${product.unitsSold} units)`).join("; ")}.`
        : result.message;
    }
    if (result.message) return result.message;
    if (toolName === "search_customers" && result.customers) return result.customers.length
      ? result.customers.map((customer) => `${customer.name}, phone ${customer.phone}, due ${customer.totalDue}`).join("; ")
      : "No matching customers were found.";
    if (toolName === "get_customer_history") return `${result.customerName || "Customer"}: ${result.totalTransactions || 0} transactions. Current balance ${result.currentBalance || "₹0"}.`;
    if (toolName === "list_recent_payments") return result.payments?.length
      ? result.payments.slice(0, 5).map((payment) => `${payment.customer} paid ${payment.paid} on ${payment.date}`).join("; ")
      : "No payment records found.";
    if (toolName === "list_pending_payments") return result.pending?.length
      ? result.pending.slice(0, 8).map((payment) => `${payment.customer}: ${payment.due} due`).join("; ")
      : "There are no pending payments.";
    if (toolName === "list_recent_purchases") return result.message || "No purchase records found.";
    return "I retrieved the records from your logbook.";
  }

  const customers = result.customers || [];
  const products = result.products || [];
  switch (toolName) {
    case "get_customer_balance":
      return result.found
        ? `${result.customerName} அவர்களின் தற்போதைய பாக்கி ${result.formattedDue || `₹${Number(result.totalDue || 0).toLocaleString("en-IN")}`}.`
        : result.message || "அந்த வாடிக்கையாளர் பதிவில் கிடைக்கவில்லை.";
    case "search_customers":
      return customers.length
        ? result.exactNameMatch
          ? `வாடிக்கையாளர் ${customers[0].name}: தொலைபேசி ${customers[0].phone}, பாக்கி ${customers[0].totalDue}.`
          : `"${result.query}" என்ற பெயருக்கு exact match இல்லை. இருக்கக்கூடிய matches: ${customers.slice(0, 5).map((customer) => `${customer.name}, தொலைபேசி ${customer.phone}`).join("; ")}.`
        : "அந்த வாடிக்கையாளர் பதிவில் கிடைக்கவில்லை.";
    case "list_all_customers":
      return customers.length
        ? `வாடிக்கையாளர் பட்டியல்: ${customers.slice(0, 8).map((customer) => `${customer.name}, பாக்கி ${customer.totalDue}`).join("; ")}.`
        : "வாடிக்கையாளர் பதிவுகள் இல்லை.";
    case "get_customer_history":
      return `${result.customerName || "வாடிக்கையாளர்"} அவர்களுக்கு ${result.totalTransactions || 0} பரிவர்த்தனைகள் உள்ளன. தற்போதைய பாக்கி ${result.currentBalance || "₹0"}.`;
    case "check_product_stock":
      return result.found
        ? `${result.productName} இருப்பு ${result.stockAvailable} அலகுகள். விலை ${result.price}.`
        : result.message || "அந்தப் பொருள் பட்டியலில் கிடைக்கவில்லை.";
    case "list_all_products":
    case "search_products":
      return products.length
        ? `பொருட்கள்: ${products.map((product) => `${product.name}, இருப்பு ${product.stockAvailable ?? product.stock}`).join("; ")}.`
        : result.message || "பொருட்கள் எதுவும் கிடைக்கவில்லை.";
    case "list_low_stock_products":
      return products.length
        ? `குறைந்த இருப்புள்ள பொருட்கள்: ${products.slice(0, 8).map((product) => `${product.name}, ${product.stock} அலகுகள்`).join("; ")}.`
        : "குறைந்த இருப்புள்ள பொருட்கள் இல்லை.";
    case "get_daily_summary":
      return `இன்றைய விற்பனை ${result.totalSalesBilled || "₹0"}; வசூல் ${result.totalCashCollected || "₹0"}; புதிய பாக்கி ${result.totalNewDue || "₹0"}.`;
    case "get_monthly_summary":
      return `${result.month || "இந்த மாத"} விற்பனை ${result.totalSales || "₹0"}; வசூல் ${result.totalCollected || "₹0"}.`;
    case "get_total_collected":
      return `மொத்தமாக வசூலித்தது ₹${Number(result.totalCollected || 0).toLocaleString("en-IN")}.`;
    case "get_top_selling_products":
      return products.length
        ? `அதிகம் விற்ற பொருட்கள்: ${products.map((product) => `${product.name}, ${product.unitsSold} அலகுகள்`).join("; ")}.`
        : "விற்பனை பதிவுகள் இன்னும் இல்லை.";
    case "list_pending_payments":
      return result.pending?.length
        ? `நிலுவை உள்ளவர்கள்: ${result.pending.slice(0, 8).map((payment) => `${payment.customer}, ${payment.due}`).join("; ")}.`
        : "நிலுவை கட்டணங்கள் இல்லை.";
    case "list_recent_payments":
      return result.payments?.length
        ? `சமீபத்திய வசூல்கள்: ${result.payments.slice(0, 5).map((payment) => `${payment.customer}, ${payment.paid}`).join("; ")}.`
        : "கட்டண பதிவுகள் இல்லை.";
    case "list_recent_purchases":
      return result.message || "கொள்முதல் பதிவுகள் இல்லை.";
    default:
      return result.message || "உங்கள் லாக்புக் பதிவுகளைப் பெற்றுள்ளேன்.";
  }
};

const COMPLEX_OR_NAVIGATION_RE =
  /\b(open|navigate|go to|jump to|page|and also|and then|and open|and check|and show|and record|and add|and update|why|how to|how can|how should|recommend|advice|suggest|compare|explain|tips?|strategy|help me|below|under|above|less than|more than|cheaper|highest price|inventory values?|stock values?|calculate|it|its|this|that)\b|திற|பக்க(?:ம்|த்திற்கு)|மற்றும்|ஏன்|எப்படி/i;

const NON_DEFAULT_PERIOD_RE =
  /\b(yesterday|last week|last month|previous month|january|february|march|april|may|june|july|august|september|october|november|december|20\d{2})\b|\d{4}-\d{2}-\d{2}/i;

const shouldUseDeterministicFastPath = (userMsg, detected) => {
  if (!detected?.toolName) return false;
  const text = String(userMsg || "").trim();
  if (COMPLEX_OR_NAVIGATION_RE.test(text)) return false;

  if (
    ["get_daily_summary", "get_monthly_summary"].includes(detected.toolName) &&
    NON_DEFAULT_PERIOD_RE.test(text)
  ) {
    return false;
  }

  if (
    detected.toolName === "search_products" &&
    /\b(?:find\s+(?:out|me|the\s+(?:best|top)|which|who|why|how))\b/i.test(text)
  ) {
    return false;
  }

  if (
    detected.toolName === "propose_payment" &&
    (!detected.toolArgs?.paidAmount ||
      /^(?:who|which|what|all|customers?|anyone|did|have)\b/i.test(String(detected.toolArgs?.customerName || "").trim()) ||
      /\b(?:who paid|anyone paid|customers paid|have .+ paid)\b/i.test(text))
  ) {
    return false;
  }

  if (
    detected.toolName === "check_product_stock" &&
    (!detected.toolArgs?.productName || /\b(?:customer|payment|balance|due)\b/i.test(detected.toolArgs.productName))
  ) {
    return false;
  }

  if (
    detected.toolName === "list_recent_purchases" &&
    (/\b(who|what did|which customer)\b/i.test(text) || /^\s*(?:i|we)\s+(?:bought|purchased)\b/i.test(text))
  ) {
    return false;
  }

  if (
    ["propose_update_stock", "propose_update_product"].includes(detected.toolName) &&
    (!detected.toolArgs?.productName ||
      /^(?:it|its|this|that)$/i.test(String(detected.toolArgs?.productName || "").trim()))
  ) {
    return false;
  }

  if (detected.toolName === "propose_add_customer" && !detected.toolArgs?.customerName) {
    return false;
  }

  return true;
};

const executeDeterministicRoute = async ({ detected, adminId, isTa }) => {
  const { toolName, toolArgs } = detected;
  console.log(`[Gemini Business Tool] Executing: ${toolName}`, toolArgs);

  let toolResult;
  try {
    toolResult = await executeTool(toolName, toolArgs, adminId);
  } catch (toolErr) {
    toolResult = { error: toolErr.message };
  }

  if (toolName.startsWith("propose_")) {
    if (!toolResult.valid) {
      let clarification = toolResult.message;
      if (isTa && toolName === "propose_sale" && toolResult.needsClarification) {
        const draft = toolResult.pendingDraft || {};
        if (draft.customerChoices) clarification = `இந்த வாடிக்கையாளர்களில் யாரைக் குறிப்பிடுகிறீர்கள்: ${draft.customerChoices.join(", ")}?`;
        else if (draft.customerNotFound) clarification = `${draft.customerName || "இந்த வாடிக்கையாளர்"} பதிவில் இல்லை. பதிவுசெய்த வாடிக்கையாளர் பெயரைச் சொல்லுங்கள்.`;
        else if (draft.productChoices) clarification = `இந்தப் பொருட்களில் எதைச் சொல்கிறீர்கள்: ${draft.productChoices.join(", ")}?`;
        else if (draft.productNotFound) clarification = `${draft.productName || "இந்தப் பொருள்"} பட்டியலில் இல்லை. சரியான பொருள் பெயரைச் சொல்லுங்கள்.`;
        else if (!draft.productName && !draft.quantity) clarification = "எந்தப் பொருள், எத்தனை அலகுகள் என்று சொல்லுங்கள்.";
        else if (!draft.productName) clarification = "எந்தப் பொருளை விற்றீர்கள்? பட்டியலில் உள்ள சரியான பெயரைச் சொல்லுங்கள்.";
        else if (!draft.quantity) clarification = `எத்தனை ${draft.productName} அலகுகள் விற்றீர்கள்?`;
      }
      if (isTa && toolName === "propose_add_customer" && toolResult.pendingDraft?.nextField) {
        const fieldQuestions = {
          customerName: "வாடிக்கையாளர் பெயர் என்ன?",
          shopName: `${toolResult.pendingDraft.customerName || "வாடிக்கையாளர்"}-ன் கடை பெயர் என்ன?`,
          phoneNumber: "தொடர்பு தொலைபேசி எண் என்ன?",
          address: "முகவரி என்ன?",
        };
        clarification = `${fieldQuestions[toolResult.pendingDraft.nextField]} எதுவும் சேமிக்கப்படவில்லை.`;
      }
      if (isTa && toolName === "propose_add_product") {
        if (toolResult.pendingDraft?.nextField) {
          clarification = toolResult.pendingDraft.nextField === "price"
            ? `${toolResult.pendingDraft.productName} விற்பனை விலை என்ன? எதுவும் சேமிக்கப்படவில்லை.`
            : "பொருளின் பெயர் மற்றும் விலை என்ன? எதுவும் சேமிக்கப்படவில்லை.";
        } else if (toolResult.duplicate && toolResult.existingProduct) {
          const ex = toolResult.existingProduct;
          clarification = `${ex.productName} ஏற்கனவே பட்டியலில் உள்ளது (விலை: ₹${ex.price}, இருப்பு: ${ex.stockAvailable}). எதுவும் சேமிக்கப்படவில்லை.`;
        } else if (/Invalid price/i.test(toolResult.message || "")) {
          clarification = "தவறான விலை: பொருளின் விலை ₹0-க்கு மேல் இருக்க வேண்டும் (எதிர்மறை எண் இருக்கக் கூடாது). எதுவும் சேமிக்கப்படவில்லை.";
        } else if (/Invalid stock/i.test(toolResult.message || "")) {
          clarification = "தவறான இருப்பு: ஆரம்ப இருப்பு எதிர்மறையாக இருக்கக் கூடாது. எதுவும் சேமிக்கப்படவில்லை.";
        }
      }
      if (isTa && ["propose_update_product", "propose_update_stock", "propose_delete_product"].includes(toolName)) {
        const msg = String(toolResult.message || "");
        if (/does not exist|was not found/i.test(msg)) {
          clarification = `"${toolArgs.productName || "இந்தப் பொருள்"}" உங்கள் சரக்குப் பட்டியலில் இல்லை. எதுவும் மாற்றப்படவில்லை.`;
        } else if (/Invalid price/i.test(msg)) {
          clarification = "தவறான விலை: பொருளின் விலை ₹0-க்கு மேல் இருக்க வேண்டும். எதுவும் மாற்றப்படவில்லை.";
        } else if (/below zero|cannot be negative/i.test(msg)) {
          clarification = "இருப்பை பூஜ்ஜியத்திற்கு கீழ் குறைக்க முடியாது. தற்போதைய இருப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.";
        }
      }
      return {
        reply: clarification || (isTa ? "செயலை தயாரிக்க முடியவில்லை. விபரங்களை சரிபார்க்கவும்." : "Could not prepare action. Please verify details."),
        toolExecuted: { name: toolName, args: toolArgs, result: toolResult },
        proposedAction: null,
        pendingDraft: toolResult.pendingDraft || null,
      };
    }

    return {
      reply: isTa
        ? "விவரங்களைச் சரிபார்த்து, சேமிக்க உறுதிசெய்யவும்."
        : "Please review the details and confirm to save.",
      toolExecuted: { name: toolName, args: toolArgs, result: toolResult },
      proposedAction: toolResult,
      pendingDraft: null,
    };
  }

  const naturalReply = formatGroundedReply(toolName, toolResult, isTa);

  return {
    reply: naturalReply || toolResult.message || "I retrieved the records from your logbook.",
    toolExecuted: { name: toolName, args: toolArgs, result: toolResult },
    proposedAction: null,
    pendingDraft: null,
  };
};

// ── 5. MAIN CONVERSATIONAL CHAT HANDLER ──────────────────────────────────────
const chatWithGemini = async ({
  messages = [],
  memories = [],
  adminId,
  language = "en-IN",
  pendingDraft = null,
  preferFastText = false,
  model = null,
}) => {
  const lastUserMsg =
    [...messages].reverse().find((m) => m.role === "user")?.content?.trim() || "";
  const isTa = language.startsWith("ta") || /[\u0B80-\u0BFF]/.test(lastUserMsg);

  if (pendingDraft && /^(?:cancel|cancel it|stop|ரத்து|வேண்டாம்)$/i.test(lastUserMsg.trim())) {
    return {
      reply: isTa ? "சரி, இந்த வரைவு ரத்து செய்யப்பட்டது. எதுவும் சேமிக்கப்படவில்லை." : "Okay, I cancelled that draft. Nothing was saved.",
      toolExecuted: null,
      proposedAction: null,
      pendingDraft: null,
    };
  }

  // Fast-path greetings & mic checks (gives immediate natural response in < 50ms)
  const isGreeting =
    /^(hello|hi|hey|hai|can you hear|can you hear me|are you there|test|testing|வணக்கம்|ஹலோ|கேக்குதா|ஹாய்|ஹே)[\s?!.,]*$/i.test(lastUserMsg) &&
    !/(stock|product|customer|payment|due|balance|sale|purchase|report|சரக்கு|பொருள்|வாடிக்கையாளர்|பாக்கி|விற்பனை|கொள்முதல்)/i.test(lastUserMsg);

  if (isGreeting) {
    const greetingReply = isTa
      ? "வணக்கம்! உங்கள் குரல் தெளிவாக கேட்கிறது. சரக்கு இருப்பு, வாடிக்கையாளர் பாக்கி அல்லது இன்றைய விற்பனை பற்றி எதை வேண்டுமானாலும் என்னிடம் கேளுங்கள்."
      : "Hello! I can hear you clearly. How is your business today? Ask me about stock, customer balances, or today's sales.";
    return {
      reply: greetingReply,
      toolExecuted: null,
      proposedAction: null,
      pendingDraft: null,
    };
  }

  const systemInstruction = buildSystemInstruction(memories, language);

  // 1. If a multi-turn clarification draft is already in progress, resolve slots deterministically first.
  const draftCommand = pendingDraft ? parseVoiceCommand(lastUserMsg, pendingDraft) : null;
  if (draftCommand && draftCommand.toolName) {
    return await executeDeterministicRoute({ detected: draftCommand, adminId, isTa });
  }

  // 2. Fast-path clear single-intent database queries and structured proposals
  // before spending 2 Gemini API round trips.
  const fastRoute = parseVoiceCommand(lastUserMsg, pendingDraft) || detectToolCall(lastUserMsg, messages);
  if (shouldUseDeterministicFastPath(lastUserMsg, fastRoute)) {
    return await executeDeterministicRoute({ detected: fastRoute, adminId, isTa });
  }

  // 3. Primary Agentic AI Loop (Gemini Native Function Calling with multi-step tool chaining)
  // Dual-model split: when typed text chat requests fast text without Live audio,
  // prefer the fast REST model if the configured primary model is a Live WebSocket model.
  const activeModel = model ? resolveModelSelection(model) : getGeminiModel();
  const fastTextModel = process.env.GEMINI_TEXT_MODEL || "gemini-3.5-flash-lite";
  const agentModelOverride = preferFastText && isLiveModel(activeModel) ? fastTextModel : activeModel;

  let liveLoopFailed = false;
  if (process.env.GEMINI_API_KEY) {
    try {
      const agentResult = await runGeminiAgentLoop({
        messages,
        memories,
        adminId,
        language,
        modelOverride: agentModelOverride,
      });

      if (agentResult.usedTools) {
        return {
          reply:
            agentResult.reply ||
            (agentResult.proposedAction?.valid
              ? (isTa ? "விவரங்களைச் சரிபார்த்து, சேமிக்க உறுதிசெய்யவும்." : "Please review the details and confirm to save.")
              : "Done."),
          audio: agentResult.audio || null,
          toolExecuted: agentResult.toolExecuted,
          toolsExecuted: agentResult.toolsExecuted,
          proposedAction: agentResult.proposedAction,
          uiAction: agentResult.uiAction,
          pendingDraft: agentResult.pendingDraft,
        };
      }

      // Return Gemini's reply whenever it responded directly (e.g. conversational or open-ended queries).
      if (agentResult.reply || !shouldUseDeterministicFastPath(lastUserMsg, fastRoute)) {
        return {
          reply:
            agentResult.reply ||
            (isTa
              ? "இப்போது AI பதிலைப் பெற முடியவில்லை. எதுவும் சேமிக்கப்படவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்."
              : "I couldn't get an AI response just now. No changes were made. Please try again."),
          audio: agentResult.audio || null,
          toolExecuted: null,
          proposedAction: null,
          uiAction: null,
          pendingDraft: null,
        };
      }
    } catch (agentErr) {
      liveLoopFailed = isLiveModel(agentModelOverride || activeModel);
      console.warn("[Gemini Agent Fallback]:", agentErr.message);
    }
  }

  // 4. Offline / Deterministic Tool Fallback (if Gemini is unreachable or key is not set)
  if (shouldUseDeterministicFastPath(lastUserMsg, fastRoute)) {
    return await executeDeterministicRoute({ detected: fastRoute, adminId, isTa });
  }

  // CASE B: GENERAL NATURAL CONVERSATION / FOLLOW-UP QUESTIONS
  // If a Live WebSocket session already timed out or failed, fall back to fast REST
  // instead of waiting for a second 25s Live WebSocket timeout.
  console.log("[Gemini AI] Conversational message — generating natural dialogue.");
  let conversationalReply = "";
  try {
    const chatMessages = [
      { role: "system", content: systemInstruction },
      ...messages.slice(-4).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content || "",
      })),
    ];

    conversationalReply = await callGemini({
      messages: chatMessages,
      numPredict: isTa ? 280 : 220,
      temperature: 0.2,
      timeoutMs: (liveLoopFailed || agentModelOverride) ? 8000 : 12000,
      modelOverride: agentModelOverride || (liveLoopFailed ? fastTextModel : null),
    });
  } catch (err) {
    console.warn("[Gemini Chat Warning]:", err.message);
  }

  return {
    reply:
      conversationalReply ||
      (isTa
        ? "இப்போது AI பதிலைப் பெற முடியவில்லை. எதுவும் சேமிக்கப்படவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்."
        : "I couldn't get an AI response just now. No changes were made. Please try again."),
    toolExecuted: null,
    proposedAction: null,
    pendingDraft: null,
  };
};

const extractPurchaseBillFromImage = async ({ imageBase64, mimeType = "image/jpeg" }) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the backend.");
  }

  const cleanBase64 = String(imageBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
  if (!cleanBase64) {
    throw new Error("Bill image data is required.");
  }

  const prompt = [
    "Extract supplier purchase bill details from this invoice image and return ONLY valid JSON.",
    "Schema:",
    "{",
    '  "companyName": "string",',
    '  "purchaseDate": "YYYY-MM-DD or empty string",',
    '  "paidAmount": number,',
    '  "items": [{ "productName": "string", "quantity": number, "price": number }]',
    "}",
    "Rules: quantity must be positive, price is unit price per item. No markdown fences.",
  ].join("\n");

  const modelsToTry = [
    process.env.GEMINI_TEXT_MODEL || "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
  ];
  let lastErr;
  for (const model of modelsToTry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{
              role: "user",
              parts: [
                { text: prompt },
                { inlineData: { mimeType: mimeType || "image/jpeg", data: cleanBase64 } },
              ],
            }],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (!res.ok) {
        const errBody = await res.text();
        lastErr = new Error(`Gemini Vision HTTP ${res.status}: ${errBody}`);
        continue;
      }
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      const jsonText = rawText.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(jsonText);
      const items = Array.isArray(parsed.items)
        ? parsed.items
            .map((it) => ({
              productName: String(it?.productName || "").trim(),
              quantity: Math.max(1, Number(it?.quantity) || 1),
              price: Math.max(0, Number(it?.price) || 0),
            }))
            .filter((it) => it.productName)
        : [];
      return {
        companyName: String(parsed.companyName || "").trim(),
        purchaseDate: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.purchaseDate || "").trim())
          ? String(parsed.purchaseDate).trim()
          : "",
        paidAmount: Math.max(0, Number(parsed.paidAmount) || 0),
        items,
      };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
  }
  throw lastErr || new Error("Could not extract bill details from image.");
};

module.exports = {
  checkGeminiHealth,
  chatWithGemini,
  callGemini,
  runGeminiAgentLoop,
  synthesizeSpeechWithGemini,
  extractPurchaseBillFromImage,
  resetTtsState,
  buildSystemInstruction,
  getGeminiModel,
  isLiveModel,
  GEMINI_MODEL_OPTIONS,
  resolveModelSelection,
  buildLiveGenerationConfig,
  detectToolCall,
};
