const farmers = Array.from({ length: 45 }, (_, index) => {
  const names = ["Ramesh Kumar", "Priya Sharma", "Arun Patel", "Meena Devi", "Suresh Rao", "Lakshmi Nair", "Vijay Singh", "Kavita Reddy", "Manoj Das", "Anita Joseph"];
  const villages = ["Meerpet", "Shamshabad", "Hayathnagar", "Rajendranagar", "Moinabad", "Balapur"];
  const crops = ["Paddy", "Wheat", "Maize", "Cotton", "Groundnut"];
  const idNumber = index + 1;
  const name = names[index % names.length];
  const village = villages[index % villages.length];
  const status = index < 38 ? "active" : "inactive";
  const month = String((index % 12) + 1).padStart(2, "0");
  const day = String((index % 28) + 1).padStart(2, "0");
  return {
    id: `FL-${String(idNumber).padStart(3, "0")}`,
    name,
    phone: `98765${String(43210 + index).slice(-5)}`,
    email: `${name.toLowerCase().replace(/\s+/g, ".")}@preview.example`,
    village,
    address: `${12 + index} Greenfield Road, ${village}, Telangana — preview address`,
    registeredDate: `2026-${month}-${day}`,
    registeredLabel: `${day} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(month) - 1]} 2026`,
    status,
    land: `${1 + (index % 8)}.${index % 10} acres — preview land record`,
    crops: crops.slice(index % 3, (index % 3) + 2).join(", "),
    totalBookings: 2 + (index % 9),
    completed: 1 + (index % 7),
    pending: index % 4,
    quantity: 18 + (index % 65)
  };
});

let filteredFarmers = [...farmers];
let currentPage = 1;
let recordsPerPage = 10;

const tableBody = document.querySelector("[data-farmer-table]");
const mobileList = document.querySelector("[data-farmer-mobile-list]");
const searchInput = document.querySelector("#farmer-search");
const statusFilter = document.querySelector("#status-filter");
const villageFilter = document.querySelector("#village-filter");
const dateFilter = document.querySelector("#date-filter");
const sortFilter = document.querySelector("#sort-filter");
const recordsSelect = document.querySelector("#records-per-page");
const emptyState = document.querySelector("[data-farmer-empty]");

function initials(name) { return name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase(); }

function populateVillages() {
  [...new Set(farmers.map(farmer => farmer.village))].sort().forEach(village => {
    const option = document.createElement("option");
    option.value = village;
    option.textContent = village;
    villageFilter.appendChild(option);
  });
}

function applyFilters() {
  const query = searchInput.value.trim().toLowerCase();
  filteredFarmers = farmers.filter(farmer => {
    const matchesQuery = !query || [farmer.id, farmer.name, farmer.phone, farmer.village].some(value => value.toLowerCase().includes(query));
    const matchesStatus = statusFilter.value === "all" || farmer.status === statusFilter.value;
    const matchesVillage = villageFilter.value === "all" || farmer.village === villageFilter.value;
    const matchesDate = !dateFilter.value || farmer.registeredDate === dateFilter.value;
    return matchesQuery && matchesStatus && matchesVillage && matchesDate;
  });

  filteredFarmers.sort((a, b) => {
    if (sortFilter.value === "name-desc") return b.name.localeCompare(a.name);
    if (sortFilter.value === "recent") return b.registeredDate.localeCompare(a.registeredDate);
    if (sortFilter.value === "oldest") return a.registeredDate.localeCompare(b.registeredDate);
    return a.name.localeCompare(b.name);
  });
  currentPage = 1;
  renderFarmers();
}

function renderFarmers() {
  const totalPages = Math.max(1, Math.ceil(filteredFarmers.length / recordsPerPage));
  currentPage = Math.min(currentPage, totalPages);
  const start = (currentPage - 1) * recordsPerPage;
  const pageFarmers = filteredFarmers.slice(start, start + recordsPerPage);

  tableBody.innerHTML = pageFarmers.map(farmer => `<tr>
    <td><strong>${farmer.id}</strong></td><td>${farmer.name}</td><td>${farmer.phone}</td><td>${farmer.village}</td><td>${farmer.registeredLabel}</td>
    <td><span class="status-badge ${farmer.status}">${farmer.status === "active" ? "Active" : "Inactive"}</span></td>
    <td><div class="farmer-row-actions"><button class="farmer-row-button" type="button" data-view="${farmer.id}">View Details</button><button class="farmer-row-button primary" type="button" data-edit="${farmer.id}">Edit</button></div></td>
  </tr>`).join("");

  mobileList.innerHTML = pageFarmers.map(farmer => `<article class="farmer-mobile-card">
    <div class="farmer-mobile-card-head"><strong>${farmer.name}</strong><span class="status-badge ${farmer.status}">${farmer.status === "active" ? "Active" : "Inactive"}</span></div>
    <dl><div><dt>Farmer ID</dt><dd>${farmer.id}</dd></div><div><dt>Phone</dt><dd>${farmer.phone}</dd></div><div><dt>Village</dt><dd>${farmer.village}</dd></div><div><dt>Registered</dt><dd>${farmer.registeredLabel}</dd></div></dl>
    <div class="farmer-mobile-actions"><button class="farmer-row-button" type="button" data-view="${farmer.id}">View Details</button><button class="farmer-row-button primary" type="button" data-edit="${farmer.id}">Edit</button></div>
  </article>`).join("");

  emptyState.hidden = filteredFarmers.length !== 0;
  document.querySelector(".farmer-table-wrap").style.display = filteredFarmers.length ? "" : "none";

  const end = Math.min(start + recordsPerPage, filteredFarmers.length);
  document.querySelector("[data-pagination-summary]").textContent = filteredFarmers.length ? `Showing ${start + 1}–${end} of ${filteredFarmers.length} farmers` : "Showing 0 farmers";

  const previous = document.querySelector("[data-page-prev]");
  const next = document.querySelector("[data-page-next]");
  previous.disabled = currentPage === 1;
  next.disabled = currentPage === totalPages;

  const pageNumbers = document.querySelector("[data-page-numbers]");
  pageNumbers.innerHTML = Array.from({ length: totalPages }, (_, index) => index + 1).map(page => `<button class="farmer-page-number ${page === currentPage ? "active" : ""}" type="button" data-go-page="${page}" aria-label="Page ${page}" ${page === currentPage ? 'aria-current="page"' : ""}>${page}</button>`).join("");

  document.querySelector("[data-total-farmers]").textContent = farmers.length;
  document.querySelector("[data-active-farmers]").textContent = farmers.filter(farmer => farmer.status === "active").length;
  document.querySelector("[data-inactive-farmers]").textContent = farmers.filter(farmer => farmer.status === "inactive").length;
}

searchInput.addEventListener("input", applyFilters);
statusFilter.addEventListener("change", applyFilters);
villageFilter.addEventListener("change", applyFilters);
dateFilter.addEventListener("change", applyFilters);
sortFilter.addEventListener("change", applyFilters);
recordsSelect.addEventListener("change", () => { recordsPerPage = Number(recordsSelect.value); currentPage = 1; renderFarmers(); });

document.querySelector("[data-reset-filters]").addEventListener("click", () => {
  searchInput.value = "";
  statusFilter.value = "all";
  villageFilter.value = "all";
  dateFilter.value = "";
  sortFilter.value = "name-asc";
  recordsPerPage = 10;
  recordsSelect.value = "10";
  applyFilters();
});

document.querySelector("[data-page-prev]").addEventListener("click", () => { if (currentPage > 1) { currentPage -= 1; renderFarmers(); } });
document.querySelector("[data-page-next]").addEventListener("click", () => { const totalPages = Math.ceil(filteredFarmers.length / recordsPerPage); if (currentPage < totalPages) { currentPage += 1; renderFarmers(); } });
document.querySelector("[data-page-numbers]").addEventListener("click", event => { const button = event.target.closest("[data-go-page]"); if (button) { currentPage = Number(button.dataset.goPage); renderFarmers(); } });

const detailsPanel = document.querySelector("[data-details-panel]");
const detailsBackdrop = document.querySelector("[data-details-backdrop]");
const detailsContent = document.querySelector("[data-details-content]");

function closeDetails() { detailsPanel.classList.remove("open"); detailsPanel.setAttribute("aria-hidden", "true"); detailsBackdrop.hidden = true; document.body.style.overflow = ""; }
function openDetails(farmer) {
  detailsContent.innerHTML = `<div class="farmer-detail-profile"><span class="farmer-detail-avatar">${initials(farmer.name)}</span><div><h3>${farmer.name}</h3><span class="status-badge ${farmer.status}">${farmer.status === "active" ? "Active" : "Inactive"}</span></div></div>
    <section class="farmer-detail-section"><h3>Personal Information</h3><div class="farmer-detail-grid"><div><span>Farmer ID</span><strong>${farmer.id}</strong></div><div><span>Full Name</span><strong>${farmer.name}</strong></div><div><span>Phone Number</span><strong>${farmer.phone}</strong></div><div><span>Email Address</span><strong>${farmer.email}</strong></div><div><span>Village</span><strong>${farmer.village}</strong></div></div></section>
    <section class="farmer-detail-section"><h3>Agricultural Information</h3><div class="farmer-detail-grid"><div><span>Land Details</span><strong>${farmer.land}</strong></div><div><span>Registered Crops</span><strong>${farmer.crops}</strong></div></div></section>
    <section class="farmer-detail-section"><h3>Procurement Information</h3><div class="farmer-detail-grid"><div><span>Total Bookings</span><strong>${farmer.totalBookings}</strong></div><div><span>Completed Procurements</span><strong>${farmer.completed}</strong></div><div><span>Pending Bookings</span><strong>${farmer.pending}</strong></div><div><span>Total Quantity Procured</span><strong>${farmer.quantity} Q</strong></div></div></section>`;
  detailsBackdrop.hidden = false;
  detailsPanel.classList.add("open");
  detailsPanel.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  document.querySelector("[data-close-details]").focus();
}

detailsBackdrop.addEventListener("click", closeDetails);
document.querySelector("[data-close-details]").addEventListener("click", closeDetails);

const editModal = document.querySelector("[data-edit-modal]");
const editBackdrop = document.querySelector("[data-edit-backdrop]");
const editForm = document.querySelector("[data-edit-form]");

function closeEdit() { editModal.classList.remove("open"); editModal.setAttribute("aria-hidden", "true"); editBackdrop.hidden = true; document.body.style.overflow = ""; }
function openEdit(farmer) {
  editForm.elements.farmerId.value = farmer.id;
  editForm.elements.name.value = farmer.name;
  editForm.elements.phone.value = farmer.phone;
  editForm.elements.email.value = farmer.email;
  editForm.elements.village.value = farmer.village;
  editForm.elements.address.value = farmer.address;
  editForm.querySelector("[data-edit-success]").hidden = true;
  editForm.querySelectorAll(".farmer-form-field").forEach(field => field.classList.remove("invalid"));
  editForm.querySelectorAll(".farmer-field-error").forEach(error => error.textContent = "");
  editBackdrop.hidden = false;
  editModal.classList.add("open");
  editModal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  editForm.elements.name.focus();
}

editBackdrop.addEventListener("click", closeEdit);
document.querySelectorAll("[data-close-edit]").forEach(button => button.addEventListener("click", closeEdit));

editForm.addEventListener("submit", event => {
  event.preventEventDefault?.();
  event.preventDefault();
  const farmerId = editForm.elements.farmerId.value;
  const farmer = farmers.find(item => item.id === farmerId);
  const values = { name: editForm.elements.name.value.trim(), phone: editForm.elements.phone.value.trim(), email: editForm.elements.email.value.trim(), village: editForm.elements.village.value.trim(), address: editForm.elements.address.value.trim() };
  const errors = {};
  if (!values.name) errors.name = "Farmer name is required.";
  if (!/^\d{10}$/.test(values.phone)) errors.phone = "Enter a valid 10-digit phone number.";
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = "Enter a valid email address.";
  if (!values.village) errors.village = "Village is required.";
  if (!values.address) errors.address = "Full address is required.";

  editForm.querySelectorAll(".farmer-form-field").forEach(field => field.classList.remove("invalid"));
  editForm.querySelectorAll(".farmer-field-error").forEach(error => error.textContent = "");
  Object.entries(errors).forEach(([fieldName, message]) => {
    const input = editForm.elements[fieldName];
    input.closest(".farmer-form-field").classList.add("invalid");
    editForm.querySelector(`[data-error-for="${fieldName}"]`).textContent = message;
  });
  if (Object.keys(errors).length) return;

  Object.assign(farmer, values);
  editForm.querySelector("[data-edit-success]").hidden = false;
  applyFilters();
  setTimeout(closeEdit, 900);
});

document.addEventListener("click", event => {
  const viewButton = event.target.closest("[data-view]");
  const editButton = event.target.closest("[data-edit]");
  if (viewButton) openDetails(farmers.find(farmer => farmer.id === viewButton.dataset.view));
  if (editButton) openEdit(farmers.find(farmer => farmer.id === editButton.dataset.edit));
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") { closeDetails(); closeEdit(); }
});

populateVillages();
renderFarmers();
