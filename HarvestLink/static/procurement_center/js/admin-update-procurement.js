(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const qtl = (kg) => `${(Number(kg || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} Qtl`;
  const numberQtl = (kg) => Number(kg || 0) / 100;
  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const dateLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric" }).format(new Date(`${value}T00:00:00`)) : "—";
  const timestampLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" }).format(new Date(value.replace(" ", "T"))) : "—";

  const dataNode = $("#update-procurement-data");
  const procurementApi = $("[data-procurement-api]")?.dataset.procurementApi;
  const receiptApi = $("[data-receipt-api]")?.dataset.receiptApi;
  const csrfToken = $("[name=csrf_token]")?.value || "";
  let data = {};
  try { data = JSON.parse(dataNode?.textContent || '{}'); } catch (_error) { data = {}; }
  let schedules = Array.isArray(data.schedules) ? data.schedules : [];
  let completedSchedules = Array.isArray(data.completed_schedules) ? data.completed_schedules : [];
  let history = Array.isArray(data.history) ? data.history : [];
  let reallocationGroups = Array.isArray(data.reallocation_groups) ? data.reallocation_groups : [];
  let overallTotals = data.overall || { required_kg: 0, actual_kg: 0, remaining_kg: 0, progress_percent: 0 };
  let dailyTotals = data.daily || { planned_kg: 0, actual_kg: 0, shortfall_kg: 0 };
  let activeSchedule = null;
  let activeBooking = null;
  let pendingUpdate = null;
  let historyPage = 1;
  const historyPageSize = 10;

  function statusFor(schedule) {
    return schedule.status || (Number(schedule.actual_kg) <= 0 ? "Not Started" :
      Number(schedule.actual_kg) < Number(schedule.approved_kg) ? "In Progress" : "Completed");
  }

  function progress(schedule) {
    if (Number.isFinite(Number(schedule.overall_progress_percent))) return Number(schedule.overall_progress_percent);
    const approved = Number(schedule.approved_kg || 0);
    if (approved <= 0) return null;
    return Math.min(100, Math.max(0, Number(schedule.actual_kg || 0) / approved * 100));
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
    const scheduled = Number(dailyTotals.planned_kg || schedules.reduce((sum, item) => sum + Number(item.required_kg || 0), 0));
    const approved = schedules.reduce((sum, item) => sum + Number(item.approved_kg || 0), 0);
    const actual = Number(dailyTotals.actual_kg || schedules.reduce((sum, item) => sum + Number(item.actual_kg || 0), 0));
    const remaining = Number(overallTotals.remaining_kg || Math.max(0, Number(overallTotals.required_kg || approved) - Number(overallTotals.actual_kg || actual)));
    $("[data-summary-scheduled]").innerHTML = `${numberQtl(scheduled).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    $("[data-summary-approved]").innerHTML = `${numberQtl(approved).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    $("[data-summary-actual]").innerHTML = `${numberQtl(actual).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    $("[data-summary-remaining]").innerHTML = `${numberQtl(remaining).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <small>Qtl</small>`;
    const percent = Number(overallTotals.required_kg || approved) > 0 ? Number(overallTotals.progress_percent ?? (actual / approved * 100)) : null;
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
      const remaining = Number.isFinite(Number(item.overall_remaining_kg)) ? Number(item.overall_remaining_kg) : (Number.isFinite(Number(item.remaining_kg)) ? Number(item.remaining_kg) : Math.max(0, Number(item.approved_kg || 0) - Number(item.actual_kg || 0)));
      return `<tr><td><strong>${escapeHTML(item.public_ref)}</strong></td><td><div class="update-crop"><strong>${escapeHTML(item.crop_name)}</strong><small>${escapeHTML(item.crop_variety || "Standard variety")}</small></div></td><td>${numberQtl(item.required_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${numberQtl(item.approved_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${numberQtl(item.actual_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td>${numberQtl(remaining).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</td><td><span class="update-status ${statusFor(item).toLowerCase().replaceAll(" ", "-")}">${statusFor(item)}</span></td><td><small>Overall ${numberQtl(item.overall_actual_kg)} / ${numberQtl(item.overall_required_kg)} Qtl</small>${scheduleProgressMarkup(item)}</td><td><button type="button" class="update-row-action" data-update-schedule="${item.id}">Update Procurement</button></td></tr>`;
    }).join("");
    $("[data-schedule-mobile]").innerHTML = visible.map((item) => {
      const remaining = Number.isFinite(Number(item.overall_remaining_kg)) ? Number(item.overall_remaining_kg) : (Number.isFinite(Number(item.remaining_kg)) ? Number(item.remaining_kg) : Math.max(0, Number(item.approved_kg || 0) - Number(item.actual_kg || 0)));
      return `<article class="update-mobile-schedule"><div class="update-mobile-schedule-head"><div><strong>${escapeHTML(item.public_ref)}</strong><p>${escapeHTML(item.crop_name)} · ${escapeHTML(item.crop_variety || "Standard")}</p></div><span class="update-status ${statusFor(item).toLowerCase().replaceAll(" ", "-")}">${statusFor(item)}</span></div><dl><div><dt>Required</dt><dd>${numberQtl(item.required_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Approved</dt><dd>${numberQtl(item.approved_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Actual received</dt><dd>${numberQtl(item.actual_kg).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div><div><dt>Remaining</dt><dd>${numberQtl(remaining).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Qtl</dd></div></dl>${scheduleProgressMarkup(item)}<button type="button" class="update-row-action" data-update-schedule="${item.id}">Update Procurement</button></article>`;
    }).join("");
    $("[data-schedule-empty]").hidden = visible.length > 0;
    $(".update-table-wrap").style.display = visible.length ? "" : "none";
    renderCompletedSchedules();
  }

  function renderCompletedSchedules() {
    const section = $("[data-completed-schedules-section]");
    if (!section) return;
    section.hidden = completedSchedules.length === 0;
    $("[data-completed-schedule-count]").textContent = `${completedSchedules.length} completed`;
    $("[data-completed-schedule-table]").innerHTML = completedSchedules.map((item) => `<tr><td><strong>${escapeHTML(item.public_ref)}</strong></td><td>${escapeHTML(item.crop_name)}${item.crop_variety ? ` · ${escapeHTML(item.crop_variety)}` : ""}</td><td>${numberQtl(item.required_kg)} Qtl</td><td>${numberQtl(item.approved_kg)} Qtl</td><td>${numberQtl(item.actual_kg)} Qtl</td><td>0.00 Qtl</td><td><span class="update-status completed">Completed</span></td></tr>`).join("");
    $("[data-completed-schedule-mobile]").innerHTML = completedSchedules.map((item) => `<article class="update-mobile-schedule"><div class="update-mobile-schedule-head"><div><strong>${escapeHTML(item.public_ref)}</strong><p>${escapeHTML(item.crop_name)} · ${escapeHTML(item.crop_variety || "Standard")}</p></div><span class="update-status completed">Completed</span></div><dl><div><dt>Required</dt><dd>${numberQtl(item.required_kg)} Qtl</dd></div><div><dt>Actual received</dt><dd>${numberQtl(item.overall_actual_kg)} Qtl</dd></div><div><dt>Completed</dt><dd>${escapeHTML(item.procurement_date)}</dd></div></dl></article>`).join("");
  }
  function filteredHistory() {
    const query = $("#history-search").value.trim().toLowerCase();
    return history.filter((item) => !query || [item.public_ref, item.booking_ref, item.crop_name, item.updated_by].some((value) => String(value || "").toLowerCase().includes(query))).slice().reverse();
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
    activeBooking = null;
    const bookingSelect = $("[data-form-booking]");
    const eligibleBookings = (activeSchedule.bookings || []).filter((booking) => Number(booking.remaining_kg) > 0 && Number(booking.approved_quantity_kg) > 0);
    $("[data-save-update]").disabled = eligibleBookings.length === 0;
    bookingSelect.replaceChildren(new Option("Select a booking", ""));
    eligibleBookings.forEach((booking) => {
      bookingSelect.add(new Option(
        `${booking.booking_ref} · ${booking.farmer_name} · ${qtl(booking.remaining_kg)} remaining`,
        String(booking.booking_id),
      ));
    });
    $("[data-form-schedule-id]").value = activeSchedule.id;
    $("[data-form-ref]").textContent = activeSchedule.public_ref;
    $("[data-form-crop]").textContent = `${activeSchedule.crop_name}${activeSchedule.crop_variety ? ` · ${activeSchedule.crop_variety}` : ""}`;
    $("[data-form-date]").textContent = dateLabel(activeSchedule.procurement_date);
    $("[data-form-approved]").textContent = "Select a booking";
    $("[data-form-previous]").textContent = "Select a booking";
    $("[data-form-remaining]").textContent = eligibleBookings.length ? "Select a booking" : "0 Qtl";
    $("#received-quantity").value = "";
    $("#procurement-notes").value = "";
    $("#procurement-status").value = statusFor(activeSchedule);
    $("[data-quantity-error]").textContent = "";
    $("[data-status-warning]").textContent = "";
    $("[data-exceed-warning]").hidden = true;
    const completedOption = [...$("#procurement-status").options].find((option) => option.value === "Completed");
    if (completedOption) completedOption.disabled = true;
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
    activeBooking = (activeSchedule.bookings || []).find(
      (booking) => String(booking.booking_id) === $("[data-form-booking]").value,
    ) || null;
    if (!activeBooking) {
      $("[data-booking-error]").textContent = "Select an approved booking.";
      return false;
    }
    $("[data-booking-error]").textContent = "";
    const raw = $("#received-quantity").value.trim();
    const receivedQtl = Number(raw);
    const quantityError = $("[data-quantity-error]");
    const warning = $("[data-exceed-warning]");
    if (!raw || !Number.isFinite(receivedQtl) || receivedQtl <= 0) {
      quantityError.textContent = "Enter a quantity greater than zero.";
      return false;
    }
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) {
      quantityError.textContent = "Enter no more than two decimal places.";
      return false;
    }
    quantityError.textContent = "";
    const receivedKg = Math.round(receivedQtl * 100);
    const remaining = Math.max(0, Number(activeBooking.remaining_kg || 0));
    if (receivedKg > remaining) {
      warning.hidden = false;
      warning.textContent = "Received quantity exceeds this booking's remaining approved quantity.";
      quantityError.textContent = warning.textContent;
      return false;
    }
    const cumulativeKg = Number(activeBooking.received_quantity_kg || 0) + receivedKg;
    const status = $("#procurement-status").value;
    const statusWarning = $("[data-status-warning]");
    if (status === "Completed" && cumulativeKg < Number(activeBooking.approved_quantity_kg || 0)) {
      statusWarning.className = "warning";
      statusWarning.textContent = "Completed is available only after this booking's full approved quantity is received.";
      return false;
    }
    if (status !== "Completed" && cumulativeKg >= Number(activeBooking.approved_quantity_kg || 0)) {
      statusWarning.className = "warning";
      statusWarning.textContent = "Select Completed when this receipt reaches the booking's full approved quantity.";
      return false;
    }
    statusWarning.className = "";
    statusWarning.textContent = "";
    const nextUpdate = {
      schedule_id: activeSchedule.id,
      booking_id: activeBooking.booking_id,
      received_quantity: receivedQtl,
      procurement_status: status,
      notes: $("#procurement-notes").value.trim(),
    };
    const isRetry = pendingUpdate && ["schedule_id", "booking_id", "received_quantity", "procurement_status", "notes"]
      .every((key) => pendingUpdate[key] === nextUpdate[key]);
    pendingUpdate = {
      ...nextUpdate,
      idempotency_key: isRetry ? pendingUpdate.idempotency_key : crypto.randomUUID(),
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
      const response = await fetch(receiptApi || $("[data-update-form]").action, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify(pendingUpdate)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The procurement update could not be saved.");
      schedules = result.schedules || schedules;
      completedSchedules = result.completed_schedules || completedSchedules;
      history = result.history || history;
      reallocationGroups = result.reallocation_groups || reallocationGroups;
      overallTotals = result.overall || overallTotals;
      dailyTotals = result.daily || dailyTotals;
      closeUpdate();
      pendingUpdate = null;
      refreshSummary();
      renderSchedules();
      renderHistory();
      renderReallocationGroups();
      window.dispatchEvent(new Event("harvestlink:procurement-updated"));
      window.HarvestAdminCache?.invalidate("dashboard.procurement", "dashboard", "schedules.list", "schedules", "bookings", "tokens", "procurement:*");
      toast("Procurement update saved and cumulative quantities updated.");
    } catch (error) {
      toast(error.message, true);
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
    loadProcurement(event.target.value);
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
  $("[data-form-booking]")?.addEventListener("change", (event) => {
    activeBooking = (activeSchedule?.bookings || []).find(
      (booking) => String(booking.booking_id) === event.target.value,
    ) || null;
    $("[data-form-approved]").textContent = activeBooking ? qtl(activeBooking.approved_quantity_kg) : "Select a booking";
    $("[data-form-previous]").textContent = activeBooking ? qtl(activeBooking.received_quantity_kg) : "Select a booking";
    $("[data-form-remaining]").textContent = activeBooking ? qtl(activeBooking.remaining_kg) : "Select a booking";
    $("[data-booking-error]").textContent = "";
    $("[data-quantity-error]").textContent = "";
    if (activeBooking) {
      const completedOption = [...$("#procurement-status").options].find((option) => option.value === "Completed");
      if (completedOption) completedOption.disabled = Number(activeBooking.remaining_kg) <= 0;
      $("#procurement-status").value = "In Progress";
      validateUpdateLive();
    }
  });
  function validateUpdateLive() {
    if (!activeSchedule || !activeBooking) return;
    const raw = $("#received-quantity").value.trim();
    const receivedQtl = Number(raw);
    const receivedKg = Number.isFinite(receivedQtl) ? Math.round(receivedQtl * 100) : 0;
    const remaining = Math.max(0, Number(activeBooking.remaining_kg || 0));
    const warning = $("[data-exceed-warning]");
    const completesBooking = receivedKg > 0 && receivedKg === remaining;
    const completedOption = [...$("#procurement-status").options].find((option) => option.value === "Completed");
    if (completedOption) completedOption.disabled = !completesBooking;
    if (completesBooking) $("#procurement-status").value = "Completed";
    else if ($("#procurement-status").value === "Completed") $("#procurement-status").value = "In Progress";
    if (receivedKg > remaining) {
      warning.hidden = false;
      warning.textContent = "Received quantity exceeds this booking's remaining approved quantity.";
    } else {
      warning.hidden = true;
    }
  }
  async function loadProcurement(selectedDate) {
    if (!procurementApi || !selectedDate) return;
    const url = new URL(procurementApi, window.location.origin);
    url.searchParams.set("date", selectedDate);
    const refresh = $("[data-refresh-procurement]");
    if (refresh) refresh.disabled = true;
    try {
      const result = await window.HarvestAdminCache.load(`procurement:${selectedDate}`, async () => {
        const response = await fetch(url, { headers: { "X-CSRF-Token": csrfToken }, cache: "no-store", credentials: "same-origin" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not load procurement records.");
        return payload;
      }, { ttl: 15_000, onRefresh: (fresh) => applyProcurement(fresh, selectedDate) });
      applyProcurement(result, selectedDate);
    } catch (error) {
      if (schedules.length) toast(error.message, true);
      else window.HarvestAdminCache.reportError(error, () => loadProcurement(selectedDate));
    } finally {
      if (refresh) refresh.disabled = false;
    }
  }

  function applyProcurement(result, selectedDate) {
      schedules = Array.isArray(result.schedules) ? result.schedules : [];
      history = Array.isArray(result.history) ? result.history : [];
      completedSchedules = Array.isArray(result.completed_schedules) ? result.completed_schedules : [];
      reallocationGroups = Array.isArray(result.reallocation_groups) ? result.reallocation_groups : [];
      overallTotals = result.overall || overallTotals;
      dailyTotals = result.daily || dailyTotals;
      activeSchedule = null;
      activeBooking = null;
      const filter = $("#crop-filter");
      const selectedCrop = filter.value;
      filter.replaceChildren(new Option("All Crops", "all"));
      [...new Set(schedules.map((item) => item.crop_name).filter(Boolean))].sort().forEach((crop) => {
        filter.add(new Option(crop, crop));
      });
      filter.value = [...filter.options].some((option) => option.value === selectedCrop) ? selectedCrop : "all";
      historyPage = 1;
      refreshSummary();
      renderSchedules();
      renderHistory();
      const urlState = new URL(window.location.href);
      urlState.searchParams.set("date", selectedDate);
      window.history.replaceState({}, "", urlState);
  }

  function renderReallocationGroups(selectedRef = $("[data-reallocate-schedule]")?.value) {
    const select = $("[data-reallocate-schedule]");
    if (!select) return;
    select.replaceChildren(new Option("Select schedule", ""));
    reallocationGroups.forEach((group) => select.add(new Option(`${group.title || group.crop_name} · ${group.crop_name}`, group.schedule_group_ref)));
    if (selectedRef && [...select.options].some((option) => option.value === selectedRef)) select.value = selectedRef;
    renderReallocationDates();
  }

  function renderReallocationDates() {
    const group = reallocationGroups.find((item) => item.schedule_group_ref === $("[data-reallocate-schedule]")?.value);
    const source = $("[data-reallocate-source]");
    const target = $("[data-reallocate-target]");
    if (!source || !target) return;
    source.replaceChildren(new Option("Select source date", ""));
    target.replaceChildren(new Option("Select target date", ""));
    (group?.days || []).forEach((day) => {
      const label = `${day.procurement_date} · ${numberQtl(day.capacity_kg)} Qtl`;
      if (Number(day.reallocatable_kg) > 0) source.add(new Option(`${label} · ${numberQtl(day.reallocatable_kg)} movable`, day.procurement_date));
      if (day.can_receive_reallocation) target.add(new Option(label, day.procurement_date));
    });
  }

  function closeReallocation() {
    $("[data-reallocate-backdrop]").hidden = true;
    $("[data-reallocate-modal]").setAttribute("aria-hidden", "true");
  }

  async function submitReallocation() {
    const groupRef = $("[data-reallocate-schedule]").value;
    const sourceDate = $("[data-reallocate-source]").value;
    const targetDate = $("[data-reallocate-target]").value;
    const quantity = $("[data-reallocate-quantity]").value.trim();
    const error = $("[data-reallocate-error]");
    if (!groupRef || !sourceDate || !targetDate || !/^\d+(?:\.\d{1,2})?$/.test(quantity) || Number(quantity) <= 0 || sourceDate === targetDate) {
      error.hidden = false;
      error.textContent = "Select a schedule, different source and target dates, and a positive quantity (maximum two decimals).";
      return;
    }
    try {
      const response = await fetch("/procurement-center/api/procurement/reallocate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ schedule_group_ref: groupRef, source_date: sourceDate, target_date: targetDate, quantity }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Capacity could not be reassigned.");
      schedules = result.schedules || schedules;
      completedSchedules = result.completed_schedules || completedSchedules;
      history = result.history || history;
      reallocationGroups = result.reallocation_groups || reallocationGroups;
      overallTotals = result.overall || overallTotals;
      dailyTotals = result.daily || dailyTotals;
      refreshSummary();
      renderSchedules();
      renderHistory();
      renderReallocationGroups(groupRef);
      closeReallocation();
      window.HarvestAdminCache?.invalidate("dashboard.procurement", "dashboard", "schedules.list", "schedules", "bookings", "tokens", "procurement:*");
      toast("Daily capacity reassigned. Total schedule requirement is unchanged.");
    } catch (requestError) {
      error.hidden = false;
      error.textContent = requestError.message;
    }
  }
  $("[data-open-reallocate]")?.addEventListener("click", () => {
    $("[data-reallocate-error]").hidden = true;
    $("[data-reallocate-quantity]").value = "";
    renderReallocationGroups();
    $("[data-reallocate-backdrop]").hidden = false;
    $("[data-reallocate-modal]").setAttribute("aria-hidden", "false");
  });
  $$('[data-close-reallocate]').forEach((button) => button.addEventListener("click", closeReallocation));
  $("[data-reallocate-backdrop]")?.addEventListener("click", closeReallocation);
  $("[data-reallocate-schedule]")?.addEventListener("change", renderReallocationDates);
  $("[data-submit-reallocate]")?.addEventListener("click", submitReallocation);
  $("[data-confirm-cancel]")?.addEventListener("click", closeConfirm);
  $("[data-confirm-backdrop]")?.addEventListener("click", closeConfirm);
  $("[data-confirm-save]")?.addEventListener("click", saveUpdate);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeConfirm(); closeUpdate(); } });

  const cropSelect = $("#crop-filter");
  [...new Set(schedules.map((item) => item.crop_name).filter(Boolean))].sort().forEach((crop) => cropSelect.appendChild(new Option(crop, crop)));
  refreshSummary();
  renderSchedules();
  renderHistory();
  loadProcurement($("#procurement-date")?.value);
})();
