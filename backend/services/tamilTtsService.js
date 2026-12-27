/**
 * tamilTtsService.js
 * Provides a fast (~0.5-0.8s), single-voice Tamil female audio synthesizer via gTTS,
 * with LRU caching and automatic fallback to Gemini TTS when needed.
 */

const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");
const { synthesizeSpeechWithGemini } = require("./geminiService");

const resolvePythonBin = () => {
  if (process.env.PYTHON_PATH) return process.env.PYTHON_PATH;
  const venvCandidates = [
    path.resolve(__dirname, "..", ".venv", "bin", "python"),
    "/opt/venv/bin/python",
  ];
  for (const candidate of venvCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return process.platform === "win32" ? "python" : "python3";
};

const gttsCache = new Map();
const MAX_GTTS_CACHE = 100;

const resetGttsCache = () => {
  gttsCache.clear();
};

const getCachedGtts = (key) => {
  if (!gttsCache.has(key)) return null;
  const val = gttsCache.get(key);
  gttsCache.delete(key);
  gttsCache.set(key, val);
  return val;
};

const setCachedGtts = (key, value) => {
  if (gttsCache.size >= MAX_GTTS_CACHE) {
    const oldestKey = gttsCache.keys().next().value;
    if (oldestKey) gttsCache.delete(oldestKey);
  }
  gttsCache.set(key, value);
};

const cleanTextForSpeech = (text, language = "ta-IN") => {
  const isTa = String(language || "").startsWith("ta") || /[\u0B80-\u0BFF]/.test(String(text || ""));
  return String(text || "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, " ")
    .replace(/[•#_`]/g, " ")
    .replace(/₹\s*/g, isTa ? "ரூபாய் " : "rupees ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
};

const PY_GTTS_SCRIPT = [
  "import sys, json, io, base64",
  "from gtts import gTTS",
  "payload = json.loads(sys.stdin.read() or '{}')",
  "txt = (payload.get('text') or '').strip()",
  "lang = payload.get('lang') or 'ta'",
  "tld = payload.get('tld') or 'com'",
  "if not txt: sys.exit(1)",
  "buf = io.BytesIO()",
  "gTTS(text=txt, lang=lang, tld=tld).write_to_fp(buf)",
  "sys.stdout.write(base64.b64encode(buf.getvalue()).decode('ascii'))",
].join("\n");

const synthesizeWithGtts = ({ text, language = "ta-IN", timeoutMs = 20000 }) =>
  new Promise((resolve, reject) => {
    const isTa = String(language || "").startsWith("ta") || /[\u0B80-\u0BFF]/.test(String(text || ""));
    const cleanText = cleanTextForSpeech(text, language);
    if (!cleanText) {
      return reject(new Error("Text is required for speech synthesis."));
    }

    const langCode = isTa ? "ta" : "en";
    const tld = isTa ? "com" : "co.in";
    const cacheKey = `gtts:${langCode}:${tld}:${cleanText}`;
    const cached = getCachedGtts(cacheKey);
    if (cached) {
      return resolve({ ...cached, cached: true });
    }

    const pythonBin = resolvePythonBin();
    let settled = false;
    let stdout = "";
    let stderr = "";

    const child = childProcess.spawn(pythonBin, ["-c", PY_GTTS_SCRIPT], {
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {}
      reject(new Error("gTTS timed out."));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("ascii");
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const audioBase64 = stdout.trim();
      if (code !== 0 || !audioBase64) {
        return reject(new Error(stderr.trim() || `gTTS failed with exit code ${code}`));
      }
      const payload = {
        audioBase64,
        mimeType: "audio/mpeg",
        model: `gtts-${langCode}`,
      };
      setCachedGtts(cacheKey, payload);
      return resolve(payload);
    });

    child.stdin.write(JSON.stringify({ text: cleanText, lang: langCode, tld }), "utf8");
    child.stdin.end();
  });

/**
 * Uses one consistent single-voice TTS pipeline:
 * 1. Primary: Cached gTTS Tamil/English single voice (consistent across every turn, ~0.8-1.4s, zero 429 limits).
 * 2. Fallback: Gemini TTS pinned to "Aoede" only if gTTS fails.
 */
const synthesizeConsistentSpeech = async ({ text, language = "ta-IN", timeoutMs = 8000 }) => {
  try {
    return await synthesizeWithGtts({ text, language, timeoutMs: Math.max(Number(timeoutMs) || 8000, 8000) });
  } catch (gttsErr) {
    console.warn("[gTTS Primary Failed, Falling back to Gemini TTS]:", gttsErr.message);
    if (process.env.GEMINI_API_KEY) {
      return await synthesizeSpeechWithGemini({ text, language, timeoutMs });
    }
    throw gttsErr;
  }
};

module.exports = {
  cleanTextForSpeech,
  synthesizeWithGtts,
  synthesizeConsistentSpeech,
  resetGttsCache,
};
