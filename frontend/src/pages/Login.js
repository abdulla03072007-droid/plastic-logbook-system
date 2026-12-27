import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { authAPI } from "../services/api";
import { CheckIcon } from "../components/Icons";
import "../styles/Login.css";

function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError]       = useState("");
  const [notice, setNotice]     = useState("");
  const [loading, setLoading]   = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [tokenIssued, setTokenIssued] = useState(false);
  const navigate = useNavigate();

  // ── Auto-redirect if already logged in ───────────────────
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      navigate("/dashboard", { replace: true });
      return;
    }
    try {
      if (sessionStorage.getItem("sessionExpired") === "1") {
        sessionStorage.removeItem("sessionExpired");
        setError("Your session expired. Please sign in again.");
      }
    } catch {}
  }, [navigate]);

  // ── Submit handler ────────────────────────────────────────
  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    if (!username || !password) {
      setError("Please enter your username and password.");
      return;
    }

    setLoading(true);
    try {
      const res = await authAPI.login(username, password);

      // Save credentials so ProtectedRoute & Sidebar can use them
      localStorage.setItem("token", res.data.token);
      localStorage.setItem("admin", JSON.stringify(res.data.admin));

      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(
        err.response?.data?.message || "Login failed. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReset = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!username.trim() || !resetEmail.trim()) {
      setError("Enter your username and registered email.");
      return;
    }
    setLoading(true);
    try {
      const res = await authAPI.forgotPassword(username.trim(), resetEmail.trim());
      setTokenIssued(true);
      if (res.data?.resetToken) {
        setResetToken(res.data.resetToken);
      }
      setNotice(res.data?.message || "Reset code generated. Enter your new password below.");
    } catch (err) {
      setError(err.response?.data?.message || "Could not verify account details.");
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteReset = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!resetToken.trim() || newPassword.length < 6) {
      setError("Enter the reset code and a new password (at least 6 characters).");
      return;
    }
    setLoading(true);
    try {
      const res = await authAPI.resetPassword(resetToken.trim(), newPassword);
      setResetMode(false);
      setTokenIssued(false);
      setResetToken("");
      setNewPassword("");
      setPassword("");
      setNotice(res.data?.message || "Password reset successful. Sign in with your new password.");
    } catch (err) {
      setError(err.response?.data?.message || "Could not reset password.");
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
            <h2 className="login-title">{resetMode ? "Reset password" : "Welcome back"}</h2>
            <p className="login-subtitle">
              {resetMode
                ? "Verify your username & registered email to reset your password"
                : "Sign in to your Smart Logbook workspace"}
            </p>
          </div>

          {notice && (
            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#047857", fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
              ✓ {notice}
            </div>
          )}

          {error && (
            <div className="login-error">
              <span>⚠</span> {error}
            </div>
          )}

          {!resetMode ? (
            <form onSubmit={handleLogin} className="login-form">
              <div className="form-group">
                <label htmlFor="username">Username</label>
                <input
                  id="username"
                  type="text"
                  placeholder="Enter your username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                  autoComplete="username"
                />
              </div>

              <div className="form-group">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label htmlFor="password" style={{ marginBottom: 0 }}>Password</label>
                  <button
                    type="button"
                    onClick={() => { setResetMode(true); setError(""); setNotice(""); }}
                    style={{ background: "none", border: "none", color: "var(--primary)", fontSize: 12.5, fontWeight: 600, cursor: "pointer", padding: 0 }}
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  id="password"
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                  autoComplete="current-password"
                />
              </div>

              <button
                id="login-btn"
                type="submit"
                className="login-button"
                disabled={loading}
              >
                {loading ? "Signing in…" : "Sign In →"}
              </button>
            </form>
          ) : !tokenIssued ? (
            <form onSubmit={handleRequestReset} className="login-form">
              <div className="form-group">
                <label htmlFor="reset-username">Username</label>
                <input
                  id="reset-username"
                  type="text"
                  placeholder="Enter your username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={loading}
                />
              </div>
              <div className="form-group">
                <label htmlFor="reset-email">Registered Email</label>
                <input
                  id="reset-email"
                  type="email"
                  placeholder="Enter your registered email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  disabled={loading}
                />
              </div>
              <button type="submit" className="login-button" disabled={loading}>
                {loading ? "Verifying…" : "Get Reset Code →"}
              </button>
              <button
                type="button"
                onClick={() => { setResetMode(false); setError(""); setNotice(""); }}
                style={{ marginTop: 8, width: "100%", background: "none", border: "none", color: "#64748b", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                ← Back to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={handleCompleteReset} className="login-form">
              <div className="form-group">
                <label htmlFor="reset-token">Reset Code</label>
                <input
                  id="reset-token"
                  type="text"
                  placeholder="Paste reset code"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  disabled={loading}
                />
              </div>
              <div className="form-group">
                <label htmlFor="new-password">New Password</label>
                <input
                  id="new-password"
                  type="password"
                  placeholder="At least 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={loading}
                  autoComplete="new-password"
                />
              </div>
              <button type="submit" className="login-button" disabled={loading}>
                {loading ? "Updating…" : "Save New Password →"}
              </button>
              <button
                type="button"
                onClick={() => { setTokenIssued(false); setResetMode(false); setError(""); setNotice(""); }}
                style={{ marginTop: 8, width: "100%", background: "none", border: "none", color: "#64748b", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          <p className="login-footer" style={{ marginTop: "20px" }}>
            Don&apos;t have an account? <Link to="/register" style={{ color: "var(--primary)", fontWeight: "600" }}>Register</Link>
            {" • "}
            <Link to="/" style={{ color: "#64748b", fontWeight: "600" }}>Home</Link>
          </p>
          <p className="login-footer" style={{ marginTop: "10px" }}>Smart Logbook System © 2025</p>
        </div>
      </div>
    </div>
  );
}

export default Login;