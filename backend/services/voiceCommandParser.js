const NUMBER_WORDS = {
  one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ஒன்று: 1, ஒரு: 1, இரண்டு: 2, ரெண்டு: 2, மூன்று: 3, மூணு: 3,
  நான்கு: 4, நாலு: 4, ஐந்து: 5, அஞ்சு: 5, ஆறு: 6, ஏழு: 7,
  எட்டு: 8, ஒன்பது: 9, பத்து: 10,
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizeNumber = (value) => {
  if (value == null) return null;
  const cleaned = String(value).replace(/,/g, "").trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, cleaned)) return NUMBER_WORDS[cleaned];
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};

const captureAmount = (text, pattern) => {
  const match = text.match(pattern);
  return match ? normalizeNumber(match[1]) : null;
};

const extractQuantity = (text) => {
  const quantityMatch = text.match(/^\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten|ஒன்று|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|பத்து)\s+(?=[\p{L}])/iu)
    || text.match(/(?:quantity\s*(?:is|of)?\s*|qty\s*|x\s*)(\d+|one|two|three|four|five|six|seven|eight|nine|ten|ஒன்று|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|பத்து)\b/i)
    || text.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|ஒன்று|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|பத்து)\s*(?:units?|pieces?|pcs?|items?|bags?|rolls?|கிலோ|பீஸ்|துண்டுகள்?)\b/i)
    || text.match(/\b(\d+)\s*[x×]\s*/i);
  return quantityMatch ? normalizeNumber(quantityMatch[1] || quantityMatch[2]) : null;
};

// A new, explicit business request must take precedence over an old clarification
// draft. Without this guard, e.g. "Show stock" gets consumed as a sale product.
const isNewBusinessCommand = (text) =>
  /^(?:please\s+)?(?:add|create|register|edit|update|delete|remove|show|list|find|search|check|how\b|what\b|who\b|where\b|when\b|tell\b|give\b|report\b|today\b|this month\b|monthly\b|latest\b|recent\b|pending\b|low stock\b|top[- ]selling\b|hello\b|hi\b|hey\b|thanks?\b|thank you\b|good morning\b|good evening\b|எல்லா|காட்டு|காண்பி|இன்றைய|இன்று|யார்|எவ்வளவு|எத்தனை|தேடு|சேர்|புதிய|பாக்கி|சரக்கு)/i.test(String(text || "").trim()) ||
  /\s+(?:has\s+)?(?:bought|purchased|buys|வாங்கினார்|வாங்கியுள்ளார்|வாங்கியது)\b/i.test(String(text || "").trim());

const parseSaleText = (text) => {
  const source = String(text || "").trim().replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, "").trim();
  const folded = source.toLowerCase();
  const isSupplierPurchase = /\b(?:bought|purchased)\s+from\b/i.test(source);
  const totalBill = captureAmount(source, /\b(?:sale\s+of|for|worth|bill(?:\s+total)?|total(?:\s+bill)?)\s*(?:₹|rs\.?|rupees?)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i)
    ?? captureAmount(source, /(?:ரூ(?:பாய்)?\.?\s*)(\d[\d,]*(?:\.\d{1,2})?)/i)
    ?? captureAmount(source, /(\d[\d,]*(?:\.\d{1,2})?)\s*ரூபாய்க்கு?/i);
  const paidAmount = captureAmount(source, /\b(?:paid|payed|received|கொடுத்த(?:ார்|து|ேன்)?|செலுத்தின(?:ார்|ேன)?|பணம்\s+கொடுத்த(?:ார்|து)?)\s*(?:₹|rs\.?|rupees?)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i)
    ?? captureAmount(source, /(?:₹|rs\.?|rupees?)\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:paid|கொடுத்த)/i)
    ?? captureAmount(source, /(\d[\d,]*(?:\.\d{1,2})?)\s*ரூபாய்\s*(?:கொடுத்த(?:ார்|து|ேன)?|செலுத்தின(?:ார்|ேன)?)/i);

  let customerName = null;
  let productText = "";
  const tamilPurchase = source.match(/^\s*(.+?)\s+(?:(\d[\d,]*(?:\.\d+)?)\s*ரூபாய்க்கு\s*)?(.+?)\s*(?:வாங்கினார்|வாங்கியுள்ளார்|வாங்கியது)/i);
  const bought = source.match(/^\s*(?:please\s+)?(.+?)\s+(?:has\s+)?(?:bought|purchased|buys|வாங்கினார்|வாங்கியுள்ளார்|வாங்கியது)\s+(.+)$/i);
  const soldTo = source.match(/^\s*(?:please\s+)?(?:sell|sold|record\s+(?:a\s+)?sale(?:\s+of)?)\s+(.+?)\s+(?:to|for)\s+(.+)$/i);
  const saleFor = source.match(/^\s*(?:record\s+(?:a\s+)?sale\s+)?(?:for\s+)?(.+?)\s+(?:bought|purchased)\s+(.+)$/i);
  if (tamilPurchase) {
    customerName = tamilPurchase[1].trim();
    productText = tamilPurchase[3].trim();
  } else if (bought) {
    customerName = bought[1].replace(/^(?:record\s+(?:a\s+)?sale\s+for\s+|for\s+)/i, "").trim();
    productText = bought[2];
  } else if (soldTo) {
    productText = soldTo[1];
    customerName = soldTo[2].replace(/\b(?:for|and\s+paid|(?:he|she|they)\s+paid|paid|received)\b.*$/i, "").replace(/[,.!?]+$/, "").trim();
  } else if (saleFor) {
    customerName = saleFor[1].trim();
    productText = saleFor[2];
  } else {
    const tamilSold = source.match(/^\s*(.+?)\s+(?:க்கு\s+)?(.+?)\s+(?:விற்றேன்|விற்றோம்|விற்றார்|விற்றது)(.*)$/i);
    if (tamilSold) {
      customerName = tamilSold[1].trim();
      productText = `${tamilSold[2]} ${tamilSold[3]}`;
    }
  }

  // A total-only request such as "record a sale of ₹1000 for Abdul" has no item.
  if (/^\s*(?:(?:₹|rs\.?|rupees?)\s*)?\d[\d,]*(?:\.\d{1,2})?\s*(?:rs\.?|rupees?)?\s*$/i.test(productText)) {
    productText = "";
  }

  if (customerName) {
    customerName = customerName
      .replace(/^(?:please\s+|log\s+|record\s+(?:a\s+)?sale\s+(?:for\s+)?)/i, "")
      .replace(/[,.!?]+$/, "")
      .trim();
  }

  const quantity = extractQuantity(productText || source);
  let productName = productText
    .replace(/\b(?:for|worth|bill(?:\s+total)?|total(?:\s+bill)?|and\s+paid|paid|received|quantity|qty)\b.*$/i, "")
    .replace(/(?:ரூ(?:பாய்)?\.?|₹|rs\.?|rupees?).*$/i, "")
    .replace(/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|ஒன்று|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|பத்து)\s*(?:units?|pieces?|pcs?|items?|bags?|rolls?|கிலோ|பீஸ்|துண்டுகள்?)\b/i, "")
    .replace(/^\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|ஒன்று|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|பத்து)\s+/iu, "")
    .replace(/^\s*(?:a|an|the)\s+/i, "")
    .replace(/^\s*(?:of|product|item)\s+/i, "")
    .replace(/[,.!?]+$/, "")
    .trim();

  if (/^(?:product|item|a product|an item|something|எந்தப்? பொருள்|பொருள்)?$/i.test(productName)) productName = "";
  if (quantity && productName) productName = productName.replace(/\b(?:quantity\s*(?:is|of)?\s*)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i, "").trim();

  return {
    customerName: customerName || null,
    productName: productName || null,
    quantity,
    totalBill,
    paidAmount: paidAmount ?? 0,
    source,
    isSale: !isSupplierPurchase && /\b(?:bought|purchased|buys|sell|sold|sale)\b|வாங்கினார்|வாங்கியுள்ளார்|விற்றேன்|விற்றோம்|விற்றார்/i.test(folded),
  };
};

const parseVoiceCommand = (text, pendingDraft = null) => {
  const message = String(text || "").trim();
  if (pendingDraft && isNewBusinessCommand(message)) pendingDraft = null;
  if (pendingDraft?.type === "customer") {
    const args = { ...pendingDraft };
    delete args.type;
    delete args.nextField;
    const value = message.replace(/^(?:shop(?:\s+name)?|phone(?:\s+number)?|mobile|address)\s*(?:is|:|=)?\s*/i, "").replace(/[.!?]+$/, "").trim();
    if (pendingDraft.nextField) args[pendingDraft.nextField] = value;
    return { toolName: "propose_add_customer", toolArgs: args };
  }
  if (pendingDraft?.type === "product") {
    const args = { ...pendingDraft };
    delete args.type;
    delete args.nextField;
    if (pendingDraft.nextField === "price") {
      const amount = message.match(/(?:₹|rs\.?|rupees?)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i)?.[1];
      args.price = amount ? Number(amount.replace(/,/g, "")) : null;
    } else {
      args.productName = message.replace(/^(?:product|item|called|named)\s+/i, "").replace(/[.!?]+$/, "").trim();
    }
    return { toolName: "propose_add_product", toolArgs: args };
  }
  if (pendingDraft?.type === "sale") {
    if (/^(?:yes|no|cancel|stop|ஆம்|சரி|இல்லை|ரத்து)$/i.test(message)) return null;
    const followup = parseSaleText(message);
    const draft = { ...pendingDraft };
    if (draft.customerNotFound || draft.customerChoices?.length) {
      draft.customerName = message.replace(/^(?:customer|கஸ்டமர்|வாடிக்கையாளர்)\s*/i, "").replace(/[,.!?]+$/, "").trim();
      delete draft.customerNotFound;
      delete draft.customerChoices;
    } else if (draft.productNotFound || draft.productChoices?.length) {
      draft.productName = message.replace(/^(?:product|item|the product is|product is|பொருள்)\s*/i, "").replace(/[,.!?]+$/, "").trim();
      delete draft.productNotFound;
      delete draft.productChoices;
    } else if (!draft.productName && message.length > 1) {
      const clarifiedProduct = message
        .replace(/^(?:it is|it's|the product is|product is|the item is|item is|it’s|பொருள்|product|item)\s*/i, "")
        .replace(/\b(?:quantity\s*(?:is|of)?\s*)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|ஒன்று|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|பத்து)\s*(?:units?|pieces?|pcs?|items?|bags?|rolls?|கிலோ|பீஸ்|துண்டுகள்?)\b/i, "")
        .replace(/\b(?:for|worth|bill|total|and\s+paid|paid|received)\b.*$/i, "")
        .trim().replace(/[,.!?]+$/, "").trim();
      if (!/^(?:product|item|a product|an item)$/i.test(clarifiedProduct)) draft.productName = clarifiedProduct || null;
    }
    if (!draft.quantity && followup.quantity) draft.quantity = followup.quantity;
    if (!draft.quantity && /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|ஒன்று|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|பத்து)$/i.test(message)) {
      draft.quantity = normalizeNumber(message);
    }
    if (!draft.totalBill && followup.totalBill) draft.totalBill = followup.totalBill;
    if (followup.paidAmount) draft.paidAmount = followup.paidAmount;
    return { toolName: "propose_sale", toolArgs: draft };
  }

  const sale = parseSaleText(message);
  if (sale.isSale && sale.customerName) return { toolName: "propose_sale", toolArgs: sale };
  return null;
};

module.exports = { parseVoiceCommand, parseSaleText, normalizeNumber, escapeRegex, isNewBusinessCommand };
