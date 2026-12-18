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
const draftKey = "harvestlink-admin-schedule-draft";

const fmtDate = (date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(date);
const fmtISO = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseISO = (value) => value ? new Date(`${value}T00:00:00`) : null;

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
  const activeKeys = new Set(dates.map(fmtISO));
  [...capacityMap.keys()].forEach((key) => {
    if (!activeKeys.has(key)) capacityMap.delete(key);
  });

  if (!dates.length) {
    capacityList.innerHTML = "";
    emptyDates.hidden = false;
  } else {
    emptyDates.hidden = true;
    capacityList.innerHTML = dates.map((date) => {
      const key = fmtISO(date);
      if (!capacityMap.has(key)) capacityMap.set(key, "");
      const day = new Intl.DateTimeFormat("en-IN", { weekday: "long" }).format(date);
      return `<div class="schedule-capacity-row" data-capacity-row="${key}">
        <div class="schedule-capacity-date"><strong>${fmtDate(date)}</strong><span>${day}</span></div>
        <div class="schedule-capacity-input"><input type="number" min="0" step="0.01" inputmode="decimal" aria-label="Daily capacity for ${fmtDate(date)}" data-capacity-date="${key}" value="${capacityMap.get(key)}" placeholder="0"><span>Q</span></div>
      </div>`;
    }).join("");
  }
  updateCalculations();
}

function configuredTotal() {
  let total = 0;
  capacityList.querySelectorAll("[data-capacity-date]").forEach((input) => {
    const value = Number(input.value);
    if (Number.isFinite(value) && value > 0) total += value;
  });
  return total;
}

function updateCalculations() {
  const required = requiredQuantity();
  const configured = configuredTotal();
  const remaining = Math.max(0, required - configured);
  document.querySelector("[data-required-summary]").textContent = required ? `${required.toLocaleString("en-IN")} Q` : "— Q";
  document.querySelector("[data-configured-summary]").textContent = `${configured.toLocaleString("en-IN")} Q`;
  document.querySelector("[data-remaining-summary]").textContent = required ? `${remaining.toLocaleString("en-IN")} Q` : "— Q";

  const warning = document.querySelector("[data-capacity-warning]");
  if (required && configured > required) {
    warning.hidden = false;
    warning.textContent = `Configured capacity exceeds the required quantity by ${(configured - required).toLocaleString("en-IN")} Q.`;
  } else if (required && configured < required && getDatesBetween().length) {
    warning.hidden = false;
    warning.textContent = `${remaining.toLocaleString("en-IN")} Q remains to be allocated across the scheduled dates.`;
  } else {
    warning.hidden = true;
  }

  capacityList.querySelectorAll("[data-capacity-date]").forEach((input) => {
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
}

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
  if (!dates.length) return false;
  const required = requiredQuantity();
  const configured = configuredTotal();
  capacityList.querySelectorAll("[data-capacity-date]").forEach((input) => {
    const value = Number(input.value);
    if (input.value.trim() === "") {
      input.closest(".schedule-capacity-input").classList.add("invalid");
      valid = false;
    } else if (!Number.isFinite(value) || value < 0) {
      input.closest(".schedule-capacity-input").classList.add("invalid");
      valid = false;
    }
  });
  if (configured > required) {
    form.querySelector("[data-error-for=\"capacity\"]").textContent = "The configured capacity cannot exceed the required quantity.";
    valid = false;
  } else if (configured !== required) {
    form.querySelector("[data-error-for=\"capacity\"]").textContent = "The total configured capacity must equal the required quantity.";
    valid = false;
  }
  return valid;
}

function showSuccess(message) {
  const success = document.querySelector("[data-success-message]");
  success.textContent = message;
  success.hidden = false;
  window.clearTimeout(showSuccess.timer);
  showSuccess.timer = window.setTimeout(() => { success.hidden = true; }, 5000);
}

function saveDraft() {
  const draft = {
    title: titleInput.value,
    cropType: cropInput.value,
    cropVariety: varietyInput.value,
    requiredQuantity: quantityInput.value,
    dateFrom: dateFromInput.value,
    dateTo: dateToInput.value,
    description: descriptionInput.value,
    instructions: instructionsInput.value,
    capacities: Object.fromEntries(capacityMap)
  };
  localStorage.setItem(draftKey, JSON.stringify(draft));
  showSuccess("Draft saved in this browser. You can continue editing it.");
}

function loadDraft() {
  const saved = localStorage.getItem(draftKey);
  if (!saved) return;
  try {
    const draft = JSON.parse(saved);
    titleInput.value = draft.title || "";
    cropInput.value = draft.cropType || "";
    varietyInput.value = draft.cropVariety || "";
    quantityInput.value = draft.requiredQuantity || "";
    dateFromInput.value = draft.dateFrom || "";
    dateToInput.value = draft.dateTo || "";
    descriptionInput.value = draft.description || "";
    instructionsInput.value = draft.instructions || "";
    capacityMap.clear();
    Object.entries(draft.capacities || {}).forEach(([key, value]) => capacityMap.set(key, value));
    renderCapacityRows();
  } catch (_error) {
    localStorage.removeItem(draftKey);
  }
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

[titleInput, cropInput, varietyInput, quantityInput, dateFromInput, dateToInput, descriptionInput, instructionsInput].forEach((input) => {
  input.addEventListener("input", updatePreview);
  input.addEventListener("change", () => {
    if (input === dateFromInput || input === dateToInput) renderCapacityRows();
    updatePreview();
  });
});

quantityInput.addEventListener("input", updateCalculations);

document.querySelector("[data-preview-schedule]").addEventListener("click", () => {
  const basicValid = validateBasic();
  updatePreview();
  document.querySelector("[data-preview-status]").textContent = basicValid ? "Preview Ready" : "Needs Information";
  document.querySelector("[data-preview-status]").className = basicValid ? "schedule-status previewed" : "schedule-status draft";
  showSuccess(basicValid ? "Schedule preview updated." : "Complete the highlighted required fields.");
});

document.querySelector("[data-save-draft]").addEventListener("click", () => {
  if (!validateBasic()) {
    showSuccess("Complete the highlighted basic fields before saving the draft.");
    return;
  }
  saveDraft();
});

const publishModal = document.querySelector("[data-publish-modal]");
const publishBackdrop = document.querySelector("[data-publish-backdrop]");

document.querySelector("[data-publish-schedule]").addEventListener("click", () => {
  if (!validateBasic() || !validateCapacity()) {
    showSuccess("The schedule cannot be published until all required fields and daily capacities are valid.");
    return;
  }
  const start = fmtDate(parseISO(dateFromInput.value));
  const end = fmtDate(parseISO(dateToInput.value));
  document.querySelector("[data-publish-summary]").innerHTML = `<div class="schedule-publish-detail"><div><span>Schedule Title</span><strong>${titleInput.value.trim()}</strong></div><div><span>Crop</span><strong>${cropInput.value}${varietyInput.value.trim() ? ` · ${varietyInput.value.trim()}` : ""}</strong></div><div><span>Date Range</span><strong>${start} – ${end}</strong></div><div><span>Required / Configured</span><strong>${requiredQuantity().toLocaleString("en-IN")} Q / ${configuredTotal().toLocaleString("en-IN")} Q</strong></div></div>`;
  openModal(publishModal, publishBackdrop);
});

document.querySelectorAll("[data-close-publish]").forEach((button) => button.addEventListener("click", () => closeModal(publishModal, publishBackdrop)));
publishBackdrop.addEventListener("click", () => closeModal(publishModal, publishBackdrop));

document.querySelector("[data-confirm-publish]").addEventListener("click", () => {
  closeModal(publishModal, publishBackdrop);
  document.querySelector("[data-preview-status]").textContent = "Published";
  document.querySelector("[data-preview-status]").className = "schedule-status published";
  localStorage.removeItem(draftKey);
  showSuccess("Schedule published in the frontend preview state.");
});

const resetModal = document.querySelector("[data-reset-modal]");
const resetBackdrop = document.querySelector("[data-reset-backdrop]");
document.querySelector("[data-reset-form]").addEventListener("click", () => openModal(resetModal, resetBackdrop));
document.querySelectorAll("[data-close-reset]").forEach((button) => button.addEventListener("click", () => closeModal(resetModal, resetBackdrop)));
resetBackdrop.addEventListener("click", () => closeModal(resetModal, resetBackdrop));
document.querySelector("[data-confirm-reset]").addEventListener("click", () => {
  closeModal(resetModal, resetBackdrop);
  form.reset();
  capacityMap.clear();
  localStorage.removeItem(draftKey);
  clearErrors();
  renderCapacityRows();
  document.querySelector("[data-preview-status]").textContent = "Draft";
  document.querySelector("[data-preview-status]").className = "schedule-status draft";
  showSuccess("The schedule form has been reset.");
});

document.querySelector("[data-cancel-schedule]").addEventListener("click", () => { window.location.href = "/procurement-center/dashboard"; });

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  closeModal(publishModal, publishBackdrop);
  closeModal(resetModal, resetBackdrop);
});

loadDraft();
renderCapacityRows();
updatePreview();
