import { getQueueRealtimeClient, getQueueRealtimeConfigStatus } from "./supabase-queue-client.js";

(() => {
  const root = document.querySelector("[data-farmer-schedules]");
  if (!root || root.dataset.realtimeAttached === "true") return;

  const realtime = getQueueRealtimeClient();
  if (!realtime) {
    console.warn("HarvestLink Farmer schedule Realtime is not configured.", getQueueRealtimeConfigStatus());
  }
  root.dataset.realtimeAttached = "true";

  const dateInput = document.querySelector("[data-preferred-date-url]");
  const cropSelect = document.querySelector("[data-schedule-crop]");
  let channel = null;
  let stopped = false;
  let inFlight = false;
  let refreshPending = false;
  let retryDelay = 1000;
  let retryTimer = null;
  let refreshTimer = null;
  let reauthTimer = null;
  let fallbackTimer = null;
  let fallbackInFlight = false;

  function scheduleCacheKey(submissionId, date, crop) {
    return `schedules:${submissionId}:${date}:${crop}`;
  }

  function currentFilters() {
    return {
      submissionId: root.dataset.submissionId || "",
      date: dateInput?.value || root.dataset.scheduleDate || "",
      crop: cropSelect?.value || root.dataset.scheduleCrop || "",
    };
  }

  async function fetchScheduleSnapshot(submissionId, date, crop) {
    const params = new URLSearchParams({ preferred_date: date, crop_name: crop, submission_id: submissionId });
    return window.HarvestFarmerCache.requestJSON(`/farmer/api/schedules?${params}`);
  }

  async function refreshSchedules() {
    if (stopped || document.hidden) return;
    const { submissionId, date, crop } = currentFilters();
    if (!submissionId || !date || !crop) return;
    if (inFlight) {
      refreshPending = true;
      return;
    }
    inFlight = true;
    try {
      await window.HarvestFarmerCache.loadPageData(
        scheduleCacheKey(submissionId, date, crop),
        () => fetchScheduleSnapshot(submissionId, date, crop),
        (freshPayload) => {
          const filters = currentFilters();
          if (filters.submissionId === submissionId && filters.date === date && filters.crop === crop) {
            console.info("[Farmer Schedule Realtime] API schedules", (freshPayload.slots || []).map((slot) => ({
              id: slot.id,
              title: slot.schedule_title,
              date: slot.procurement_date,
              crop: slot.crop_name,
            })));
            root.dispatchEvent(new CustomEvent("harvestlink:farmer-schedules-render", { detail: { slots: freshPayload.slots || [] } }));
          }
        },
        {
          ttl: 15000,
        },
      );
    } catch (error) {
      console.warn("HarvestLink Farmer schedule refresh failed.", error);
    } finally {
      inFlight = false;
      if (refreshPending) {
        refreshPending = false;
        queueRefresh();
      }
    }
  }

  function queueRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refreshSchedules, 120);
  }

  async function renewToken() {
    const { submissionId, date, crop } = currentFilters();
    if (stopped || document.hidden || !realtime || !submissionId || !date || !crop) return;
    try {
      const params = new URLSearchParams({ submission_id: submissionId, preferred_date: date, crop_name: crop });
      const response = await fetch(`/farmer/api/schedule-realtime-token?${params}`, {
        credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Realtime authorization renewal failed");
      const payload = await response.json();
      if (!payload.token || stopped) throw new Error("Realtime authorization renewal failed");
      realtime.realtime.setAuth(payload.token);
      subscribe();
    } catch (error) {
      reauthTimer = setTimeout(renewToken, 30000);
    }
  }

  function subscribe() {
    if (stopped || document.hidden || !realtime) return;
    if (channel) realtime.removeChannel(channel);
    const { date, crop } = currentFilters();
    if (!date || !crop) return;
    const onScheduleChange = (payload) => {
        const row = payload.new && Object.keys(payload.new).length ? payload.new : payload.old;
        console.info("[Farmer Schedule Realtime] Schedule event received", {
          event: payload.eventType || payload.event || "unknown",
          date: row?.procurement_date,
          crop: row?.crop_name,
          publish_status: row?.publish_status,
          status: row?.status,
        });
        const matchesDate = Boolean(row) && String(row.procurement_date) === date;
        const matchesCrop = Boolean(row) && String(row.crop_name) === crop;
        const isPublished = row?.publish_status === "Published";
        const isOpen = row?.status === "Open";
        const passes = matchesDate && matchesCrop && isPublished && isOpen;
        console.info("[Farmer Schedule Realtime] Event filter result", {
          passes,
          matchesDate,
          matchesCrop,
          isPublished,
          isOpen,
          expectedDate: date,
          expectedCrop: crop,
        });
        if (!passes) return;
        window.HarvestFarmerCache?.invalidate(scheduleCacheKey(root.dataset.submissionId, date, crop));
        queueRefresh();
      };
    channel = realtime.channel(`farmer-schedules-${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "procurement_slot_schedules",
        select: ["id", "centre_id", "publish_status", "status", "procurement_date", "crop_name"],
      }, onScheduleChange)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "procurement_slot_schedules",
        select: ["id", "centre_id", "publish_status", "status", "procurement_date", "crop_name"],
      }, onScheduleChange)
      .subscribe((state) => {
        console.info("[Farmer Schedule Realtime] Channel status", state);
        if (state === "SUBSCRIBED") {
          retryDelay = 1000;
          clearTimeout(retryTimer);
          clearTimeout(reauthTimer);
          reauthTimer = setTimeout(renewToken, 40 * 60 * 1000);
          queueRefresh();
        } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(state)) {
          clearTimeout(reauthTimer);
          clearTimeout(retryTimer);
          if (!stopped && !document.hidden) {
            retryTimer = setTimeout(subscribe, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 30000);
          }
        }
      });
  }

  function startFallback() {
    clearInterval(fallbackTimer);
    console.info("[Farmer Schedule Realtime] 15-second fallback started");
    fallbackTimer = setInterval(() => {
      console.info("[Farmer Schedule Realtime] 15-second fallback tick", { pageVisible: !document.hidden });
      if (!document.hidden && !fallbackInFlight) {
        fallbackInFlight = true;
        const { submissionId, date, crop } = currentFilters();
        window.HarvestFarmerCache?.invalidate(scheduleCacheKey(submissionId, date, crop));
        refreshSchedules().finally(() => { fallbackInFlight = false; });
      }
    }, 15000);
  }

  function stop() {
    stopped = true;
    clearTimeout(retryTimer);
    clearTimeout(refreshTimer);
    clearTimeout(reauthTimer);
    clearInterval(fallbackTimer);
    if (channel && realtime) realtime.removeChannel(channel);
    channel = null;
    root.dataset.realtimeAttached = "false";
  }

  dateInput?.addEventListener("change", () => {
    root.dataset.scheduleDate = dateInput.value;
  });
  cropSelect?.addEventListener("change", () => {
    root.dataset.scheduleCrop = cropSelect.value;
  });
  document.addEventListener("harvestlink:farmer-schedules-filtered", () => {
    if (realtime) renewToken();
    queueRefresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(retryTimer);
      clearTimeout(reauthTimer);
      clearInterval(fallbackTimer);
      if (channel && realtime) realtime.removeChannel(channel);
      channel = null;
    } else {
      if (realtime && !channel) subscribe();
      queueRefresh();
      startFallback();
    }
  });
  window.addEventListener("pagehide", stop, { once: true });
  startFallback();
  if (realtime) subscribe();
  queueRefresh();
})();
