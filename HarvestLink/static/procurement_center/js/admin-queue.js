(() => {
  const stateKey = "harvestlink-admin-procurement-preview-v1";
  const localToday = new Date();
  const todayISO = `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, "0")}-${String(localToday.getDate()).padStart(2, "0")}`;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const quantity = (value) => `${Number(value || 0).toLocaleString("en-IN")} Q`;
  const dateLabel = (value) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`));
  const timeLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(value)) : "—";
  const initials = (name) => String(name || "").split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const centreName = "Greenfield Procurement Centre";
  let activeVerificationToken = null;
  let pendingAction = null;
  let cameraStream = null;
  let scanFrame = null;
  let scanning = false;

  function loadState() {
    try { return JSON.parse(localStorage.getItem(stateKey) || "{}"); }
    catch (_error) { return {}; }
  }
  const state = loadState();
  state.bookings = Array.isArray(state.bookings) ? state.bookings : [];
  state.tokens = Array.isArray(state.tokens) ? state.tokens : [];
  state.queues = Array.isArray(state.queues) ? state.queues : [];
  state.queueSettings = state.queueSettings || {};
  function saveState() {
    const saved = loadState();
    localStorage.setItem(stateKey, JSON.stringify({ ...saved, ...state }));
  }
  function statusLabel(status) { return ({ waiting: "Waiting", "in-progress": "In Progress", completed: "Completed", missed: "Missed", cancelled: "Cancelled" })[status] || status; }
  function toast(message, error = false) {
    const element = $("[data-queue-toast]");
    element.textContent = message;
    element.classList.toggle("error", error);
    element.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { element.hidden = true; }, 4200);
  }
  function openDialog(dialog, backdrop) { backdrop.hidden = false; dialog.classList.add("open"); dialog.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; }
  function closeDialog(dialog, backdrop) { dialog.classList.remove("open"); dialog.setAttribute("aria-hidden", "true"); backdrop.hidden = true; document.body.style.overflow = ""; }
  const queueDetailsDrawer = $("[data-queue-details]");
  const queueDetailsBackdrop = $("[data-details-backdrop]");
  $("[data-close-details]").addEventListener("click", () => closeDialog(queueDetailsDrawer, queueDetailsBackdrop));
  queueDetailsBackdrop.addEventListener("click", () => closeDialog(queueDetailsDrawer, queueDetailsBackdrop));

  function initialiseQueueSettings() {
    const input = $("#average-duration");
    const saved = Number(state.queueSettings.averageMinutes);
    input.value = saved > 0 ? saved : 15;
    state.queueSettings.averageMinutes = Number(input.value);
    input.addEventListener("change", () => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 1 || value > 240) {
        input.value = String(state.queueSettings.averageMinutes);
        toast("Enter an average processing duration between 1 and 240 minutes.", true);
        return;
      }
      state.queueSettings.averageMinutes = value;
      saveState();
      renderQueue();
    });
  }

  function getTokens() { return state.tokens; }
  function findBooking(token) { return state.bookings.find((booking) => booking.id === token.bookingId); }
  function tokenQueueEntry(token) { return state.queues.find((entry) => entry.tokenId === token.tokenId && entry.queueDate === token.procurementDate && entry.status !== "cancelled"); }
  function selectedDate() { return $("#queue-date").value; }
  function dateQueue() { return state.queues.filter((entry) => entry.queueDate === selectedDate()); }
  function eligibleWaiting() { return dateQueue().filter((entry) => entry.status === "waiting").sort((a, b) => a.position - b.position); }
  function allocatePositions(queueDate) {
    const active = state.queues.find((entry) => entry.queueDate === queueDate && entry.status === "in-progress");
    const waiting = state.queues.filter((entry) => entry.queueDate === queueDate && entry.status === "waiting").sort((a, b) => a.position - b.position || a.arrivalTimestamp.localeCompare(b.arrivalTimestamp));
    if (active) active.position = 1;
    waiting.forEach((entry, index) => { entry.position = index + 1 + (active ? 1 : 0); });
  }
  function estimatedWait(entry) {
    if (entry.status === "in-progress") return 0;
    const waiting = eligibleWaiting();
    const orderIndex = waiting.findIndex((candidate) => candidate.id === entry.id);
    const activeCount = dateQueue().some((candidate) => candidate.status === "in-progress") ? 1 : 0;
    return Math.max(0, orderIndex + activeCount) * Number(state.queueSettings.averageMinutes || 15);
  }
  function syncPositions() {
    allocatePositions(selectedDate());
  }

  function verifyToken() {
    const tokenQuery = $("#verify-token-id").value.trim().toLowerCase();
    const farmerQuery = $("#verify-farmer-id").value.trim().toLowerCase();
    const bookingQuery = $("#verify-booking-id").value.trim().toLowerCase();
    const candidates = getTokens().filter((token) => (tokenQuery && token.tokenId.toLowerCase() === tokenQuery) || (farmerQuery && token.farmerId.toLowerCase() === farmerQuery) || (bookingQuery && token.bookingId.toLowerCase() === bookingQuery));
    const token = candidates.find((candidate) => candidate.procurementDate === selectedDate() && !tokenQueueEntry(candidate)) || candidates[0];
    activeVerificationToken = null;
    const result = $("[data-verification-result]");
    if (!token) {
      showVerification("Token not found.", "invalid");
      return;
    }
    const booking = findBooking(token);
    if (!booking || booking.status !== "approved" || Number(booking.approved) <= 0) {
      showVerification("This token is not linked to an approved booking.", "invalid");
      return;
    }
    if (token.centreName !== centreName) {
      showVerification("This token belongs to a different procurement centre.", "invalid");
      return;
    }
    if (token.status === "cancelled") {
      showVerification("This token has been cancelled.", "invalid");
      return;
    }
    if (token.status === "used") {
      showVerification("This token has already been used.", "invalid");
      return;
    }
    if (token.farmerId !== booking.farmerId || token.bookingId !== booking.id) {
      showVerification("Token assignment does not match the approved farmer booking.", "invalid");
      return;
    }
    if (token.procurementDate !== selectedDate()) {
      showVerification("This token is not valid for the selected procurement date.", "invalid");
      return;
    }
    if (tokenQueueEntry(token)) {
      showVerification("This farmer has already been added to today's queue.", "warning");
      return;
    }
    activeVerificationToken = token;
    result.className = "queue-verification-result";
    result.innerHTML = `<p class="queue-result-message">Token verified successfully. Farmer can be added to the queue.</p><dl class="queue-result-details"><div><dt>Token ID</dt><dd>${escapeHTML(token.tokenId)}</dd></div><div><dt>Farmer</dt><dd>${escapeHTML(token.farmerName)}</dd></div><div><dt>Farmer ID</dt><dd>${escapeHTML(token.farmerId)}</dd></div><div><dt>Booking ID</dt><dd>${escapeHTML(token.bookingId)}</dd></div><div><dt>Crop</dt><dd>${escapeHTML(token.crop)}</dd></div><div><dt>Approved Quantity</dt><dd>${quantity(token.approvedQuantity)}</dd></div><div><dt>Procurement Date</dt><dd>${dateLabel(token.procurementDate)}</dd></div><div><dt>Procurement Centre</dt><dd>${escapeHTML(token.centreName)}</dd></div><div><dt>Token Status</dt><dd>${statusLabel(token.status)}</dd></div></dl><button class="queue-primary-button" type="button" data-add-verified-token>Add to Queue</button>`;
    result.hidden = false;
  }
  function showVerification(message, type) {
    const result = $("[data-verification-result]");
    result.className = `queue-verification-result ${type}`;
    result.innerHTML = `<p class="queue-result-message">${escapeHTML(message)}</p>`;
    result.hidden = false;
  }

  function addVerifiedToken(token) {
    if (!token || tokenQueueEntry(token) || token.status !== "upcoming" || token.procurementDate !== selectedDate()) {
      showVerification("Token is not eligible for this queue date or has already been checked in.", "invalid");
      activeVerificationToken = null;
      return;
    }
    const booking = findBooking(token);
    if (!booking || booking.status !== "approved" || booking.farmerId !== token.farmerId) {
      showVerification("Token is not linked to the correct approved booking.", "invalid");
      return;
    }
    const currentEntries = dateQueue().filter((entry) => ["waiting", "in-progress"].includes(entry.status));
    const maxPosition = currentEntries.reduce((max, entry) => Math.max(max, entry.position || 0), 0);
    const queueEntry = {
      id: `Q-${token.bookingId}-${Date.now().toString(36).toUpperCase()}`,
      tokenId: token.tokenId,
      queueDate: selectedDate(),
      farmerId: token.farmerId,
      farmerName: token.farmerName,
      bookingId: token.bookingId,
      crop: token.crop,
      approvedQuantity: Number(token.approvedQuantity),
      procurementDate: token.procurementDate,
      centreName: token.centreName,
      position: maxPosition + 1,
      arrivalTimestamp: new Date().toISOString(),
      status: "waiting",
      completedAt: "",
      missedAt: "",
      cancelledAt: ""
    };
    state.queues.push(queueEntry);
    allocatePositions(selectedDate());
    saveState();
    $("[data-verification-result]").hidden = true;
    activeVerificationToken = null;
    clearVerificationInputs();
    renderQueue();
    toast(`${queueEntry.farmerName} verified and added at queue position ${queueEntry.position}.`);
  }

  function filteredActiveEntries() {
    const crop = $("#queue-crop-filter").value;
    const query = $("[data-queue-search]").value.trim().toLowerCase();
    return dateQueue().filter((entry) => ["waiting", "in-progress"].includes(entry.status) && (crop === "all" || entry.crop === crop) && (!query || [entry.farmerName, entry.farmerId, entry.bookingId, entry.tokenId, entry.crop].some((value) => String(value).toLowerCase().includes(query)))).sort((a, b) => (a.status === "in-progress" ? -1 : b.status === "in-progress" ? 1 : a.position - b.position));
  }
  function renderCounts() {
    const entries = dateQueue();
    $("[data-queue-total]").textContent = entries.filter((entry) => entry.status !== "cancelled").length;
    $("[data-queue-waiting]").textContent = entries.filter((entry) => entry.status === "waiting").length;
    $("[data-queue-progress]").textContent = entries.filter((entry) => entry.status === "in-progress").length;
    $("[data-queue-completed]").textContent = entries.filter((entry) => entry.status === "completed").length;
  }

  function actionsFor(entry) {
    const view = `<button type="button" class="queue-row-action" data-view-queue="${escapeHTML(entry.id)}">View Details</button>`;
    if (entry.status === "waiting") return `<div class="queue-row-actions"><button type="button" class="queue-row-action primary" data-call-queue="${escapeHTML(entry.id)}">Call Farmer</button>${view}<button type="button" class="queue-row-action" data-move-up="${escapeHTML(entry.id)}" aria-label="Move up">↑</button><button type="button" class="queue-row-action" data-move-down="${escapeHTML(entry.id)}" aria-label="Move down">↓</button><button type="button" class="queue-row-action danger" data-mark-missed="${escapeHTML(entry.id)}">Missed</button></div>`;
    if (entry.status === "in-progress") return `<div class="queue-row-actions"><button type="button" class="queue-row-action primary" data-complete-queue="${escapeHTML(entry.id)}">Mark Completed</button>${view}</div>`;
    return view;
  }

  function renderActivePanel() {
    const active = dateQueue().find((entry) => entry.status === "in-progress");
    const panel = $("[data-active-panel]");
    if (!active) { panel.hidden = true; return; }
    panel.hidden = false;
    $("[data-active-initials]").textContent = initials(active.farmerName);
    $("[data-active-farmer]").textContent = active.farmerName;
    $("[data-active-token]").textContent = active.tokenId;
    $("[data-active-position]").textContent = `Queue #${active.position}`;
    $("[data-active-crop]").textContent = active.crop;
    $("[data-active-quantity]").textContent = quantity(active.approvedQuantity);
    $("[data-active-arrival]").textContent = timeLabel(active.arrivalTimestamp);
  }

  function renderQueue() {
    syncPositions();
    const activeEntries = filteredActiveEntries();
    const allActive = dateQueue().filter((entry) => ["waiting", "in-progress"].includes(entry.status));
    const tableRows = activeEntries.map((entry) => `<tr data-queue-entry="${escapeHTML(entry.id)}"><td><span class="queue-position-badge">${entry.position}</span></td><td><span class="queue-token-id">${escapeHTML(entry.tokenId)}</span></td><td>${escapeHTML(entry.farmerName)}</td><td>${escapeHTML(entry.farmerId)}</td><td>${escapeHTML(entry.crop)}</td><td>${quantity(entry.approvedQuantity)}</td><td>${timeLabel(entry.arrivalTimestamp)}</td><td>${entry.status === "in-progress" ? "Now serving" : `~ ${estimatedWait(entry)} min`}</td><td><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></td><td>${actionsFor(entry)}<div class="queue-position-adjust"><label for="position-${escapeHTML(entry.id)}">Position</label><input id="position-${escapeHTML(entry.id)}" type="number" min="1" max="${Math.max(1, allActive.length)}" value="${entry.position}" data-position-input="${escapeHTML(entry.id)}"><button type="button" data-set-position="${escapeHTML(entry.id)}">Set</button></div></td></tr>`).join("");
    $("[data-queue-table]").innerHTML = tableRows;
    $("[data-queue-mobile-list]").innerHTML = activeEntries.map((entry) => `<article class="queue-farmer-card" data-queue-entry="${escapeHTML(entry.id)}"><div class="queue-farmer-card-head"><div><span class="queue-card-position"><b>${entry.position}</b> Queue position</span><strong>${escapeHTML(entry.farmerName)}</strong><span class="queue-card-token">${escapeHTML(entry.tokenId)} · ${escapeHTML(entry.farmerId)}</span></div><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></div><dl><div><dt>Crop</dt><dd>${escapeHTML(entry.crop)}</dd></div><div><dt>Approved Quantity</dt><dd>${quantity(entry.approvedQuantity)}</dd></div><div><dt>Arrival Time</dt><dd>${timeLabel(entry.arrivalTimestamp)}</dd></div><div><dt>Estimated Wait</dt><dd>${entry.status === "in-progress" ? "Now serving" : `~ ${estimatedWait(entry)} min`}</dd></div></dl><div class="queue-mobile-actions">${actionsFor(entry)}</div>${entry.status === "waiting" ? `<div class="queue-mobile-position"><label for="mobile-position-${escapeHTML(entry.id)}">Set position</label><input id="mobile-position-${escapeHTML(entry.id)}" type="number" min="1" max="${Math.max(1, allActive.length)}" value="${entry.position}" data-position-input="${escapeHTML(entry.id)}"><button type="button" data-set-position="${escapeHTML(entry.id)}">Apply</button></div>` : ""}</article>`).join("");
    const hasEntries = activeEntries.length > 0;
    $("[data-queue-empty]").hidden = hasEntries;
    $(".queue-table-wrap").style.display = hasEntries ? "" : "none";
    $("[data-call-next]").disabled = !!dateQueue().find((entry) => entry.status === "in-progress") || eligibleWaiting().length === 0;
    renderCounts();
    renderActivePanel();
    renderHistory();
  }

  function renderHistory() {
    const status = $("[data-history-status]").value;
    const crop = $("[data-history-crop]").value;
    const entries = dateQueue().filter((entry) => ["completed", "missed", "cancelled"].includes(entry.status) && (status === "all" || entry.status === status) && (crop === "all" || entry.crop === crop)).sort((a, b) => (b.completedAt || b.missedAt || b.cancelledAt || "").localeCompare(a.completedAt || a.missedAt || a.cancelledAt || ""));
    const rows = entries.map((entry) => `<tr><td>${escapeHTML(entry.tokenId)}</td><td>${escapeHTML(entry.farmerName)}<small>${escapeHTML(entry.farmerId)}</small></td><td>${escapeHTML(entry.crop)}</td><td>${quantity(entry.approvedQuantity)}</td><td>${timeLabel(entry.arrivalTimestamp)}</td><td><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></td><td>${timeLabel(entry.completedAt || "")}</td><td>${entry.status === "missed" ? `<button type="button" class="queue-row-action" data-return-waiting="${escapeHTML(entry.id)}">Return to Waiting</button>` : "—"}</td></tr>`).join("");
    $("[data-queue-history]").innerHTML = rows;
    $("[data-queue-history-mobile]").innerHTML = entries.map((entry) => `<article class="queue-history-card"><div class="queue-history-card-head"><strong>${escapeHTML(entry.tokenId)} · ${escapeHTML(entry.farmerName)}</strong><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></div><dl><div><dt>Crop / approved</dt><dd>${escapeHTML(entry.crop)} · ${quantity(entry.approvedQuantity)}</dd></div><div><dt>Arrival / completed</dt><dd>${timeLabel(entry.arrivalTimestamp)} · ${timeLabel(entry.completedAt || "")}</dd></div></dl>${entry.status === "missed" ? `<button type="button" class="queue-row-action" data-return-waiting="${escapeHTML(entry.id)}">Return to Waiting</button>` : ""}</article>`).join("");
    $("[data-history-empty]").hidden = entries.length > 0;
    $(".queue-history-table-wrap").style.display = entries.length ? "" : "none";
  }

  function clearVerificationInputs() { $("#verify-token-id").value = ""; $("#verify-farmer-id").value = ""; $("#verify-booking-id").value = ""; }
  $("[data-verify-form]").addEventListener("submit", (event) => { event.preventDefault(); verifyToken(); });
  $("[data-clear-verification]").addEventListener("click", () => { clearVerificationInputs(); $("[data-verification-result]").hidden = true; activeVerificationToken = null; });
  $("#queue-date").value = todayISO;
  $("#queue-date").addEventListener("change", () => { $("[data-verification-result]").hidden = true; activeVerificationToken = null; renderQueue(); });
  $("#queue-crop-filter").addEventListener("change", renderQueue);
  $("[data-queue-search]").addEventListener("input", renderQueue);
  $("[data-history-status]").addEventListener("change", renderHistory);
  $("[data-history-crop]").addEventListener("change", renderHistory);

  function reorderQueue(entry, targetPosition) {
    if (entry.status !== "waiting") { toast("Only waiting farmers can be repositioned.", true); return; }
    const entries = dateQueue().filter((item) => item.status === "waiting").sort((a, b) => a.position - b.position);
    const from = entries.findIndex((item) => item.id === entry.id);
    const activeOffset = dateQueue().some((item) => item.status === "in-progress") ? 1 : 0;
    const to = Math.max(0, Math.min(entries.length - 1, Number(targetPosition) - activeOffset - 1));
    if (from < 0 || !Number.isFinite(to)) return;
    entries.splice(to, 0, entries.splice(from, 1)[0]);
    entries.forEach((item, index) => { item.position = index + 1 + activeOffset; });
    saveState();
    renderQueue();
    toast(`Queue order updated. ${entry.farmerName} is now at position ${entry.position}.`);
  }

  function executeAction(action) {
    const entry = state.queues.find((item) => item.id === action.entryId);
    if (!entry) return;
    if (action.type === "call") {
      if (dateQueue().some((item) => item.status === "in-progress")) { toast("A farmer is already in progress. Complete that procurement before calling another.", true); return; }
      if (entry.status !== "waiting") return;
      entry.status = "in-progress";
      allocatePositions(selectedDate());
      saveState(); renderQueue(); toast(`${entry.farmerName} has been called to the procurement desk.`); return;
    }
    if (action.type === "complete") {
      if (entry.status !== "in-progress") return;
      entry.status = "completed"; entry.completedAt = new Date().toISOString();
      const token = state.tokens.find((item) => item.tokenId === entry.tokenId);
      if (token) token.status = "used";
      allocatePositions(selectedDate());
      saveState(); renderQueue(); toast(`${entry.farmerName} marked completed. Their token is now Used.`); return;
    }
    if (action.type === "missed") {
      if (entry.status !== "waiting") return;
      entry.status = "missed"; entry.missedAt = new Date().toISOString();
      allocatePositions(selectedDate());
      saveState(); renderQueue(); toast(`${entry.farmerName} marked Missed. Token remains unused.`); return;
    }
    if (action.type === "return") {
      if (entry.status !== "missed") return;
      entry.status = "waiting"; entry.missedAt = "";
      entry.position = dateQueue().filter((item) => item.status === "waiting" && item.id !== entry.id).reduce((max, item) => Math.max(max, item.position || 0), 0) + 1;
      allocatePositions(selectedDate());
      saveState(); renderQueue(); toast(`${entry.farmerName} returned to Waiting at the end of the queue.`); return;
    }
    if (action.type === "move") {
      const waiting = eligibleWaiting();
      const index = waiting.findIndex((item) => item.id === entry.id);
      if (index < 0) return;
      const target = action.direction === "up" ? entry.position - 1 : entry.position + 1;
      const activeOffset = dateQueue().some((item) => item.status === "in-progress") ? 1 : 0;
      if (target <= activeOffset || target > waiting.length + activeOffset) return;
      reorderQueue(entry, target); return;
    }
    if (action.type === "position") {
      reorderQueue(entry, action.position);
    }
  }

  function showQueueDetails(entryId) {
    const entry = state.queues.find((item) => item.id === entryId);
    const token = state.tokens.find((item) => item.tokenId === entry?.tokenId);
    const booking = token ? findBooking(token) : null;
    if (!entry || !token) return;
    $("[data-queue-details-content]").innerHTML = `<section class="queue-detail-section"><h3>Farmer Information</h3><div class="queue-detail-grid"><div><span>Farmer Name</span><strong>${escapeHTML(entry.farmerName)}</strong></div><div><span>Farmer ID</span><strong>${escapeHTML(entry.farmerId)}</strong></div><div><span>Booking ID</span><strong>${escapeHTML(entry.bookingId)}</strong></div><div><span>Queue Entry ID</span><strong>${escapeHTML(entry.id)}</strong></div></div></section><section class="queue-detail-section"><h3>Verified Token</h3><div class="queue-detail-grid"><div><span>Token ID</span><strong>${escapeHTML(entry.tokenId)}</strong></div><div><span>Crop</span><strong>${escapeHTML(entry.crop)}</strong></div><div><span>Approved Quantity</span><strong>${quantity(entry.approvedQuantity)}</strong></div><div><span>Procurement Date</span><strong>${dateLabel(entry.queueDate)}</strong></div><div><span>Token Status</span><strong>${escapeHTML(token.status)}</strong></div><div><span>Queue Status</span><strong>${statusLabel(entry.status)}</strong></div></div></section><section class="queue-detail-section"><h3>Arrival and Estimate</h3><div class="queue-detail-grid"><div><span>Arrival Time</span><strong>${timeLabel(entry.arrivalTimestamp)}</strong></div><div><span>Queue Position</span><strong>${entry.position}</strong></div><div><span>Farmers Ahead</span><strong>${entry.status === "waiting" ? Math.max(0, eligibleWaiting().findIndex((item) => item.id === entry.id)) : 0}</strong></div><div><span>Approximate Wait</span><strong>${entry.status === "in-progress" ? "Now serving" : `~ ${estimatedWait(entry)} min`}</strong></div><div><span>Actual Received Quantity</span><strong>${quantity(booking?.actualReceived || 0)}</strong></div></div><p class="queue-setting-note">Approved quantity and actual received quantity are separate. Actual procurement is not updated from this queue screen.</p></section>`;
    openDialog($("[data-queue-details]"), $("[data-details-backdrop]"));
  }

  const confirmDialog = $("[data-queue-confirm]");
  const confirmBackdrop = $("[data-confirm-backdrop]");
  function askConfirmation(title, message, action, confirmText = "Confirm", danger = false) {
    pendingAction = action;
    $("#queue-confirm-heading").textContent = title;
    $("[data-confirm-message]").innerHTML = `<p>${escapeHTML(message)}</p><p>Queue details and token assignment will remain linked in the preview state.</p>`;
    const button = $("[data-confirm-action]");
    button.textContent = confirmText;
    button.className = danger ? "queue-danger-button" : "queue-primary-button";
    openDialog(confirmDialog, confirmBackdrop);
  }
  $$('[data-close-confirm]').forEach((button) => button.addEventListener("click", () => closeDialog(confirmDialog, confirmBackdrop)));
  confirmBackdrop.addEventListener("click", () => closeDialog(confirmDialog, confirmBackdrop));
  $("[data-confirm-action]").addEventListener("click", () => { const action = pendingAction; pendingAction = null; closeDialog(confirmDialog, confirmBackdrop); if (action) executeAction(action); });

  document.addEventListener("click", (event) => {
    const target = event.target;
    const call = target.closest("[data-call-queue]");
    const complete = target.closest("[data-complete-queue]");
    const missed = target.closest("[data-mark-missed]");
    const returned = target.closest("[data-return-waiting]");
    const up = target.closest("[data-move-up]");
    const down = target.closest("[data-move-down]");
    const setPosition = target.closest("[data-set-position]");
    const view = target.closest("[data-view-queue]");
    const addToQueue = target.closest("[data-add-verified-token]");
    if (call) executeAction({ type: "call", entryId: call.dataset.callQueue });
    if (complete) askConfirmation("Mark Procurement Completed?", "Confirm that this farmer's procurement service is complete.", { type: "complete", entryId: complete.dataset.completeQueue }, "Mark Completed");
    if (missed) askConfirmation("Mark Farmer as Missed?", "This removes the farmer from the active waiting order. Their token will not be marked Used.", { type: "missed", entryId: missed.dataset.markMissed }, "Mark Missed", true);
    if (returned) askConfirmation("Return Farmer to Waiting?", "This farmer will be placed at the end of the current waiting queue.", { type: "return", entryId: returned.dataset.returnWaiting }, "Return to Waiting");
    if (up) executeAction({ type: "move", entryId: up.dataset.moveUp, direction: "up" });
    if (down) executeAction({ type: "move", entryId: down.dataset.moveDown, direction: "down" });
    if (setPosition) {
      const input = document.querySelector(`[data-position-input="${CSS.escape(setPosition.dataset.setPosition)}"]`);
      executeAction({ type: "position", entryId: setPosition.dataset.setPosition, position: Number(input?.value) });
    }
    if (view) {
      showQueueDetails(view.dataset.viewQueue);
    }
    if (addToQueue) addVerifiedToken(activeVerificationToken);
  });

  $("[data-call-next]").addEventListener("click", () => {
    if (dateQueue().some((entry) => entry.status === "in-progress")) { toast("A farmer is already in progress.", true); return; }
    const next = eligibleWaiting()[0];
    if (!next) { toast("No farmers are waiting in the queue."); return; }
    executeAction({ type: "call", entryId: next.id });
  });
  $("[data-active-complete]").addEventListener("click", () => {
    const active = dateQueue().find((entry) => entry.status === "in-progress");
    if (active) askConfirmation("Mark Procurement Completed?", `Confirm completion for ${active.farmerName}.`, { type: "complete", entryId: active.id }, "Mark Completed");
  });

  const scanner = $("[data-scanner-dialog]");
  const scannerBackdrop = $("[data-scanner-backdrop]");
  const video = $("[data-scanner-video]");
  const canvas = $("[data-scanner-canvas]");
  const scanContext = canvas.getContext("2d", { willReadFrequently: true });
  function stopScanner() {
    scanning = false;
    if (scanFrame) cancelAnimationFrame(scanFrame);
    scanFrame = null;
    if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    video.srcObject = null;
  }
  function closeScanner() { stopScanner(); closeDialog(scanner, scannerBackdrop); }
  function scanFrameLoop() {
    if (!scanning) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      scanContext.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = scanContext.getImageData(0, 0, canvas.width, canvas.height);
      const code = window.jsQR ? window.jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: "attemptBoth" }) : null;
      if (code?.data) {
        try {
          const parsed = JSON.parse(code.data);
          $("#verify-token-id").value = parsed.tokenId || code.data;
        } catch (_error) { $("#verify-token-id").value = code.data; }
        closeScanner();
        verifyToken();
        toast("QR token scanned. Review the token verification result.");
        return;
      }
    }
    scanFrame = requestAnimationFrame(scanFrameLoop);
  }
  $("[data-open-scanner]").addEventListener("click", () => {
    $("[data-scanner-message]").textContent = "Allow camera access to scan a token QR code. You can also enter a Token ID manually.";
    openDialog(scanner, scannerBackdrop);
  });
  $$('[data-close-scanner]').forEach((button) => button.addEventListener("click", closeScanner));
  scannerBackdrop.addEventListener("click", closeScanner);
  $("[data-start-scanner]").addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia) { $("[data-scanner-message]").textContent = "Camera scanning is unavailable in this browser. Enter the Token ID manually instead."; return; }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      video.srcObject = cameraStream;
      video.hidden = false;
      await video.play();
      if (!window.jsQR) { $("[data-scanner-message]").textContent = "QR scanning library did not load. Use manual Token ID entry."; stopScanner(); return; }
      $("[data-scanner-message]").textContent = "Camera is active. Point it at the token QR code.";
      scanning = true;
      scanFrameLoop();
    } catch (error) {
      const denied = error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError";
      $("[data-scanner-message]").textContent = denied ? "Camera permission was denied. Allow camera access or enter the Token ID manually." : "Camera could not start on this device. Enter the Token ID manually.";
      stopScanner();
    }
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== stateKey) return;
    const updated = loadState();
    state.tokens = Array.isArray(updated.tokens) ? updated.tokens : [];
    state.bookings = Array.isArray(updated.bookings) ? updated.bookings : [];
    state.queues = Array.isArray(updated.queues) ? updated.queues : [];
    state.queueSettings = updated.queueSettings || state.queueSettings;
    renderQueue();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeScanner();
      closeDialog(confirmDialog, confirmBackdrop);
      closeDialog(queueDetailsDrawer, queueDetailsBackdrop);
    }
  });

  initialiseQueueSettings();
  renderQueue();
})();
