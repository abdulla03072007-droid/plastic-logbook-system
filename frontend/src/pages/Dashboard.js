import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import PageHeader from "../components/PageHeader";
import {
  DashboardIcon,
  PackageIcon,
  UsersIcon,
  WalletIcon,
  AlertTriangleIcon,
  ShoppingBagIcon,
  CreditCardIcon,
  SparklesIcon,
  TrendingUpIcon,
  CalendarIcon,
} from "../components/Icons";
import { reportAPI } from "../services/api";
import "../styles/Common.css";

const safeParseAdmin = () => {
  try {
    const raw = localStorage.getItem("admin");
    if (!raw || raw === "undefined" || raw === "null") return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

const STAT_CARDS = [
  { key: "totalProducts", label: "Total Products", Icon: PackageIcon, color: "indigo" },
  { key: "totalCustomers", label: "Total Customers", Icon: UsersIcon, color: "emerald" },
  { key: "todaysSales", label: "Today's Sales", Icon: TrendingUpIcon, color: "violet" },
  { key: "creditPending", label: "Pending Dues", Icon: WalletIcon, color: "amber" },
  { key: "totalPurchaseSpent", label: "Purchase Expense", Icon: ShoppingBagIcon, color: "rose" },
];

function Dashboard() {
  const [stats, setStats] = useState({
    totalProducts: 0,
    totalCustomers: 0,
    todaysSales: 0,
    todaysPaid: 0,
    creditPending: 0,
    totalPurchaseSpent: 0,
    recentPayments: [],
    recentPurchases: [],
    lowStockProducts: [],
  });
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const admin = safeParseAdmin();

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const res = await reportAPI.getDashboardStats();
        if (res.data.success) setStats(res.data.stats);
      } catch (err) {
        console.error("Error fetching stats:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, []);

  const fmt = (n) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(n || 0);

  const todayLabel = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date());

  return (
    <div className="layout">
      <Sidebar />
      <main className="main-content">
        <div className="container-fluid">
          <PageHeader
            title={`Welcome back, ${admin.username || "Admin"}`}
            subtitle="Overview of your inventory, sales, and customer collections"
            icon={<DashboardIcon size={20} />}
            rightElement={
              <div className="pill-date-badge">
                <CalendarIcon size={14} />
                <span>{todayLabel}</span>
              </div>
            }
          />

          <div className="stat-grid">
            {STAT_CARDS.map(({ key, label, Icon, color }) => (
              <div key={key} className="stat-card">
                <div className={`stat-icon ${color}`}>
                  <Icon size={20} />
                </div>
                <div className="stat-body">
                  <div className="stat-value">
                    {loading
                      ? "—"
                      : (key.includes("Sales") || key.includes("Pending") || key.includes("Spent")
                          ? fmt(stats[key])
                          : stats[key])}
                  </div>
                  <div className="stat-label">{label}</div>
                  {!loading && key === "todaysSales" && (
                    <div className="stat-sub">Collected: {fmt(stats.todaysPaid)}</div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="dash-quick-strip">
            <Link to="/payments" className="dash-quick-card">
              <div className="dash-quick-icon" style={{ color: "#4f46e5" }}>
                <CreditCardIcon size={18} />
              </div>
              <div>
                <div className="dash-quick-title">Record Payment</div>
                <div className="dash-quick-sub">Bills &amp; collections</div>
              </div>
            </Link>
            <Link to="/products" className="dash-quick-card">
              <div className="dash-quick-icon" style={{ color: "#059669", background: "#ecfdf5" }}>
                <PackageIcon size={18} />
              </div>
              <div>
                <div className="dash-quick-title">Manage Stock</div>
                <div className="dash-quick-sub">Products &amp; pricing</div>
              </div>
            </Link>
            <Link to="/customers" className="dash-quick-card">
              <div className="dash-quick-icon" style={{ color: "#0284c7", background: "#eff6ff" }}>
                <UsersIcon size={18} />
              </div>
              <div>
                <div className="dash-quick-title">Customers</div>
                <div className="dash-quick-sub">Directory &amp; dues</div>
              </div>
            </Link>
            <Link to="/purchases" className="dash-quick-card">
              <div className="dash-quick-icon" style={{ color: "#d97706", background: "#fffbeb" }}>
                <ShoppingBagIcon size={18} />
              </div>
              <div>
                <div className="dash-quick-title">Purchases</div>
                <div className="dash-quick-sub">Supplier bills &amp; PDF</div>
              </div>
            </Link>
            <Link to="/ai-assistant" className="dash-quick-card">
              <div className="dash-quick-icon" style={{ color: "#7c3aed", background: "#f5f3ff" }}>
                <SparklesIcon size={18} />
              </div>
              <div>
                <div className="dash-quick-title">AI Assistant</div>
                <div className="dash-quick-sub">Voice &amp; smart lookup</div>
              </div>
            </Link>
          </div>

          <div className="dashboard-row">
            <div className="card-panel">
              <div className="panel-header-row">
                <h3 className="panel-title">Recent Payments</h3>
                <Link to="/payments" className="panel-link-btn">View all →</Link>
              </div>
              <div className="activity-list">
                {stats.recentPayments.length === 0 ? (
                  <p className="empty-msg">No recent payments recorded yet.</p>
                ) : (
                  stats.recentPayments.map((p) => (
                    <div key={p._id} className="activity-item">
                      <div className="activity-icon pay" style={{ color: "#059669" }}>
                        <CreditCardIcon size={16} />
                      </div>
                      <div className="activity-details">
                        <div className="activity-main">{p.customerName}</div>
                        <div className="activity-sub">{p.shopName || "Walk-in"} • {p.paymentStatus}</div>
                      </div>
                      <div className="activity-amount num-cell">+{fmt(p.paidAmount)}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="card-panel">
              <div className="panel-header-row">
                <h3 className="panel-title">Low Stock Alerts</h3>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {stats.lowStockProducts.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => navigate("/purchases", { state: { restockItems: stats.lowStockProducts } })}
                      style={{ fontSize: 12, padding: "4px 10px" }}
                    >
                      <ShoppingBagIcon size={12} /> Restock All
                    </button>
                  )}
                  <Link to="/products" className="panel-link-btn">Manage →</Link>
                </div>
              </div>
              <div className="activity-list">
                {stats.lowStockProducts.length === 0 ? (
                  <p className="empty-msg">All stock levels look healthy.</p>
                ) : (
                  stats.lowStockProducts.map((p) => (
                    <div key={p._id} className="activity-item">
                      <div className="activity-icon stock" style={{ color: "#dc2626" }}>
                        <AlertTriangleIcon size={16} />
                      </div>
                      <div className="activity-details">
                        <div className="activity-main">{p.productName} {p.size ? `(${p.size})` : ""}</div>
                        <div className="activity-sub">{p.productType || "General"}</div>
                      </div>
                      <div className="activity-amount danger num-cell">{p.stockAvailable} left</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Dashboard;