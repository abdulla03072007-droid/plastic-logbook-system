import React, { useState, useEffect, useCallback, useRef } from "react";
import { useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import Toast from "../components/Toast";
import useToast from "../components/useToast";
import { ShoppingBagIcon, PlusIcon, EditIcon, TrashIcon, FileTextIcon, XIcon, SearchIcon, CreditCardIcon, CameraIcon } from "../components/Icons";
import { purchaseAPI, productAPI } from "../services/api";
import { validateMeaningfulText } from "../utils/validation";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import "../styles/Common.css";

const getEmptyForm = () => ({
  companyName: "",
  purchaseDate: new Date().toISOString().split("T")[0],
  items: [
    { productId: null, productName: "", quantity: "", price: "" }
  ],
  paidAmount: "",
  syncStock: true,
});

function Purchases() {
  const location = useLocation();
  const [purchases, setPurchases] = useState([]);
  const [products, setProducts] = useState([]);
  const [formData, setFormData] = useState(getEmptyForm());
  const [editingId, setEditingId] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [payModalBill, setPayModalBill] = useState(null);
  const [payAmountInput, setPayAmountInput] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [showDueOnly, setShowDueOnly] = useState(false);
  const [scanningBill, setScanningBill] = useState(false);
  const scanInputRef = useRef(null);
  const { toasts, addToast, removeToast } = useToast();

  const fetchPurchases = useCallback(async () => {
    try {
      const res = await purchaseAPI.getPurchases();
      setPurchases(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const fetchProducts = useCallback(async () => {
    try {
      const res = await productAPI.getAllProducts();
      setProducts(Array.isArray(res.data.products) ? res.data.products : (Array.isArray(res.data) ? res.data : []));
    } catch {
      setProducts([]);
    }
  }, []);

  useEffect(() => {
    fetchPurchases();
    fetchProducts();
    const onExternalRefresh = () => {
      fetchPurchases();
      fetchProducts();
    };
    window.addEventListener("smartlogbook:data-changed", onExternalRefresh);
    return () => window.removeEventListener("smartlogbook:data-changed", onExternalRefresh);
  }, [fetchPurchases, fetchProducts]);

  // Pre-fill restock items when arriving from Dashboard Low Stock Alert
  useEffect(() => {
    const restock = location.state?.restockItems;
    if (Array.isArray(restock) && restock.length > 0) {
      setFormData({
        companyName: "",
        purchaseDate: new Date().toISOString().split("T")[0],
        items: restock.map((p) => ({
          productId: p._id || null,
          productName: p.productName || "",
          quantity: String(Math.max(10, 20 - Number(p.stockAvailable || 0))),
          price: p.price !== undefined ? String(p.price) : "",
        })),
        paidAmount: "",
        syncStock: true,
      });
      addToast(`Pre-filled ${restock.length} low-stock item(s) for restock.`, "info");
    }
  }, [location.state, addToast]);

  const handleChange = (e) => {
    const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setFormData({ ...formData, [e.target.name]: value });
  };

  const handleItemChange = (index, e) => {
    const { name, value } = e.target;
    const updatedItems = [...formData.items];
    const nextItem = {
      ...updatedItems[index],
      [name]: value,
    };
    if (name === "productName") {
      const matched = products.find(
        (p) => String(p.productName || "").trim().toLowerCase() === String(value || "").trim().toLowerCase()
      );
      nextItem.productId = matched ? matched._id : null;
      if (matched && !nextItem.price) {
        nextItem.price = String(matched.price || "");
      }
    }
    updatedItems[index] = nextItem;
    setFormData({ ...formData, items: updatedItems });
  };

  const addItem = () => {
    setFormData({
      ...formData,
      items: [...formData.items, { productId: null, productName: "", quantity: "", price: "" }]
    });
  };

  const removeItem = (index) => {
    if (formData.items.length === 1) return;
    const updatedItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: updatedItems });
  };

  const clearForm = () => {
    setFormData(getEmptyForm());
    setEditingId(null);
  };

  const calculateGrandTotal = () => {
    const total = formData.items.reduce((acc, item) => {
      const q = parseFloat(item.quantity) || 0;
      const p = parseFloat(item.price) || 0;
      return acc + (q * p);
    }, 0);
    return total.toFixed(2);
  };

  const handleSubmit = async () => {
    const { companyName, purchaseDate } = formData;
    const companyCheck = validateMeaningfulText(companyName, "Company name", { minLen: 2, minLetters: 2 });
    if (!companyCheck.valid) {
      addToast(companyCheck.message, "warning");
      return;
    }
    if (!purchaseDate) {
      addToast("Purchase date is required.", "warning");
      return;
    }
    for (const item of formData.items) {
      const itemCheck = validateMeaningfulText(item.productName, "Product name", { minLen: 2, minLetters: 2 });
      if (!itemCheck.valid) { addToast(itemCheck.message, "warning"); return; }
      if (!(Number(item.quantity) > 0) || Number(item.price) < 0 || item.price === "") {
        addToast(`Enter valid quantity (> 0) and price for "${itemCheck.value}".`, "warning");
        return;
      }
    }
    try {
      if (editingId) {
        const res = await purchaseAPI.updatePurchase(editingId, formData);
        const synced = res.data?.stockUpdatedCount || 0;
        addToast(
          synced > 0 ? `Purchase updated & synced stock for ${synced} product(s)!` : "Purchase bill updated!",
          "success"
        );
      } else {
        const res = await purchaseAPI.addPurchase(formData);
        const synced = res.data?.stockUpdatedCount || 0;
        addToast(
          synced > 0 ? `Purchase saved & added stock for ${synced} product(s)!` : "Purchase bill saved!",
          "success"
        );
        if (res.data && res.data.purchase) generatePDF(res.data.purchase);
      }
      clearForm();
      fetchPurchases();
      fetchProducts();
    } catch (err) {
      addToast(err.response?.data?.message || "Operation failed.", "error");
    }
  };

  const handleEdit = (item) => {
    setFormData({
      companyName: item.companyName || "",
      purchaseDate: item.purchaseDate || "",
      items: item.items.map(i => ({
        productId: i.productId || null,
        productName: i.productName,
        quantity: i.quantity,
        price: i.price
      })),
      paidAmount: item.paidAmount || "",
      syncStock: item.syncStock !== false,
    });
    setEditingId(item._id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const confirmDelete = async () => {
    try {
      await purchaseAPI.deletePurchase(deleteId);
      addToast("Purchase bill deleted.", "success");
      setDeleteId(null);
      fetchPurchases();
      fetchProducts();
    } catch (err) {
      addToast(err.response?.data?.message || "Delete failed.", "error");
    }
  };

  const handlePaySupplierSubmit = async () => {
    const amount = Number(payAmountInput);
    if (!payModalBill || !Number.isFinite(amount) || amount <= 0) {
      addToast("Enter a valid payment amount greater than 0.", "warning");
      return;
    }
    try {
      await purchaseAPI.payDue(payModalBill._id, amount);
      addToast(`Recorded ₹${amount.toLocaleString("en-IN")} payment to ${payModalBill.companyName}.`, "success");
      setPayModalBill(null);
      setPayAmountInput("");
      fetchPurchases();
    } catch (err) {
      addToast(err.response?.data?.message || "Payment failed.", "error");
    }
  };

  const handleScanBillFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      addToast("Please select a bill photo under 6 MB.", "warning");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      setScanningBill(true);
      try {
        const res = await purchaseAPI.scanBill(reader.result, file.type || "image/jpeg");
        const ext = res.data?.extracted;
        if (!ext || !Array.isArray(ext.items) || ext.items.length === 0) {
          addToast("Could not detect items in bill image. Please check photo clarity.", "warning");
          return;
        }
        setFormData((prev) => ({
          ...prev,
          companyName: ext.companyName || prev.companyName,
          purchaseDate: ext.purchaseDate || prev.purchaseDate,
          paidAmount: ext.paidAmount > 0 ? String(ext.paidAmount) : prev.paidAmount,
          items: ext.items.map((it) => ({
            productId: it.productId || null,
            productName: it.productName || "",
            quantity: String(it.quantity || 1),
            price: String(it.price || ""),
          })),
        }));
        addToast(`Scanned ${ext.items.length} item(s) from bill photo! Review & click Save.`, "success");
      } catch (err) {
        addToast(err.response?.data?.message || "Bill scan failed.", "error");
      } finally {
        setScanningBill(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const filteredPurchases = purchases.filter((bill) => {
    if (showDueOnly && Number(bill.dueAmount || 0) <= 0) return false;
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(bill.companyName || "").toLowerCase().includes(q) ||
      (bill.items || []).some((it) => String(it.productName || "").toLowerCase().includes(q))
    );
  });

  const generatePDF = (bill) => {
    try {
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = 210;

      doc.setFillColor(30, 58, 138); 
      doc.rect(0, 0, pageW, 38, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(24);
      doc.setTextColor(255, 255, 255);
      doc.text("PURCHASE INVOICE", 15, 20);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(180, 200, 255);
      doc.text("Smart Logbook System", 15, 29);
      doc.text(`Date: ${bill.purchaseDate || ""}`, pageW - 15, 20, { align: "right" });

      doc.setFillColor(241, 245, 249);
      doc.roundedRect(10, 44, 190, 20, 2, 2, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(`BILLED TO: ${bill.companyName}`, 15, 56);

      const tableColumn = ["#", "Product Name", "Qty", "Price (Rs.)", "Total (Rs.)"];
      const tableRows = bill.items.map((item, idx) => [
        (idx + 1).toString(),
        item.productName || "-",
        item.quantity || "0",
        Number(item.price || 0).toFixed(2),
        (Number(item.quantity || 0) * Number(item.price || 0)).toFixed(2),
      ]);

      doc.autoTable({
        head: [tableColumn],
        body: tableRows,
        startY: 70,
        theme: "grid",
        headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255] },
        styles: { fontSize: 10, cellPadding: 5 }
      });

      const finalY = doc.lastAutoTable.finalY;
      doc.setFont("helvetica", "bold");
      doc.text(`Grand Total: Rs. ${Number(bill.grandTotal).toFixed(2)}`, 140, finalY + 15);
      doc.text(`Paid Amount: Rs. ${Number(bill.paidAmount || 0).toFixed(2)}`, 140, finalY + 22);
      doc.setTextColor(220, 38, 38);
      doc.text(`Due Amount: Rs. ${Number(bill.dueAmount || 0).toFixed(2)}`, 140, finalY + 29);

      doc.save(`Invoice_${bill.companyName}.pdf`);
      addToast("PDF generated!", "success");
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <div className="layout">
      <Sidebar />
      <Toast toasts={toasts} removeToast={removeToast} />

      {deleteId && (
        <div className="modal-overlay" style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100 }}>
          <div className="modal-card" style={{ background: "#fff", padding: 24, borderRadius: 16, maxWidth: 380, width: "90%", boxShadow: "0 20px 50px rgba(0,0,0,0.2)" }}>
            <h3 style={{ marginTop: 0 }}>Delete Purchase Bill?</h3>
            <p style={{ color: "#64748b" }}>This will also reverse synced inventory stock for matched items.</p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button className="btn btn-secondary" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {payModalBill && (
        <div className="modal-overlay" style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100 }} onClick={() => setPayModalBill(null)}>
          <div className="modal-card" style={{ background: "#fff", padding: 24, borderRadius: 16, maxWidth: 420, width: "92%", boxShadow: "0 20px 50px rgba(0,0,0,0.2)" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0, marginBottom: 6 }}>Pay Supplier Due</h3>
            <p style={{ color: "#64748b", fontSize: 13.5, marginTop: 0 }}>
              <strong>{payModalBill.companyName}</strong> — Remaining due: <strong style={{ color: "#dc2626" }}>₹{Number(payModalBill.dueAmount || 0).toLocaleString("en-IN")}</strong>
            </p>
            <div className="form-group">
              <label>Payment Amount (₹)</label>
              <input
                type="number"
                min="1"
                value={payAmountInput}
                onChange={(e) => setPayAmountInput(e.target.value)}
                placeholder="Enter amount to pay"
              />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
              <button className="btn btn-secondary" onClick={() => setPayModalBill(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={handlePaySupplierSubmit}>Record Payment</button>
            </div>
          </div>
        </div>
      )}

      <datalist id="purchase-product-options">
        {products.map((p) => (
          <option key={p._id} value={p.productName} />
        ))}
      </datalist>

      <div className="main-content">
        <div className="container-fluid">
          <PageHeader title="Company Purchases" subtitle="Create supplier bills, auto-sync inventory stock, and settle dues" icon={<ShoppingBagIcon size={20} />} />

          <div className="page-body-vertical" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <div className="form-card" style={{ padding: '26px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: '20px' }}>
                <h3 style={{ margin: 0, color: '#0f172a' }}>{editingId ? "Edit Purchase Bill" : "Create Purchase Bill"}</h3>
                <div>
                  <input
                    ref={scanInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={handleScanBillFile}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={scanningBill}
                    onClick={() => scanInputRef.current?.click()}
                  >
                    <CameraIcon size={14} /> {scanningBill ? "Scanning Bill..." : "Scan Bill (Photo)"}
                  </button>
                </div>
              </div>

              <div className="purchase-form-row">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Company Name</label>
                  <input
                    name="companyName"
                    placeholder="Supplier or company name"
                    value={formData.companyName}
                    onChange={handleChange}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Purchase Date</label>
                  <input
                    type="date"
                    name="purchaseDate"
                    value={formData.purchaseDate}
                    onChange={handleChange}
                  />
                </div>
              </div>

              <div style={{ marginBottom: "20px", borderTop: "1px solid #f1f5f9", paddingTop: "20px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "15px" }}>
                  <h4 style={{ margin: 0, color: "#0f172a", fontWeight: 700 }}>Bill Items</h4>
                  <button className="btn btn-secondary btn-sm" onClick={addItem}><PlusIcon size={14} /> Add Item</button>
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table className="mobile-entry-table mobile-entry-items" style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "#f8fafc", borderBottom: "1px solid #f1f5f9" }}>
                        <th style={{ textAlign: "left", padding: "12px", fontSize: "12px", color: "#64748b" }}>PRODUCT NAME</th>
                        <th style={{ textAlign: "left", padding: "12px", fontSize: "12px", color: "#64748b", width: "120px" }}>QTY</th>
                        <th style={{ textAlign: "left", padding: "12px", fontSize: "12px", color: "#64748b", width: "150px" }}>PRICE (₹)</th>
                        <th style={{ textAlign: "left", padding: "12px", fontSize: "12px", color: "#64748b", width: "150px" }}>TOTAL (₹)</th>
                        <th style={{ width: "50px" }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {formData.items.map((item, index) => (
                        <tr key={index} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td className="mobile-span-2" data-label="Product Name" style={{ padding: "10px" }}>
                            <input
                              name="productName"
                              list="purchase-product-options"
                              placeholder="Product name (select or type)"
                              value={item.productName}
                              onChange={(e) => handleItemChange(index, e)}
                              style={{ width: "100%", border: '1px solid #e2e8f0', padding: '10px', borderRadius: '8px' }}
                            />
                          </td>
                          <td data-label="Qty" style={{ padding: "10px" }}>
                            <input type="number" name="quantity" placeholder="Qty" value={item.quantity} onChange={(e) => handleItemChange(index, e)} style={{ width: "100%", border: '1px solid #e2e8f0', padding: '10px', borderRadius: '8px' }} />
                          </td>
                          <td data-label="Price (₹)" style={{ padding: "10px" }}>
                            <input type="number" name="price" placeholder="Price" value={item.price} onChange={(e) => handleItemChange(index, e)} style={{ width: "100%", border: '1px solid #e2e8f0', padding: '10px', borderRadius: '8px' }} />
                          </td>
                          <td className="num-cell" data-label="Total (₹)" style={{ padding: "10px", fontWeight: 700, color: '#1e293b' }}>
                            ₹{((parseFloat(item.quantity) || 0) * (parseFloat(item.price) || 0)).toFixed(2)}
                          </td>
                          <td className="mobile-row-end" style={{ padding: "10px" }}>
                            <button className="btn btn-danger btn-sm" onClick={() => removeItem(index)} disabled={formData.items.length === 1}><XIcon size={13} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="form-row purchase-summary-grid" style={{ 
                display: "grid", 
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", 
                gap: "16px", 
                padding: "18px", 
                background: "#f8fafc", 
                borderRadius: "12px", 
                marginBottom: 16, 
                border: "1px solid #e2e8f0",
                alignItems: "center"
              }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px" }}>Grand Total</div>
                  <div className="num-cell" style={{ fontSize: 19, fontWeight: 800, color: "#0f172a", marginTop: 2 }}>₹{calculateGrandTotal()}</div>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 4 }}>Paid Amount (₹)</label>
                  <input type="number" name="paidAmount" placeholder="0" value={formData.paidAmount} onChange={handleChange} style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '15px', background: '#ffffff' }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px" }}>Balance Due</div>
                  <div className="num-cell" style={{ fontSize: 19, fontWeight: 800, color: "#d97706", marginTop: 2 }}>₹{(parseFloat(calculateGrandTotal()) - (parseFloat(formData.paidAmount) || 0)).toFixed(2)}</div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginTop: '10px' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    name="syncStock"
                    checked={formData.syncStock !== false}
                    onChange={handleChange}
                    style={{ width: 16, height: 16 }}
                  />
                  Auto-add quantities to matching Products inventory
                </label>

                <div style={{ display: 'flex', gap: 10 }}>
                  {editingId && (
                    <button className="btn btn-secondary" onClick={clearForm}>
                      Cancel Edit
                    </button>
                  )}
                  <button className="btn btn-primary" onClick={handleSubmit} style={{ padding: '11px 24px', fontWeight: 600 }}>
                    {editingId ? "Save Bill Changes" : <><FileTextIcon size={15} /> Save &amp; Generate PDF</>}
                  </button>
                </div>
              </div>
            </div>

            <div className="list-card">
              <div className="list-card-header" style={{ flexWrap: "wrap", gap: 10 }}>
                <h3 style={{ margin: 0, color: '#1e293b' }}>Purchase History ({filteredPurchases.length})</h3>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <div className="search-box" style={{ minWidth: 0, flex: "1 1 180px" }}>
                    <span className="search-icon"><SearchIcon size={14} /></span>
                    <input
                      placeholder="Search supplier or product..."
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${showDueOnly ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setShowDueOnly((v) => !v)}
                  >
                    {showDueOnly ? "Showing Unpaid Only" : "Unpaid Due Only"}
                  </button>
                </div>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Company</th><th>Date</th><th>Items</th><th>Total</th><th>Paid</th><th>Due</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {filteredPurchases.map(bill => (
                      <tr key={bill._id}>
                        <td style={{ fontWeight: 700 }}>{bill.companyName}</td>
                        <td>{bill.purchaseDate}</td>
                        <td><span className="badge badge-info">{bill.items.length} items</span></td>
                        <td style={{ color: "#059669", fontWeight: 700 }}>₹{Number(bill.grandTotal).toFixed(2)}</td>
                        <td>₹{Number(bill.paidAmount || 0).toFixed(2)}</td>
                        <td style={{ color: Number(bill.dueAmount || 0) > 0 ? "#dc2626" : "#059669", fontWeight: 700 }}>
                          ₹{Number(bill.dueAmount || 0).toFixed(2)}
                        </td>
                        <td>
                          <div className="table-actions">
                            {Number(bill.dueAmount || 0) > 0 && (
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setPayModalBill(bill);
                                  setPayAmountInput(String(Number(bill.dueAmount || 0).toFixed(2)));
                                }}
                                title="Pay Supplier Due"
                              >
                                <CreditCardIcon size={13} /> Pay Due
                              </button>
                            )}
                            <button className="btn btn-secondary btn-sm" onClick={() => handleEdit(bill)} title="Edit Bill"><EditIcon size={13} /></button>
                            <button className="btn btn-danger btn-sm" onClick={() => setDeleteId(bill._id)} title="Delete Bill"><TrashIcon size={13} /></button>
                            <button className="btn btn-primary btn-sm" onClick={() => generatePDF(bill)}><FileTextIcon size={13} /> PDF</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Purchases;
