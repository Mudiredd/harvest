(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const qtl = (kg) => `${(Number(kg || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} Qtl`;
  const numberQtl = (kg) => Number(kg || 0) / 100;
  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const dateLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric" }).format(new Date(`${value}T00:00:00`)) : "—";
  const timestampLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" }).format(new Date(value.replace(" ", "T"))) : "—";

  const dataNode = $("#update-procurement-data");
  let data = {};
  try { data = JSON.parse(dataNode?.textContent || '{}'); } catch (_error) { data = {}; }
  let schedules = Array.isArray(data.schedules) ? data.schedules : [];
  let history = Array.isArray(data.history) ? data.history : [];
  let activeSchedule = null;
  let pendingUpdate = null;
  let historyPage = 1;
  const historyPageSize = 10;

  function statusFor(schedule) {
    if (Number(schedule.actual_kg) <= 0) return "Not Started";
    if (Number(schedule.actual_kg) < Number(schedule.approved_kg)) return "In Progress";
    return "Completed";
  }

  function progress(schedule) {
    const approved = Number(schedule.approved_kg || 0);
    if (approved <= 0) return null;
    return Math.max(0, Number(schedule.actual_kg || 0) / approved * 100);
  }

  function toast(message, error = false) {
    const element = $("[data-update-toast]");
    element.textContent = message;
    element.classList.toggle("error", error);
    element.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { element.hidden = true; }, 4200);
  }

  function refreshSummary() {
    const scheduled = schedules.reduce((sum, item) => sum + Number(item.required_kg || 0), 0);
    const approved = schedules.reduce((sum, item) => sum + Number(item.approved_kg || 0), 0);
    const actual = schedules.reduce((sum, item) => sum + Number(item.actual_kg || 0), 0);
    const remaining = Math.max(0, approved - actual);
    $("[data-summary-scheduled]").innerHTML = `${numberQtl(scheduled).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    $("[data-summary-approved]").innerHTML = `${numberQtl(approved).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    $("[data-summary-actual]").innerHTML = `${numberQtl(actual).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    $("[data-summary-remaining]").innerHTML = `${numberQtl(remaining).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    const percent = approved > 0 ? actual / approved * 100 : null;
    $("[data-summary-progress]").textContent = percent === null ? "—" : `${percent.toFixed(1)}%`;
    $("[data-summary-progress-caption]").textContent = percent === null ? "No approved quantity" : `${numberQtl(actual).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl of ${numberQtl(approved).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl received`;
    $("[data-summary-progress-bar]").style.width = `${percent === null ? 0 : Math.min(100, percent)}%`;
  }

  function filteredSchedules() {
    const query = $("#schedule-search").value.trim().toLowerCase();
    const crop = $("#crop-filter").value;
    const status = $("#status-filter").value;
    return schedules.filter((item) => {
      const matchesQuery = !query || [item.public_ref, item.crop_name, item.crop_variety].some((value) => String(value || "").toLowerCase().includes(query));
      return matchesQuery && (crop === "all" || item.crop_name === crop) && (status === "all" || statusFor(item) === status);
    });
  }

  function scheduleProgressMarkup(item) {
    const percent = progress(item);
    const label = percent === null ? "—" : `${percent.toFixed(1)}%`;
    return `<div class="update-row-progress"><div class="update-row-progress-meta"><span>Received ${numberQtl(item.actual_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</span><strong>${label}</strong></div><div class="update-row-progress-track"><span style="width:${percent === null ? 0 : Math.min(100, percent)}%"></span></div></div>`;
  }

  function renderSchedules() {
    const visible = filteredSchedules();
    $("[data-schedule-count]").textContent = `${visible.length} schedule${visible.length === 1 ? "" : "s"}`;
    $("[data-schedule-table]").innerHTML = visible.map((item) => {
      const remaining = Math.max(0, Number(item.approved_kg || 0) - Number(item.actual_kg || 0));
      return `<tr><td><strong>${escapeHTML(item.public_ref)}</strong></td><td><div class="update-crop"><strong>${escapeHTML(item.crop_name)}</strong><small>${escapeHTML(item.crop_variety || "Standard variety")}</small></div></td><td>${numberQtl(item.required_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${numberQtl(item.approved_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${numberQtl(item.actual_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${numberQtl(remaining).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td><span class="update-status ${statusFor(item).toLowerCase().replaceAll(" ", "-")}">${statusFor(item)}</span></td><td>${scheduleProgressMarkup(item)}</td><td><button type="button" class="update-row-action" data-update-schedule="${item.id}">Update Procurement</button></td></tr>`;
    }).join("");
    $("[data-schedule-mobile]").innerHTML = visible.map((item) => {
      const remaining = Math.max(0, Number(item.approved_kg || 0) - Number(item.actual_kg || 0));
      return `<article class="update-mobile-schedule"><div class="update-mobile-schedule-head"><div><strong>${escapeHTML(item.public_ref)}</strong><p>${escapeHTML(item.crop_name)} · ${escapeHTML(item.crop_variety || "Standard")}</p></div><span class="update-status ${statusFor(item).toLowerCase().replaceAll(" ", "-")}">${statusFor(item)}</span></div><dl><div><dt>Required</dt><dd>${numberQtl(item.required_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Approved</dt><dd>${numberQtl(item.approved_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Actual received</dt><dd>${numberQtl(item.actual_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Remaining</dt><dd>${numberQtl(remaining).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div></dl>${scheduleProgressMarkup(item)}<button type="button" class="update-row-action" data-update-schedule="${item.id}">Update Procurement</button></article>`;
    }).join("");
    $("[data-schedule-empty]").hidden = visible.length > 0;
    $(".update-table-wrap").style.display = visible.length ? "" : "none";
  }

  function filteredHistory() {
    const query = $("#history-search").value.trim().toLowerCase();
    return history.filter((item) => !query || [item.public_ref, item.crop_name, item.updated_by].some((value) => String(value || "").toLowerCase().includes(query))).slice().reverse();
  }

  function renderHistory() {
    const visible = filteredHistory();
    const totalPages = Math.max(1, Math.ceil(visible.length / historyPageSize));
    historyPage = Math.min(historyPage, totalPages);
    const start = (historyPage - 1) * historyPageSize;
    const page = visible.slice(start, start + historyPageSize);
    $("[data-history-table]").innerHTML = page.map((item) => `<tr><td>${timestampLabel(item.received_at)}</td><td><strong>${escapeHTML(item.public_ref)}</strong></td><td>${escapeHTML(item.crop_name)}</td><td>${numberQtl(item.received_quantity_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${numberQtl(item.cumulative_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${escapeHTML(item.note || "—")}</td><td>${escapeHTML(item.updated_by || "Admin")}</td></tr>`).join("");
    $("[data-history-mobile]").innerHTML = page.map((item) => `<article class="update-history-mobile-card"><div class="history-mobile-head"><strong>${escapeHTML(item.public_ref)} · ${escapeHTML(item.crop_name)}</strong><span>${timestampLabel(item.received_at)}</span></div><dl><div><dt>Update quantity</dt><dd>${numberQtl(item.received_quantity_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Cumulative</dt><dd>${numberQtl(item.cumulative_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Notes</dt><dd>${escapeHTML(item.note || "—")}</dd></div><div><dt>Updated by</dt><dd>${escapeHTML(item.updated_by || "Admin")}</dd></div></dl></article>`).join("");
    $("[data-history-empty]").hidden = visible.length > 0;
    $(".update-history-table-wrap").style.display = visible.length ? "" : "none";
    $("[data-history-summary]").textContent = visible.length ? `Showing ${start + 1}–${Math.min(start + historyPageSize, visible.length)} of ${visible.length} updates` : "Showing 0 updates";
    $("[data-history-page]").textContent = `Page ${historyPage} of ${totalPages}`;
    $("[data-history-prev]").disabled = historyPage <= 1;
    $("[data-history-next]").disabled = historyPage >= totalPages;
  }

  function openUpdate(scheduleId) {
    activeSchedule = schedules.find((item) => String(item.id) === String(scheduleId));
    if (!activeSchedule) return;
    const remaining = Math.max(0, Number(activeSchedule.approved_kg || 0) - Number(activeSchedule.actual_kg || 0));
    $("[data-form-schedule-id]").value = activeSchedule.id;
    $("[data-form-ref]").textContent = activeSchedule.public_ref;
    $("[data-form-crop]").textContent = `${activeSchedule.crop_name}${activeSchedule.crop_variety ? ` · ${activeSchedule.crop_variety}` : ""}`;
    $("[data-form-date]").textContent = dateLabel(activeSchedule.procurement_date);
    $("[data-form-approved]").textContent = qtl(activeSchedule.approved_kg);
    $("[data-form-previous]").textContent = qtl(activeSchedule.actual_kg);
    $("[data-form-remaining]").textContent = qtl(remaining);
    $("#received-quantity").value = "";
    $("#procurement-notes").value = "";
    $("#procurement-status").value = statusFor(activeSchedule);
    $("[data-quantity-error]").textContent = "";
    $("[data-status-warning]").textContent = "";
    $("[data-exceed-warning]").hidden = true;
    $("[data-update-backdrop]").hidden = false;
    $("[data-update-modal]").setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    $("#received-quantity").focus();
  }

  function closeUpdate() {
    $("[data-update-backdrop]").hidden = true;
    $("[data-update-modal]").setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  function closeConfirm() {
    $("[data-confirm-backdrop]").hidden = true;
    $("[data-confirm-modal]").setAttribute("aria-hidden", "true");
  }

  function validateUpdate() {
    if (!activeSchedule) return false;
    const raw = $("#received-quantity").value.trim();
    const receivedQtl = Number(raw);
    const quantityError = $("[data-quantity-error]");
    const warning = $("[data-exceed-warning]");
    if (!raw || !Number.isFinite(receivedQtl) || receivedQtl <= 0) {
      quantityError.textContent = "Enter a quantity greater than zero.";
      return false;
    }
    quantityError.textContent = "";
    const receivedKg = Math.round(receivedQtl * 100);
    const remaining = Math.max(0, Number(activeSchedule.approved_kg || 0) - Number(activeSchedule.actual_kg || 0));
    if (receivedKg > remaining) {
      warning.hidden = false;
      warning.textContent = `Warning: this update exceeds the remaining approved quantity by ${qtl(receivedKg - remaining)}. It requires explicit confirmation and will not be silently accepted.`;
    } else {
      warning.hidden = true;
    }
    const cumulativeKg = Number(activeSchedule.actual_kg || 0) + receivedKg;
    const status = $("#procurement-status").value;
    const statusWarning = $("[data-status-warning]");
    if (Number(activeSchedule.approved_kg || 0) > 0 && cumulativeKg < Number(activeSchedule.approved_kg || 0) && status === "Completed") {
      statusWarning.className = "warning";
      statusWarning.textContent = "Completed can only be selected after approved quantity is fully received.";
      return false;
    }
    if (cumulativeKg > Number(activeSchedule.approved_kg || 0) && status === "Completed") {
      statusWarning.className = "warning";
      statusWarning.textContent = "The updated quantity exceeds approved quantity. Confirm the handling explicitly.";
    } else {
      statusWarning.className = "";
      statusWarning.textContent = "";
    }
    pendingUpdate = {
      schedule_id: activeSchedule.id,
      received_quantity: receivedQtl,
      procurement_status: status,
      notes: $("#procurement-notes").value.trim(),
      allow_exceed: receivedKg > remaining
    };
    $("[data-confirm-summary]").innerHTML = `Add <strong>${receivedQtl.toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</strong> to ${escapeHTML(activeSchedule.public_ref)}. The cumulative actual quantity will become <strong>${numberQtl(cumulativeKg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</strong>.`;
    $("[data-confirm-backdrop]").hidden = false;
    $("[data-confirm-modal]").setAttribute("aria-hidden", "false");
    return true;
  }

  async function saveUpdate() {
    if (!pendingUpdate) return;
    closeConfirm();
    try {
      const response = await fetch($("[data-update-form]").action, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": $("[name=csrf_token]").value },
        body: JSON.stringify(pendingUpdate)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The procurement update could not be saved.");
      schedules = result.schedules || schedules;
      history = result.history || history;
      closeUpdate();
      pendingUpdate = null;
      refreshSummary();
      renderSchedules();
      renderHistory();
      toast("Procurement update saved and cumulative quantities updated.");
    } catch (error) {
      toast(error.message, true);
      pendingUpdate = null;
    }
  }

  $("#schedule-search")?.addEventListener("input", renderSchedules);
  $("#crop-filter")?.addEventListener("change", renderSchedules);
  $("#status-filter")?.addEventListener("change", renderSchedules);
  $("#history-search")?.addEventListener("input", () => { historyPage = 1; renderHistory(); });
  $("[data-reset-filters]")?.addEventListener("click", () => { $("#schedule-search").value = ""; $("#crop-filter").value = "all"; $("#status-filter").value = "all"; renderSchedules(); });
  $("[data-history-prev]")?.addEventListener("click", () => { historyPage -= 1; renderHistory(); });
  $("[data-history-next]")?.addEventListener("click", () => { historyPage += 1; renderHistory(); });
  $("[data-refresh-procurement]")?.addEventListener("click", () => window.location.reload());
  $("#procurement-date")?.addEventListener("change", (event) => {
    const url = new URL(window.location.href);
    url.searchParams.set("date", event.target.value);
    window.location.href = url.toString();
  });
  document.addEventListener("click", (event) => {
    const updateButton = event.target.closest("[data-update-schedule]");
    if (updateButton) openUpdate(updateButton.dataset.updateSchedule);
  });
  $$('[data-close-update]').forEach((button) => button.addEventListener("click", closeUpdate));
  $("[data-update-backdrop]")?.addEventListener("click", closeUpdate);
  $("[data-update-form]")?.addEventListener("submit", (event) => { event.preventDefault(); validateUpdate(); });
  $("#received-quantity")?.addEventListener("input", validateUpdateLive);
  $("#procurement-status")?.addEventListener("change", validateUpdateLive);
  function validateUpdateLive() {
    if (!activeSchedule) return;
    const raw = $("#received-quantity").value.trim();
    const receivedQtl = Number(raw);
    const receivedKg = Number.isFinite(receivedQtl) ? Math.round(receivedQtl * 100) : 0;
    const remaining = Math.max(0, Number(activeSchedule.approved_kg || 0) - Number(activeSchedule.actual_kg || 0));
    const warning = $("[data-exceed-warning]");
    if (receivedKg > remaining) {
      warning.hidden = false;
      warning.textContent = `Warning: this update exceeds the remaining approved quantity by ${qtl(receivedKg - remaining)}.`;
    } else {
      warning.hidden = true;
    }
  }
  $("[data-confirm-cancel]")?.addEventListener("click", closeConfirm);
  $("[data-confirm-backdrop]")?.addEventListener("click", closeConfirm);
  $("[data-confirm-save]")?.addEventListener("click", saveUpdate);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeConfirm(); closeUpdate(); } });

  const cropSelect = $("#crop-filter");
  [...new Set(schedules.map((item) => item.crop_name).filter(Boolean))].sort().forEach((crop) => {
    const option = document.createElement("option");
    option.value = crop;
    option.textContent = crop;
    cropSelect.appendChild(option);
  });
  refreshSummary();
  renderSchedules();
  renderHistory();
})();
