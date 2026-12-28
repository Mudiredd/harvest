(() => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const requests = [
    { id:"RS-1001", farmer:"Ramesh Kumar", farmerId:"FL-001", phone:"9876543210", village:"Meerpet", bookingId:"BK-2401", tokenId:"HL-TKN-2026-0001", crop:"Paddy", variety:"Sona Masuri", quantity:30, currentDate:"2026-12-20", requestedDate:"2026-12-22", currentSchedule:"SCH-PAD-DEC", requestedSchedule:"SCH-PAD-DEC", oldCapacity:30, oldApproved:24, oldRemaining:6, newCapacity:25, newApproved:18, newRemaining:7, reason:"My vehicle has a tyre repair and I cannot reach the centre on the originally scheduled date.", submitted:"2026-12-17T09:20:00", status:"pending" },
    { id:"RS-1002", farmer:"Priya Sharma", farmerId:"FL-014", phone:"9876543211", village:"Shamshabad", bookingId:"BK-2402", tokenId:"HL-TKN-2026-0002", crop:"Wheat", variety:"HD-2967", quantity:18, currentDate:"2026-12-21", requestedDate:"2026-12-23", currentSchedule:"SCH-WHT-DEC", requestedSchedule:"SCH-WHT-DEC", oldCapacity:25, oldApproved:20, oldRemaining:5, newCapacity:28, newApproved:21, newRemaining:7, reason:"The crop drying process will finish two days later than planned.", submitted:"2026-12-17T11:05:00", status:"pending" },
    { id:"RS-1003", farmer:"Arun Patel", farmerId:"FL-008", phone:"9876543212", village:"Hayathnagar", bookingId:"BK-2403", tokenId:"HL-TKN-2026-0003", crop:"Maize", variety:"Hybrid 900M", quantity:20, currentDate:"2026-12-20", requestedDate:"2026-12-21", currentSchedule:"SCH-MAI-DEC", requestedSchedule:"SCH-MAI-DEC", oldCapacity:40, oldApproved:35, oldRemaining:5, newCapacity:35, newApproved:27, newRemaining:8, reason:"Weather delay prevented harvesting on the scheduled morning.", submitted:"2026-12-16T14:35:00", status:"approved", rejectionReason:"" },
    { id:"RS-1004", farmer:"Meena Devi", farmerId:"FL-021", phone:"9876543213", village:"Rajendranagar", bookingId:"BK-2404", tokenId:"HL-TKN-2026-0004", crop:"Cotton", variety:"Bunny", quantity:22, currentDate:"2026-12-22", requestedDate:"2026-12-23", currentSchedule:"SCH-COT-DEC", requestedSchedule:"SCH-COT-DEC", oldCapacity:30, oldApproved:26, oldRemaining:4, newCapacity:25, newApproved:24, newRemaining:1, reason:"I need one extra day to sort and pack the cotton bags.", submitted:"2026-12-16T16:10:00", status:"rejected", rejectionReason:"Requested date has insufficient remaining approved capacity." },
    { id:"RS-1005", farmer:"Lakshmi Nair", farmerId:"FL-019", phone:"9876543215", village:"Balapur", bookingId:"BK-2406", tokenId:"HL-TKN-2026-0005", crop:"Turmeric", variety:"Pragati", quantity:16, currentDate:"2026-12-21", requestedDate:"2026-12-22", currentSchedule:"SCH-TUR-DEC", requestedSchedule:"SCH-TUR-DEC", oldCapacity:25, oldApproved:21, oldRemaining:4, newCapacity:28, newApproved:20, newRemaining:8, reason:"Procurement transport was confirmed only for the requested date.", submitted:"2026-12-15T10:40:00", status:"approved", rejectionReason:"" },
    { id:"RS-1006", farmer:"Suresh Rao", farmerId:"FL-032", phone:"9876543214", village:"Moinabad", bookingId:"BK-2405", tokenId:"HL-TKN-2026-0006", crop:"Chilli", variety:"Teja", quantity:14, currentDate:"2026-12-23", requestedDate:"2026-12-24", currentSchedule:"SCH-CHI-DEC", requestedSchedule:"SCH-CHI-DEC", oldCapacity:20, oldApproved:18, oldRemaining:2, newCapacity:22, newApproved:19, newRemaining:3, reason:"Family emergency requires me to delay the produce delivery.", submitted:"2026-12-15T13:25:00", status:"pending" },
    { id:"RS-1007", farmer:"Ravi Kumar", farmerId:"FL-016", phone:"9876543220", village:"Moinabad", bookingId:"BK-2411", tokenId:"HL-TKN-2026-0007", crop:"Chilli", variety:"Teja", quantity:19, currentDate:"2026-12-22", requestedDate:"2026-12-23", currentSchedule:"SCH-CHI-DEC", requestedSchedule:"SCH-CHI-DEC", oldCapacity:20, oldApproved:19, oldRemaining:1, newCapacity:20, newApproved:17, newRemaining:3, reason:"The harvesting team is available only on the later date.", submitted:"2026-12-14T15:15:00", status:"rejected", rejectionReason:"There is no sufficient remaining capacity for the requested schedule date." },
    { id:"RS-1008", farmer:"Sita Devi", farmerId:"FL-029", phone:"9876543221", village:"Balapur", bookingId:"BK-2412", tokenId:"HL-TKN-2026-0008", crop:"Turmeric", variety:"Pragati", quantity:21, currentDate:"2026-12-23", requestedDate:"2026-12-24", currentSchedule:"SCH-TUR-DEC", requestedSchedule:"SCH-TUR-DEC", oldCapacity:25, oldApproved:22, oldRemaining:3, newCapacity:26, newApproved:20, newRemaining:6, reason:"Produce drying has been delayed due to rainfall.", submitted:"2026-12-13T12:30:00", status:"approved", rejectionReason:"" }
  ];

  const stateKey = `harvestlink-admin-rescheduling-preview-v1:${document.body.dataset.adminScope || "unknown"}`;
  let visibleRequests = [];
  let currentPage = 1;
  let pageSize = 6;
  let activeRequestId = null;

  try {
    const saved = JSON.parse(localStorage.getItem(stateKey) || "null");
    if (saved && Array.isArray(saved.requests)) {
      const savedById = new Map(saved.requests.map((item) => [item.id, item]));
      requests.forEach((item) => Object.assign(item, savedById.get(item.id) || {}));
    }
  } catch (_error) {
    localStorage.removeItem(stateKey);
  }

  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
  const dateLabel = (value) => new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric" }).format(new Date(`${value}T00:00:00`));
  const timestampLabel = (value) => new Intl.DateTimeFormat("en-IN", { day:"2-digit", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" }).format(new Date(value));
  const quantityLabel = (value) => `${Number(value || 0).toLocaleString("en-IN")} Q`;

  function persist() {
    localStorage.setItem(stateKey, JSON.stringify({ requests }));
  }

  function toast(message, error = false) {
    const element = $("[data-rescheduling-toast]");
    element.textContent = message;
    element.classList.toggle("error", error);
    element.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { element.hidden = true; }, 4200);
  }

  function findRequest(id) {
    return requests.find((item) => item.id === id);
  }

  function openLayer(layer, backdrop) {
    backdrop.hidden = false;
    layer.classList.add("open");
    layer.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeLayer(layer, backdrop) {
    layer.classList.remove("open");
    layer.setAttribute("aria-hidden", "true");
    backdrop.hidden = true;
    document.body.style.overflow = "";
  }

  function updateSummary() {
    $("[data-total-requests]").textContent = requests.length;
    $("[data-pending-requests]").textContent = requests.filter((item) => item.status === "pending").length;
    $("[data-approved-requests]").textContent = requests.filter((item) => item.status === "approved").length;
    $("[data-rejected-requests]").textContent = requests.filter((item) => item.status === "rejected").length;
  }

  function statusMarkup(status) {
    return `<span class="rescheduling-status ${status}">${status[0].toUpperCase()}${status.slice(1)}</span>`;
  }

  function actionsMarkup(item) {
    const decisionActions = item.status === "pending" ? `<button type="button" class="rescheduling-action approve" data-approve-request="${item.id}">Approve</button><button type="button" class="rescheduling-action reject" data-reject-request="${item.id}">Reject</button>` : "";
    return `<div class="rescheduling-row-actions"><button type="button" class="rescheduling-action view" data-view-request="${item.id}">View Details</button>${decisionActions}</div>`;
  }

  function applyFilters() {
    const query = $("#rescheduling-search").value.trim().toLowerCase();
    const status = $("#rescheduling-status").value;
    const crop = $("#rescheduling-crop").value;
    const date = $("#rescheduling-date").value;
    const sort = $("#rescheduling-sort").value;

    visibleRequests = requests.filter((item) => {
      const matchesQuery = !query || [item.id, item.farmer, item.farmerId, item.bookingId, item.tokenId].some((value) => String(value).toLowerCase().includes(query));
      return matchesQuery && (status === "all" || item.status === status) && (crop === "all" || item.crop === crop) && (!date || item.requestedDate === date);
    }).sort((a, b) => sort === "oldest" ? new Date(a.submitted) - new Date(b.submitted) : new Date(b.submitted) - new Date(a.submitted));

    currentPage = Math.min(currentPage, Math.max(1, Math.ceil(visibleRequests.length / pageSize)));
    renderRequests();
  }

  function renderRequests() {
    const totalPages = Math.max(1, Math.ceil(visibleRequests.length / pageSize));
    const start = (currentPage - 1) * pageSize;
    const pageRequests = visibleRequests.slice(start, start + pageSize);

    $("[data-rescheduling-table]").innerHTML = pageRequests.map((item) => `<tr><td><span class="rescheduling-request-id">${escapeHTML(item.id)}</span></td><td><span class="rescheduling-farmer-name">${escapeHTML(item.farmer)}</span><span class="rescheduling-farmer-id">${escapeHTML(item.farmerId)}</span></td><td><span class="rescheduling-booking-id">${escapeHTML(item.bookingId)}</span><span class="rescheduling-farmer-id">${escapeHTML(item.tokenId)}</span></td><td>${escapeHTML(item.crop)} · ${escapeHTML(item.variety)}</td><td>${dateLabel(item.currentDate)}</td><td>${dateLabel(item.requestedDate)}</td><td>${quantityLabel(item.quantity)}</td><td>${statusMarkup(item.status)}</td><td>${timestampLabel(item.submitted)}</td><td>${actionsMarkup(item)}</td></tr>`).join("");

    $("[data-rescheduling-mobile]").innerHTML = pageRequests.map((item) => `<article class="rescheduling-card"><div class="rescheduling-card-head"><div><strong>${escapeHTML(item.id)} · ${escapeHTML(item.farmer)}</strong><span class="rescheduling-farmer-id">${escapeHTML(item.farmerId)} · ${escapeHTML(item.bookingId)}</span></div>${statusMarkup(item.status)}</div><dl><div><dt>Crop</dt><dd>${escapeHTML(item.crop)} · ${escapeHTML(item.variety)}</dd></div><div><dt>Quantity</dt><dd>${quantityLabel(item.quantity)}</dd></div><div><dt>Current date</dt><dd>${dateLabel(item.currentDate)}</dd></div><div><dt>Requested date</dt><dd>${dateLabel(item.requestedDate)}</dd></div><div><dt>Token</dt><dd>${escapeHTML(item.tokenId)}</dd></div><div><dt>Submitted</dt><dd>${timestampLabel(item.submitted)}</dd></div></dl><div class="rescheduling-card-actions"><button type="button" class="rescheduling-action view" data-view-request="${item.id}">View Details</button>${item.status === "pending" ? `<button type="button" class="rescheduling-action approve" data-approve-request="${item.id}">Approve</button><button type="button" class="rescheduling-action reject" data-reject-request="${item.id}">Reject</button>` : ""}</div></article>`).join("");

    $("[data-rescheduling-empty]").hidden = visibleRequests.length > 0;
    $(".rescheduling-table-wrap").style.display = visibleRequests.length ? "" : "none";
    $("[data-rescheduling-summary]").textContent = visibleRequests.length ? `Showing ${start + 1}–${Math.min(start + pageSize, visibleRequests.length)} of ${visibleRequests.length} requests` : "Showing 0 requests";
    $("[data-rescheduling-page]").textContent = `Page ${currentPage} of ${totalPages}`;
    $("[data-rescheduling-prev]").disabled = currentPage <= 1;
    $("[data-rescheduling-next]").disabled = currentPage >= totalPages;
  }

  function showDetails(item) {
    $("[data-details-content]").innerHTML = `<div class="rescheduling-detail-profile"><span class="rescheduling-detail-avatar">${escapeHTML(item.farmer.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase())}</span><div><h3>${escapeHTML(item.farmer)}</h3>${statusMarkup(item.status)}</div></div><section class="rescheduling-detail-section"><h3>Farmer Information</h3><div class="rescheduling-detail-grid"><div><span>Farmer Name</span><strong>${escapeHTML(item.farmer)}</strong></div><div><span>Farmer ID</span><strong>${escapeHTML(item.farmerId)}</strong></div><div><span>Mobile Number</span><strong>${escapeHTML(item.phone)}</strong></div><div><span>Village</span><strong>${escapeHTML(item.village)}</strong></div></div></section><section class="rescheduling-detail-section"><h3>Booking Information</h3><div class="rescheduling-detail-grid"><div><span>Request ID</span><strong>${escapeHTML(item.id)}</strong></div><div><span>Booking ID</span><strong>${escapeHTML(item.bookingId)}</strong></div><div><span>Token ID</span><strong>${escapeHTML(item.tokenId)}</strong></div><div><span>Submitted Date</span><strong>${timestampLabel(item.submitted)}</strong></div></div></section><section class="rescheduling-detail-section"><h3>Crop and Quantity</h3><div class="rescheduling-detail-grid"><div><span>Crop</span><strong>${escapeHTML(item.crop)}</strong></div><div><span>Variety</span><strong>${escapeHTML(item.variety)}</strong></div><div><span>Requested Quantity</span><strong>${quantityLabel(item.quantity)}</strong></div><div><span>Request Status</span><strong>${item.status[0].toUpperCase()}${item.status.slice(1)}</strong></div></div></section><section class="rescheduling-detail-section"><h3>Schedule Change</h3><div class="rescheduling-detail-grid"><div><span>Current Schedule</span><strong>${escapeHTML(item.currentSchedule)}</strong></div><div><span>Current Procurement Date</span><strong>${dateLabel(item.currentDate)}</strong></div><div><span>Requested Schedule</span><strong>${escapeHTML(item.requestedSchedule)}</strong></div><div><span>Requested Procurement Date</span><strong>${dateLabel(item.requestedDate)}</strong></div></div><p class="rescheduling-reason-note"><strong>Farmer's reason:</strong> ${escapeHTML(item.reason)}</p>${item.status === "rejected" ? `<p class="rescheduling-reason-note"><strong>Rejection reason:</strong> ${escapeHTML(item.rejectionReason || "Not provided")}</p>` : ""}</section>`;
    openLayer($("[data-details-drawer]"), $("[data-details-backdrop]"));
  }

  function showApproval(item) {
    activeRequestId = item.id;
    $("[data-approval-content]").innerHTML = `<p>Approval changes the farmer's procurement date from the current schedule to the requested schedule. Available capacity must be validated before approval.</p><div class="rescheduling-date-comparison"><div><span>Current Procurement Date</span><strong>${dateLabel(item.currentDate)}</strong></div><span class="rescheduling-date-arrow" aria-hidden="true">→</span><div><span>Requested Procurement Date</span><strong>${dateLabel(item.requestedDate)}</strong></div></div><section class="rescheduling-capacity-grid"><div><span>Current Schedule Remaining</span><strong>${quantityLabel(item.oldRemaining)} of ${quantityLabel(item.oldCapacity)} daily capacity</strong></div><div><span>Requested Schedule Remaining</span><strong>${quantityLabel(item.newRemaining)} of ${quantityLabel(item.newCapacity)} daily capacity</strong></div><div><span>Requested Quantity</span><strong>${quantityLabel(item.quantity)}</strong></div><div><span>Booking / Token</span><strong>${escapeHTML(item.bookingId)} · ${escapeHTML(item.tokenId)}</strong></div></section><p class="rescheduling-capacity-warning">Preview only: approving this request does not release old capacity or reserve new capacity in SQLite. Confirm only after the UI decision has been reviewed against live capacity in the final implementation.</p>`;
    openLayer($("[data-approval-modal]"), $("[data-approval-backdrop]"));
  }

  function showRejection(item) {
    activeRequestId = item.id;
    $("[data-rejection-summary]").textContent = `Reject ${item.id} for ${item.farmer} (${item.bookingId})?`;
    $("#rejection-reason").value = "";
    $("[data-rejection-error]").textContent = "";
    openLayer($("[data-rejection-modal]"), $("[data-rejection-backdrop]"));
  }

  const detailsDrawer = $("[data-details-drawer]");
  const detailsBackdrop = $("[data-details-backdrop]");
  const approvalModal = $("[data-approval-modal]");
  const approvalBackdrop = $("[data-approval-backdrop]");
  const rejectionModal = $("[data-rejection-modal]");
  const rejectionBackdrop = $("[data-rejection-backdrop]");

  $("[data-close-details]").addEventListener("click", () => closeLayer(detailsDrawer, detailsBackdrop));
  detailsBackdrop.addEventListener("click", () => closeLayer(detailsDrawer, detailsBackdrop));
  $$('[data-close-approval]').forEach((button) => button.addEventListener("click", () => closeLayer(approvalModal, approvalBackdrop)));
  approvalBackdrop.addEventListener("click", () => closeLayer(approvalModal, approvalBackdrop));
  $$('[data-close-rejection]').forEach((button) => button.addEventListener("click", () => closeLayer(rejectionModal, rejectionBackdrop)));
  rejectionBackdrop.addEventListener("click", () => closeLayer(rejectionModal, rejectionBackdrop));

  $("[data-confirm-approval]").addEventListener("click", () => {
    const item = findRequest(activeRequestId);
    if (!item || item.status !== "pending") return;
    item.status = "approved";
    persist();
    closeLayer(approvalModal, approvalBackdrop);
    updateSummary();
    applyFilters();
    toast(`${item.id} approved in browser preview. No database changes were made.`);
  });

  $("[data-confirm-rejection]").addEventListener("click", () => {
    const item = findRequest(activeRequestId);
    const reason = $("#rejection-reason").value.trim();
    if (!item || item.status !== "pending") return;
    if (!reason) {
      $("[data-rejection-error]").textContent = "Enter a rejection reason to continue.";
      $("#rejection-reason").focus();
      return;
    }
    item.status = "rejected";
    item.rejectionReason = reason;
    persist();
    closeLayer(rejectionModal, rejectionBackdrop);
    updateSummary();
    applyFilters();
    toast(`${item.id} rejected in browser preview. No database changes were made.`);
  });

  document.addEventListener("click", (event) => {
    const view = event.target.closest("[data-view-request]");
    const approve = event.target.closest("[data-approve-request]");
    const reject = event.target.closest("[data-reject-request]");
    if (view) showDetails(findRequest(view.dataset.viewRequest));
    if (approve) showApproval(findRequest(approve.dataset.approveRequest));
    if (reject) showRejection(findRequest(reject.dataset.rejectRequest));
  });

  $("#rescheduling-search").addEventListener("input", () => { currentPage = 1; applyFilters(); });
  $("#rescheduling-status").addEventListener("change", () => { currentPage = 1; applyFilters(); });
  $("#rescheduling-crop").addEventListener("change", () => { currentPage = 1; applyFilters(); });
  $("#rescheduling-date").addEventListener("change", () => { currentPage = 1; applyFilters(); });
  $("#rescheduling-sort").addEventListener("change", () => { currentPage = 1; applyFilters(); });

  $("[data-reset-rescheduling]").addEventListener("click", () => {
    $("#rescheduling-search").value = "";
    $("#rescheduling-status").value = "all";
    $("#rescheduling-crop").value = "all";
    $("#rescheduling-date").value = "";
    $("#rescheduling-sort").value = "latest";
    currentPage = 1;
    applyFilters();
  });

  $("[data-rescheduling-prev]").addEventListener("click", () => { if (currentPage > 1) { currentPage--; renderRequests(); } });
  $("[data-rescheduling-next]").addEventListener("click", () => { if (currentPage < Math.ceil(visibleRequests.length / pageSize)) { currentPage++; renderRequests(); } });
  $("#rescheduling-page-size").addEventListener("change", (event) => { pageSize = Number(event.target.value); currentPage = 1; renderRequests(); });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closeLayer(detailsDrawer, detailsBackdrop);
    closeLayer(approvalModal, approvalBackdrop);
    closeLayer(rejectionModal, rejectionBackdrop);
  });

  const cropSelect = $("#rescheduling-crop");
  [...new Set(requests.map((item) => item.crop))].sort().forEach((crop) => {
    const option = document.createElement("option");
    option.value = crop;
    option.textContent = crop;
    cropSelect.appendChild(option);
  });

  updateSummary();
  applyFilters();
})();
