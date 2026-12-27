import React from "react";
import { useNavigate } from "react-router-dom";
import { DashboardIcon, SearchIcon, XIcon } from "./Icons";

const PageHeader = ({ title, icon, subtitle, rightElement, search, setSearch, placeholder }) => {
  const navigate = useNavigate();
  let activeTenant = null;
  try {
    const raw = sessionStorage.getItem("activeTenant");
    if (raw) activeTenant = JSON.parse(raw);
  } catch {}

  const handleExitTenant = () => {
    try { sessionStorage.removeItem("activeTenant"); } catch {}
    navigate("/system-admin");
  };

  return (
    <div className="ph-header">
      {activeTenant?.username && (
        <div style={{
          marginBottom: 14,
          padding: "9px 14px",
          borderRadius: 10,
          background: "#eef2ff",
          border: "1px solid #c7d2fe",
          color: "#312e81",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          fontSize: 13,
          fontWeight: 600,
        }}>
          <span>Managing store account: <strong>{activeTenant.username}</strong></span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExitTenant}>
            Exit Store View
          </button>
        </div>
      )}
      <div className="ph-top-row">
        <div className="ph-title-group">
          <div className="ph-icon-box">
            {icon || <DashboardIcon size={20} />}
          </div>
          <div style={{ minWidth: 0 }}>
            <h1 className="ph-title">{title}</h1>
            {subtitle && <p className="ph-subtitle">{subtitle}</p>}
          </div>
        </div>
        {rightElement && <div>{rightElement}</div>}
      </div>

      {setSearch && (
        <div className="ph-search-wrap">
          <span style={{ color: "#94a3b8", display: "flex", alignItems: "center" }}>
            <SearchIcon size={17} />
          </span>
          <input
            className="ph-search-input"
            placeholder={placeholder || "Search..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="ph-search-clear"
              onClick={() => setSearch("")}
              aria-label="Clear search"
            >
              <XIcon size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default PageHeader;
