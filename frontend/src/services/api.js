import axios from "axios";

// Detect if running on a mobile device (Capacitor)
const isMobile = window.location.protocol === 'capacitor:';

// Replace the URL below with your ACTUAL Render backend URL
const RENDER_URL = "https://plastic-logbook-system.onrender.com/api";

const API_BASE_URL = process.env.REACT_APP_API_URL || 
                     (isMobile ? RENDER_URL : (process.env.NODE_ENV === 'production' ? '/api' : 'http://localhost:5000/api'));

// Create axios instance
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json"
  }
});

// Add token & active Super Admin store context to requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  try {
    const rawTenant = sessionStorage.getItem("activeTenant");
    if (rawTenant && !String(config.url || "").startsWith("/superadmin")) {
      const tenant = JSON.parse(rawTenant);
      if (tenant?.id) {
        config.headers["x-tenant-id"] = tenant.id;
      }
    }
  } catch {}
  return config;
});

// Handle response errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem("token");
      localStorage.removeItem("admin");
      try {
        if (window.location.pathname !== "/login" && window.location.pathname !== "/") {
          sessionStorage.setItem("sessionExpired", "1");
        }
      } catch {}
      window.location.href = "/login";
    }
    return Promise.reject(error);
  }
);

// ==================== AUTH ENDPOINTS ====================
export const authAPI = {
  login: (username, password) =>
    api.post("/auth/login", { username, password }),
  register: (username, password, email) =>
    api.post("/auth/register", { username, password, email }),
  forgotPassword: (username, email) =>
    api.post("/auth/forgot-password", { username, email }),
  resetPassword: (token, newPassword) =>
    api.post("/auth/reset-password", { token, newPassword }),
  getMe: () => api.get("/auth/me"),
  updateProfile: (data) => api.put("/auth/profile", data)
};

// ==================== PRODUCT ENDPOINTS ====================
export const productAPI = {
  createProduct: (data) => api.post("/products/add", data),
  bulkImport: (products) => api.post("/products/bulk-import", { products }),
  getAllProducts: (search = "") =>
    api.get("/products", { params: { search } }),
  getProductById: (id) => api.get(`/products/${id}`),
  updateProduct: (id, data) => api.put(`/products/update/${id}`, data),
  deleteProduct: (id) => api.delete(`/products/delete/${id}`)
};

// ==================== CUSTOMER ENDPOINTS ====================
export const customerAPI = {
  createCustomer: (data) => api.post("/customers/add", data),
  getAllCustomers: (search = "") =>
    api.get("/customers", { params: { search } }),
  getCustomerById: (id) => api.get(`/customers/${id}`),
  updateCustomer: (id, data) => api.put(`/customers/update/${id}`, data),
  deleteCustomer: (id) => api.delete(`/customers/delete/${id}`)
};

// ==================== PAYMENT ENDPOINTS ====================
export const paymentAPI = {
  createPayment: (data) => api.post("/payments/add", data),
  getAllPayments: (search = "", status = "") =>
    api.get("/payments", { params: { search, status } }),
  getPaymentById: (id) => api.get(`/payments/${id}`),
  updatePayment: (id, data) => api.put(`/payments/update/${id}`, data),
  deletePayment: (id) => api.delete(`/payments/delete/${id}`)
};

// ==================== PURCHASE ENDPOINTS ====================
export const purchaseAPI = {
  addPurchase: (data) => api.post("/purchases/add", data),
  scanBill: (imageBase64, mimeType) => api.post("/purchases/scan-bill", { imageBase64, mimeType }),
  getPurchases: () => api.get("/purchases"),
  payDue: (id, amount) => api.post(`/purchases/${id}/pay`, { amount }),
  updatePurchase: (id, data) => api.put(`/purchases/update/${id}`, data),
  deletePurchase: (id) => api.delete(`/purchases/delete/${id}`)
};

// ==================== REPORT ENDPOINTS ====================
export const reportAPI = {
  getDailySalesReport: () => api.get("/reports/daily-sales"),
  getMonthlySalesReport: () => api.get("/reports/monthly-sales"),
  getCreditPendingReport: () => api.get("/reports/credit-pending"),
  getDashboardStats: () => api.get("/reports/dashboard-stats"),
  getAnalytics: () => api.get("/reports/analytics"),
};

// ==================== SUPER ADMIN ENDPOINTS ====================
export const superAdminAPI = {
  getTenants: () => api.get("/superadmin/tenants"),
  getTenantOverview: (id) => api.get(`/superadmin/tenants/${id}/overview`),
  resetTenantPassword: (id, newPassword) => api.put(`/superadmin/tenants/${id}/password`, { newPassword }),
  setupSuperAdmin: () => api.put("/superadmin/setup"),
  deleteTenant: (id) => api.delete(`/superadmin/tenants/${id}`)
};

// ==================== AI ASSISTANT ENDPOINTS ====================
export const aiAPI = {
  chat: (message, sessionId, language) =>
    api.post("/ai/chat", { message, sessionId, language }),
  getConversation: () => api.get("/ai/conversation"),
  getSession: (sessionId) => api.get(`/ai/session/${encodeURIComponent(sessionId)}`),
  clearConversation: () => api.delete("/ai/conversation"),
  clearSession: (sessionId) => api.delete(`/ai/session/${encodeURIComponent(sessionId)}`),
  getMemories: () => api.get("/ai/memories"),
  addMemory: (key, value, category) =>
    api.post("/ai/memories", { key, value, category }),
  toggleMemory: (id, isEnabled) =>
    api.patch(`/ai/memories/${id}`, { isEnabled }),
  deleteMemory: (id) => api.delete(`/ai/memories/${id}`),
  executeAction: (actionType, details, idempotencyKey) =>
    api.post("/ai/execute-action", { actionType, details, idempotencyKey }),
};

export default api;
