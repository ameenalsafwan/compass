export default function HomePage() {
  return (
    <main className="site-shell">
      <header className="site-header">
        <a className="brand" href="/" aria-label="البوصلة COMPASS">
          <span className="brand-mark">C</span>
          <span>
            <strong>البوصلة</strong>
            <small>COMPASS</small>
          </span>
        </a>
        <span className="header-note">مجلة معرفية متعددة اللغات</span>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">المعرفة تبدأ من السؤال الصحيح</p>
        <h1 id="hero-title">رؤية أوسع.<br />معرفة أعمق.</h1>
        <p className="hero-copy">
          البوصلة مساحة معرفية تجمع الأفكار والمراجع والرؤى في محتوى موثوق، واضح، ومتصل بالعالم.
        </p>
        <div className="hero-meta">
          <span>محتوى معرفي دائم</span>
          <span aria-hidden="true">•</span>
          <span>متعدد اللغات</span>
          <span aria-hidden="true">•</span>
          <span>مجاني للجميع</span>
        </div>
      </section>

      <section className="coming-soon" aria-labelledby="content-title">
        <div>
          <p className="eyebrow">الخطوة الأولى</p>
          <h2 id="content-title">نبني مكتبة تستحق العودة إليها.</h2>
          <p>تجري الآن تهيئة المنصة التحريرية والبنية المعرفية للمجلة.</p>
        </div>
        <span className="status-mark" aria-hidden="true">01</span>
      </section>

      <footer className="site-footer">
        <span>البوصلة COMPASS</span>
        <span>المعرفة للجميع</span>
      </footer>
    </main>
  )
}
