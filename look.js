/* LEVEL-UP: the look. Three looks: midnight (the standard), dark and light. Loaded in <head> on every page, after
   i18n.js where a page has it, so the choice is set before anything shows and the button speaks the page's language.
   Remembered per browser ("levelup.theme"). The colours themselves are in look.css (html[data-theme="…"]).
   - A button next to every NL | EN switch (added below) goes to the next look.
   - [data-theme-set="midnight|dark|light"] picks one (Profile -> Settings -> Look). */
(function () {
  const KEY = "levelup.theme";
  const root = document.documentElement;
  const tr = (s) => (typeof window.t === "function" ? window.t(s) : s);
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  // each look: the colour of the phone's own bar, the name on the button that leads to it, and its icon
  const LOOKS = {
    dark: { bar: "#0b0c0e", label: "Dark look", icon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>') },
    light: { bar: "#f5f6f2", label: "Light look", icon: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>') },
    midnight: { bar: "#0d0f1a", label: "Midnight look", icon: svg('<path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"/><path d="M18.5 15.5l.8 2 2 .7-2 .7-.8 2-.8-2-2-.7 2-.7z"/>') },
  };
  const ORDER = ["midnight", "dark", "light"];
  // who never chose gets Midnight; a stored choice (also "dark") is kept
  const known = (v) => (ORDER.includes(v) ? v : "midnight");
  let theme = "midnight";
  try { theme = known(localStorage.getItem(KEY)); } catch { /* storage unavailable */ }
  const next = () => ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
  function paint() {
    root.dataset.theme = theme;
    window.LEVELUP_THEME = theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", LOOKS[theme].bar));
    document.querySelectorAll("button[data-theme-switch]").forEach((el) => {
      const to = LOOKS[next()];
      el.innerHTML = `${to.icon}<span>${tr(to.label)}</span>`;
      el.setAttribute("aria-label", tr(to.label));
      el.title = tr(to.label);
    });
    document.querySelectorAll("[data-theme-set]").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.themeSet === theme)));
  }
  window.setTheme = (value) => {
    theme = known(value);
    try { localStorage.setItem(KEY, theme); } catch { /* storage unavailable */ }
    paint();
    document.dispatchEvent(new CustomEvent("levelup:theme", { detail: theme }));
  };
  document.addEventListener("click", (event) => {
    const pick = event.target.closest?.("[data-theme-set]");
    if (pick) { window.setTheme(pick.dataset.themeSet); return; }
    if (event.target.closest?.("button[data-theme-switch]")) window.setTheme(next());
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
  // what is drawn later (the settings tab) gets the right choice marked too
  document.addEventListener("levelup:change", paint);
})();
