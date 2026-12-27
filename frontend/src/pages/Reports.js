import React, { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import {
  BarChartIcon,
  CalendarIcon,
  TrendingUpIcon,
  WalletIcon,
  AlertTriangleIcon,
  CreditCardIcon,
  MessageIcon,
  CheckIcon,
  DownloadIcon,
  FileTextIcon,
  SearchIcon,
} from "../components/Icons";
import { paymentAPI, customerAPI, reportAPI } from "../services/api";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import "../styles/Common.css";

const getIstDateOffset = (daysAgo = 0) => {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
};

function Reports() {
  const [payments, setPayments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [datePreset, setDatePreset] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const [paymentRes, customerRes, analyticsRes] = await Promise.all([
          paymentAPI.getAllPayments(),
          customerAPI.getAllCustomers(),
          reportAPI.getAnalytics().catch(() => ({ data: {} })),
        ]);
        setPayments(
          Array.isArray(paymentRes.data.payments)
            ? paymentRes.data.payments
            : (Array.isArray(paymentRes.data) ? paymentRes.data : [])
        );
        setCustomers(
          Array.isArray(customerRes.data.customers)
            ? customerRes.data.customers
            : (Array.isArray(customerRes.data) ? customerRes.data : [])
        );
        if (analyticsRes?.data?.analytics) {
          setAnalytics(analyticsRes.data.analytics);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const businessDate = getIstDateOffset(0);
  const today = businessDate;
  const sevenDaysAgo = getIstDateOffset(6);
  const currentMonth = businessDate.slice(0, 7);

  const dailyPayments = payments.filter((p) => p.paymentDate === today);
  const monthlyPayments = payments.filter(
    (p) => p.paymentDate && p.paymentDate.startsWith(currentMonth)
  );
  const pendingCustomers = customers.filter((c) => Number(c.totalDue || 0) > 0);

  const totalDues = customers.reduce((sum, customer) => sum + Math.max(0, Number(customer.totalDue || 0)), 0);
  const dailySales = dailyPayments.reduce((s, p) => s + Number(p.paidAmount || 0), 0);
  const monthlySales = monthlyPayments.reduce((s, p) => s + Number(p.paidAmount || 0), 0);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      const pDate = String(p.paymentDate || "");
      if (datePreset === "today" && pDate !== today) return false;
      if (datePreset === "7d" && (pDate < sevenDaysAgo || pDate > today)) return false;
      if (datePreset === "month" && !pDate.startsWith(currentMonth)) return false;
      if (datePreset === "custom") {
        if (fromDate && pDate < fromDate) return false;
        if (toDate && pDate > toDate) return false;
      }
      if (q) {
        const matchName = String(p.customerName || "").toLowerCase().includes(q);
        const matchShop = String(p.shopName || "").toLowerCase().includes(q);
        if (!matchName && !matchShop) return false;
      }
      return true;
    });
  }, [payments, datePreset, fromDate, toDate, search, today, sevenDaysAgo, currentMonth]);

  const last7DaysChart = useMemo(() => {
    const days = [];
    for (let i = 6; i >= 0; i -= 1) {
      const iso = getIstDateOffset(i);
      const amount = payments
        .filter((p) => p.paymentDate === iso)
        .reduce((sum, p) => sum + Number(p.paidAmount || 0), 0);
      const shortLabel = new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
        weekday: "short",
      });
      days.push({ iso, shortLabel, amount });
    }
    const maxAmount = Math.max(...days.map((d) => d.amount), 1);
    return { days, maxAmount };
  }, [payments]);

  const fmt = (n) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(n || 0);

  const exportCsv = () => {
    const headers = ["Customer", "Shop", "Total Bill", "Paid Amount", "Due Amount", "Status", "Date"];
    const escapeCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = filteredPayments.map((item) => [
      escapeCell(item.customerName),
      escapeCell(item.shopName || ""),
      Number(item.totalBill || 0),
      Number(item.paidAmount || 0),
      Number(item.dueAmount || 0),
      escapeCell(item.paymentStatus),
      escapeCell(item.paymentDate),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Transactions_Report_${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    const doc = new jsPDF();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(15, 23, 42);
    doc.text("Smart Logbook - Business Report", 14, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated: ${today}  |  Transactions: ${filteredPayments.length}  |  Pending Dues: Rs. ${totalDues}`, 14, 25);

    doc.autoTable({
      head: [["Customer", "Shop", "Total (Rs.)", "Paid (Rs.)", "Due (Rs.)", "Status", "Date"]],
      body: filteredPayments.map((item) => [
        item.customerName || "—",
        item.shopName || "—",
        Number(item.totalBill || 0).toFixed(0),
        Number(item.paidAmount || 0).toFixed(0),
        Number(item.dueAmount || 0).toFixed(0),
        item.paymentStatus || "—",
        item.paymentDate || "—",
      ]),
      startY: 32,
      theme: "grid",
      headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] },
      styles: { fontSize: 9, cellPadding: 3 },
    });

    doc.save(`Business_Report_${today}.pdf`);
  };

  const KPI_CARDS = [
    { label: "Today's Collections", value: fmt(dailySales), sub: `${dailyPayments.length} transactions`, Icon: CalendarIcon, color: "indigo" },
    { label: "Monthly Collections", value: fmt(monthlySales), sub: `${monthlyPayments.length} transactions`, Icon: TrendingUpIcon, color: "emerald" },
    { label: "Monthly Purchases", value: fmt(analytics?.monthlyPurchases || 0), sub: `Supplier dues: ${fmt(analytics?.totalSupplierDue || 0)}`, Icon: BarChartIcon, color: "rose" },
    { label: "Monthly Net Cashflow", value: fmt(analytics?.monthlyNetCashflow || 0), sub: "Collections - Purchases", Icon: TrendingUpIcon, color: (analytics?.monthlyNetCashflow || 0) >= 0 ? "violet" : "amber" },
    { label: "Total Pending Dues", value: fmt(totalDues), sub: `${pendingCustomers.length} customers`, Icon: WalletIcon, color: "amber" },
  ];

  return (
    <div className="layout">
      <Sidebar />

      <main className="main-content">
        <div className="container-fluid">
          <PageHeader
            title="Business Reports"
            subtitle="Collections, 7-day trend, pending dues, and exportable transaction history"
            icon={<BarChartIcon size={20} />}
          />

          {/* ── KPI Cards ──────────────────────────────── */}
          <div className="stat-grid">
            {KPI_CARDS.map(({ label, value, sub, Icon, color }) => (
              <div key={label} className="stat-card">
                <div className={`stat-icon ${color}`}><Icon size={20} /></div>
                <div className="stat-body">
                  <div className="stat-value">{loading ? "—" : value}</div>
                  <div className="stat-label">{label}</div>
                  <div className="stat-sub">{sub}</div>
                </div>
              </div>
            ))}
          </div>

          {/* ── 7-Day Sales vs Purchases Chart & Top Products ───── */}
          <div className="dashboard-row" style={{ marginBottom: 24 }}>
            <div className="card-panel">
              <div className="panel-header-row">
                <div>
                  <h3 className="panel-title">7-Day Collections vs Purchases</h3>
                  <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "var(--text-muted)" }}>
                    Indigo = Collections • Rose = Supplier Purchases (IST)
                  </p>
                </div>
                <span className="badge badge-info">
                  Inflow: {fmt(last7DaysChart.days.reduce((s, d) => s + d.amount, 0))}
                </span>
              </div>
              <div className="reports-7day-grid" style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 10, alignItems: "end", height: 150, paddingTop: 18 }}>
                {last7DaysChart.days.map((d) => {
                  const purchaseAmt = analytics?.days?.find((x) => x.iso === d.iso)?.purchaseExpense || 0;
                  const maxPair = Math.max(last7DaysChart.maxAmount, ...(analytics?.days || []).map((x) => x.purchaseExpense || 0), 1);
                  const salesPct = d.amount > 0 ? Math.max(12, Math.round((d.amount / maxPair) * 100)) : 6;
                  const purPct = purchaseAmt > 0 ? Math.max(12, Math.round((purchaseAmt / maxPair) * 100)) : 6;
                  return (
                    <div key={d.iso} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, height: "100%", justifyContent: "flex-end", minWidth: 0 }}>
                      <span className="num-cell reports-7day-amt" style={{ fontSize: 10.5, fontWeight: 700, color: d.amount > 0 ? "#4f46e5" : "#94a3b8" }}>
                        {d.amount > 0 ? fmt(d.amount) : "₹0"}
                      </span>
                      <div style={{ display: "flex", alignItems: "flex-end", gap: 4, width: "100%", justifyContent: "center" }}>
                        <div
                          title={`${d.iso} Collections: ${fmt(d.amount)}`}
                          style={{
                            width: "40%",
                            maxWidth: 18,
                            height: `${salesPct * 0.78}px`,
                            borderRadius: "6px 6px 3px 3px",
                            background: d.amount > 0 ? "linear-gradient(180deg, #4f46e5 0%, #818cf8 100%)" : "#e2e8f0",
                          }}
                        />
                        <div
                          title={`${d.iso} Purchases: ${fmt(purchaseAmt)}`}
                          style={{
                            width: "40%",
                            maxWidth: 18,
                            height: `${purPct * 0.78}px`,
                            borderRadius: "6px 6px 3px 3px",
                            background: purchaseAmt > 0 ? "linear-gradient(180deg, #e11d48 0%, #fb7185 100%)" : "#f1f5f9",
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 600, color: d.iso === today ? "#0f172a" : "#64748b" }}>
                        {d.iso === today ? "Today" : d.shortLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card-panel">
              <div className="panel-header-row">
                <div>
                  <h3 className="panel-title">Top-Selling Products</h3>
                  <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "var(--text-muted)" }}>
                    Ranked by itemized sales revenue
                  </p>
                </div>
                <span className="badge badge-info">
                  {(analytics?.topProducts || []).length} items
                </span>
              </div>
              {(!analytics?.topProducts || analytics.topProducts.length === 0) ? (
                <p className="empty-msg" style={{ marginTop: 24 }}>
                  No itemized sales recorded yet. Create an Itemized Bill in Payments to track top sellers!
                </p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Units Sold</th>
                        <th>Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.topProducts.map((prod) => (
                        <tr key={prod.productName}>
                          <td style={{ fontWeight: 700 }}>{prod.productName}</td>
                          <td className="num-cell">{prod.unitsSold}</td>
                          <td className="num-cell" style={{ fontWeight: 700, color: "#059669" }}>{fmt(prod.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* ── Pending Dues Table ──────────────────────── */}
          <div className="list-card" style={{ marginBottom: 24 }}>
            <div className="list-card-header" style={{ justifyContent: "flex-start", gap: 10 }}>
              <span style={{ color: "#dc2626", display: "flex" }}><AlertTriangleIcon size={18} /></span>
              <h3 style={{ margin: 0, color: "#991b1b" }}>Pending Dues ({pendingCustomers.length})</h3>
            </div>

            {pendingCustomers.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon" style={{ color: "#059669" }}><CheckIcon size={34} /></div>
                <p>No pending dues — all payments are cleared!</p>
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Shop</th>
                      <th>Phone</th>
                      <th>Due Amount</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingCustomers.map((item) => (
                      <tr key={item._id}>
                        <td style={{ fontWeight: 700 }}>{item.customerName}</td>
                        <td>{item.shopName || "—"}</td>
                        <td>{item.phoneNumber || "—"}</td>
                        <td className="num-cell" style={{ color: "#dc2626", fontWeight: 800, fontSize: 15 }}>
                          ₹{Number(item.totalDue || 0).toLocaleString("en-IN")}
                        </td>
                        <td>
                          <div className="table-actions">
                            <Link to={`/payments?search=${encodeURIComponent(item.customerName)}`} className="btn btn-primary btn-sm" style={{ textDecoration: "none" }}>
                              <CreditCardIcon size={13} /> Pay Now
                            </Link>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                const digits = String(item.phoneNumber || "").replace(/\D/g, "");
                                const phone = digits.length === 10 ? `91${digits}` : digits;
                                const msg = `Reminder: Hi ${item.customerName}, your pending balance is ₹${Number(item.totalDue || 0).toLocaleString("en-IN")}.`;
                                const url = phone.length >= 10
                                  ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
                                  : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                                window.open(url, "_blank", "noopener,noreferrer");
                              }}
                            >
                              <MessageIcon size={13} /> Remind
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

          {/* ── All Transactions + Filters & Export ─────── */}
          <div className="list-card">
            <div className="list-card-header">
              <div>
                <h3 style={{ margin: 0 }}>All Transactions ({filteredPayments.length})</h3>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {[
                  { id: "all", label: "All" },
                  { id: "today", label: "Today" },
                  { id: "7d", label: "7 Days" },
                  { id: "month", label: "This Month" },
                  { id: "custom", label: "Custom" },
                ].map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`btn btn-sm ${datePreset === preset.id ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setDatePreset(preset.id)}
                  >
                    {preset.label}
                  </button>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={exportCsv} disabled={filteredPayments.length === 0}>
                  <DownloadIcon size={13} /> CSV
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={exportPdf} disabled={filteredPayments.length === 0}>
                  <FileTextIcon size={13} /> PDF
                </button>
              </div>
            </div>

            <div style={{ padding: "12px 24px", borderBottom: "1px solid var(--card-border)", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", background: "#fafbfc" }}>
              <div className="search-box" style={{ maxWidth: 300 }}>
                <span className="search-icon"><SearchIcon size={14} /></span>
                <input
                  placeholder="Filter by customer or shop..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {datePreset === "custom" && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    style={{ padding: "7px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
                  />
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>to</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    style={{ padding: "7px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
                  />
                </div>
              )}
            </div>

            <div style={{ overflowX: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Shop</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Due</th>
                    <th>Status</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.map((item) => (
                    <tr key={item._id}>
                      <td style={{ fontWeight: 700 }}>{item.customerName}</td>
                      <td>{item.shopName || "—"}</td>
                      <td className="num-cell">{fmt(item.totalBill)}</td>
                      <td className="num-cell" style={{ color: "#059669", fontWeight: 600 }}>{fmt(item.paidAmount)}</td>
                      <td className="num-cell" style={{ color: item.dueAmount > 0 ? "#dc2626" : "#64748b", fontWeight: 700 }}>{fmt(item.dueAmount)}</td>
                      <td>
                        <span className={`badge ${item.paymentStatus === "Paid" ? "badge-success" : "badge-warning"}`}>
                          {item.paymentStatus}
                        </span>
                      </td>
                      <td>{item.paymentDate}</td>
                    </tr>
                  ))}
                  {filteredPayments.length === 0 && (
                    <tr>
                      <td colSpan="7" style={{ textAlign: "center", padding: 28, color: "var(--text-light)" }}>
                        No transactions match the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Reports;
