import {
  getQueueRealtimeClient,
  getQueueRealtimeConfigStatus
} from "../../chunk-3TUACMQC.js";

// HarvestLink/static/procurement_center/js/admin-bookings-realtime.js
(() => {
  const root = document.querySelector("[data-admin-bookings-live]");
  if (!root || root.dataset.realtimeAttached === "true") return;
  root.dataset.realtimeAttached = "true";
  const realtime = getQueueRealtimeClient();
  let channel = null;
  let stopped = false;
  let retryDelay = 1e3;
  let retryTimer = null;
  let reauthTimer = null;
  let fallbackTimer = null;
  let refreshTimer = null;
  let refreshInFlight = false;
  let refreshPending = false;
  function refreshBookingRows() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(async () => {
      if (stopped || document.hidden) return;
      if (refreshInFlight) {
        refreshPending = true;
        return;
      }
      refreshInFlight = true;
      try {
        window.HarvestAdminCache.invalidate("bookings");
        if (window.HarvestAdminBookingsRealtimeRefresh) {
          await window.HarvestAdminBookingsRealtimeRefresh();
        } else if (!stopped) {
          refreshTimer = setTimeout(refreshBookingRows, 500);
        }
      } catch (error) {
        console.warn("HarvestLink Admin booking refresh failed.", error);
      } finally {
        refreshInFlight = false;
        if (refreshPending) {
          refreshPending = false;
          refreshBookingRows();
        }
      }
    }, 150);
  }
  function startFallback() {
    clearInterval(fallbackTimer);
    fallbackTimer = setInterval(() => {
      if (!document.hidden) refreshBookingRows();
    }, 15e3);
  }
  async function renewToken() {
    if (stopped || document.hidden || !realtime) return;
    try {
      const response = await fetch("/procurement-center/api/queue-realtime-token", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" }
      });
      if (!response.ok) throw new Error("Realtime authorization renewal failed");
      const payload = await response.json();
      if (!payload.token || stopped) throw new Error("Realtime authorization renewal failed");
      realtime.realtime.setAuth(payload.token);
      subscribe();
    } catch (error) {
      reauthTimer = setTimeout(renewToken, 3e4);
    }
  }
  function subscribe() {
    if (stopped || document.hidden || !realtime) return;
    if (channel) realtime.removeChannel(channel);
    channel = realtime.channel(`admin-bookings-${root.dataset.centreId}-${crypto.randomUUID()}`).on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "procurement_bookings",
      select: ["id", "schedule_id", "booking_request_status"]
    }, refreshBookingRows).on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "procurement_bookings",
      select: ["id", "schedule_id", "booking_request_status"]
    }, refreshBookingRows).subscribe((state) => {
      if (state === "SUBSCRIBED") {
        retryDelay = 1e3;
        clearTimeout(retryTimer);
        clearTimeout(reauthTimer);
        reauthTimer = setTimeout(renewToken, 40 * 60 * 1e3);
        refreshBookingRows();
        startFallback();
      } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(state)) {
        clearTimeout(reauthTimer);
        clearTimeout(retryTimer);
        if (!stopped && !document.hidden) {
          retryTimer = setTimeout(subscribe, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 3e4);
        }
        startFallback();
      }
    });
  }
  function stop() {
    stopped = true;
    clearTimeout(refreshTimer);
    clearTimeout(retryTimer);
    clearTimeout(reauthTimer);
    clearInterval(fallbackTimer);
    if (channel && realtime) realtime.removeChannel(channel);
    channel = null;
    root.dataset.realtimeAttached = "false";
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(retryTimer);
      clearTimeout(reauthTimer);
      clearInterval(fallbackTimer);
      if (channel && realtime) realtime.removeChannel(channel);
      channel = null;
    } else {
      if (realtime && !channel) subscribe();
      refreshBookingRows();
      startFallback();
    }
  });
  window.addEventListener("pagehide", stop, { once: true });
  if (!realtime) {
    console.warn("HarvestLink Admin booking Realtime is not configured.", getQueueRealtimeConfigStatus());
    startFallback();
  } else {
    subscribe();
  }
})();
