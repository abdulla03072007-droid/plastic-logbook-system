import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import Toast from "../components/Toast";
import useToast from "../components/useToast";
import { UsersIcon, PhoneIcon, MapPinIcon, StoreIcon, EditIcon, TrashIcon, PlusIcon, AlertTriangleIcon, CameraIcon, CreditCardIcon, DownloadIcon, FileTextIcon, XIcon } from "../components/Icons";
import { customerAPI, paymentAPI } from "../services/api";
import { validateMobileNumber, validateMeaningfulText } from "../utils/validation";
import "../styles/Common.css";

const EMPTY_FORM = {
  customerName: "",
  shopName:     "",
  phoneNumber:  "",
  address:      "",
  profileImage: "",
};

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #6366f1, #8b5cf6)",
  "linear-gradient(135deg, #ec4899, #f43f5e)",
  "linear-gradient(135deg, #f59e0b, #f97316)",
  "linear-gradient(135deg, #10b981, #059669)",
  "linear-gradient(135deg, #3b82f6, #2563eb)",
  "linear-gradient(135deg, #14b8a6, #0ea5e9)",
  "linear-gradient(135deg, #a855f7, #ec4899)",
  "linear-gradient(135deg, #84cc16, #16a34a)",
  "linear-gradient(135deg, #f43f5e, #fb923c)",
  "linear-gradient(135deg, #0ea5e9, #6366f1)",
];

function Customers() {
  const [formData,  setFormData]  = useState(EMPTY_FORM);
  const [customers, setCustomers] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [search,    setSearch]    = useState(() => new URLSearchParams(window.location.search).get("search") || "");
  const [dueFilter, setDueFilter] = useState("all");
  const [deleteId,  setDeleteId]  = useState(null);
  const [passbookCustomer, setPassbookCustomer] = useState(null);
  const [passbookTxns, setPassbookTxns] = useState([]);
  const [passbookLoading, setPassbookLoading] = useState(false);
  const { toasts, addToast, removeToast } = useToast();

  const fetchCustomers = useCallback(async () => {
    try {
      const res = await customerAPI.getAllCustomers(search);
      setCustomers(Array.isArray(res.data.customers) ? res.data.customers : (Array.isArray(res.data) ? res.data : []));
    } catch (err) {
      console.error(err);
      setCustomers([]);
    }
  }, [search]);

  useEffect(() => {
    fetchCustomers();
    const onRefresh = () => fetchCustomers();
    window.addEventListener("smartlogbook:data-changed", onRefresh);
    return () => window.removeEventListener("smartlogbook:data-changed", onRefresh);
  }, [fetchCustomers]);

  useEffect(() => {
    const onExternalRefresh = () => fetchCustomers();
    window.addEventListener("smartlogbook:data-changed", onExternalRefresh);
    return () => window.removeEventListener("smartlogbook:data-changed", onExternalRefresh);
  }, [fetchCustomers]);

  // ── Register voice-control globals ──────────────────────
  useEffect(() => {
    window.__voiceFillCustomer = (data) => {
      setFormData(prev => ({
        ...prev,
        customerName: data.customerName || prev.customerName,
        shopName:     data.shopName     || prev.shopName,
        phoneNumber:  data.phoneNumber  || prev.phoneNumber,
        address:      data.address      || prev.address,
      }));
    };
    window.__voiceSubmitCustomer = () => {
      document.getElementById("customer-submit-btn")?.click();
    };
    window.__voiceSetSearch = (q) => setSearch(q);

    return () => {
      delete window.__voiceFillCustomer;
      delete window.__voiceSubmitCustomer;
      delete window.__voiceSetSearch;
    };
  }, []);

  const handleChange = (e) =>
    setFormData({ ...formData, [e.target.name]: e.target.value });

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      addToast("Image must be under 2MB.", "warning");
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setFormData(prev => ({ ...prev, profileImage: reader.result }));
    };
    reader.readAsDataURL(file);
  };

  const clearForm = () => {
    setFormData(EMPTY_FORM);
    setEditingId(null);
  };

  const handleSubmit = async () => {
    const { customerName, shopName, phoneNumber, address } = formData;
    const nameCheck = validateMeaningfulText(customerName, "Customer name", { minLen: 2, minLetters: 2 });
    if (!nameCheck.valid) { addToast(nameCheck.message, "warning"); return; }
    const shopCheck = validateMeaningfulText(shopName, "Shop name", { minLen: 2, minLetters: 2 });
    if (!shopCheck.valid) { addToast(shopCheck.message, "warning"); return; }
    const phoneCheck = validateMobileNumber(phoneNumber);
    if (!phoneCheck.valid) { addToast(phoneCheck.message, "warning"); return; }
    const addrCheck = validateMeaningfulText(address, "Address", { minLen: 3, minLetters: 2 });
    if (!addrCheck.valid) { addToast(addrCheck.message, "warning"); return; }

    const cleanedPayload = {
      ...formData,
      customerName: nameCheck.value,
      shopName: shopCheck.value,
      phoneNumber: phoneCheck.value,
      address: addrCheck.value,
    };

    try {
      if (editingId) {
        await customerAPI.updateCustomer(editingId, cleanedPayload);
        addToast("Customer updated successfully!", "success");
      } else {
        await customerAPI.createCustomer(cleanedPayload);
        addToast("Customer added successfully!", "success");
      }
      clearForm();
      fetchCustomers();
    } catch (err) {
      addToast(err.response?.data?.message || "Operation failed.", "error");
    }
  };

  const handleEdit = (c) => {
    setFormData({
      customerName: c.customerName || "",
      shopName:     c.shopName     || "",
      phoneNumber:  c.phoneNumber  || "",
      address:      c.address      || "",
      profileImage: c.profileImage || "",
    });
    setEditingId(c._id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const confirmDelete = async () => {
    try {
      await customerAPI.deleteCustomer(deleteId);
      addToast("Customer deleted.", "success");
      setDeleteId(null);
      fetchCustomers();
    } catch {
      addToast("Delete failed.", "error");
      setDeleteId(null);
    }
  };

  const getInitials = (name = "") =>
    name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

  const getAvatarGradient = (name = "") =>
    AVATAR_GRADIENTS[name.charCodeAt(0) % AVATAR_GRADIENTS.length];

  const filtered = customers.filter(c => {
    const matchesSearch = !search ||
      c.customerName?.toLowerCase().includes(search.toLowerCase()) ||
      c.shopName?.toLowerCase().includes(search.toLowerCase()) ||
      c.phoneNumber?.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (dueFilter === "pending") return Number(c.totalDue || 0) > 0;
    if (dueFilter === "settled") return Number(c.totalDue || 0) <= 0;
    return true;
  });

  const handleExportCustomersCsv = () => {
    const headers = ["Customer Name", "Shop Name", "Phone Number", "Address", "Total Due"];
    const escapeCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = filtered.map((c) => [
      escapeCell(c.customerName),
      escapeCell(c.shopName || ""),
      escapeCell(c.phoneNumber || ""),
      escapeCell(c.address || ""),
      Number(c.totalDue || 0),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Customers_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    addToast("Exported customers CSV!", "success");
  };

  const openPassbookDrawer = async (customer) => {
    setPassbookCustomer(customer);
    setPassbookTxns([]);
    setPassbookLoading(true);
    try {
      const res = await paymentAPI.getAllPayments(customer.customerName);
      const list = Array.isArray(res.data?.payments) ? res.data.payments : (Array.isArray(res.data) ? res.data : []);
      setPassbookTxns(list.filter((p) => String(p.customerId || "") === String(customer._id || "")));
    } catch {
      setPassbookTxns([]);
    } finally {
      setPassbookLoading(false);
    }
  };

  return (
    <div className="layout">
      <Sidebar />
      <Toast toasts={toasts} removeToast={removeToast} />

      <div className="main-content">
        <div className="container-fluid">
          <PageHeader
            title="Customers"
            subtitle="Manage your customer directory, shops, and contact records"
            icon={<UsersIcon size={20} />}
            search={search}
            setSearch={setSearch}
            placeholder="Search by name or shop..."
          />

          <div className="page-body">
            {/* ── ADD / EDIT FORM ─────────────────────────────── */}
            <div className="form-card">
              {/* Live Avatar Preview */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginBottom: 24 }}>
                {/* Clickable avatar = file upload trigger */}
                <label htmlFor="profile-image-input" style={{ cursor: 'pointer', flexShrink: 0, position: 'relative' }}>
                  <div style={{
                    width: 64, height: 64, borderRadius: '50%',
                    background: formData.profileImage
                      ? 'transparent'
                      : (formData.customerName
                        ? getAvatarGradient(formData.customerName)
                        : 'linear-gradient(135deg, #e2e8f0, #cbd5e1)'),
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'white', fontWeight: 900, fontSize: 22,
                    boxShadow: '0 8px 20px rgba(0,0,0,0.15)',
                    border: '3px solid white', flexShrink: 0,
                    overflow: 'hidden', transition: 'box-shadow 0.2s'
                  }}>
                    {formData.profileImage
                      ? <img src={formData.profileImage} alt="preview"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : (formData.customerName ? getInitials(formData.customerName) : "?")
                    }
                  </div>
                  {/* Camera icon overlay */}
                  <div style={{
                    position: 'absolute', bottom: 0, right: 0,
                    width: 24, height: 24, borderRadius: '50%',
                    background: '#4f46e5', border: '2px solid white',
                    color: '#ffffff',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}><CameraIcon size={12} /></div>
                </label>
                <input
                  id="profile-image-input"
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleImageChange}
                />
                <div>
                  <h3 style={{ margin: 0, paddingBottom: 0, borderBottom: "none", color: '#0f172a', fontWeight: 700, fontSize: '1.05rem' }}>
                    {editingId ? "Edit Customer" : "Add New Customer"}
                  </h3>
                  <p style={{ margin: '3px 0 0', color: '#64748b', fontSize: 12.5 }}>
                    {formData.customerName || "Fill in the details below"}
                  </p>
                  {!formData.profileImage && (
                    <p style={{ margin: '2px 0 0', color: '#6366f1', fontSize: 11.5, fontWeight: 500 }}>
                      Click avatar to upload photo
                    </p>
                  )}
                  {formData.profileImage && (
                    <button
                      onClick={() => setFormData(prev => ({ ...prev, profileImage: "" }))}
                      style={{
                        marginTop: 4, background: 'none', border: 'none',
                        color: '#e11d48', fontSize: 11, cursor: 'pointer', padding: 0
                      }}
                    >
                      ✕ Remove photo
                    </button>
                  )}
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Customer Name</label>
                  <input name="customerName" placeholder="Full name" value={formData.customerName} onChange={handleChange} />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Shop Name</label>
                  <input name="shopName" placeholder="Shop / business name" value={formData.shopName} onChange={handleChange} />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Mobile Number (10 digits)</label>
                  <input
                    name="phoneNumber"
                    type="tel"
                    maxLength={14}
                    placeholder="e.g. 9840123456"
                    value={formData.phoneNumber}
                    onChange={handleChange}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Address</label>
                  <input name="address" placeholder="City / area" value={formData.address} onChange={handleChange} />
                </div>
              </div>

              <div className="form-actions" style={{ marginTop: 20 }}>
                <button id="customer-submit-btn" className="btn btn-primary" onClick={handleSubmit}>
                  {editingId ? "Save Changes" : <><PlusIcon size={15} /> Add Customer</>}
                </button>
                {editingId && (
                  <button className="btn btn-secondary" onClick={clearForm}>Cancel</button>
                )}
              </div>
            </div>

            {/* ── CUSTOMER PROFILE CARDS ───────────────────────── */}
            <div className="list-card">
              <div className="list-card-header" style={{ flexWrap: "wrap", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h3 style={{ margin: 0, color: '#0f172a', fontWeight: 700, fontSize: '1.05rem' }}>
                    All Customers
                  </h3>
                  <span className="badge badge-info">
                    {filtered.length} total
                  </span>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {[
                    { id: "all", label: "All" },
                    { id: "pending", label: "Pending Dues" },
                    { id: "settled", label: "Settled" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      className={`btn btn-sm ${dueFilter === tab.id ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => setDueFilter(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleExportCustomersCsv}
                    disabled={filtered.length === 0}
                  >
                    <DownloadIcon size={13} /> CSV
                  </button>
                </div>
              </div>

              {filtered.length === 0 ? (
                <div className="empty-state" style={{ padding: '60px 20px' }}>
                  <div className="empty-icon" style={{ color: "#94a3b8" }}><UsersIcon size={36} /></div>
                  <p>No customers found</p>
                </div>
              ) : (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(265px, 1fr))',
                  gap: 16, padding: 20
                }}>
                  {filtered.map((item) => (
                    <div key={item._id} className={`customer-card${editingId === item._id ? " is-editing" : ""}`}>
                      {/* Gradient top strip */}
                      <div style={{
                        height: 4,
                        background: getAvatarGradient(item.customerName),
                      }} />

                      <div style={{ padding: '18px 18px 16px' }}>
                        {/* Avatar + Name */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                          <div style={{
                            width: 48, height: 48, borderRadius: '50%',
                            background: item.profileImage ? 'transparent' : getAvatarGradient(item.customerName),
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            color: 'white', fontWeight: 800, fontSize: 16,
                            border: '2px solid white', flexShrink: 0,
                            overflow: 'hidden', boxShadow: '0 2px 8px rgba(15,23,42,0.12)'
                          }}>
                            {item.profileImage
                              ? <img src={item.profileImage} alt={item.customerName}
                                  style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              : getInitials(item.customerName)
                            }
                          </div>
                          <div style={{ overflow: 'hidden', flex: 1 }}>
                            <div style={{
                              fontWeight: 700, color: '#0f172a',
                              fontSize: '0.96rem', whiteSpace: 'nowrap',
                              overflow: 'hidden', textOverflow: 'ellipsis'
                            }}>
                              {item.customerName}
                            </div>
                            <div style={{
                              fontSize: 12, color: '#4f46e5',
                              fontWeight: 600, marginTop: 2,
                              display: 'flex', alignItems: 'center', gap: 4,
                              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                            }}>
                              <StoreIcon size={12} />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.shopName || "—"}</span>
                            </div>
                          </div>
                          <span className={`badge num-cell ${Number(item.totalDue || 0) > 0 ? "badge-warning" : "badge-success"}`}>
                            {Number(item.totalDue || 0) > 0
                              ? `Due ₹${Number(item.totalDue).toLocaleString("en-IN")}`
                              : "Settled"}
                          </span>
                        </div>

                        {/* Info Pills */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                          <div style={{
                            display: 'flex', alignItems: 'center', gap: 8,
                            background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: 8, padding: '7px 10px'
                          }}>
                            <PhoneIcon size={13} style={{ color: '#64748b' }} />
                            <span style={{ fontSize: 12.5, color: '#334155', fontWeight: 600 }}>
                              {item.phoneNumber || "No phone"}
                            </span>
                          </div>
                          <div style={{
                            display: 'flex', alignItems: 'center', gap: 8,
                            background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: 8, padding: '7px 10px'
                          }}>
                            <MapPinIcon size={13} style={{ color: '#64748b' }} />
                            <span style={{
                              fontSize: 12.5, color: '#475569', fontWeight: 500,
                              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                            }}>
                              {item.address || "No address"}
                            </span>
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div style={{ display: 'flex', gap: 6, marginTop: 14, flexWrap: 'wrap' }}>
                          {Number(item.totalDue || 0) > 0 && (
                            <Link
                              to={`/payments?search=${encodeURIComponent(item.customerName)}`}
                              className="btn btn-primary btn-sm"
                              style={{ flex: 1, justifyContent: 'center', textDecoration: 'none' }}
                            >
                              <CreditCardIcon size={13} /> Pay
                            </Link>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ flex: 1, justifyContent: 'center' }}
                            onClick={() => openPassbookDrawer(item)}
                            title="View passbook history"
                          >
                            <FileTextIcon size={13} /> Ledger
                          </button>
                          <button
                            className="btn btn-secondary btn-sm"
                            style={{ flex: 1, justifyContent: 'center' }}
                            onClick={() => handleEdit(item)}
                          >
                            <EditIcon size={13} /> Edit
                          </button>
                          <button
                            className="btn btn-danger btn-sm"
                            style={{ flex: 1, justifyContent: 'center' }}
                            onClick={() => setDeleteId(item._id)}
                          >
                            <TrashIcon size={13} /> Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {passbookCustomer && (
        <div className="modal-overlay" onClick={() => setPassbookCustomer(null)}>
          <div className="modal-box" style={{ maxWidth: 640, width: "95%", textAlign: "left" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>{passbookCustomer.customerName} — Passbook</h3>
                <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#64748b" }}>
                  {passbookCustomer.shopName || "—"} • {passbookCustomer.phoneNumber} • Balance:{" "}
                  <strong style={{ color: Number(passbookCustomer.totalDue || 0) > 0 ? "#dc2626" : "#059669" }}>
                    ₹{Number(passbookCustomer.totalDue || 0).toLocaleString("en-IN")}
                  </strong>
                </p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPassbookCustomer(null)}>
                <XIcon size={14} />
              </button>
            </div>

            {passbookLoading ? (
              <p style={{ color: "#64748b", fontSize: 13 }}>Loading ledger...</p>
            ) : passbookTxns.length === 0 ? (
              <p style={{ color: "#64748b", fontSize: 13 }}>No transactions recorded for this customer yet.</p>
            ) : (
              <div style={{ maxHeight: 320, overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: 10 }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Date</th><th>Bill (₹)</th><th>Paid (₹)</th><th>Balance (₹)</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {passbookTxns.map((p) => (
                      <tr key={p._id}>
                        <td>{p.paymentDate}</td>
                        <td className="num-cell">₹{Number(p.totalBill || 0).toLocaleString("en-IN")}</td>
                        <td className="num-cell" style={{ color: "#059669", fontWeight: 700 }}>₹{Number(p.paidAmount || 0).toLocaleString("en-IN")}</td>
                        <td className="num-cell" style={{ fontWeight: 700 }}>₹{Number(p.dueAmount || 0).toLocaleString("en-IN")}</td>
                        <td><span className={`badge ${p.paymentStatus === "Paid" ? "badge-success" : "badge-warning"}`}>{p.paymentStatus}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="modal-actions" style={{ marginTop: 14 }}>
              <Link
                to={`/payments?search=${encodeURIComponent(passbookCustomer.customerName)}`}
                className="btn btn-primary btn-sm"
                style={{ textDecoration: "none" }}
              >
                Open in Payments
              </Link>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPassbookCustomer(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {deleteId && (
        <div className="modal-overlay" onClick={() => setDeleteId(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ color: "#dc2626", marginBottom: 14 }}><AlertTriangleIcon size={32} /></div>
            <h3>Delete Customer?</h3>
            <p>
              This will permanently remove the customer record.
            </p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setDeleteId(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={confirmDelete}>
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Customers;