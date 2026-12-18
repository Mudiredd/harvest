document.addEventListener("DOMContentLoaded",()=>{
  const cropSavedDialog = document.querySelector("[data-crop-saved-dialog]");
  if (cropSavedDialog instanceof HTMLDialogElement) {
    cropSavedDialog.showModal();
    cropSavedDialog.querySelector("[data-close-crop-saved]")?.addEventListener("click", () => {
      cropSavedDialog.close();
    });
    cropSavedDialog.addEventListener("click", (event) => {
      if (event.target === cropSavedDialog) cropSavedDialog.close();
    });
  }

  const rescheduleSentDialog = document.querySelector("[data-reschedule-sent-dialog]");
  if (rescheduleSentDialog instanceof HTMLDialogElement) {
    rescheduleSentDialog.showModal();
    rescheduleSentDialog.querySelector("[data-close-reschedule-sent]")?.addEventListener("click", () => {
      rescheduleSentDialog.close();
    });
    rescheduleSentDialog.addEventListener("click", (event) => {
      if (event.target === rescheduleSentDialog) rescheduleSentDialog.close();
    });
  }

  const menuToggle = document.querySelector("[data-menu-toggle]");
  if (menuToggle) {
    menuToggle.addEventListener("click", () => {
      const isOpen = document.body.classList.toggle("nav-open");
      menuToggle.setAttribute("aria-expanded", String(isOpen));
    });
  }

  document.querySelectorAll("[data-confirm]").forEach(el=>el.addEventListener("click",e=>{
    if(!confirm(el.dataset.confirm || "Are you sure?")) e.preventDefault();
  }));
  document.querySelectorAll("[data-filter]").forEach(input=>input.addEventListener("input",()=>{
    const target=document.querySelector(input.dataset.filter);
    if(!target)return;
    const q=input.value.toLowerCase();
    target.querySelectorAll("[data-searchable]").forEach(row=>{
      row.hidden=!row.textContent.toLowerCase().includes(q);
    });
  }));
  document.querySelectorAll("form[data-demo]").forEach(form=>form.addEventListener("submit",e=>{
    if(!form.reportValidity()) e.preventDefault();
  }));

  document.querySelectorAll("[data-password-target]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.passwordTarget);
      if (!input) return;
      const visible = input.type === "password";
      input.type = visible ? "text" : "password";
      button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    });
  });

  const otpInputs = [...document.querySelectorAll(".otp-inputs input")];
  otpInputs.forEach((input, index) => {
    input.addEventListener("input", () => {
      input.value = input.value.replace(/\\D/g, "").slice(0, 1);
      if (input.value && otpInputs[index + 1]) otpInputs[index + 1].focus();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Backspace" && !input.value && otpInputs[index - 1]) {
        otpInputs[index - 1].focus();
      }
    });
  });

  const downloadTokenButton = document.querySelector("[data-download-token]");
  if (downloadTokenButton) {
    downloadTokenButton.addEventListener("click", () => {
      const status = document.querySelector("[data-download-status]");
      if (status) status.textContent = "Choose Save as PDF in the print dialog to download your token.";
      window.print();
    });
  }

  const scheduleTabs = [...document.querySelectorAll("[data-schedule-tab]")];
  scheduleTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const selected = tab.dataset.scheduleTab;
      scheduleTabs.forEach((item) => {
        const active = item === tab;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", String(active));
      });
      document.querySelectorAll("[data-schedule-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.schedulePanel !== selected;
      });
    });
  });

  document.querySelectorAll("[data-schedule-book]").forEach((link) => {
    link.addEventListener("click", () => {
      sessionStorage.setItem("harvestlink_schedule_crop", link.dataset.crop || "");
      sessionStorage.setItem("harvestlink_schedule_date", link.dataset.date || "");
    });
  });

  const bookingItems = [...document.querySelectorAll("[data-booking-item]")];
  const bookingSearch = document.querySelector("[data-booking-search]");
  const bookingFilters = [...document.querySelectorAll("[data-booking-filter]")];
  let bookingStatusFilter = "all";
  const filterBookingItems = () => {
    const searchTerm = bookingSearch?.value.trim().toLowerCase() || "";
    bookingItems.forEach((item) => {
      const matchesStatus = bookingStatusFilter === "all" || item.dataset.status === bookingStatusFilter;
      const matchesSearch = (item.dataset.searchText || "").toLowerCase().includes(searchTerm);
      item.hidden = !matchesStatus || !matchesSearch;
    });
  };
  bookingSearch?.addEventListener("input", filterBookingItems);
  bookingFilters.forEach((button) => {
    button.addEventListener("click", () => {
      bookingStatusFilter = button.dataset.bookingFilter || "all";
      bookingFilters.forEach((filter) => {
        const active = filter === button;
        filter.classList.toggle("active", active);
        filter.setAttribute("aria-pressed", String(active));
      });
      filterBookingItems();
    });
  });

  const cropForm = document.querySelector(".crop-screen form");
  if (cropForm) {
    const cropSelect = cropForm.querySelector('[name="crop_name"]');
    const preferredDate = cropForm.querySelector('[name="preferred_from_date"]');
    const cropPreview = cropForm.querySelector("[data-crop-preview]");
    const cropHero = document.querySelector("[data-crop-hero]");
    const cropAssetBase = cropPreview?.src.replace(/crop-paddy\.svg(?:\?.*)?$/, "") || "/static/assets/images/crops/";
    const cropIllustrations = {
      Paddy: "crop-paddy.svg",
      Wheat: "crop-wheat.svg",
      Maize: "crop-maize.svg",
      Cotton: "crop-cotton.svg",
    };
    const updateCropIllustrations = () => {
      const illustration = cropIllustrations[cropSelect?.value] || "crop-paddy.svg";
      const src = `${cropAssetBase}${illustration}`;
      if (cropPreview) cropPreview.src = src;
      if (cropHero) cropHero.src = src;
    };
    cropSelect?.addEventListener("change", updateCropIllustrations);
    updateCropIllustrations();
    const scheduledCrop = sessionStorage.getItem("harvestlink_schedule_crop");
    const scheduledDate = sessionStorage.getItem("harvestlink_schedule_date");
    if (scheduledCrop && cropSelect) cropSelect.value = scheduledCrop;
    updateCropIllustrations();
    if (scheduledDate && preferredDate) preferredDate.value = scheduledDate;
    sessionStorage.removeItem("harvestlink_schedule_crop");
    sessionStorage.removeItem("harvestlink_schedule_date");
  }
});