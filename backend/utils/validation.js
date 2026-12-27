const PLACEHOLDER_WORDS = new Set([
  "na",
  "n/a",
  "nil",
  "none",
  "null",
  "undefined",
  "unknown",
  "test",
  "testing",
  "dummy",
  "fake",
  "asdf",
  "qwerty",
  "xyz",
  "abc",
  "sample",
]);

const DUMMY_MOBILE_NUMBERS = new Set([
  "9876543210",
  "0123456789",
  "1234567890",
  "6789012345",
  "7890123456",
  "8901234567",
  "9012345678",
]);

/**
 * Validates that a mobile number is a genuine 10-digit Indian mobile number
 * (starts with 6-9, not all identical digits, not 9 repeated digits, not dummy sequence).
 */
const validateMobileNumber = (raw) => {
  const cleaned = String(raw || "").trim().replace(/[\s\-().]/g, "");
  if (!cleaned) {
    return { valid: false, message: "Mobile number is required." };
  }
  if (/[^\d+]/.test(cleaned) || (cleaned.includes("+") && !cleaned.startsWith("+"))) {
    return { valid: false, message: "Mobile number must contain digits only." };
  }

  let digits = cleaned.replace(/^\+/, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      message: "Enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.",
    };
  }
  if (/^(\d)\1{9}$/.test(digits) || /^\d(\d)\1{8}$/.test(digits) || DUMMY_MOBILE_NUMBERS.has(digits)) {
    return {
      valid: false,
      message: "Dummy or repeated mobile numbers (like 9876543210 or 9999999999) are not allowed. Enter a real mobile number.",
    };
  }

  return { valid: true, value: digits };
};

/**
 * Validates that a name/shop/product/address contains real letters (English or Tamil),
 * not just digits, symbols, repeated single chars, or obvious placeholder words.
 */
const validateMeaningfulText = (
  raw,
  label = "Field",
  { minLen = 2, minLetters = 2, allowEmpty = false, allowPlaceholderTest = false } = {}
) => {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  if (!text) {
    return allowEmpty
      ? { valid: true, value: "" }
      : { valid: false, message: `${label} is required.` };
  }

  const letters = text.match(/\p{L}/gu) || [];
  if (text.length < minLen || letters.length < minLetters) {
    return {
      valid: false,
      message: `Enter a valid ${label.toLowerCase()} (at least ${minLetters} letters, not numbers or symbols only).`,
    };
  }

  if (/^(\p{L})\1{2,}$/iu.test(text.replace(/\s+/g, ""))) {
    return {
      valid: false,
      message: `Enter a real ${label.toLowerCase()}, not repeated characters.`,
    };
  }

  const lower = text.toLowerCase();
  if (PLACEHOLDER_WORDS.has(lower) && !(allowPlaceholderTest && (lower === "test" || lower === "testing"))) {
    return {
      valid: false,
      message: `Enter real ${label.toLowerCase()} details instead of placeholder text.`,
    };
  }

  return { valid: true, value: text };
};

const validateEmail = (raw, { required = false } = {}) => {
  const email = String(raw || "").trim().toLowerCase();
  if (!email) {
    return required
      ? { valid: false, message: "Email address is required." }
      : { valid: true, value: "" };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { valid: false, message: "Enter a valid email address (e.g. name@domain.com)." };
  }
  return { valid: true, value: email };
};

const validateUpiId = (raw, { required = false } = {}) => {
  const upi = String(raw || "").trim().toLowerCase();
  if (!upi) {
    return required
      ? { valid: false, message: "UPI ID is required." }
      : { valid: true, value: "" };
  }
  if (!/^[a-z0-9._-]{2,}@[a-z0-9]{2,}$/i.test(upi)) {
    return { valid: false, message: "Enter a valid UPI ID (e.g. yourshop@okicici or 9840123456@ybl)." };
  }
  return { valid: true, value: upi };
};

module.exports = {
  validateMobileNumber,
  validateMeaningfulText,
  validateEmail,
  validateUpiId,
};
