import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { authAPI } from "../services/api";
import { CheckIcon } from "../components/Icons";
import { validateEmail, validateMeaningfulText } from "../utils/validation";
import "../styles/Login.css";

function Register() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail]       = useState("");
  const [error, setError]       = useState("");
  const [loading, setLoading]   = useState(false);
  const navigate = useNavigate();

  // ── Auto-redirect if already logged in ───────────────────
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      navigate("/dashboard", { replace: true });
    }
  }, [navigate]);

  // ── Submit handler ────────────────────────────────────────
  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");

    const userCheck = validateMeaningfulText(username, "Username", { minLen: 3, minLetters: 2 });
    if (!userCheck.valid) { setError(userCheck.message); return; }
    if (!password || password.length < 6) { setError("Password must be at least 6 characters."); return; }
    const emailCheck = validateEmail(email, { required: true });
    if (!emailCheck.valid) { setError(emailCheck.message); return; }

    setLoading(true);
    try {
      const res = await authAPI.register(userCheck.value, password, emailCheck.value);

      // Save credentials so ProtectedRoute & Sidebar can use them
      localStorage.setItem("token", res.data.token);
      localStorage.setItem("admin", JSON.stringify(res.data.admin));

      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err.response?.data?.message || "Registration failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">

      {/* ── Left: Branding ─────────────────────────────── */}
      <div className="login-branding">
        <div className="login-brand-content">
          <div className="login-logo-container" style={{ 
            background: 'white', 
            padding: '12px', 
            borderRadius: '20px', 
            display: 'inline-flex', 
            marginBottom: '20px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.1)'
          }}>
            <img src="/logo_premium.png?v=3" alt="Smart Logbook" style={{ width: '60px', height: '60px' }} />
          </div>
          <h1 className="login-brand-title">Smart&nbsp;Logbook</h1>
          <p className="login-brand-desc">
            An all-in-one business management ecosystem built for
            all types of stores &amp; wholesalers — manage any product
            inventory, customers, and financial collections with ease.
          </p>
          <div className="login-features">
            <div className="login-feature"><span className="login-feature-dot"><CheckIcon size={14} /></span> Product Inventory &amp; Low-Stock Alerts</div>
            <div className="login-feature"><span className="login-feature-dot"><CheckIcon size={14} /></span> Customer Directory &amp; Balance Ledger</div>
            <div className="login-feature"><span className="login-feature-dot"><CheckIcon size={14} /></span> Instant Payment Receipts &amp; Purchase PDF</div>
            <div className="login-feature"><span className="login-feature-dot"><CheckIcon size={14} /></span> Bilingual Voice &amp; Text AI Assistant</div>
          </div>
        </div>
      </div>

      {/* ── Right: Form ────────────────────────────────── */}
      <div className="login-form-panel">
        <div className="login-box">
          <div className="login-header">
            <h2 className="login-title">Create account</h2>
            <p className="login-subtitle">Set up your Smart Logbook admin workspace</p>
          </div>

          {error && (
            <div className="login-error">
              <span>⚠</span> {error}
            </div>
          )}

          <form onSubmit={handleRegister} className="login-form">
            <div className="form-group">
              <label htmlFor="username">Username</label>
              <input
                id="username"
                type="text"
                placeholder="Choose a username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={loading}
                autoComplete="username"
              />
            </div>

            <div className="form-group">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                autoComplete="email"
              />
            </div>

            <div className="form-group">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                placeholder="Choose a strong password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                autoComplete="new-password"
              />
            </div>

            <button
              id="register-btn"
              type="submit"
              className="login-button"
              disabled={loading}
            >
              {loading ? "Creating account…" : "Register →"}
            </button>
          </form>

          <p className="login-footer" style={{ marginTop: "20px" }}>
            Already have an account? <Link to="/login" style={{ color: "var(--primary)", fontWeight: "600" }}>Sign In</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default Register;
