(() => {
  const stateKey = "harvestlink-admin-procurement-preview-v1";
  const notificationKey = "harvestlink-admin-farmer-notifications-preview-v1";
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const dateLabel = (value) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "long", year: "numeric" }).format(new Date(`${value}T00:00:00`));
  const qty = (value) => `${Number(value || 0).toLocaleString("en-IN")} Q`;

  function loadState() {
    try {
      const state = JSON.parse(localStorage.getItem(stateKey) || "null");
      return { tokens: Array.isArray(state?.tokens) ? state.tokens : [], notifications: Array.isArray(state?.notifications) ? state.notifications : [] };
    } catch (_error) {
      return { tokens: [], notifications: [] };
    }
  }
  const state = loadState();
  const tokens = state.tokens;
  let visibleTokens = [...tokens];
  let currentPage = 1;
  let pageSize = 10;
  let activeTokenId = null;

  function saveState() {
    try {
      const saved = JSON.parse(localStorage.getItem(stateKey) || "{}");
      localStorage.setItem(stateKey, JSON.stringify({ ...saved, tokens, notifications: state.notifications }));
    } catch (_error) {
      localStorage.setItem(stateKey, JSON.stringify({ tokens, notifications: state.notifications }));
    }
    localStorage.setItem(notificationKey, JSON.stringify(state.notifications));
  }
  function statusLabel(status) { return status === "upcoming" ? "Upcoming" : status === "used" ? "Used" : "Cancelled"; }
  function notificationLabel(status) { return status === "created" ? "Notification Created" : status === "pending" ? "Notification Pending" : "Notification Failed"; }

  const search = $("#token-search");
  const cropFilter = $("#token-crop-filter");
  const dateFilter = $("#token-date-filter");
  const statusFilter = $("#token-status-filter");
  const tableBody = $("[data-token-table]");
  const mobileList = $("[data-token-mobile-list]");
  const emptyState = $("[data-token-empty]");

  function rowActions(token) {
    return `<div class="token-row-actions"><button type="button" class="token-action view" data-view-token="${escapeHTML(token.tokenId)}">View</button><button type="button" class="token-action" data-print-token-id="${escapeHTML(token.tokenId)}">Print</button><button type="button" class="token-action" data-download-token-id="${escapeHTML(token.tokenId)}">Download</button>${token.status === "upcoming" ? `<button type="button" class="token-action" data-mark-token-used="${escapeHTML(token.tokenId)}">Mark Used</button><button type="button" class="token-action cancel" data-cancel-token="${escapeHTML(token.tokenId)}">Cancel</button>` : ""}</div>`;
  }
  function renderCounts() {
    $("[data-total-tokens]").textContent = tokens.length;
    $("[data-upcoming-tokens]").textContent = tokens.filter((token) => token.status === "upcoming").length;
    $("[data-used-tokens]").textContent = tokens.filter((token) => token.status === "used").length;
    $("[data-cancelled-tokens]").textContent = tokens.filter((token) => token.status === "cancelled").length;
  }
  function renderTokens() {
    const totalPages = Math.max(1, Math.ceil(visibleTokens.length / pageSize));
    currentPage = Math.min(currentPage, totalPages);
    const start = (currentPage - 1) * pageSize;
    const pageTokens = visibleTokens.slice(start, start + pageSize);
    tableBody.innerHTML = pageTokens.map((token) => `<tr>
      <td><span class="token-id-text">${escapeHTML(token.tokenId)}</span></td><td><span class="token-farmer-name">${escapeHTML(token.farmerName)}</span></td><td>${escapeHTML(token.farmerId)}</td><td>${escapeHTML(token.bookingId)}</td><td>${escapeHTML(token.crop)}</td><td>${qty(token.approvedQuantity)}</td><td>${dateLabel(token.procurementDate)}</td><td><span class="token-status ${token.status}">${statusLabel(token.status)}</span></td><td><span class="token-notification-status ${escapeHTML(token.notificationStatus)}">${notificationLabel(token.notificationStatus)}</span></td><td>${rowActions(token)}</td>
    </tr>`).join("");
    mobileList.innerHTML = pageTokens.map((token) => `<article class="token-mobile-card"><div class="token-mobile-card-head"><strong>${escapeHTML(token.tokenId)}</strong><span class="token-status ${token.status}">${statusLabel(token.status)}</span></div><dl><div><dt>Farmer</dt><dd>${escapeHTML(token.farmerName)}</dd></div><div><dt>Farmer ID</dt><dd>${escapeHTML(token.farmerId)}</dd></div><div><dt>Booking ID</dt><dd>${escapeHTML(token.bookingId)}</dd></div><div><dt>Crop</dt><dd>${escapeHTML(token.crop)}${token.variety ? ` · ${escapeHTML(token.variety)}` : ""}</dd></div><div><dt>Approved Quantity</dt><dd>${qty(token.approvedQuantity)}</dd></div><div><dt>Procurement Date</dt><dd>${dateLabel(token.procurementDate)}</dd></div><div><dt>Notification</dt><dd><span class="token-notification-status ${escapeHTML(token.notificationStatus)}">${notificationLabel(token.notificationStatus)}</span></dd></div></dl><div class="token-mobile-actions"><button class="token-action view" type="button" data-view-token="${escapeHTML(token.tokenId)}">View</button><button class="token-action" type="button" data-print-token-id="${escapeHTML(token.tokenId)}">Print</button><button class="token-action" type="button" data-download-token-id="${escapeHTML(token.tokenId)}">Download</button>${token.status === "upcoming" ? `<button class="token-action" type="button" data-mark-token-used="${escapeHTML(token.tokenId)}">Mark Used</button><button class="token-action cancel" type="button" data-cancel-token="${escapeHTML(token.tokenId)}">Cancel</button>` : ""}</div></article>`).join("");
    const none = visibleTokens.length === 0;
    emptyState.hidden = !none;
    $(".token-table-wrap").style.display = none ? "none" : "";
    $("[data-token-pagination-summary]").textContent = none ? "Showing 0 tokens" : `Showing ${start + 1}–${Math.min(start + pageSize, visibleTokens.length)} of ${visibleTokens.length} tokens`;
    $("[data-token-prev]").disabled = currentPage <= 1;
    $("[data-token-next]").disabled = currentPage >= totalPages;
    $("[data-token-page-numbers]").innerHTML = Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => `<button type="button" class="token-page-number ${page === currentPage ? "active" : ""}" data-token-page="${page}" ${page === currentPage ? 'aria-current="page"' : ""}>${page}</button>`).join("");
    renderCounts();
  }
  function applyFilters() {
    const query = search.value.trim().toLowerCase();
    visibleTokens = tokens.filter((token) => {
      const matchesQuery = !query || [token.tokenId, token.farmerName, token.farmerId, token.bookingId].some((value) => String(value).toLowerCase().includes(query));
      return matchesQuery && (cropFilter.value === "all" || token.crop === cropFilter.value) && (!dateFilter.value || token.procurementDate === dateFilter.value) && (statusFilter.value === "all" || token.status === statusFilter.value);
    });
    visibleTokens.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
    currentPage = 1;
    renderTokens();
  }
  search.addEventListener("input", applyFilters);
  [cropFilter, dateFilter, statusFilter].forEach((input) => input.addEventListener("change", applyFilters));
  $("[data-reset-token-filters]").addEventListener("click", () => { search.value = ""; cropFilter.value = "all"; dateFilter.value = ""; statusFilter.value = "all"; applyFilters(); });
  $("#token-page-size").addEventListener("change", (event) => { pageSize = Number(event.target.value); currentPage = 1; renderTokens(); });
  $("[data-token-prev]").addEventListener("click", () => { if (currentPage > 1) { currentPage--; renderTokens(); } });
  $("[data-token-next]").addEventListener("click", () => { if (currentPage < Math.ceil(visibleTokens.length / pageSize)) { currentPage++; renderTokens(); } });
  $("[data-token-page-numbers]").addEventListener("click", (event) => { const button = event.target.closest("[data-token-page]"); if (button) { currentPage = Number(button.dataset.tokenPage); renderTokens(); } });

  const previewModal = $("[data-token-preview-modal]");
  const previewBackdrop = $("[data-token-preview-backdrop]");
  const cancelModal = $("[data-cancel-token-modal]");
  const cancelBackdrop = $("[data-cancel-token-backdrop]");
  const usedModal = $("[data-used-token-modal]");
  const usedBackdrop = $("[data-used-token-backdrop]");
  function openLayer(layer, backdrop) { backdrop.hidden = false; layer.classList.add("open"); layer.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; }
  function closeLayer(layer, backdrop) { layer.classList.remove("open"); layer.setAttribute("aria-hidden", "true"); backdrop.hidden = true; document.body.style.overflow = ""; }
  function findToken(id) { return tokens.find((token) => token.tokenId === id); }
  function showToast(message, error = false) { const toast = $("[data-token-toast]"); toast.textContent = message; toast.classList.toggle("error", error); toast.hidden = false; clearTimeout(showToast.timeout); showToast.timeout = setTimeout(() => { toast.hidden = true; }, 4200); }

  function openPreview(token) {
    if (!token) return;
    activeTokenId = token.tokenId;
    $("[data-preview-token-id]").textContent = token.tokenId;
    $("[data-preview-centre]").textContent = token.centreName || "Greenfield Procurement Centre";
    $("[data-preview-address]").textContent = token.centreAddress || "Address not available";
    $("[data-preview-token-status]").textContent = statusLabel(token.status);
    $("[data-token-preview-facts]").innerHTML = `<div class="digital-token-fact"><span>Farmer Name</span><strong>${escapeHTML(token.farmerName)}</strong></div><div class="digital-token-fact"><span>Farmer ID</span><strong>${escapeHTML(token.farmerId)}</strong></div><div class="digital-token-fact"><span>Booking ID</span><strong>${escapeHTML(token.bookingId)}</strong></div><div class="digital-token-fact"><span>Crop</span><strong>${escapeHTML(token.crop)}${token.variety ? ` · ${escapeHTML(token.variety)}` : ""}</strong></div><div class="digital-token-fact"><span>Approved Quantity</span><strong>${qty(token.approvedQuantity)}</strong></div><div class="digital-token-fact"><span>Procurement Date</span><strong>${dateLabel(token.procurementDate)}</strong></div>`;
    const qrContainer = $("[data-token-qr]");
    qrContainer.replaceChildren();
    if (typeof window.QRCode !== "undefined") {
      const safePayload = JSON.stringify({ tokenId: token.tokenId, bookingId: token.bookingId });
      new window.QRCode(qrContainer, { text: safePayload, width: 120, height: 120, colorDark: "#49384F", colorLight: "#FFFFFF", correctLevel: window.QRCode.CorrectLevel.M });
    } else {
      qrContainer.textContent = "QR library unavailable";
      qrContainer.classList.add("qr-unavailable");
    }
    openLayer(previewModal, previewBackdrop);
    $("[data-close-token-preview]").focus();
  }
  function closePreview() { closeLayer(previewModal, previewBackdrop); }
  $$('[data-close-token-preview]').forEach((button) => button.addEventListener("click", closePreview));
  previewBackdrop.addEventListener("click", closePreview);

  function printToken(token) {
    if (!token) return;
    if (activeTokenId !== token.tokenId) openPreview(token);
    document.body.classList.add("token-print-mode");
    const cleanup = () => document.body.classList.remove("token-print-mode");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
    setTimeout(cleanup, 1200);
  }
  function downloadToken(token) {
    if (!token) return;
    if (activeTokenId !== token.tokenId) openPreview(token);
    if (typeof window.QRCode === "undefined") { showToast("QR generator is unavailable. Token download was not created.", true); return; }
    const qrCanvas = $("[data-token-qr] canvas");
    if (!qrCanvas) { showToast("QR image is still preparing. Try Download again shortly.", true); return; }
    const canvas = document.createElement("canvas");
    canvas.width = 1000; canvas.height = 650;
    const context = canvas.getContext("2d");
    context.fillStyle = "#FFFFFF"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#627418"; context.fillRect(0, 0, canvas.width, 16);
    context.fillStyle = "#49384F"; context.font = "bold 34px Arial"; context.fillText("HarvestLink Procurement Token", 48, 72);
    context.font = "bold 28px Arial"; context.fillText(token.tokenId, 48, 130);
    context.font = "22px Arial";
    const lines = [
      `Farmer: ${token.farmerName}`,
      `Farmer ID: ${token.farmerId}`,
      `Booking ID: ${token.bookingId}`,
      `Crop: ${token.crop}${token.variety ? ` — ${token.variety}` : ""}`,
      `Approved Quantity: ${qty(token.approvedQuantity)}`,
      `Procurement Date: ${dateLabel(token.procurementDate)}`,
      `Centre: ${token.centreName}`,
      token.centreAddress
    ];
    lines.forEach((line, index) => context.fillText(line, 48, 195 + index * 43));
    context.drawImage(qrCanvas, 730, 165, 200, 200);
    context.fillStyle = "#627418"; context.font = "bold 20px Arial"; context.fillText(`Status: ${statusLabel(token.status)}`, 48, 590);
    canvas.toBlob((blob) => {
      if (!blob) { showToast("Could not prepare the token download.", true); return; }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `${token.tokenId}.png`; anchor.click();
      URL.revokeObjectURL(url);
      showToast("Token preview downloaded as a PNG.");
    }, "image/png");
  }

  function openCancellation(token) {
    if (!token || token.status !== "upcoming") return;
    activeTokenId = token.tokenId;
    $("[data-cancel-token-summary]").textContent = `${token.tokenId} · ${token.farmerName} · ${qty(token.approvedQuantity)} · ${dateLabel(token.procurementDate)}`;
    $("#token-cancel-reason").value = "";
    $("[data-cancel-token-error]").textContent = "";
    openLayer(cancelModal, cancelBackdrop);
    $("#token-cancel-reason").focus();
  }
  function openMarkUsed(token) {
    if (!token || token.status !== "upcoming") return;
    activeTokenId = token.tokenId;
    $("[data-used-token-summary]").textContent = `${token.tokenId} · ${token.farmerName} · ${qty(token.approvedQuantity)} · ${dateLabel(token.procurementDate)}`;
    openLayer(usedModal, usedBackdrop);
  }
  $$('[data-close-used-token]').forEach((button) => button.addEventListener("click", () => closeLayer(usedModal, usedBackdrop)));
  usedBackdrop.addEventListener("click", () => closeLayer(usedModal, usedBackdrop));
  $("[data-confirm-used-token]").addEventListener("click", () => {
    const token = findToken(activeTokenId);
    if (!token || token.status !== "upcoming") return;
    token.status = "used";
    saveState();
    closeLayer(usedModal, usedBackdrop);
    applyFilters();
    showToast(`${token.tokenId} marked as used. Actual received quantity remains separate.`);
  });
  $$('[data-close-cancel-token]').forEach((button) => button.addEventListener("click", () => closeLayer(cancelModal, cancelBackdrop)));
  cancelBackdrop.addEventListener("click", () => closeLayer(cancelModal, cancelBackdrop));
  $("[data-confirm-cancel-token]").addEventListener("click", () => {
    const token = findToken(activeTokenId);
    const reason = $("#token-cancel-reason").value.trim();
    if (!token || token.status !== "upcoming") { $("[data-cancel-token-error]").textContent = "This token is no longer available for cancellation."; return; }
    if (!reason) { $("[data-cancel-token-error]").textContent = "Enter a cancellation reason."; return; }
    token.status = "cancelled";
    token.cancellationReason = reason;
    saveState();
    closeLayer(cancelModal, cancelBackdrop);
    applyFilters();
    showToast(`${token.tokenId} cancelled. The notification remains recorded; no external message was sent.`);
  });

  document.addEventListener("click", (event) => {
    const view = event.target.closest("[data-view-token]");
    const print = event.target.closest("[data-print-token-id]");
    const download = event.target.closest("[data-download-token-id]");
    const cancel = event.target.closest("[data-cancel-token]");
    const markUsed = event.target.closest("[data-mark-token-used]");
    if (view) openPreview(findToken(view.dataset.viewToken));
    if (print) printToken(findToken(print.dataset.printTokenId));
    if (download) downloadToken(findToken(download.dataset.downloadTokenId));
    if (cancel) openCancellation(findToken(cancel.dataset.cancelToken));
    if (markUsed) openMarkUsed(findToken(markUsed.dataset.markTokenUsed));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { closePreview(); closeLayer(cancelModal, cancelBackdrop); closeLayer(usedModal, usedBackdrop); }
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== stateKey) return;
    const updated = loadState();
    tokens.splice(0, tokens.length, ...updated.tokens);
    state.notifications = updated.notifications;
    applyFilters();
  });

  applyFilters();
})();
