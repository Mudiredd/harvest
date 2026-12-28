document.addEventListener("DOMContentLoaded",()=>{
  const farmerSwipeDestinations = [
    { path: "/farmer/", selectors: [".farmer-home-screen"] },
    { path: "/farmer/schedule", selectors: [".schedule-screen"] },
    { path: "/farmer/bookings", selectors: [".bookings-screen:not(.reschedules-screen)"] },
    { path: "/farmer/queue", selectors: [".tracking-screen"] },
    { path: "/farmer/profile", selectors: [".profile-screen"] },
  ];
  const currentPath = window.location.pathname.replace(/\/$/, "") || "/";
  const currentSwipeIndex = farmerSwipeDestinations.findIndex((destination) =>
    destination.path.replace(/\/$/, "") === currentPath
      && destination.selectors.some((selector) => document.querySelector(selector))
  );

  if (
    currentSwipeIndex !== -1
    && !document.body.classList.contains("auth-page-body")
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    const swipeSurface = document.querySelector("main.mobile-screen");
    if (swipeSurface) {
      let touchStartX = 0;
      let touchStartY = 0;
      let touchLastX = 0;
      let touchLastY = 0;
      let touchStartTime = 0;
      let trackingTouch = false;
      let horizontalIntent = false;
      let multiTouch = false;

      const resetSwipe = () => {
        trackingTouch = false;
        horizontalIntent = false;
        multiTouch = false;
      };

      const isSwipeExcluded = (target) => {
        if (!(target instanceof Element)) return true;
        if (target.closest([
          "a", "button", "input", "select", "textarea", "label", "form", "summary", "dialog",
          "[contenteditable='true']", "[role='tab']", "[role='slider']", "[role='spinbutton']",
          ".dashboard-horizontal-rail", ".booking-horizontal-rail", ".schedule-tabs", ".otp-inputs",
        ].join(","))) return true;

        let ancestor = target;
        while (ancestor && ancestor !== swipeSurface) {
          const style = window.getComputedStyle(ancestor);
          const allowsHorizontalScroll = /(auto|scroll)/.test(style.overflowX)
            && ancestor.scrollWidth > ancestor.clientWidth + 2;
          if (allowsHorizontalScroll) return true;
          ancestor = ancestor.parentElement;
        }
        return false;
      };

      swipeSurface.addEventListener("touchstart", (event) => {
        resetSwipe();
        if (event.touches.length !== 1 || isSwipeExcluded(event.target)) return;
        const touch = event.touches[0];
        if (touch.clientX < 28 || touch.clientX > window.innerWidth - 28) return;
        trackingTouch = true;
        touchStartX = touchLastX = touch.clientX;
        touchStartY = touchLastY = touch.clientY;
        touchStartTime = performance.now();
      }, { passive: true });

      swipeSurface.addEventListener("touchmove", (event) => {
        if (!trackingTouch) return;
        if (event.touches.length !== 1) {
          multiTouch = true;
          return;
        }
        const touch = event.touches[0];
        touchLastX = touch.clientX;
        touchLastY = touch.clientY;
        const deltaX = touchLastX - touchStartX;
        const deltaY = touchLastY - touchStartY;
        if (Math.abs(deltaY) > 10 && Math.abs(deltaY) > Math.abs(deltaX) * 0.8) {
          trackingTouch = false;
          return;
        }
        if (Math.abs(deltaX) > 14 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
          horizontalIntent = true;
        }
      }, { passive: true });

      swipeSurface.addEventListener("touchend", () => {
        if (!trackingTouch || multiTouch) {
          resetSwipe();
          return;
        }
        const deltaX = touchLastX - touchStartX;
        const deltaY = touchLastY - touchStartY;
        const elapsed = performance.now() - touchStartTime;
        const isHorizontalSwipe = horizontalIntent
          && Math.abs(deltaX) >= 72
          && Math.abs(deltaX) > Math.abs(deltaY) * 1.35
          && elapsed < 900;
        resetSwipe();
        if (!isHorizontalSwipe) return;

        const direction = deltaX < 0 ? 1 : -1;
        const destination = farmerSwipeDestinations[currentSwipeIndex + direction];
        if (!destination) return;
        const swipeDirection = deltaX < 0 ? "left" : "right";
        document.documentElement.dataset.farmerSwipe = swipeDirection;
        try {
          window.sessionStorage.setItem("harvestlink-farmer-swipe", swipeDirection);
        } catch {
          // The destination still opens normally if storage is unavailable.
        }
        window.location.assign(destination.path);
      }, { passive: true });

      swipeSurface.addEventListener("touchcancel", resetSwipe, { passive: true });
    }
  }

  if (!document.body.classList.contains("auth-page-body")) {
    try {
      const lastSwipeDirection = window.sessionStorage.getItem("harvestlink-farmer-swipe");
      if (lastSwipeDirection) {
        document.documentElement.dataset.farmerSwipe = lastSwipeDirection;
        window.sessionStorage.removeItem("harvestlink-farmer-swipe");
      }
    } catch {
      // Directional transitions are optional; regular navigation is unaffected.
    }
  }

  const authPage = document.body.classList.contains("auth-page-body");
  if (authPage && window.visualViewport) {
    const updateAuthViewport = () => {
      document.documentElement.style.setProperty("--auth-viewport-height", `${Math.round(window.visualViewport.height)}px`);
    };
    updateAuthViewport();
    window.visualViewport.addEventListener("resize", updateAuthViewport, { passive: true });
    window.visualViewport.addEventListener("scroll", updateAuthViewport, { passive: true });
  }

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

  const cropSubmissionForm = document.querySelector("form[data-crop-submission-form]");
  if (cropSubmissionForm instanceof HTMLFormElement) {
    cropSubmissionForm.addEventListener("submit", (event) => {
      if (cropSubmissionForm.dataset.submitting === "true") {
        event.preventDefault();
        return;
      }
      cropSubmissionForm.dataset.submitting = "true";
      const submitButton = cropSubmissionForm.querySelector('button[type="submit"]');
      if (submitButton instanceof HTMLButtonElement) submitButton.disabled = true;
    });
  }

  const cropDeleteStatus = document.querySelector("[data-crop-delete-status]");
  document.querySelectorAll("form[data-crop-delete-form]").forEach((form) => {
    if (!(form instanceof HTMLFormElement)) return;
    form.addEventListener("submit", async (event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (form.dataset.deleting === "true") return;
      const card = form.closest(".submitted-crop-card");
      const submissionId = card?.id.replace("submitted-crop-", "");
      const submitButton = form.querySelector('button[type="submit"]');
      if (!(submitButton instanceof HTMLButtonElement) || !card || !submissionId) return;

      form.dataset.deleting = "true";
      submitButton.disabled = true;
      try {
        const response = await fetch(form.action, {
          method: "POST",
          body: new FormData(form),
          headers: { Accept: "application/json" },
          credentials: "same-origin",
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not delete crop details. Please try again.");

        window.HarvestFarmerCache?.invalidate("dashboard", "schedules:*", "bookings", "queue:*");
        card.remove();
        document.querySelectorAll(`[data-submission-id="${CSS.escape(submissionId)}"]`).forEach((progressCard) => progressCard.remove());
        if (cropDeleteStatus) {
          cropDeleteStatus.textContent = result.message || "Crop submission deleted.";
          cropDeleteStatus.hidden = false;
        }
      } catch (error) {
        if (cropDeleteStatus) {
          cropDeleteStatus.textContent = error instanceof Error ? error.message : "Could not delete crop details. Please try again.";
          cropDeleteStatus.hidden = false;
        }
        submitButton.disabled = false;
      } finally {
        delete form.dataset.deleting;
      }
    });
  });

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
      button.setAttribute("aria-pressed", String(visible));
    });
  });

  const registrationForm = document.querySelector(".register-fields");
  const registrationDialog = document.querySelector("[data-registration-loading]");
  const registrationButton = registrationForm?.querySelector("[data-register-submit]");
  if (registrationForm && registrationDialog instanceof HTMLDialogElement && registrationButton) {
    registrationForm.addEventListener("submit", (event) => {
      if (!registrationForm.reportValidity()) {
        event.preventDefault();
        return;
      }
      registrationButton.disabled = true;
      registrationButton.classList.add("is-loading");
      registrationButton.setAttribute("aria-busy", "true");
      registrationButton.dataset.originalText = registrationButton.textContent.trim();
      registrationButton.textContent = "Creating account…";
      registrationDialog.showModal();
      window.HarvestFarmerCache?.clearUserData();
    });
  }

  const farmerLoginForm = document.querySelector("form[data-farmer-login-form]");
  const farmerLoginDialog = document.querySelector("[data-farmer-login-loading]");
  if (farmerLoginForm instanceof HTMLFormElement && farmerLoginDialog instanceof HTMLDialogElement) {
    const loginButton = farmerLoginForm.querySelector('button[type="submit"]');
    const loginTitle = farmerLoginDialog.querySelector("#farmer-login-loading-title");
    const loginCopy = farmerLoginDialog.querySelector("#farmer-login-loading-copy");
    const loginError = document.querySelector("[data-login-error]");
    farmerLoginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!farmerLoginForm.reportValidity() || farmerLoginForm.dataset.submitting === "true") return;
      if (!(loginButton instanceof HTMLButtonElement) || !loginTitle || !loginCopy) return;

      farmerLoginForm.dataset.submitting = "true";
      window.HarvestFarmerCache?.clearUserData();
      loginButton.disabled = true;
      loginButton.setAttribute("aria-busy", "true");
      loginButton.dataset.originalText = loginButton.textContent.trim();
      loginButton.textContent = "Verifying…";
      if (loginError) loginError.hidden = true;
      loginTitle.textContent = "Welcome to HarvestLink!";
      loginCopy.textContent = "Verifying your details...";
      farmerLoginDialog.showModal();

      try {
        const response = await fetch(farmerLoginForm.action, {
          method: "POST",
          body: new FormData(farmerLoginForm),
          headers: { Accept: "application/json" },
          credentials: "same-origin",
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Those test credentials were not accepted.");

        loginTitle.textContent = "Login successful! Welcome back.";
        loginCopy.textContent = "Opening your Farmer Dashboard...";
        window.requestAnimationFrame(() => window.location.assign(result.redirect_url));
      } catch (error) {
        farmerLoginDialog.close();
        if (loginError) {
          loginError.textContent = error instanceof Error ? error.message : "Unable to sign in. Please try again.";
          loginError.hidden = false;
        }
        farmerLoginForm.dataset.submitting = "false";
        loginButton.disabled = false;
        loginButton.removeAttribute("aria-busy");
        loginButton.textContent = loginButton.dataset.originalText || "Login";
      }
    });
  }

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

  const preferredScheduleDate = document.querySelector("[data-preferred-date-url]");
  if (preferredScheduleDate) {
    const schedulePanel = document.querySelector('[data-schedule-panel="upcoming"]');
    const dateStatus = document.querySelector("[data-schedule-date-status]");
    const emptyState = schedulePanel?.querySelector("[data-schedule-empty]");
    const cropSelect = document.querySelector("[data-schedule-crop]");
    const submissionId = preferredScheduleDate.dataset.submissionId || "";
    let dateRequestSequence = 0;
    let requestInFlight = false;
    const renderCropOptions = (options, preferredCrop) => {
      const availableCrops = Array.isArray(options) ? options : [];
      const selected = availableCrops.includes(preferredCrop) ? preferredCrop : (availableCrops[0] || "");
      if (cropSelect) {
        cropSelect.replaceChildren(...availableCrops.map((crop) => {
          const option = document.createElement("option");
          option.value = crop;
          option.textContent = crop;
          option.selected = crop === selected;
          return option;
        }));
        cropSelect.value = selected;
      }
      return selected;
    };
    const renderSlots = (slots) => {
      if (preferredScheduleDate) {
        const scheduleRoot = document.querySelector("[data-farmer-schedules]");
        if (scheduleRoot) {
          scheduleRoot.dataset.scheduleDate = preferredScheduleDate.value;
          scheduleRoot.dataset.scheduleCrop = cropSelect?.value || "";
        }
      }
      schedulePanel?.querySelectorAll("[data-live-schedule-card]").forEach((card) => card.remove());
      if (!schedulePanel || !emptyState) return;
      if (!slots.length) {
        emptyState.hidden = false;
        const heading = emptyState.querySelector("h2");
        if (heading) heading.textContent = "No procurement schedules available for this date";
        return;
      }
      emptyState.hidden = true;
      const fragment = document.createDocumentFragment();
      slots.forEach((slot) => {
        const card = document.createElement("article");
        card.className = "schedule-card";
        card.dataset.liveScheduleCard = "";
        const title = document.createElement("h2");
        title.textContent = slot.schedule_title;
        const details = document.createElement("dl");
        details.className = "schedule-details";
        const addDetail = (label, value) => {
          const row = document.createElement("div");
          const term = document.createElement("dt");
          term.textContent = label;
          const description = document.createElement("dd");
          description.textContent = value;
          row.append(term, description);
          details.append(row);
        };
        const quantity = (amount) => `${Number(amount || 0).toFixed(2)} ${slot.display_unit}`;
        const header = document.createElement("header");
        header.className = "schedule-card-header";
        const dateBlock = document.createElement("div");
        dateBlock.className = "schedule-date-block";
        const calendar = document.createElement("img");
        calendar.src = "/assets/library/svg/icons/calendar.svg";
        calendar.alt = "";
        calendar.setAttribute("aria-hidden", "true");
        const dateText = document.createElement("strong");
        dateText.textContent = slot.procurement_date;
        const dateLabel = document.createElement("span");
        dateLabel.className = "schedule-label";
        dateLabel.textContent = "Procurement date";
        const dateCopy = document.createElement("div");
        dateCopy.append(dateLabel, dateText);
        dateBlock.append(calendar, dateCopy);
        const status = document.createElement("span");
        status.className = "schedule-status";
        status.textContent = "Available";
        header.append(dateBlock, status);
        const body = document.createElement("div");
        body.className = "schedule-card-body";
        const mainInfo = document.createElement("div");
        mainInfo.className = "schedule-main-info";
        const scheduleLabel = document.createElement("span");
        scheduleLabel.className = "schedule-label";
        scheduleLabel.textContent = "Schedule";
        mainInfo.append(scheduleLabel, title);
        body.append(mainInfo, details);
        addDetail("Crop Type", `${slot.crop_name}${slot.crop_variety ? ` · ${slot.crop_variety}` : ""}`);
        addDetail("Procurement date", slot.procurement_date);
        addDetail("Required Quantity", quantity(slot.required_quantity));
        addDetail("Centre", slot.centre_name);
        addDetail("Available quantity", quantity(slot.remaining_quantity));
        const footer = document.createElement("footer");
        footer.className = "schedule-card-footer";
        const time = document.createElement("span");
        time.className = "schedule-slot-ref";
        time.textContent = `${slot.start_time || "Daily slot"}${slot.end_time ? ` – ${slot.end_time}` : ""}`;
        const bookLink = document.createElement("a");
        bookLink.className = "schedule-book-button";
        bookLink.href = `/farmer/schedule/${encodeURIComponent(slot.id)}/book?submission_id=${encodeURIComponent(submissionId)}`;
        bookLink.textContent = "Book this slot →";
        footer.append(time, bookLink);
        card.append(header, body, footer);
        fragment.append(card);
      });
      schedulePanel.insertBefore(fragment, emptyState);
    };
    document.querySelector("[data-farmer-schedules]")?.addEventListener("harvestlink:farmer-schedules-render", (event) => {
      const slots = Array.isArray(event.detail?.slots) ? event.detail.slots : [];
      console.info("[Farmer Schedule Realtime] Schedule render event received", { scheduleCount: slots.length });
      renderSlots(slots);
      console.info("[Farmer Schedule Realtime] Schedule cards rendered", {
        cardCount: schedulePanel?.querySelectorAll("[data-live-schedule-card]").length || 0,
      });
    });
    const setLoading = (loading, message) => {
      requestInFlight = loading;
      preferredScheduleDate.disabled = loading;
      if (cropSelect) cropSelect.disabled = loading;
      if (dateStatus) {
        dateStatus.hidden = !loading;
        if (message) dateStatus.textContent = message;
      }
    };

    preferredScheduleDate.addEventListener("change", async () => {
      if (requestInFlight || !preferredScheduleDate.value) return;
      const requestSequence = ++dateRequestSequence;
      setLoading(true, "Checking published schedules…");
      renderSlots([]);
      try {
        window.HarvestFarmerCache?.invalidate("schedules:*");
        const response = await fetch(preferredScheduleDate.dataset.preferredDateUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": preferredScheduleDate.dataset.csrfToken || "",
          },
          body: JSON.stringify({ preferred_date: preferredScheduleDate.value }),
        });
        const payload = await response.json();
        if (requestSequence !== dateRequestSequence) return;
        if (!response.ok) throw new Error(payload.error || "Could not update the preferred date.");
        if (payload.preferred_date) preferredScheduleDate.value = payload.preferred_date;
        window.HarvestFarmerCache?.invalidate("schedules:*");
        renderCropOptions(payload.crop_options, payload.selected_crop);
        renderSlots(payload.slots || []);
        if (dateStatus) {
          dateStatus.hidden = false;
          dateStatus.textContent = payload.slots?.length ? "Preferred date saved. Schedules updated." : "No procurement schedules available for this date.";
        }
        document.dispatchEvent(new CustomEvent("harvestlink:farmer-schedules-filtered"));
      } catch (error) {
        if (dateStatus) {
          dateStatus.hidden = false;
          dateStatus.textContent = error.message || "Could not update the preferred date.";
        }
      } finally {
        setLoading(false);
      }
    });

    cropSelect?.addEventListener("change", async () => {
      if (requestInFlight || !cropSelect.value || !preferredScheduleDate.value) return;
      const requestSequence = ++dateRequestSequence;
      const selectedCrop = cropSelect.value;
      setLoading(true, "Loading available schedules…");
      try {
        const params = new URLSearchParams({
          preferred_date: preferredScheduleDate.value,
          crop_name: selectedCrop,
          submission_id: submissionId,
        });
        const key = `schedules:${submissionId}:${preferredScheduleDate.value}:${selectedCrop}`;
        window.HarvestFarmerCache?.invalidate(key);
        const payload = await window.HarvestFarmerCache.load(key, async () => {
          return window.HarvestFarmerCache.requestJSON(`/farmer/api/schedules?${params}`);
        }, {
          ttl: 15000,
          onRefresh: (fresh) => {
            if (requestSequence === dateRequestSequence && cropSelect.value === selectedCrop) renderSlots(fresh.slots || []);
          },
        });
        if (requestSequence !== dateRequestSequence) return;
        renderSlots(payload.slots || []);
        if (dateStatus) {
          dateStatus.hidden = false;
          dateStatus.textContent = payload.slots?.length ? "Schedules updated." : "No procurement schedules available for this date.";
        }
        document.dispatchEvent(new CustomEvent("harvestlink:farmer-schedules-filtered"));
      } catch (error) {
        if (dateStatus) {
          dateStatus.hidden = false;
          dateStatus.textContent = error.message || "Could not load schedules for this crop.";
        }
      } finally {
        setLoading(false);
      }
    });
  }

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
    const preferredDate = cropForm.querySelector('[name="preferred_date"]');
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