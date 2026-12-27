import React, { useState, useRef, useEffect, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import api from "../services/api";
import { SparklesIcon, MicIcon, XIcon, VolumeIcon, ArrowRightIcon } from "./Icons";
import { selectFemaleVoice, transliterateTamilForSpeech } from "../utils/tamilSpeech";

const HIDDEN_ROUTES = ["/", "/login", "/register", "/ai-assistant", "/gemini-live"];

function MiniVoiceAssistant() {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem("aiMiniLang") || "ta-IN"; } catch { return "ta-IN"; }
  });
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoListen, setAutoListen] = useState(() => {
    try { return localStorage.getItem("aiMiniAutoSpeakNow") !== "false"; } catch { return true; }
  });
  const [standbyActive, setStandbyActive] = useState(false);
  const [messages, setMessages] = useState([]);
  const [executingId, setExecutingId] = useState(null);

  const sessionRef = useRef(`mini_${Date.now()}`);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const utteranceRef = useRef(null);
  const recogRef = useRef(null);
  const endRef = useRef(null);
  const standbyStreamRef = useRef(null);
  const standbyCtxRef = useRef(null);
  const standbyRafRef = useRef(null);
  const standbyFramesRef = useRef(0);
  const lastSpokeEndRef = useRef(0);
  const autoListenRef = useRef(autoListen);
  const listeningRef = useRef(false);
  const loadingRef = useRef(false);
  const speakingRef = useRef(false);
  const startListenRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      try { URL.revokeObjectURL(audioUrlRef.current); } catch {}
      audioUrlRef.current = null;
    }
    if (utteranceRef.current) {
      try {
        utteranceRef.current.onend = null;
        utteranceRef.current.onerror = null;
      } catch {}
      utteranceRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    }
    lastSpokeEndRef.current = Date.now();
    speakingRef.current = false;
    setSpeaking(false);
  }, []);

  const stopStandby = useCallback(() => {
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

  useEffect(() => { autoListenRef.current = autoListen; }, [autoListen]);
  useEffect(() => { listeningRef.current = listening; }, [listening]);
  useEffect(() => { loadingRef.current = loading; }, [loading]);
  useEffect(() => { speakingRef.current = speaking; }, [speaking]);

  const armStandby = useCallback(async () => {
    if (!autoListenRef.current || standbyCtxRef.current) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!autoListenRef.current) {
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

        if (
          autoListenRef.current &&
          !listeningRef.current &&
          !loadingRef.current &&
          !speakingRef.current &&
          Date.now() - lastSpokeEndRef.current > 450
        ) {
          if (level > 0.14) {
            standbyFramesRef.current += 1;
            if (standbyFramesRef.current >= 3) {
              standbyFramesRef.current = 0;
              startListenRef.current?.({ fromAuto: true });
            }
          } else {
            standbyFramesRef.current = 0;
          }
        } else {
          standbyFramesRef.current = 0;
        }
        standbyRafRef.current = requestAnimationFrame(tick);
      };
      standbyRafRef.current = requestAnimationFrame(tick);
    } catch {}
  }, []);

  useEffect(() => {
    if (!open || !autoListen) {
      stopStandby();
      return;
    }
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "microphone" })
        .then((res) => {
          if (res?.state === "granted" && autoListenRef.current) {
            armStandby();
          }
        })
        .catch(() => {});
    }
    const wakeStandby = () => {
      if (!open || !autoListenRef.current || listeningRef.current) return;
      if (standbyCtxRef.current?.state === "suspended") {
        standbyCtxRef.current.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", wakeStandby, { passive: true });
    return () => window.removeEventListener("pointerdown", wakeStandby);
  }, [open, autoListen, armStandby, stopStandby]);

  useEffect(() => {
    return () => {
      stopAudio();
      stopStandby();
      try { recogRef.current?.stop(); } catch {}
    };
  }, [stopAudio, stopStandby]);

  const hasToken = (() => {
    try { return Boolean(localStorage.getItem("token")); } catch { return false; }
  })();

  const speakBrowserFallback = useCallback((text, targetLang = lang) => {
    if (typeof window === "undefined" || !window.speechSynthesis || !text) return;
    const clean = String(text || "")
      .replace(/\*\*(.+?)\*\*/g, "$1")
      .replace(/\*(.+?)\*/g, "$1")
      .replace(/[•#_`]/g, "")
      .trim();
    if (!clean) return;

    const isTa = String(targetLang || "").startsWith("ta") || /[\u0B80-\u0BFF]/.test(clean);
    const voices = window.speechSynthesis.getVoices() || [];
    const { voice, isTamilVoice, suggestedPitch } = selectFemaleVoice(voices, isTa ? "ta-IN" : targetLang);
    const spokenText = isTa && !isTamilVoice ? (transliterateTamilForSpeech(clean) || clean) : clean;

    try {
      const u = new SpeechSynthesisUtterance(spokenText);
      utteranceRef.current = u;
      u.lang = isTa && isTamilVoice ? "ta-IN" : voice?.lang || "en-IN";
      u.rate = isTa && !isTamilVoice ? 0.94 : 1.0;
      u.pitch = suggestedPitch;
      if (voice) u.voice = voice;
      setSpeaking(true);
      u.onend = () => {
        utteranceRef.current = null;
        lastSpokeEndRef.current = Date.now();
        speakingRef.current = false;
        setSpeaking(false);
      };
      u.onerror = () => {
        utteranceRef.current = null;
        lastSpokeEndRef.current = Date.now();
        speakingRef.current = false;
        setSpeaking(false);
      };
      window.speechSynthesis.speak(u);
    } catch {
      setSpeaking(false);
    }
  }, [lang]);

  if (!hasToken || HIDDEN_ROUTES.includes(location.pathname)) {
    return null;
  }

  const playAudioPayload = (payload, fallbackText = "") => {
    if (!payload?.audioBase64) {
      if (fallbackText) speakBrowserFallback(fallbackText);
      return;
    }
    stopAudio();
    try {
      const byteChars = atob(payload.audioBase64);
      const byteNums = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i += 1) {
        byteNums[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([byteNums], { type: payload.mimeType || "audio/mpeg" });
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audio.playbackRate = String(payload.model || "").startsWith("gtts") ? 0.96 : 1.0;
      audioRef.current = audio;
      setSpeaking(true);
      audio.onended = () => stopAudio();
      audio.onerror = () => {
        stopAudio();
        if (fallbackText) speakBrowserFallback(fallbackText);
      };
      audio.play().catch(() => {
        stopAudio();
        if (fallbackText) speakBrowserFallback(fallbackText);
      });
    } catch {
      stopAudio();
      if (fallbackText) speakBrowserFallback(fallbackText);
    }
  };

  const sendMessage = async (textToSend) => {
    const clean = String(textToSend || "").trim();
    if (!clean || loading) return;
    stopAudio();
    setInput("");
    setMessages((prev) => [...prev, { id: Date.now() + Math.random(), role: "user", text: clean }]);
    setLoading(true);
    try {
      const selectedModel = localStorage.getItem("aiSelectedModel") || undefined;
      const { data } = await api.post("/ai/chat", {
        message: clean,
        sessionId: sessionRef.current,
        language: lang,
        includeAudio: true,
        model: selectedModel,
        preferFastText: true,
      });
      if (data?.sessionId) sessionRef.current = data.sessionId;
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + Math.random(),
          role: "assistant",
          text: data?.reply || "Done.",
          audio: data?.audio || null,
          proposedAction: data?.proposedAction || null,
          actionStatus: data?.proposedAction ? "pending" : undefined,
        },
      ]);
      if (data?.audio?.audioBase64) {
        playAudioPayload(data.audio, data?.reply);
      } else if (data?.reply) {
        speakBrowserFallback(data.reply);
      }
      if (data?.uiAction?.type === "NAVIGATE" && data.uiAction.path) {
        const qs = data.uiAction.search ? `?search=${encodeURIComponent(data.uiAction.search)}` : "";
        navigate(`${data.uiAction.path}${qs}`);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + Math.random(),
          role: "assistant",
          text: err.response?.data?.message || "Could not reach assistant.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmProposal = async (msgId, proposal) => {
    if (!proposal?.proposalId) return;
    setExecutingId(msgId);
    try {
      const { data } = await api.post("/ai/execute-action", {
        sessionId: sessionRef.current,
        proposalId: proposal.proposalId,
      });
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, actionStatus: "confirmed" } : m)));
      if (data?.message) {
        setMessages((prev) => [...prev, { id: Date.now() + Math.random(), role: "assistant", text: `✓ ${data.message}` }]);
      }
      window.dispatchEvent(new CustomEvent("smartlogbook:data-changed"));
    } catch (err) {
      setMessages((prev) => [...prev, { id: Date.now() + Math.random(), role: "assistant", text: err.response?.data?.message || "Action failed." }]);
    } finally {
      setExecutingId(null);
    }
  };

  const handleCancelProposal = async (msgId, proposal) => {
    if (!proposal?.proposalId) return;
    try {
      await api.post("/ai/cancel-action", {
        sessionId: sessionRef.current,
        proposalId: proposal.proposalId,
      });
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, actionStatus: "cancelled" } : m)));
    } catch {}
  };

  const startListen = ({ fromAuto = false } = {}) => {
    stopAudio();
    if (listeningRef.current || loadingRef.current) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setMessages((prev) => [...prev, { id: Date.now(), role: "assistant", text: "Mic speech recognition is not supported in this browser." }]);
      return;
    }
    // Release standby getUserMedia stream so SpeechRecognition has exclusive mic access
    const hadStandbyStream = Boolean(standbyStreamRef.current || standbyCtxRef.current);
    stopStandby();

    const isMobileDevice = typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
    const recog = new SpeechRecognition();
    recog.lang = lang;
    recog.continuous = !isMobileDevice;
    recog.interimResults = true;
    recog.maxAlternatives = 1;
    recogRef.current = recog;
    listeningRef.current = true;
    setListening(true);

    let finalSpoken = "";
    let latestText = "";
    let silenceTimer = null;
    let settled = false;

    const finishListen = (shouldSend) => {
      if (settled) return;
      settled = true;
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      listeningRef.current = false;
      setListening(false);
      if (recogRef.current === recog) recogRef.current = null;
      try {
        recog.onresult = null;
        recog.onerror = null;
        recog.onend = null;
        recog.stop();
      } catch {}
      const toSend = latestText.trim();
      setInput("");
      if (shouldSend && toSend && !recog._cancelledByUser) {
        sendMessage(toSend);
      }
      if (autoListenRef.current && !recog._blockedByPermission) {
        setTimeout(() => {
          if (autoListenRef.current && !listeningRef.current) {
            armStandby();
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
      setInput(latestText);
      if (latestText) {
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => finishListen(true), 850);
      }
    };
    recog.onerror = (e) => {
      const errCode = e?.error || "";
      if (errCode === "no-speech" && !isMobileDevice && !fromAuto) return;
      if (errCode === "not-allowed" || errCode === "service-not-allowed") {
        recog._blockedByPermission = true;
        setMessages((prev) => [...prev, { id: Date.now(), role: "assistant", text: "Microphone access was blocked. Allow microphone permission in browser site settings." }]);
      } else if (errCode === "audio-capture") {
        setMessages((prev) => [...prev, { id: Date.now(), role: "assistant", text: "Microphone is busy or unavailable. Close other mic apps/tabs and try again." }]);
      } else if (errCode === "network") {
        setMessages((prev) => [...prev, { id: Date.now(), role: "assistant", text: "Voice recognition hit a network error. Please type below." }]);
      } else if (errCode === "no-speech" && !fromAuto && !latestText.trim()) {
        setMessages((prev) => [...prev, { id: Date.now(), role: "assistant", text: "No speech heard — tap the mic and speak clearly." }]);
      }
      finishListen(Boolean(latestText.trim()));
    };
    recog.onend = () => {
      finishListen(Boolean(latestText.trim()));
    };
    const beginRecog = () => {
      if (settled || recog._cancelledByUser) return;
      try {
        recog.start();
      } catch {
        finishListen(false);
      }
    };
    if (hadStandbyStream) {
      setTimeout(beginRecog, 120);
    } else {
      beginRecog();
    }
  };

  startListenRef.current = startListen;

  const toggleMic = () => {
    // Voice barge-in: tapping mic while AI is speaking immediately interrupts playback and listens
    stopAudio();
    if (listeningRef.current) {
      if (recogRef.current) recogRef.current._cancelledByUser = true;
      try { recogRef.current?.stop(); } catch {}
      listeningRef.current = false;
      setListening(false);
      setInput("");
      return;
    }
    startListen();
  };

  return (
    <div className="mini-ai-float">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Quick AI Voice Assistant"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "12px 18px",
            borderRadius: 999,
            border: "none",
            background: "linear-gradient(135deg, #4f46e5, #7c3aed)",
            color: "#ffffff",
            fontWeight: 700,
            fontSize: 13.5,
            boxShadow: "0 10px 28px rgba(79, 70, 229, 0.38)",
            cursor: "pointer",
          }}
        >
          <SparklesIcon size={16} />
          <span>Quick AI</span>
        </button>
      ) : (
        <div
          style={{
            width: 350,
            maxWidth: "calc(100vw - 28px)",
            background: "#ffffff",
            borderRadius: 18,
            border: "1px solid #e2e8f0",
            boxShadow: "0 20px 50px rgba(15, 23, 42, 0.22)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "12px 14px",
              background: "linear-gradient(135deg, #4f46e5, #7c3aed)",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <SparklesIcon size={16} />
              <strong style={{ fontSize: 14 }}>Smart Logbook Mini AI</strong>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <button
                type="button"
                onClick={() => {
                  const next = !autoListen;
                  setAutoListen(next);
                  autoListenRef.current = next;
                  try { localStorage.setItem("aiMiniAutoSpeakNow", String(next)); } catch {}
                  if (next) armStandby();
                  else stopStandby();
                }}
                title="Automatically open Speak Now when you talk"
                style={{
                  background: autoListen ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.12)",
                  border: "none",
                  color: "#fff",
                  borderRadius: 6,
                  padding: "3px 7px",
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {autoListen ? (standbyActive ? "Auto ●" : "Auto") : "Manual"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = lang === "ta-IN" ? "en-IN" : "ta-IN";
                  setLang(next);
                  try { localStorage.setItem("aiMiniLang", next); } catch {}
                }}
                style={{
                  background: "rgba(255,255,255,0.18)",
                  border: "none",
                  color: "#fff",
                  borderRadius: 6,
                  padding: "3px 8px",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {lang === "ta-IN" ? "தமிழ்" : "EN"}
              </button>
              <button
                type="button"
                onClick={() => { setOpen(false); navigate("/ai-assistant"); }}
                title="Open full AI Assistant"
                style={{
                  background: "rgba(255,255,255,0.18)",
                  border: "none",
                  color: "#fff",
                  borderRadius: 6,
                  padding: "4px 7px",
                  fontSize: 11,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                }}
              >
                <ArrowRightIcon size={12} />
              </button>
              <button
                type="button"
                onClick={() => { stopAudio(); setOpen(false); }}
                style={{
                  background: "rgba(255,255,255,0.18)",
                  border: "none",
                  color: "#fff",
                  borderRadius: 6,
                  padding: "4px 6px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                }}
              >
                <XIcon size={13} />
              </button>
            </div>
          </div>

          <div style={{ height: 260, maxHeight: "42dvh", overflowY: "auto", padding: 12, background: "#f8fafc", display: "flex", flexDirection: "column", gap: 8 }}>
            {messages.length === 0 && (
              <div style={{ fontSize: 12.5, color: "#64748b", textAlign: "center", marginTop: 32 }}>
                {lang === "ta-IN"
                  ? "மைக் அழுத்தி அல்லது தட்டச்சு செய்து இருப்பு, விற்பனை, பாக்கி விவரங்களை உடனே கேளுங்கள்."
                  : "Tap the mic or type to check stock, record a sale, or look up customer dues from any page."}
              </div>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "88%",
                  padding: "8px 11px",
                  borderRadius: 12,
                  fontSize: 12.8,
                  lineHeight: 1.45,
                  background: m.role === "user" ? "#4f46e5" : "#ffffff",
                  color: m.role === "user" ? "#ffffff" : "#0f172a",
                  border: m.role === "user" ? "none" : "1px solid #e2e8f0",
                  whiteSpace: "pre-line",
                }}
              >
                <div>{m.text}</div>
                {m.role === "assistant" && (
                  <button
                    type="button"
                    onClick={() => (m.audio?.audioBase64 ? playAudioPayload(m.audio, m.text) : speakBrowserFallback(m.text))}
                    style={{
                      marginTop: 6,
                      border: "1px solid #c7d2fe",
                      background: "#eef2ff",
                      color: "#4338ca",
                      borderRadius: 999,
                      padding: "2px 9px",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    🔊 {lang === "ta-IN" ? "கேளுங்கள்" : "Listen"}
                  </button>
                )}
                {m.proposedAction && m.actionStatus === "pending" && (
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={executingId === m.id}
                      onClick={() => handleConfirmProposal(m.id, m.proposedAction)}
                      style={{ fontSize: 11.5, padding: "4px 9px" }}
                    >
                      {executingId === m.id ? "Saving..." : "Confirm"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCancelProposal(m.id, m.proposedAction)}
                      style={{ fontSize: 11.5, padding: "4px 9px" }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))}
            {loading && <div style={{ fontSize: 12, color: "#6d28d9", fontStyle: "italic" }}>Thinking...</div>}
            <div ref={endRef} />
          </div>

          {listening && (
            <div style={{ padding: "5px 12px", background: "#ecfdf5", borderTop: "1px solid #a7f3d0", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12 }}>
              <span style={{ color: "#15803d", fontWeight: 700, display: "flex", alignItems: "center", gap: 5 }}>
                <MicIcon size={13} /> {lang === "ta-IN" ? "கேட்கிறது… இப்போது பேசுங்கள்" : "Listening… speak now"}
              </span>
              <button
                type="button"
                onClick={toggleMic}
                style={{ border: "none", background: "#dc2626", color: "#fff", borderRadius: 6, padding: "2px 8px", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
              >
                Stop
              </button>
            </div>
          )}

          {speaking && (
            <div style={{ padding: "5px 12px", background: "#eef2ff", borderTop: "1px solid #e0e7ff", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12 }}>
              <span style={{ color: "#4338ca", fontWeight: 600, display: "flex", alignItems: "center", gap: 5 }}>
                <VolumeIcon size={13} /> Speaking…
              </span>
              <button
                type="button"
                onClick={stopAudio}
                style={{ border: "none", background: "#dc2626", color: "#fff", borderRadius: 6, padding: "2px 8px", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
              >
                Stop
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => { e.preventDefault(); sendMessage(input); }}
            style={{ padding: 10, borderTop: "1px solid #e2e8f0", display: "flex", gap: 6, alignItems: "center", background: "#ffffff" }}
          >
            <button
              type="button"
              onClick={toggleMic}
              title={listening ? "Stop listening" : "Speak (interrupts audio)"}
              style={{
                width: 34,
                height: 34,
                borderRadius: "50%",
                border: "none",
                background: listening ? "#dc2626" : "#eef2ff",
                color: listening ? "#ffffff" : "#4f46e5",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <MicIcon size={15} />
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={lang === "ta-IN" ? "கேளுங்கள்..." : "Ask anything..."}
              style={{ flex: 1, minWidth: 0, padding: "7px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="btn btn-primary btn-sm"
              style={{ padding: "7px 11px" }}
            >
              Go
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default MiniVoiceAssistant;
