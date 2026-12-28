(() => {
  const root = document.querySelector("[data-dashboard-procurement-api]");
  if (!root) return;
  const api = root.dataset.dashboardProcurementApi;
  const qtl = (kg) => `${(Number(kg || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Qtl`;

  function applyDashboardProcurement(data) {
      const required = Number(data.overall_required_kg || 0);
      const actual = Number(data.overall_actual_kg || 0);
      const remaining = Number(data.overall_remaining_kg || 0);
      const progress = Number(data.overall_progress_percent || 0);
      const set = (selector, value) => {
        const node = document.querySelector(selector);
        if (node) node.textContent = value;
      };
      set("[data-dashboard-required]", qtl(required));
      set("[data-dashboard-actual]", qtl(actual));
      set("[data-dashboard-remaining]", qtl(remaining));
      set("[data-dashboard-progress]", `${progress.toFixed(1)}%`);
      const bar = document.querySelector("[data-dashboard-progress-bar]");
      if (bar) bar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
  }

  async function refreshDashboardProcurement(options = {}) {
    try {
      await window.HarvestAdminCache.load("dashboard.procurement", () => window.HarvestAdminCache.requestJSON(api), {
        refresh: options.refresh === true,
        ttl: 30_000,
        onRefresh: applyDashboardProcurement,
      }).then(applyDashboardProcurement);
    } catch (error) {
      console.error("Could not refresh procurement dashboard totals", error);
    }
  }

  window.addEventListener("focus", () => refreshDashboardProcurement({ refresh: true, blocking: false }));
  window.addEventListener("harvestlink:procurement-updated", refreshDashboardProcurement);
  window.addEventListener("harvestlink:admin-cache-invalidated", (event) => {
    if (event.detail?.keys?.includes("dashboard")) refreshDashboardProcurement({ refresh: true });
  });
  refreshDashboardProcurement();
})();
