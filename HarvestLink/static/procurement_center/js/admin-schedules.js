const form = document.querySelector("#schedule-form");
const titleInput = document.querySelector("#schedule-title");
const cropInput = document.querySelector("#crop-type");
const varietyInput = document.querySelector("#crop-variety");
const quantityInput = document.querySelector("#required-quantity");
const dateFromInput = document.querySelector("#date-from");
const dateToInput = document.querySelector("#date-to");
const descriptionInput = document.querySelector("#description");
const instructionsInput = document.querySelector("#instructions");
const capacityList = document.querySelector("[data-capacity-list]");
const emptyDates = document.querySelector("[data-empty-dates]");
const capacityMap = new Map();
let editingScheduleRef = null;
let editingPublishedSchedule = false;
let scheduleSaveInFlight = false;

const fmtDate = (date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(date);
const fmtISO = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseISO = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
};

function requiredQuantity() {
  const value = Number(quantityInput.value);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function getDatesBetween() {
  const start = parseISO(dateFromInput.value);
  const end = parseISO(dateToInput.value);
  if (!start || !end || end < start) return [];
  const dates = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    dates.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

function renderCapacityRows() {
  const dates = getDatesBetween();

  if (!dates.length) {
    capacityList.innerHTML = "";
    emptyDates.hidden = false;
  } else {
    emptyDates.hidden = true;
    capacityList.innerHTML = dates.map((date) => {
      const key = fmtISO(date);
      if (!capacityMap.has(key)) capacityMap.set(key, "");
      const inputValue = capacityMap.get(key) ?? "";
      const day = new Intl.DateTimeFormat("en-IN", { weekday: "long" }).format(date);
      return `<div class="schedule-capacity-row" data-capacity-row="${key}">
        <div class="schedule-capacity-date"><strong>${fmtDate(date)}</strong><span>${day}</span></div>
        <div class="schedule-capacity-input"><input type="number" min="0" step="0.01" inputmode="decimal" aria-label="Daily capacity for ${fmtDate(date)}" data-capacity-date="${key}" value="${inputValue}" placeholder="0"><span>Q</span></div>
      </div>`;
    }).join("");
  }
  updateCalculations();
}

function configuredTotal() {
  let totalHundredths = 0;
  capacityList.querySelectorAll("[data-capacity-date]").forEach((input) => {
    if (input.value.trim() !== "") capacityMap.set(input.dataset.capacityDate, input.value);
    const value = Number(input.value);
    if (Number.isFinite(value) && value > 0) totalHundredths += Math.round(value * 100);
  });
  return totalHundredths / 100;
}

function updateCalculations() {
  const required = requiredQuantity();
  const configured = configuredTotal();
  const requiredHundredths = Math.round(required * 100);
  const configuredHundredths = Math.round(configured * 100);
  const remaining = Math.max(0, requiredHundredths - configuredHundredths) / 100;
  document.querySelector("[data-required-summary]").textContent = required ? `${required.toLocaleString("en-IN")} Q` : "— Q";
  document.querySelector("[data-configured-summary]").textContent = `${configured.toLocaleString("en-IN")} Q`;
  document.querySelector("[data-remaining-summary]").textContent = required ? `${remaining.toLocaleString("en-IN")} Q` : "— Q";

  const warning = document.querySelector("[data-capacity-warning]");
  if (required && configuredHundredths > requiredHundredths) {
    warning.hidden = false;
    warning.textContent = `Configured capacity exceeds the required quantity by ${((configuredHundredths - requiredHundredths) / 100).toLocaleString("en-IN")} Q.`;
  } else if (required && configuredHundredths < requiredHundredths && getDatesBetween().length) {
    warning.hidden = false;
    warning.textContent = `${remaining.toLocaleString("en-IN")} Q remains to be allocated across the scheduled dates.`;
  } else {
    warning.hidden = true;
  }

  capacityList.querySelectorAll("[data-capacity-date]").forEach((input) => {
    if (input.value.trim() !== "") capacityMap.set(input.dataset.capacityDate, input.value);
    const value = Number(input.value);
    input.closest(".schedule-capacity-input").classList.toggle("invalid", input.value !== "" && (!Number.isFinite(value) || value < 0));
  });
  updatePreview();
}

function updatePreview() {
  const required = requiredQuantity();
  const configured = configuredTotal();
  document.querySelector("[data-preview-title]").textContent = titleInput.value.trim() || "Untitled Procurement Schedule";
  document.querySelector("[data-preview-crop]").textContent = cropInput.value || "Not selected";
  document.querySelector("[data-preview-variety]").textContent = varietyInput.value.trim() || "Not specified";
  document.querySelector("[data-preview-required]").textContent = required ? `${required.toLocaleString("en-IN")} Q` : "— Q";
  const from = parseISO(dateFromInput.value);
  const to = parseISO(dateToInput.value);
  document.querySelector("[data-preview-dates]").textContent = from && to && to >= from ? `${fmtDate(from)} – ${fmtDate(to)}` : "Not selected";
  document.querySelector("[data-preview-configured]").textContent = `${configured.toLocaleString("en-IN")} Q`;
  document.querySelector("[data-preview-instructions]").textContent = instructionsInput.value.trim() || "No instructions added.";

  const rows = [...capacityList.querySelectorAll("[data-capacity-row]")].map((row) => {
    const key = row.dataset.capacityRow;
    const input = row.querySelector("[data-capacity-date]");
    const value = input.value === "" ? "Not set" : `${Number(input.value).toLocaleString("en-IN")} Q`;
    return `<div class="schedule-preview-capacity-row"><span>${fmtDate(parseISO(key))}</span><strong>${value}</strong></div>`;
  });
  document.querySelector("[data-preview-capacity]").innerHTML = rows.length ? rows.join("") : "<p>No dates configured.</p>";
  document.querySelector("[data-preview-description]").textContent = descriptionInput.value.trim() || "No description added.";
  document.querySelector("[data-preview-instructions]").textContent = instructionsInput.value.trim() || "No instructions added.";
}

function scheduleDates(schedule) {
  return `${escapeHtml(schedule.date_from || "—")} – ${escapeHtml(schedule.date_to || schedule.date_from || "—")}`;
}

function scheduleActionButtons(schedule) {
  const label = "Edit Schedule";
  const remove = schedule.is_completed ? "" : `<button type="button" class="schedule-list-action delete" data-delete-schedule="${escapeHtml(schedule.schedule_group_ref)}">Delete Schedule</button>`;
  return `<button type="button" class="schedule-list-action edit" data-edit-schedule="${escapeHtml(schedule.schedule_group_ref)}" data-publish-status="${escapeHtml(schedule.publish_status)}">${label}</button>${remove}`;
}

function scheduleCard(schedule, completed = false) {
  const required = (Number(schedule.required_quantity_kg || 0) / 100).toLocaleString("en-IN");
  const received = (Number(schedule.actual_kg || 0) / 100).toLocaleString("en-IN");
  const state = completed ? "Completed" : schedule.publish_status;
  const statusClass = completed || schedule.publish_status === "Published" ? "published" : "draft";
  return `<article class="schedule-list-card"><header><div><span class="schedule-list-eyebrow">${escapeHtml(schedule.crop_name || "Crop")}${schedule.crop_variety ? ` · ${escapeHtml(schedule.crop_variety)}` : ""}</span><h3>${escapeHtml(schedule.title)}</h3></div><span class="schedule-status ${statusClass}">${escapeHtml(state)}</span></header><dl><div><dt>Required</dt><dd>${required} Q</dd></div><div><dt>Procurement dates</dt><dd>${scheduleDates(schedule)}</dd></div>${completed ? `<div><dt>Received</dt><dd>${received} Q</dd></div>` : ""}</dl>${completed ? "" : `<footer>${scheduleActionButtons(schedule)}</footer>`}</article>`;
}

async function loadExistingSchedules() {
  const payload = await window.HarvestAdminCache.load("schedules.list", async () => {
    return window.HarvestAdminCache.requestJSON("/procurement-center/api/schedule-list");
  }, { ttl: 30_000, onRefresh: renderExistingSchedules });
  renderExistingSchedules(payload);
}

function renderExistingSchedules(payload) {
  const schedules = payload.active || [];
  const completed = payload.completed || [];
  const list = document.querySelector("[data-schedule-list]");
  const cards = document.querySelector("[data-schedule-cards]");
  const empty = document.querySelector("[data-schedule-list-empty]");
  const completedPanel = document.querySelector("[data-completed-panel]");
  const completedList = document.querySelector("[data-completed-list]");
  const completedCards = document.querySelector("[data-completed-cards]");
  const completedEmpty = document.querySelector("[data-completed-empty]");

  document.querySelector("[data-schedule-count]").textContent = `${schedules.length} active`;
  list.innerHTML = schedules.map((schedule) => `<tr><td><strong>${escapeHtml(schedule.title)}</strong></td><td>${escapeHtml(schedule.crop_name)}${schedule.crop_variety ? ` · ${escapeHtml(schedule.crop_variety)}` : ""}</td><td>${(Number(schedule.required_quantity_kg || 0) / 100).toLocaleString("en-IN")} Q</td><td>${scheduleDates(schedule)}</td><td><span class="schedule-status ${schedule.publish_status === "Published" ? "published" : "draft"}">${escapeHtml(schedule.publish_status)}</span></td><td><div class="schedule-list-actions">${scheduleActionButtons(schedule)}</div></td></tr>`).join("");
  cards.innerHTML = schedules.map((schedule) => scheduleCard(schedule)).join("");
  empty.hidden = schedules.length > 0;
  document.querySelector("[data-schedule-table-wrap]").hidden = schedules.length === 0;

  document.querySelector("[data-completed_count]").textContent = `${completed.length} completed`;
  completedList.innerHTML = completed.map((schedule) => `<tr><td><strong>${escapeHtml(schedule.title)}</strong></td><td>${escapeHtml(schedule.crop_name)}${schedule.crop_variety ? ` · ${escapeHtml(schedule.crop_variety)}` : ""}</td><td>${(Number(schedule.required_quantity_kg || 0) / 100).toLocaleString("en-IN")} Q</td><td>${scheduleDates(schedule)}</td><td>${(Number(schedule.actual_kg || 0) / 100).toLocaleString("en-IN")} Q</td><td><span class="schedule-status published">Completed</span></td></tr>`).join("");
  completedCards.innerHTML = completed.map((schedule) => scheduleCard(schedule, true)).join("");
  completedPanel.hidden = completed.length === 0;
  completedEmpty.hidden = completed.length > 0;
  document.querySelector("[data-completed-table-wrap]").hidden = completed.length === 0;
  document.querySelector("[data-preview-status]").textContent = schedules.length ? "Schedules saved" : "Draft";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function scheduleFormPayload(status) {
  const capacities = Object.fromEntries([...capacityList.querySelectorAll("[data-capacity-date]")]
    .filter((input) => input.value.trim() !== "")
    .map((input) => [input.dataset.capacityDate, Number(input.value)]));
  for (const [day, value] of capacityMap) {
    if (day >= dateFromInput.value && day <= dateToInput.value && value !== "" && !(day in capacities)) {
      capacities[day] = Number(value);
    }
  }
  return {
    status,
    title: titleInput.value.trim(),
    cropType: cropInput.value,
    cropVariety: varietyInput.value.trim(),
    requiredQuantity: quantityInput.value,
    dateFrom: dateFromInput.value,
    dateTo: dateToInput.value,
    description: descriptionInput.value.trim(),
    instructions: instructionsInput.value.trim(),
    capacities,
  };
}

async function saveSchedule(status) {
  if (scheduleSaveInFlight) return;
  scheduleSaveInFlight = true;
  const token = document.querySelector('meta[name="csrf-token"]')?.content || "";
  const url = editingScheduleRef
    ? `/procurement-center/api/schedules/${encodeURIComponent(editingScheduleRef)}`
    : "/procurement-center/api/schedules";
  try {
    const response = await fetch(url, {
      method: editingScheduleRef ? "PUT" : "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token },
      body: JSON.stringify(editingPublishedSchedule
        ? { metadata_only: true, title: titleInput.value.trim(), description: descriptionInput.value.trim(), instructions: instructionsInput.value.trim() }
        : scheduleFormPayload(status)),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "The schedule could not be saved.");
    editingScheduleRef = result.schedule_group_ref;
    window.HarvestAdminCache.invalidate("schedules.list", "schedules", "bookings", "dashboard", "procurement:*");
    await loadExistingSchedules().catch((error) => {
      window.HarvestAdminCache.reportError(error, loadExistingSchedules);
      return null;
    });
    return result;
  } finally {
    scheduleSaveInFlight = false;
  }
}

async function loadDraft(scheduleGroupRef, publishStatus = "Draft") {
  const scheduleRecords = await window.HarvestAdminCache.load("schedules", async () => {
    return window.HarvestAdminCache.requestJSON("/procurement-center/api/schedules");
  }, { ttl: 30_000 });
  const schedule = scheduleRecords.find((item) => item.schedule_group_ref === scheduleGroupRef);
  if (!schedule) throw new Error("Schedule not found for this centre.");
  editingPublishedSchedule = publishStatus === "Published";
  if (!editingPublishedSchedule && schedule.publish_status !== "Draft") throw new Error("This schedule can no longer be edited as a draft.");
  editingScheduleRef = scheduleGroupRef;
  titleInput.value = schedule.title || "";
  cropInput.value = schedule.crop_name || "";
  varietyInput.value = schedule.crop_variety || "";
  quantityInput.value = (Number(schedule.required_quantity_kg || 0) / 100).toString();
  dateFromInput.value = schedule.date_from || "";
  dateToInput.value = schedule.date_to || "";
  descriptionInput.value = schedule.description || "";
  instructionsInput.value = schedule.instructions || "";
  capacityMap.clear();
  Object.entries(schedule.capacities || {}).forEach(([day, quantity]) => capacityMap.set(day, quantity == null || quantity === 0 ? "" : (Number(quantity).toFixed(2).replace(/\.00$/, ""))));
  renderCapacityRows();
  updatePreview();
  const status = document.querySelector("[data-preview-status]");
  status.textContent = editingPublishedSchedule ? "Published · details only" : "Editing Draft";
  status.className = `schedule-status ${editingPublishedSchedule ? "published" : "draft"}`;
  [cropInput, varietyInput, quantityInput, dateFromInput, dateToInput].forEach((input) => { input.disabled = editingPublishedSchedule; });
  capacityList.querySelectorAll("input").forEach((input) => { input.disabled = editingPublishedSchedule; });
  document.querySelector("[data-save-draft]").textContent = editingPublishedSchedule ? "Save Changes" : "Save Draft";
  document.querySelector("[data-publish-schedule]").hidden = editingPublishedSchedule;
  document.querySelector("[data-reset-form]").textContent = "Discard Changes";
  showSuccess(editingPublishedSchedule
    ? "Published schedule loaded. Title, description and farmer instructions can be updated; dates, crop and capacity are locked."
    : "Draft loaded. Update the form and save or publish it.");
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-edit-schedule]");
  if (!button) return;
  try { await loadDraft(button.dataset.editSchedule, button.dataset.publishStatus); }
  catch (error) { showSuccess(error.message); }
});

const deleteModal = document.querySelector("[data-delete-modal]");
const deleteBackdrop = document.querySelector("[data-delete-backdrop]");
let schedulePendingDelete = null;
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-delete-schedule]");
  if (!button) return;
  schedulePendingDelete = button.dataset.deleteSchedule;
  document.querySelector("[data-delete-message]").textContent = "The schedule will be removed from the active list. If it has bookings, tokens, receipts or procurement history, those records will be preserved and only unused future dates may be cancelled.";
  openModal(deleteModal, deleteBackdrop);
});
document.querySelectorAll("[data-close-delete]").forEach((button) => button.addEventListener("click", () => {
  closeModal(deleteModal, deleteBackdrop);
  schedulePendingDelete = null;
}));
deleteBackdrop.addEventListener("click", () => {
  closeModal(deleteModal, deleteBackdrop);
  schedulePendingDelete = null;
});
document.querySelector("[data-confirm-delete]").addEventListener("click", async (event) => {
  if (!schedulePendingDelete) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const token = document.querySelector('meta[name="csrf-token"]')?.content || "";
    const response = await fetch(`/procurement-center/api/schedules/${encodeURIComponent(schedulePendingDelete)}`, {
      method: "DELETE",
      headers: { "X-CSRF-Token": token },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "The schedule could not be removed.");
    closeModal(deleteModal, deleteBackdrop);
    schedulePendingDelete = null;
    window.HarvestAdminCache.invalidate("schedules.list", "schedules", "bookings", "dashboard", "procurement:*");
    await loadExistingSchedules().catch((error) => {
      window.HarvestAdminCache.reportError(error, loadExistingSchedules);
      return null;
    });
    showSuccess(result.message || "Schedule removed from the active list.");
  } catch (error) {
    showSuccess(error.message || "The schedule could not be removed.");
  } finally {
    button.disabled = false;
  }
});

function clearErrors() {
  form.querySelectorAll(".schedule-field.invalid").forEach((field) => field.classList.remove("invalid"));
  form.querySelectorAll(".schedule-error").forEach((error) => error.textContent = "");
}

function setError(name, message) {
  const field = form.querySelector(`[name="${name}"]`)?.closest(".schedule-field");
  field?.classList.add("invalid");
  const error = form.querySelector(`[data-error-for="${name}"]`);
  if (error) error.textContent = message;
}

function validateBasic() {
  clearErrors();
  let valid = true;
  if (!titleInput.value.trim()) { setError("title", "Enter a schedule title."); valid = false; }
  if (!cropInput.value) { setError("cropType", "Select a crop type."); valid = false; }
  if (!quantityInput.value || requiredQuantity() <= 0) { setError("requiredQuantity", "Enter a quantity greater than zero."); valid = false; }
  const start = parseISO(dateFromInput.value);
  const end = parseISO(dateToInput.value);
  if (!start) { setError("dateFrom", "Select a start date."); valid = false; }
  if (!end) { setError("dateTo", "Select an end date."); valid = false; }
  if (start && end && end < start) { setError("dateTo", "End date cannot be before the start date."); valid = false; }
  return valid;
}

function validateCapacity() {
  let valid = true;
  const dates = getDatesBetween();
  if (!dates.length) {
    form.querySelector("[data-error-for=\"capacity\"]").textContent = "Select a valid procurement date range.";
    return false;
  }
  capacityList.querySelectorAll("[data-capacity-date]").forEach((input) => {
    const value = Number(input.value);
    if (input.value.trim() !== "") capacityMap.set(input.dataset.capacityDate, input.value);
    if (input.value.trim() !== "" && (!Number.isFinite(value) || value < 0)) {
      input.closest(".schedule-capacity-input").classList.add("invalid");
      valid = false;
    }
  });
  return valid;
}

function showSuccess(message) {
  const success = document.querySelector("[data-success-message]");
  success.textContent = message;
  success.hidden = false;
  window.clearTimeout(showSuccess.timer);
  showSuccess.timer = window.setTimeout(() => { success.hidden = true; }, 5000);
}

function clearPreview() {
  document.querySelector("[data-preview-title]").textContent = "Untitled Procurement Schedule";
  document.querySelector("[data-preview-crop]").textContent = "Not selected";
  document.querySelector("[data-preview-variety]").textContent = "Not specified";
  document.querySelector("[data-preview-required]").textContent = "— Q";
  document.querySelector("[data-preview-dates]").textContent = "Not selected";
  document.querySelector("[data-preview-configured]").textContent = "0 Q";
  document.querySelector("[data-preview-description]").textContent = "No description added.";
  document.querySelector("[data-preview-instructions]").textContent = "No instructions added.";
  document.querySelector("[data-preview-capacity]").innerHTML = "<p>No dates configured.</p>";
  const status = document.querySelector("[data-preview-status]");
  status.textContent = "Draft";
  status.className = "schedule-status draft";
  document.querySelector("[data-preview-schedule]").disabled = false;
  document.querySelector("[data-save-draft]").disabled = false;
  document.querySelector("[data-publish-schedule]").disabled = false;
}

function clearScheduleForm() {
  form.reset();
  editingScheduleRef = null;
  editingPublishedSchedule = false;
  capacityMap.clear();
  [cropInput, varietyInput, quantityInput, dateFromInput, dateToInput].forEach((input) => { input.disabled = false; });
  capacityList.querySelectorAll("input").forEach((input) => { input.disabled = false; });
  document.querySelector("[data-publish-schedule]").hidden = false;
  document.querySelector("[data-save-draft]").textContent = "Save Draft";
  document.querySelector("[data-reset-form]").textContent = "Reset Form";
  renderCapacityRows();
  updatePreview();
}

function hasFormChanges() {
  return Boolean(titleInput.value || cropInput.value || varietyInput.value || quantityInput.value ||
    dateFromInput.value || dateToInput.value || descriptionInput.value || instructionsInput.value || capacityMap.size);
}

function openModal(modal, backdrop) {
  backdrop.hidden = false;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeModal(modal, backdrop) {
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  backdrop.hidden = true;
  document.body.style.overflow = "";
}

capacityList.addEventListener("input", (event) => {
  const input = event.target.closest("[data-capacity-date]");
  if (!input) return;
  capacityMap.set(input.dataset.capacityDate, input.value);
  updateCalculations();
});

capacityList.addEventListener("change", (event) => {
  const input = event.target.closest("[data-capacity-date]");
  if (!input) return;
  capacityMap.set(input.dataset.capacityDate, input.value);
});

[titleInput, cropInput, varietyInput, quantityInput, dateFromInput, dateToInput, descriptionInput, instructionsInput].forEach((input) => {
  input.addEventListener("input", () => {
    if (input === dateFromInput || input === dateToInput) synchronizeDateInputs();
    else updatePreview();
  });
  input.addEventListener("change", () => {
    if (input === dateFromInput || input === dateToInput) synchronizeDateInputs();
    else updatePreview();
  });
});

quantityInput.addEventListener("input", updateCalculations);

document.querySelector("[data-preview-schedule]").addEventListener("click", () => {
  validateBasic();
  updatePreview();
  showSuccess("Schedule preview updated. Nothing has been saved.");
});

document.querySelector("[data-save-draft]").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (button.disabled) return;
  if (!validateBasic()) {
    showSuccess("Complete the highlighted basic fields before saving the draft.");
    return;
  }
  button.disabled = true;
  try {
    await saveSchedule("Draft");
    if (editingPublishedSchedule) {
      clearScheduleForm();
      showSuccess("Schedule details updated successfully.");
    } else {
      showSuccess("Draft saved. It is not visible to Farmers.");
    }
  } catch (error) {
    showSuccess(error.message);
  } finally {
    button.disabled = false;
  }
});

const publishModal = document.querySelector("[data-publish-modal]");
const publishBackdrop = document.querySelector("[data-publish-backdrop]");

document.querySelector("[data-publish-schedule]").addEventListener("click", () => {
  if (scheduleSaveInFlight) return;
  const requiredHundredths = Math.round(requiredQuantity() * 100);
  const configuredHundredths = Math.round(configuredTotal() * 100);
  if (!validateBasic() || !validateCapacity() || configuredHundredths !== requiredHundredths) {
    if (configuredHundredths !== requiredHundredths) {
      form.querySelector("[data-error-for=\"capacity\"]").textContent = "The total configured capacity must equal the required quantity.";
    }
    showSuccess("The schedule cannot be published until all required fields and daily capacities are valid.");
    return;
  }
  const start = fmtDate(parseISO(dateFromInput.value));
  const end = fmtDate(parseISO(dateToInput.value));
  document.querySelector("[data-publish-summary]").innerHTML = `<div class="schedule-publish-detail"><div><span>Schedule Title</span><strong>${escapeHtml(titleInput.value.trim())}</strong></div><div><span>Crop</span><strong>${escapeHtml(cropInput.value)}${varietyInput.value.trim() ? ` · ${escapeHtml(varietyInput.value.trim())}` : ""}</strong></div><div><span>Date Range</span><strong>${start} – ${end}</strong></div><div><span>Required / Configured</span><strong>${requiredQuantity().toLocaleString("en-IN")} Q / ${configuredTotal().toLocaleString("en-IN")} Q</strong></div></div>`;
  openModal(publishModal, publishBackdrop);
});

document.querySelectorAll("[data-close-publish]").forEach((button) => button.addEventListener("click", () => closeModal(publishModal, publishBackdrop)));
publishBackdrop.addEventListener("click", () => closeModal(publishModal, publishBackdrop));

document.querySelector("[data-confirm-publish]").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (button.disabled) return;
  const label = button.querySelector("[data-publish-label]");
  const spinner = button.querySelector("[data-publish-spinner]");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  if (label) label.textContent = "Publishing schedule…";
  if (spinner) spinner.hidden = false;
  try {
    await saveSchedule("Published");
  } catch (error) {
    showSuccess(error.message);
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (label) label.textContent = "Confirm Publish";
    if (spinner) spinner.hidden = true;
    return;
  }
  button.disabled = false;
  button.removeAttribute("aria-busy");
  if (label) label.textContent = "Confirm Publish";
  if (spinner) spinner.hidden = true;
  closeModal(publishModal, publishBackdrop);
  clearScheduleForm();
  showSuccess("Schedule published successfully.");
});

const resetModal = document.querySelector("[data-reset-modal]");
const resetBackdrop = document.querySelector("[data-reset-backdrop]");
document.querySelectorAll("[data-close-reset]").forEach((button) => button.addEventListener("click", () => closeModal(resetModal, resetBackdrop)));
resetBackdrop.addEventListener("click", () => closeModal(resetModal, resetBackdrop));
document.querySelector("[data-confirm-reset]").addEventListener("click", () => {
  const savedDraftIsBeingEdited = Boolean(editingScheduleRef);
  closeModal(resetModal, resetBackdrop);
  clearScheduleForm();
  showSuccess(savedDraftIsBeingEdited
    ? "Changes discarded. The saved draft remains in Admin Schedule List."
    : "The schedule form and preview have been reset.");
});

document.querySelector("[data-reset-form]").addEventListener("click", () => {
  const resetTitle = document.querySelector("[data-reset-title]");
  const resetMessage = document.querySelector("[data-reset-message]");
  const savedDraftIsBeingEdited = Boolean(editingScheduleRef);
  resetTitle.textContent = savedDraftIsBeingEdited ? "Discard draft changes?" : "Reset this schedule?";
  resetMessage.textContent = savedDraftIsBeingEdited
    ? "Unsaved changes will be discarded. The saved draft will remain in Admin Schedule List."
    : "Entered schedule details and the live preview will be cleared.";
  openModal(resetModal, resetBackdrop);
});

form.addEventListener("submit", (event) => event.preventDefault());

document.querySelector("[data-cancel-schedule]").addEventListener("click", () => { window.location.href = "/procurement-center/dashboard"; });

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  closeModal(publishModal, publishBackdrop);
  closeModal(resetModal, resetBackdrop);
  closeModal(deleteModal, deleteBackdrop);
});

synchronizeDateInputs();
loadExistingSchedules().catch((error) => window.HarvestAdminCache.reportError(error, loadExistingSchedules));
window.addEventListener("harvestlink:admin-cache-invalidated", (event) => {
  if (event.detail?.keys?.some((key) => key === "schedules.list" || key === "schedules.list*")) {
    loadExistingSchedules().catch((error) => window.HarvestAdminCache.reportError(error, loadExistingSchedules));
  }
});

function synchronizeDateInputs() {
  dateToInput.min = dateFromInput.value || "";
  renderCapacityRows();
  updatePreview();
  const start = parseISO(dateFromInput.value);
  const end = parseISO(dateToInput.value);
  if (start && end && end < start) {
    setError("dateTo", "End date cannot be before the start date.");
  } else {
    const dateField = dateToInput.closest(".schedule-field");
    dateField?.classList.remove("invalid");
    form.querySelector('[data-error-for="dateTo"]')?.replaceChildren();
  }
}

dateFromInput.addEventListener("input", synchronizeDateInputs);
dateToInput.addEventListener("input", synchronizeDateInputs);
