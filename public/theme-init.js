(function () {
  try {
    var saved = localStorage.getItem("headandheart_theme");
    var theme = saved === "light" || saved === "dark"
      ? saved
      : (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    document.documentElement.dataset.theme = theme;
    var accent = localStorage.getItem("headandheart_color_theme");
    if (
      accent &&
      ["ocean", "forest", "lavender", "amber", "coral", "teal", "crimson", "indigo", "mono"].indexOf(accent) !== -1
    ) {
      document.documentElement.dataset.accent = accent;
    }
    if (window.location.pathname.indexOf("/u/") === 0 || window.location.pathname.startsWith("/lists/") || window.location.pathname.startsWith("/media/")) {
      document.documentElement.dataset.routeHydrating = "1";
    }
  } catch (e) {}
})();
