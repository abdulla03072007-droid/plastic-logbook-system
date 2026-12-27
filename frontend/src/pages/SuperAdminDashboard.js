import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import Toast from "../components/Toast";
import { SettingsIcon, EyeIcon, KeyIcon, TrashIcon, AlertTriangleIcon, XIcon, UsersIcon, PackageIcon, CreditCardIcon, ShoppingBagIcon, ArrowRightIcon } from "../components/Icons";
import { superAdminAPI } from "../services/api";
import "../styles/Common.css";
import "../styles/SuperAdminDashboard.css";
import useToast from "../components/useToast";

function SuperAdminDashboard() {
  const navigate = useNavigate();
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [overviewData, setOverviewData] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewTab, setOverviewTab] = useState("products");
  const { toasts, addToast, removeToast } = useToast();

  useEffect(() => {
    fetchTenants();
  }, []);

  const fetchTenants = async () => {
    setLoading(true);
    try {
      const res = await superAdminAPI.getTenants();
      setTenants(res.data.tenants || []);
      setError(null);
    } catch (err) {
      console.error(err);
      if (err.response && err.response.status === 403) {
        setError("Access denied. You do not have Super Admin privileges.");
      } else {
        setError("Failed to fetch tenants.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSetupSuperAdmin = async () => {
    try {
      const res = await superAdminAPI.setupSuperAdmin();
      addToast(res.data.message, "success");

      const adminData = JSON.parse(localStorage.getItem("admin") || "{}");
      adminData.isSuperAdmin = true;
      localStorage.setItem("admin", JSON.stringify(adminData));

      fetchTenants();
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to setup Super Admin", "error");
    }
  };

  const handleOpenOverview = async (tenant) => {
    setOverviewLoading(true);
    setOverviewTab("products");
    setOverviewData({ tenant, loading: true });
    try {
      const res = await superAdminAPI.getTenantOverview(tenant._id);
      setOverviewData(res.data);
    } catch (err) {
      setOverviewData(null);
      addToast(err.response?.data?.message || "Failed to load tenant overview", "error");
    } finally {
      setOverviewLoading(false);
    }
  };

  const handleConfirmResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget || newPassword.trim().length < 6) {
      addToast("Password must be at least 6 characters.", "error");
      return;
    }
    setResetting(true);
    try {
      const res = await superAdminAPI.resetTenantPassword(resetTarget._id, newPassword.trim());
      addToast(res.data.message || "Password reset successfully", "success");
      setResetTarget(null);
      setNewPassword("");
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to reset password", "error");
    } finally {
      setResetting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await superAdminAPI.deleteTenant(deleteTarget._id);
      addToast(res.data.message, "success");
      setDeleteTarget(null);
      fetchTenants();
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to delete tenant", "error");
      setDeleteTarget(null);
    }
  };

  const fmt = (n) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n || 0);

  const handleManageStore = (tenant) => {
    try {
      sessionStorage.setItem("activeTenant", JSON.stringify({ id: tenant._id, username: tenant.username }));
    } catch {}
    navigate("/dashboard");
  };

  const globalTotals = tenants.reduce(
    (acc, t) => ({
      customers: acc.customers + Number(t.stats?.customers || 0),
      products: acc.products + Number(t.stats?.products || 0),
      payments: acc.payments + Number(t.stats?.payments || 0),
      purchases: acc.purchases + Number(t.stats?.purchases || 0),
    }),
    { customers: 0, products: 0, payments: 0, purchases: 0 }
  );

  return (
    <div className="layout">
      <Sidebar />
      <Toast toasts={toasts} removeToast={removeToast} />
      <main className="main-content">
        <div className="container-fluid">
          <PageHeader
            title="System Administration"
            subtitle="Manage registered admins, reset account passwords, and inspect store data"
            icon={<SettingsIcon size={20} />}
            rightElement={
              !JSON.parse(localStorage.getItem("admin") || "{}")?.isSuperAdmin ? (
                <button className="btn btn-primary" onClick={handleSetupSuperAdmin}>
                  Claim Super Admin (Run Once)
                </button>
              ) : null
            }
          />

          {error ? (
            <div className="alert alert-danger">{error}</div>
          ) : loading ? (
            <div className="list-card">
              <div className="loading-state">Loading tenants...</div>
            </div>
          ) : (
            <>
              <div className="stat-grid" style={{ marginBottom: 24 }}>
                <div className="stat-card">
                  <div className="stat-icon indigo"><UsersIcon size={20} /></div>
                  <div className="stat-body">
                    <div className="stat-value">{tenants.length}</div>
                    <div className="stat-label">Registered Stores</div>
                    <div className="stat-sub">{globalTotals.customers} total customers</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon emerald"><PackageIcon size={20} /></div>
                  <div className="stat-body">
                    <div className="stat-value">{globalTotals.products}</div>
                    <div className="stat-label">All Store Products</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon violet"><CreditCardIcon size={20} /></div>
                  <div className="stat-body">
                    <div className="stat-value">{globalTotals.payments}</div>
                    <div className="stat-label">All Payments</div>
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon amber"><ShoppingBagIcon size={20} /></div>
                  <div className="stat-body">
                    <div className="stat-value">{globalTotals.purchases}</div>
                    <div className="stat-label">All Purchases</div>
                  </div>
                </div>
              </div>

              <div className="list-card">
              <div className="list-card-header">
                <h3>Registered Admins ({tenants.length})</h3>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Username</th>
                      <th>Email</th>
                      <th>Joined Date</th>
                      <th>Customers</th>
                      <th>Products</th>
                      <th>Payments</th>
                      <th>Purchases</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tenants.map((tenant) => (
                      <tr key={tenant._id}>
                        <td>
                          <strong>{tenant.username}</strong>
                          {tenant.isSuperAdmin && (
                            <span className="badge badge-success" style={{ marginLeft: "8px" }}>Super Admin</span>
                          )}
                        </td>
                        <td>{tenant.email || "N/A"}</td>
                        <td>{new Date(tenant.createdAt).toLocaleDateString("en-IN")}</td>
                        <td className="num-cell">{tenant.stats?.customers || 0}</td>
                        <td className="num-cell">{tenant.stats?.products || 0}</td>
                        <td className="num-cell">{tenant.stats?.payments || 0}</td>
                        <td className="num-cell">{tenant.stats?.purchases || 0}</td>
                        <td>
                          <span className="badge badge-info">Active</span>
                        </td>
                        <td>
                          <div className="table-actions">
                            {!tenant.isSuperAdmin && (
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() => handleManageStore(tenant)}
                                title="Switch into this store's workspace"
                              >
                                Manage <ArrowRightIcon size={13} />
                              </button>
                            )}
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleOpenOverview(tenant)}
                              title="Inspect store records"
                            >
                              <EyeIcon size={13} /> Inspect
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => { setResetTarget(tenant); setNewPassword(""); }}
                              title="Reset account password"
                            >
                              <KeyIcon size={13} /> Reset Password
                            </button>
                            {!tenant.isSuperAdmin && (
                              <button
                                className="btn btn-danger btn-sm"
                                onClick={() => setDeleteTarget(tenant)}
                                title="Delete tenant"
                              >
                                <TrashIcon size={13} /> Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {tenants.length === 0 && (
                      <tr>
                        <td colSpan="9" style={{ textAlign: "center", padding: 32, color: "var(--text-light)" }}>
                          No tenants found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              </div>
            </>
          )}
        </div>
      </main>

      {/* ── Reset Password Modal ───────────────────────────────── */}
      {resetTarget && (
        <div className="modal-overlay" onClick={() => setResetTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <h3>Reset Password for {resetTarget.username}</h3>
            <p style={{ marginBottom: 16 }}>
              Set a new login password for <strong>{resetTarget.email || resetTarget.username}</strong>.
            </p>
            <form onSubmit={handleConfirmResetPassword}>
              <div className="form-group">
                <label>New Password (min 6 characters)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  minLength={6}
                  required
                  autoFocus
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setResetTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={resetting}>
                  {resetting ? "Saving..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Confirmation Modal ─────────────────────────── */}
      {deleteTarget && (
        <div className="modal-overlay" onClick={() => setDeleteTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ color: "#dc2626", marginBottom: 12 }}><AlertTriangleIcon size={30} /></div>
            <h3>Delete Tenant &ldquo;{deleteTarget.username}&rdquo;?</h3>
            <p>
              All customers, products, payments, purchases, and AI chat history for this account will be permanently deleted.
            </p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleConfirmDelete}>Yes, Delete All Data</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Tenant Store Inspector Modal ──────────────────────── */}
      {overviewData && (
        <div className="modal-overlay" onClick={() => setOverviewData(null)}>
          <div
            className="modal-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 780, width: "94%", maxHeight: "86vh", display: "flex", flexDirection: "column", padding: 24 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0 }}>{overviewData.tenant?.username} — Store Overview</h3>
                <p style={{ margin: "2px 0 0", fontSize: 12.5 }}>
                  {overviewData.tenant?.email || "No email"} • Pending Dues: {fmt(overviewData.summary?.totalPendingDue)}
                </p>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setOverviewData(null)}>
                <XIcon size={14} /> Close
              </button>
            </div>

            {overviewLoading ? (
              <div className="loading-state">Loading store records...</div>
            ) : (
              <>
                <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                  {[
                    { id: "products", label: `Products (${overviewData.products?.length || 0})` },
                    { id: "customers", label: `Customers (${overviewData.customers?.length || 0})` },
                    { id: "payments", label: `Recent Payments (${overviewData.recentPayments?.length || 0})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      className={`btn btn-sm ${overviewTab === tab.id ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => setOverviewTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div style={{ overflow: "auto", flex: 1, border: "1px solid #e2e8f0", borderRadius: 10 }}>
                  {overviewTab === "products" && (
                    <table className="data-table">
                      <thead>
                        <tr><th>Name</th><th>Type</th><th>Size</th><th>Price</th><th>Stock</th></tr>
                      </thead>
                      <tbody>
                        {(overviewData.products || []).map((p) => (
                          <tr key={p._id}>
                            <td><strong>{p.productName}</strong></td>
                            <td>{p.productType || "—"}</td>
                            <td>{p.size || "—"}</td>
                            <td className="num-cell">{fmt(p.price)}</td>
                            <td className="num-cell">{p.stockAvailable}</td>
                          </tr>
                        ))}
                        {(!overviewData.products || overviewData.products.length === 0) && (
                          <tr><td colSpan="5" style={{ textAlign: "center", padding: 20 }}>No products found.</td></tr>
                        )}
                      </tbody>
                    </table>
                  )}

                  {overviewTab === "customers" && (
                    <table className="data-table">
                      <thead>
                        <tr><th>Customer</th><th>Shop</th><th>Phone</th><th>Total Due</th></tr>
                      </thead>
                      <tbody>
                        {(overviewData.customers || []).map((c) => (
                          <tr key={c._id}>
                            <td><strong>{c.customerName}</strong></td>
                            <td>{c.shopName || "—"}</td>
                            <td>{c.phoneNumber || "—"}</td>
                            <td className="num-cell" style={{ color: Number(c.totalDue) > 0 ? "#dc2626" : "#059669", fontWeight: 700 }}>
                              {fmt(c.totalDue)}
                            </td>
                          </tr>
                        ))}
                        {(!overviewData.customers || overviewData.customers.length === 0) && (
                          <tr><td colSpan="4" style={{ textAlign: "center", padding: 20 }}>No customers found.</td></tr>
                        )}
                      </tbody>
                    </table>
                  )}

                  {overviewTab === "payments" && (
                    <table className="data-table">
                      <thead>
                        <tr><th>Customer</th><th>Bill</th><th>Paid</th><th>Due</th><th>Status</th><th>Date</th></tr>
                      </thead>
                      <tbody>
                        {(overviewData.recentPayments || []).map((pay) => (
                          <tr key={pay._id}>
                            <td><strong>{pay.customerName}</strong></td>
                            <td className="num-cell">{fmt(pay.totalBill)}</td>
                            <td className="num-cell" style={{ color: "#059669", fontWeight: 700 }}>{fmt(pay.paidAmount)}</td>
                            <td className="num-cell">{fmt(pay.dueAmount)}</td>
                            <td><span className="badge badge-info">{pay.paymentStatus}</span></td>
                            <td>{pay.paymentDate}</td>
                          </tr>
                        ))}
                        {(!overviewData.recentPayments || overviewData.recentPayments.length === 0) && (
                          <tr><td colSpan="6" style={{ textAlign: "center", padding: 20 }}>No payments found.</td></tr>
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default SuperAdminDashboard;
