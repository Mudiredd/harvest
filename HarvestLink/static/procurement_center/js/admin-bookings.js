const bookings = [
  { id: "BK-2401", farmer: "Ramesh Kumar", farmerId: "FL-001", phone: "9876543210", village: "Meerpet", crop: "Paddy", variety: "Sona Masuri", requested: 30, scheduleId: "SCH-PAD-DEC", schedule: "Kharif Paddy Procurement – December", scheduleRequired: 100, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-20", dateCapacity: 30, submitted: "2026-12-17", notes: "Produce will be brought in cleaned bags.", status: "pending", approved: 0, actualReceived: 0 },
  { id: "BK-2402", farmer: "Priya Sharma", farmerId: "FL-014", phone: "9876543211", village: "Shamshabad", crop: "Wheat", variety: "HD-2967", requested: 18, scheduleId: "SCH-WHT-DEC", schedule: "Rabi Wheat Procurement – December", scheduleRequired: 80, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-21", dateCapacity: 25, submitted: "2026-12-17", notes: "Please call before arrival.", status: "pending", approved: 0, actualReceived: 0 },
  { id: "BK-2403", farmer: "Arun Patel", farmerId: "FL-008", phone: "9876543212", village: "Hayathnagar", crop: "Maize", variety: "Hybrid 900M", requested: 25, scheduleId: "SCH-MAI-DEC", scheduleRequired: 120, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-20", dateCapacity: 40, submitted: "2026-12-16", notes: "Harvest ready for inspection.", status: "approved", approved: 20, actualReceived: 0 },
  { id: "BK-2404", farmer: "Meena Devi", farmerId: "FL-021", phone: "9876543213", village: "Rajendranagar", crop: "Cotton", variety: "Bunny", requested: 22, scheduleId: "SCH-COT-DEC", schedule: "Cotton Procurement – December", scheduleRequired: 90, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-22", dateCapacity: 30, submitted: "2026-12-16", notes: "Cotton is stored under cover.", status: "pending", approved: 0, actualReceived: 0 },
  { id: "BK-2405", farmer: "Suresh Rao", farmerId: "FL-032", phone: "9876543214", village: "Moinabad", crop: "Chilli", variety: "Teja", requested: 14, scheduleId: "SCH-CHI-DEC", schedule: "Chilli Procurement – December", scheduleRequired: 60, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-23", dateCapacity: 20, submitted: "2026-12-15", notes: "No additional notes.", status: "rejected", approved: 0, actualReceived: 0, rejectionReason: "Invalid booking details." },
  { id: "BK-2406", farmer: "Lakshmi Nair", farmerId: "FL-019", phone: "9876543215", village: "Balapur", crop: "Turmeric", variety: "Pragati", requested: 16, scheduleId: "SCH-TUR-DEC", schedule: "Turmeric Procurement – December", scheduleRequired: 75, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-21", dateCapacity: 25, submitted: "2026-12-15", notes: "Dry produce ready.", status: "approved", approved: 16, actualReceived: 8 },
  { id: "BK-2407", farmer: "Vijay Singh", farmerId: "FL-027", phone: "9876543216", village: "Meerpet", crop: "Paddy", variety: "Sona Masuri", requested: 28, scheduleId: "SCH-PAD-DEC", schedule: "Kharif Paddy Procurement – December", scheduleRequired: 100, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-21", dateCapacity: 25, submitted: "2026-12-14", notes: "Will arrive with transport support.", status: "pending", approved: 0, actualReceived: 0 },
  { id: "BK-2408", farmer: "Kavita Reddy", farmerId: "FL-038", phone: "9876543217", village: "Shamshabad", crop: "Maize", variety: "HQPM-1", requested: 35, scheduleId: "SCH-MAI-DEC", schedule: "Maize Procurement – December", scheduleRequired: 120, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-20", dateCapacity: 40, submitted: "2026-12-14", notes: "Quality certificate available.", status: "approved", approved: 15, actualReceived: 0 },
  { id: "BK-2409", farmer: "Manoj Das", farmerId: "FL-011", phone: "9876543218", village: "Hayathnagar", crop: "Cotton", variety: "Bunny", requested: 20, scheduleId: "SCH-COT-DEC", schedule: "Cotton Procurement – December", scheduleRequired: 90, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-23", dateCapacity: 25, submitted: "2026-12-13", notes: "Stored in a dry location.", status: "pending", approved: 0, actualReceived: 0 },
  { id: "BK-2410", farmer: "Anita Joseph", farmerId: "FL-043", phone: "9876543219", village: "Rajendranagar", crop: "Paddy", variety: "HMT", requested: 12, scheduleId: "SCH-PAD-DEC", schedule: "Kharif Paddy Procurement – December", scheduleRequired: 100, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-22", dateCapacity: 25, submitted: "2026-12-12", notes: "No additional notes.", status: "rejected", approved: 0, actualReceived: 0, rejectionReason: "Insufficient daily capacity." },
  { id: "BK-2411", farmer: "Ravi Kumar", farmerId: "FL-016", phone: "9876543220", village: "Moinabad", crop: "Chilli", variety: "Teja", requested: 19, scheduleId: "SCH-CHI-DEC", schedule: "Chilli Procurement – December", scheduleRequired: 60, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-22", dateCapacity: 20, submitted: "2026-12-11", notes: "Packed in sealed bags.", status: "pending", approved: 0, actualReceived: 0 },
  { id: "BK-2412", farmer: "Sita Devi", farmerId: "FL-029", phone: "9876543221", village: "Balapur", crop: "Turmeric", variety: "Pragati", requested: 21, scheduleId: "SCH-TUR-DEC", schedule: "Turmeric Procurement – December", scheduleRequired: 75, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-23", dateCapacity: 25, submitted: "2026-12-10", notes: "Produce is dried and sorted.", status: "approved", approved: 14, actualReceived: 0 },
  { id: "BK-2413", farmer: "Naveen Reddy", farmerId: "FL-045", phone: "9876543222", village: "Meerpet", crop: "Paddy", variety: "HMT", requested: 12, scheduleId: "SCH-PAD-DEC", schedule: "Kharif Paddy Procurement – December", scheduleRequired: 100, scheduleFrom: "2026-12-20", scheduleTo: "2026-12-23", date: "2026-12-20", dateCapacity: 30, submitted: "2026-12-09", notes: "Preview record already approved for this date.", status: "approved", approved: 10, actualReceived: 5 }
];

const sharedStateKey = "harvestlink-admin-procurement-preview-v1";
let tokenRecords = [];
let farmerNotifications = [];
let nextTokenSequence = 1;

function restoreSharedState() {
  try {
    const saved = JSON.parse(localStorage.getItem(sharedStateKey) || "null");
    if (!saved) return;
    const savedBookings = new Map((saved.bookings || []).map((booking) => [booking.id, booking]));
    bookings.forEach((booking) => Object.assign(booking, savedBookings.get(booking.id) || {}));
    tokenRecords = Array.isArray(saved.tokens) ? saved.tokens : [];
    farmerNotifications = Array.isArray(saved.notifications) ? saved.notifications : [];
    nextTokenSequence = Math.max(1, Number(saved.nextTokenSequence) || 1);
  } catch (_error) {
    localStorage.removeItem(sharedStateKey);
  }
}

function persistSharedState() {
  localStorage.setItem(sharedStateKey, JSON.stringify({
    bookings,
    tokens: tokenRecords,
    notifications: farmerNotifications,
    nextTokenSequence
  }));
}

function generateTokenForApprovedBooking(booking) {
  const existing = tokenRecords.find((token) => token.bookingId === booking.id);
  if (existing) return existing;
  let tokenId;
  do {
    tokenId = `HL-TKN-${new Date().getFullYear()}-${String(nextTokenSequence++).padStart(4, "0")}`;
  } while (tokenRecords.some((token) => token.tokenId === tokenId));

  const token = {
    tokenId,
    bookingId: booking.id,
    farmerId: booking.farmerId,
    farmerName: booking.farmer,
    crop: booking.crop,
    variety: booking.variety || "",
    approvedQuantity: Number(booking.approved),
    requestedQuantity: Number(booking.requested),
    procurementDate: booking.date,
    scheduleId: booking.scheduleId,
    scheduleName: booking.schedule,
    centreName: "Greenfield Procurement Centre",
    centreAddress: "12 Market Road, Greenfield, Telangana",
    status: "upcoming",
    notificationStatus: "created",
    notificationId: `NTF-${booking.id}`,
    generatedAt: new Date().toISOString(),
    cancellationReason: ""
  };
  tokenRecords.push(token);
  farmerNotifications = farmerNotifications.filter((item) => item.bookingId !== booking.id);
  farmerNotifications.push({
    id: token.notificationId,
    farmerId: booking.farmerId,
    bookingId: booking.id,
    tokenId,
    title: "Booking Approved – Your Token Is Ready!",
    message: `Your booking has been approved successfully. Token ID: ${tokenId}. Crop: ${booking.crop}. Approved Quantity: ${Number(booking.approved)} Q. Procurement Date: ${booking.date}. Please visit your assigned procurement centre on the scheduled date and present your digital token.`,
    status: "created",
    delivery: "frontend preview only",
    createdAt: new Date().toISOString()
  });
  return token;
}

function ensureTokensForApprovedBookings() {
  bookings.filter((booking) => booking.status === "approved" && Number(booking.approved) > 0)
    .forEach((booking) => generateTokenForApprovedBooking(booking));
  persistSharedState();
}

restoreSharedState();
ensureTokensForApprovedBookings();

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
  return bookings.filter((booking) => booking.scheduleId === scheduleId && booking.status === "approved").reduce((sum, booking) => sum + Number(booking.approved || 0), 0);
}
function approvedForDate(scheduleId, date) {
  return bookings.filter((booking) => booking.scheduleId === scheduleId && booking.date === date && booking.status === "approved").reduce((sum, booking) => sum + Number(booking.approved || 0), 0);
}
function scheduleRemaining(booking) { return Math.max(0, booking.scheduleRequired - approvedForSchedule(booking.scheduleId)); }
function dailyRemaining(booking) { return Math.max(0, booking.dateCapacity - approvedForDate(booking.scheduleId, booking.date)); }

function populateSchedules() {
  const schedules = [...new Map(bookings.map((booking) => [booking.scheduleId, booking.schedule])).entries()];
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
    <td><span class="booking-id">${escapeHTML(booking.id)}</span></td>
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
document.querySelectorAll("[data-close-approval]").forEach((button) => button.addEventListener("click", () => closeLayer(approvalModal, modalBackdrop)));
modalBackdrop.addEventListener("click", () => closeLayer(approvalModal, modalBackdrop));
$("[data-confirm-approval]").addEventListener("click", () => {
  const booking = findBooking(activeBookingId);
  if (!booking || booking.status !== "pending") return;
  const approved = Number($("#approve-quantity").value);
  const errors = approvalIsValid(booking, approved);
  if (errors.length) { $("[data-approval-error]").textContent = errors.join(" "); return; }
  booking.status = "approved";
  booking.approved = approved;
  const generatedToken = generateTokenForApprovedBooking(booking);
  persistSharedState();
  closeLayer(approvalModal, modalBackdrop);
  applyFilters();
  showToast(`${booking.id} approved for ${quantity(approved)}. Token ${generatedToken.tokenId} created; farmer notification recorded in preview.`, false);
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
$("[data-confirm-rejection]").addEventListener("click", () => {
  const booking = findBooking(activeBookingId);
  if (!booking || booking.status !== "pending") return;
  const selection = $("#rejection-reason").value;
  const other = $("#rejection-other").value.trim();
  const reason = selection === "other" ? other : selection;
  if (!selection || (selection === "other" && !other)) { $("[data-rejection-error]").textContent = selection === "other" ? "Enter a rejection reason." : "Select a rejection reason."; return; }
  booking.status = "rejected";
  booking.rejectionReason = reason;
  persistSharedState();
  closeLayer(rejectModal, rejectBackdrop);
  applyFilters();
  showToast(`${booking.id} rejected. Capacity remains unchanged.`, false);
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
    closeLayer(approvalModal, modalBackdrop);
    closeLayer(rejectModal, rejectBackdrop);
  }
});

populateSchedules();
renderBookings();
