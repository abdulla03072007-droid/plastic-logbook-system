import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import Toast from "../components/Toast";
import useToast from "../components/useToast";
import { UserIcon, LogOutIcon } from "../components/Icons";
import { authAPI } from "../services/api";
import { validateEmail, validateMeaningfulText, validateMobileNumber, validateUpiId } from "../utils/validation";
import "../styles/Common.css";

function Profile() {
  const navigate = useNavigate();
  const adminData = (() => {
    try { return JSON.parse(localStorage.getItem("admin") || "{}"); } catch { return {}; }
  })();
  const [formData, setFormData] = useState({
    username: adminData.username || "",
    email: adminData.email || "",
    shopName: adminData.shopName || "",
    phoneNumber: adminData.phoneNumber || "",
    shopAddress: adminData.shopAddress || "",
    gstin: adminData.gstin || "",
    upiId: adminData.upiId || "",
    password: "",
    confirmPassword: ""
  });
  const [loading, setLoading] = useState(false);
  const { toasts, addToast, removeToast } = useToast();

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("admin");
    try { sessionStorage.removeItem("activeTenant"); } catch {}
    navigate("/login", { replace: true });
  };

  useEffect(() => {
    authAPI.getMe()
      .then((res) => {
        const a = res.data?.admin;
        if (!a) return;
        localStorage.setItem("admin", JSON.stringify(a));
        setFormData((prev) => ({
          ...prev,
          username: a.username || prev.username,
          email: a.email || "",
          shopName: a.shopName || "",
          phoneNumber: a.phoneNumber || "",
          shopAddress: a.shopAddress || "",
          gstin: a.gstin || "",
          upiId: a.upiId || "",
        }));
      })
      .catch(() => {});
  }, []);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const userCheck = validateMeaningfulText(formData.username, "Username", { minLen: 3, minLetters: 2 });
    if (!userCheck.valid) { addToast(userCheck.message, "error"); return; }

    const emailCheck = validateEmail(formData.email, { required: false });
    if (!emailCheck.valid) { addToast(emailCheck.message, "error"); return; }

    const shopCheck = validateMeaningfulText(formData.shopName, "Shop name", { minLen: 2, minLetters: 2, allowEmpty: true });
    if (!shopCheck.valid) { addToast(shopCheck.message, "error"); return; }

    let normalizedPhone = "";
    if (String(formData.phoneNumber || "").trim()) {
      const phoneCheck = validateMobileNumber(formData.phoneNumber);
      if (!phoneCheck.valid) { addToast(phoneCheck.message, "error"); return; }
      normalizedPhone = phoneCheck.value;
    }

    const addrCheck = validateMeaningfulText(formData.shopAddress, "Shop address", { minLen: 3, minLetters: 2, allowEmpty: true });
    if (!addrCheck.valid) { addToast(addrCheck.message, "error"); return; }

    const cleanGstin = String(formData.gstin || "").trim().toUpperCase();
    if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
      addToast("Enter a valid 15-character GSTIN or leave blank.", "error");
      return;
    }

    const upiCheck = validateUpiId(formData.upiId, { required: false });
    if (!upiCheck.valid) { addToast(upiCheck.message, "error"); return; }

    if (formData.password && formData.password !== formData.confirmPassword) {
      addToast("Passwords do not match", "error");
      return;
    }

    setLoading(true);
    const updateData = {
      username: userCheck.value,
      email: emailCheck.value,
      shopName: shopCheck.value,
      phoneNumber: normalizedPhone,
      shopAddress: addrCheck.value,
      gstin: cleanGstin,
      upiId: upiCheck.value,
    };
    if (formData.password) {
      updateData.password = formData.password;
    }
    try {
      const res = await authAPI.updateProfile(updateData);
      localStorage.setItem("admin", JSON.stringify(res.data.admin));
      addToast("Profile & business settings updated!", "success");
      setFormData((prev) => ({
        ...prev,
        phoneNumber: normalizedPhone,
        gstin: cleanGstin,
        upiId: upiCheck.value,
        password: "",
        confirmPassword: "",
      }));
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to update profile", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="layout">
      <Sidebar />
      <Toast toasts={toasts} removeToast={removeToast} />
      <div className="main-content">
        <div className="container-fluid">
          <PageHeader
            title="My Profile & Store Settings"
            subtitle="Manage account credentials, store details, and UPI ID for customer invoices"
            icon={<UserIcon size={20} />}
          />

          <div className="profile-grid">
            <div className="card-panel" style={{ textAlign: "center" }}>
              <div style={{
                width: 76, height: 76, borderRadius: "50%",
                background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
                color: "#fff", fontSize: 28, fontWeight: 800,
                display: "flex", alignItems: "center", justifyContent: "center",
                margin: "0 auto 14px",
                boxShadow: "0 10px 24px rgba(99, 102, 241, 0.28)",
                textTransform: "uppercase"
              }}>
                {(formData.username || adminData.username || "A").slice(0, 2)}
              </div>
              <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 800, color: "var(--text-primary)" }}>
                {formData.shopName || formData.username || adminData.username || "Admin"}
              </h3>
              <p style={{ margin: "0 0 8px", fontSize: 13, color: "var(--text-secondary)" }}>
                {formData.email || adminData.email || "No email set"}
              </p>
              {formData.upiId && (
                <p style={{ margin: "0 0 12px", fontSize: 12, fontWeight: 700, color: "#4f46e5" }}>
                  UPI: {formData.upiId}
                </p>
              )}
              <span className="badge badge-info">
                {adminData.isSuperAdmin ? "Super Admin" : "Store Admin"}
              </span>

              <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--card-border)" }}>
                <button
                  type="button"
                  className="btn btn-danger btn-full"
                  onClick={handleLogout}
                  style={{ minHeight: 42, justifyContent: "center" }}
                >
                  <LogOutIcon size={15} />
                  <span>Logout</span>
                </button>
              </div>
            </div>

            <div className="form-card">
              <h3>Account &amp; Store Business Details</h3>
              <form onSubmit={handleSubmit}>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Username</label>
                    <input
                      name="username"
                      value={formData.username}
                      onChange={handleChange}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label>Email Address</label>
                    <input
                      name="email"
                      type="email"
                      value={formData.email}
                      onChange={handleChange}
                      placeholder="owner@yourshop.com"
                    />
                  </div>
                </div>

                <hr style={{ margin: "16px 0", border: "none", borderTop: "1px solid var(--card-border)" }} />
                <h4 style={{ margin: "0 0 12px", fontSize: 14, color: "#0f172a" }}>Store Info &amp; UPI (Shown on Receipts &amp; Reminders)</h4>

                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Store / Business Name</label>
                    <input
                      name="shopName"
                      value={formData.shopName}
                      onChange={handleChange}
                      placeholder="e.g. Sri Murugan Traders"
                    />
                  </div>
                  <div className="form-group">
                    <label>Store Mobile (10 digits)</label>
                    <input
                      name="phoneNumber"
                      type="tel"
                      maxLength={14}
                      value={formData.phoneNumber}
                      onChange={handleChange}
                      placeholder="e.g. 9840123456"
                    />
                  </div>
                  <div className="form-group">
                    <label>Store UPI ID (for Payments &amp; WhatsApp)</label>
                    <input
                      name="upiId"
                      value={formData.upiId}
                      onChange={handleChange}
                      placeholder="e.g. muruganshop@okicici"
                    />
                  </div>
                  <div className="form-group">
                    <label>GSTIN (Optional)</label>
                    <input
                      name="gstin"
                      maxLength={15}
                      value={formData.gstin}
                      onChange={handleChange}
                      placeholder="e.g. 33AABCU9603R1ZM"
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>Store Address</label>
                  <input
                    name="shopAddress"
                    value={formData.shopAddress}
                    onChange={handleChange}
                    placeholder="Street, Area, City"
                  />
                </div>

                <hr style={{ margin: "18px 0", border: "none", borderTop: "1px solid var(--card-border)" }} />
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>New Password (optional)</label>
                    <input
                      name="password"
                      type="password"
                      value={formData.password}
                      onChange={handleChange}
                      placeholder="••••••••"
                    />
                  </div>
                  <div className="form-group">
                    <label>Confirm New Password</label>
                    <input
                      name="confirmPassword"
                      type="password"
                      value={formData.confirmPassword}
                      onChange={handleChange}
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={loading}
                  >
                    {loading ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Profile;
