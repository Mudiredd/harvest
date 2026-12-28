(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const tableBody = $(`[data-farmer-table]`);
  const mobileList = $(`[data-farmer-mobile-list]`);
  const searchInput = $("#farmer-search");
  const statusFilter = $("#status-filter");
  const villageFilter = $("#village-filter");
  const dateFilter = $("#date-filter");
  const sortFilter = $("#sort-filter");
  const recordsSelect = $("#records-per-page");
  const emptyState = $(`[data-farmer-empty]`);
  const cacheKey = "farmers.procurement";
  let farmers = [];
  let filteredFarmers = [];
  let currentPage = 1;
  let recordsPerPage = Number(recordsSelect.value) || 10;
  let requestPromise = null;
  let hasLoaded = false;

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }
  function initials(name) { return String(name || "").trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "F"; }
  function formatDate(value) {
    if (!value) return "—";
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date);
  }
  function statusClass(status) { return String(status || "unknown").toLowerCase().replace(/[^a-z0-9-]+/g, "-"); }

  function populateVillages() {
    const selected = villageFilter.value;
    villageFilter.replaceChildren(new Option("All Villages", "all"));
    [...new Set(farmers.map((farmer) => farmer.village).filter(Boolean))].sort((a, b) => a.localeCompare(b)).forEach((village) => {
      villageFilter.add(new Option(village, village));
    });
    villageFilter.value = [...villageFilter.options].some((option) => option.value === selected) ? selected : "all";
  }

  function renderCounts(summary) {
    const counts = summary.status_counts || {};
    $("[data-total-farmers]").textContent = Number(summary.farmer_count || 0).toLocaleString("en-IN");
    $("[data-total-bookings]").textContent = Number(summary.booking_count || 0).toLocaleString("en-IN");
    $("[data-pending-bookings]").textContent = Number(counts.Pending || 0).toLocaleString("en-IN");
    $("[data-approved-bookings]").textContent = Number(counts.Approved || 0).toLocaleString("en-IN");
    $("[data-rejected-bookings]").textContent = Number(counts.Rejected || 0).toLocaleString("en-IN");
    $("[data-completed-bookings]").textContent = Number(counts.Completed || 0).toLocaleString("en-IN");
  }

  function renderDetails(farmer) {
    $("[data-details-content]").innerHTML = `<div class="farmer-detail-profile"><span class="farmer-detail-avatar">${escapeHTML(initials(farmer.name))}</span><div><h3>${escapeHTML(farmer.name || "Farmer")}</h3><span class="status-badge ${statusClass(farmer.latest_booking_status)}">${escapeHTML(farmer.latest_booking_status || "Unknown")}</span></div></div>
      <section class="farmer-detail-section"><h3>Farmer Information</h3><div class="farmer-detail-grid"><div><span>Farmer ID</span><strong>FL-${String(farmer.id).padStart(3, "0")}</strong></div><div><span>Farmer Name</span><strong>${escapeHTML(farmer.name || "—")}</strong></div><div><span>Mobile Number</span><strong>${escapeHTML(farmer.mobile || "—")}</strong></div><div><span>Village</span><strong>${escapeHTML(farmer.village || "—")}</strong></div><div><span>District</span><strong>${escapeHTML(farmer.district || "—")}</strong></div></div></section>
      <section class="farmer-detail-section"><h3>Procurement History</h3><div class="farmer-detail-grid"><div><span>Procurement Bookings</span><strong>${Number(farmer.booking_count || 0)}</strong></div><div><span>Latest Procurement Date</span><strong>${formatDate(farmer.latest_procurement_date)}</strong></div><div><span>Latest Booking Status</span><strong>${escapeHTML(farmer.latest_booking_status || "Unknown")}</strong></div></div></section>`;
    const panel = $("[data-details-panel]");
    $("[data-details-backdrop]").hidden = false;
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    $("[data-close-details]").focus();
  }

  function closeDetails() {
    const panel = $("[data-details-panel]");
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    $("[data-details-backdrop]").hidden = true;
    document.body.style.overflow = "";
  }

  function applyFilters() {
    const query = searchInput.value.trim().toLocaleLowerCase();
    filteredFarmers = farmers.filter((farmer) => {
      const matchesQuery = !query || [farmer.name, farmer.mobile, farmer.village, farmer.district, `FL-${String(farmer.id).padStart(3, "0")}`]
        .some((value) => String(value || "").toLocaleLowerCase().includes(query));
      const matchesStatus = statusFilter.value === "all" || farmer.latest_booking_status === statusFilter.value;
      const matchesVillage = villageFilter.value === "all" || farmer.village === villageFilter.value;
      const matchesDate = !dateFilter.value || farmer.latest_procurement_date === dateFilter.value;
      return matchesQuery && matchesStatus && matchesVillage && matchesDate;
    });
    filteredFarmers.sort((a, b) => {
      if (sortFilter.value === "name-desc") return b.name.localeCompare(a.name);
      if (sortFilter.value === "recent") return String(b.latest_procurement_date || "").localeCompare(String(a.latest_procurement_date || ""));
      if (sortFilter.value === "oldest") return String(a.latest_procurement_date || "").localeCompare(String(b.latest_procurement_date || ""));
      return a.name.localeCompare(b.name);
    });
    currentPage = 1;
    renderFarmers();
  }

  function renderFarmers() {
    const totalPages = Math.max(1, Math.ceil(filteredFarmers.length / recordsPerPage));
    currentPage = Math.min(currentPage, totalPages);
    const start = (currentPage - 1) * recordsPerPage;
    const pageFarmers = filteredFarmers.slice(start, start + recordsPerPage);
    tableBody.innerHTML = pageFarmers.map((farmer) => `<tr>
      <td><strong>FL-${String(farmer.id).padStart(3, "0")}</strong></td><td>${escapeHTML(farmer.name || "—")}</td><td>${escapeHTML(farmer.mobile || "—")}</td><td>${escapeHTML(farmer.village || "—")}</td><td>${escapeHTML(farmer.district || "—")}</td><td>${Number(farmer.booking_count || 0)}</td><td>${formatDate(farmer.latest_procurement_date)}</td><td><span class="status-badge ${statusClass(farmer.latest_booking_status)}">${escapeHTML(farmer.latest_booking_status || "Unknown")}</span></td><td><div class="farmer-row-actions"><button class="farmer-row-button" type="button" data-view="${farmer.id}">View Details</button></div></td>
    </tr>`).join("");
    mobileList.innerHTML = pageFarmers.map((farmer) => `<article class="farmer-mobile-card">
      <div class="farmer-mobile-card-head"><strong>${escapeHTML(farmer.name || "Farmer")}</strong><span class="status-badge ${statusClass(farmer.latest_booking_status)}">${escapeHTML(farmer.latest_booking_status || "Unknown")}</span></div>
      <dl><div><dt>Farmer ID</dt><dd>FL-${String(farmer.id).padStart(3, "0")}</dd></div><div><dt>Mobile</dt><dd>${escapeHTML(farmer.mobile || "—")}</dd></div><div><dt>Village</dt><dd>${escapeHTML(farmer.village || "—")}</dd></div><div><dt>District</dt><dd>${escapeHTML(farmer.district || "—")}</dd></div><div><dt>Bookings</dt><dd>${Number(farmer.booking_count || 0)}</dd></div><div><dt>Latest procurement</dt><dd>${formatDate(farmer.latest_procurement_date)}</dd></div></dl>
      <div class="farmer-mobile-actions"><button class="farmer-row-button" type="button" data-view="${farmer.id}">View Details</button></div>
    </article>`).join("");

    const empty = hasLoaded && filteredFarmers.length === 0;
    emptyState.hidden = !empty;
    document.querySelector(".farmer-table-wrap").style.display = hasLoaded && empty ? "none" : "";
    mobileList.hidden = hasLoaded && empty;
    $(`[data-pagination-summary]`).textContent = !hasLoaded ? "Loading participating farmers…" : empty ? "Showing 0 farmers" : `Showing ${start + 1}–${Math.min(start + recordsPerPage, filteredFarmers.length)} of ${filteredFarmers.length} farmers`;
    $(`[data-page-prev]`).disabled = currentPage <= 1;
    $(`[data-page-next]`).disabled = currentPage >= totalPages;
    $(`[data-page-numbers]`).innerHTML = Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => `<button class="farmer-page-number ${page === currentPage ? "active" : ""}" type="button" data-go-page="${page}" aria-label="Page ${page}" ${page === currentPage ? 'aria-current="page"' : ""}>${page}</button>`).join("");
  }

  function applyPayload(payload) {
    hasLoaded = true;
    farmers = Array.isArray(payload.farmers) ? payload.farmers : [];
    renderCounts(payload.summary || {});
    populateVillages();
    applyFilters();
    $("[data-total-farmers]").textContent = Number(payload.summary?.farmer_count ?? farmers.length).toLocaleString("en-IN");
  }

  async function loadFarmers({ refresh = false } = {}) {
    if (requestPromise) return requestPromise;
    const fetchFarmers = async () => {
      const payload = await window.HarvestAdminCache.requestJSON("/procurement-center/api/farmers");
      if (!payload || !Array.isArray(payload.farmers) || !payload.summary) throw new Error("The farmer history response was invalid. Please retry.");
      return payload;
    };
    requestPromise = window.HarvestAdminCache.load(cacheKey, fetchFarmers, {
      ttl: 30_000,
      refresh,
      onRefresh: applyPayload,
    }).then(applyPayload).finally(() => { requestPromise = null; });
    return requestPromise;
  }

  [searchInput].forEach((input) => input.addEventListener("input", applyFilters));
  [statusFilter, villageFilter, dateFilter, sortFilter].forEach((input) => input.addEventListener("change", applyFilters));
  recordsSelect.addEventListener("change", () => { recordsPerPage = Number(recordsSelect.value) || 10; currentPage = 1; renderFarmers(); });
  $("[data-reset-filters]").addEventListener("click", () => {
    searchInput.value = "";
    statusFilter.value = "all";
    villageFilter.value = "all";
    dateFilter.value = "";
    sortFilter.value = "name-asc";
    recordsPerPage = 10;
    recordsSelect.value = "10";
    applyFilters();
  });
  $("[data-page-prev]").addEventListener("click", () => { if (currentPage > 1) { currentPage -= 1; renderFarmers(); } });
  $("[data-page-next]").addEventListener("click", () => { if (currentPage < Math.ceil(filteredFarmers.length / recordsPerPage)) { currentPage += 1; renderFarmers(); } });
  $("[data-page-numbers]").addEventListener("click", (event) => {
    const button = event.target.closest("[data-go-page]");
    if (button) { currentPage = Number(button.dataset.goPage); renderFarmers(); }
  });
  $("[data-details-backdrop]").addEventListener("click", closeDetails);
  $("[data-close-details]").addEventListener("click", closeDetails);
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (!button) return;
    const farmer = farmers.find((item) => String(item.id) === button.dataset.view);
    if (farmer) renderDetails(farmer);
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeDetails(); });
  window.addEventListener("focus", () => {
    if (farmers.length) loadFarmers({ refresh: true }).catch((error) => window.HarvestAdminCache.reportError(error, () => loadFarmers({ refresh: true })));
  });
  window.addEventListener("harvestlink:admin-cache-invalidated", (event) => {
    const keys = event.detail?.keys || [];
    if (keys.some((key) => ["bookings", "farmers.procurement", "dashboard", "tokens"].includes(key))) {
      loadFarmers({ refresh: true }).catch((error) => window.HarvestAdminCache.reportError(error, () => loadFarmers({ refresh: true })));
    }
  });

  loadFarmers().catch((error) => window.HarvestAdminCache.reportError(error, () => loadFarmers({ refresh: true })));
})();
