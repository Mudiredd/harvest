(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content || "";
  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const quantity = (value) => `${Number(value || 0).toLocaleString("en-IN")} Q`;
  const dateLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`)) : "—";
  const timeLabel = (value) => value ? new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(value)) : "—";
  const initials = (name) => String(name || "").split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const localToday = new Date();
  const todayISO = $("#queue-date")?.dataset.appToday || `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, "0")}-${String(localToday.getDate()).padStart(2, "0")}`;
  let entries = [];
  let averageMinutes = 15;
  let activeVerificationToken = null;
  let pendingAction = null;
  let cameraStream = null;
  let scanFrame = null;
  let scanning = false;
   let cameraStartInFlight = false;
  let scanHandled = false;
  let verificationInFlight = false;

  function statusLabel(status) { return ({ waiting: "Waiting", "in-progress": "In Progress", completed: "Completed", missed: "Missed", cancelled: "Cancelled" })[status] || status; }
  function toast(message, error = false) {
    const element = $("[data-queue-toast]");
    element.textContent = message;
    element.classList.toggle("error", error);
    element.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { element.hidden = true; }, 4200);
  }
  async function api(url, options = {}) {
    return window.HarvestAdminCache.requestJSON(url, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.method && options.method !== "GET" ? { "X-CSRF-Token": csrfToken } : {}),
        ...options.headers
      }
    });
  }
  function openDialog(dialog, backdrop) { backdrop.hidden = false; dialog.classList.add("open"); dialog.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; }
  function closeDialog(dialog, backdrop) { dialog.classList.remove("open"); dialog.setAttribute("aria-hidden", "true"); backdrop.hidden = true; document.body.style.overflow = ""; }
  const verificationLoadingDialog = $("[data-verification-loading]");
  const verificationLoadingBackdrop = $("[data-verification-loading-backdrop]");
  function showVerificationLoading() {
    verificationLoadingDialog.setAttribute("aria-busy", "true");
    openDialog(verificationLoadingDialog, verificationLoadingBackdrop);
  }
  function hideVerificationLoading() {
    verificationLoadingDialog.setAttribute("aria-busy", "false");
    closeDialog(verificationLoadingDialog, verificationLoadingBackdrop);
  }
  const queueDetailsDrawer = $("[data-queue-details]");
  const queueDetailsBackdrop = $("[data-details-backdrop]");
  $("[data-close-details]").addEventListener("click", () => closeDialog(queueDetailsDrawer, queueDetailsBackdrop));
  queueDetailsBackdrop.addEventListener("click", () => closeDialog(queueDetailsDrawer, queueDetailsBackdrop));

  function selectedDate() { return $("#queue-date").value; }
  function dateEntries() { return entries.filter((entry) => entry.queueDate === selectedDate()); }
  function eligibleWaiting() { return dateEntries().filter((entry) => entry.status === "waiting").sort((a, b) => a.position - b.position); }
  function estimate(entry) { return entry.status === "in-progress" ? 0 : Number(entry.waitingMinutes ?? 0); }

  async function loadQueue() {
    if (loadQueue.inFlight) {
      return;
    }
    loadQueue.inFlight = true;
    try {
      entries = await readQueue({ blocking: entries.length === 0 });
      renderQueue();
      $("[data-call-next]").disabled = !!dateEntries().find((entry) => entry.status === "in-progress") || eligibleWaiting().length === 0;
    } catch (error) {
      if (entries.length) toast(error.message || "Queue could not be refreshed.", true);
      else window.HarvestAdminCache.reportError(error, loadQueue);
    } finally {
      loadQueue.inFlight = false;
      if (loadQueue.refreshPending) {
        loadQueue.refreshPending = false;
        window.setTimeout(loadQueue, 0);
      }
    }
  }
  window.addEventListener("harvestlink:admin-cache-invalidated", (event) => {
    if (event.detail?.keys?.some((key) => key === "queue:*" || key.startsWith("queue:"))) {
      entries = [];
      loadQueue();
    }
  });
  async function readQueue(options = {}) {
    const key = `queue:${selectedDate()}:${averageMinutes}`;
    return window.HarvestAdminCache.load(key,
      () => api(`/procurement-center/api/queue?date=${encodeURIComponent(selectedDate())}&average_minutes=${averageMinutes}`),
      { ttl: 8_000, blocking: options.blocking !== false, refresh: options.refresh === true });
  }
  window.harvestlinkRefreshQueue = refreshQueue;
  async function verifyToken() {
    if (verificationInFlight) return;
    const tokenQuery = $("#verify-token-id").value.trim();
    const farmerQuery = $("#verify-farmer-id").value.trim();
    const bookingQuery = $("#verify-booking-id").value.trim();
    const count = [tokenQuery, farmerQuery, bookingQuery].filter(Boolean).length;
    activeVerificationToken = null;
    if (count !== 1) {
      showVerification("Enter or scan exactly one token, booking, or farmer identifier.", "invalid");
      return;
    }
    if (tokenQuery && !/^HL-BKG-[0-9A-Fa-f]{10}$/.test(tokenQuery)) {
      showVerification("Token ID must match HL-BKG- followed by 10 hexadecimal characters (for example, HL-BKG-6384AADFB3).", "invalid");
      return;
    }
    verificationInFlight = true;
    const verifyButton = $("[data-verify-form] button[type='submit']");
    const scanButton = $("[data-open-scanner]");
    verifyButton.disabled = true;
    scanButton.disabled = true;
    showVerificationLoading();
    try {
      const token = await api("/procurement-center/api/queue/scan", {
        method: "POST",
        body: JSON.stringify({ token_id: tokenQuery, booking_id: bookingQuery, farmer_id: farmerQuery, queue_date: selectedDate() })
      });
      activeVerificationToken = token.entry;
      await refreshQueue();
      hideVerificationLoading();
      const entry = token.entry;
      const result = $("[data-verification-result]");
      result.className = "queue-verification-result success";
      result.innerHTML = `<p class="queue-result-message">${escapeHTML(token.message)}</p><dl class="queue-result-details"><div><dt>Token ID</dt><dd>${escapeHTML(entry.tokenId)}</dd></div><div><dt>Farmer</dt><dd>${escapeHTML(entry.farmerName)}</dd></div><div><dt>Farmer ID</dt><dd>${escapeHTML(entry.farmerId)}</dd></div><div><dt>Booking ID</dt><dd>${escapeHTML(entry.bookingId)}</dd></div><div><dt>Crop</dt><dd>${escapeHTML(entry.crop)}${entry.variety ? ` · ${escapeHTML(entry.variety)}` : ""}</dd></div><div><dt>Approved Quantity</dt><dd>${quantity(entry.approvedQuantity)}</dd></div><div><dt>Procurement Date</dt><dd>${dateLabel(entry.queueDate)}</dd></div><div><dt>Procurement Centre</dt><dd>${escapeHTML(entry.centreName)}</dd></div><div><dt>Token Status</dt><dd>Verified</dd></div><div><dt>Queue Position</dt><dd>${entry.position}</dd></div></dl>`;
      result.hidden = false;
      clearVerificationInputs();
      toast(`${entry.farmerName} checked in at queue position ${entry.position}.`);
    } catch (error) {
      hideVerificationLoading();
      showVerification(error.message, "invalid");
    } finally {
      hideVerificationLoading();
      verificationInFlight = false;
      verifyButton.disabled = false;
      scanButton.disabled = false;
    }
  }
  function showVerification(message, type) {
    const result = $("[data-verification-result]");
    result.className = `queue-verification-result ${type}`;
    result.innerHTML = `<p class="queue-result-message">${escapeHTML(message)}</p>`;
    result.hidden = false;
  }
  function filteredActiveEntries() {
    const crop = $("#queue-crop-filter").value;
    const query = $("[data-queue-search]").value.trim().toLowerCase();
    return dateEntries().filter((entry) => ["waiting", "in-progress"].includes(entry.status) && (crop === "all" || entry.crop === crop) && (!query || [entry.farmerName, entry.farmerId, entry.bookingId, entry.tokenId, entry.crop].some((value) => String(value).toLowerCase().includes(query)))).sort((a, b) => (a.status === "in-progress" ? -1 : b.status === "in-progress" ? 1 : a.position - b.position));
  }
  function renderCounts() {
    const day = dateEntries();
    $("[data-queue-total]").textContent = day.filter((entry) => entry.status !== "cancelled").length;
    $("[data-queue-waiting]").textContent = day.filter((entry) => entry.status === "waiting").length;
    $("[data-queue-progress]").textContent = day.filter((entry) => entry.status === "in-progress").length;
    $("[data-queue-completed]").textContent = day.filter((entry) => entry.status === "completed").length;
  }
  function actionsFor(entry) {
    const view = `<button type="button" class="queue-row-action" data-view-queue="${escapeHTML(entry.id)}">View Details</button>`;
    if (entry.status === "waiting") return `<div class="queue-row-actions"><button type="button" class="queue-row-action primary" data-call-queue="${escapeHTML(entry.id)}">Call Farmer</button>${view}<button type="button" class="queue-row-action" data-move-up="${escapeHTML(entry.id)}" aria-label="Move up">↑</button><button type="button" class="queue-row-action" data-move-down="${escapeHTML(entry.id)}" aria-label="Move down">↓</button><button type="button" class="queue-row-action danger" data-mark-missed="${escapeHTML(entry.id)}">Missed</button></div>`;
    if (entry.status === "in-progress") return `<div class="queue-row-actions"><button type="button" class="queue-row-action primary" data-complete-queue="${escapeHTML(entry.id)}">Mark Completed</button>${view}</div>`;
    return view;
  }
  function renderActivePanel() {
    const active = dateEntries().find((entry) => entry.status === "in-progress");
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
    const activeEntries = filteredActiveEntries();
    const allActive = dateEntries().filter((entry) => ["waiting", "in-progress"].includes(entry.status));
    $("[data-queue-table]").innerHTML = activeEntries.map((entry) => `<tr data-queue-entry="${escapeHTML(entry.id)}"><td><span class="queue-position-badge">${entry.position}</span></td><td><span class="queue-token-id">${escapeHTML(entry.tokenId)}</span></td><td>${escapeHTML(entry.farmerName)}</td><td>${escapeHTML(entry.farmerId)}</td><td>${escapeHTML(entry.crop)}</td><td>${quantity(entry.approvedQuantity)}</td><td>${timeLabel(entry.arrivalTimestamp)}</td><td>${entry.status === "in-progress" ? "Now serving" : `~ ${estimate(entry)} min`}</td><td><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></td><td>${actionsFor(entry)}<div class="queue-position-adjust"><label for="position-${escapeHTML(entry.id)}">Position</label><input id="position-${escapeHTML(entry.id)}" type="number" min="1" max="${Math.max(1, allActive.length)}" value="${entry.position}" data-position-input="${escapeHTML(entry.id)}"><button type="button" data-set-position="${escapeHTML(entry.id)}">Set</button></div></td></tr>`).join("");
    $("[data-queue-mobile-list]").innerHTML = activeEntries.map((entry) => `<article class="queue-farmer-card" data-queue-entry="${escapeHTML(entry.id)}"><div class="queue-farmer-card-head"><div><span class="queue-card-position"><b>${entry.position}</b> Queue position</span><strong>${escapeHTML(entry.farmerName)}</strong><span class="queue-card-token">${escapeHTML(entry.tokenId)} · ${escapeHTML(entry.farmerId)}</span></div><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></div><dl><div><dt>Crop</dt><dd>${escapeHTML(entry.crop)}</dd></div><div><dt>Approved Quantity</dt><dd>${quantity(entry.approvedQuantity)}</dd></div><div><dt>Arrival Time</dt><dd>${timeLabel(entry.arrivalTimestamp)}</dd></div><div><dt>Estimated Wait</dt><dd>${entry.status === "in-progress" ? "Now serving" : `~ ${estimate(entry)} min`}</dd></div></dl><div class="queue-mobile-actions">${actionsFor(entry)}</div>${entry.status === "waiting" ? `<div class="queue-mobile-position"><label for="mobile-position-${escapeHTML(entry.id)}">Set position</label><input id="mobile-position-${escapeHTML(entry.id)}" type="number" min="1" max="${Math.max(1, allActive.length)}" value="${entry.position}" data-position-input="${escapeHTML(entry.id)}"><button type="button" data-set-position="${escapeHTML(entry.id)}">Apply</button></div>` : ""}</article>`).join("");
    const hasEntries = activeEntries.length > 0;
    $("[data-queue-empty]").hidden = hasEntries;
    $(".queue-table-wrap").style.display = hasEntries ? "" : "none";
    $("[data-call-next]").disabled = !!dateEntries().find((entry) => entry.status === "in-progress") || eligibleWaiting().length === 0;
    renderCounts(); renderActivePanel(); renderHistory();
  }
  function renderHistory() {
    const status = $("[data-history-status]").value;
    const crop = $("[data-history-crop]").value;
    const history = dateEntries().filter((entry) => ["completed", "missed", "cancelled"].includes(entry.status) && (status === "all" || entry.status === status) && (crop === "all" || entry.crop === crop)).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    $("[data-queue-history]").innerHTML = history.map((entry) => `<tr><td>${escapeHTML(entry.tokenId)}</td><td>${escapeHTML(entry.farmerName)}<small>${escapeHTML(entry.farmerId)}</small></td><td>${escapeHTML(entry.crop)}</td><td>${quantity(entry.approvedQuantity)}</td><td>${timeLabel(entry.arrivalTimestamp)}</td><td><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></td><td>${timeLabel(entry.updatedAt)}</td><td>${entry.status === "missed" ? `<button type="button" class="queue-row-action" data-return-waiting="${escapeHTML(entry.id)}">Return to Waiting</button>` : "—"}</td></tr>`).join("");
    $("[data-queue-history-mobile]").innerHTML = history.map((entry) => `<article class="queue-history-card"><div class="queue-history-card-head"><strong>${escapeHTML(entry.tokenId)} · ${escapeHTML(entry.farmerName)}</strong><span class="queue-status ${entry.status}">${statusLabel(entry.status)}</span></div><dl><div><dt>Crop / approved</dt><dd>${escapeHTML(entry.crop)} · ${quantity(entry.approvedQuantity)}</dd></div><div><dt>Arrival / updated</dt><dd>${timeLabel(entry.arrivalTimestamp)} · ${timeLabel(entry.updatedAt)}</dd></div></dl>${entry.status === "missed" ? `<button type="button" class="queue-row-action" data-return-waiting="${escapeHTML(entry.id)}">Return to Waiting</button>` : ""}</article>`).join("");
    $("[data-history-empty]").hidden = history.length > 0;
    $(".queue-history-table-wrap").style.display = history.length ? "" : "none";
  }
  async function refreshQueue() {
    try {
      if (!entries.length) {
        entries = await readQueue({ blocking: true });
        renderQueue();
      }
      window.HarvestAdminCache.invalidate(`queue:${selectedDate()}:${averageMinutes}`);
      entries = await readQueue({ blocking: false, refresh: true });
      renderQueue();
      window.HarvestAdminCache.invalidate("tokens");
    }
    catch (error) {
      if (entries.length) toast(error.message, true);
      else window.HarvestAdminCache.reportError(error, () => refreshQueue());
    }
  }
  function clearVerificationInputs() { $("#verify-token-id").value = ""; $("#verify-farmer-id").value = ""; $("#verify-booking-id").value = ""; }
  $("[data-verify-form]").addEventListener("submit", async (event) => {
    event.preventDefault();
    await verifyToken();
  });
  function showVerification(message, type) {
    const result = $("[data-verification-result]");
    result.className = `queue-verification-result ${type}`;
    result.innerHTML = `<p class="queue-result-message">${escapeHTML(message)}</p>`;
    result.hidden = false;
  }
  $("[data-clear-verification]").addEventListener("click", () => { clearVerificationInputs(); $("[data-verification-result]").hidden = true; activeVerificationToken = null; });
  $("#queue-date").value = todayISO;
  $("#queue-date").addEventListener("change", () => { $("[data-verification-result]").hidden = true; activeVerificationToken = null; refreshQueue(); });
  $("#queue-crop-filter").addEventListener("change", renderQueue);
  $("[data-queue-search]").addEventListener("input", renderQueue);
  $("[data-history-status]").addEventListener("change", renderHistory);
  $("[data-history-crop]").addEventListener("change", renderHistory);
  $("#average-duration").value = String(averageMinutes);
  $("#average-duration").addEventListener("change", () => {
    const value = Number($("#average-duration").value);
    if (!Number.isInteger(value) || value < 1 || value > 240) { $("#average-duration").value = String(averageMinutes); toast("Enter an average processing duration between 1 and 240 minutes.", true); return; }
    averageMinutes = value;
    refreshQueue();
  });

  async function performAction(action, entryId, position) {
    try {
      await api(`/procurement-center/api/queue/${encodeURIComponent(entryId)}/action`, { method: "POST", body: JSON.stringify({ action, position }) });
      window.HarvestAdminCache.invalidate("tokens", `queue:${selectedDate()}:${averageMinutes}`);
      entries = entries.map((entry) => {
        if (entry.id !== String(entryId)) return entry;
        const updated = { ...entry, updatedAt: new Date().toISOString() };
        if (action === "complete") { updated.status = "completed"; updated.position = null; }
        if (action === "call") updated.status = "in-progress";
        if (action === "missed") { updated.status = "missed"; updated.position = null; }
        if (action === "return") updated.status = "waiting";
        if (action === "position") updated.position = Number(position);
        return updated;
      });
      renderQueue();
      await refreshQueue();
    } catch (error) { toast(error.message, true); }
  }
  const confirmDialog = $("[data-queue-confirm]");
  const confirmBackdrop = $("[data-confirm-backdrop]");
  function askConfirmation(title, message, action, confirmText = "Confirm", danger = false) {
    pendingAction = action;
    $("#queue-confirm-heading").textContent = title;
    $("[data-confirm-message]").innerHTML = `<p>${escapeHTML(message)}</p><p>Queue details and token assignment remain linked in Supabase.</p>`;
    const button = $("[data-confirm-action]"); button.textContent = confirmText; button.className = danger ? "queue-danger-button" : "queue-primary-button";
    openDialog(confirmDialog, confirmBackdrop);
  }
  $$('[data-close-confirm]').forEach((button) => button.addEventListener("click", () => closeDialog(confirmDialog, confirmBackdrop)));
  confirmBackdrop.addEventListener("click", () => closeDialog(confirmDialog, confirmBackdrop));
  $("[data-confirm-action]").addEventListener("click", async () => {
    const action = pendingAction; pendingAction = null; closeDialog(confirmDialog, confirmBackdrop);
    if (action) await performAction(action.type, action.entryId);
  });
  document.addEventListener("click", (event) => {
    const target = event.target;
    const call = target.closest("[data-call-queue]"); const complete = target.closest("[data-complete-queue]");
    const missed = target.closest("[data-mark-missed]"); const returned = target.closest("[data-return-waiting]");
    const up = target.closest("[data-move-up]"); const down = target.closest("[data-move-down]");
    const setPosition = target.closest("[data-set-position]"); const view = target.closest("[data-view-queue]");
    const row = target.closest("[data-queue-entry]");
    if (call) performAction("call", call.dataset.callQueue);
    if (complete) askConfirmation("Mark Procurement Completed?", "Confirm that this farmer's procurement service is complete.", { type: "complete", entryId: complete.dataset.completeQueue }, "Mark Completed");
    if (missed) askConfirmation("Mark Farmer as Missed?", "This removes the farmer from the active waiting order. Their verified token remains associated with the booking.", { type: "missed", entryId: missed.dataset.markMissed }, "Mark Missed", true);
    if (returned) performAction("return", returned.dataset.returnWaiting);
    if (up && row) performAction("position", row.dataset.queueEntry, Math.max(1, Number(row.querySelector("[data-position-input]")?.value || 1) - 1));
    if (down && row) performAction("position", row.dataset.queueEntry, Number(row.querySelector("[data-position-input]")?.value || 1) + 1);
    if (setPosition) { const input = document.querySelector(`[data-position-input="${CSS.escape(setPosition.dataset.setPosition)}"]`); performAction("position", setPosition.dataset.setPosition, Number(input?.value)); }
    if (view) showQueueDetails(view.dataset.viewQueue);
  });
  $("[data-call-next]").addEventListener("click", () => {
    const next = eligibleWaiting()[0];
    if (!next) { toast("No farmers are waiting in the queue."); return; }
    performAction("call", next.id);
  });
  $("[data-active-complete]").addEventListener("click", () => {
    const active = dateEntries().find((entry) => entry.status === "in-progress");
    if (active) askConfirmation("Mark Procurement Completed?", `Confirm completion for ${active.farmerName}.`, { type: "complete", entryId: active.id }, "Mark Completed");
  });
  function showQueueDetails(entryId) {
    const entry = entries.find((item) => item.id === entryId);
    if (!entry) return;
    $("[data-queue-details-content]").innerHTML = `<section class="queue-detail-section"><h3>Farmer Information</h3><div class="queue-detail-grid"><div><span>Farmer Name</span><strong>${escapeHTML(entry.farmerName)}</strong></div><div><span>Farmer ID</span><strong>${escapeHTML(entry.farmerId)}</strong></div><div><span>Booking ID</span><strong>${escapeHTML(entry.bookingId)}</strong></div><div><span>Queue Entry ID</span><strong>${escapeHTML(entry.id)}</strong></div></div></section><section class="queue-detail-section"><h3>Verified Token</h3><div class="queue-detail-grid"><div><span>Token ID</span><strong>${escapeHTML(entry.tokenId)}</strong></div><div><span>Crop</span><strong>${escapeHTML(entry.crop)}</strong></div><div><span>Approved Quantity</span><strong>${quantity(entry.approvedQuantity)}</strong></div><div><span>Procurement Date</span><strong>${dateLabel(entry.queueDate)}</strong></div><div><span>Token Status</span><strong>Verified</strong></div><div><span>Queue Status</span><strong>${statusLabel(entry.status)}</strong></div></div></section><section class="queue-detail-section"><h3>Arrival and Estimate</h3><div class="queue-detail-grid"><div><span>Arrival Time</span><strong>${timeLabel(entry.arrivalTimestamp)}</strong></div><div><span>Queue Position</span><strong>${entry.position}</strong></div><div><span>Approximate Wait</span><strong>${entry.status === "in-progress" ? "Now serving" : `~ ${estimate(entry)} min`}</strong></div><div><span>Actual Received Quantity</span><strong>${quantity(entry.actualReceived || 0)}</strong></div></div></section>`;
    openDialog(queueDetailsDrawer, queueDetailsBackdrop);
  }

  const scanner = $("[data-scanner-dialog]"); const scannerBackdrop = $("[data-scanner-backdrop]");
  const video = $("[data-scanner-video]"); const canvas = $("[data-scanner-canvas]");
  const scanContext = canvas.getContext("2d", { willReadFrequently: true });
  function stopScanner() { scanning = false; if (scanFrame) cancelAnimationFrame(scanFrame); scanFrame = null; if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop()); cameraStream = null; video.srcObject = null; video.hidden = true; }
  function closeScanner() { stopScanner(); closeDialog(scanner, scannerBackdrop); }
  function scanFrameLoop() {
    if (!scanning || scanHandled) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight; scanContext.drawImage(video, 0, 0, canvas.width, canvas.height);
      const pixels = scanContext.getImageData(0, 0, canvas.width, canvas.height);
      const code = window.jsQR ? window.jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: "attemptBoth" }) : null;
      if (code?.data) {
        scanHandled = true;
        let tokenId = code.data.trim();
        try {
          const parsed = JSON.parse(tokenId);
          tokenId = parsed.tokenId || tokenId;
        } catch (_error) { /* QR may encode the token as plain text. */ }
        closeScanner();
        const tokenInput = $("#verify-token-id");
        const result = $("[data-verification-result]");
        tokenInput.value = String(tokenId).trim();
        if (!/^HL-BKG-[0-9A-Fa-f]{10}$/.test(tokenInput.value)) {
          showVerification("Scanned QR is not a valid token ID. Expected HL-BKG- followed by 10 hexadecimal characters. You can enter a Token ID manually.", "invalid");
          return;
        }
        $("[data-verify-form]").requestSubmit();
        return;
      }
    }
    scanFrame = requestAnimationFrame(scanFrameLoop);
  }
  $("[data-open-scanner]").addEventListener("click", () => { if (verificationInFlight) return; scanHandled = false; $("[data-scanner-message]").textContent = "Allow camera access to scan a token QR code. You can also enter a Token ID manually."; openDialog(scanner, scannerBackdrop); });
  $$('[data-close-scanner]').forEach((button) => button.addEventListener("click", closeScanner));
  scannerBackdrop.addEventListener("click", closeScanner);
  $("[data-start-scanner]").addEventListener("click", async () => {
    if (verificationInFlight || cameraStartInFlight || cameraStream || scanning) return;
    if (!navigator.mediaDevices?.getUserMedia) { $("[data-scanner-message]").textContent = "Camera scanning is unavailable in this browser. Enter the Token ID manually instead."; return; }
    cameraStartInFlight = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (scanner.getAttribute("aria-hidden") === "true") {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStream = stream;
      video.srcObject = cameraStream; video.hidden = false; await video.play();
      if (!window.jsQR) { $("[data-scanner-message]").textContent = "QR scanner could not initialize. Reload this page or enter the Token ID manually."; stopScanner(); return; }
      $("[data-scanner-message]").textContent = "Camera is active. Point it at the token QR code."; scanning = true; scanFrameLoop();
    } catch (error) {
      const denied = error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError";
      $("[data-scanner-message]").textContent = denied ? "Camera permission was denied. Allow camera access or enter the Token ID manually." : "Camera could not start on this device. Enter the Token ID manually.";
      stopScanner();
    } finally {
      cameraStartInFlight = false;
    }
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeScanner(); closeDialog(confirmDialog, confirmBackdrop); closeDialog(queueDetailsDrawer, queueDetailsBackdrop); } });
  refreshQueue();
})();
