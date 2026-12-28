import {
  getQueueRealtimeClient,
  getQueueRealtimeConfigStatus
} from "../chunk-3TUACMQC.js";

// HarvestLink/static/js/farmer-queue-realtime.js
(() => {
  const root = document.querySelector("[data-farmer-queue-tracking]");
  if (!root) return;
  const bookingRef = root.dataset.bookingRef;
  const statusNode = root.querySelector("[data-queue-live-status]");
  function setConnectionState(connected) {
    if (!statusNode) return;
    statusNode.textContent = connected ? "Live updates connected" : "Reconnecting to live updates\u2026";
    statusNode.dataset.connected = String(connected);
    statusNode.dataset.realtimeState = connected ? "connected" : "reconnecting";
    statusNode.hidden = connected;
  }
  const realtime = getQueueRealtimeClient();
  if (!realtime) {
    setConnectionState(false);
    console.warn("HarvestLink Farmer Queue Realtime is not configured.", getQueueRealtimeConfigStatus());
    return;
  }
  if (root.dataset.realtimeAttached === "true") return;
  root.dataset.realtimeAttached = "true";
  let channel;
  let refreshTimer;
  let inFlight = false;
  let retryDelay = 1e3;
  let stopped = false;
  let hasSubscribed = false;
  let reauthTimer;
  let refreshPending = false;
  let fallbackTimer;
  let retryTimer;
  let fallbackInProgress = false;
  function setText(node, value) {
    if (!node) return;
    if (typeof node.replaceChildren === "function") {
      node.replaceChildren(document.createTextNode(value == null ? "" : String(value)));
    } else {
      node.textContent = value == null ? "" : value;
    }
  }
  function syncQueueFields(booking) {
    const positionSection = root.querySelector("[data-live-queue-position-section]");
    if (positionSection) {
      positionSection.position = booking.queue_position ?? "\u2014";
      positionSection.ahead = booking.ahead;
      positionSection.wait = booking.waiting_time || "Waiting time unavailable";
      positionSection.queueStatus = booking.queue_status || "";
    }
    root.querySelectorAll("[data-live-queue-position]").forEach((node) => setText(node, booking.queue_position ?? "\u2014"));
    root.querySelectorAll("[data-live-queue-ahead]").forEach((node) => setText(node, booking.ahead));
    root.querySelectorAll("[data-live-queue-wait]").forEach((node) => setText(node, booking.waiting_time || "Waiting time unavailable"));
    root.querySelectorAll("[data-live-queue-status]").forEach((node) => setText(node, booking.queue_status || booking.procurement_status || "Awaiting token check-in"));
    const explainer = root.querySelector("[data-live-queue-explainer]");
    if (explainer) {
      explainer.textContent = ["Called", "In Service"].includes(booking.queue_status) ? "The centre is serving your turn. Please stay nearby and follow staff instructions." : booking.queue_status === "Waiting" ? "Your check-in is recorded. We\u2019ll keep your position and estimate up to date." : "Your queue status has changed. Check with centre staff if you need help.";
    }
    const progressFill = root.querySelector("[data-queue-progress-fill]");
    if (progressFill && Number(booking.queue_position) > 0) {
      const progress = Math.max(12, Math.min(100, 100 / Number(booking.queue_position)));
      progressFill.style.setProperty("--queue-progress", `${progress}%`);
    }
  }
  function appendCompletedMessage(completedMessage) {
    const statusCard = root.querySelector(".current-status-card") || root.querySelector(".queue-live-heading")?.nextElementSibling;
    if (statusCard && typeof statusCard.after === "function") {
      statusCard.after(completedMessage);
      return;
    }
    const liveCard = root.querySelector(".queue-live-card");
    if (liveCard && typeof liveCard.append === "function") {
      liveCard.append(completedMessage);
    }
  }
  async function refreshQueue() {
    if (stopped) return;
    if (inFlight) {
      refreshPending = true;
      return;
    }
    inFlight = true;
    try {
      const currentBookingRef = root.dataset.bookingRef || bookingRef;
      const endpoint = currentBookingRef ? `/farmer/api/queue-tracking/${encodeURIComponent(currentBookingRef)}` : "/farmer/api/queue-tracking";
      const response = await fetch(endpoint, {
        headers: { Accept: "application/json" },
        credentials: "same-origin",
        cache: "no-store"
      });
      if (response.status === 401 || response.status === 404) {
        if (response.status === 404 && !currentBookingRef) {
          setConnectionState(false);
          const emptyHeading = root.querySelector("[data-live-queue-not-joined] h3");
          if (emptyHeading) emptyHeading.textContent = "No active booking found";
          root.querySelectorAll("[data-live-queue-status]").forEach((node) => {
            node.textContent = "Queue tracking will appear after an approved booking and token are available.";
          });
          if (!root.querySelector("[data-live-queue-not-joined]")) {
            const section = document.createElement("section");
            section.dataset.liveQueueNotJoined = "";
            section.className = "queue-not-joined";
            section.innerHTML = '<span class="queue-checkin-icon" aria-hidden="true">\u2316</span><div><h3>No active booking found</h3><p>Queue tracking will appear here after you have an approved booking and digital token.</p></div>';
            root.querySelector(".queue-live-card")?.append(section);
          }
          return;
        }
        stop();
        return;
      }
      if (!response.ok) throw new Error("Queue refresh failed");
      const booking = await response.json();
      const previousPosition = root.dataset.queuePosition || "";
      const previousStatus = root.dataset.queueStatus || "";
      root.dataset.bookingId = booking.booking_id;
      root.dataset.bookingRef = booking.public_ref;
      root.dataset.queuePosition = booking.queue_position ?? "";
      root.dataset.queueStatus = booking.queue_status || "";
      root.dataset.rescheduleAllowed = booking.reschedule_allowed ? "true" : "false";
      root.querySelector("[data-live-crop]")?.replaceChildren(document.createTextNode(booking.crop_name || "Crop"));
      root.querySelector("[data-live-token]")?.replaceChildren(document.createTextNode(booking.token_number || "Not generated"));
      const approved = booking.approved_quantity_display ? `${booking.approved_quantity_display} ${booking.quantity_unit || ""}`.trim() : "\u2014";
      root.querySelector("[data-live-approved]")?.replaceChildren(document.createTextNode(approved));
      root.querySelector("[data-live-date]")?.replaceChildren(document.createTextNode(booking.procurement_date || "\u2014"));
      root.querySelector("[data-live-centre]")?.replaceChildren(document.createTextNode(booking.centre_name || "\u2014"));
      const queueBadge = root.querySelector("[data-live-queue-badge]");
      if (queueBadge) {
        const status = booking.queue_status || (booking.queue_joined ? "Waiting" : "Not checked in");
        queueBadge.textContent = status;
        queueBadge.className = `queue-state-badge queue-state-${String(status).toLowerCase().replace(/\s+/g, "-")}`;
      }
      const rescheduleLink = root.querySelector("[data-reschedule-link]");
      if (rescheduleLink && booking.reschedule_allowed === false) rescheduleLink.remove();
      root.querySelector("[data-queue-reschedule-locked]")?.remove();
      if (booking.reschedule_allowed === false && booking.public_ref) {
        const notice = document.createElement("p");
        notice.className = "queue-reschedule-locked";
        notice.dataset.queueRescheduleLocked = "";
        notice.textContent = "Rescheduling is unavailable after queue check-in.";
        root.querySelector(".queue-page-content")?.append(notice);
      }
      if (booking.queue_status === "Completed" || booking.queue_completed) {
        root.querySelector("[data-live-queue-position-section]")?.remove();
        root.querySelector("[data-live-queue-not-joined]")?.remove();
        root.querySelector("[data-live-queue-procurement-status]")?.remove();
        let completedMessage = root.querySelector("[data-live-queue-completed]");
        if (!completedMessage) {
          completedMessage = document.createElement("section");
          completedMessage.dataset.liveQueueCompleted = "";
          completedMessage.className = "queue-completed-message";
          completedMessage.innerHTML = '<span class="booking-status completed">Procurement Completed</span><h2>Procurement Completed</h2><p>This booking has been completed at the procurement centre.</p>';
          appendCompletedMessage(completedMessage);
        }
        stop();
        return;
      }
      root.querySelector("[data-live-queue-position-section]")?.classList?.add?.("queue-progress-active");
      syncQueueFields(booking);
      const positionSection = root.querySelector("[data-live-queue-position-section]");
      const notJoinedSection = root.querySelector("[data-live-queue-not-joined]");
      if (booking.queue_joined && !positionSection) {
        const section = document.createElement("section");
        section.dataset.liveQueuePositionSection = "";
        section.className = "queue-progress-state queue-progress-active";
        section.innerHTML = '<div class="queue-position-summary"><div class="queue-position-ring"><span data-live-queue-position></span><small>POSITION</small></div><div class="queue-position-copy"><span class="queue-copy-label">Your place in line</span><strong data-live-queue-copy></strong><span><b data-live-queue-ahead></b> farmer(s) ahead</span></div></div><div class="queue-progress-track" role="progressbar" aria-label="Your queue position"><span data-queue-progress-fill></span></div><div class="queue-wait-panel"><span class="queue-wait-icon" aria-hidden="true"><img src="/assets/library/svg/icons/clock.svg" alt=""></span><div><small>Estimated waiting time</small><strong data-live-queue-wait></strong></div></div><p class="queue-status-explainer" data-live-queue-explainer></p>';
        notJoinedSection?.replaceWith(section);
        if (!notJoinedSection) root.querySelector(".queue-live-heading")?.after(section);
        section.querySelector("[data-live-queue-position]").textContent = booking.queue_position ?? "\u2014";
        section.querySelector("[data-live-queue-copy]")?.replaceChildren(document.createTextNode(Number(booking.queue_position) === 1 ? "You are next" : "Queue is moving"));
        section.querySelector("[data-live-queue-ahead]").textContent = booking.ahead;
        section.querySelector("[data-live-queue-wait]").textContent = booking.waiting_time || "Waiting time unavailable";
        section.querySelector("[data-live-queue-explainer]").textContent = booking.queue_status === "Waiting" ? "Your check-in is recorded. We\u2019ll keep your position and estimate up to date." : "The centre is serving your turn. Please stay nearby and follow staff instructions.";
        section.querySelector("[data-queue-progress-fill]").style.setProperty("--queue-progress", `${Math.max(12, Math.min(100, 100 / Number(booking.queue_position || 1)))}%`);
        syncQueueFields(booking);
        root.querySelector("[data-live-queue-not-joined]")?.remove();
      } else if (!booking.queue_joined && positionSection) {
        const section = document.createElement("section");
        section.dataset.liveQueueNotJoined = "";
        section.className = "queue-not-joined";
        section.innerHTML = '<span class="queue-checkin-icon" aria-hidden="true">\u2316</span><div><h3>Waiting for centre check-in</h3><p>Your queue position and estimated waiting time will appear after the procurement centre scans your token at arrival.</p></div>';
        positionSection.replaceWith(section);
      }
    } catch (error) {
      setConnectionState(false);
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
    refreshTimer = setTimeout(() => refreshQueue(), 100);
  }
  function startFallback() {
    clearInterval(fallbackTimer);
    fallbackTimer = setInterval(() => {
      if (!document.hidden && !fallbackInProgress) {
        fallbackInProgress = true;
        refreshQueue().finally(() => {
          fallbackInProgress = false;
        });
      }
    }, 1e4);
  }
  function subscribe() {
    if (stopped || document.hidden || !root.dataset.bookingId) return;
    if (channel) realtime.removeChannel(channel);
    clearTimeout(reauthTimer);
    reauthTimer = setTimeout(() => {
      if (document.hidden || stopped) return;
      renewToken();
    }, 40 * 60 * 1e3);
    channel = realtime.channel(`farmer-queue-${root.dataset.bookingId}-${crypto.randomUUID()}`).on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "queue_entries",
      filter: `booking_id=eq.${Number(root.dataset.bookingId)}`
    }, (payload) => {
      const row = payload.new?.booking_id ? payload.new : payload.old;
      if (row?.booking_id && (!root.dataset.bookingId || String(row.booking_id) === String(root.dataset.bookingId))) scheduleRefresh();
    }).subscribe((state) => {
      if (state === "SUBSCRIBED") console.info("HarvestLink Farmer Queue Realtime connected.");
      else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(state)) {
        console.error("HarvestLink Farmer Queue Realtime subscription issue.", state);
      }
      if (state === "SUBSCRIBED") {
        retryDelay = 1e3;
        clearTimeout(reauthTimer);
        reauthTimer = setTimeout(renewToken, 40 * 60 * 1e3);
        setConnectionState(true);
        startFallback();
        if (hasSubscribed) scheduleRefresh();
        hasSubscribed = true;
      } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(state)) {
        setConnectionState(false);
        clearTimeout(reauthTimer);
        startFallback();
        if (!stopped) {
          clearTimeout(retryTimer);
          retryTimer = setTimeout(subscribe, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 3e4);
        }
      }
    });
  }
  function renewToken() {
    fetch("/farmer/api/queue-realtime-token", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" }
    }).then((response) => response.ok ? response.json() : null).then((payload) => {
      if (!payload?.token || stopped) throw new Error("Realtime authorization renewal failed");
      realtime.realtime.setAuth(payload.token);
      if (channel) realtime.removeChannel(channel);
      channel = null;
      retryDelay = 1e3;
      subscribe();
    }).catch(() => {
      setConnectionState(false);
      reauthTimer = setTimeout(renewToken, 3e4);
    });
  }
  function stop() {
    stopped = true;
    clearTimeout(reauthTimer);
    clearTimeout(retryTimer);
    clearTimeout(refreshTimer);
    clearInterval(fallbackTimer);
    if (channel) realtime.removeChannel(channel);
    root.dataset.realtimeAttached = "false";
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(retryTimer);
      clearTimeout(reauthTimer);
      clearInterval(fallbackTimer);
      if (channel) realtime.removeChannel(channel);
      channel = null;
    } else if (!channel && !stopped) {
      subscribe();
      scheduleRefresh();
    }
  });
  window.addEventListener("pagehide", stop, { once: true });
  if (!root.dataset.bookingId) {
    refreshQueue().then(() => {
      subscribe();
    });
  } else {
    subscribe();
  }
})();
