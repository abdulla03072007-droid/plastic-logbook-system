/**
 * GeminiLivePage.js — AI Business Assistant
 * Gemini inference runs through the authenticated backend; MongoDB remains the source of business data.
 * 
 * Features:
 * - Backend-only Gemini AI reasoning
 * - Voice (Web Speech API) & Typed Text messaging
 * - Dual-language: Tamil (தமிழ்) & Indian English (en-IN)
 * - Safe 2-Phase Action Confirmation Preview Cards (Confirm / Cancel)
 * - Real-time Gemini API configuration status
 * - Local Speech Synthesis (TTS) via window.speechSynthesis with Chrome resume & safety timer
 * - In-transcript Replay Voice button on all assistant responses
 * - Voice brake commands: "stop", "pause", "நிறுத்து", "cancel"
 */

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import { SparklesIcon, MicIcon, VolumeIcon, TrashIcon, ArrowRightIcon, SettingsIcon, PlusIcon, XIcon } from "../components/Icons";
import api from "../services/api";
import { transliterateTamilForSpeech, selectFemaleVoice } from "../utils/tamilSpeech";
import "./GeminiLivePage.css";

// ── Assistant States ──────────────────────────────────────────────────────────
const S = {
  IDLE:      "IDLE",
  LISTENING: "LISTENING",
  THINKING:  "THINKING",
  SPEAKING:  "SPEAKING",
  PAUSED:    "PAUSED",
  STOPPED:   "STOPPED",
};

const STATE_META = {
  IDLE: {
    color: "#334155",
    bg: "#ffffff",
    border: "#cbd5e1",
    ta: "💬 தயார் — பேச 'பேசத் தொடங்கு' அழுத்தவும் அல்லது கீழே தட்டச்சு செய்யவும்",
    en: "💬 Ready — press Start Voice or type your message below",
  },
  LISTENING: {
    color: "#15803d",
    bg: "#ecfdf5",
    border: "#86efac",
    ta: "🟢 கேட்கிறேன்… பேசுங்கள் (முடிக்க 'நிறுத்து' அழுத்தவும்)",
    en: "🟢 Listening… Speak now (Press Stop when finished)",
  },
  THINKING: {
    color: "#6d28d9",
    bg: "#f5f3ff",
    border: "#c4b5fd",
    ta: "🟣 தகவல்களைப் பார்க்கிறேன்…",
    en: "🟣 Checking your shop records…",
  },
  SPEAKING: {
    color: "#1d4ed8",
    bg: "#eff6ff",
    border: "#93c5fd",
    ta: "🔊 பேசுகிறேன்…",
    en: "🔊 Speaking response…",
  },
  PAUSED: {
    color: "#b45309",
    bg: "#fffbeb",
    border: "#fcd34d",
    ta: "🟡 இடைநிறுத்தப்பட்டது — தொடரவும் அழுத்தவும்",
    en: "🟡 Paused — press Resume to continue",
  },
  STOPPED: {
    color: "#475569",
    bg: "#ffffff",
    border: "#cbd5e1",
    ta: "💬 குரல் நிறுத்தப்பட்டது — மீண்டும் பேச 'பேசத் தொடங்கு' அழுத்தவும்",
    en: "💬 Voice stopped — press Start Voice anytime or type below",
  },
};

const ACTION_LABELS = {
  ADD_SALE: { ta: "🧾 விற்பனை பதிவு", en: "🧾 Record Sale" },
  ADD_PAYMENT: { ta: "💳 பணம் பதிவு", en: "💳 Record Payment" },
  ADD_CUSTOMER: { ta: "👤 புதிய வாடிக்கையாளர்", en: "👤 Add Customer" },
  UPDATE_CUSTOMER: { ta: "👤 வாடிக்கையாளர் மாற்றம்", en: "👤 Update Customer" },
  ADD_PRODUCT: { ta: "📦 புதிய பொருள்", en: "📦 Add Product" },
  UPDATE_PRODUCT: { ta: "✏️ பொருள் மாற்றம்", en: "✏️ Update Product" },
  UPDATE_PRODUCT_STOCK: { ta: "📦 சரக்கு மாற்றம்", en: "📦 Update Stock" },
  DELETE_PRODUCT: { ta: "🗑️ பொருள் நீக்கம்", en: "🗑️ Delete Product" },
  ADD_PURCHASE: { ta: "🛒 கொள்முதல் பதிவு", en: "🛒 Record Purchase" },
  CREATE_PURCHASE: { ta: "🛒 கொள்முதல் பதிவு", en: "🛒 Record Purchase" },
};

const ACTION_TARGET_ROUTE = {
  ADD_SALE: "/payments",
  ADD_PAYMENT: "/payments",
  ADD_CUSTOMER: "/customers",
  UPDATE_CUSTOMER: "/customers",
  ADD_PRODUCT: "/products",
  UPDATE_PRODUCT: "/products",
  UPDATE_PRODUCT_STOCK: "/products",
  DELETE_PRODUCT: "/products",
  ADD_PURCHASE: "/purchases",
  CREATE_PURCHASE: "/purchases",
};

const renderFormattedText = (text) => {
  const str = String(text || "");
  if (!str.includes("**")) return str;
  const parts = str.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4
      ? <strong key={idx}>{part.slice(2, -2)}</strong>
      : part
  );
};

const mkSessionId = () => "session_" + Date.now();

const PRODUCT_TABLE_TOOLS = new Set([
  "get_inventory_valuation",
  "list_all_products",
  "search_products",
  "list_low_stock_products",
  "list_highest_stock_products",
]);

const extractStructuredTable = (toolsExecuted) => {
  if (!Array.isArray(toolsExecuted) || toolsExecuted.length === 0) return null;
  for (let i = toolsExecuted.length - 1; i >= 0; i -= 1) {
    const tool = toolsExecuted[i];
    if (!tool || !PRODUCT_TABLE_TOOLS.has(tool.name)) continue;
    const products = tool.result?.products;
    if (!Array.isArray(products) || products.length === 0) continue;
    const rows = products.map((p) => ({
      name: p.name || p.productName || "—",
      price: p.formattedPrice || p.price || "—",
      stock: p.stockAvailable ?? p.stock ?? "—",
      value: p.formattedStockValue || p.stockValue || null,
    }));
    const hasValue = rows.some((r) => r.value !== null);
    const totalValue = tool.result?.formattedTotalValue || tool.result?.totalInventoryValue || null;
    return { rows, hasValue, totalValue };
  }
  return null;
};

const DEFAULT_MODEL_OPTIONS = [
  { id: "gemini-4-live", label: "Gemini 4 Live (Fast Voice)", transport: "websocket" },
  { id: "gemini-3.1-flash-live-preview", label: "Gemini 3.1 Flash Live", transport: "websocket" },
  { id: "gemini-3.8-live", label: "Gemini 3.8 Live", transport: "websocket" },
  { id: "gemini-2.5-flash-native-audio-latest", label: "Gemini 2.5 Native Audio Live", transport: "websocket" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite (Fast Text)", transport: "rest" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash (Fast Tools)", transport: "rest" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite", transport: "rest" },
];

export default function GeminiLivePage() {
  const navigate = useNavigate();

  const [status, setStatus] = useState(S.IDLE);
  const [messages, setMessages] = useState([]);
  const [interim, setInterim] = useState("");
  const [textInput, setTextInput] = useState("");
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem("aiMiniLang") || "ta-IN"; } catch { return "ta-IN"; }
  });
  const [autoSpeak, setAutoSpeak] = useState(() => {
    try { return localStorage.getItem("aiAutoSpeak") !== "false"; } catch { return true; }
  });
  const [autoSpeakNow, setAutoSpeakNow] = useState(() => {
    try { return localStorage.getItem("aiAutoSpeakNow") !== "false"; } catch { return true; }
  });
  const [standbyActive, setStandbyActive] = useState(false);
  const [quickListening, setQuickListening] = useState(false);
  const [volume, setVolume] = useState(0);
  const [geminiStatus, setGeminiStatus] = useState({ checked: false, healthy: false, model: "" });
  const [modelOptions, setModelOptions] = useState(DEFAULT_MODEL_OPTIONS);
  const [selectedModel, setSelectedModel] = useState(() => {
    try {
      return localStorage.getItem("aiSelectedModel") || "";
    } catch {
      return "";
    }
  });
  const [liveStreamMode, setLiveStreamMode] = useState(() => {
    try {
      return localStorage.getItem("aiLiveStreamMode") === "true";
    } catch {
      return false;
    }
  });
  const [executingActionId, setExecutingActionId] = useState(null);
  const [availableVoices, setAvailableVoices] = useState([]);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rules, setRules] = useState([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [ruleKey, setRuleKey] = useState("");
  const [ruleValue, setRuleValue] = useState("");
  const [ruleError, setRuleError] = useState("");
  const [ruleSaving, setRuleSaving] = useState(false);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);

  const recogRef = useRef(null);
  const quickRecogRef = useRef(null);
  const loopRef = useRef(false);
  const pausedRef = useRef(false);
  const startingRef = useRef(false);
  const sessionRef = useRef(mkSessionId());
  const statusRef = useRef(S.IDLE);
  const msgsContainerRef = useRef(null);
  const msgEndRef = useRef(null);
  const analyserRef = useRef(null);
  const animRef = useRef(null);
  const micStreamRef = useRef(null);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const audioCtxRef = useRef(null);
  const utteranceRef = useRef(null);
  const ttsCooldownUntilRef = useRef(0);
  const voiceRunIdRef = useRef(0);
  const recogInterruptRef = useRef(null);
  const speakAbortRef = useRef(null);
  const speakingStartedAtRef = useRef(0);
  const lastSpokeEndRef = useRef(0);
  const bargeFramesRef = useRef(0);
  const manualTurnActiveRef = useRef(false);
  const autoSpeakNowRef = useRef(autoSpeakNow);
  const quickListeningRef = useRef(false);
  const standbyStreamRef = useRef(null);
  const standbyCtxRef = useRef(null);
  const standbyRafRef = useRef(null);
  const standbyFramesRef = useRef(0);
  const startQuickListenRef = useRef(null);
  const volumeAudioCtxRef = useRef(null);
  const audioPayloadCacheRef = useRef(new Map());
  const liveWsRef = useRef(null);
  const liveMicCtxRef = useRef(null);
  const livePlayCtxRef = useRef(null);
  const liveProcessorRef = useRef(null);
  const liveGainRef = useRef(null);
  const liveNextPlayTimeRef = useRef(0);

  const unlockAudio = useCallback(() => {
    try {
      if (typeof window !== "undefined") {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
          if (audioCtxRef.current.state === "suspended") {
            audioCtxRef.current.resume().catch(() => {});
          }
          if (!livePlayCtxRef.current) {
            livePlayCtxRef.current = new AudioCtx({ sampleRate: 24000 });
            liveNextPlayTimeRef.current = livePlayCtxRef.current.currentTime;
          }
          if (livePlayCtxRef.current.state === "suspended") {
            livePlayCtxRef.current.resume().catch(() => {});
          }
          if (standbyCtxRef.current && standbyCtxRef.current.state === "suspended") {
            standbyCtxRef.current.resume().catch(() => {});
          }
        }
        if (window.speechSynthesis) {
          window.speechSynthesis.resume();
        }
      }
    } catch {}
  }, []);

  const stopActiveAudio = useCallback(() => {
    if (speakAbortRef.current) {
      const abort = speakAbortRef.current;
      speakAbortRef.current = null;
      try { abort(); } catch {}
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      try {
        URL.revokeObjectURL(audioUrlRef.current);
      } catch {}
      audioUrlRef.current = null;
    }
    if (utteranceRef.current) {
      try {
        utteranceRef.current.onend = null;
        utteranceRef.current.onerror = null;
      } catch {}
      utteranceRef.current = null;
    }
    if (livePlayCtxRef.current && livePlayCtxRef.current.state !== "closed") {
      try { livePlayCtxRef.current.close().catch(() => {}); } catch {}
      livePlayCtxRef.current = null;
      liveNextPlayTimeRef.current = 0;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    }
    lastSpokeEndRef.current = Date.now();
  }, []);

  const handleBargeIn = useCallback(() => {
    if (statusRef.current !== S.SPEAKING) return;
    stopActiveAudio();
    const nextStatus = pausedRef.current ? S.PAUSED : loopRef.current ? S.LISTENING : S.IDLE;
    setStatus(nextStatus);
    statusRef.current = nextStatus;
  }, [stopActiveAudio]);

  useEffect(() => {
    autoSpeakNowRef.current = autoSpeakNow;
  }, [autoSpeakNow]);

  useEffect(() => {
    quickListeningRef.current = quickListening;
  }, [quickListening]);

  const stopStandbyMonitor = useCallback(() => {
    if (standbyRafRef.current) {
      cancelAnimationFrame(standbyRafRef.current);
      standbyRafRef.current = null;
    }
    if (standbyCtxRef.current) {
      try { standbyCtxRef.current.close().catch(() => {}); } catch {}
      standbyCtxRef.current = null;
    }
    if (standbyStreamRef.current) {
      try { standbyStreamRef.current.getTracks().forEach((t) => t.stop()); } catch {}
      standbyStreamRef.current = null;
    }
    standbyFramesRef.current = 0;
    setStandbyActive(false);
  }, []);

  const armStandbyMonitor = useCallback(async () => {
    if (!autoSpeakNowRef.current || standbyCtxRef.current || loopRef.current) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!autoSpeakNowRef.current || loopRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      standbyStreamRef.current = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        try { await ctx.resume(); } catch {}
      }
      standbyCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      setStandbyActive(true);

      const buf = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!standbyCtxRef.current) return;
        analyser.getByteFrequencyData(buf);
        const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
        const level = avg / 128;

        if (quickListeningRef.current) {
          setVolume(level);
        }

        if (
          autoSpeakNowRef.current &&
          !loopRef.current &&
          !pausedRef.current &&
          !quickListeningRef.current
        ) {
          const isIdle = statusRef.current === S.IDLE || statusRef.current === S.STOPPED;
          if (isIdle && Date.now() - lastSpokeEndRef.current > 450) {
            if (level > 0.14) {
              standbyFramesRef.current += 1;
              if (standbyFramesRef.current >= 3) {
                standbyFramesRef.current = 0;
                startQuickListenRef.current?.({ fromAuto: true });
              }
            } else {
              standbyFramesRef.current = 0;
            }
          } else if (
            statusRef.current === S.SPEAKING &&
            Date.now() - speakingStartedAtRef.current > 450
          ) {
            if (level > 0.36) {
              bargeFramesRef.current += 1;
              if (bargeFramesRef.current >= 5) {
                bargeFramesRef.current = 0;
                handleBargeIn();
                startQuickListenRef.current?.();
              }
            } else {
              bargeFramesRef.current = 0;
            }
          } else {
            standbyFramesRef.current = 0;
          }
        }
        standbyRafRef.current = requestAnimationFrame(tick);
      };
      standbyRafRef.current = requestAnimationFrame(tick);
    } catch {}
  }, [handleBargeIn]);

  useEffect(() => {
    if (!autoSpeakNow) {
      stopStandbyMonitor();
      return;
    }
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "microphone" })
        .then((res) => {
          if (res?.state === "granted" && autoSpeakNowRef.current) {
            armStandbyMonitor();
          }
        })
        .catch(() => {});
    }
    const wakeStandby = () => {
      if (!autoSpeakNowRef.current || loopRef.current || quickListeningRef.current) return;
      if (standbyCtxRef.current?.state === "suspended") {
        standbyCtxRef.current.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", wakeStandby, { passive: true });
    return () => window.removeEventListener("pointerdown", wakeStandby);
  }, [autoSpeakNow, armStandbyMonitor, stopStandbyMonitor]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    const el = msgsContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, interim]);

  // ── 0. Pre-load & Monitor Available SpeechSynthesis Voices ─────────────────
  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;

    const loadVoices = () => {
      const vs = window.speechSynthesis.getVoices() || [];
      if (vs.length > 0) {
        setAvailableVoices(vs);
      }
    };

    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;

    return () => {
      if (window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = null;
      }
    };
  }, []);

  // ── 1. Check Gemini API status & restore active conversation on mount ──────
  const fetchGeminiHealth = useCallback(async () => {
    try {
      const { data } = await api.get("/ai/health");
      const defaultModel = data.targetModel || "gemini-3.5-flash-lite";
      setGeminiStatus({
        checked: true,
        healthy: data.healthy,
        model: defaultModel,
        availableModels: data.availableModels || [],
      });
      if (Array.isArray(data.modelOptions) && data.modelOptions.length > 0) {
        setModelOptions(data.modelOptions);
      }
      setSelectedModel((prev) => {
        if (prev) return prev;
        try {
          localStorage.setItem("aiSelectedModel", defaultModel);
        } catch {}
        return defaultModel;
      });
    } catch (err) {
      setGeminiStatus({
        checked: true,
        healthy: false,
        model: "gemini-3.5-flash-lite",
        error: err.response?.data?.message || err.message,
      });
    }
  }, []);

  const handleModelChange = useCallback((e) => {
    const nextModel = e.target.value;
    setSelectedModel(nextModel);
    try {
      localStorage.setItem("aiSelectedModel", nextModel);
    } catch {}
  }, []);

  const loadRules = useCallback(async () => {
    setRulesLoading(true);
    setRuleError("");
    try {
      const { data } = await api.get("/ai/memories");
      setRules(Array.isArray(data?.memories) ? data.memories : []);
    } catch (err) {
      setRuleError(err.response?.data?.message || "Could not load business rules.");
    } finally {
      setRulesLoading(false);
    }
  }, []);

  const handleOpenRules = useCallback(() => {
    setRulesOpen(true);
    loadRules();
  }, [loadRules]);

  const handleAddRule = async (e) => {
    e.preventDefault();
    if (!ruleKey.trim() || !ruleValue.trim()) {
      setRuleError(lang === "ta-IN" ? "விதி பெயர் மற்றும் விவரம் இரண்டும் தேவை." : "Both rule name and instruction are required.");
      return;
    }
    setRuleSaving(true);
    setRuleError("");
    try {
      const { data } = await api.post("/ai/memories", {
        key: ruleKey.trim(),
        value: ruleValue.trim(),
        category: "business_rule",
      });
      if (data?.memory) {
        setRules((prev) => {
          const withoutSame = prev.filter((r) => r._id !== data.memory._id);
          return [data.memory, ...withoutSame];
        });
      } else {
        await loadRules();
      }
      setRuleKey("");
      setRuleValue("");
    } catch (err) {
      setRuleError(err.response?.data?.message || "Failed to save rule.");
    } finally {
      setRuleSaving(false);
    }
  };

  const handleToggleRule = async (rule) => {
    try {
      const { data } = await api.patch(`/ai/memories/${rule._id}`, { isEnabled: !rule.isEnabled });
      setRules((prev) =>
        prev.map((r) => (r._id === rule._id ? (data?.memory || { ...r, isEnabled: !r.isEnabled }) : r))
      );
    } catch (err) {
      setRuleError(err.response?.data?.message || "Could not update rule.");
    }
  };

  const handleDeleteRule = async (id) => {
    try {
      await api.delete(`/ai/memories/${id}`);
      setRules((prev) => prev.filter((r) => r._id !== id));
    } catch (err) {
      setRuleError(err.response?.data?.message || "Could not delete rule.");
    }
  };

  useEffect(() => {
    fetchGeminiHealth();
    api.get("/ai/conversation")
      .then(({ data }) => {
        if (data?.success && data.sessionId && Array.isArray(data.messages) && data.messages.length > 0) {
          sessionRef.current = data.sessionId;
          setMessages(
            data.messages.map((m, idx) => ({
              id: Date.now() + idx + Math.random(),
              role: m.role,
              text: m.content,
              toolsExecuted: m.toolsExecuted,
              proposedAction: m.proposedAction,
              actionStatus: m.actionStatus,
              time: m.timestamp
                ? new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                : "",
            }))
          );
        }
      })
      .catch(() => {});
  }, [fetchGeminiHealth]);

  // ── 2. Volume Meter ─────────────────────────────────────────────────────────
  const stopVolumeMeter = useCallback(() => {
    if (animRef.current) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
    analyserRef.current = null;
    if (volumeAudioCtxRef.current) {
      try {
        volumeAudioCtxRef.current.close().catch(() => {});
      } catch {}
      volumeAudioCtxRef.current = null;
    }
    setVolume(0);
  }, []);

  const startVolumeMeter = useCallback((stream) => {
    try {
      stopVolumeMeter();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      volumeAudioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyserRef.current = analyser;

      const buf = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!volumeAudioCtxRef.current) return;
        analyser.getByteFrequencyData(buf);
        const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
        const level = avg / 128;
        setVolume(level);

        // Automatic voice barge-in: sustained human speech during AI playback stops audio & listens immediately
        if (
          loopRef.current &&
          !pausedRef.current &&
          !liveWsRef.current &&
          statusRef.current === S.SPEAKING &&
          Date.now() - speakingStartedAtRef.current > 450
        ) {
          if (level > 0.36) {
            bargeFramesRef.current += 1;
            if (bargeFramesRef.current >= 5) {
              bargeFramesRef.current = 0;
              handleBargeIn();
            }
          } else {
            bargeFramesRef.current = 0;
          }
        } else {
          bargeFramesRef.current = 0;
        }

        animRef.current = requestAnimationFrame(tick);
      };
      animRef.current = requestAnimationFrame(tick);
    } catch {}
  }, [stopVolumeMeter, handleBargeIn]);

  // ── 3. Transcript Management ────────────────────────────────────────────────
  const addMsg = useCallback((role, text, extra = {}) => {
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        role,
        text,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        ...extra,
      },
    ]);
  }, []);

  const markConfirmedProposal = (confirmedAction) => {
    if (!confirmedAction?.proposalId) return;
    setMessages((prev) => prev.map((message) =>
      message.proposedAction?.proposalId === confirmedAction.proposalId
        ? { ...message, actionStatus: confirmedAction.status }
        : message
    ));
  };

  // ── 4. Stop All Audio / Mic ─────────────────────────────────────────────────
  const stopAll = useCallback(({ unmount = false } = {}) => {
    voiceRunIdRef.current += 1;
    loopRef.current = false;
    pausedRef.current = false;
    manualTurnActiveRef.current = false;
    stopVolumeMeter();

    if (liveProcessorRef.current) {
      try {
        liveProcessorRef.current.onaudioprocess = null;
        liveProcessorRef.current.disconnect();
      } catch {}
      liveProcessorRef.current = null;
    }
    if (liveGainRef.current) {
      try {
        liveGainRef.current.disconnect();
      } catch {}
      liveGainRef.current = null;
    }
    if (liveWsRef.current) {
      try {
        liveWsRef.current.close();
      } catch {}
      liveWsRef.current = null;
    }
    if (liveMicCtxRef.current) {
      try {
        liveMicCtxRef.current.close().catch(() => {});
      } catch {}
      liveMicCtxRef.current = null;
    }
    if (livePlayCtxRef.current) {
      try {
        livePlayCtxRef.current.close().catch(() => {});
      } catch {}
      livePlayCtxRef.current = null;
    }
    liveNextPlayTimeRef.current = 0;

    if (micStreamRef.current) {
      try {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
      } catch {}
      micStreamRef.current = null;
    }

    if (recogInterruptRef.current) {
      try {
        recogInterruptRef.current();
      } catch {}
      recogInterruptRef.current = null;
    }

    try {
      recogRef.current?.stop();
    } catch {}
    recogRef.current = null;
    try {
      quickRecogRef.current?.stop();
    } catch {}
    quickRecogRef.current = null;

    stopActiveAudio();
    stopStandbyMonitor();

    if (!unmount) {
      setStatus(S.STOPPED);
      statusRef.current = S.STOPPED;
      setInterim("");
    }
  }, [stopActiveAudio, stopVolumeMeter, stopStandbyMonitor]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopAll({ unmount: true });
    };
  }, [stopAll]);

  // ── 5. 100% Robust Speech Synthesis (Inline/Cached Gemini TTS + Tamil Phonetic / OS TTS) ──
  const speakLocal = useCallback(async (text, speakLang, preloadedAudio = null, audioAlreadyAttempted = false) => {
    const cleanText = String(text || "")
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/\*(.+?)\*/g, "$1")
      .replace(/•/g, "")
      .replace(/[#_`]/g, "")
      .trim();

    if (!cleanText) {
      setStatus(loopRef.current ? S.LISTENING : S.IDLE);
      return;
    }

    const targetLang = speakLang || lang;
    const hasTamilLetters = /[\u0B80-\u0BFF]/.test(cleanText);
    const isTa = targetLang.startsWith("ta") || hasTamilLetters;

    const getNextStatus = () => {
      if (pausedRef.current) return S.PAUSED;
      if (loopRef.current) return S.LISTENING;
      return statusRef.current === S.STOPPED ? S.STOPPED : S.IDLE;
    };

    const playWavPayload = async (audioPayload) => {
      if (!audioPayload?.audioBase64) return false;
      const byteChars = atob(audioPayload.audioBase64);
      const byteNums = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        byteNums[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([byteNums], { type: audioPayload.mimeType || "audio/wav" });
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;

      return await new Promise((resolve) => {
        const audio = new Audio(url);
        audio.playbackRate = String(audioPayload.model || "").startsWith("gtts") ? 0.96 : 1.0;
        audioRef.current = audio;
        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          clearTimeout(safetyTimer);
          if (speakAbortRef.current === onAbort) speakAbortRef.current = null;
          if (audioRef.current === audio) audioRef.current = null;
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
          resolve(ok);
        };
        const onAbort = () => finish(true);
        speakAbortRef.current = onAbort;
        const safetyTimer = setTimeout(() => finish(true), 60000);
        audio.onended = () => {
          lastSpokeEndRef.current = Date.now();
          finish(true);
        };
        audio.onerror = () => finish(false);
        audio.play().catch((playErr) => {
          console.warn("[Gemini Audio Play Blocked]:", playErr.message);
          finish(false);
        });
      });
    };

    const wasBrowserSpeaking =
      typeof window !== "undefined" &&
      Boolean(window.speechSynthesis?.speaking || window.speechSynthesis?.pending);

    stopActiveAudio();
    speakingStartedAtRef.current = Date.now();
    bargeFramesRef.current = 0;
    setStatus(S.SPEAKING);
    statusRef.current = S.SPEAKING;

    const cacheKey = `${isTa ? "ta" : "en"}:${cleanText}`;
    const cacheAudioPayload = (payload) => {
      if (!payload?.audioBase64) return;
      const cache = audioPayloadCacheRef.current;
      if (cache.size >= 50) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
      }
      cache.set(cacheKey, payload);
    };

    const effectivePreloadedAudio = preloadedAudio?.audioBase64
      ? preloadedAudio
      : audioPayloadCacheRef.current.get(cacheKey);

    if (preloadedAudio?.audioBase64) {
      cacheAudioPayload(preloadedAudio);
    }

    // 1. Play inline or cached audio immediately (keeps replay & repeated phrases 100% consistent)
    if (effectivePreloadedAudio?.audioBase64) {
      const ok = await playWavPayload(effectivePreloadedAudio);
      if (ok) {
        const nextStatus = getNextStatus();
        setStatus(nextStatus);
        statusRef.current = nextStatus;
        return;
      }
    }

    // 2. Fetch backend neural TTS audio unless /chat already attempted it or cooling down
    if (!audioAlreadyAttempted && Date.now() >= ttsCooldownUntilRef.current) {
      try {
        const { data } = await api.post(
          "/ai/tts",
          { text: cleanText, language: targetLang },
          { timeout: 8000 }
        );
        if (pausedRef.current) {
          setStatus(S.PAUSED);
          statusRef.current = S.PAUSED;
          return;
        }
        if (data?.success && data.audioBase64) {
          cacheAudioPayload(data);
          const played = await playWavPayload(data);
          if (played) {
            const nextStatus = getNextStatus();
            setStatus(nextStatus);
            statusRef.current = nextStatus;
            return;
          }
        }
      } catch (ttsErr) {
        if (ttsErr?.response?.status === 429) {
          ttsCooldownUntilRef.current = Date.now() + 5 * 60 * 1000;
        }
        console.warn("[Gemini TTS Fallback]:", ttsErr.message);
      }
    }

    // 3. Browser SpeechSynthesis fallback (native Tamil voice OR phonetic Tamil transliteration on en-IN)
    await new Promise((resolve) => {
      if (typeof window === "undefined" || !window.speechSynthesis) {
        const nextStatus = getNextStatus();
        setStatus(nextStatus);
        statusRef.current = nextStatus;
        return resolve();
      }

      const rawVoices = window.speechSynthesis.getVoices();
      const voices = rawVoices && rawVoices.length > 0 ? rawVoices : availableVoices;
      const {
        voice: voiceToUse,
        isTamilVoice: hasFemaleTamil,
        suggestedPitch,
      } = selectFemaleVoice(voices, isTa ? "ta-IN" : targetLang);

      let speechContent = cleanText;
      if (isTa && !hasFemaleTamil) {
        speechContent = transliterateTamilForSpeech(cleanText) || cleanText;
      }

      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      const startSpeaking = () => {
        let isDone = false;
        let resumeInterval = null;
        let safetyTimer = null;

        const finish = () => {
          if (isDone) return;
          isDone = true;
          if (safetyTimer) clearTimeout(safetyTimer);
          if (resumeInterval) clearInterval(resumeInterval);
          utteranceRef.current = null;
          const nextStatus = getNextStatus();
          setStatus(nextStatus);
          statusRef.current = nextStatus;
          resolve();
        };

        const maxDuration = Math.min(Math.max((speechContent.length / 9) * 1000, 3500), 22000);
        safetyTimer = setTimeout(() => {
          console.warn("[TTS] Utterance safety timer triggered.");
          try {
            if (window.speechSynthesis?.speaking) {
              window.speechSynthesis.cancel();
            }
          } catch {}
          finish();
        }, maxDuration);

        try {
          const utterance = new SpeechSynthesisUtterance(speechContent);
          utteranceRef.current = utterance;
          utterance.lang = isTa && hasFemaleTamil ? "ta-IN" : voiceToUse?.lang || "en-IN";
          utterance.rate = isTa && !hasFemaleTamil ? 0.94 : 1.0;
          utterance.pitch = suggestedPitch;

          if (voiceToUse) utterance.voice = voiceToUse;

          utterance.onend = () => finish();
          utterance.onerror = (e) => {
            console.warn("[TTS Error]:", e.error);
            finish();
          };

          window.speechSynthesis.speak(utterance);

          resumeInterval = setInterval(() => {
            if (!window.speechSynthesis.speaking) {
              clearInterval(resumeInterval);
              resumeInterval = null;
            } else if (window.speechSynthesis.paused) {
              window.speechSynthesis.resume();
            }
          }, 500);
        } catch (err) {
          console.error("[TTS Exception]:", err);
          finish();
        }
      };

      if (wasBrowserSpeaking) {
        setTimeout(startSpeaking, 35);
      } else {
        startSpeaking();
      }
    });
  }, [lang, availableVoices, stopActiveAudio]);

  // ── 6. Query the authenticated backend AI Assistant (Quick AI fast flow) ──
  const queryAssistant = useCallback(async (userText, { includeAudio = true, preferFastText = true } = {}) => {
    setStatus(S.THINKING);
    statusRef.current = S.THINKING;

    addMsg("user", userText);

    try {
      const { data } = await api.post(
        "/ai/chat",
        {
          message: userText,
          sessionId: sessionRef.current,
          language: lang,
          includeAudio,
          preferFastText,
          ...(selectedModel ? { model: selectedModel } : {}),
        },
        { timeout: 30000 }
      );

      return data;
    } catch (err) {
      console.error("[Assistant Chat Error]:", err);
      const errReply =
        lang === "ta-IN"
          ? "மன்னிக்கவும்! உதவியாளர் பதிலைப் பெற முடியவில்லை. பின்னர் மீண்டும் முயற்சிக்கவும்."
          : `Assistant request failed (${err.response?.data?.message || err.message}). Please try again.`;
      return { reply: errReply };
    }
  }, [lang, addMsg, selectedModel]);

  // ── 7. Single Utterance Listener (Voice VAD) ─────────────────────────────────
  const listenOnce = useCallback(() => {
    return new Promise((resolve) => {
      if (!loopRef.current || pausedRef.current) return resolve(null);

      setStatus(S.LISTENING);
      statusRef.current = S.LISTENING;
      setInterim("");

      const SpeechRecognition =
        window.SpeechRecognition || window.webkitSpeechRecognition;

      if (!SpeechRecognition) {
        addMsg("system", "⚠️ Microphone speech recognition is not supported in this browser. Please use Chrome or Edge, or type below.");
        return resolve(null);
      }

      const isMobileDevice = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
      const recog = new SpeechRecognition();
      recog.continuous = !isMobileDevice;
      recog.interimResults = true;
      recog.lang = lang;
      recog.maxAlternatives = 1;
      recogRef.current = recog;

      let finalSpoken = "";
      let silenceTimer = null;
      let hasResolved = false;

      const finishAndResolve = (resultText) => {
        if (hasResolved) return;
        hasResolved = true;
        if (silenceTimer) {
          clearTimeout(silenceTimer);
          silenceTimer = null;
        }
        recogInterruptRef.current = null;
        if (recogRef.current === recog) recogRef.current = null;
        try {
          recog.onresult = null;
          recog.onerror = null;
          recog.onend = null;
          recog.stop();
        } catch {}
        setInterim("");
        resolve(typeof resultText === "string" ? resultText.trim() : resultText);
      };

      recogInterruptRef.current = () => finishAndResolve("");

      recog.onresult = (e) => {
        let interimText = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) {
            finalSpoken += " " + t;
          } else {
            interimText += t;
          }
        }

        const currentFull = (finalSpoken + " " + interimText).trim();
        setInterim(currentFull);

        if (currentFull) {
          if (silenceTimer) clearTimeout(silenceTimer);
          silenceTimer = setTimeout(() => {
            finishAndResolve(currentFull);
          }, 850);
        }
      };

      recog.onerror = (e) => {
        if (e.error === "no-speech") return;
        console.warn("[Mic Error]:", e.error);
        if (["not-allowed", "service-not-allowed"].includes(e.error)) {
          loopRef.current = false;
          pausedRef.current = false;
          addMsg("system", lang === "ta-IN"
            ? "மைக்ரோஃபோன் அனுமதி கிடைக்கவில்லை. உலாவி அமைப்புகளில் அனுமதித்து மீண்டும் தொடங்கவும்."
            : "Microphone access was denied or unavailable. Allow it in your browser settings, then start again.");
          setStatus(S.STOPPED);
          statusRef.current = S.STOPPED;
          finishAndResolve(null);
          return;
        }
        if (e.error === "audio-capture" && micStreamRef.current) {
          stopVolumeMeter();
          try { micStreamRef.current.getTracks().forEach((t) => t.stop()); } catch {}
          micStreamRef.current = null;
        }
        // Transient recognition errors (aborted, audio-capture, network) keep the continuous loop alive
        finishAndResolve(finalSpoken ? finalSpoken : null);
      };

      recog.onend = () => {
        if (!hasResolved) finishAndResolve(finalSpoken);
      };

      try {
        recog.start();
      } catch (err) {
        finishAndResolve(null);
      }
    });
  }, [lang, addMsg, stopVolumeMeter]);

  // ── 8. Continuous Voice Interaction Loop (Stops ONLY when user presses Stop) ─
  const runVoiceLoop = useCallback(async () => {
    const runId = ++voiceRunIdRef.current;
    loopRef.current = true;

    // Fast, responsive greeting
    const greet =
      lang === "ta-IN"
        ? "வணக்கம்! சொல்லுங்கள், கேட்கிறேன்."
        : "Hello! I am listening, go ahead.";

    await speakLocal(greet);

    while (loopRef.current && voiceRunIdRef.current === runId) {
      if (pausedRef.current || manualTurnActiveRef.current || statusRef.current === S.THINKING || statusRef.current === S.SPEAKING) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        continue;
      }

      const heard = await listenOnce();

      if (!loopRef.current || voiceRunIdRef.current !== runId) break;
      if (pausedRef.current || manualTurnActiveRef.current) continue;
      if (heard === null) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      if (!heard.trim()) {
        await new Promise((r) => setTimeout(r, 180));
        continue;
      }

      // Query the authenticated Gemini backend (never auto-stop on keywords; only Stop button ends voice mode).
      const result = await queryAssistant(heard, { includeAudio: true });
      if (!loopRef.current || voiceRunIdRef.current !== runId) break;

      if (result && result.reply) {
        addMsg("assistant", result.reply, {
          proposedAction: result.proposedAction,
          toolsExecuted: result.toolsExecuted,
          uiAction: result.uiAction,
        });
        markConfirmedProposal(result.confirmedAction);
        if (loopRef.current && voiceRunIdRef.current === runId) {
          await speakLocal(result.reply, lang, result.audio, Boolean(result.audioAttempted));
        }
        if (result.uiAction?.type === "NAVIGATE" && result.uiAction.path) {
          const qs = result.uiAction.search ? `?search=${encodeURIComponent(result.uiAction.search)}` : "";
          navigate(`${result.uiAction.path}${qs}`);
          return;
        }
      }
      if (!loopRef.current || voiceRunIdRef.current !== runId) break;
      await new Promise((r) => setTimeout(r, 180));
    }
  }, [lang, speakLocal, listenOnce, queryAssistant, addMsg, navigate]);

  const startLiveWsVoice = useCallback((stream, token) => {
    const apiBase = String(api.defaults.baseURL || "/api");
    const wsOrigin = /^https?:\/\//i.test(apiBase)
      ? apiBase.replace(/^http/i, "ws").replace(/\/api\/?$/, "")
      : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
    const modelQuery = selectedModel ? `&model=${encodeURIComponent(selectedModel)}` : "";
    const wsUrl = `${wsOrigin}/ws/ai-live?token=${encodeURIComponent(token)}&lang=${encodeURIComponent(lang)}&sessionId=${encodeURIComponent(sessionRef.current)}${modelQuery}`;

    const ws = new WebSocket(wsUrl);
    liveWsRef.current = ws;
    loopRef.current = true;
    setStatus(S.LISTENING);
    statusRef.current = S.LISTENING;

    let inputBuf = "";
    let outputBuf = "";
    let pendingTools = null;
    let pendingProposal = null;
    let pendingUiAction = null;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const downsampleTo16k = (input, inputRate) => {
      if (!inputRate || inputRate === 16000) return input;
      const ratio = inputRate / 16000;
      const outLength = Math.max(1, Math.round(input.length / ratio));
      const out = new Float32Array(outLength);
      for (let i = 0; i < outLength; i += 1) {
        const idx = i * ratio;
        const low = Math.floor(idx);
        const high = Math.min(low + 1, input.length - 1);
        const frac = idx - low;
        out[i] = input[low] * (1 - frac) + input[high] * frac;
      }
      return out;
    };

    const playPcmChunk = (base64Pcm, sampleRate = 24000) => {
      if (!AudioCtx || !base64Pcm) return;
      if (!livePlayCtxRef.current || livePlayCtxRef.current.state === "closed") {
        livePlayCtxRef.current = new AudioCtx({ sampleRate });
        liveNextPlayTimeRef.current = livePlayCtxRef.current.currentTime;
      }
      const ctx = livePlayCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const bin = atob(base64Pcm);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const evenLen = bytes.byteLength - (bytes.byteLength % 2);
      if (evenLen < 2) return;
      const samples = new Int16Array(bytes.buffer, bytes.byteOffset, evenLen / 2);
      const float32 = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i += 1) float32[i] = samples[i] / 32768;
      const buffer = ctx.createBuffer(1, float32.length, sampleRate);
      buffer.getChannelData(0).set(float32);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      const startAt = Math.max(ctx.currentTime, liveNextPlayTimeRef.current);
      src.start(startAt);
      liveNextPlayTimeRef.current = startAt + buffer.duration;
    };

    ws.onopen = () => {
      if (!AudioCtx) return;
      const micCtx = new AudioCtx({ sampleRate: 16000 });
      liveMicCtxRef.current = micCtx;
      if (micCtx.state === "suspended") {
        micCtx.resume().catch(() => {});
      }
      const source = micCtx.createMediaStreamSource(stream);
      const processor = micCtx.createScriptProcessor(2048, 1, 1);
      const zeroGain = micCtx.createGain();
      zeroGain.gain.value = 0;
      liveProcessorRef.current = processor;
      liveGainRef.current = zeroGain;

      processor.onaudioprocess = (event) => {
        if (!loopRef.current || pausedRef.current || ws.readyState !== WebSocket.OPEN) return;
        const rawInput = event.inputBuffer.getChannelData(0);
        const input = downsampleTo16k(rawInput, micCtx.sampleRate || 16000);
        const pcm16 = new Int16Array(input.length);
        for (let i = 0; i < input.length; i += 1) {
          const s = Math.max(-1, Math.min(1, input[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        const bytes = new Uint8Array(pcm16.buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
        ws.send(JSON.stringify({ type: "audio", data: btoa(binary), sampleRate: 16000 }));
      };
      source.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(micCtx.destination);
    };

    ws.onmessage = (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (msg.type === "input_transcript" && msg.text) {
        inputBuf += msg.text;
        setInterim(inputBuf.trim());
      } else if (msg.type === "tool_result") {
        pendingTools = msg.toolsExecuted || pendingTools;
        pendingProposal = msg.proposedAction || pendingProposal;
        pendingUiAction = msg.uiAction || pendingUiAction;
      } else if (msg.type === "output_transcript" && msg.text) {
        if (inputBuf.trim()) {
          addMsg("user", inputBuf.trim());
          inputBuf = "";
          setInterim("");
        }
        setStatus(S.SPEAKING);
        statusRef.current = S.SPEAKING;
        outputBuf += msg.text;
      } else if (msg.type === "audio" && msg.data) {
        setStatus(S.SPEAKING);
        statusRef.current = S.SPEAKING;
        const rateMatch = String(msg.mimeType || "").match(/rate=(\d+)/i);
        playPcmChunk(msg.data, rateMatch ? Number(rateMatch[1]) : 24000);
      } else if (msg.type === "interrupted") {
        if (livePlayCtxRef.current && livePlayCtxRef.current.state !== "closed") {
          try { livePlayCtxRef.current.close().catch(() => {}); } catch {}
          livePlayCtxRef.current = null;
        }
        liveNextPlayTimeRef.current = 0;
        setStatus(S.LISTENING);
        statusRef.current = S.LISTENING;
      } else if (msg.type === "turn_complete") {
        if (outputBuf.trim() || pendingProposal) {
          addMsg("assistant", outputBuf.trim() || pendingProposal?.summary || "Done.", {
            toolsExecuted: pendingTools,
            proposedAction: pendingProposal,
            uiAction: pendingUiAction,
          });
        }
        outputBuf = "";
        pendingTools = null;
        pendingProposal = null;
        if (pendingUiAction?.type === "NAVIGATE" && pendingUiAction.path) {
          const qs = pendingUiAction.search ? `?search=${encodeURIComponent(pendingUiAction.search)}` : "";
          navigate(`${pendingUiAction.path}${qs}`);
          pendingUiAction = null;
          return;
        }
        pendingUiAction = null;
        setStatus(S.LISTENING);
        statusRef.current = S.LISTENING;
      } else if (msg.type === "error") {
        addMsg("system", `⚠️ ${msg.message || "Live stream error."}`);
      }
    };

    ws.onclose = () => {
      if (liveProcessorRef.current) {
        try {
          liveProcessorRef.current.onaudioprocess = null;
          liveProcessorRef.current.disconnect();
        } catch {}
        liveProcessorRef.current = null;
      }
      if (liveGainRef.current) {
        try { liveGainRef.current.disconnect(); } catch {}
        liveGainRef.current = null;
      }
      if (liveWsRef.current === ws) {
        liveWsRef.current = null;
        if (loopRef.current) {
          loopRef.current = false;
          setStatus(S.STOPPED);
          statusRef.current = S.STOPPED;
          addMsg(
            "system",
            lang === "ta-IN"
              ? "⚠️ நேரடி ஆடியோ இணைப்பு துண்டிக்கப்பட்டது. மீண்டும் 'பேசத் தொடங்கு' அழுத்தவும்."
              : "⚠️ Live audio stream disconnected. Press Start Voice to reconnect."
          );
        }
      }
    };
  }, [lang, addMsg, navigate, selectedModel]);

  // ── 9. Start / Stop Controls ────────────────────────────────────────────────
  const handleStart = useCallback(async () => {
    if (loopRef.current || startingRef.current) return;
    const token = localStorage.getItem("token");
    if (!token) {
      navigate("/");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      addMsg("system", "This browser does not provide microphone access. You can still type requests below.");
      setStatus(S.STOPPED);
      return;
    }

    if (!sessionRef.current) {
      sessionRef.current = mkSessionId();
    }
    pausedRef.current = false;
    startingRef.current = true;
    setStatus(S.THINKING);

    // Release standby monitor stream so it doesn't lock the mic or conflict with voice mode
    stopStandbyMonitor();
    // Resume audio & speech synthesis inside click event to satisfy browser audio policy
    unlockAudio();

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      startVolumeMeter(stream);
    } catch {
      startingRef.current = false;
      setStatus(S.STOPPED);
      statusRef.current = S.STOPPED;
      addMsg("system", lang === "ta-IN"
        ? "மைக்ரோஃபோன் அனுமதி இல்லை. உலாவியில் அனுமதித்து மீண்டும் தொடங்கவும்."
        : "Microphone permission is required for voice mode. Allow it in your browser and try again.");
      return;
    }

    addMsg(
      "system",
      lang === "ta-IN"
        ? "🎙️ வாய்ஸ் உரையாடல் தொடங்கியது — தமிழில் அல்லது ஆங்கிலத்தில் பேசலாம்"
        : "🎙️ Voice session started — speak naturally in Tamil or English"
    );

    startingRef.current = false;
    const activeVoiceModel = selectedModel || geminiStatus.model || "";
    const isSelectedLiveModel = /live|native-audio/i.test(activeVoiceModel);
    const hasSpeechRecognition = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    if ((liveStreamMode && isSelectedLiveModel) || !hasSpeechRecognition) {
      startLiveWsVoice(stream, token);
    } else {
      // Release raw getUserMedia stream so SpeechRecognition gets exclusive mic access
      try { stream.getTracks().forEach((t) => t.stop()); } catch {}
      micStreamRef.current = null;
      stopVolumeMeter();
      runVoiceLoop();
    }
  }, [lang, navigate, addMsg, runVoiceLoop, startLiveWsVoice, startVolumeMeter, stopVolumeMeter, stopStandbyMonitor, unlockAudio, liveStreamMode, selectedModel, geminiStatus.model]);

  const handlePause = useCallback(() => {
    if (!loopRef.current || pausedRef.current) return;
    pausedRef.current = true;
    recogInterruptRef.current?.();
    stopActiveAudio();
    setStatus(S.PAUSED);
    statusRef.current = S.PAUSED;
    setInterim("");
    addMsg("system", lang === "ta-IN" ? "குரல் உதவியாளர் இடைநிறுத்தப்பட்டது." : "Voice assistant paused.");
  }, [addMsg, lang, stopActiveAudio]);

  const handleResume = useCallback(() => {
    if (!loopRef.current || !pausedRef.current) return;
    pausedRef.current = false;
    if (window.speechSynthesis) window.speechSynthesis.resume();
    setStatus(S.LISTENING);
    statusRef.current = S.LISTENING;
    addMsg("system", lang === "ta-IN" ? "தொடர்கிறேன். சொல்லுங்கள்." : "Resumed. I'm listening.");
  }, [addMsg, lang]);

  const handleStop = useCallback(() => {
    pausedRef.current = false;
    stopAll();
    addMsg("system", lang === "ta-IN" ? "⏹ வாய்ஸ் உரையாடல் முடிந்தது." : "⏹ Voice session stopped.");
  }, [stopAll, addMsg, lang]);

  // ── 10. Manual Text Submission ──────────────────────────────────────────────
  const handleTextSubmit = useCallback(
    async (e) => {
      e?.preventDefault();
      const trimmed = textInput.trim();
      if (!trimmed || statusRef.current === S.THINKING) return;

      unlockAudio();
      const prevStatus = statusRef.current;
      const inVoiceLoop = loopRef.current;
      if (inVoiceLoop) {
        manualTurnActiveRef.current = true;
        recogInterruptRef.current?.();
      }
      setTextInput("");
      try {
        const result = await queryAssistant(trimmed, { includeAudio: autoSpeak || loopRef.current, preferFastText: true });
        if (!result) {
          setStatus(pausedRef.current ? S.PAUSED : loopRef.current ? S.LISTENING : prevStatus === S.STOPPED ? S.STOPPED : S.IDLE);
          return;
        }

        addMsg("assistant", result.reply, {
          audio: result.audio || null,
          proposedAction: result.proposedAction,
          toolsExecuted: result.toolsExecuted,
          uiAction: result.uiAction,
        });
        markConfirmedProposal(result.confirmedAction);

        if (autoSpeak || loopRef.current || result.audio?.audioBase64) {
          await speakLocal(result.reply, lang, result.audio, Boolean(result.audioAttempted));
        } else {
          setStatus(prevStatus === S.STOPPED ? S.STOPPED : S.IDLE);
        }

        if (result.uiAction?.type === "NAVIGATE" && result.uiAction.path) {
          const qs = result.uiAction.search ? `?search=${encodeURIComponent(result.uiAction.search)}` : "";
          setTimeout(() => navigate(`${result.uiAction.path}${qs}`), 650);
        }
      } finally {
        if (inVoiceLoop) {
          manualTurnActiveRef.current = false;
        }
      }
    },
    [textInput, queryAssistant, addMsg, speakLocal, lang, navigate, unlockAudio, autoSpeak]
  );

  // ── 10b. Quick Single-Tap Mic (Matches Quick AI flow) ───────────────────────
  const submitQuickTranscript = useCallback(async (transcript) => {
    const clean = String(transcript || "").trim();
    if (!clean || statusRef.current === S.THINKING) return;
    unlockAudio();
    const res = await queryAssistant(clean, { includeAudio: autoSpeak, preferFastText: true });
    if (!res) {
      setStatus(S.IDLE);
      return;
    }
    addMsg("assistant", res.reply, {
      audio: res.audio || null,
      proposedAction: res.proposedAction,
      toolsExecuted: res.toolsExecuted,
      uiAction: res.uiAction,
    });
    markConfirmedProposal(res.confirmedAction);
    if (autoSpeak && (res.audio?.audioBase64 || res.reply)) {
      await speakLocal(res.reply, lang, res.audio, Boolean(res.audioAttempted));
    } else {
      setStatus(S.IDLE);
    }
    if (res.uiAction?.type === "NAVIGATE" && res.uiAction.path) {
      const qs = res.uiAction.search ? `?search=${encodeURIComponent(res.uiAction.search)}` : "";
      setTimeout(() => navigate(`${res.uiAction.path}${qs}`), 650);
    }
  }, [unlockAudio, queryAssistant, autoSpeak, addMsg, speakLocal, lang, navigate]);

  const startQuickListen = useCallback(({ fromAuto = false } = {}) => {
    if (quickListeningRef.current || loopRef.current || statusRef.current === S.THINKING) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      addMsg("system", lang === "ta-IN"
        ? "⚠️ இந்த உலாவியில் மைக் பேச்சு ஆதரவு இல்லை. Chrome அல்லது Edge பயன்படுத்தவும்."
        : "⚠️ Mic speech recognition is not supported in this browser. Please use Chrome or Edge.");
      return;
    }
    unlockAudio();
    stopActiveAudio();
    // Release standby getUserMedia stream BEFORE starting SpeechRecognition so mic isn't locked
    const hadStandbyStream = Boolean(standbyStreamRef.current || standbyCtxRef.current);
    stopStandbyMonitor();

    const isMobileDevice = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
    const recog = new SpeechRecognition();
    recog.lang = lang;
    recog.continuous = !isMobileDevice;
    recog.interimResults = true;
    recog.maxAlternatives = 1;
    quickRecogRef.current = recog;
    quickListeningRef.current = true;
    setQuickListening(true);
    setStatus(S.LISTENING);
    statusRef.current = S.LISTENING;

    let finalSpoken = "";
    let latestText = "";
    let silenceTimer = null;
    let settled = false;

    const finishQuickVoice = (shouldSend) => {
      if (settled) return;
      settled = true;
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      quickListeningRef.current = false;
      setQuickListening(false);
      if (quickRecogRef.current === recog) quickRecogRef.current = null;
      try {
        recog.onresult = null;
        recog.onerror = null;
        recog.onend = null;
        recog.stop();
      } catch {}
      const toSend = latestText.trim();
      setTextInput("");
      if (shouldSend && toSend && !recog._cancelledByUser) {
        submitQuickTranscript(toSend);
      } else if (statusRef.current === S.LISTENING) {
        setStatus(S.IDLE);
      }
      if (autoSpeakNowRef.current && !loopRef.current && !recog._blockedByPermission) {
        setTimeout(() => {
          if (autoSpeakNowRef.current && !loopRef.current && !quickListeningRef.current) {
            armStandbyMonitor();
          }
        }, 300);
      }
    };

    recog.onresult = (e) => {
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const piece = e.results[i][0]?.transcript || "";
        if (e.results[i].isFinal) {
          finalSpoken += ` ${piece}`;
        } else {
          interimText += ` ${piece}`;
        }
      }
      latestText = `${finalSpoken} ${interimText}`.replace(/\s+/g, " ").trim();
      setTextInput(latestText);
      if (latestText) {
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => finishQuickVoice(true), 850);
      }
    };
    recog.onerror = (e) => {
      const errCode = e?.error || "";
      if (errCode === "no-speech" && !isMobileDevice && !fromAuto) return;
      if (errCode === "not-allowed" || errCode === "service-not-allowed") {
        recog._blockedByPermission = true;
        addMsg("system", lang === "ta-IN"
          ? "⚠️ மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. உலாவி அமைப்புகளில் Mic அனுமதி வழங்கவும்."
          : "⚠️ Microphone access was blocked. Allow microphone permission in your browser site settings.");
      } else if (errCode === "audio-capture") {
        addMsg("system", lang === "ta-IN"
          ? "⚠️ மைக்ரோஃபோன் கிடைக்கவில்லை அல்லது வேறு செயலியில் பயன்பாட்டில் உள்ளது."
          : "⚠️ No microphone audio detected or mic is busy in another app/tab.");
      } else if (errCode === "network") {
        addMsg("system", lang === "ta-IN"
          ? "⚠️ குரல் அடையாளம் இணைய இணைப்பைக் கோருகிறது. கீழே தட்டச்சு செய்யலாம்."
          : "⚠️ Browser speech recognition failed due to a network error. You can type below.");
      } else if (errCode === "no-speech" && !fromAuto && !latestText.trim()) {
        addMsg("system", lang === "ta-IN"
          ? "குரல் கேட்கவில்லை — மைக் அழுத்தி தெளிவாகப் பேசவும்."
          : "No speech heard — tap the mic and speak closer to your microphone.");
      }
      finishQuickVoice(Boolean(latestText.trim()));
    };
    recog.onend = () => {
      finishQuickVoice(Boolean(latestText.trim()));
    };
    const beginRecog = () => {
      if (settled || recog._cancelledByUser) return;
      try {
        recog.start();
      } catch {
        finishQuickVoice(false);
      }
    };
    if (hadStandbyStream) {
      setTimeout(beginRecog, 120);
    } else {
      beginRecog();
    }
  }, [unlockAudio, stopActiveAudio, stopStandbyMonitor, armStandbyMonitor, lang, addMsg, submitQuickTranscript]);

  useEffect(() => {
    startQuickListenRef.current = startQuickListen;
  }, [startQuickListen]);

  const handleQuickMic = useCallback(() => {
    unlockAudio();
    stopActiveAudio();
    if (quickListeningRef.current) {
      if (quickRecogRef.current) quickRecogRef.current._cancelledByUser = true;
      try { quickRecogRef.current?.stop(); } catch {}
      quickListeningRef.current = false;
      setQuickListening(false);
      setTextInput("");
      if (statusRef.current === S.LISTENING) setStatus(S.IDLE);
      return;
    }
    startQuickListen();
  }, [unlockAudio, stopActiveAudio, startQuickListen]);

  // ── 11. Replay Voice on any message ─────────────────────────────────────────
  const handleReplayVoice = (msgId, text, savedAudio = null) => {
    unlockAudio();
    if (speakingMsgId === msgId) {
      stopActiveAudio();
      setSpeakingMsgId(null);
      return;
    }
    const wasLoopActive = loopRef.current;
    if (wasLoopActive) {
      manualTurnActiveRef.current = true;
      recogInterruptRef.current?.();
    }
    setSpeakingMsgId(msgId);
    speakLocal(text, lang, savedAudio, Boolean(savedAudio?.audioBase64)).finally(() => {
      if (wasLoopActive) {
        manualTurnActiveRef.current = false;
      }
      setSpeakingMsgId(null);
    });
  };

  // ── 12. Clear Chat History ──────────────────────────────────────────────────
  const handleClearChat = useCallback(async () => {
    try {
      await api.delete("/ai/conversation");
      sessionRef.current = mkSessionId();
      setMessages([]);
      addMsg("system", lang === "ta-IN" ? "புதிய உரையாடல் தொடங்கியது." : "Started a new chat.");
    } catch {
      sessionRef.current = mkSessionId();
      setMessages([]);
    }
  }, [addMsg, lang]);

  // ── 13. Safe Human Action Execution (Confirm Proposal) ──────────────────────
  const handleConfirmAction = async (msgId, proposedAction) => {
    if (!proposedAction || !proposedAction.actionType) return;
    setExecutingActionId(msgId);
    const inVoiceLoop = loopRef.current;
    if (inVoiceLoop) {
      manualTurnActiveRef.current = true;
      recogInterruptRef.current?.();
    }

    try {
      const { data } = await api.post("/ai/execute-action", {
        actionType: proposedAction.actionType,
        details: proposedAction.proposal,
        idempotencyKey: proposedAction.proposalId,
        proposalId: proposedAction.proposalId,
        sessionId: sessionRef.current,
      });

      addMsg("system", `✅ ${data.message || "Action successfully committed to logbook!"}`);

      // Mark the message proposal as executed
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, actionStatus: "confirmed" } : m
        )
      );

      window.dispatchEvent(new CustomEvent("smartlogbook:data-changed"));

      // Play short verbal confirmation only when Voice Mode is active
      if (loopRef.current) {
        await speakLocal(data.message);
      }
    } catch (err) {
      const errMsg = err.response?.data?.message || err.message;
      addMsg("system", `❌ Action failed: ${errMsg}`);
    } finally {
      if (inVoiceLoop) {
        manualTurnActiveRef.current = false;
      }
      setExecutingActionId(null);
    }
  };

  const handleCancelAction = async (msgId, proposedAction) => {
    if (proposedAction?.proposalId) {
      try {
        await api.post("/ai/cancel-action", {
          sessionId: sessionRef.current,
          proposalId: proposedAction.proposalId,
        });
      } catch (error) {
        console.warn("Could not clear pending confirmation:", error.message);
      }
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, actionStatus: "cancelled" } : m
      )
    );
    addMsg("system", lang === "ta-IN" ? "செயல் ரத்து செய்யப்பட்டது." : "Action cancelled.");
  };

  // Quick prompt buttons
  const sendQuick = async (text) => {
    if (statusRef.current === S.THINKING) return;
    unlockAudio();
    const prevStatus = statusRef.current;
    const inVoiceLoop = loopRef.current;
    if (inVoiceLoop) {
      manualTurnActiveRef.current = true;
      recogInterruptRef.current?.();
    }
    try {
      const res = await queryAssistant(text);
      if (!res) {
        setStatus(pausedRef.current ? S.PAUSED : loopRef.current ? S.LISTENING : prevStatus === S.STOPPED ? S.STOPPED : S.IDLE);
        return;
      }
      addMsg("assistant", res.reply, {
        audio: res.audio || null,
        proposedAction: res.proposedAction,
        toolsExecuted: res.toolsExecuted,
        uiAction: res.uiAction,
      });
      markConfirmedProposal(res.confirmedAction);
      if (autoSpeak || loopRef.current || res.audio?.audioBase64) {
        await speakLocal(res.reply, lang, res.audio, Boolean(res.audioAttempted));
      } else {
        setStatus(prevStatus === S.STOPPED ? S.STOPPED : S.IDLE);
      }
      if (res.uiAction?.type === "NAVIGATE" && res.uiAction.path) {
        const qs = res.uiAction.search ? `?search=${encodeURIComponent(res.uiAction.search)}` : "";
        setTimeout(() => navigate(`${res.uiAction.path}${qs}`), 650);
      }
    } finally {
      if (inVoiceLoop) {
        manualTurnActiveRef.current = false;
      }
    }
  };

  const meta = STATE_META[status] || STATE_META.IDLE;
  const isTaUI = lang === "ta-IN";
  const isActive = loopRef.current && status !== S.STOPPED && status !== S.PAUSED;

  const QUICK = isTaUI
    ? [
        { icon: "📦", label: "சரக்கு இருப்பு", q: "சரக்கு இருப்பு நிலவரம் என்ன?" },
        { icon: "⚠️", label: "குறைந்த இருப்பு", q: "எந்த பொருட்களின் இருப்பு குறைவாக உள்ளது?" },
        { icon: "👤", label: "பாக்கி விபரம்", q: "யாருக்கெல்லாம் பாக்கி அதிகம் உள்ளது?" },
        { icon: "📊", label: "இன்றைய விற்பனை", q: "இன்றைய மொத்த விற்பனை எவ்வளவு?" },
        { icon: "🛒", label: "கொள்முதல்", q: "சமீபத்திய கொள்முதல் பட்டியலைக் காட்டு" },
      ]
    : [
        { icon: "📦", label: "Stock status", q: "Show all products and stock levels" },
        { icon: "⚠️", label: "Low stock", q: "Which products have low stock?" },
        { icon: "👤", label: "Pending dues", q: "Who owes the most pending payments?" },
        { icon: "📊", label: "Today's sales", q: "What are today's total sales and collections?" },
        { icon: "🛒", label: "Purchases", q: "Show recent supplier purchases" },
      ];

  return (
    <div className="glp-layout">
      <Sidebar />

      <main className="glp-main">
        <div className="glp-shell">
          {/* ── Simple Top Header ───────────────────────────────────────────── */}
          <div className={`glp-header ${mobileOptionsOpen ? "options-open" : ""}`}>
            <div className="glp-title-wrap">
              <div className="glp-avatar"><SparklesIcon size={20} /></div>
              <div className="glp-title-text-col">
                <h1 className="glp-title">
                  {isTaUI ? "கடை உதவியாளர்" : "Smart Shop Assistant"}
                </h1>
                <p className="glp-sub">
                  {isTaUI
                    ? "பேசலாம் அல்லது தட்டச்சு செய்யலாம் — சரக்கு, பில், பாக்கி உடனே பார்க்கலாம்"
                    : "Ask by voice or text — check stock, sales, and customer dues easily"}
                </p>
              </div>
              <div className="glp-header-mobile-quick">
                <div
                  className={`glp-ready-pill ${
                    !geminiStatus.checked
                      ? "checking"
                      : geminiStatus.healthy
                        ? "online"
                        : "offline"
                  }`}
                >
                  <span className="glp-ready-dot" />
                  <span>
                    {!geminiStatus.checked
                      ? (isTaUI ? "சரிபார்க்கிறது" : "Checking")
                      : geminiStatus.healthy
                        ? (isTaUI ? "தயார்" : "Ready")
                        : (isTaUI ? "இணைப்பு இல்லை" : "Offline")}
                  </span>
                </div>
                <div className="glp-lang-toggle">
                  <button
                    className={`glp-lang-btn ${lang === "ta-IN" ? "active" : ""}`}
                    onClick={() => {
                      setLang("ta-IN");
                      try { localStorage.setItem("aiMiniLang", "ta-IN"); } catch {}
                    }}
                    disabled={isActive}
                  >
                    தமிழ்
                  </button>
                  <button
                    className={`glp-lang-btn ${lang === "en-IN" ? "active" : ""}`}
                    onClick={() => {
                      setLang("en-IN");
                      try { localStorage.setItem("aiMiniLang", "en-IN"); } catch {}
                    }}
                    disabled={isActive}
                  >
                    EN
                  </button>
                </div>
              </div>
            </div>

            <div className="glp-top-controls">
              <div className="glp-ready-pill-wrap glp-desktop-only-pill">
                <div
                  className={`glp-ready-pill ${
                    !geminiStatus.checked
                      ? "checking"
                      : geminiStatus.healthy
                        ? "online"
                        : "offline"
                  }`}
                >
                  <span className="glp-ready-dot" />
                  <span>
                    {!geminiStatus.checked
                      ? (isTaUI ? "சரிபார்க்கிறது" : "Checking")
                      : geminiStatus.healthy
                        ? (isTaUI ? "தயார்" : "Ready")
                        : (isTaUI ? "இணைப்பு இல்லை" : "Offline")}
                  </span>
                </div>
              </div>

              <select
                className="glp-model-select"
                value={selectedModel || geminiStatus.model || "gemini-4-live"}
                onChange={handleModelChange}
                disabled={isActive}
                title={isTaUI ? "AI மாதிரியைத் தேர்ந்தடுக்கவும்" : "Select AI Model"}
                aria-label="Select AI Model"
              >
                <optgroup label={isTaUI ? "🎙️ நேரடி குரல் மாதிரிகள் (Live)" : "🎙️ Live Voice Models"}>
                  {modelOptions
                    .filter((m) => m.transport === "websocket")
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                </optgroup>
                <optgroup label={isTaUI ? "⚡ வேகமான உரை மாதிரிகள் (Text)" : "⚡ Fast Text Models"}>
                  {modelOptions
                    .filter((m) => m.transport !== "websocket")
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                </optgroup>
              </select>

              {/live|native-audio/i.test(selectedModel || geminiStatus.model || "") && (
                <button
                  type="button"
                  className={`glp-stream-toggle glp-mobile-extra ${liveStreamMode ? "active" : ""}`}
                  onClick={() => {
                    const next = !liveStreamMode;
                    setLiveStreamMode(next);
                    try { localStorage.setItem("aiLiveStreamMode", String(next)); } catch {}
                  }}
                  disabled={isActive}
                  title={
                    isTaUI
                      ? "நேரடி WebSocket ஆடியோ ஸ்ட்ரீமிங்கை இயக்கு/நிறுத்து"
                      : "Toggle real-time Live WebSocket audio streaming"
                  }
                >
                  {isTaUI ? (liveStreamMode ? "⚡ Live ON" : "⚡ Live") : (liveStreamMode ? "⚡ Live Stream" : "⚡ Live Stream")}
                </button>
              )}

              <div className="glp-lang-toggle glp-desktop-only-pill">
                <button
                  className={`glp-lang-btn ${lang === "ta-IN" ? "active" : ""}`}
                  onClick={() => {
                    setLang("ta-IN");
                    try { localStorage.setItem("aiMiniLang", "ta-IN"); } catch {}
                  }}
                  disabled={isActive}
                >
                  தமிழ்
                </button>
                <button
                  className={`glp-lang-btn ${lang === "en-IN" ? "active" : ""}`}
                  onClick={() => {
                    setLang("en-IN");
                    try { localStorage.setItem("aiMiniLang", "en-IN"); } catch {}
                  }}
                  disabled={isActive}
                >
                  EN
                </button>
              </div>

              <button
                type="button"
                className={`glp-btn-clear glp-mobile-extra ${autoSpeakNow ? "glp-voice-on" : ""}`}
                onClick={() => {
                  const next = !autoSpeakNow;
                  setAutoSpeakNow(next);
                  autoSpeakNowRef.current = next;
                  try { localStorage.setItem("aiAutoSpeakNow", String(next)); } catch {}
                  if (next) {
                    unlockAudio();
                    armStandbyMonitor();
                  } else {
                    stopStandbyMonitor();
                  }
                }}
                title={isTaUI ? "நீங்கள் பேசும்போது தானாக Speak Now திறக்கும்" : "Automatically open Speak Now when you talk"}
              >
                <MicIcon size={14} />
                <span>
                  {autoSpeakNow
                    ? (standbyActive ? (isTaUI ? "தானியங்கி ●" : "Auto ●") : (isTaUI ? "தானியங்கி" : "Auto"))
                    : (isTaUI ? "தானியங்கி OFF" : "Auto OFF")}
                </span>
              </button>

              <button
                type="button"
                className={`glp-btn-clear ${autoSpeak ? "glp-voice-on" : ""}`}
                onClick={() => {
                  const next = !autoSpeak;
                  setAutoSpeak(next);
                  if (!next) stopActiveAudio();
                  try { localStorage.setItem("aiAutoSpeak", String(next)); } catch {}
                }}
                title={isTaUI ? "தானியங்கி குரல் பதிலை இயக்கு/நிறுத்து" : "Toggle auto voice reply"}
              >
                <VolumeIcon size={14} />
                <span className="glp-ctrl-label">{autoSpeak ? (isTaUI ? "குரல்" : "Voice") : (isTaUI ? "மௌனம்" : "Muted")}</span>
              </button>

              <button
                type="button"
                className="glp-btn-clear glp-mobile-extra"
                onClick={handleOpenRules}
                title={isTaUI ? "வணிக விதிகள்" : "AI Business Rules"}
              >
                <SettingsIcon size={14} />
                <span>{isTaUI ? "விதிகள்" : "Rules"}</span>
              </button>

              <button
                className="glp-btn-clear"
                onClick={handleClearChat}
                title={isTaUI ? "உரையாடலை அழி" : "Clear chat"}
              >
                <TrashIcon size={14} />
                <span className="glp-ctrl-label">{isTaUI ? "புதியது" : "New"}</span>
              </button>

              <button
                type="button"
                className={`glp-btn-clear glp-mobile-opt-toggle ${mobileOptionsOpen ? "glp-voice-on" : ""}`}
                onClick={() => setMobileOptionsOpen((v) => !v)}
                aria-expanded={mobileOptionsOpen}
                title={isTaUI ? "மேலும் விருப்பங்கள்" : "More AI options"}
              >
                <SettingsIcon size={14} />
              </button>
            </div>
          </div>

          {/* ── Compact Speaking / Listening Activity Bar (Shown only when active, Quick AI style) ── */}
          {(status === S.SPEAKING || status === S.LISTENING || status === S.THINKING || status === S.PAUSED) && (
            <div
              className="glp-status-strip"
              style={{
                background: meta.bg,
                borderColor: meta.border,
                color: meta.color,
              }}
            >
              <span className="glp-status-label">
                {status === S.SPEAKING
                  ? (isTaUI ? "பேசுகிறது…" : "Speaking…")
                  : status === S.LISTENING
                    ? (isTaUI ? "கேட்கிறது… பேசுங்கள்" : "Listening… speak now")
                    : status === S.THINKING
                      ? (isTaUI ? "பதில் தயாராகிறது…" : "Thinking…")
                      : (isTaUI ? "இடைநிறுத்தப்பட்டது" : "Paused")}
              </span>

              {status === S.SPEAKING && (
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div className="glp-wave">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <div key={i} className="glp-wave-bar" style={{ animationDelay: `${i * 0.08}s` }} />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleBargeIn}
                    className="glp-inline-stop-btn"
                  >
                    {isTaUI ? "நிறுத்து" : "Stop"}
                  </button>
                </div>
              )}

              {status === S.LISTENING && (
                <div className="glp-vol-bar">
                  <div className="glp-vol-fill" style={{ width: `${Math.min(volume * 100, 100)}%` }} />
                </div>
              )}

              {status === S.THINKING && <div className="glp-spinner" />}
            </div>
          )}

          {/* ── Main Chat Card ──────────────────────────────────────────────── */}
          <div className="glp-chat-card">
            <div className="glp-msgs" ref={msgsContainerRef}>
              {messages.length === 0 && (
                <div className="glp-empty">
                  <div className="glp-empty-icon"><SparklesIcon size={28} /></div>
                  <h2>
                    {isTaUI
                      ? "வணக்கம்! இன்று என்ன உதவி வேண்டும்?"
                      : "Hello! How can I help your shop today?"}
                  </h2>
                  <p>
                    {isTaUI
                      ? "கீழே உள்ள 'பேசத் தொடங்கு' பொத்தானை அழுத்தி தமிழில் பேசலாம், அல்லது எளிதாக இவற்றை தட்டவும்:"
                      : "Tap Start Voice below to speak naturally, or pick any quick question to begin:"}
                  </p>
                  <div className="glp-examples">
                    {QUICK.slice(0, 4).map((q, i) => (
                      <button
                        key={i}
                        className="glp-example-btn"
                        onClick={() => sendQuick(q.q)}
                      >
                        <span>{q.icon}</span>
                        <span>{q.q}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={`glp-msg glp-msg-${m.role}`}>
                  {m.role === "assistant" && <div className="glp-msg-av"><SparklesIcon size={15} /></div>}

                  <div className="glp-msg-inner">
                    <p className="glp-msg-text" style={{ whiteSpace: "pre-line" }}>
                      {m.role === "assistant" ? renderFormattedText(m.text) : m.text}
                    </p>

                    {m.role === "assistant" && (() => {
                      const tableData = extractStructuredTable(m.toolsExecuted);
                      if (!tableData) return null;
                      return (
                        <div className="glp-data-card">
                          <table className="glp-data-table">
                            <thead>
                              <tr>
                                <th>{isTaUI ? "பொருள்" : "Product"}</th>
                                <th>{isTaUI ? "விலை" : "Price"}</th>
                                <th>{isTaUI ? "இருப்பு" : "Stock"}</th>
                                {tableData.hasValue && <th>{isTaUI ? "மதிப்பு" : "Value"}</th>}
                              </tr>
                            </thead>
                            <tbody>
                              {tableData.rows.map((row, idx) => (
                                <tr key={idx}>
                                  <td><strong>{row.name}</strong></td>
                                  <td>{row.price}</td>
                                  <td>{row.stock}</td>
                                  {tableData.hasValue && <td>{row.value || "—"}</td>}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {tableData.totalValue && (
                            <div className="glp-data-footer">
                              <span>{isTaUI ? "மொத்த சரக்கு மதிப்பு" : "Total Inventory Value"}</span>
                              <span>{tableData.totalValue}</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {m.role === "assistant" && (
                      <div className="glp-msg-footer">
                        <button
                          className="glp-replay-btn"
                          onClick={() => handleReplayVoice(m.id, m.text, m.audio)}
                          title={isTaUI ? "மறுபடியும் கேளுங்கள்" : "Listen again"}
                        >
                          {speakingMsgId === m.id
                            ? <><VolumeIcon size={13} /> <span>{isTaUI ? "பேசுகிறது…" : "Speaking…"}</span></>
                            : <><VolumeIcon size={13} /> <span>{isTaUI ? "கேளுங்கள்" : "Listen"}</span></>}
                        </button>
                        {m.time && <span className="glp-msg-time">{m.time}</span>}
                      </div>
                    )}

                    {m.role === "user" && m.time && (
                      <div className="glp-msg-footer" style={{ justifyContent: "flex-end" }}>
                        <span className="glp-msg-time">{m.time}</span>
                      </div>
                    )}

                    {/* ── Friendly Confirmation Preview Card ── */}
                    {m.proposedAction && m.proposedAction.proposal && (
                      <div className="glp-action-card">
                        <div className="glp-action-header">
                          <span className="glp-action-tag">
                            {isTaUI ? "விவரங்களை உறுதிசெய்யவும்" : "Please Confirm Details"}
                          </span>
                          <span className="glp-action-type">
                            {ACTION_LABELS[m.proposedAction.actionType]?.[isTaUI ? "ta" : "en"] ||
                              m.proposedAction.actionType}
                          </span>
                        </div>

                        <p className="glp-action-summary">
                          <strong>{m.proposedAction.summary}</strong>
                        </p>

                        {m.proposedAction.warning && (
                          <div className="glp-action-warning">
                            ⚠️ {m.proposedAction.warning}
                          </div>
                        )}

                        <div className="glp-action-details">
                          {Object.entries(m.proposedAction.proposal)
                            .filter(([key]) => !["customerId", "productId"].includes(key))
                            .map(([k, v]) => (
                              <div key={k} className="glp-action-row">
                                <span className="glp-action-key">
                                  {k.replace(/([A-Z])/g, " $1").replace(/^./, (ch) => ch.toUpperCase())}
                                </span>
                                <span className="glp-action-val">
                                  {["totalBill", "paidAmount", "previousBalance", "dueAmount", "resultingBalance", "unitPrice", "catalogPrice"].includes(k) && typeof v === "number"
                                    ? `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
                                    : typeof v === "object"
                                      ? JSON.stringify(v)
                                      : String(v)}
                                </span>
                              </div>
                            ))}
                        </div>

                        {m.actionStatus === "confirmed" ? (
                          <div className="glp-action-buttons" style={{ justifyContent: "space-between", alignItems: "center" }}>
                            <div className="glp-action-badge confirmed">
                              {isTaUI ? "✅ சேமிக்கப்பட்டது" : "✅ Saved"}
                            </div>
                            {ACTION_TARGET_ROUTE[m.proposedAction.actionType] && (
                              <button
                                className="glp-action-btn open-page"
                                onClick={() => navigate(ACTION_TARGET_ROUTE[m.proposedAction.actionType])}
                              >
                                {isTaUI ? "பக்கத்தைத் திற →" : "Open Page →"}
                              </button>
                            )}
                          </div>
                        ) : m.actionStatus === "cancelled" ? (
                          <div className="glp-action-badge cancelled">
                            {isTaUI ? "❌ ரத்து செய்யப்பட்டது" : "❌ Cancelled"}
                          </div>
                        ) : (
                          <div className="glp-action-buttons">
                            <button
                              className="glp-action-btn cancel"
                              onClick={() => handleCancelAction(m.id, m.proposedAction)}
                              disabled={executingActionId === m.id}
                            >
                              {isTaUI ? "ரத்து செய்" : "Cancel"}
                            </button>
                            <button
                              className="glp-action-btn confirm"
                              onClick={() => handleConfirmAction(m.id, m.proposedAction)}
                              disabled={executingActionId === m.id}
                            >
                              {executingActionId === m.id
                                ? (isTaUI ? "சேமிக்கிறது…" : "Saving…")
                                : (isTaUI ? "✓ ஆம், சேமிக்கவும்" : "✓ Yes, Save")}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {status === S.THINKING && (
                <div className="glp-msg glp-msg-assistant">
                  <div className="glp-msg-av"><SparklesIcon size={15} /></div>
                  <div className="glp-msg-inner">
                    <p className="glp-msg-text" style={{ fontStyle: "italic", color: "#6d28d9" }}>
                      {isTaUI ? "⏳ பார்க்கிறேன்..." : "⏳ Looking that up…"}
                    </p>
                  </div>
                </div>
              )}

              {interim && (
                <div className="glp-interim">
                  <div className="glp-interim-dot" />
                  <span>{interim}</span>
                </div>
              )}

              <div ref={msgEndRef} />
            </div>

            {/* ── Voice & Text Composer ──────────────────────────────────────── */}
            <div className="glp-composer-wrap">
              <form className="glp-input-bar" onSubmit={handleTextSubmit}>
                <div className="glp-voice-controls">
                  {!loopRef.current || status === S.STOPPED ? (
                    <>
                      <button
                        type="button"
                        className={`glp-quick-mic-btn ${quickListening ? "listening" : ""}`}
                        onClick={handleQuickMic}
                        title={quickListening ? (isTaUI ? "கேட்பதை நிறுத்து" : "Stop mic") : (isTaUI ? "பேச மைக் அழுத்தவும்" : "Tap to speak (interrupts audio)")}
                      >
                        <MicIcon size={17} />
                      </button>
                      <button
                        type="button"
                        className="glp-btn-handsfree"
                        onClick={handleStart}
                        title={isTaUI ? "தொடர் குரல் உரையாடல்" : "Hands-free continuous voice"}
                      >
                        <span className="glp-hf-full">{isTaUI ? "தொடர்" : "Hands-Free"}</span>
                        <span className="glp-hf-short">{isTaUI ? "நேரடி" : "Live"}</span>
                      </button>
                    </>
                  ) : status === S.PAUSED ? (
                    <>
                      <button type="button" className="glp-btn glp-start" onClick={handleResume}>
                        {isTaUI ? "▶ தொடரவும்" : "▶ Resume"}
                      </button>
                      <button type="button" className="glp-btn glp-stop" onClick={handleStop}>
                        {isTaUI ? "■ நிறுத்து" : "■ Stop"}
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="glp-btn glp-pause" onClick={handlePause}>
                        {isTaUI ? "⏸ இடைநிறுத்து" : "⏸ Pause"}
                      </button>
                      <button type="button" className="glp-btn glp-stop" onClick={handleStop}>
                        {isTaUI ? "■ நிறுத்து" : "■ Stop"}
                      </button>
                    </>
                  )}
                </div>

                <input
                  type="text"
                  className="glp-text-input"
                  placeholder={
                    isTaUI
                      ? "கேளுங்கள்..."
                      : "Ask or type..."
                  }
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  disabled={status === S.THINKING}
                />

                <button
                  type="submit"
                  className="glp-send-btn"
                  disabled={!textInput.trim() || status === S.THINKING}
                  aria-label={isTaUI ? "அனுப்பு" : "Send"}
                >
                  <span className="glp-send-label">{isTaUI ? "அனுப்பு" : "Go"}</span>
                  <ArrowRightIcon size={16} />
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>

      {rulesOpen && (
        <div className="modal-overlay" onClick={() => setRulesOpen(false)}>
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 540, width: "94%", maxHeight: "86vh", display: "flex", flexDirection: "column", padding: 24 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0 }}>{isTaUI ? "AI வணிக விதிகள்" : "AI Business Rules & Memory"}</h3>
                <p style={{ margin: "2px 0 0", fontSize: 12.5 }}>
                  {isTaUI
                    ? "இயக்கப்பட்ட விதிகள் ஒவ்வொரு AI பதிலிலும் தானாகப் பயன்படுத்தப்படும்."
                    : "Enabled rules are automatically injected into every Gemini response."}
                </p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRulesOpen(false)}>
                <XIcon size={14} /> {isTaUI ? "மூடு" : "Close"}
              </button>
            </div>

            {ruleError && (
              <div style={{ background: "#fef2f2", color: "#991b1b", padding: "8px 12px", borderRadius: 8, fontSize: 12.5, marginBottom: 10 }}>
                {ruleError}
              </div>
            )}

            <form onSubmit={handleAddRule} style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16, padding: 12, background: "#f8fafc", borderRadius: 10, border: "1px solid #e2e8f0" }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  type="text"
                  placeholder={isTaUI ? "விதி தலைப்பு (எ.கா: குறைந்த இருப்பு)" : "Rule name (e.g. Low stock limit)"}
                  value={ruleKey}
                  onChange={(e) => setRuleKey(e.target.value)}
                  style={{ flex: "1 1 160px", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
                />
                <input
                  type="text"
                  placeholder={isTaUI ? "விவரம் (எ.கா: 15 கீழ் எச்சரிக்கை)" : "Instruction (e.g. Warn below 15 units)"}
                  value={ruleValue}
                  onChange={(e) => setRuleValue(e.target.value)}
                  style={{ flex: "2 1 220px", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={ruleSaving}>
                  <PlusIcon size={14} /> {ruleSaving ? "..." : (isTaUI ? "சேர்" : "Add")}
                </button>
              </div>
            </form>

            <div style={{ overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
              {rulesLoading ? (
                <div style={{ textAlign: "center", padding: 20, color: "#64748b", fontSize: 13 }}>Loading rules...</div>
              ) : rules.length === 0 ? (
                <div style={{ textAlign: "center", padding: 24, color: "#94a3b8", fontSize: 13 }}>
                  {isTaUI ? "இன்னும் விதிகள் எதுவும் இல்லை." : "No business rules saved yet."}
                </div>
              ) : (
                rules.map((r) => (
                  <div
                    key={r._id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "1px solid #e2e8f0",
                      background: r.isEnabled ? "#ffffff" : "#f8fafc",
                      opacity: r.isEnabled ? 1 : 0.68,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: "#0f172a" }}>{r.key}</div>
                      <div style={{ fontSize: 12.5, color: "#475569", marginTop: 2 }}>{r.value}</div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${r.isEnabled ? "btn-primary" : "btn-secondary"}`}
                        onClick={() => handleToggleRule(r)}
                      >
                        {r.isEnabled ? (isTaUI ? "இயக்கம்" : "Active") : (isTaUI ? "நிறுத்தம்" : "Paused")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleDeleteRule(r._id)}
                        title="Delete rule"
                      >
                        <TrashIcon size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
