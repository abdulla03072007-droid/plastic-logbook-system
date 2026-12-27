/**
 * liveProxyService.js
 * Authenticated WebSocket proxy (/ws/ai-live) for real-time bidirectional
 * audio/text streaming between the browser and Gemini Live (BidiGenerateContent).
 */
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { WebSocket, WebSocketServer } = require("ws");
const AiMemory = require("../models/AiMemory");
const AIChatHistory = require("../models/AIChatHistory");
const { TOOL_DEFINITIONS, executeTool } = require("./aiTools");
const {
  buildSystemInstruction,
  getGeminiModel,
  isLiveModel,
  resolveModelSelection,
  buildLiveGenerationConfig,
} = require("./geminiService");

const attachLiveWebSocketProxy = (httpServer) => {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    let urlObj;
    try {
      urlObj = new URL(req.url, "http://localhost");
    } catch {
      socket.destroy();
      return;
    }

    if (urlObj.pathname !== "/ws/ai-live") {
      return;
    }

    const token = urlObj.searchParams.get("token") || "";
    const language = urlObj.searchParams.get("lang") || "en-IN";
    const sessionId = urlObj.searchParams.get("sessionId") || `live_${Date.now()}`;
    const requestedModel = urlObj.searchParams.get("model") || "";

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (clientWs) => {
      handleLiveConnection(clientWs, {
        adminId: decoded.id,
        language,
        sessionId,
        requestedModel,
      });
    });
  });

  return wss;
};

async function handleLiveConnection(clientWs, { adminId, language, sessionId, requestedModel = "" }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    clientWs.send(JSON.stringify({ type: "error", message: "GEMINI_API_KEY is not configured." }));
    clientWs.close();
    return;
  }

  const configuredModel = getGeminiModel();
  const resolvedRequested = requestedModel ? resolveModelSelection(requestedModel) : "";
  const liveModel = isLiveModel(resolvedRequested)
    ? resolvedRequested
    : (isLiveModel(configuredModel) ? configuredModel : "gemini-4-live");
  const upstreamUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;

  let memories = [];
  try {
    memories = await AiMemory.find({ adminId, isEnabled: true }).lean();
  } catch {}

  const systemInstruction =
    `${buildSystemInstruction(memories, language)}\nKeep spoken replies brief (1-2 short sentences).`;

  const upstreamWs = new WebSocket(upstreamUrl);
  let upstreamReady = false;
  const pendingClientMessages = [];
  let turnUserText = "";
  let turnAssistantText = "";
  let turnToolsExecuted = [];
  let turnProposedAction = null;

  const sendToClient = (payload) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  upstreamWs.on("open", () => {
    upstreamWs.send(
      JSON.stringify({
        setup: {
          model: `models/${liveModel.replace(/^models\//, "")}`,
          systemInstruction: { parts: [{ text: systemInstruction }] },
          tools: [{ functionDeclarations: TOOL_DEFINITIONS }],
          generationConfig: buildLiveGenerationConfig(liveModel),
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
      })
    );
  });

  upstreamWs.on("message", async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.setupComplete) {
      upstreamReady = true;
      sendToClient({ type: "ready", model: liveModel, sessionId });
      while (pendingClientMessages.length > 0 && upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(pendingClientMessages.shift());
      }
      return;
    }

    if (msg.toolCall?.functionCalls?.length) {
      const functionResponses = [];
      const toolsExecuted = [];
      let proposedAction = null;
      let uiAction = null;

      for (const fn of msg.toolCall.functionCalls) {
        let result;
        try {
          result = await executeTool(fn.name, fn.args || {}, adminId);
        } catch (err) {
          result = { error: err.message };
        }
        toolsExecuted.push({ name: fn.name, args: fn.args || {}, result });
        if (result?.uiAction) uiAction = result.uiAction;

        if (fn.name.startsWith("propose_") && result?.valid) {
          const proposalId = crypto.randomUUID();
          result.proposalId = proposalId;
          proposedAction = result;
          try {
            await AIChatHistory.findOneAndUpdate(
              { adminId, sessionId, isActive: true },
              {
                $setOnInsert: { adminId, sessionId, isActive: true, messages: [] },
                $set: {
                  pendingConfirmation: {
                    proposalId,
                    actionType: result.actionType,
                    stagedData: result.proposal || {},
                    details: result.proposal || {},
                    summary: result.summary,
                    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
                  },
                },
              },
              { upsert: true }
            );
          } catch (saveErr) {
            console.warn("[Live Proxy] Could not stage proposal:", saveErr.message);
          }
        }

        functionResponses.push({
          id: fn.id,
          name: fn.name,
          response: { result },
        });
      }

      sendToClient({ type: "tool_result", toolsExecuted, proposedAction, uiAction });
      turnToolsExecuted = [...turnToolsExecuted, ...toolsExecuted];
      if (proposedAction?.valid) turnProposedAction = proposedAction;
      if (upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(JSON.stringify({ toolResponse: { functionResponses } }));
      }
      return;
    }

    if (msg.serverContent?.inputTranscription?.text) {
      turnUserText += msg.serverContent.inputTranscription.text;
      sendToClient({ type: "input_transcript", text: msg.serverContent.inputTranscription.text });
    }
    if (msg.serverContent?.outputTranscription?.text) {
      turnAssistantText += msg.serverContent.outputTranscription.text;
      sendToClient({ type: "output_transcript", text: msg.serverContent.outputTranscription.text });
    }

    const parts = msg.serverContent?.modelTurn?.parts || [];
    for (const part of parts) {
      if (part.inlineData?.data && /audio\/pcm/i.test(part.inlineData.mimeType || "")) {
        sendToClient({
          type: "audio",
          data: part.inlineData.data,
          mimeType: part.inlineData.mimeType,
        });
      }
    }

    if (msg.serverContent?.interrupted) {
      sendToClient({ type: "interrupted" });
    }
    if (msg.serverContent?.turnComplete) {
      const userMsg = turnUserText.trim();
      const assistantMsg = (turnAssistantText || turnProposedAction?.summary || "").trim();
      const toolsToSave = turnToolsExecuted.filter((t) => t && t.name).map((t) => ({ name: t.name }));
      const proposalToSave = turnProposedAction?.valid ? turnProposedAction : undefined;
      turnUserText = "";
      turnAssistantText = "";
      turnToolsExecuted = [];
      turnProposedAction = null;

      if (userMsg || assistantMsg) {
        const toPush = [];
        if (userMsg) toPush.push({ role: "user", content: userMsg, language, timestamp: new Date() });
        if (assistantMsg) {
          toPush.push({
            role: "assistant",
            content: assistantMsg,
            toolsExecuted: toolsToSave.length ? toolsToSave : undefined,
            proposedAction: proposalToSave,
            actionStatus: proposalToSave ? "pending" : undefined,
            language,
            timestamp: new Date(),
          });
        }
        AIChatHistory.findOneAndUpdate(
          { adminId, sessionId, isActive: true },
          {
            $setOnInsert: { adminId, sessionId, isActive: true },
            $push: { messages: { $each: toPush, $slice: -30 } },
          },
          { upsert: true }
        ).catch((err) => console.warn("[Live Proxy] History save skipped:", err.message));
      }
      sendToClient({ type: "turn_complete" });
    }
  });

  upstreamWs.on("error", (err) => {
    sendToClient({ type: "error", message: err.message });
  });

  upstreamWs.on("close", (code, reason) => {
    const reasonText = reason ? reason.toString("utf8") : "";
    if (!upstreamReady || (code && code !== 1000 && code !== 1005)) {
      sendToClient({
        type: "error",
        message: reasonText || `Gemini Live upstream closed (${code || "closed"}).`,
      });
    }
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.close();
    }
  });

  clientWs.on("message", (raw) => {
    let payload;
    try {
      payload = JSON.parse(raw.toString());
    } catch {
      return;
    }

    let upstreamMsg = null;
    if (payload.type === "audio" && payload.data) {
      const rate = Math.min(Math.max(Number(payload.sampleRate) || 16000, 8000), 48000);
      upstreamMsg = JSON.stringify({
        realtimeInput: {
          mediaChunks: [{ mimeType: `audio/pcm;rate=${rate}`, data: payload.data }],
        },
      });
    } else if (payload.type === "text" && payload.text) {
      upstreamMsg = JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: String(payload.text) }] }],
          turnComplete: true,
        },
      });
    }

    if (!upstreamMsg) return;
    if (upstreamReady && upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.send(upstreamMsg);
    } else {
      pendingClientMessages.push(upstreamMsg);
    }
  });

  clientWs.on("close", () => {
    if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
      upstreamWs.close();
    }
  });
}

module.exports = { attachLiveWebSocketProxy };
