const {
  callGemini,
  checkGeminiHealth,
  chatWithGemini,
  detectToolCall,
  runGeminiAgentLoop,
  synthesizeSpeechWithGemini,
  resetTtsState,
  buildLiveGenerationConfig,
  resolveModelSelection,
} = require("../../services/geminiService");
const { parseSaleText, parseVoiceCommand, isNewBusinessCommand } = require("../../services/voiceCommandParser");
const Product = require("../../models/Product");
const Customer = require("../../models/Customer");
const Payment = require("../../models/Payment");

describe("Gemini provider and voice sale parsing", () => {
  const oldKey = process.env.GEMINI_API_KEY;
  const oldModel = process.env.GEMINI_MODEL;
  const originalFetch = global.fetch;

  afterEach(() => {
    resetTtsState();
    global.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
    if (oldModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = oldModel;
  });

  it("uses the server key in the Gemini header and maps conversation/system instructions", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    process.env.GEMINI_MODEL = "gemini-test-model";
    let captured;
    global.fetch = async (url, options) => {
      captured = { url, options };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "Grounded answer." }] } }] }) };
    };

    const answer = await callGemini({
      messages: [
        { role: "system", content: "Only use the database." },
        { role: "user", content: "Show my balance." },
        { role: "assistant", content: "Which customer?" },
        { role: "user", content: "Abdul." },
      ],
    });

    expect(answer).toBe("Grounded answer.");
    expect(captured.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent");
    expect(captured.options.headers["x-goog-api-key"]).toBe("unit-test-key");
    const body = JSON.parse(captured.options.body);
    expect(JSON.stringify(body)).not.toContain("unit-test-key");
    expect(body.systemInstruction.parts[0].text).toBe("Only use the database.");
    expect(body.contents.map((turn) => turn.role)).toEqual(["user", "model", "user"]);
  });

  it("reports missing backend key without making a network call", async () => {
    delete process.env.GEMINI_API_KEY;
    global.fetch = jest.fn();
    const status = await checkGeminiHealth();
    expect(status.status).toBe("not_configured");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("parses the Abdul sale and asks for missing product and quantity details", () => {
    const parsed = parseSaleText("Abdul bought a product for 500 rupees and paid 250 rupees");
    expect(parsed).toMatchObject({ customerName: "Abdul", productName: null, quantity: null, totalBill: 500, paidAmount: 250 });
    const continued = parseVoiceCommand("Blue Bag, 2 pieces", {
      type: "sale", customerName: "Abdul", productName: null, quantity: null, totalBill: 500, paidAmount: 250,
    });
    expect(continued.toolArgs).toMatchObject({ productName: "Blue Bag", quantity: 2, totalBill: 500, paidAmount: 250 });
  });

  it("routes new business requests instead of consuming them as answers to a stale sale draft", () => {
    const staleDraft = {
      type: "sale",
      customerName: "Abdul01",
      customerNotFound: true,
      productName: null,
      quantity: null,
      totalBill: 200,
      paidAmount: 100,
    };

    const addCustomer = "Add a new customer named Abdul01";
    expect(isNewBusinessCommand(addCustomer)).toBe(true);
    expect(parseVoiceCommand(addCustomer, staleDraft)).toBeNull();
    expect(detectToolCall(addCustomer).toolName).toBe("propose_add_customer");

    const stockQuery = "How many Rice Bags are available?";
    expect(parseVoiceCommand(stockQuery, staleDraft)).toBeNull();
    expect(detectToolCall(stockQuery)).toMatchObject({
      toolName: "check_product_stock",
      toolArgs: { productName: "Rice Bags" },
    });
  });

  it("strips surrounding straight and smart quotes from sale commands", () => {
    expect(parseSaleText("“Abdul bought a Rice Bag for 500 rupees and paid 250 rupees.”"))
      .toMatchObject({ customerName: "Abdul", productName: "Rice Bag", totalBill: 500, paidAmount: 250 });
    expect(parseSaleText("Abdulla A bought 1 Rice Bag for 500 rupees and paid 250 rupees"))
      .toMatchObject({ customerName: "Abdulla A", productName: "Rice Bag", quantity: 1, totalBill: 500, paidAmount: 250 });
    expect(parseVoiceCommand("Abdulla A bought 1 Rice Bag for 500 rupees and paid 250 rupees", {
      type: "sale", customerName: "Abdul01", productNotFound: true, productName: null,
    })).toMatchObject({ toolName: "propose_sale", toolArgs: { customerName: "Abdulla A", productName: "Rice Bag", quantity: 1 } });
  });

  it("keeps greetings responsive without requiring API credentials", async () => {
    delete process.env.GEMINI_API_KEY;
    const response = await chatWithGemini({ messages: [{ role: "user", content: "Hello" }], language: "en-IN" });
    expect(response.reply).toMatch(/hello/i);
    expect(response.proposedAction).toBeNull();
  });

  it("routes all Tamil quick queries to their matching database tools", () => {
    expect(detectToolCall("சரக்கு இருப்பு நிலவரம் என்ன?")).toMatchObject({ toolName: "list_all_products" });
    expect(detectToolCall("எந்த பொருட்களின் இருப்பு குறைவாக உள்ளது?")).toMatchObject({ toolName: "list_low_stock_products" });
    expect(detectToolCall("யாருக்கெல்லாம் பாக்கி அதிகம் உள்ளது?")).toMatchObject({ toolName: "list_top_debtors" });
    expect(detectToolCall("இன்றைய மொத்த விற்பனை எவ்வளவு?")).toMatchObject({ toolName: "get_daily_summary" });
    expect(detectToolCall("சமீபத்திய கொள்முதல் பட்டியலைக் காட்டு")).toMatchObject({ toolName: "list_recent_purchases" });
  });

  it("extracts numeric payment amounts even without currency prefix", () => {
    expect(detectToolCall("Ravi paid 500")).toMatchObject({
      toolName: "propose_payment",
      toolArgs: { customerName: "Ravi", paidAmount: 500 },
    });
  });

  it("requests enough output tokens for complete conversational replies", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    let capturedBody;
    global.fetch = async (url, options) => {
      capturedBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "Complete advice." }] } }] }) };
    };
    const res = await chatWithGemini({
      messages: [{ role: "user", content: "Give me a business tip" }],
      language: "en-IN",
    });
    expect(res.reply).toBe("Complete advice.");
    expect(capturedBody.generationConfig.maxOutputTokens).toBeGreaterThanOrEqual(200);
  });

  it("executes multi-step Gemini native function calling and UI navigation", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    const prodSpy = jest.spyOn(Product, "findOne").mockReturnValue({
      lean: async () => ({ _id: "prod-1", productName: "Blue Bag", productType: "Bag", size: "M", price: 250, stockAvailable: 14 }),
    });
    const calls = [];
    global.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      calls.push(body);
      if (calls.length === 1) {
        expect(body.tools[0].functionDeclarations.length).toBeGreaterThan(10);
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                role: "model",
                parts: [
                  { functionCall: { id: "c1", name: "check_product_stock", args: { productName: "Blue Bag" } } },
                  { functionCall: { id: "c2", name: "navigate_to_page", args: { page: "products", search: "Blue Bag" } } },
                ],
              },
            }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              role: "model",
              parts: [{ text: "Blue Bag has 14 units in stock at ₹250. Opening the Products page for you." }],
            },
          }],
        }),
      };
    };

    try {
      const res = await chatWithGemini({
        messages: [{ role: "user", content: "Check Blue Bag stock and open products page" }],
        adminId: "507f1f77bcf86cd799439011",
        language: "en-IN",
      });

      expect(calls).toHaveLength(2);
      expect(res.toolsExecuted.map((t) => t.name)).toEqual(["check_product_stock", "navigate_to_page"]);
      expect(res.uiAction).toEqual({ type: "NAVIGATE", page: "products", path: "/products", search: "Blue Bag" });
      expect(res.reply).toContain("14 units");
    } finally {
      prodSpy.mockRestore();
    }
  });

  it("synthesizes Tamil speech via Gemini TTS and wraps PCM into WAV when needed", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    global.fetch = async (url, options) => {
      expect(url).toContain(":generateContent");
      const body = JSON.parse(options.body);
      expect(body.generationConfig.responseModalities).toEqual(["AUDIO"]);
      expect(body.contents[0].parts[0].text).toContain("ரூபாய் 500");
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.from([1, 2, 3, 4]).toString("base64") } }],
            },
          }],
        }),
      };
    };

    const audio = await synthesizeSpeechWithGemini({ text: "**வணக்கம்** ₹500", language: "ta-IN" });
    expect(audio.mimeType).toBe("audio/wav");
    const buf = Buffer.from(audio.audioBase64, "base64");
    expect(buf.slice(0, 4).toString("ascii")).toBe("RIFF");
    expect(buf.slice(8, 12).toString("ascii")).toBe("WAVE");
  });

  it("places 429 rate-limited TTS models on cooldown and skips repeated network calls", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    let fetchCount = 0;
    global.fetch = async () => {
      fetchCount += 1;
      return {
        ok: false,
        status: 429,
        text: async () => JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", retryDelay: "120s" } }),
      };
    };

    await expect(synthesizeSpeechWithGemini({ text: "வணக்கம்", language: "ta-IN" })).rejects.toMatchObject({
      statusCode: 429,
    });
    const firstAttemptCount = fetchCount;
    expect(firstAttemptCount).toBeGreaterThanOrEqual(2);

    await expect(synthesizeSpeechWithGemini({ text: "நன்றி", language: "ta-IN" })).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(fetchCount).toBe(firstAttemptCount);
  });

  it("fast-paths single-intent database queries without waiting on Gemini round trips", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    global.fetch = jest.fn();

    const custSpy = jest.spyOn(Customer, "find").mockReturnValue({
      limit() { return this; },
      lean: async () => [{ _id: "cust-1", customerName: "Ramesh", shopName: "Ramesh Plastics", phoneNumber: "9876543210", totalDue: 1200 }],
    });
    const paySpy = jest.spyOn(Payment, "find").mockReturnValue({
      sort() { return this; },
      limit() { return this; },
      lean: async () => [],
    });

    try {
      const res = await chatWithGemini({
        messages: [{ role: "user", content: "Check balance for Ramesh" }],
        adminId: "507f1f77bcf86cd799439011",
        language: "en-IN",
      });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(res.toolExecuted.name).toBe("get_customer_balance");
      expect(res.reply).toContain("1,200");
    } finally {
      custSpy.mockRestore();
      paySpy.mockRestore();
    }
  });

  it("still delegates historical or analytical queries to Gemini instead of fast-pathing", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: { role: "model", parts: [{ text: "Yesterday had ₹0 sales." }] },
        }],
      }),
    }));

    const res = await chatWithGemini({
      messages: [{ role: "user", content: "Show sales report for yesterday" }],
      adminId: "507f1f77bcf86cd799439011",
      language: "en-IN",
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(res.reply).toContain("Yesterday");
  });

  it("returns immediately from runGeminiAgentLoop once a valid write proposal is staged", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    const custSpy = jest.spyOn(Customer, "find").mockReturnValue({
      limit() { return this; },
      lean: async () => [{ _id: "cust-1", customerName: "Ravi", shopName: "Ravi Mart", totalDue: 800 }],
    });
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            role: "model",
            parts: [{ functionCall: { id: "p1", name: "propose_payment", args: { customerName: "Ravi", paidAmount: 500 } } }],
          },
        }],
      }),
    }));
    global.fetch = fetchMock;

    try {
      const res = await runGeminiAgentLoop({
        messages: [{ role: "user", content: "Record 500 from Ravi" }],
        adminId: "507f1f77bcf86cd799439011",
        language: "en-IN",
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(res.proposedAction?.valid).toBe(true);
      expect(res.proposedAction?.actionType).toBe("ADD_PAYMENT");
    } finally {
      custSpy.mockRestore();
    }
  });

  it("does not hijack open-ended questions like 'Who paid today?' or 'Find out...' with fast-path routes", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: { role: "model", parts: [{ text: "Handled by Gemini." }] },
        }],
      }),
    }));

    const res1 = await chatWithGemini({
      messages: [{ role: "user", content: "Who paid today?" }],
      adminId: "507f1f77bcf86cd799439011",
      language: "en-IN",
    });
    const res2 = await chatWithGemini({
      messages: [{ role: "user", content: "Find out why stock is low" }],
      adminId: "507f1f77bcf86cd799439011",
      language: "en-IN",
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(res1.reply).toBe("Handled by Gemini.");
    expect(res2.reply).toBe("Handled by Gemini.");
  });

  it("fast-paths Tamil and English relative stock and price updates without calling Gemini", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    process.env.GEMINI_MODEL = "gemini-4-live";
    global.fetch = jest.fn();

    const prodFindSpy = jest.spyOn(Product, "find").mockReturnValue({
      limit() { return this; },
      lean: async () => [{ _id: "prod-1", productName: "Sugar", price: 45, stockAvailable: 200 }],
    });

    try {
      const stockRes = await chatWithGemini({
        messages: [{ role: "user", content: "Sugar இருப்பை 20 அதிகரிக்கவும்." }],
        adminId: "507f1f77bcf86cd799439011",
        language: "ta-IN",
      });
      expect(stockRes.proposedAction).toMatchObject({
        valid: true,
        actionType: "UPDATE_PRODUCT_STOCK",
        proposal: { productName: "Sugar", currentStock: 200, newStock: 220 },
      });

      const priceRes = await chatWithGemini({
        messages: [{ role: "user", content: "Sugar விலையை ₹50 ஆக மாற்று." }],
        adminId: "507f1f77bcf86cd799439011",
        language: "ta-IN",
      });
      expect(priceRes.proposedAction).toMatchObject({
        valid: true,
        actionType: "UPDATE_PRODUCT",
        proposal: { productName: "Sugar", currentPrice: 45, price: 50 },
      });
      expect(global.fetch).not.toHaveBeenCalled();
    } finally {
      prodFindSpy.mockRestore();
    }
  });

  it("uses fast REST text model when preferFastText is true even if GEMINI_MODEL is gemini-4-live", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    process.env.GEMINI_MODEL = "gemini-4-live";
    let capturedUrl = "";
    global.fetch = jest.fn(async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { role: "model", parts: [{ text: "Fast REST answer." }] } }],
        }),
      };
    });

    const res = await chatWithGemini({
      messages: [{ role: "user", content: "Give me a business strategy tip" }],
      adminId: "507f1f77bcf86cd799439011",
      language: "en-IN",
      preferFastText: true,
    });

    expect(capturedUrl).toContain("gemini-3.5-flash-lite:generateContent");
    expect(res.reply).toBe("Fast REST answer.");
  });

  it("localizes fast-path product validation errors in Tamil", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    process.env.GEMINI_MODEL = "gemini-4-live";
    const prodFindSpy = jest.spyOn(Product, "find").mockReturnValue({
      limit() { return this; },
      lean: async () => [{ _id: "prod-1", productName: "Sugar", price: 45, stockAvailable: 200 }],
    });

    try {
      const belowZero = await chatWithGemini({
        messages: [{ role: "user", content: "Sugar இருப்பை 5000 குறைக்கவும்." }],
        adminId: "507f1f77bcf86cd799439011",
        language: "ta-IN",
      });
      expect(belowZero.proposedAction).toBeNull();
      expect(belowZero.reply).toContain("பூஜ்ஜியத்திற்கு கீழ்");

      const negPrice = await chatWithGemini({
        messages: [{ role: "user", content: "Sugar விலையை -50 ஆக மாற்று." }],
        adminId: "507f1f77bcf86cd799439011",
        language: "ta-IN",
      });
      expect(negPrice.proposedAction).toBeNull();
      expect(negPrice.reply).toContain("தவறான விலை");
    } finally {
      prodFindSpy.mockRestore();
    }
  });

  it("adapts Live WebSocket generationConfig per model and honors explicit REST model selection", async () => {
    expect(buildLiveGenerationConfig("gemini-4-live")).toMatchObject({
      responseModalities: ["AUDIO"],
      thinkingConfig: { thinkingLevel: "MINIMAL" },
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } } },
    });
    expect(buildLiveGenerationConfig("gemini-3.1-flash-live-preview")).toMatchObject({
      thinkingConfig: { thinkingLevel: "MINIMAL" },
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } } },
    });
    expect(buildLiveGenerationConfig("gemini-3.8-live").thinkingConfig).toBeUndefined();
    expect(buildLiveGenerationConfig("gemini-2.5-flash-native-audio-latest").thinkingConfig).toBeUndefined();
    expect(resolveModelSelection("models/gemini-2.5-flash")).toBe("gemini-2.5-flash");

    process.env.GEMINI_API_KEY = "unit-test-key";
    process.env.GEMINI_MODEL = "gemini-4-live";
    let capturedUrl = "";
    global.fetch = jest.fn(async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { role: "model", parts: [{ text: "Reply from 2.5 Flash." }] } }],
        }),
      };
    });

    const res = await chatWithGemini({
      messages: [{ role: "user", content: "Give me a business strategy tip" }],
      adminId: "507f1f77bcf86cd799439011",
      language: "en-IN",
      preferFastText: true,
      model: "gemini-2.5-flash",
    });
    expect(capturedUrl).toContain("gemini-2.5-flash:generateContent");
    expect(res.reply).toBe("Reply from 2.5 Flash.");
  });

  it("omits thinkingConfig and uses supported voice on Gemini TTS requests", async () => {
    process.env.GEMINI_API_KEY = "unit-test-key";
    let capturedBody;
    let capturedUrl = "";
    global.fetch = jest.fn(async (url, opts) => {
      capturedUrl = url;
      capturedBody = JSON.parse(opts.body);
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: "AAAA" } }],
            },
          }],
        }),
      };
    });

    const audio = await synthesizeSpeechWithGemini({ text: "வணக்கம்", language: "ta-IN" });
    expect(capturedUrl).toContain("gemini-3.8-flash-lite-tts:generateContent");
    expect(capturedBody.generationConfig.thinkingConfig).toBeUndefined();
    expect(capturedBody.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Aoede");
    expect(audio.mimeType).toBe("audio/wav");
  });
});
