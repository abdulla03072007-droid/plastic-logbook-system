import React from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate
} from "react-router-dom";

import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import Products from "./pages/Products";
import Customers from "./pages/Customers";
import Payments from "./pages/Payments";
import Reports from "./pages/Reports";
import Purchases from "./pages/Purchases";
import SuperAdminDashboard from "./pages/SuperAdminDashboard";
import Profile from "./pages/Profile";
import GeminiLivePage from "./pages/GeminiLivePage";
import ProtectedRoute from "./components/ProtectedRoute";
import MiniVoiceAssistant from "./components/MiniVoiceAssistant";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public */}
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />

        {/* Protected — requires token in localStorage */}
        <Route path="/dashboard"   element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/products"    element={<ProtectedRoute><Products /></ProtectedRoute>} />
        <Route path="/customers"   element={<ProtectedRoute><Customers /></ProtectedRoute>} />
        <Route path="/payments"    element={<ProtectedRoute><Payments /></ProtectedRoute>} />
        <Route path="/purchases"   element={<ProtectedRoute><Purchases /></ProtectedRoute>} />
        <Route path="/reports"     element={<ProtectedRoute><Reports /></ProtectedRoute>} />
        <Route path="/system-admin" element={<ProtectedRoute><SuperAdminDashboard /></ProtectedRoute>} />
        <Route path="/profile"     element={<ProtectedRoute><Profile /></ProtectedRoute>} />
        <Route path="/gemini-live"     element={<Navigate to="/ai-assistant" replace />} />
        <Route path="/ai-assistant"    element={<ProtectedRoute><GeminiLivePage /></ProtectedRoute>} />

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
      <MiniVoiceAssistant />
    </BrowserRouter>
  );
}

export default App;
