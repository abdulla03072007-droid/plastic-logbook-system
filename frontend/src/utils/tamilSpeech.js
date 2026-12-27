const VOWEL_SIGNS = {
  "\u0BBE": "aa",
  "\u0BBF": "i",
  "\u0BC0": "ee",
  "\u0BC1": "u",
  "\u0BC2": "oo",
  "\u0BC6": "e",
  "\u0BC7": "ae",
  "\u0BC8": "ai",
  "\u0BCA": "o",
  "\u0BCB": "oh",
  "\u0BCC": "au",
  "\u0BCD": "",
};

const INDEPENDENT_VOWELS = {
  "\u0B85": "a",
  "\u0B86": "aa",
  "\u0B87": "i",
  "\u0B88": "ee",
  "\u0B89": "u",
  "\u0B8A": "oo",
  "\u0B8E": "e",
  "\u0B8F": "ae",
  "\u0B90": "ai",
  "\u0B92": "o",
  "\u0B93": "oh",
  "\u0B94": "au",
  "\u0B83": "k",
};

const BASE_CONSONANTS = {
  "\u0B95": "k",
  "\u0B99": "ng",
  "\u0B9A": "s",
  "\u0B9C": "j",
  "\u0B9E": "nj",
  "\u0B9F": "t",
  "\u0BA3": "n",
  "\u0BA4": "th",
  "\u0BA8": "n",
  "\u0BA9": "n",
  "\u0BAA": "p",
  "\u0BAE": "m",
  "\u0BAF": "y",
  "\u0BB0": "r",
  "\u0BB1": "r",
  "\u0BB2": "l",
  "\u0BB3": "l",
  "\u0BB4": "zh",
  "\u0BB5": "v",
  "\u0BB6": "sh",
  "\u0BB7": "sh",
  "\u0BB8": "s",
  "\u0BB9": "h",
};

const NASAL_CLUSTER_MAP = {
  "\u0B99\u0B95": "ng",
  "\u0B9E\u0B9A": "nj",
  "\u0BA3\u0B9F": "nd",
  "\u0BA8\u0BA4": "ndh",
  "\u0BAE\u0BAA": "mb",
  "\u0BA9\u0BB1": "ndr",
};

const GEMINATE_MAP = {
  "\u0B95": "kk",
  "\u0B9A": "ch",
  "\u0B9F": "tt",
  "\u0BA4": "tth",
  "\u0BAA": "pp",
  "\u0BB1": "ttr",
};

const INTERVOCALIC_SOFT_MAP = {
  "\u0B95": "g",
  "\u0B9A": "s",
  "\u0B9F": "d",
  "\u0BA4": "dh",
  "\u0BAA": "b",
};

const transliterateTamilWord = (word) => {
  let out = "";
  let i = 0;

  while (i < word.length) {
    const ch = word[i];
    const next = word[i + 1] || "";

    if (ch === "\u0BB8" && word.slice(i, i + 4) === "\u0BB8\u0BCD\u0BB0\u0BC0") {
      out += "shree";
      i += 4;
      continue;
    }

    if (ch === "\u0B95" && word.slice(i, i + 3) === "\u0B95\u0BCD\u0BB7") {
      const sign = word[i + 3] || "";
      const vowel = Object.prototype.hasOwnProperty.call(VOWEL_SIGNS, sign) ? VOWEL_SIGNS[sign] : "a";
      out += `ksh${vowel}`;
      i += Object.prototype.hasOwnProperty.call(VOWEL_SIGNS, sign) ? 4 : 3;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(INDEPENDENT_VOWELS, ch)) {
      out += INDEPENDENT_VOWELS[ch];
      i += 1;
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(BASE_CONSONANTS, ch)) {
      // Handle nasal + stop and doubled stop clusters (e.g., ங்க, ன்ற, க்க, ற்ற)
      if (next === "\u0BCD" && i + 2 < word.length && Object.prototype.hasOwnProperty.call(BASE_CONSONANTS, word[i + 2])) {
        const pair = ch + word[i + 2];
        const third = word[i + 3] || "";
        const hasSign = Object.prototype.hasOwnProperty.call(VOWEL_SIGNS, third);
        const vowel = hasSign ? VOWEL_SIGNS[third] : "a";

        if (Object.prototype.hasOwnProperty.call(NASAL_CLUSTER_MAP, pair)) {
          out += `${NASAL_CLUSTER_MAP[pair]}${vowel}`;
          i += hasSign ? 4 : 3;
          continue;
        }
        if (ch === word[i + 2] && Object.prototype.hasOwnProperty.call(GEMINATE_MAP, ch)) {
          out += `${GEMINATE_MAP[ch]}${vowel}`;
          i += hasSign ? 4 : 3;
          continue;
        }
      }

      const hasSign = Object.prototype.hasOwnProperty.call(VOWEL_SIGNS, next);
      const vowel = hasSign ? VOWEL_SIGNS[next] : "a";
      const isPulli = next === "\u0BCD";
      const prevChar = i > 0 ? word[i - 1] : "";
      const isAfterVowel = i > 0 && prevChar !== "\u0BCD";

      let consonant = BASE_CONSONANTS[ch];
      if (!isPulli && isAfterVowel && Object.prototype.hasOwnProperty.call(INTERVOCALIC_SOFT_MAP, ch)) {
        consonant = INTERVOCALIC_SOFT_MAP[ch];
      }

      out += `${consonant}${vowel}`;
      i += hasSign ? 2 : 1;
      continue;
    }

    // Tamil digits ௦-௯ (fallback) or anything else inside a mixed token
    out += ch;
    i += 1;
  }

  return out;
};

/**
 * Converts Tamil-script responses into clean phonetic Romanized Tamil (Tanglish)
 * so standard en-IN/en browser SpeechSynthesis can read mixed Tamil + English
 * logbook answers intelligibly when no native Tamil voice or neural TTS is available.
 */
export const transliterateTamilForSpeech = (text) => {
  const clean = String(text || "")
    .replace(/₹\s*([0-9,]+(?:\.[0-9]+)?)/g, "$1 roobaai")
    .replace(/₹/g, "roobaai");

  return clean
    .replace(/[\u0B80-\u0BFF]+/g, (segment) => transliterateTamilWord(segment))
    .replace(/\s+/g, " ")
    .trim();
};

const FEMALE_VOICE_HINT =
  /\bfemale\b|woman|girl|zira|heera|neerja|pallavi|kalpana|swara|veena|lekha|hazel|susan|libby|sonia|samantha|victoria|karen|moira|tessa|aria|jenny|ava|emma|natasha|claire|fiona|kate|michelle|joanna|salli|kimberly|kendra|ivy|nicole|amy|google us english|google uk english female|google हिन्दी/i;

const MALE_VOICE_HINT =
  /\bmale\b|\bman\b|\bboy\b|david|mark|ravi|prabhat|valluvar|george|ryan|daniel|alex|fred|hemant|madhur|guy|andrew|brian|christopher|eric|roger|steffan|oliver|thomas|arthur|google uk english male|bruce|ralph|jorge|diego/i;

/**
 * Picks the clearest female SpeechSynthesisVoice available for the requested language,
 * avoiding Windows/Chrome default male voices (David, Ravi, Valluvar, Google UK Male, etc.).
 */
export const selectFemaleVoice = (voices = [], targetLang = "en-IN") => {
  const list = Array.isArray(voices) ? voices : [];
  if (list.length === 0) {
    return { voice: null, isTamilVoice: false, isFemaleVoice: false, suggestedPitch: 1.06 };
  }

  const langLower = String(targetLang || "en-IN").toLowerCase();
  const isTaTarget = langLower.startsWith("ta");
  const isHiTarget = langLower.startsWith("hi");

  const isTamil = (v) =>
    v.lang === "ta-IN" ||
    v.lang === "ta_IN" ||
    String(v.lang || "").toLowerCase().startsWith("ta") ||
    /tamil|தமிழ்/i.test(v.name || "");
  const isHindi = (v) => String(v.lang || "").toLowerCase().startsWith("hi");
  const isEnIn = (v) => v.lang === "en-IN" || v.lang === "en_IN";
  const isEn = (v) => String(v.lang || "").toLowerCase().startsWith("en");
  const isExplicitFemale = (v) =>
    FEMALE_VOICE_HINT.test(v.name || "") && !MALE_VOICE_HINT.test(v.name || "");
  const isNotMale = (v) => !MALE_VOICE_HINT.test(v.name || "");

  let picked = null;
  if (isTaTarget) {
    picked =
      list.find((v) => isTamil(v) && isExplicitFemale(v)) ||
      list.find((v) => isEnIn(v) && isExplicitFemale(v)) ||
      list.find((v) => isEnIn(v) && isNotMale(v)) ||
      list.find((v) => isEn(v) && isExplicitFemale(v)) ||
      list.find((v) => isEn(v) && isNotMale(v)) ||
      list.find(isExplicitFemale) ||
      list.find(isNotMale) ||
      list[0];
  } else if (isHiTarget) {
    picked =
      list.find((v) => isHindi(v) && isExplicitFemale(v)) ||
      list.find((v) => isHindi(v) && isNotMale(v)) ||
      list.find((v) => isEnIn(v) && isExplicitFemale(v)) ||
      list.find((v) => isEn(v) && isExplicitFemale(v)) ||
      list.find(isExplicitFemale) ||
      list.find(isNotMale) ||
      list[0];
  } else {
    picked =
      list.find((v) => isEnIn(v) && isExplicitFemale(v)) ||
      list.find((v) => isEn(v) && isExplicitFemale(v)) ||
      list.find((v) => isEnIn(v) && isNotMale(v)) ||
      list.find((v) => isEn(v) && isNotMale(v)) ||
      list.find(isExplicitFemale) ||
      list.find(isNotMale) ||
      list[0];
  }

  const isFemaleVoice = Boolean(picked && isExplicitFemale(picked));
  const hasFemaleTamil = Boolean(picked && isTamil(picked) && isNotMale(picked));
  return {
    voice: picked,
    isTamilVoice: hasFemaleTamil,
    isFemaleVoice,
    suggestedPitch: isFemaleVoice ? 1.04 : 1.32,
  };
};
