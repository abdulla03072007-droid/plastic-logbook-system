import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  DashboardIcon,
  PackageIcon,
  UsersIcon,
  CreditCardIcon,
  ShoppingBagIcon,
  BarChartIcon,
  SparklesIcon,
  MicIcon,
  TrendingUpIcon,
  ArrowRightIcon,
  CheckIcon,
} from "../components/Icons";
import "../styles/Home.css";

const COPY = {
  en: {
    pill: "Built for All Stores • Android & Desktop",
    heroTitleLead: "Run your shop",
    heroTitleAccent: "stock, bills & dues",
    heroTitleEnd: "with zero stress.",
    heroDesc:
      "Manage products, supplier purchases, customer credit ledgers, and ask your Tamil & English Voice AI Assistant — cleanly designed for phones and PCs.",
    ctaPrimaryLoggedIn: "Open Dashboard",
    ctaSecondaryLoggedIn: "Try AI Assistant",
    ctaPrimaryGuest: "Sign In to Store",
    ctaSecondaryGuest: "Create Free Account",
    navRegisterGuest: "Register",
    badges: [
      "Works on Android & PC",
      "Tamil + English Voice AI",
      "Instant PDF & UPI Links",
    ],
    previewHeader: "Smart Store Preview",
    previewLive: "Live Sync",
    previewSalesLabel: "Today's Sales",
    previewDuesLabel: "Pending Dues",
    previewStockLabel: "Low Stock",
    previewStockVal: "2 Items",
    previewVoicePrompt: "\"Change Rice price to ₹65 and show stock\"",
    previewVoiceReply: "Updated Rice to ₹65/kg. Stock: 120 kg remaining.",
    sectionTitle: "Everything your business uses daily",
    sectionSub: "Tap any module to jump straight into your workspace.",
    features: [
      {
        to: "/products",
        Icon: PackageIcon,
        tone: "indigo",
        title: "Products & Stock",
        desc: "Add items, import CSVs, track unit prices, and spot low stock before you run out.",
      },
      {
        to: "/payments",
        Icon: CreditCardIcon,
        tone: "emerald",
        title: "Billing & Collections",
        desc: "Create itemized bills, auto-deduct stock, and share instant UPI payment links.",
      },
      {
        to: "/customers",
        Icon: UsersIcon,
        tone: "sky",
        title: "Customer Khata",
        desc: "Track credit balances, overdue reminders, and complete customer ledgers.",
      },
      {
        to: "/purchases",
        Icon: ShoppingBagIcon,
        tone: "amber",
        title: "Purchases & Scan",
        desc: "Snap a photo of paper supplier bills to auto-fill items and restock inventory.",
      },
      {
        to: "/reports",
        Icon: BarChartIcon,
        tone: "rose",
        title: "Profit & Reports",
        desc: "View 7-day sales vs purchases, top-selling items, and download CSV or PDF.",
      },
      {
        to: "/ai-assistant",
        Icon: SparklesIcon,
        tone: "violet",
        title: "Voice AI Assistant",
        desc: "Speak naturally in Tamil or English to look up dues, stock, or update prices.",
      },
    ],
    stepsTitle: "Simple workflow in 3 quick steps",
    steps: [
      {
        num: "01",
        title: "Add Stock or Scan Bills",
        desc: "Enter items once, import CSV, or scan supplier bills using your phone camera.",
      },
      {
        num: "02",
        title: "Bill Customers & Track Dues",
        desc: "Record partial or full payments, collect via UPI, and keep balances accurate.",
      },
      {
        num: "03",
        title: "Ask AI Anytime",
        desc: "Tap the mic and ask in Tamil or English — get instant answers and voice replies.",
      },
    ],
    ctaBannerTitle: "Ready to keep your daily accounts crystal clear?",
    ctaBannerSub: "Open your store dashboard or register a new shop workspace in seconds.",
    footerLeft: "Smart Logbook • Inventory, Ledger & Voice AI",
    footerRight: "Designed for Android Mobile & Desktop PC",
  },
  ta: {
    pill: "எல்லா கடைகளுக்கும் • மொபைல் & கணினி",
    heroTitleLead: "உங்கள் கடை",
    heroTitleAccent: "சரக்கு, பில் & பாக்கி",
    heroTitleEnd: "எல்லாம் ஒரே இடத்தில்.",
    heroDesc:
      "பொருட்கள் இருப்பு, வாடிக்கையாளர் கணக்கு, சப்ளையர் பில் மற்றும் தமிழ் / ஆங்கில AI குரல் உதவியாளர் — Android மற்றும் PC-க்கு எளிய வடிவமைப்பு.",
    ctaPrimaryLoggedIn: "டாஷ்போர்டு திற",
    ctaSecondaryLoggedIn: "AI உதவியாளர்",
    ctaPrimaryGuest: "உள்நுழையவும்",
    ctaSecondaryGuest: "புதிய கடை பதிவு",
    navRegisterGuest: "பதிவு",
    badges: [
      "Android & PC இரண்டிலும் எளிது",
      "தமிழ் + ஆங்கில குரல் AI",
      "உடனடி PDF & UPI பகிர்வு",
    ],
    previewHeader: "ஸ்மார்ட் கடை முன்னோட்டம்",
    previewLive: "நேரடி இணைப்பு",
    previewSalesLabel: "இன்றைய விற்பனை",
    previewDuesLabel: "வர வேண்டிய பாக்கி",
    previewStockLabel: "குறைந்த இருப்பு",
    previewStockVal: "2 பொருள்",
    previewVoicePrompt: "\"அரிசி விலை ₹65 ஆக்கு, இருப்பு காட்டு\"",
    previewVoiceReply: "அரிசி விலை ₹65/kg ஆக மாற்றப்பட்டது. இருப்பு: 120 kg.",
    sectionTitle: "தினசரி கடை நிர்வாகத்திற்கு தேவையான அனைத்தும்",
    sectionSub: "தேவையான பகுதியைத் தட்டி உடனே பயன்படுத்தலாம்.",
    features: [
      {
        to: "/products",
        Icon: PackageIcon,
        tone: "indigo",
        title: "பொருட்கள் & இருப்பு",
        desc: "விலை, இருப்பு, CSV பதிவேற்றம் மற்றும் குறைந்த சரக்கு எச்சரிக்கைகள்.",
      },
      {
        to: "/payments",
        Icon: CreditCardIcon,
        tone: "emerald",
        title: "பில் & வசூல்",
        desc: "பொருள் வாரியான பில், தானியங்கி இருப்பு குறைப்பு மற்றும் UPI இணைப்பு.",
      },
      {
        to: "/customers",
        Icon: UsersIcon,
        tone: "sky",
        title: "வாடிக்கையாளர் கணக்கு",
        desc: "பாக்கி விவரம், பழைய பில்கள் மற்றும் முழு லெட்ஜர் சரிபார்ப்பு.",
      },
      {
        to: "/purchases",
        Icon: ShoppingBagIcon,
        tone: "amber",
        title: "கொள்முதல் & பில் ஸ்கேன்",
        desc: "காகித பில்லை போட்டோ எடுத்து சரக்கு இருப்பை உடனே சேர்க்கலாம்.",
      },
      {
        to: "/reports",
        Icon: BarChartIcon,
        tone: "rose",
        title: "வருமானம் & அறிக்கை",
        desc: "7 நாள் விற்பனை, கொள்முதல் ஒப்பீடு மற்றும் PDF / CSV பதிவிறக்கம்.",
      },
      {
        to: "/ai-assistant",
        Icon: SparklesIcon,
        tone: "violet",
        title: "தமிழ் குரல் AI",
        desc: "தமிழில் பேசி சரக்கு, பாக்கி மற்றும் விலை மாற்றங்களை உடனே செய்யலாம்.",
      },
    ],
    stepsTitle: "3 எளிய படிகளில் உங்கள் கடை கணக்கு",
    steps: [
      {
        num: "01",
        title: "பொருள் & பில் சேர்க்கவும்",
        desc: "பொருட்களைச் சேர்க்கவும் அல்லது காகித பில்லை கேமராவில் ஸ்கேன் செய்யவும்.",
      },
      {
        num: "02",
        title: "விற்பனை & பாக்கி பதிவு",
        desc: "பணம் வரவு, பாக்கி மற்றும் UPI இணைப்புகளை எளிதாகக் கையாளவும்.",
      },
      {
        num: "03",
        title: "AI உதவியாளரிடம் கேளுங்கள்",
        desc: "மைக் அழுத்தி தமிழில் பேசினால் உடனடி பதில் & குரல் வசதி.",
      },
    ],
    ctaBannerTitle: "உங்கள் கடை கணக்குகளை இன்னும் எளிதாக்கத் தயாரா?",
    ctaBannerSub: "உங்கள் டாஷ்போர்டைத் திறக்கவும் அல்லது புதிய கடை கணக்கைத் தொடங்கவும்.",
    footerLeft: "Smart Logbook • கடை இருப்பு, கணக்கு & குரல் AI",
    footerRight: "Android மொபைல் & கணினிக்கு ஏற்றது",
  },
};

function Home() {
  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem("aiMiniLang") === "ta-IN" ? "ta" : "en";
    } catch {
      return "en";
    }
  });

  const isLoggedIn = Boolean(localStorage.getItem("token"));
  const t = COPY[lang];

  const handleLangSwitch = (next) => {
    setLang(next);
    try {
      localStorage.setItem("aiMiniLang", next === "ta" ? "ta-IN" : "en-IN");
    } catch {}
  };

  return (
    <div className="home-page">
      <header className="home-nav">
        <div className="home-container home-nav-inner">
          <Link to="/" className="home-brand">
            <span className="home-brand-logo">
              <img src="/logo_premium.png?v=3" alt="Smart Logbook" />
            </span>
            <span className="home-brand-text">
              <span className="home-brand-name">Smart Logbook</span>
              <span className="home-brand-sub">Inventory &amp; Ledger</span>
            </span>
          </Link>

          <nav className="home-nav-actions" aria-label="Primary actions">
            <div className="home-lang-pill" role="group" aria-label="Language switch">
              <button
                type="button"
                className={lang === "en" ? "active" : ""}
                onClick={() => handleLangSwitch("en")}
              >
                EN
              </button>
              <button
                type="button"
                className={lang === "ta" ? "active" : ""}
                onClick={() => handleLangSwitch("ta")}
              >
                தமிழ்
              </button>
            </div>

            {isLoggedIn ? (
              <Link to="/dashboard" className="home-btn home-btn-primary">
                <DashboardIcon size={15} />
                <span>{t.ctaPrimaryLoggedIn}</span>
              </Link>
            ) : (
              <>
                <Link to="/login" className="home-btn home-btn-ghost home-hide-xs">
                  {t.ctaPrimaryGuest}
                </Link>
                <Link to="/register" className="home-btn home-btn-primary">
                  <span className="home-nav-full">{t.ctaSecondaryGuest}</span>
                  <span className="home-nav-short">{t.navRegisterGuest}</span>
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="home-main">
        {/* ── Hero Section ──────────────────────────────────── */}
        <section className="home-hero">
          <div className="home-container home-hero-grid">
            <div className="home-hero-copy">
              <span className="home-pill">
                <SparklesIcon size={13} />
                <span>{t.pill}</span>
              </span>

              <h1>
                {t.heroTitleLead}{" "}
                <span className="home-title-gradient">{t.heroTitleAccent}</span>{" "}
                {t.heroTitleEnd}
              </h1>

              <p className="home-lead">{t.heroDesc}</p>

              <div className="home-cta-row">
                {isLoggedIn ? (
                  <>
                    <Link to="/dashboard" className="home-btn home-btn-primary home-btn-lg">
                      <span>{t.ctaPrimaryLoggedIn}</span>
                      <ArrowRightIcon size={16} />
                    </Link>
                    <Link to="/ai-assistant" className="home-btn home-btn-outline home-btn-lg">
                      <SparklesIcon size={16} />
                      <span>{t.ctaSecondaryLoggedIn}</span>
                    </Link>
                  </>
                ) : (
                  <>
                    <Link to="/login" className="home-btn home-btn-primary home-btn-lg">
                      <span>{t.ctaPrimaryGuest}</span>
                      <ArrowRightIcon size={16} />
                    </Link>
                    <Link to="/register" className="home-btn home-btn-outline home-btn-lg">
                      <span>{t.ctaSecondaryGuest}</span>
                    </Link>
                  </>
                )}
              </div>

              <div className="home-badge-row">
                {t.badges.map((item) => (
                  <span key={item} className="home-trust-chip">
                    <CheckIcon size={13} />
                    <span>{item}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* ── Visual Live Store + AI Preview Card ──────── */}
            <div className="home-preview-wrap">
              <div className="home-preview-card" aria-label="Workspace preview">
                <div className="home-preview-top">
                  <div className="home-preview-title">
                    <span className="home-preview-icon">
                      <TrendingUpIcon size={15} />
                    </span>
                    <span>{t.previewHeader}</span>
                  </div>
                  <span className="home-preview-status">
                    <span className="home-live-dot" />
                    {t.previewLive}
                  </span>
                </div>

                <div className="home-preview-stats">
                  <div className="home-preview-stat accent-indigo">
                    <small>{t.previewSalesLabel}</small>
                    <strong>₹18,450</strong>
                  </div>
                  <div className="home-preview-stat accent-amber">
                    <small>{t.previewDuesLabel}</small>
                    <strong>₹6,200</strong>
                  </div>
                  <div className="home-preview-stat accent-rose">
                    <small>{t.previewStockLabel}</small>
                    <strong>{t.previewStockVal}</strong>
                  </div>
                  <div className="home-preview-stat accent-emerald">
                    <small>Voice AI</small>
                    <strong>தமிழ் • EN</strong>
                  </div>
                </div>

                <div className="home-preview-ai">
                  <div className="home-ai-q">
                    <MicIcon size={14} />
                    <span>{t.previewVoicePrompt}</span>
                  </div>
                  <div className="home-ai-a">
                    <SparklesIcon size={14} />
                    <span>{t.previewVoiceReply}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Feature Modules Grid ─────────────────────────── */}
        <section className="home-features">
          <div className="home-container">
            <div className="home-section-head">
              <h2>{t.sectionTitle}</h2>
              <p>{t.sectionSub}</p>
            </div>

            <div className="home-feature-grid">
              {t.features.map(({ to, Icon, tone, title, desc }) => (
                <Link
                  key={title}
                  to={isLoggedIn ? to : "/login"}
                  className={`home-feature-card tone-${tone}`}
                >
                  <div className="home-feature-head">
                    <div className={`home-feature-icon ${tone}`}>
                      <Icon size={20} />
                    </div>
                    <span className="home-feature-arrow">
                      <ArrowRightIcon size={15} />
                    </span>
                  </div>
                  <h3>{title}</h3>
                  <p>{desc}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* ── 3-Step Workflow ──────────────────────────────── */}
        <section className="home-steps-section">
          <div className="home-container">
            <div className="home-section-head">
              <h2>{t.stepsTitle}</h2>
            </div>

            <div className="home-steps-grid">
              {t.steps.map((step) => (
                <div key={step.num} className="home-step-card">
                  <span className="home-step-num">{step.num}</span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Bottom CTA Banner ────────────────────────────── */}
        <section className="home-cta-section">
          <div className="home-container">
            <div className="home-cta-banner">
              <div className="home-cta-banner-copy">
                <h2>{t.ctaBannerTitle}</h2>
                <p>{t.ctaBannerSub}</p>
              </div>
              <div className="home-cta-banner-actions">
                <Link
                  to={isLoggedIn ? "/dashboard" : "/login"}
                  className="home-btn home-btn-white home-btn-lg"
                >
                  <span>{isLoggedIn ? t.ctaPrimaryLoggedIn : t.ctaPrimaryGuest}</span>
                  <ArrowRightIcon size={16} />
                </Link>
                {!isLoggedIn && (
                  <Link to="/register" className="home-btn home-btn-glass home-btn-lg">
                    <span>{t.ctaSecondaryGuest}</span>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="home-container home-footer-inner">
          <span>{t.footerLeft}</span>
          <span>{t.footerRight}</span>
        </div>
      </footer>
    </div>
  );
}

export default Home;
