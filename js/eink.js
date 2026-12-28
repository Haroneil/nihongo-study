/* E-ink mode (v3.14.11): black-and-white, large type/targets, no motion.
   Loaded synchronously in <head> on every page so the saved preference is
   applied before first paint (no colour flash on BOOX / e-readers).
   Preference key follows the existing "nihongo:<name>" localStorage pattern. */
(function () {
  "use strict";
  var KEY = "nihongo:einkMode";

  function read() {
    try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; }
  }
  var on = read();

  var css = [
    /* Palette: pure black on white; every colour variable collapses to B/W */
    "html.eink{--bg:#fff;--surface:#fff;--surface-soft:#fff;--surface-2:#fff;",
    "--surface-alt:#fff;--bar-bg:#fff;",
    "--text:#000;--text-muted:#000;--primary:#000;--primary-hover:#000;",
    "--primary-soft:#fff;--accent:#000;--accent-soft:#fff;--success:#000;",
    "--success-soft:#fff;--warning:#000;--warning-soft:#fff;--border:#000;",
    "--shadow:none;--radius:6px;--radius-sm:6px;scroll-behavior:auto!important}",
    "html.eink body{background:#fff;color:#000;font-size:18px;line-height:1.65}",
    /* No motion / decoration that causes ghosting */
    "html.eink *,html.eink *::before,html.eink *::after{animation:none!important;",
    "transition:none!important;scroll-behavior:auto!important;box-shadow:none!important;",
    "text-shadow:none!important;background-image:none!important}",
    "html.eink .app-header,html.eink .nav-bar{position:static!important;transform:none!important}",
    "html.eink .brand-badge{background:#000!important;color:#fff!important;border:2px solid #000}",
    "html.eink .offline-dot{background:#000!important;border:1px solid #000}",
    /* Larger reading text; ruby readings big enough to actually read */
    "html.eink p,html.eink li,html.eink .panel-desc,html.eink .card{font-size:1.06rem}",
    "html.eink ruby rt{font-size:.74em!important;color:#000!important;font-weight:700}",
    "html.eink .panel-title{font-size:1.5rem}",
    "html.eink a{color:#000!important;text-decoration:underline;text-underline-offset:3px}",
    /* Hard-coded colours that bypass the variables (v3.14.11 sweep):
       .tip-box is #1e3a8a navy on accent-soft, so it stayed blue on white;
       the rest are amber/green tints, inline red text and JS-set colours. */
    "html.eink .tip-box{background:#fff!important;color:#000!important;",
    "border:2px solid #000;text-decoration:underline;text-underline-offset:3px}",
    "html.eink .kana-word-tag,html.eink .grammar-formnote,",
    "html.eink .vocab-card.mastered,html.eink .grammar-card.mastered,",
    "html.eink #mockExam .mock-evidence{background:#fff!important;color:#000!important;",
    "border-color:#000!important}",
    "html.eink .kana-cell.empty{border-color:#000!important}",
    "html.eink #kanaQuizFb{color:#000!important}",
    "html.eink #resetOpenModalBtn,html.eink button[data-pack-rm]{color:#000!important;",
    "border-color:#000!important}",
    "html.eink strong[style*='#dc2626']{color:#000!important}",
    "html.eink button[data-ropt]{background:#fff!important;color:#000!important}",
    "html.eink button[data-ropt][style*='rgba(22,163,74']{border:4px solid #000!important}",
    "html.eink button[data-ropt][style*='rgba(220,38,38']{border:4px dashed #000!important}",
    "html.eink #strokeSvg path{stroke:#000!important}",
    "html.eink #strokeSvg line{stroke:#000!important;stroke-opacity:.35}",
    "html.eink #strokeSvg text{fill:#000!important}",
    "html.eink .toast,html.eink .mobile-fab-btn{background:#000!important;color:#fff!important}",
    /* Big tap targets everywhere, including inline-styled small buttons */
    "html.eink button,html.eink .btn,html.eink .nav-btn,html.eink .seg-btn,",
    "html.eink select,html.eink textarea,html.eink summary,",
    "html.eink input:not([type=checkbox]):not([type=radio]):not([type=file]),",
    "html.eink [role='button']{min-height:48px!important;font-size:1rem!important;",
    "border:2px solid #000!important;background:#fff;color:#000;",
    "padding-top:10px!important;padding-bottom:10px!important}",
    "html.eink .toolbar,html.eink .quiz-options{gap:12px!important}",
    /* Nav must wrap, never scroll sideways: at E-ink type sizes the single
       overflow-x:auto row pushed right-hand items (e.g. 進度與離線設定)
       off-screen on every page. Header/nav containers grow with the rows. */
    "html.eink .app-header,html.eink .nav-bar{height:auto!important;",
    "max-height:none!important;overflow:visible!important}",
    "html.eink .header-inner{flex-wrap:wrap!important;height:auto!important;",
    "max-height:none!important;overflow:visible!important;",
    "max-width:100%;box-sizing:border-box}",
    "html.eink .header-status{flex-wrap:wrap!important;max-width:100%}",
    "html.eink .nav-inner{display:flex!important;flex-wrap:wrap!important;",
    "overflow:visible!important;overflow-x:visible!important;gap:10px!important;",
    "max-width:100%;box-sizing:border-box;height:auto!important;max-height:none!important}",
    "html.eink .nav-btn{flex:0 1 auto;min-width:0;max-width:100%;",
    "white-space:normal!important;text-align:center;justify-content:center}",
    "html.eink #readerHeader,html.eink .reader-bottom-bar{flex-wrap:wrap!important;",
    "height:auto!important;max-height:none!important;overflow:visible!important}",
    "html.eink .card,html.eink .stat-card,html.eink .flashcard{border:2px solid #000!important}",
    "html.eink .flashcard{transform:none!important}",
    "html.eink .progress-track{border:2px solid #000;background:#fff!important;height:14px}",
    "html.eink .progress-fill{background:#000!important}",
    /* Selected / active: black fill + underline + bold, never colour alone */
    "html.eink .nav-btn.active,html.eink .seg-btn.active,html.eink .cat-pill.active,",
    "html.eink .hash-chip.active,html.eink .mbb-btn.active,",
    "html.eink .level-drawer-levels button.active,html.eink .mobile-sheet-item.active{",
    "background:#000!important;color:#fff!important;font-weight:800;",
    "text-decoration:underline;text-underline-offset:3px}",
    "html.eink .kana-cell.selected,html.eink .verb-item.active,",
    "html.eink #mockExam .mock-opt.selected,html.eink #bookReader .br-lesson-btn.active{",
    "border:4px solid #000!important;background:#fff!important;color:#000!important;",
    "font-weight:800;text-decoration:underline;text-underline-offset:3px}",
    "html.eink .btn-primary,html.eink .btn-success,html.eink .btn-danger{",
    "background:#000!important;color:#fff!important;border-color:#000!important}",
    "html.eink .jlpt-badge,html.eink .badge-count,html.eink .tag-chip,",
    "html.eink .fc-badge,html.eink .offline-pill,html.eink .overall-progress-pill{",
    "background:#fff!important;color:#000!important;border:2px solid #000;font-size:.85rem}",
    "html.eink .icon-btn.learned{background:#fff!important;color:#000!important;",
    "border:3px solid #000!important;font-weight:800}",
    /* Correct vs wrong: tick/cross + solid vs dashed border, not colour */
    "html.eink .correct{border:3px solid #000!important;background:#fff!important;color:#000!important}",
    "html.eink .wrong{border:3px dashed #000!important;background:#fff!important;color:#000!important}",
    "html.eink .quiz-opt.correct::before,html.eink .kana-quiz-choice.correct::before,",
    "html.eink button.correct::before{content:'✓ ';font-weight:800}",
    "html.eink .quiz-opt.wrong::before,html.eink .kana-quiz-choice.wrong::before,",
    "html.eink button.wrong::before{content:'✗ ';font-weight:800}",
    "html.eink .feedback.correct::before{content:'✓ '}",
    "html.eink .feedback.wrong::before{content:'✗ '}",
    /* Pitch accent: force black; app.js/pitch page render line mode in e-ink */
    "html.eink .pitch-display,html.eink .pitch-display span{color:#000!important}",
    /* Mock timer warning: underline + bold instead of red */
    "html.eink #mockExam .mock-timer{font-size:1.25rem}",
    "html.eink #mockExam .mock-timer.warn{color:#000!important;",
    "text-decoration:underline;text-underline-offset:3px}",
    "html.eink input[type=checkbox],html.eink input[type=radio]{width:28px;height:28px}",
    /* Toggle button state is readable in both modes; always easy to tap */
    ".eink-toggle-btn{min-height:48px!important;padding:10px 16px!important;font-size:15px!important;font-weight:700}",
    ".eink-toggle-btn[aria-pressed='true']{background:#000;color:#fff}",
    "html.eink .eink-toggle-btn[aria-pressed='true']{background:#000!important;color:#fff!important}",
    /* Reader page (topics/reader.html) has its own stylesheet; cover it too */
    "html.eink #readerHeader,html.eink .reader-bottom-bar{background:#fff!important;color:#000!important}",
    "html.eink #lesson,html.eink #topics{font-size:1.12rem;line-height:1.8}"
  ].join("");

  var style = document.createElement("style");
  style.id = "einkModeStyle";
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);

  function apply() {
    document.documentElement.classList.toggle("eink", on);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", on ? "#ffffff" : "#e11d48");
    var btns = document.querySelectorAll("[data-eink-toggle]");
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute("aria-pressed", on ? "true" : "false");
      btns[i].textContent = on ? "E-ink 模式：開" : "E-ink 模式：關";
    }
  }
  function set(next) {
    on = !!next;
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (e) {}
    apply();
    try {
      window.dispatchEvent(new CustomEvent("nihongo:einkchange", { detail: { on: on } }));
    } catch (e) {}
  }

  apply(); /* before body paint: <html class="eink"> is set from storage */

  document.addEventListener("DOMContentLoaded", function () {
    apply();
    document.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest("[data-eink-toggle]") : null;
      if (btn) set(!on);
    });
  });

  window.NihongoEink = {
    KEY: KEY,
    isOn: function () { return on; },
    set: set,
    toggle: function () { set(!on); },
    scrollBehavior: function () { return on ? "auto" : "smooth"; }
  };
})();
