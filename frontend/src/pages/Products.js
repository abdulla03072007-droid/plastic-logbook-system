import React, { useState, useEffect, useCallback } from "react";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import Toast from "../components/Toast";
import useToast from "../components/useToast";
import { PackageIcon, SearchIcon, EditIcon, TrashIcon, PlusIcon, DownloadIcon, XIcon } from "../components/Icons";
import { productAPI } from "../services/api";
import { validateMeaningfulText } from "../utils/validation";

const parseCsvRows = (rawText) => {
  const lines = String(rawText || "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return [];
  const splitCsvLine = (line) => {
    const cells = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };

  const rows = lines.map(splitCsvLine);
  const firstLower = rows[0].map((c) => c.toLowerCase());
  const hasHeader = firstLower.some((c) => c.includes("product") || c.includes("name") || c.includes("price"));
  const dataRows = hasHeader ? rows.slice(1) : rows;
  return dataRows.map((cols) => ({
    productName: cols[0] || "",
    productType: cols[1] || "General",
    size: cols[2] || "Standard",
    quantity: cols[3] === undefined || cols[3] === "" ? 1 : Number(cols[3]),
    price: Number(cols[4] ?? 0),
    stockAvailable: cols[5] === undefined || cols[5] === "" ? 0 : Number(cols[5]),
  }));
};

const EMPTY_FORM = {
  productName: "",
  productType: "",
  size: "",
  quantity: "",
  price: "",
  stockAvailable: "",
};

function Products() {
  const [formData,   setFormData]   = useState(EMPTY_FORM);
  const [products,   setProducts]   = useState([]);
  const [editingId,  setEditingId]  = useState(null);
  const [search,     setSearch]     = useState(() => new URLSearchParams(window.location.search).get("search") || "");
  const [deleteId,   setDeleteId]   = useState(null); // confirm modal
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState([]);
  const [importing, setImporting] = useState(false);
  const [stockFilter, setStockFilter] = useState("all");
  const [lowStockLimit, setLowStockLimit] = useState(() => {
    try {
      const raw = localStorage.getItem("lowStockThreshold");
      if (raw === null || raw === "") return 10;
      const saved = Number(raw);
      return Number.isFinite(saved) && saved >= 0 ? saved : 10;
    } catch {
      return 10;
    }
  });
  const { toasts, addToast, removeToast } = useToast();

  const fetchProducts = useCallback(async () => {
    try {
      const res = await productAPI.getAllProducts(search);
      setProducts(Array.isArray(res.data.products) ? res.data.products : (Array.isArray(res.data) ? res.data : []));
    } catch (err) {
      console.error(err);
      setProducts([]);
    }
  }, [search]);

  useEffect(() => {
    fetchProducts();
    const onExternalRefresh = () => fetchProducts();
    window.addEventListener("smartlogbook:data-changed", onExternalRefresh);
    return () => window.removeEventListener("smartlogbook:data-changed", onExternalRefresh);
  }, [fetchProducts]);

  // ── Register voice-control globals ────────────────────────
  useEffect(() => {
    // Fill product form via voice
    window.__voiceFillProduct = (data) => {
      setFormData(prev => ({
        ...prev,
        productName:    data.productName    || prev.productName,
        productType:    data.productType    || prev.productType,
        size:           data.size           || prev.size,
        quantity:       data.quantity !== undefined ? String(data.quantity) : prev.quantity,
        price:          data.price    !== undefined ? String(data.price)    : prev.price,
        stockAvailable: data.stockAvailable !== undefined ? String(data.stockAvailable) : prev.stockAvailable,
      }));
      // Scroll to form
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    // Submit product form via voice
    window.__voiceSubmitProduct = () => {
      document.getElementById('product-submit-btn')?.click();
    };

    // Filter low-stock products via voice
    window.__voiceLowStock = () => {
      setSearch(''); // clear search first
      setStockFilter("low");
    };

    // Set search via voice
    window.__voiceSetSearch = (q) => setSearch(q);

    return () => {
      delete window.__voiceFillProduct;
      delete window.__voiceSubmitProduct;
      delete window.__voiceLowStock;
      delete window.__voiceSetSearch;
      window.__showLowStockOnly = false;
    };
  }, []);

  const handleChange = (e) =>
    setFormData({ ...formData, [e.target.name]: e.target.value });

  const clearForm = () => {
    setFormData(EMPTY_FORM);
    setEditingId(null);
  };

  const handleSubmit = async () => {
    const { productName, productType, size, quantity, price, stockAvailable } = formData;
    const nameCheck = validateMeaningfulText(productName, "Product name", { minLen: 2, minLetters: 2 });
    if (!nameCheck.valid) { addToast(nameCheck.message, "warning"); return; }
    const typeCheck = validateMeaningfulText(productType, "Product type", { minLen: 2, minLetters: 2 });
    if (!typeCheck.valid) { addToast(typeCheck.message, "warning"); return; }
    if (!size || !String(size).trim() || quantity === "" || price === "" || stockAvailable === "") {
      addToast("Please fill size, quantity, price, and stock.", "warning");
      return;
    }
    if (Number(price) <= 0 || Number(quantity) < 0 || Number(stockAvailable) < 0) {
      addToast("Price must be above ₹0 and quantities cannot be negative.", "warning");
      return;
    }
    const payload = { ...formData, productName: nameCheck.value, productType: typeCheck.value };
    try {
      if (editingId) {
        await productAPI.updateProduct(editingId, payload);
        addToast("Product updated successfully!", "success");
      } else {
        await productAPI.createProduct(payload);
        addToast("Product added successfully!", "success");
      }
      clearForm();
      fetchProducts();
    } catch (err) {
      addToast(err.response?.data?.message || "Operation failed.", "error");
    }
  };

  const handleEdit = (product) => {
    setFormData({
      productName:    product.productName    || "",
      productType:    product.productType    || "",
      size:           product.size           || "",
      quantity:       product.quantity       || "",
      price:          product.price          || "",
      stockAvailable: product.stockAvailable || "",
    });
    setEditingId(product._id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const confirmDelete = async () => {
    try {
      await productAPI.deleteProduct(deleteId);
      addToast("Product deleted.", "success");
      setDeleteId(null);
      fetchProducts();
    } catch {
      addToast("Delete failed.", "error");
      setDeleteId(null);
    }
  };

  const threshold = Number.isFinite(Number(lowStockLimit)) ? Number(lowStockLimit) : 10;
  const filtered = products.filter((p) => {
    const stock = Number(p.stockAvailable || 0);
    if (stockFilter === "low") return stock > 0 && stock <= threshold;
    if (stockFilter === "out") return stock <= 0;
    return true;
  });

  const handleImportFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsvRows(reader.result);
      setImportRows(parsed);
      if (parsed.length === 0) addToast("No product rows found in CSV file.", "warning");
    };
    reader.readAsText(file);
  };

  const handleDownloadSampleCsv = () => {
    const sample = "Product Name,Type,Size,Quantity,Price,Stock Available\nBasmati Rice,Grocery,1 kg,1,120,80\nLED Bulb 9W,Hardware,Standard,1,95,40";
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Sample_Products_Import.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunBulkImport = async () => {
    const valid = importRows.filter((r) => r.productName && Number.isFinite(r.price) && r.price > 0 && Number.isFinite(r.stockAvailable) && r.stockAvailable >= 0);
    if (valid.length === 0) {
      addToast("No valid product rows to import.", "warning");
      return;
    }
    setImporting(true);
    try {
      const { data } = await productAPI.bulkImport(valid);
      addToast(`Imported ${data.createdCount} product(s)${data.skippedCount ? ` (${data.skippedCount} duplicate skipped)` : ""}.`, "success");
      setImportOpen(false);
      setImportRows([]);
      fetchProducts();
    } catch (err) {
      addToast(err.response?.data?.message || "Bulk import failed.", "error");
    } finally {
      setImporting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ["Product Name", "Type", "Size", "Quantity", "Price", "Stock Available"];
    const escapeCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = filtered.map((item) => [
      escapeCell(item.productName),
      escapeCell(item.productType),
      escapeCell(item.size),
      Number(item.quantity || 0),
      Number(item.price || 0),
      Number(item.stockAvailable || 0),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Products_Inventory_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    addToast("Exported products CSV!", "success");
  };

  return (
    <div className="layout">
      <Sidebar />
      <Toast toasts={toasts} removeToast={removeToast} />

      <div className="main-content">
        <div className="container-fluid">
          {/* ── MODERN HEADER ────────────────────────────────────── */}
          <PageHeader 
            title="Products" 
            icon={<PackageIcon size={20} />} 
            subtitle="Manage your catalog, pricing, and live inventory"
            rightElement={
              <div className="pill-date-badge">
                <PackageIcon size={14} />
                <span>{products.length} {products.length === 1 ? "item" : "items"}</span>
              </div>
            }
          />

        <div className="page-body">
          {/* ── Form Panel ─────────────────────────────── */}
          <div className="form-card">
            <h3>{editingId ? "Edit Product" : "Add Product"}</h3>

            <div className="form-group">
              <label>Product Name</label>
              <input
                name="productName"
                placeholder="e.g. Basmati Rice / LED Bulb"
                value={formData.productName}
                onChange={handleChange}
              />
            </div>

            <div className="form-group">
              <label>Product Type</label>
              <input
                name="productType"
                placeholder="e.g. Grocery / Hardware / General"
                value={formData.productType}
                onChange={handleChange}
              />
            </div>

            <div className="form-group">
              <label>Size</label>
              <input
                name="size"
                placeholder="e.g. 1 kg / 500 ml / Standard"
                value={formData.size}
                onChange={handleChange}
              />
            </div>

            <div className="form-group">
              <label>Quantity</label>
              <input
                name="quantity"
                type="number"
                placeholder="e.g. 100"
                value={formData.quantity}
                onChange={handleChange}
              />
            </div>

            <div className="form-group">
              <label>Price (₹)</label>
              <input
                name="price"
                type="number"
                placeholder="e.g. 250"
                value={formData.price}
                onChange={handleChange}
              />
            </div>

            <div className="form-group">
              <label>Stock Available</label>
              <input
                name="stockAvailable"
                type="number"
                placeholder="e.g. 80"
                value={formData.stockAvailable}
                onChange={handleChange}
              />
            </div>

            <div className="form-actions">
              <button
                id="product-submit-btn"
                className="btn btn-primary"
                onClick={handleSubmit}
              >
                {editingId ? "Save Changes" : <><PlusIcon size={15} /> Add Product</>}
              </button>
              {editingId && (
                <button
                  className="btn btn-secondary"
                  onClick={clearForm}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>

          {/* ── List Panel ─────────────────────────────── */}
          <div className="list-card">
            <div className="list-card-header">
              <h3>All Products ({filtered.length})</h3>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <div className="search-box" style={{ minWidth: 0, flex: "1 1 180px" }}>
                  <span className="search-icon"><SearchIcon size={14} /></span>
                  <input
                    id="product-search"
                    placeholder="Search by name…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => { setImportRows([]); setImportOpen(true); }}
                  title="Import products from CSV"
                >
                  <PlusIcon size={13} /> Import CSV
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportCsv}
                  disabled={filtered.length === 0}
                  title="Export visible products to CSV"
                >
                  <DownloadIcon size={13} /> CSV
                </button>
              </div>
            </div>

            <div style={{ padding: "10px 24px", borderBottom: "1px solid var(--card-border)", background: "#fafbfc", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[
                  { id: "all", label: "All" },
                  { id: "low", label: `Low Stock (≤${threshold})` },
                  { id: "out", label: "Out of Stock" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`btn btn-sm ${stockFilter === tab.id ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setStockFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                Alert ≤
                <input
                  type="number"
                  min={0}
                  value={lowStockLimit}
                  onChange={(e) => {
                    const nextVal = Math.max(0, Number(e.target.value) || 0);
                    setLowStockLimit(nextVal);
                    try { localStorage.setItem("lowStockThreshold", String(nextVal)); } catch {}
                  }}
                  style={{ width: 58, padding: "4px 6px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 12, textAlign: "center" }}
                />
              </label>
            </div>

            {filtered.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon" style={{ color: "#94a3b8" }}><PackageIcon size={36} /></div>
                <p>No products found</p>
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Size</th>
                      <th>Qty</th>
                      <th>Price</th>
                      <th>Stock</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item, i) => (
                      <tr key={item._id}>
                        <td style={{ color: "var(--text-light)", fontWeight: 500 }}>
                          {i + 1}
                        </td>
                        <td style={{ fontWeight: 600 }}>{item.productName}</td>
                        <td>{item.productType}</td>
                        <td>{item.size}</td>
                        <td className="num-cell">{item.quantity}</td>
                        <td className="num-cell" style={{ fontWeight: 600 }}>₹{Number(item.price || 0).toLocaleString("en-IN")}</td>
                        <td>
                          <span
                            className={`badge ${
                              Number(item.stockAvailable) > threshold
                                ? "badge-success"
                                : Number(item.stockAvailable) > 0
                                ? "badge-warning"
                                : "badge-error"
                            }`}
                          >
                            {item.stockAvailable}
                          </span>
                        </td>
                        <td>
                          <div className="table-actions">
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleEdit(item)}
                            >
                              <EditIcon size={13} /> Edit
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              onClick={() => setDeleteId(item._id)}
                            >
                              <TrashIcon size={13} /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* ── Bulk CSV Import Modal ──────────────────── */}
      {importOpen && (
        <div className="modal-overlay" onClick={() => setImportOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 640, width: "95%", textAlign: "left" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0 }}>Bulk Import Products (CSV)</h3>
                <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#64748b" }}>
                  Columns: Product Name, Type, Size, Quantity, Price, Stock Available (duplicates skipped automatically)
                </p>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setImportOpen(false)}><XIcon size={14} /></button>
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
              <input type="file" accept=".csv,text/csv" onChange={handleImportFileChange} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadSampleCsv}>
                <DownloadIcon size={13} /> Sample CSV
              </button>
            </div>

            {importRows.length > 0 && (
              <div style={{ maxHeight: 240, overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: 10, marginBottom: 14 }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Name</th><th>Type</th><th>Size</th><th>Price</th><th>Stock</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 50).map((r, i) => {
                      const ok = Boolean(r.productName) && Number.isFinite(r.price) && r.price > 0 && Number.isFinite(r.stockAvailable) && r.stockAvailable >= 0;
                      return (
                        <tr key={i}>
                          <td style={{ fontWeight: 600 }}>{r.productName || "—"}</td>
                          <td>{r.productType}</td>
                          <td>{r.size}</td>
                          <td className="num-cell">₹{Number.isFinite(r.price) ? r.price : 0}</td>
                          <td className="num-cell">{Number.isFinite(r.stockAvailable) ? r.stockAvailable : 0}</td>
                          <td>
                            <span className={`badge ${ok ? "badge-success" : "badge-error"}`}>{ok ? "Valid" : "Invalid"}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setImportOpen(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={importing || importRows.length === 0} onClick={handleRunBulkImport}>
                {importing ? "Importing..." : `Import ${importRows.filter((r) => r.productName && r.price > 0).length} Products`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Confirm Modal ─────────────────────── */}
      {deleteId && (
        <div className="modal-overlay" onClick={() => setDeleteId(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>🗑 Delete Product</h3>
            <p>Are you sure you want to delete this product? This action cannot be undone.</p>
            <div className="modal-actions">
              <button
                className="btn btn-secondary"
                onClick={() => setDeleteId(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={confirmDelete}
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Products;