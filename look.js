/* LEVEL-UP: the look (dark is the standard, light can be chosen). Loaded in <head> on every page, after i18n.js
   where a page has it, so the choice is set before anything shows and the button speaks the page's language. */
// The look: dark (the standard) or light. Remembered per browser ("levelup.theme") and set here, before the page
// shows, so it never flashes. Any [data-theme-switch] switches it: a button (next to NL | EN, added below) toggles,
// a checkbox (Profile -> Settings -> Look) follows its tick. The colours themselves are in look.css.
(function () {
  const KEY = "levelup.theme";
  const root = document.documentElement;
  const tr = (s) => (typeof window.t === "function" ? window.t(s) : s);
  const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  let theme = "dark";
  try { if (localStorage.getItem(KEY) === "light") theme = "light"; } catch { /* storage unavailable */ }
  function paint() {
    root.dataset.theme = theme;
    window.LEVELUP_THEME = theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", theme === "light" ? "#f5f6f2" : "#0b0c0e"));
    document.querySelectorAll("[data-theme-switch]").forEach((el) => {
      if (el.type === "checkbox") { el.checked = theme === "light"; return; }
      const label = theme === "light" ? "Dark look" : "Light look";
      el.innerHTML = `${theme === "light" ? MOON : SUN}<span>${tr(label)}</span>`;
      el.setAttribute("aria-label", tr(label));
      el.title = tr(label);
    });
  }
  window.setTheme = (next) => {
    theme = next === "light" ? "light" : "dark";
    try { localStorage.setItem(KEY, theme); } catch { /* storage unavailable */ }
    paint();
    document.dispatchEvent(new CustomEvent("levelup:theme", { detail: theme }));
  };
  document.addEventListener("click", (event) => {
    const b = event.target.closest?.("button[data-theme-switch]");
    if (b) window.setTheme(theme === "light" ? "dark" : "light");
  });
  document.addEventListener("change", (event) => {
    const box = event.target.closest?.("input[data-theme-switch]");
    if (box) window.setTheme(box.checked ? "light" : "dark");
  });
  paint();
  document.addEventListener("DOMContentLoaded", () => {
    // the button sits right after every NL | EN switch (the top bar, the phone menu, the footer)
    document.querySelectorAll("[data-lang-switch]").forEach((sw) => {
      if (sw.nextElementSibling?.matches?.("[data-theme-switch]")) return;
      const b = document.createElement("button");
      b.type = "button"; b.className = "theme-switch"; b.dataset.themeSwitch = "";
      sw.after(b);
    });
    paint();
  });
})();
