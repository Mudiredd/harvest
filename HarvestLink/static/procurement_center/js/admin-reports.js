(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const records = [
    { id:"SLT-7B56D661F9", crop:"Cotton", variety:"Bunny", date:"2026-12-18", required:3200, approved:6, actual:6, bookings:1, completed:1, status:"Completed" },
    { id:"SLT-DF758B265F", crop:"Cotton", variety:"Shankar-6", date:"2026-12-18", required:3400, approved:2700, actual:0, bookings:3, completed:0, status:"Pending" },
    { id:"SLT-PAD-1220", crop:"Paddy", variety:"Sona Masuri", date:"2026-12-20", required:10000, approved:7200, actual:6200, bookings:8, completed:5, status:"In Progress" },
    { id:"SLT-WHT-1221", crop:"Wheat", variety:"HD-2967", date:"2026-12-21", required:8000, approved:5600, actual:4100, bookings:6, completed:3, status:"In Progress" },
    { id:"SLT-MAI-1220", crop:"Maize", variety:"Hybrid 900M", date:"2026-12-20", required:12000, approved:8400, actual:7900, bookings:7, completed:6, status:"Approved" },
    { id:"SLT-CHI-1223", crop:"Chilli", variety:"Teja", date:"2026-12-23", required:6000, approved:4200, actual:3600, bookings:5, completed:4, status:"Completed" },
    { id:"SLT-TUR-1221", crop:"Turmeric", variety:"Pragati", date:"2026-12-21", required:7500, approved:5100, actual:4800, bookings:4, completed:3, status:"Approved" },
    { id:"SLT-PAD-1216", crop:"Paddy", variety:"HMT", date:"2026-12-16", required:9000, approved:6500, actual:6500, bookings:7, completed:7, status:"Completed" },
    { id:"SLT-WHT-1214", crop:"Wheat", variety:"Lokwan", date:"2026-12-14", required:7000, approved:4800, actual:3000, bookings:5, completed:2, status:"Rejected" },
    { id:"SLT-COT-1212", crop:"Cotton", variety:"Bunny", date:"2026-12-12", required:10000, approved:0, actual:0, bookings:2, completed:0, status:"Cancelled" }
  ];

  let filtered = [...records];
  let currentPage = 1;
  let pageSize = 6;

  const qtl = (kg) => Number(kg || 0) / 100;
  const quantityText = (kg) => `${qtl(kg).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} Qtl`;
  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
  const dateLabel = (value) => new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric" }).format(new Date(`${value}T00:00:00`));

  function remaining(record) {
    return Math.max(0, Number(record.required || 0) - Number(record.actual || 0));
  }

  function scheduleProgress(record) {
    if (Number(record.required || 0) <= 0) return null;
    return Math.max(0, Number(record.actual || 0) / Number(record.required) * 100);
  }

  function statusClass(status) {
    const normalized = status.toLowerCase().replace(/\s+/g, "-");
    return ["pending","approved","rejected","completed","cancelled","in-progress"].includes(normalized) ? normalized : "pending";
  }

  function toast(message, error = false) {
    const element = $("[data-reports-toast]");
    element.textContent = message;
    element.classList.toggle("error", error);
    element.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { element.hidden = true; }, 4200);
  }

  function applyFilters(showLoading = false) {
    const finish = () => {
      const from = $("#report-from").value;
      const to = $("#report-to").value;
      const crop = $("#report-crop").value;
      const status = $("#report-status").value;
      const search = $("#report-search")?.value.trim().toLowerCase() || "";

      filtered = records.filter((record) => {
        const matchesDate = (!from || record.date >= from) && (!to || record.date <= to);
        const matchesCrop = crop === "all" || record.crop === crop;
        const matchesStatus = status === "all" || record.status === status;
        const matchesSearch = !search || [record.id, record.crop, record.variety].some((value) => String(value).toLowerCase().includes(search));
        return matchesDate && matchesCrop && matchesStatus && matchesSearch;
      });

      const sort = $("#report-sort")?.value || "latest";
      filtered.sort((a, b) => {
        if (sort === "oldest") return a.date.localeCompare(b.date);
        if (sort === "approved-high") return b.approved - a.approved;
        if (sort === "actual-high") return b.actual - a.actual;
        return b.date.localeCompare(a.date);
      });

      currentPage = 1;
      updateSummary();
      updateCharts();
      renderTable();
      if (showLoading) toast("Report generated from the current frontend filters.");
    };

    if (!showLoading) { finish(); return; }
    const loading = $("[data-reports-loading]");
    loading.hidden = false;
    $(".reports-table-wrap").style.display = "none";
    $("[data-reports-mobile]").style.display = "none";
    setTimeout(() => {
      loading.hidden = true;
      $(".reports-table-wrap").style.display = "";
      $("[data-reports-mobile]").style.display = "";
      finish();
    }, 650);
  }

  function updateSummary() {
    $("[data-total-schedules]").textContent = filtered.length;
    $("[data-total-bookings]").textContent = filtered.reduce((sum, record) => sum + Number(record.bookings || 0), 0);
    $("[data-total-approved]").innerHTML = `${qtl(filtered.reduce((sum, record) => sum + Number(record.approved || 0), 0)).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    $("[data-total-actual]").innerHTML = `${qtl(filtered.reduce((sum, record) => sum + Number(record.actual || 0), 0)).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
  }

  function chartHeight(value, maximum) {
    if (!maximum || maximum <= 0) return 8;
    return Math.max(8, Math.round(value / maximum * 155));
  }

  function updateCharts() {
    const approved = filtered.reduce((sum, record) => sum + Number(record.approved || 0), 0);
    const actual = filtered.reduce((sum, record) => sum + Number(record.actual || 0), 0);
    const required = filtered.reduce((sum, record) => sum + Number(record.required || 0), 0);
    const procurementRemaining = Math.max(0, required - actual);
    const procurementMax = Math.max(required, approved, actual, procurementRemaining, 1);

    $("[data-procurement-chart]").innerHTML = [
      ["Approved", approved, "approved"],
      ["Actual", actual, "actual"],
      ["Remaining", procurementRemaining, "remaining"]
    ].map(([label, value, className]) => `<div class="reports-chart-column"><div class="reports-chart-bar-wrap"><div class="reports-chart-bar ${className}" style="height:${chartHeight(value, procurementMax)}px">${qtl(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</div></div><strong>${label}</strong></div>`).join("");

    const statusCounts = { Pending:0, Approved:0, Rejected:0, Completed:0, Cancelled:0 };
    filtered.forEach((record) => {
      if (record.status === "In Progress") statusCounts.Approved += 1;
      else if (statusCounts[record.status] !== undefined) statusCounts[record.status] += 1;
    });
    const statusMax = Math.max(...Object.values(statusCounts), 1);
    $("[data-status-chart]").innerHTML = Object.entries(statusCounts).map(([label, value]) => `<div class="reports-status-item ${statusClass(label)}"><span class="reports-status-value">${value}</span><div class="reports-status-bar" style="height:${chartHeight(value, statusMax)}px"></div><strong>${label}</strong></div>`).join("");

    const cropTotals = {};
    filtered.forEach((record) => { cropTotals[record.crop] = (cropTotals[record.crop] || 0) + Number(record.actual || 0); });
    const cropEntries = Object.entries(cropTotals).sort((a, b) => b[1] - a[1]);
    const cropMax = Math.max(...cropEntries.map(([, value]) => value), 1);
    $("[data-crop-chart]").innerHTML = cropEntries.length ? cropEntries.map(([crop, value]) => `<div class="reports-crop-item"><div class="reports-crop-track"><div class="reports-crop-bar" style="height:${chartHeight(value, cropMax)}px">${qtl(value).toLocaleString("en-IN", { maximumFractionDigits: 1 })}</div></div><strong>${escapeHTML(crop)}</strong></div>`).join("") : `<p>No crop data available.</p>`;
  }

  function findRecord(id) {
    return records.find((record) => record.id === id);
  }

  function statusMarkup(status) {
    const className = statusClass(status);
    return `<span class="reports-status ${className}">${escapeHTML(status)}</span>`;
  }

  function renderTable() {
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    currentPage = Math.min(currentPage, totalPages);
    const start = (currentPage - 1) * pageSize;
    const pageRecords = filtered.slice(start, start + pageSize);

    $("[data-reports-table]").innerHTML = pageRecords.map((record) => {
      const remainingQuantity = remaining(record);
      return `<tr><td><strong>${escapeHTML(record.id)}</strong></td><td>${escapeHTML(record.crop)} · ${escapeHTML(record.variety)}</td><td>${dateLabel(record.date)}</td><td>${quantityText(record.required)}</td><td>${quantityText(record.approved)}</td><td>${quantityText(record.actual)}</td><td>${quantityText(remainingQuantity)}</td><td>${record.bookings}</td><td>${record.completed}</td><td>${statusMarkup(record.status)}</td><td><div class="reports-row-actions"><button type="button" class="reports-row-action" data-view-report="${record.id}">View Details</button><button type="button" class="reports-row-action export" data-export-row="${record.id}">Export</button></div></td></tr>`;
    }).join("");

    $("[data-reports-mobile]").innerHTML = pageRecords.map((record) => {
      const remainingQuantity = remaining(record);
      return `<article class="reports-card"><div class="reports-card-head"><strong>${escapeHTML(record.id)} · ${escapeHTML(record.crop)}</strong>${statusMarkup(record.status)}</div><dl><div><dt>Procurement date</dt><dd>${dateLabel(record.date)}</dd></div><div><dt>Required</dt><dd>${quantityText(record.required)}</dd></div><div><dt>Approved</dt><dd>${quantityText(record.approved)}</dd></div><div><dt>Actual received</dt><dd>${quantityText(record.actual)}</dd></div><div><dt>Remaining</dt><dd>${quantityText(remainingQuantity)}</dd></div><div><dt>Bookings / Completed</dt><dd>${record.bookings} / ${record.completed}</dd></div></dl><div class="reports-card-actions"><button type="button" class="reports-row-action" data-view-report="${record.id}">View Details</button><button type="button" class="reports-row-action export" data-export-row="${record.id}">Export</button></div></article>`;
    }).join("");

    $("[data-reports-empty]").hidden = pageRecords.length > 0;
    $(".reports-table-wrap").style.display = pageRecords.length ? "" : "none";
    $("[data-reports-summary]").textContent = filtered.length ? `Showing ${start + 1}–${Math.min(start + pageSize, filtered.length)} of ${filtered.length} schedules` : "Showing 0 schedules";
    $("[data-reports-page]").textContent = `Page ${currentPage} of ${totalPages}`;
    $("[data-reports-prev]").disabled = currentPage <= 1;
    $("[data-reports-next]").disabled = currentPage >= totalPages;
  }

  function showDetails(record) {
    if (!record) return;
    const progress = scheduleProgress(record);
    $("[data-details-content]").innerHTML = `<div class="reports-detail-grid"><div><span>Schedule ID</span><strong>${escapeHTML(record.id)}</strong></div><div><span>Crop</span><strong>${escapeHTML(record.crop)} · ${escapeHTML(record.variety)}</strong></div><div><span>Procurement Date</span><strong>${dateLabel(record.date)}</strong></div><div><span>Schedule Status</span><strong>${escapeHTML(record.status)}</strong></div><div><span>Required Quantity</span><strong>${quantityText(record.required)}</strong></div><div><span>Approved Quantity</span><strong>${quantityText(record.approved)}</strong></div><div><span>Actual Received</span><strong>${quantityText(record.actual)}</strong></div><div><span>Remaining Quantity</span><strong>${quantityText(remaining(record))}</strong></div><div><span>Total Bookings</span><strong>${record.bookings}</strong></div><div><span>Completed Bookings</span><strong>${record.completed}</strong></div></div><div class="reports-progress-wrap"><div><strong>Schedule Progress</strong><span>${progress === null ? "—" : `${progress.toFixed(1)}%`}</span></div><div class="reports-progress-track" aria-label="Schedule progress"><span style="width:${progress === null ? 0 : Math.min(100, progress)}%"></span></div></div>`;
    $("[data-details-backdrop]").hidden = false;
    $("[data-details-drawer]").classList.add("open");
    $("[data-details-drawer]").setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeDetails() {
    $("[data-details-drawer]").classList.remove("open");
    $("[data-details-drawer]").setAttribute("aria-hidden", "true");
    $("[data-details-backdrop]").hidden = true;
    document.body.style.overflow = "";
  }

  function csvData(recordsToExport) {
    const headers = ["Schedule ID","Crop Name","Procurement Date","Required Quantity (kg)","Approved Quantity (kg)","Actual Received Quantity (kg)","Remaining Quantity (kg)","Total Bookings","Completed Bookings","Schedule Status"];
    const rows = recordsToExport.map((record) => [record.id, `${record.crop} ${record.variety}`, record.date, record.required, record.approved, record.actual, remaining(record), record.bookings, record.completed, record.status]);
    return [headers, ...rows].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  }

  function downloadCSV(recordsToExport, filename = "harvestlink-report.csv") {
    const blob = new Blob([csvData(recordsToExport)], { type:"text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  $("[data-generate-report]").addEventListener("click", () => applyFilters(true));
  $("[data-reset-report]").addEventListener("click", () => {
    $("#report-type").value = "procurement-summary";
    $("#report-from").value = "2026-12-10";
    $("#report-to").value = "2026-12-18";
    $("#report-crop").value = "all";
    $("#report-status").value = "all";
    $("#report-search").value = "";
    $("#report-sort").value = "latest";
    applyFilters();
  });

  $("#report-crop").addEventListener("change", () => applyFilters());
  $("#report-status").addEventListener("change", () => applyFilters());
  $("#report-from").addEventListener("change", () => applyFilters());
  $("#report-to").addEventListener("change", () => applyFilters());
  $("#report-search").addEventListener("input", () => applyFilters());
  $("#report-sort").addEventListener("change", () => applyFilters());

  $("[data-reports-prev]").addEventListener("click", () => { if (currentPage > 1) { currentPage--; renderTable(); } });
  $("[data-reports-next]").addEventListener("click", () => { if (currentPage < Math.ceil(filtered.length / pageSize)) { currentPage++; renderTable(); } });
  $("#reports-page-size").addEventListener("change", (event) => { pageSize = Number(event.target.value); currentPage = 1; renderTable(); });

  document.addEventListener("click", (event) => {
    const view = event.target.closest("[data-view-report]");
    const exportRow = event.target.closest("[data-export-row]");
    if (view) showDetails(findRecord(view.dataset.viewReport));
    if (exportRow) {
      const record = findRecord(exportRow.dataset.exportRow);
      if (record) { downloadCSV([record], `${record.id}-report.csv`); toast(`${record.id} CSV export downloaded.`); }
    }
  });

  $("[data-close-details]").addEventListener("click", closeDetails);
  $("[data-details-backdrop]").addEventListener("click", closeDetails);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeDetails(); });

  $("[data-export-csv]").addEventListener("click", () => {
    if (!filtered.length) { toast("No report data is available to export.", true); return; }
    downloadCSV(filtered);
    toast("CSV report downloaded.");
  });

  $("[data-export-pdf]").addEventListener("click", () => {
    toast("PDF is not bundled as a library. Use Print Report and choose Save as PDF.");
  });

  $("[data-print-report]").addEventListener("click", () => {
    window.print();
  });

  applyFilters();
})();
