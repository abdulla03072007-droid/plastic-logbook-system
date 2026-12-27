// ── Force Google DNS & IPv4-first (resolves MongoDB Atlas SRV & NAT64 seamlessly) ──
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['8.8.8.8', '8.8.4.4']);
// ─────────────────────────────────────────────────────────────────────────────

const http = require('http');
const app = require('./app');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const { attachLiveWebSocketProxy } = require('./services/liveProxyService');

dotenv.config({ path: path.join(__dirname, '.env') });

const PORT = process.env.PORT || 5000;

// ── Create HTTP server from Express app ────────────────────────────────────────
const httpServer = http.createServer(app);
attachLiveWebSocketProxy(httpServer);

// ── Start HTTP server ─────────────────────────────────────────────────────────
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server is live on port ${PORT}`);
  console.log(`🤖 AI Provider: Gemini (${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'})`);
});

// Connect to MongoDB in background
if (!process.env.MONGO_URI) {
  console.error('⚠️ WARNING: MONGO_URI is missing in Environment Variables!');
}

mongoose.connect(process.env.MONGO_URI || '', {
  serverSelectionTimeoutMS: 15000,
  socketTimeoutMS: 45000,
})
.then(() => {
  console.log('✅ MongoDB Connected Successfully');
})
.catch((err) => {
  console.error('❌ MongoDB Connection Error:', err.message);
});
