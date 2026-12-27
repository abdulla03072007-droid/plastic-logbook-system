const { EventEmitter } = require("events");
const childProcess = require("child_process");
const geminiService = require("../../services/geminiService");
const {
  cleanTextForSpeech,
  synthesizeWithGtts,
  synthesizeConsistentSpeech,
  resetGttsCache,
} = require("../../services/tamilTtsService");

describe("tamilTtsService single-voice gTTS priority and Gemini TTS fallback", () => {
  afterEach(() => {
    resetGttsCache();
    geminiService.resetTtsState();
    jest.restoreAllMocks();
  });

  it("cleans markdown, emojis, and expands rupee symbol in Tamil", () => {
    const cleaned = cleanTextForSpeech("📦 **வணக்கம்** • ₹500 பாக்கி #1", "ta-IN");
    expect(cleaned).toBe("வணக்கம் ரூபாய் 500 பாக்கி 1");
  });

  it("uses single-voice gTTS first consistently and caches repeated phrases", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "test-key";
    const originalFetch = global.fetch;
    global.fetch = jest.fn();

    const spawnSpy = jest.spyOn(childProcess, "spawn").mockImplementation(() => {
      const proc = new EventEmitter();
      proc.stdin = { write: jest.fn(), end: jest.fn() };
      proc.stdout = new EventEmitter();
      proc.stderr = new EventEmitter();
      proc.kill = jest.fn();
      process.nextTick(() => {
        proc.stdout.emit("data", Buffer.from("SUQzTESTMP3"));
        proc.emit("close", 0);
      });
      return proc;
    });

    try {
      const first = await synthesizeConsistentSpeech({ text: "வணக்கம்", language: "ta-IN" });
      expect(first).toEqual({
        audioBase64: "SUQzTESTMP3",
        mimeType: "audio/mpeg",
        model: "gtts-ta",
      });
      expect(spawnSpy).toHaveBeenCalledTimes(1);
      expect(global.fetch).not.toHaveBeenCalled();

      const second = await synthesizeConsistentSpeech({ text: "வணக்கம்", language: "ta-IN" });
      expect(second.cached).toBe(true);
      expect(second.model).toBe("gtts-ta");
      expect(spawnSpy).toHaveBeenCalledTimes(1);
    } finally {
      global.fetch = originalFetch;
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it("falls back to pinned Gemini Aoede TTS when gTTS fails", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "test-key";
    const originalFetch = global.fetch;

    jest.spyOn(childProcess, "spawn").mockImplementation(() => {
      const proc = new EventEmitter();
      proc.stdin = { write: jest.fn(), end: jest.fn() };
      proc.stdout = new EventEmitter();
      proc.stderr = new EventEmitter();
      proc.kill = jest.fn();
      process.nextTick(() => {
        proc.stderr.emit("data", Buffer.from("gTTS unavailable"));
        proc.emit("close", 1);
      });
      return proc;
    });

    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{ inlineData: { mimeType: "audio/wav", data: "UklGRg==" } }],
          },
        }],
      }),
    });

    try {
      const audio = await synthesizeConsistentSpeech({ text: "நன்றி", language: "ta-IN" });
      expect(audio.audioBase64).toBe("UklGRg==");
      expect(audio.mimeType).toBe("audio/wav");
    } finally {
      global.fetch = originalFetch;
      if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevKey;
    }
  });
});
