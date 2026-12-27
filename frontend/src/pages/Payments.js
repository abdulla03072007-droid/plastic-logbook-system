import React, { useState, useEffect, useCallback } from "react";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import Toast from "../components/Toast";
import useToast from "../components/useToast";
import { CreditCardIcon, AlertTriangleIcon, EditIcon, FileTextIcon, TrashIcon, MessageIcon, PlusIcon, ShoppingBagIcon, XIcon } from "../components/Icons";
import { paymentAPI, customerAPI, productAPI, authAPI } from "../services/api";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import "../styles/Common.css";

const Payments = () => {
  const [customers, setCustomers] = useState([]);
  const [payments, setPayments] = useState([]);
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("search") || "");
  const [quickEntries, setQuickEntries] = useState({});
  const [deleteId, setDeleteId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [storeProfile, setStoreProfile] = useState(() => {
    try { return JSON.parse(localStorage.getItem("admin") || "{}"); } catch { return {}; }
  });
  const [itemizedModalOpen, setItemizedModalOpen] = useState(false);
  const [itemizedBill, setItemizedBill] = useState({
    customerId: "",
    paymentDate: new Date().toISOString().split("T")[0],
    paidAmount: "",
    items: [{ productId: "", quantity: "1", unitPrice: "" }],
  });
  const { toasts, addToast, removeToast } = useToast();

  const fetchCustomers = useCallback(async () => {
    try {
      const res = await customerAPI.getAllCustomers();
      setCustomers(Array.isArray(res.data.customers) ? res.data.customers : (Array.isArray(res.data) ? res.data : []));
    } catch (err) { console.error(err); }
  }, []);

  const fetchPayments = useCallback(async () => {
    try {
      const res = await paymentAPI.getAllPayments(search);
      setPayments(Array.isArray(res.data.payments) ? res.data.payments : (Array.isArray(res.data) ? res.data : []));
    } catch (err) { console.error(err); }
  }, [search]);

  const fetchProducts = useCallback(async () => {
    try {
      const res = await productAPI.getAllProducts();
      setProducts(Array.isArray(res.data.products) ? res.data.products : (Array.isArray(res.data) ? res.data : []));
    } catch { setProducts([]); }
  }, []);

  useEffect(() => {
    fetchCustomers();
    fetchPayments();
    fetchProducts();
    authAPI.getMe().then((r) => {
      if (r.data?.admin) {
        setStoreProfile(r.data.admin);
        localStorage.setItem("admin", JSON.stringify(r.data.admin));
      }
    }).catch(() => {});
    const onExternalRefresh = () => {
      fetchCustomers();
      fetchPayments();
      fetchProducts();
    };
    window.addEventListener("smartlogbook:data-changed", onExternalRefresh);
    return () => window.removeEventListener("smartlogbook:data-changed", onExternalRefresh);
  }, [fetchCustomers, fetchPayments, fetchProducts]);

  // ── Register voice-control globals ──────────────────────
  useEffect(() => {
    // ── RECEIVE PAYMENT from a specific customer by name ──
    window.__voiceReceiveFrom = (customerName, amount) => {
      if (!customerName) return;
      const name = customerName.toLowerCase().trim();
      // Find matching customer (fuzzy)
      setCustomers(prev => {
        const match = prev.find(c =>
          c.customerName?.toLowerCase().includes(name) ||
          c.shopName?.toLowerCase().includes(name)
        );
        if (match) {
          // Fill quick entry for that customer
          setQuickEntries(qe => ({
            ...qe,
            [match._id]: {
              bill:  qe[match._id]?.bill || '',
              paid:  amount !== undefined ? String(amount) : '',
              date:  new Date().toISOString().split('T')[0],
            },
          }));
          // Scroll to that customer's row and highlight it
          setTimeout(() => {
            const el = document.getElementById(`row-${match._id}`);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.style.transition = 'background 0.3s';
              el.style.background = '#d1fae5';
              setTimeout(() => { el.style.background = ''; }, 2000);
              const inp = el.querySelector('input[placeholder="Amount"]');
              if (inp) { inp.focus(); inp.select(); }
            }
          }, 300);
        }
        return prev;
      });
    };

    // ── MARK a customer as fully PAID ──
    window.__voiceMarkPaid = (customerName) => {
      if (!customerName) return;
      const name = customerName.toLowerCase().trim();
      setCustomers(prev => {
        const match = prev.find(c =>
          c.customerName?.toLowerCase().includes(name) ||
          c.shopName?.toLowerCase().includes(name)
        );
        if (match) {
          const due = Number(match.totalDue) || 0;
          setQuickEntries(qe => ({
            ...qe,
            [match._id]: {
              bill: '0',
              paid: String(due),
              date: new Date().toISOString().split('T')[0],
            },
          }));
          setTimeout(() => {
            const el = document.getElementById(`row-${match._id}`);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.style.transition = 'background 0.3s';
              el.style.background = '#d1fae5';
              setTimeout(() => { el.style.background = ''; }, 2000);
            }
          }, 300);
        }
        return prev;
      });
    };

    // ── CHECK BALANCE for a specific customer ──
    window.__voiceCheckBalance = (customerName) => {
      if (!customerName) return;
      setSearch(customerName);
    };

    // ── SHOW TOP DEBTORS (sort by due descending) ──
    window.__voiceTopDebtors = () => {
      setSearch('');
      setCustomers(prev => [...prev].sort((a, b) => Number(b.totalDue || 0) - Number(a.totalDue || 0)));
    };

    // ── LEGACY: fill payment for first row ──
    window.__voiceFillPayment = (paid, bill, balance, customerName) => {
      if (customerName) {
        window.__voiceReceiveFrom(customerName, paid);
        return;
      }
      // fallback: fill first row
      setTimeout(() => {
        const billInputs = document.querySelectorAll('input[placeholder="0"]');
        const paidInputs = document.querySelectorAll('input[placeholder="Amount"]');
        if (billInputs[0] && bill != null) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(billInputs[0], bill);
          billInputs[0].dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (paidInputs[0] && paid != null) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(paidInputs[0], paid);
          paidInputs[0].dispatchEvent(new Event('input', { bubbles: true }));
        }
      }, 200);
    };

    window.__voiceSetSearch = (q) => setSearch(q);

    return () => {
      delete window.__voiceReceiveFrom;
      delete window.__voiceMarkPaid;
      delete window.__voiceCheckBalance;
      delete window.__voiceTopDebtors;
      delete window.__voiceFillPayment;
      delete window.__voiceSetSearch;
    };
  }, []);

  const getInitials = (name) => {
    if (!name) return "?";
    return name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
  };

  const getAvatarGradient = (name) => {
    const gradients = [
      "linear-gradient(135deg, #6366f1, #8b5cf6)",
      "linear-gradient(135deg, #ec4899, #f43f5e)",
      "linear-gradient(135deg, #f59e0b, #f97316)",
      "linear-gradient(135deg, #10b981, #059669)",
      "linear-gradient(135deg, #3b82f6, #2563eb)",
      "linear-gradient(135deg, #14b8a6, #0ea5e9)",
      "linear-gradient(135deg, #a855f7, #ec4899)",
      "linear-gradient(135deg, #84cc16, #16a34a)",
    ];
    const index = (name || "").charCodeAt(0) % gradients.length;
    return gradients[index];
  };

  const handlePayNow = (customer, trueTotalDue) => {
    setEditingId(null);

    setQuickEntries(prev => ({
      ...prev,
      [customer._id]: {
        bill: "0",
        paid: String(trueTotalDue),
        date: new Date().toISOString().split("T")[0]
      }
    }));
    setTimeout(() => {
      const rowElement = document.getElementById(`row-${customer._id}`);
      if (rowElement) {
        rowElement.scrollIntoView({ behavior: "smooth", block: "center" });
        rowElement.style.transition = "background 0.3s ease";
        rowElement.style.background = "#d1fae5";
        setTimeout(() => { rowElement.style.background = ""; }, 1500);
        const inputElement = rowElement.querySelector('input[placeholder="Amount"]');
        if (inputElement) { setTimeout(() => { inputElement.focus(); inputElement.select(); }, 200); }
      }
    }, 100);
  };


  const handleEntryChange = (customerId, field, value) => {
    setQuickEntries(prev => ({
      ...prev,
      [customerId]: {
        ...(prev[customerId] || { 
          bill: "", 
          paid: "", 
          date: new Date().toISOString().split("T")[0] 
        }),
        [field]: value
      }
    }));
  };

  const handleEdit = (payment) => {
    setQuickEntries(prev => ({
      ...prev,
      [payment.customerId]: {
        bill: payment.totalBill !== undefined ? String(payment.totalBill) : "",
        paid: payment.paidAmount !== undefined ? String(payment.paidAmount) : "",
        date: payment.paymentDate || new Date().toISOString().split("T")[0]
      }
    }));
    setEditingId(payment._id);
    addToast(`Editing record for ${payment.customerName}`, "info");
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelEdit = (customerId) => {
    setEditingId(null);
    setQuickEntries(prev => ({
      ...prev,
      [customerId]: { bill: "", paid: "", date: new Date().toISOString().split("T")[0] }
    }));
  };

  const handleQuickSave = async (customer) => {
    const entry = quickEntries[customer._id] || {};
    
    // Ensure numeric values, defaulting to 0 if empty
    const billAmount = entry.bill === "" || entry.bill === undefined ? 0 : Number(entry.bill);
    const paidAmount = entry.paid === "" || entry.paid === undefined ? 0 : Number(entry.paid);

    // Only block if BOTH are zero and it's not an edit
    if (!editingId && billAmount === 0 && paidAmount === 0) {
      addToast("Please enter a bill or payment amount.", "warning");
      return;
    }

    try {
      const data = {
        customerId: customer._id,
        customerName: customer.customerName,
        shopName: customer.shopName,
        totalBill: billAmount,
        paidAmount: paidAmount,
        paymentDate: entry.date || new Date().toISOString().split("T")[0],
      };

      if (editingId) {
        await paymentAPI.updatePayment(editingId, data);
        addToast("Record updated!", "success");
        setEditingId(null);
      } else {
        await paymentAPI.createPayment(data);
        addToast("Payment saved!", "success");
      }
      
      setQuickEntries(prev => ({
        ...prev,
        [customer._id]: { bill: "", paid: "", date: new Date().toISOString().split("T")[0] }
      }));
      fetchPayments();
      fetchCustomers();
    } catch (err) {
      addToast(err.response?.data?.message || "Save failed.", "error");
    }
  };

  const openItemizedModal = (customer = null) => {
    setItemizedBill({
      customerId: customer?._id || customers[0]?._id || "",
      paymentDate: new Date().toISOString().split("T")[0],
      paidAmount: "",
      items: [{ productId: "", quantity: "1", unitPrice: "" }],
    });
    setItemizedModalOpen(true);
  };

  const handleItemizedRowChange = (idx, field, val) => {
    setItemizedBill((prev) => {
      const nextItems = [...prev.items];
      const row = { ...nextItems[idx], [field]: val };
      if (field === "productId") {
        const prod = products.find((p) => p._id === val);
        row.unitPrice = prod ? String(prod.price || 0) : "";
      }
      nextItems[idx] = row;
      return { ...prev, items: nextItems };
    });
  };

  const itemizedSubtotal = itemizedBill.items.reduce((sum, row) => {
    const qty = Number(row.quantity) || 0;
    const rate = Number(row.unitPrice) || 0;
    return sum + qty * rate;
  }, 0);

  const handleSaveItemizedBill = async () => {
    const customer = customers.find((c) => c._id === itemizedBill.customerId);
    if (!customer) {
      addToast("Please select a customer.", "warning");
      return;
    }
    const validRows = itemizedBill.items.filter((r) => r.productId && Number(r.quantity) > 0);
    if (validRows.length === 0) {
      addToast("Add at least one product with quantity > 0.", "warning");
      return;
    }
    try {
      const res = await paymentAPI.createPayment({
        customerId: customer._id,
        customerName: customer.customerName,
        shopName: customer.shopName || "",
        totalBill: itemizedSubtotal,
        paidAmount: Number(itemizedBill.paidAmount || 0),
        paymentDate: itemizedBill.paymentDate,
        items: validRows.map((r) => ({
          productId: r.productId,
          quantity: Number(r.quantity),
          unitPrice: Number(r.unitPrice || 0),
        })),
      });
      addToast(`Itemized bill saved & stock deducted for ${validRows.length} product(s)!`, "success");
      setItemizedModalOpen(false);
      fetchPayments();
      fetchCustomers();
      fetchProducts();
      if (res.data?.payment) generatePDF(res.data.payment);
    } catch (err) {
      addToast(err.response?.data?.message || "Failed to save itemized bill.", "error");
    }
  };

  const buildUpiPaymentLink = (amount, note = "Smart Logbook Payment") => {
    const pa = String(storeProfile?.upiId || "").trim();
    if (!pa) return "";
    const pn = encodeURIComponent(storeProfile?.shopName || storeProfile?.username || "Smart Logbook");
    const am = Math.max(0, Number(amount || 0)).toFixed(2);
    const tn = encodeURIComponent(note);
    return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
  };

  const getCustomerOverdueDays = (customer) => {
    const dueTxns = payments.filter(
      (p) => String(p.customerId || "") === String(customer._id || "") && Number(p.totalBill || 0) > Number(p.paidAmount || 0)
    );
    const refDates = (dueTxns.length > 0 ? dueTxns : payments.filter((p) => String(p.customerId || "") === String(customer._id || "")))
      .map((p) => p.paymentDate)
      .filter(Boolean)
      .sort();
    if (refDates.length === 0) return 0;
    const oldest = new Date(`${refDates[0]}T00:00:00`);
    if (Number.isNaN(oldest.getTime())) return 0;
    return Math.max(0, Math.floor((Date.now() - oldest.getTime()) / 86400000));
  };

  const generatePDF = (item) => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text(storeProfile?.shopName ? storeProfile.shopName.toUpperCase() : "PAYMENT RECEIPT", 105, 18, { align: "center" });
    doc.setFontSize(10);
    if (storeProfile?.shopName) {
      doc.text(`PAYMENT RECEIPT${storeProfile?.gstin ? ` | GSTIN: ${storeProfile.gstin}` : ""}`, 105, 25, { align: "center" });
    }
    doc.setFontSize(11);
    doc.text(`Receipt No: ${item._id?.slice(-6).toUpperCase()}`, 20, 38);
    doc.text(`Date: ${item.paymentDate}`, 150, 38);
    doc.line(20, 43, 190, 43);
    
    doc.text(`Customer Name: ${item.customerName}`, 20, 56);
    doc.text(`Shop Name: ${item.shopName || "—"}`, 20, 64);

    let nextStartY = 74;
    if (Array.isArray(item.items) && item.items.length > 0) {
      doc.autoTable({
        startY: nextStartY,
        head: [["Product", "Qty", "Rate (Rs.)", "Total (Rs.)"]],
        body: item.items.map((prod) => [
          prod.productName,
          String(prod.quantity),
          Number(prod.unitPrice || 0).toFixed(2),
          Number(prod.lineTotal || 0).toFixed(2),
        ]),
        theme: "grid",
        headStyles: { fillColor: [15, 23, 42] },
      });
      nextStartY = doc.lastAutoTable.finalY + 8;
    }

    doc.autoTable({
      startY: nextStartY,
      head: [["Description", "Amount (Rs.)"]],
      body: [
        ["Balance Before", (item.dueAmount + item.paidAmount - item.totalBill).toFixed(2)],
        ["New Bill (Debit)", item.totalBill.toFixed(2)],
        ["Payment (Credit)", item.paidAmount.toFixed(2)],
        ["Current Balance", item.dueAmount.toFixed(2)]
      ],
      theme: "grid",
      headStyles: { fillColor: [30, 64, 175] }
    });

    const footerY = doc.lastAutoTable.finalY + 14;
    if (storeProfile?.upiId && Number(item.dueAmount || 0) > 0) {
      doc.setFontSize(10);
      doc.text(`Pay balance via UPI ID: ${storeProfile.upiId}`, 105, footerY, { align: "center" });
      doc.text("Thank you for your business!", 105, footerY + 8, { align: "center" });
    } else {
      doc.text("Thank you for your business!", 105, footerY + 4, { align: "center" });
    }
    doc.save(`Receipt_${item.customerName}.pdf`);
  };

  const openWhatsAppReminder = (customer, dueValue) => {
    const rawDigits = String(customer?.phoneNumber || "").replace(/\D/g, "");
    const upiLink = buildUpiPaymentLink(dueValue, `Balance ${customer?.customerName || ""}`);
    const upiSuffix = upiLink ? `\nPay easily via UPI (${storeProfile.upiId}): ${upiLink}` : "";
    const shopPrefix = storeProfile?.shopName ? `[${storeProfile.shopName}] ` : "";
    const msg = `${shopPrefix}Reminder: Hi ${customer?.customerName || ""}, your pending balance${customer?.shopName ? ` (${customer.shopName})` : ""} is ₹${Number(dueValue || 0).toLocaleString("en-IN")}. Please settle at your convenience.${upiSuffix}`;
    if (rawDigits.length >= 10) {
      const targetPhone = rawDigits.length === 10 ? `91${rawDigits}` : rawDigits;
      window.open(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
      return;
    }
    addToast(`No valid phone number saved for ${customer?.customerName || "customer"}. Opening message composer.`, "warning");
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  const generateCustomerStatementPDF = (customer) => {
    const customerTxns = payments.filter(
      (p) => String(p.customerId || "") === String(customer._id || "")
    );
    const doc = new jsPDF();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(15, 23, 42);
    doc.text(storeProfile?.shopName ? `${storeProfile.shopName} — PASSBOOK STATEMENT` : "CUSTOMER PASSBOOK STATEMENT", 14, 18);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(`Customer: ${customer.customerName || "—"}  |  Shop: ${customer.shopName || "—"}`, 14, 26);
    doc.text(`Phone: ${customer.phoneNumber || "—"}  |  Outstanding Due: Rs. ${Number(customer.totalDue || 0).toLocaleString("en-IN")}`, 14, 32);
    if (storeProfile?.upiId) {
      doc.text(`Store UPI ID: ${storeProfile.upiId}${storeProfile?.phoneNumber ? `  |  Store Phone: ${storeProfile.phoneNumber}` : ""}`, 14, 38);
    }

    const rows = customerTxns.map((p) => [
      p.paymentDate || "—",
      Number(p.totalBill || 0).toFixed(2),
      Number(p.paidAmount || 0).toFixed(2),
      Number(p.dueAmount || 0).toFixed(2),
      p.paymentStatus || "—",
    ]);

    doc.autoTable({
      startY: storeProfile?.upiId ? 44 : 38,
      head: [["Date", "Bill (Rs.)", "Paid (Rs.)", "Balance (Rs.)", "Status"]],
      body: rows.length > 0 ? rows : [["—", "0.00", "0.00", Number(customer.totalDue || 0).toFixed(2), "No transactions"]],
      theme: "grid",
      headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] },
      styles: { fontSize: 9.5, cellPadding: 4 },
    });

    doc.save(`Statement_${customer.customerName || "Customer"}.pdf`);
    addToast(`Downloaded statement for ${customer.customerName}`, "success");
  };

  const confirmDelete = async () => {
    try {
      await paymentAPI.deletePayment(deleteId);
      addToast("Record deleted.", "success");
      setDeleteId(null);
      fetchPayments();
      fetchCustomers();
    } catch {
      addToast("Delete failed.", "error");
    }
  };

  const filteredCustomers = customers.filter(c => 
    !search || 
    c.customerName?.toLowerCase().includes(search.toLowerCase()) || 
    c.shopName?.toLowerCase().includes(search.toLowerCase())
  );

  const filteredPayments = payments.filter(p => 
    !search || 
    p.customerName?.toLowerCase().includes(search.toLowerCase()) || 
    p.shopName?.toLowerCase().includes(search.toLowerCase())
  );

  const pendingCustomers = filteredCustomers.filter(c => Number(c.totalDue || 0) > 0);

  return (
    <div className="layout">
      <Sidebar />
      <Toast toasts={toasts} removeToast={removeToast} />

      <div className="main-content">
      <div className="container-fluid">
        {/* ── UNIFIED MODERN HEADER ──────────────────────────── */}
        <PageHeader 
          title="Easy Payments" 
          subtitle="Record customer bills, collect dues, and print PDF receipts"
          icon={<CreditCardIcon size={20} />} 
          search={search} 
          setSearch={setSearch} 
          placeholder="Search by customer name or shop..."
        />

        {/* ── CUSTOMER SUMMARY (TABLE STYLE ON SEARCH) ──────────────── */}
        {search && filteredCustomers.length > 0 && (
          <div className="list-card" style={{ marginBottom: '20px', borderRadius: '20px', border: 'none', boxShadow: '0 10px 30px rgba(0,0,0,0.1)' }}>
            <div className="list-card-header" style={{ padding: '20px', borderBottom: '1px solid #f1f5f9', background: 'white', borderRadius: '20px 20px 0 0', display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: '1.5rem' }}>🎯</span>
              <h3 style={{ margin: 0, color: '#1e293b', fontSize: 18, fontWeight: 800 }}>Search Result: Pending Dues</h3>
            </div>
            <div style={{ padding: '0', overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ background: '#f8fafc', borderBottom: '1px solid #f1f5f9' }}>
                  <tr>
                    <th style={{ padding: '15px 20px', fontSize: 12, color: '#64748b', textTransform: 'uppercase' }}>Customer</th>
                    <th style={{ padding: '15px', fontSize: 12, color: '#64748b', textTransform: 'uppercase' }}>Shop</th>
                    <th style={{ padding: '15px', fontSize: 12, color: '#64748b', textTransform: 'uppercase' }}>Outstanding Due</th>
                    <th style={{ padding: '15px', fontSize: 12, color: '#64748b', textTransform: 'uppercase' }}>Status</th>
                    <th style={{ padding: '15px', fontSize: 12, color: '#64748b', textTransform: 'uppercase' }}>Quick Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCustomers.slice(0, 5).map(c => {
                    const trueTotalDue = Number(c.totalDue || 0);

                    return (
                      <tr key={c._id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '15px 20px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div style={{
                              width: 40, height: 40, borderRadius: '50%',
                              background: getAvatarGradient(c.customerName),
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              color: 'white', fontWeight: 800, fontSize: 14,
                              boxShadow: '0 4px 12px rgba(0,0,0,0.15)', flexShrink: 0
                            }}>
                              {getInitials(c.customerName)}
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.95rem' }}>{c.customerName}</div>
                              <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>{c.shopName}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '15px', color: '#64748b' }}>{c.shopName}</td>
                        <td style={{ padding: '15px', fontWeight: 800, color: '#dc2626' }}>₹{trueTotalDue}</td>
                        <td style={{ padding: '15px' }}>
                          <span style={{ 
                            background: trueTotalDue > 0 ? '#fef3c7' : '#d1fae5', 
                            color: trueTotalDue > 0 ? '#92400e' : '#065f46', 
                            padding: '6px 12px', 
                            borderRadius: '10px', 
                            fontSize: 12, 
                            fontWeight: 700
                          }}>
                            {trueTotalDue > 0 ? '⏳ PENDING' : '✅ PAID'}
                          </span>
                        </td>
                        <td style={{ padding: '15px' }}>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button 
                              className="btn btn-secondary btn-sm"
                              onClick={() => openWhatsAppReminder(c, trueTotalDue)}
                            >
                              <MessageIcon size={13} /> Remind
                            </button>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => generateCustomerStatementPDF(c)}
                              title="Download customer ledger statement PDF"
                            >
                              <FileTextIcon size={13} /> Statement
                            </button>
                            {trueTotalDue > 0 && (
                              <button 
                                className="btn btn-primary btn-sm"
                                onClick={() => handlePayNow(c, trueTotalDue)}
                              >
                                <CreditCardIcon size={13} /> Pay Now
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="page-body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '30px' }}>
          
          {/* ── CUSTOMER LIST TABLE ────────────────────────────── */}
          <div className="list-card">
            <div className="list-card-header" style={{ flexWrap: "wrap", gap: 10 }}>
              <h3 style={{ margin: 0, color: '#0f172a', fontWeight: 700, fontSize: '1.05rem' }}>Customer Collections</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => openItemizedModal(null)}
                  disabled={customers.length === 0 || products.length === 0}
                >
                  <ShoppingBagIcon size={13} /> Itemized Bill
                </button>
                <span className="badge badge-info">{filteredCustomers.length} customers</span>
              </div>
            </div>
            <div className="collections-scroll-wrap">
              <table className="data-table mobile-entry-table mobile-entry-collections" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
                <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 5 }}>
                  <tr>
                    <th style={{ padding: '15px 25px', fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>CUSTOMER / SHOP</th>
                    <th style={{ padding: '15px', fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>BILL (₹)</th>
                    <th style={{ padding: '15px', fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>PAYMENT (₹)</th>
                    <th style={{ padding: '15px', fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>DATE</th>
                    <th style={{ padding: '15px 25px', fontSize: 12, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCustomers.map(c => {
                    const entry = quickEntries[c._id] || { bill: "", paid: "", date: new Date().toISOString().split("T")[0] };
                    const isEditingThis = editingId && payments.find(p => p._id === editingId)?.customerId === c._id;

                    return (
                      <tr id={`row-${c._id}`} key={c._id} style={{ 
                        background: isEditingThis ? '#f0f7ff' : 'white',
                        transition: 'background 0.3s ease'
                      }}>
                        <td className="mobile-span-2" style={{ padding: '15px 25px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div style={{
                              width: 44, height: 44, borderRadius: '50%',
                              background: getAvatarGradient(c.customerName),
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              color: 'white', fontWeight: 800, fontSize: 15,
                              boxShadow: '0 4px 14px rgba(0,0,0,0.15)', flexShrink: 0,
                              border: isEditingThis ? '3px solid #6366f1' : '3px solid white',
                              transition: 'border 0.3s ease'
                            }}>
                              {getInitials(c.customerName)}
                            </div>
                            <div>
                              <div style={{ fontWeight: 800, color: '#1e293b', fontSize: '0.95rem' }}>{c.customerName}</div>
                              <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>
                                {c.shopName ? `${c.shopName} • ` : ""}
                                <span style={{ color: Number(c.totalDue || 0) > 0 ? '#dc2626' : '#059669', fontWeight: 700 }}>
                                  {Number(c.totalDue || 0) > 0 ? `Due: ₹${Number(c.totalDue).toLocaleString("en-IN")}` : "Settled"}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td data-label="Bill (₹)">
                          <input 
                            type="number"
                            placeholder="0"
                            value={entry.bill}
                            onChange={(e) => handleEntryChange(c._id, "bill", e.target.value)}
                            style={{ width: '100px', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '10px' }}
                          />
                        </td>
                        <td data-label="Payment (₹)">
                          <input 
                            type="number"
                            placeholder="Amount"
                            value={entry.paid}
                            onChange={(e) => handleEntryChange(c._id, "paid", e.target.value)}
                            style={{ 
                              width: '120px', 
                              borderRadius: '12px', 
                              border: '1px solid #10b981', 
                              padding: '10px',
                              background: '#f0fdf4',
                              color: '#047857',
                              fontWeight: 700
                            }}
                          />
                        </td>
                        <td className="mobile-span-2" data-label="Date">
                          <input 
                            type="date"
                            value={entry.date}
                            onChange={(e) => handleEntryChange(c._id, "date", e.target.value)}
                            style={{ width: '140px', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '8px' }}
                          />
                        </td>
                        <td className="mobile-span-2 mobile-action-cell" style={{ padding: '18px 25px' }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <button 
                              className="btn btn-primary btn-sm" 
                              onClick={() => handleQuickSave(c)}
                            >
                              {isEditingThis ? "Update" : "Save"}
                            </button>
                            {!isEditingThis && products.length > 0 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => openItemizedModal(c)}
                                title="Create itemized product bill"
                              >
                                <ShoppingBagIcon size={13} /> Items
                              </button>
                            )}
                            {isEditingThis && (
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleCancelEdit(c._id)}
                                title="Cancel Edit"
                                style={{ borderRadius: '10px', padding: '10px 12px' }}
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── CUSTOMER PENDING DUES TABLE (MATCHES LEDGER BALANCE) ── */}
          {pendingCustomers.length > 0 && (
            <div className="list-card">
              <div className="list-card-header" style={{ 
                borderBottom: '1px solid #fee2e2', 
                background: 'linear-gradient(to right, #fff5f5, #ffffff)', 
                justifyContent: 'flex-start',
                gap: 10 
              }}>
                <span style={{ color: '#dc2626', display: 'flex' }}><AlertTriangleIcon size={18} /></span>
                <h3 style={{ margin: 0, color: '#991b1b', fontSize: '1.05rem', fontWeight: 700 }}>
                  Pending Dues ({pendingCustomers.length})
                </h3>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Customer</th>
                      <th>Shop</th>
                      <th>Outstanding Due</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingCustomers.map((c, idx) => {
                      const due = Number(c.totalDue || 0);
                      const ageDays = getCustomerOverdueDays(c);
                      const upiUrl = buildUpiPaymentLink(due, `Balance ${c.customerName}`);
                      return (
                        <tr key={c._id}>
                          <td className="num-cell" style={{ color: '#94a3b8', fontWeight: 600 }}>{idx + 1}</td>
                          <td style={{ fontWeight: 700, color: '#0f172a' }}>{c.customerName}</td>
                          <td style={{ color: '#64748b' }}>{c.shopName || "—"}</td>
                          <td className="num-cell" style={{ fontWeight: 800, color: '#dc2626' }}>₹{due.toLocaleString("en-IN")}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              <span className="badge badge-warning">Pending</span>
                              {ageDays >= 7 && (
                                <span className={`badge ${ageDays >= 30 ? "badge-error" : "badge-warning"}`}>
                                  {ageDays >= 30 ? "30d+" : `${ageDays}d`} overdue
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="table-actions">
                              {upiUrl && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(upiUrl);
                                    addToast(`Copied UPI link for ${c.customerName}!`, "success");
                                  }}
                                  title={`Copy UPI pay link (${storeProfile.upiId})`}
                                >
                                  UPI
                                </button>
                              )}
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => openWhatsAppReminder(c, due)}
                                title="Send WhatsApp reminder"
                              >
                                <MessageIcon size={13} /> Remind
                              </button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => generateCustomerStatementPDF(c)}
                                title="Download passbook statement"
                              >
                                <FileTextIcon size={13} /> Statement
                              </button>
                              <button 
                                className="btn btn-primary btn-sm"
                                onClick={() => handlePayNow(c, due)}
                              >
                                <CreditCardIcon size={13} /> Pay Now
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── RECENT HISTORY TABLE ────────────────────────────── */}
          <div className="list-card" style={{ marginBottom: '24px' }}>
            <div className="list-card-header">
              <h3 style={{ margin: 0, color: '#0f172a', fontWeight: 700, fontSize: '1.05rem' }}>Recent History (Digital Passbook)</h3>
              <span className="badge badge-info">{filteredPayments.length} records</span>
            </div>
            <div style={{ maxHeight: '600px', overflowY: 'auto', overflowX: 'auto' }}>
              <table className="data-table" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
                <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 10 }}>
                  <tr>
                    <th>Customer</th>
                    <th>Bill (DR)</th>
                    <th>Paid (CR)</th>
                    <th>Balance</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.map(p => (
                    <tr key={p._id}>
                      <td>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{p.customerName}</div>
                        <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>
                          {p.paymentDate}
                          {Array.isArray(p.items) && p.items.length > 0 && (
                            <span style={{ marginLeft: 6, color: '#4f46e5', fontWeight: 700 }}>
                              • {p.items.length} product{p.items.length > 1 ? "s" : ""}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="num-cell" style={{ color: '#475569', fontWeight: 600 }}>₹{Number(p.totalBill || 0).toLocaleString("en-IN")}</td>
                      <td className="num-cell" style={{ color: '#059669', fontWeight: 700 }}>₹{Number(p.paidAmount || 0).toLocaleString("en-IN")}</td>
                      <td className="num-cell" style={{ fontWeight: 800, color: Number(p.dueAmount) > 0 ? '#dc2626' : '#0f172a' }}>
                        ₹{Number(p.dueAmount || 0).toLocaleString("en-IN")}
                      </td>
                      <td>
                        <span className={`badge ${p.paymentStatus === 'Paid' ? 'badge-success' : p.paymentStatus === 'Partial' ? 'badge-warning' : 'badge-error'}`}>
                          {p.paymentStatus}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button className="btn btn-secondary btn-sm" onClick={() => handleEdit(p)} title="Edit Record"><EditIcon size={13} /></button>
                          <button className="btn btn-secondary btn-sm" onClick={() => generatePDF(p)} title="Print Receipt"><FileTextIcon size={13} /></button>
                          <button className="btn btn-danger btn-sm" onClick={() => setDeleteId(p._id)} title="Delete Record"><TrashIcon size={13} /></button>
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

      {itemizedModalOpen && (
        <div className="modal-overlay" onClick={() => setItemizedModalOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 680, width: "95%", textAlign: "left" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0 }}>Itemized Sales Bill</h3>
                <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#64748b" }}>
                  Select products &amp; quantities — automatically calculates total and deducts inventory stock.
                </p>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setItemizedModalOpen(false)}><XIcon size={14} /></button>
            </div>

            <div className="responsive-grid-2-date" style={{ marginBottom: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Customer</label>
                <select
                  value={itemizedBill.customerId}
                  onChange={(e) => setItemizedBill((p) => ({ ...p, customerId: e.target.value }))}
                  style={{ width: "100%", padding: "9px 10px", borderRadius: 8, border: "1px solid #cbd5e1" }}
                >
                  {customers.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.customerName}{c.shopName ? ` (${c.shopName})` : ""} — Due: ₹{Number(c.totalDue || 0).toLocaleString("en-IN")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Date</label>
                <input
                  type="date"
                  value={itemizedBill.paymentDate}
                  onChange={(e) => setItemizedBill((p) => ({ ...p, paymentDate: e.target.value }))}
                />
              </div>
            </div>

            <div className="itemized-scroll-wrap">
              <table className="data-table mobile-entry-table mobile-entry-items">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th style={{ width: 90 }}>Qty</th>
                    <th style={{ width: 105 }}>Rate (₹)</th>
                    <th style={{ width: 105 }}>Line Total</th>
                    <th style={{ width: 45 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {itemizedBill.items.map((row, idx) => (
                    <tr key={idx}>
                      <td className="mobile-span-2" data-label="Product">
                        <select
                          value={row.productId}
                          onChange={(e) => handleItemizedRowChange(idx, "productId", e.target.value)}
                          style={{ width: "100%", padding: "7px 8px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 13 }}
                        >
                          <option value="">Select product...</option>
                          {products.map((prod) => (
                            <option key={prod._id} value={prod._id} disabled={Number(prod.stockAvailable || 0) <= 0}>
                              {prod.productName} (Stock: {prod.stockAvailable}, ₹{prod.price})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td data-label="Qty">
                        <input
                          type="number"
                          min="1"
                          value={row.quantity}
                          onChange={(e) => handleItemizedRowChange(idx, "quantity", e.target.value)}
                          style={{ width: "100%", padding: "7px", borderRadius: 6, border: "1px solid #cbd5e1" }}
                        />
                      </td>
                      <td data-label="Rate (₹)">
                        <input
                          type="number"
                          min="0"
                          value={row.unitPrice}
                          onChange={(e) => handleItemizedRowChange(idx, "unitPrice", e.target.value)}
                          style={{ width: "100%", padding: "7px", borderRadius: 6, border: "1px solid #cbd5e1" }}
                        />
                      </td>
                      <td className="num-cell" data-label="Line Total" style={{ fontWeight: 700 }}>
                        ₹{((Number(row.quantity) || 0) * (Number(row.unitPrice) || 0)).toLocaleString("en-IN")}
                      </td>
                      <td className="mobile-row-end">
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={itemizedBill.items.length === 1}
                          onClick={() => setItemizedBill((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}
                        >
                          <XIcon size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setItemizedBill((p) => ({ ...p, items: [...p.items, { productId: "", quantity: "1", unitPrice: "" }] }))}
              >
                <PlusIcon size={13} /> Add Line Item
              </button>
              <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                <div>
                  <span style={{ fontSize: 12, color: "#64748b", marginRight: 6 }}>Bill Total:</span>
                  <strong style={{ fontSize: 17, color: "#0f172a" }}>₹{itemizedSubtotal.toLocaleString("en-IN")}</strong>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: 12, color: "#64748b" }}>Paid (₹):</span>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={itemizedBill.paidAmount}
                    onChange={(e) => setItemizedBill((p) => ({ ...p, paidAmount: e.target.value }))}
                    style={{ width: 110, padding: "7px 9px", borderRadius: 8, border: "1px solid #10b981", background: "#f0fdf4", fontWeight: 700 }}
                  />
                </div>
              </div>
            </div>

            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setItemizedModalOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSaveItemizedBill}>
                <FileTextIcon size={14} /> Save Bill &amp; Print PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteId && (
        <div className="modal-overlay" onClick={() => setDeleteId(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ color: '#dc2626', marginBottom: 14 }}><AlertTriangleIcon size={32} /></div>
            <h3>Delete Transaction?</h3>
            <p>Deleting this will recalculate the customer's balance.</p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmDelete}>Yes, Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Payments;
