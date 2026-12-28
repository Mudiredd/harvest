let bookings = [];

const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content || "";

let bookingLoadPromise = null;
let bookingsLoaded = false;
const bookingCacheKey = "bookings";

async function loadBookings(options = {}) {
  if (bookingsLoaded && !options.retry && !options.refresh) return Promise.resolve(bookings);
  if (bookingLoadPromise) return bookingLoadPromise;
  const fetchBookings = async () => {
    try {
      const records = await window.HarvestAdminCache.requestJSON("/procurement-center/api/bookings");
      if (!Array.isArray(records)) throw new Error("The booking response was invalid. Please retry.");
      return records.map((row) => ({
        id: String(row.id), publicRef: row.public_ref, farmer: row.farmer, farmerId: `FL-${String(row.farmer_id).padStart(3, "0")}`,
        phone: row.phone, village: row.village, crop: row.crop_name, variety: row.crop_variety || "",
        requested: Number(row.quantity_kg) / 100, approved: row.approved_quantity_kg == null ? null : Number(row.approved_quantity_kg) / 100, scheduleId: String(row.schedule_id),
        schedule: `${row.schedule_crop} · ${row.procurement_date}`, scheduleRequired: Number(row.capacity_kg) / 100,
        scheduleFrom: row.procurement_date, scheduleTo: row.procurement_date, date: row.procurement_date,
        dateCapacity: Number(row.daily_capacity_kg ?? row.capacity_kg) / 100, scheduleApproved: Number(row.schedule_approved_kg || 0) / 100,
        dateApproved: Number(row.date_approved_kg || 0) / 100, submitted: String(row.created_at).slice(0, 10),
        notes: row.instructions || "", status: String(row.booking_request_status).toLowerCase(),
        actualReceived: Number(row.received_quantity_kg || 0) / 100, rejectionReason: row.rejection_reason || "",
        tokenNumber: row.token_number || ""
      }));
    }
    catch (error) { throw new Error(error?.message || "Could not load booking requests. Check your connection and retry."); }
  };
  const applyBookingRecords = (records) => {
    bookings = records;
    bookingsLoaded = true;
    populateSchedules();
    applyFilters();
    return bookings;
  };
  bookingLoadPromise = window.HarvestAdminCache.load(bookingCacheKey, fetchBookings, {
    refresh: options.refresh || options.retry,
    onRefresh: applyBookingRecords,
    ttl: 30_000,
  }).then(applyBookingRecords).finally(() => { bookingLoadPromise = null; });
  return bookingLoadPromise;
}

window.HarvestAdminBookingsRealtimeRefresh = async () => {
  // If a Realtime event arrives while the first load is in flight, wait for
  // that snapshot to settle before forcing a second read of committed data.
  if (bookingLoadPromise) {
    try { await bookingLoadPromise; } catch { /* The forced request below retries the snapshot. */ }
  }
  bookingsLoaded = false;
  return loadBookings({ refresh: true });
};

let filteredBookings = [...bookings];
let currentPage = 1;
let pageSize = 10;
let activeBookingId = null;

const $ = (selector) => document.querySelector(selector);
const searchInput = $("#booking-search");
const statusFilter = $("#booking-status");
const cropFilter = $("#booking-crop");
const scheduleFilter = $("#booking-schedule");
const dateFilter = $("#booking-date");
const dateMode = $("#booking-date-mode");
const sortFilter = $("#booking-sort");
const tableBody = $("[data-booking-table]");
const mobileList = $("[data-booking-mobile-list]");

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function dateLabel(value) { return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`)); }
function quantity(value) { return `${Number(value).toLocaleString("en-IN")} Q`; }
function initials(name) { return name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(); }

function approvedForSchedule(scheduleId) {
  const serverValue = bookings.find((booking) => booking.scheduleId === scheduleId)?.scheduleApproved;
  if (serverValue !== undefined) return serverValue;
  return bookings.filter((booking) => booking.scheduleId === scheduleId && booking.status === "approved").reduce((sum, booking) => sum + Number(booking.approved ?? booking.requested ?? 0), 0);
}
function approvedForDate(scheduleId, date) {
  const serverValue = bookings.find((booking) => booking.scheduleId === scheduleId && booking.date === date)?.dateApproved;
  if (serverValue !== undefined) return serverValue;
  return bookings.filter((booking) => booking.scheduleId === scheduleId && booking.date === date && booking.status === "approved").reduce((sum, booking) => sum + Number(booking.approved ?? booking.requested ?? 0), 0);
}
function scheduleRemaining(booking) { return Math.max(0, booking.scheduleRequired - approvedForSchedule(booking.scheduleId)); }
function dailyRemaining(booking) { return Math.max(0, booking.dateCapacity - approvedForDate(booking.scheduleId, booking.date)); }

function populateSchedules() {
  const schedules = [...new Map(bookings.map((booking) => [booking.scheduleId, booking.schedule])).entries()];
  scheduleFilter.querySelectorAll('option:not([value="all"])').forEach((option) => option.remove());
  schedules.forEach(([id, title]) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = title;
    scheduleFilter.appendChild(option);
  });
}

function renderCounts() {
  $("[data-count-total]").textContent = bookings.length;
  $("[data-count-pending]").textContent = bookings.filter((booking) => booking.status === "pending").length;
  $("[data-count-approved]").textContent = bookings.filter((booking) => booking.status === "approved").length;
  $("[data-count-rejected]").textContent = bookings.filter((booking) => booking.status === "rejected").length;
}

function rowActions(booking) {
  const view = `<button type="button" class="booking-action view" data-view-booking="${booking.id}">View</button>`;
  if (booking.status !== "pending") return `<div class="booking-row-actions">${view}</div>`;
  return `<div class="booking-row-actions">${view}<button type="button" class="booking-action approve" data-approve-booking="${booking.id}">Approve</button><button type="button" class="booking-action reject" data-reject-booking="${booking.id}">Reject</button></div>`;
}

function renderBookings() {
  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / pageSize));
  currentPage = Math.min(currentPage, totalPages);
  const start = (currentPage - 1) * pageSize;
  const visible = filteredBookings.slice(start, start + pageSize);
  tableBody.innerHTML = visible.map((booking) => `<tr>
    <td><span class="booking-id">${escapeHTML(booking.publicRef || booking.id)}</span></td>
    <td><span class="booking-farmer-name">${escapeHTML(booking.farmer)}</span><span class="booking-farmer-id">${escapeHTML(booking.farmerId)}</span></td>
    <td>${escapeHTML(booking.crop)}</td><td>${quantity(booking.requested)}</td><td>${dateLabel(booking.date)}</td><td>${dateLabel(booking.submitted)}</td>
    <td><span class="booking-status ${booking.status}">${booking.status}</span></td><td>${rowActions(booking)}</td>
  </tr>`).join("");
  mobileList.innerHTML = visible.map((booking) => `<article class="booking-card">
    <div class="booking-card-head"><strong>BOOKING #${escapeHTML(booking.id)}</strong><span class="booking-status ${booking.status}">${booking.status}</span></div>
    <dl><div><dt>Farmer</dt><dd>${escapeHTML(booking.farmer)}</dd></div><div><dt>Farmer ID</dt><dd>${escapeHTML(booking.farmerId)}</dd></div><div><dt>Crop</dt><dd>${escapeHTML(booking.crop)}${booking.variety ? ` · ${escapeHTML(booking.variety)}` : ""}</dd></div><div><dt>Requested</dt><dd>${quantity(booking.requested)}</dd></div><div><dt>Scheduled</dt><dd>${dateLabel(booking.date)}</dd></div><div><dt>Submitted</dt><dd>${dateLabel(booking.submitted)}</dd></div></dl>
    <div class="booking-card-actions"><button type="button" class="booking-action view" data-view-booking="${booking.id}">View Details</button>${booking.status === "pending" ? `<button type="button" class="booking-action approve" data-approve-booking="${booking.id}">Approve</button><button type="button" class="booking-action reject" data-reject-booking="${booking.id}">Reject</button>` : ""}</div>
  </article>`).join("");

  const empty = filteredBookings.length === 0;
  $("[data-booking-empty]").hidden = !empty;
  $(".booking-table-wrap").style.display = empty ? "none" : "";
  $("[data-booking-page-summary]").textContent = empty ? "Showing 0 requests" : `Showing ${start + 1}–${Math.min(start + pageSize, filteredBookings.length)} of ${filteredBookings.length} requests`;
  $("[data-booking-prev]").disabled = currentPage <= 1;
  $("[data-booking-next]").disabled = currentPage >= totalPages;
  $("[data-booking-page-numbers]").innerHTML = Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => `<button type="button" class="booking-page-number ${page === currentPage ? "active" : ""}" data-booking-page="${page}" aria-label="Page ${page}" ${page === currentPage ? 'aria-current="page"' : ""}>${page}</button>`).join("");
  renderCounts();
}

function applyFilters() {
  const query = searchInput.value.trim().toLowerCase();
  filteredBookings = bookings.filter((booking) => {
    const matchesSearch = !query || [booking.farmer, booking.farmerId, booking.id, booking.phone].some((value) => value.toLowerCase().includes(query));
    const matchesStatus = statusFilter.value === "all" || booking.status === statusFilter.value;
    const matchesCrop = cropFilter.value === "all" || booking.crop === cropFilter.value;
    const matchesSchedule = scheduleFilter.value === "all" || booking.scheduleId === scheduleFilter.value;
    const dateValue = dateMode.value === "submitted" ? booking.submitted : booking.date;
    const matchesDate = !dateFilter.value || dateValue === dateFilter.value;
    return matchesSearch && matchesStatus && matchesCrop && matchesSchedule && matchesDate;
  });
  filteredBookings.sort((a, b) => {
    if (sortFilter.value === "oldest") return a.submitted.localeCompare(b.submitted);
    if (sortFilter.value === "quantity-high") return b.requested - a.requested;
    if (sortFilter.value === "quantity-low") return a.requested - b.requested;
    return b.submitted.localeCompare(a.submitted);
  });
  currentPage = 1;
  renderBookings();
}

[searchInput].forEach((input) => input.addEventListener("input", applyFilters));
[statusFilter, cropFilter, scheduleFilter, dateFilter, dateMode, sortFilter].forEach((input) => input.addEventListener("change", applyFilters));
$("#booking-page-size").addEventListener("change", (event) => { pageSize = Number(event.target.value); currentPage = 1; renderBookings(); });
$("[data-booking-prev]").addEventListener("click", () => { if (currentPage > 1) { currentPage--; renderBookings(); } });
$("[data-booking-next]").addEventListener("click", () => { if (currentPage < Math.ceil(filteredBookings.length / pageSize)) { currentPage++; renderBookings(); } });
$("[data-booking-page-numbers]").addEventListener("click", (event) => { const button = event.target.closest("[data-booking-page]"); if (button) { currentPage = Number(button.dataset.bookingPage); renderBookings(); } });
$("[data-reset-booking-filters]").addEventListener("click", () => {
  searchInput.value = ""; statusFilter.value = "all"; cropFilter.value = "all"; scheduleFilter.value = "all"; dateFilter.value = ""; dateMode.value = "submitted"; sortFilter.value = "newest"; $("#booking-page-size").value = "10"; pageSize = 10; applyFilters();
});

function openLayer(layer, backdrop) { backdrop.hidden = false; layer.classList.add("open"); layer.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; }
function closeLayer(layer, backdrop) { layer.classList.remove("open"); layer.setAttribute("aria-hidden", "true"); backdrop.hidden = true; document.body.style.overflow = ""; }
function findBooking(id) { return bookings.find((booking) => booking.id === id); }

const detailsDrawer = $("[data-details-drawer]");
const detailsBackdrop = $("[data-details-backdrop]");
function openDetails(booking) {
  const scheduleApproved = approvedForSchedule(booking.scheduleId);
  const dailyApproved = approvedForDate(booking.scheduleId, booking.date);
  $("[data-details-content]").innerHTML = `<div class="booking-detail-profile"><span class="booking-detail-avatar">${initials(booking.farmer)}</span><div><h3>${escapeHTML(booking.farmer)}</h3><span class="booking-status ${booking.status}">${booking.status}</span></div></div>
    <section class="booking-detail-section"><h3>Farmer Information</h3><div class="booking-detail-grid"><div><span>Farmer Name</span><strong>${escapeHTML(booking.farmer)}</strong></div><div><span>Farmer ID</span><strong>${escapeHTML(booking.farmerId)}</strong></div><div><span>Phone Number</span><strong>${escapeHTML(booking.phone)}</strong></div><div><span>Village</span><strong>${escapeHTML(booking.village)}</strong></div></div></section>
    <section class="booking-detail-section"><h3>Booking Information</h3><div class="booking-detail-grid"><div><span>Booking ID</span><strong>${escapeHTML(booking.id)}</strong></div><div><span>Crop Type / Variety</span><strong>${escapeHTML(booking.crop)} · ${escapeHTML(booking.variety || "Not specified")}</strong></div><div><span>Requested Quantity</span><strong>${quantity(booking.requested)}</strong></div><div><span>Approved Quantity</span><strong>${booking.status === "approved" ? quantity(booking.approved) : "Not approved"}</strong></div><div><span>Preferred Procurement Date</span><strong>${dateLabel(booking.date)}</strong></div><div><span>Procurement Schedule</span><strong>${escapeHTML(booking.schedule)}</strong></div><div><span>Submission Date</span><strong>${dateLabel(booking.submitted)}</strong></div><div><span>Decision / Rejection Reason</span><strong>${booking.status === "rejected" ? escapeHTML(booking.rejectionReason) : booking.status === "approved" ? "Approved manually" : "Awaiting decision"}</strong></div></div><p class="booking-actual-note">Farmer notes: ${escapeHTML(booking.notes || "None provided.")}</p></section>
    <section class="booking-detail-section"><h3>Schedule Information</h3><div class="booking-detail-grid"><div><span>Schedule Required Quantity</span><strong>${quantity(booking.scheduleRequired)}</strong></div><div><span>Already Approved Quantity</span><strong>${quantity(scheduleApproved)}</strong></div><div><span>Remaining Schedule Quantity</span><strong>${quantity(scheduleRemaining(booking))}</strong></div><div><span>Selected Date Daily Capacity</span><strong>${quantity(booking.dateCapacity)}</strong></div><div><span>Approved for Selected Date</span><strong>${quantity(dailyApproved)}</strong></div><div><span>Remaining Daily Capacity</span><strong>${quantity(dailyRemaining(booking))}</strong></div></div><p class="booking-actual-note">Approval quantities represent committed booking capacity. Actual received procurement is tracked separately and is currently ${quantity(booking.actualReceived)} for this preview booking.</p></section>`;
  openLayer(detailsDrawer, detailsBackdrop);
  $("[data-close-details]").focus();
}
$("[data-close-details]").addEventListener("click", () => closeLayer(detailsDrawer, detailsBackdrop));
detailsBackdrop.addEventListener("click", () => closeLayer(detailsDrawer, detailsBackdrop));

const approvalModal = $("[data-approval-modal]");
const modalBackdrop = $("[data-modal-backdrop]");
let approvalInProgress = false;

function showApprovalLoading() {
  const dialog = $("[data-approval-loading-dialog]");
  if (dialog && !dialog.open) dialog.showModal();
}

function hideApprovalLoading() {
  const dialog = $("[data-approval-loading-dialog]");
  if (dialog?.open) dialog.close();
}

$("[data-approval-loading-dialog]").addEventListener("cancel", (event) => {
  event.preventDefault();
});

function showApprovalSuccess() {
  const dialog = $("[data-approval-success-dialog]");
  if (dialog && !dialog.open) dialog.showModal();
}

$("[data-close-approval-success]").addEventListener("click", () => {
  const dialog = $("[data-approval-success-dialog]");
  if (dialog?.open) dialog.close();
});

function setApprovalProcessing(processing) {
  approvalInProgress = processing;
  const confirmButton = $("[data-confirm-approval]");
  const closeButtons = document.querySelectorAll("[data-close-approval]");
  confirmButton.disabled = processing;
  closeButtons.forEach((button) => { button.disabled = processing; });
  if (confirmButton) confirmButton.setAttribute("aria-busy", String(processing));
}

function approvalIsValid(booking, value) {
  const errors = [];
  if (booking.status !== "pending") errors.push("This request has already been processed.");
  if (!Number.isFinite(value) || value <= 0) errors.push("Enter an approved quantity greater than zero.");
  if (value > booking.requested) errors.push("Approved quantity cannot exceed the farmer’s requested quantity.");
  if (value > scheduleRemaining(booking)) errors.push("Approved quantity exceeds the remaining schedule quantity.");
  if (value > dailyRemaining(booking)) errors.push("Approved quantity exceeds this date’s remaining daily capacity.");
  if (!booking.date || booking.date < booking.scheduleFrom || booking.date > booking.scheduleTo) errors.push("Selected date is outside this schedule.");
  if (scheduleRemaining(booking) <= 0) errors.push("This schedule requirement is fulfilled.");
  return errors;
}
function renderApprovalSummary(booking) {
  const input = $("#approve-quantity");
  const value = Number(input.value);
  const safeValue = Number.isFinite(value) ? value : 0;
  $("[data-approve-quantity-summary]").textContent = quantity(safeValue);
  $("[data-approve-schedule-after]").textContent = quantity(Math.max(0, scheduleRemaining(booking) - safeValue));
  $("[data-approve-daily-after]").textContent = quantity(Math.max(0, dailyRemaining(booking) - safeValue));
  const errors = approvalIsValid(booking, safeValue);
  $("[data-approval-error]").textContent = errors.join(" ");
  $("[data-confirm-approval]").disabled = errors.length > 0;
  input.closest(".booking-quantity-control").classList.toggle("invalid", errors.length > 0 && input.value !== "");
}
function openApproval(booking) {
  if (!booking || booking.status !== "pending") return;
  activeBookingId = booking.id;
  $("[data-approval-body]").innerHTML = `<div class="booking-modal-section"><h3>Farmer Details</h3><div class="booking-modal-facts"><div><span>Farmer Name</span><strong>${escapeHTML(booking.farmer)}</strong></div><div><span>Booking ID</span><strong>${escapeHTML(booking.id)}</strong></div><div><span>Crop</span><strong>${escapeHTML(booking.crop)}</strong></div><div><span>Scheduled Date</span><strong>${dateLabel(booking.date)}</strong></div></div></div>
    <div class="booking-modal-section"><h3>Quantity Details</h3><div class="booking-modal-facts"><div><span>Farmer Requested Quantity</span><strong>${quantity(booking.requested)}</strong></div><div><span>Schedule Remaining Quantity</span><strong>${quantity(scheduleRemaining(booking))}</strong></div><div><span>Selected Date Remaining Capacity</span><strong>${quantity(dailyRemaining(booking))}</strong></div></div></div>
    <div class="booking-quantity-field"><label for="approve-quantity">Quantity to Approve (Q)</label><div class="booking-quantity-control"><input id="approve-quantity" type="number" min="0.01" step="0.01" value="${Math.min(booking.requested, scheduleRemaining(booking), dailyRemaining(booking))}" inputmode="decimal"><span>Q</span></div></div>
    <div class="booking-live-summary"><div><span>Requested Quantity</span><strong>${quantity(booking.requested)}</strong></div><div><span>Quantity to Approve</span><strong data-approve-quantity-summary>— Q</strong></div><div><span>Schedule Remaining After</span><strong data-approve-schedule-after>— Q</strong></div><div><span>Daily Capacity Remaining After</span><strong data-approve-daily-after>— Q</strong></div></div><p class="booking-validation" data-approval-error role="alert"></p>`;
  $("#approve-quantity").addEventListener("input", () => renderApprovalSummary(booking));
  renderApprovalSummary(booking);
  openLayer(approvalModal, modalBackdrop);
  $("#approve-quantity").focus();
}
document.querySelectorAll("[data-close-approval]").forEach((button) => button.addEventListener("click", () => { if (!approvalInProgress) closeLayer(approvalModal, modalBackdrop); }));
modalBackdrop.addEventListener("click", () => { if (!approvalInProgress) closeLayer(approvalModal, modalBackdrop); });
$("[data-confirm-approval]").addEventListener("click", async () => {
  if (approvalInProgress) return;

  const booking = findBooking(activeBookingId);
  if (!booking || booking.status !== "pending") return;

  const approved = Number($("#approve-quantity").value);
  const errors = approvalIsValid(booking, approved);
  if (errors.length) {
    $("[data-approval-error]").textContent = errors.join(" ");
    return;
  }

  setApprovalProcessing(true);
  showApprovalLoading();

  let response;
  let result;
  try {
    response = await fetch(`/procurement-center/api/bookings/${encodeURIComponent(booking.id)}/decision`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Accept": "application/json", "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ decision: "approve", approved_quantity_kg: Math.round(approved * 100) })
    });
    if (response.redirected || !response.headers.get("content-type")?.includes("application/json")) {
      throw new Error("The server did not return a valid approval response. Your session may have expired; sign in again and retry.");
    }
    result = await response.json();
  } catch (error) {
    hideApprovalLoading();
    setApprovalProcessing(false);
    $("[data-approval-error]").textContent = error?.message || "Approval could not be saved. Please retry.";
    return;
  }

  if (!response.ok) {
    hideApprovalLoading();
    setApprovalProcessing(false);
    $("[data-approval-error]").textContent = result?.error || `Approval could not be saved (HTTP ${response.status}).`;
    if (response.status === 401) window.location.assign("/procurement-center/login");
    if (response.status === 409) loadBookings({ refresh: true }).catch(() => {});
    return;
  }
  if (Number(result.id) !== Number(booking.id) || result.status !== "Approved"
      || Number(result.approved_quantity_kg) !== Math.round(approved * 100)) {
    hideApprovalLoading();
    setApprovalProcessing(false);
    $("[data-approval-error]").textContent = "The server response did not confirm this booking approval. Refresh the page before trying again.";
    return;
  }

  try {
    window.HarvestAdminCache.invalidate("bookings", "tokens", "dashboard", "procurement:*", "queue:*");
    await loadBookings({ refresh: true });
  } catch (error) {
    hideApprovalLoading();
    setApprovalProcessing(false);
    $("[data-approval-error]").textContent = "Booking approved, but the updated data could not be refreshed. Please reload the page.";
    showToast(error?.message || "Booking approved, but capacity refresh failed.", true);
    return;
  }

  hideApprovalLoading();
  setApprovalProcessing(false);
  closeLayer(approvalModal, modalBackdrop);
  showApprovalSuccess();
});

const rejectModal = $("[data-reject-modal]");
const rejectBackdrop = $("[data-reject-backdrop]");
function openRejection(booking) {
  if (!booking || booking.status !== "pending") return;
  activeBookingId = booking.id;
  $("[data-reject-body]").innerHTML = `<div class="booking-modal-section"><h3>Request to Reject</h3><div class="booking-modal-facts"><div><span>Farmer Name</span><strong>${escapeHTML(booking.farmer)}</strong></div><div><span>Booking ID</span><strong>${escapeHTML(booking.id)}</strong></div><div><span>Crop</span><strong>${escapeHTML(booking.crop)}</strong></div><div><span>Requested Quantity</span><strong>${quantity(booking.requested)}</strong></div></div></div>
    <div class="booking-reason-field"><label for="rejection-reason">Rejection Reason <span aria-hidden="true">*</span></label><select id="rejection-reason"><option value="">Select a reason</option><option>Insufficient daily capacity.</option><option>Schedule requirement fulfilled.</option><option>Invalid booking details.</option><option>Crop or produce does not meet requirements.</option><option value="other">Other</option></select><textarea id="rejection-other" placeholder="Enter the reason" hidden></textarea><p class="booking-validation" data-rejection-error role="alert"></p></div><p class="booking-actual-note">Rejected requests do not reserve or reduce schedule and daily capacity.</p>`;
  $("#rejection-reason").addEventListener("change", (event) => { $("#rejection-other").hidden = event.target.value !== "other"; });
  openLayer(rejectModal, rejectBackdrop);
  $("#rejection-reason").focus();
}
document.querySelectorAll("[data-close-reject]").forEach((button) => button.addEventListener("click", () => closeLayer(rejectModal, rejectBackdrop)));
rejectBackdrop.addEventListener("click", () => closeLayer(rejectModal, rejectBackdrop));
$("[data-confirm-rejection]").addEventListener("click", async () => {
  const booking = findBooking(activeBookingId);
  if (!booking || booking.status !== "pending") return;
  const selection = $("#rejection-reason").value;
  const other = $("#rejection-other").value.trim();
  const reason = selection === "other" ? other : selection;
  if (!selection || (selection === "other" && !other)) { $("[data-rejection-error]").textContent = selection === "other" ? "Enter a rejection reason." : "Select a rejection reason."; return; }
  const response = await fetch(`/procurement-center/api/bookings/${encodeURIComponent(booking.id)}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    body: JSON.stringify({ decision: "reject", reason })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) { $("[data-rejection-error]").textContent = result.error || "Rejection could not be saved."; return; }
  closeLayer(rejectModal, rejectBackdrop);
  window.HarvestAdminCache.invalidate("bookings", "tokens", "dashboard", "procurement:*", "queue:*");
  await loadBookings({ refresh: true });
  showToast(`${booking.publicRef || booking.id} rejected.`, false);
});

function showToast(message, error = false) {
  const toast = $("[data-booking-toast]");
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.hidden = false;
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => { toast.hidden = true; }, 4000);
}

document.addEventListener("click", (event) => {
  const view = event.target.closest("[data-view-booking]");
  const approve = event.target.closest("[data-approve-booking]");
  const reject = event.target.closest("[data-reject-booking]");
  if (view) openDetails(findBooking(view.dataset.viewBooking));
  if (approve) openApproval(findBooking(approve.dataset.approveBooking));
  if (reject) openRejection(findBooking(reject.dataset.rejectBooking));
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeLayer(detailsDrawer, detailsBackdrop);
    if (!approvalInProgress) closeLayer(approvalModal, modalBackdrop);
    closeLayer(rejectModal, rejectBackdrop);
  }
});

loadBookings().catch((error) => window.HarvestAdminCache.reportError(error, () => loadBookings({ retry: true })));

window.addEventListener("harvestlink:admin-cache-invalidated", (event) => {
  if (event.detail?.keys?.includes(bookingCacheKey)) {
    bookingsLoaded = false;
    loadBookings({ refresh: true }).catch((error) => window.HarvestAdminCache.reportError(error, () => loadBookings({ retry: true })));
  }
});
