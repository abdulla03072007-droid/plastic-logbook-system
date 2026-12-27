/**
 * app.js - Express app without server.listen()
 * This is used by tests so they can pass the app to supertest
 * without binding to a real port.
 */
const express = require('express');
const cors = require('cors');
const path = require('path');
const { securityHeaders, buildCorsOptions, createRateLimiter } = require('./middleware/security');
const productRoutes = require('./routes/productRoutes');
const authRoutes = require('./routes/authRoutes');
const customerRoutes = require('./routes/customerRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const reportRoutes = require('./routes/reportRoutes');
const superAdminRoutes = require('./routes/superAdminRoutes');
const aiRoutes = require('./routes/aiRoutes');

const app = express();

app.disable('x-powered-by');

// Security & Core Middleware
app.use(securityHeaders);
app.use(cors(buildCorsOptions()));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
app.use('/api/', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 600, keyPrefix: 'api' }));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/superadmin', superAdminRoutes);
app.use('/api/ai', aiRoutes);

// ── API 404 handler ───────────────────────────────────────────────────────────
// Any /api/* route that didn't match above → return JSON 404
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'Route not found' });
  }
  next();
});

// ── Serve React frontend in production ───────────────────────────────────────
const frontendBuild = path.join(__dirname, '..', 'frontend', 'build');
app.use(express.static(frontendBuild));

// All non-API routes → serve React's index.html (lets React Router handle them)
// Note: Express 5 does not support bare '*' — use regex instead
app.get(/(.*)/, (req, res) => {
  res.sendFile(path.join(frontendBuild, 'index.html'));
});
// ─────────────────────────────────────────────────────────────────────────────

module.exports = app;
