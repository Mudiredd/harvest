import { getQueueRealtimeClient, getQueueRealtimeConfigStatus } from "../../js/supabase-queue-client.js";

(() => {
  const root = document.querySelector("[data-admin-queue-live]");
  if (!root) return;

  const liveStatus = document.querySelector("[data-admin-queue-live-status]");
  function setConnectionState(connected) {
    if (!liveStatus) return;
    liveStatus.hidden = connected;
    liveStatus.dataset.realtimeState = connected ? "connected" : "reconnecting";
    liveStatus.textContent = connected
      ? "Live updates connected"
      : "Live updates reconnecting; queue is syncing periodically.";
  }

  const realtime = getQueueRealtimeClient();
  if (!realtime) {
    setConnectionState(false);
    console.warn("HarvestLink Admin Queue Realtime is not configured.", getQueueRealtimeConfigStatus());
    return;
  }

  if (root.dataset.realtimeAttached === "true") return;
  root.dataset.realtimeAttached = "true";

  const dateInput = document.querySelector("#queue-date");
  let channel;
  let refreshTimer;
  let retryDelay = 1000;
  let stopped = false;
  let reauthTimer;
  let retryTimer;
  let fallbackTimer;

  function refreshVisibleQueue() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (!document.hidden && dateInput?.value) window.harvestlinkRefreshQueue?.();
    }, 150);
  }

  function subscribe() {
    if (stopped || document.hidden) return;
    if (channel) realtime.removeChannel(channel);
    clearTimeout(reauthTimer);
    channel = realtime.channel(`admin-queue-${root.dataset.centreId}-${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "queue_entries",
        filter: `centre_id=eq.${Number(root.dataset.centreId)}`,
      }, () => {
        // Refresh the currently selected date only. The authenticated Flask API
        // remains the source of truth and enforces the Admin's centre scope.
        if (dateInput?.value) refreshVisibleQueue();
      })
      .subscribe((state) => {
        if (state === "SUBSCRIBED") console.info("HarvestLink Admin Queue Realtime connected.");
        else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(state)) {
          console.error("HarvestLink Admin Queue Realtime subscription issue.", state);
        }
        if (state === "SUBSCRIBED") {
          retryDelay = 1000;
          clearTimeout(retryTimer);
          clearInterval(fallbackTimer);
          clearTimeout(reauthTimer);
          reauthTimer = setTimeout(renewToken, 40 * 60 * 1000);
          refreshVisibleQueue();
          setConnectionState(true);
        } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(state)) {
          setConnectionState(false);
          clearTimeout(reauthTimer);
          clearInterval(fallbackTimer);
          fallbackTimer = setInterval(() => {
            if (!document.hidden) window.harvestlinkRefreshQueue?.();
          }, 30000);
          if (!stopped) {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(subscribe, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 30000);
          }
        }
      });
  }

  function renewToken() {
    if (document.hidden || stopped) return;
    fetch("/procurement-center/api/queue-realtime-token", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
      .then((response) => {
        if (!response.ok) throw new Error("Realtime authorization renewal failed");
        return response.json();
      })
      .then((payload) => {
        if (!payload?.token || stopped) return;
        realtime.realtime.setAuth(payload.token);
        subscribe();
      })
      .catch(() => {
        reauthTimer = setTimeout(renewToken, 30000);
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
    }
  });
  window.addEventListener("pagehide", stop, { once: true });
  subscribe();
})();
