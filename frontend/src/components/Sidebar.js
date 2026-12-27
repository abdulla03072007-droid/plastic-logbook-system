import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  DashboardIcon,
  PackageIcon,
  UsersIcon,
  CreditCardIcon,
  ShoppingBagIcon,
  BarChartIcon,
  SparklesIcon,
  SettingsIcon,
  LogOutIcon,
  MenuIcon,
  XIcon,
  ArrowRightIcon,
} from "./Icons";
import "../styles/Common.css";

const NAV_ITEMS = [
  { to: "/dashboard", Icon: DashboardIcon, label: "Dashboard", mobileLabel: "Home" },
  { to: "/products", Icon: PackageIcon, label: "Products", mobileLabel: "Products" },
  { to: "/customers", Icon: UsersIcon, label: "Customers", mobileLabel: "Customers" },
  { to: "/payments", Icon: CreditCardIcon, label: "Payments", mobileLabel: "Payments" },
  { to: "/purchases", Icon: ShoppingBagIcon, label: "Purchases", mobileLabel: "Purchases" },
  { to: "/reports", Icon: BarChartIcon, label: "Reports", mobileLabel: "Reports" },
  { to: "/ai-assistant", Icon: SparklesIcon, label: "AI Assistant", mobileLabel: "AI" },
];

const MOBILE_PRIMARY_TABS = [
  { to: "/dashboard", Icon: DashboardIcon, label: "Home" },
  { to: "/products", Icon: PackageIcon, label: "Stock" },
  { to: "/payments", Icon: CreditCardIcon, label: "Bills" },
  { to: "/ai-assistant", Icon: SparklesIcon, label: "AI" },
];

const MOBILE_MORE_ROUTES = ["/customers", "/purchases", "/reports", "/profile", "/system-admin"];

const safeParseAdmin = () => {
  try {
    const raw = localStorage.getItem("admin");
    if (!raw || raw === "undefined" || raw === "null") return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
};

const safeParseTenant = () => {
  try {
    const raw = sessionStorage.getItem("activeTenant");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const Sidebar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const avatarWrapRef = useRef(null);
  const admin = safeParseAdmin();
  const activeTenant = safeParseTenant();
  const initials = (admin.username || "A").slice(0, 2).toUpperCase();
  const isMoreActive = MOBILE_MORE_ROUTES.includes(location.pathname);

  useEffect(() => {
    setMoreOpen(false);
    setAvatarMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!avatarMenuOpen) return;
    const onPointerDown = (e) => {
      if (avatarWrapRef.current && !avatarWrapRef.current.contains(e.target)) {
        setAvatarMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [avatarMenuOpen]);

  const handleLogout = () => {
    setMoreOpen(false);
    setAvatarMenuOpen(false);
    localStorage.removeItem("token");
    localStorage.removeItem("admin");
    try { sessionStorage.removeItem("activeTenant"); } catch {}
    navigate("/login", { replace: true });
  };

  const handleExitTenant = () => {
    setMoreOpen(false);
    setAvatarMenuOpen(false);
    try { sessionStorage.removeItem("activeTenant"); } catch {}
    navigate("/system-admin");
  };

  return (
    <>
      {/* ── MOBILE TOP HEADER ──────────────────────────────── */}
      <div className="mobile-header">
        <Link to="/dashboard" className="mobile-brand">
          <div className="mobile-brand-logo">
            <img
              src="/logo_premium.png?v=3"
              alt="Smart Logbook"
              style={{ width: 24, height: 24, borderRadius: 6 }}
              onError={(e) => { e.target.style.display = "none"; }}
            />
          </div>
          <div className="mobile-brand-meta">
            <span className="mobile-brand-title">Smart Logbook</span>
            {activeTenant?.username && (
              <span className="mobile-brand-sub">Store: {activeTenant.username}</span>
            )}
          </div>
        </Link>

        <div className="mobile-header-actions" ref={avatarWrapRef}>
          <button
            type="button"
            className="mobile-avatar-btn"
            onClick={() => setAvatarMenuOpen((v) => !v)}
            title="Account & Logout"
            aria-label="Account menu"
            aria-expanded={avatarMenuOpen}
          >
            {initials}
          </button>

          {avatarMenuOpen && (
            <div className="mobile-avatar-menu" role="menu">
              <div className="mobile-avatar-menu-head">
                <strong>{admin.username || "Admin"}</strong>
                {admin.email && <small>{admin.email}</small>}
              </div>
              <Link
                to="/profile"
                className="mobile-avatar-menu-item"
                onClick={() => setAvatarMenuOpen(false)}
                role="menuitem"
              >
                <SettingsIcon size={15} />
                <span>Account Settings</span>
              </Link>
              <button
                type="button"
                className="mobile-avatar-menu-item danger"
                onClick={handleLogout}
                role="menuitem"
              >
                <LogOutIcon size={15} />
                <span>Logout</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── DESKTOP SIDEBAR ────────────────────────────────── */}
      <div className="sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-inner">
            <div className="sidebar-brand-icon" style={{
              background: "#ffffff",
              padding: "5px",
              borderRadius: "10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}>
              <img src="/logo_premium.png?v=3" alt="Logo" style={{ width: 32, height: 32 }} />
            </div>
            <div className="sidebar-brand-text">
              <h2 style={{ fontSize: "0.98rem", fontWeight: 750 }}>Smart Logbook</h2>
              <span style={{ fontSize: "0.72rem", opacity: 0.72 }}>Inventory &amp; Ledger</span>
            </div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">Workspace</div>

          {NAV_ITEMS.map(({ to, Icon, label }) => {
            const isActive = location.pathname === to
              || (to === "/ai-assistant" && location.pathname === "/gemini-live");
            return (
              <Link
                key={to}
                to={to}
                className={`nav-link${isActive ? " active" : ""}`}
              >
                <span className="nav-icon">
                  <Icon size={17} />
                </span>
                <span className="nav-label">{label}</span>
              </Link>
            );
          })}
          {admin?.isSuperAdmin && (
            <Link
              to="/system-admin"
              className={`nav-link${location.pathname === "/system-admin" ? " active" : ""}`}
              style={{ marginTop: "auto", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: "10px" }}
            >
              <span className="nav-icon">
                <SettingsIcon size={17} />
              </span>
              <span className="nav-label">System Admin</span>
            </Link>
          )}
        </nav>

        <div className="sidebar-footer">
          {admin?.isSuperAdmin && activeTenant?.username && (
            <div style={{
              marginBottom: 10,
              padding: "9px 11px",
              borderRadius: 10,
              background: "rgba(99, 102, 241, 0.16)",
              border: "1px solid rgba(129, 140, 248, 0.35)",
              color: "#e0e7ff",
              fontSize: 12,
            }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                Viewing: {activeTenant.username}
              </div>
              <button
                type="button"
                onClick={handleExitTenant}
                style={{
                  background: "rgba(255,255,255,0.14)",
                  border: "none",
                  color: "#ffffff",
                  borderRadius: 6,
                  padding: "4px 8px",
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                  width: "100%",
                }}
              >
                Exit Store View
              </button>
            </div>
          )}
          <div className="admin-profile">
            <div className="admin-avatar">{initials}</div>
            <div className="admin-info" style={{ minWidth: 0, flex: 1 }}>
              <p className="admin-name" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {admin.username || "Admin"}
              </p>
              <p className="admin-email" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {admin.email || ""}
              </p>
              <Link
                to="/profile"
                className="profile-edit-link"
                style={{ fontSize: "11.5px", color: "#a5b4fc", fontWeight: 600 }}
              >
                Account Settings →
              </Link>
            </div>
          </div>
          <button id="logout-btn" className="logout-btn" onClick={handleLogout}>
            <span className="nav-icon" style={{ width: 20, height: 20 }}>
              <LogOutIcon size={16} />
            </span>
            <span className="nav-label">Logout</span>
          </button>
        </div>
      </div>

      {/* ── MOBILE BOTTOM NAVIGATION (5 clean tabs) ──────── */}
      <div className="mobile-bottom-nav">
        {MOBILE_PRIMARY_TABS.map(({ to, Icon, label }) => {
          const isActive = location.pathname === to
            || (to === "/ai-assistant" && location.pathname === "/gemini-live");
          return (
            <Link
              key={to}
              to={to}
              className={`mobile-nav-link${isActive ? " active" : ""}`}
            >
              <span className="mobile-nav-icon">
                <Icon size={20} />
              </span>
              <span className="mobile-nav-label">{label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`mobile-nav-link mobile-nav-more-btn${moreOpen || isMoreActive ? " active" : ""}`}
          aria-expanded={moreOpen}
        >
          <span className="mobile-nav-icon">
            {moreOpen ? <XIcon size={20} /> : <MenuIcon size={20} />}
          </span>
          <span className="mobile-nav-label">More</span>
        </button>
      </div>

      {/* ── ANDROID MORE BOTTOM SHEET ──────────────────────── */}
      {moreOpen && (
        <div className="mobile-more-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="mobile-more-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-more-handle" />
            <div className="mobile-more-user">
              <div className="admin-avatar">{initials}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="mobile-more-uname">{admin.username || "Admin"}</div>
                <div className="mobile-more-uemail">{admin.email || "Smart Logbook Store"}</div>
              </div>
              <button
                type="button"
                className="mobile-more-close"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
              >
                <XIcon size={18} />
              </button>
            </div>

            <div className="mobile-more-list">
              <Link to="/customers" className={`mobile-more-item${location.pathname === "/customers" ? " active" : ""}`}>
                <span className="mobile-more-item-icon indigo"><UsersIcon size={18} /></span>
                <span className="mobile-more-item-text">
                  <strong>Customers</strong>
                  <small>Buyers, pending dues &amp; ledger</small>
                </span>
                <ArrowRightIcon size={15} />
              </Link>

              <Link to="/purchases" className={`mobile-more-item${location.pathname === "/purchases" ? " active" : ""}`}>
                <span className="mobile-more-item-icon emerald"><ShoppingBagIcon size={18} /></span>
                <span className="mobile-more-item-text">
                  <strong>Purchases</strong>
                  <small>Supplier bills &amp; bill scanner</small>
                </span>
                <ArrowRightIcon size={15} />
              </Link>

              <Link to="/reports" className={`mobile-more-item${location.pathname === "/reports" ? " active" : ""}`}>
                <span className="mobile-more-item-icon violet"><BarChartIcon size={18} /></span>
                <span className="mobile-more-item-text">
                  <strong>Reports</strong>
                  <small>Sales analytics, dues &amp; PDF export</small>
                </span>
                <ArrowRightIcon size={15} />
              </Link>

              <Link to="/profile" className={`mobile-more-item${location.pathname === "/profile" ? " active" : ""}`}>
                <span className="mobile-more-item-icon amber"><SettingsIcon size={18} /></span>
                <span className="mobile-more-item-text">
                  <strong>Account Settings</strong>
                  <small>Store name, UPI ID, GSTIN &amp; password</small>
                </span>
                <ArrowRightIcon size={15} />
              </Link>

              {admin?.isSuperAdmin && (
                <Link to="/system-admin" className={`mobile-more-item${location.pathname === "/system-admin" ? " active" : ""}`}>
                  <span className="mobile-more-item-icon indigo"><SettingsIcon size={18} /></span>
                  <span className="mobile-more-item-text">
                    <strong>System Admin</strong>
                    <small>Manage all tenant stores</small>
                  </span>
                  <ArrowRightIcon size={15} />
                </Link>
              )}
            </div>

            {admin?.isSuperAdmin && activeTenant?.username && (
              <button type="button" className="btn btn-secondary btn-full" style={{ marginBottom: 10 }} onClick={handleExitTenant}>
                Exit Store View ({activeTenant.username})
              </button>
            )}

            <button type="button" className="mobile-more-logout" onClick={handleLogout}>
              <LogOutIcon size={16} />
              <span>Logout</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;

