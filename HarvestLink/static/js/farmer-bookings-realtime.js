import { getQueueRealtimeClient } from "./supabase-queue-client.js";

(() => {
  const root = document.querySelector("[data-farmer-bookings]");
  if (!root || root.dataset.realtimeAttached === "true") return;

  const realtime = getQueueRealtimeClient();
  if (!realtime) return;
  root.dataset.realtimeAttached = "true";

  const activeList = root.querySelector("[data-active-bookings]");
  const attentionList = root.querySelector("[data-attention-bookings]");
  const attentionSection = root.querySelector("[data-attention-bookings-section]");
  const completedList = root.querySelector("[data-completed-bookings]");
  const completedSection = root.querySelector("[data-completed-bookings-section]");
  const activeCount = root.querySelector("[data-active-booking-count]");
  const attentionCount = root.querySelector("[data-attention-booking-count]");
  const completedCount = root.querySelector("[data-completed-booking-count]");
  const overviewCounts = root.querySelectorAll(".booking-summary strong");
  let channel;
  let refreshTimer;
  let retryTimer;
  let reauthTimer;
  let inFlight = false;
  let refreshPending = false;
  let stopped = false;
  let retryDelay = 1000;
  let fallbackTimer;

  function makeText(tag, text) {
    const element = document.createElement(tag);
    element.textContent = text == null ? "" : String(text);
    return element;
  }

  function makeCard(booking, completed) {
    const card = document.createElement("article");
    const statusKey = completed ? "completed" : booking.booking_status_key || "pending";
    card.className = `mobile-booking-card booking-card booking-card--${statusKey}${completed ? " completed-booking-card" : ""}`;
    card.dataset.bookingRef = booking.public_ref;
    const heading = document.createElement("div");
    heading.className = "booking-card-heading";
    const cropMark = makeText("div", completed ? "✓" : "🌾");
    cropMark.className = `booking-crop-mark${completed ? " booking-crop-mark--complete" : ""}`;
    cropMark.setAttribute("aria-hidden", "true");
    const title = document.createElement("div");
    title.className = "booking-title";
    title.append(makeText("h3", booking.crop_name));
    title.append(makeText("p", booking.crop_variety || "Standard variety"));
    const statusText = completed ? "Completed" : booking.booking_status_label || "Pending";
    const badge = makeText("span", "");
    badge.className = `booking-status booking-status--${statusKey}`;
    const dot = document.createElement("span");
    dot.className = "booking-status-dot";
    dot.setAttribute("aria-hidden", "true");
    badge.append(dot, document.createTextNode(statusText));
    heading.append(cropMark, title, badge);
    card.append(heading);

    const reference = document.createElement("div");
    reference.className = "booking-reference";
    reference.append(makeText("span", "Booking reference"), makeText("strong", booking.public_ref));
    card.append(reference);

    const facts = document.createElement("dl");
    facts.className = "booking-facts";
    const quantityFact = (label, amount, approved = false, pending = false) => {
      const wrapper = document.createElement("div");
      wrapper.className = `booking-quantity-fact${approved ? " is-approved" : ""}`;
      wrapper.append(makeText("dt", label));
      const value = document.createElement("dd");
      if (pending) {
        value.append(makeText("span", "Pending"));
        value.lastElementChild.className = "booking-pending-value";
      } else {
        value.append(document.createTextNode(`${Number(amount || 0).toFixed(2)} `));
        value.append(makeText("small", booking.quantity_unit || "Quintal"));
      }
      wrapper.append(value);
      return wrapper;
    };
    facts.append(
      quantityFact("Requested", booking.requested_quantity),
      quantityFact("Approved", booking.approved_quantity, Boolean(booking.approved_quantity_confirmed), !booking.approved_quantity_confirmed),
    );
    for (const [label, value] of [["Procurement date", booking.procurement_date || "To be confirmed"], ["Centre", booking.centre_name || "To be confirmed"]]) {
      const wrapper = document.createElement("div");
      wrapper.append(makeText("dt", label), makeText("dd", value));
      facts.append(wrapper);
    }
    card.append(facts);

    let noteText = "";
    let noteClass = "";
    if (completed) {
      noteText = "Procurement Completed";
      noteClass = "booking-note--completed";
    } else if (booking.rejection_reason) {
      noteText = booking.rejection_reason;
      noteClass = "booking-note--rejected";
    } else if (booking.queue_active) {
      noteText = [booking.queue_status === "Called" || booking.queue_status === "In Service" ? "Your turn is being served" : `${Math.max(0, Number(booking.queue_position || 0) - 1)} ahead`, booking.waiting_time, booking.token_number ? `Token ${booking.token_number}` : ""].filter(Boolean).join(" · ");
      noteClass = "booking-note--queue";
    } else if (statusKey === "pending") {
      noteText = "The centre will review your request. Check back here for updates.";
      noteClass = "booking-note--pending";
    } else if (statusKey === "approved") {
      noteText = `${booking.token_number ? `Token ${booking.token_number} · ` : ""}Ready for centre check-in.`;
      noteClass = "booking-note--approved";
    }
    if (noteText) {
      const note = makeText("p", noteText);
      note.className = `booking-note ${noteClass}`;
      card.append(note);
    }

    const actions = document.createElement("div");
    actions.className = "booking-card-actions";
    const link = document.createElement("a");
    const requestStatus = ["pending", "rejected"].includes(statusKey);
    link.className = `booking-action ${completed || statusKey === "rejected" || statusKey === "cancelled" ? "booking-action--secondary" : "booking-action--primary"}`;
    link.href = requestStatus
      ? `/farmer/bookings/${encodeURIComponent(booking.public_ref)}/request`
      : `/farmer/bookings/${encodeURIComponent(booking.public_ref)}/queue`;
    link.append(document.createTextNode(completed || statusKey === "rejected" || statusKey === "cancelled" ? "View booking details " : requestStatus ? "View request status " : "Track booking "));
    link.append(makeText("span", "→"));
    link.lastElementChild.setAttribute("aria-hidden", "true");
    actions.append(link);
    card.append(actions);
    return card;
  }
  function renderBookings(bookings) {
    if (!activeList || !attentionList || !completedList) return;
    const active = [];
    const attention = [];
    const completed = [];
    for (const booking of bookings) {
      if (booking.queue_completed || booking.queue_status === "Completed" || booking.booking_status_key === "completed") completed.push(booking);
      else if (["rejected", "cancelled"].includes(booking.booking_status_key)) attention.push(booking);
      else active.push(booking);
    }
    activeList.replaceChildren(...active.map((booking) => makeCard(booking, false)));
    attentionList.replaceChildren(...attention.map((booking) => makeCard(booking, false)));
    completedList.replaceChildren(...completed.map((booking) => makeCard(booking, true)));
    if (!active.length) {
      const empty = document.createElement("div");
      empty.className = "mobile-empty-state";
      empty.append(makeText("h2", "No active or upcoming bookings"));
      empty.append(makeText("p", "New and approved bookings will appear here."));
      const link = makeText("a", "View schedules");
      link.className = "auth-submit";
      link.href = "/farmer/schedule";
      empty.append(link);
      activeList.append(empty);
    }
    if (activeCount) activeCount.textContent = String(active.length);
    if (attentionCount) attentionCount.textContent = String(attention.length);
    if (attentionSection) attentionSection.hidden = attention.length === 0;
    if (completedCount) completedCount.textContent = String(completed.length);
    if (overviewCounts[0]) overviewCounts[0].textContent = String(active.length);
    if (overviewCounts[1]) overviewCounts[1].textContent = String(attention.length);
    if (overviewCounts[2]) overviewCounts[2].textContent = String(completed.length);
    if (completedSection) completedSection.hidden = completed.length === 0;
  }

  async function fetchBookings() {
    return window.HarvestFarmerCache.requestJSON("/farmer/api/bookings");
  }

  function applyBookingSnapshot(payload) {
    renderBookings(Array.isArray(payload?.bookings) ? payload.bookings : []);
  }

  async function refresh({ refresh: forceRefresh = false } = {}) {
    if (stopped) return;
    if (inFlight) {
      refreshPending = true;
      return;
    }
    inFlight = true;
    try {
      await window.HarvestFarmerCache.loadPageData("bookings", fetchBookings, applyBookingSnapshot, {
        ttl: 10000,
        refresh: forceRefresh,
      });
    } catch (error) {
      console.warn("HarvestLink Farmer bookings refresh failed.", error);
    } finally {
      inFlight = false;
      if (refreshPending) {
        refreshPending = false;
        scheduleRefresh();
      }
    }
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh({ refresh: true }), 100);
  }

  function startFallback() {
    clearInterval(fallbackTimer);
    fallbackTimer = setInterval(() => {
      if (!document.hidden) {
        window.HarvestFarmerCache.invalidate("bookings");
        refresh({ refresh: true });
      }
    }, 10000);
  }

  function subscribe() {
    if (stopped || document.hidden) return;
    if (channel) realtime.removeChannel(channel);
    channel = realtime.channel(`farmer-bookings-${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "queue_entries",
      }, () => {
        window.HarvestFarmerCache.invalidate("bookings");
        refresh({ refresh: true });
      })
      .subscribe((state) => {
        if (state === "SUBSCRIBED") {
          retryDelay = 1000;
          clearTimeout(reauthTimer);
          reauthTimer = setTimeout(renewToken, 40 * 60 * 1000);
          startFallback();
        } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(state)) {
          startFallback();
          clearTimeout(retryTimer);
          retryTimer = setTimeout(subscribe, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 30000);
        }
      });
  }

  async function renewToken() {
    if (stopped || document.hidden) return;
    try {
      const response = await fetch("/farmer/api/queue-realtime-token", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Realtime authorization renewal failed");
      const payload = await response.json();
      if (!payload.token || stopped) throw new Error("Realtime authorization renewal failed");
      realtime.realtime.setAuth(payload.token);
      if (channel) realtime.removeChannel(channel);
      channel = null;
      subscribe();
    } catch {
      reauthTimer = setTimeout(renewToken, 30000);
    }
  }

  function stop() {
    stopped = true;
    clearTimeout(refreshTimer);
    clearTimeout(retryTimer);
    clearTimeout(reauthTimer);
    clearInterval(fallbackTimer);
    if (channel) realtime.removeChannel(channel);
    channel = null;
    root.dataset.realtimeAttached = "false";
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(retryTimer);
      clearTimeout(reauthTimer);
      clearInterval(fallbackTimer);
      if (channel) realtime.removeChannel(channel);
      channel = null;
    } else if (!stopped && !channel) {
      subscribe();
      scheduleRefresh();
    }
  });
  window.addEventListener("pagehide", stop, { once: true });
  subscribe();
  scheduleRefresh();
})();
