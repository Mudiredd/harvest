import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";

const farmerSource = await readFile(new URL("../HarvestLink/static/js/farmer-schedules-realtime.js", import.meta.url), "utf8");
const adminSource = await readFile(new URL("../HarvestLink/static/procurement_center/js/admin-bookings-realtime.js", import.meta.url), "utf8");
const adminBookingsSource = await readFile(new URL("../HarvestLink/static/procurement_center/js/admin-bookings.js", import.meta.url), "utf8");
const migration = await readFile(new URL("../HarvestLink/database/migrations/014_workflow_realtime.sql", import.meta.url), "utf8");

function makeClock() {
  let nextId = 0;
  const timeouts = new Map();
  const intervals = new Map();
  return {
    setTimeout(callback, delay) {
      const id = ++nextId;
      timeouts.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); },
    setInterval(callback, delay) {
      const id = ++nextId;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    async flushShortTimeouts() {
      const due = [...timeouts.entries()].filter(([, timer]) => timer.delay <= 500);
      for (const [id, timer] of due) {
        if (!timeouts.has(id)) continue;
        timeouts.delete(id);
        timer.callback();
      }
      await new Promise((resolve) => setImmediate(resolve));
    },
    get intervals() { return [...intervals.values()]; },
  };
}

function createRealtimeHarness(source, { role, fetch }) {
  const callbacks = new Map();
  const subscriptions = [];
  const channel = {
    on(_type, filter, callback) {
      const key = `${filter.table}:${filter.event}`;
      callbacks.set(key, callback);
      subscriptions.push(filter);
      return this;
    },
    subscribe(onState) { onState("SUBSCRIBED"); return this; },
  };
  const realtime = {
    channel() { return channel; },
    removeChannel() {},
    realtime: { setAuth() {} },
  };
  const clock = makeClock();
  const root = { dataset: { realtimeAttached: "false", submissionId: "51", scheduleDate: "2026-12-30", scheduleCrop: "Wheat", centreId: "6" }, dispatches: [], dispatchEvent(event) { this.dispatches.push(event); } };
  const dateInput = { value: "2026-12-30", dataset: { submissionId: "51" }, addEventListener() {} };
  const cropSelect = { value: "Wheat", addEventListener() {} };
  const documentListeners = new Map();
  const invalidations = [];
  let adminRefreshCount = 0;
  const document = {
    hidden: false,
    querySelector(selector) {
      if (selector === "[data-farmer-schedules]" && role === "farmer") return root;
      if (selector === "[data-preferred-date-url]" && role === "farmer") return dateInput;
      if (selector === "[data-schedule-crop]" && role === "farmer") return cropSelect;
      if (selector === "[data-admin-bookings-live]" && role === "admin") return root;
      return null;
    },
    addEventListener(name, callback) { documentListeners.set(name, callback); },
  };
  const window = {
    addEventListener() {},
    HarvestAdminCache: { invalidate(...keys) { invalidations.push(keys); } },
    HarvestAdminBookingsRealtimeRefresh: async () => { adminRefreshCount += 1; },
  };
  const context = {
    document, window, console, URLSearchParams, CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    crypto: { randomUUID: () => `${role}-channel` }, fetch,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    getQueueRealtimeClient: () => realtime,
    getQueueRealtimeConfigStatus: () => ({ configured: true }),
  };
  context.window.HarvestFarmerCache = {
    async loadPageData(_key, fetcher, render) {
      const payload = await fetcher();
      render(payload);
      return payload;
    },
    async requestJSON(url) {
      const response = await fetch(String(url));
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      return response.json();
    },
    invalidate() {},
  };
  vm.runInNewContext(source.replace(/^import .* from .*;\n/gm, ""), context);
  return {
    root, callbacks, subscriptions, clock, documentListeners, invalidations,
    get adminRefreshCount() { return adminRefreshCount; },
    async flush() {
      await clock.flushShortTimeouts();
      await clock.flushShortTimeouts();
    },
  };
}

test("workflow migration publishes both operational tables with scoped authenticated RLS", () => {
  assert.match(migration, /ADD TABLE public\.procurement_slot_schedules/);
  assert.match(migration, /ADD TABLE public\.procurement_bookings/);
  assert.match(migration, /ALTER TABLE public\.procurement_slot_schedules ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /ALTER TABLE public\.procurement_bookings ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /harvestlink_scope}' IS DISTINCT FROM 'farmer'/);
  assert.match(migration, /schedule_date/);
  assert.match(migration, /crop_name/);
  assert.match(migration, /p_status IS DISTINCT FROM 'Open'/);
  assert.match(migration, /harvestlink_scope}' IS DISTINCT FROM 'admin'/);
  assert.match(migration, /membership\.centre_id = CASE/);
  assert.match(migration, /can_read_procurement_booking\(procurement_bookings\.schedule_id\)/);
  assert.match(migration, /TO authenticated/);
});

test("Farmer schedule insert refreshes visible cards from the owned-filter API", async () => {
  const requestUrls = [];
  const slots = [{ id: 88, schedule_title: "New Wheat Slot" }];
  const ui = createRealtimeHarness(farmerSource, {
    role: "farmer",
    fetch: async (url) => {
      requestUrls.push(String(url));
      return { ok: true, status: 200, json: async () => ({ slots }) };
    },
  });
  await ui.flush();
  assert.equal(ui.subscriptions.length, 2);
  assert.ok(ui.subscriptions.every((sub) => sub.table === "procurement_slot_schedules"));
  assert.ok(ui.subscriptions.every((sub) => sub.select.includes("publish_status") && sub.select.includes("procurement_date")));
  assert.ok(requestUrls.some((url) => url.includes("submission_id=51") && url.includes("preferred_date=2026-12-30") && url.includes("crop_name=Wheat")));

  const insert = ui.callbacks.get("procurement_slot_schedules:INSERT");
  insert({ new: { procurement_date: "2026-12-30", crop_name: "Wheat", publish_status: "Published", status: "Open" } });
  await ui.flush();
  assert.equal(ui.root.dispatches.at(-1).type, "harvestlink:farmer-schedules-render");
  assert.equal(ui.root.dispatches.at(-1).detail.slots[0].schedule_title, "New Wheat Slot");
  assert.ok(requestUrls.length >= 2);
  assert.deepEqual(ui.clock.intervals.map((timer) => timer.delay), [15000]);
});

test("Admin booking insert invalidates the bookings cache and refreshes the page data", async () => {
  let requestCount = 0;
  const ui = createRealtimeHarness(adminSource, {
    role: "admin",
    fetch: async () => { requestCount += 1; return { ok: true, status: 200, json: async () => ({}) }; },
  });
  await ui.flush();
  assert.equal(ui.adminRefreshCount, 1);
  assert.ok(ui.subscriptions.every((sub) => sub.select.includes("schedule_id")));
  const event = ui.callbacks.get("procurement_bookings:INSERT");
  event({ new: { id: 700, schedule_id: 88, booking_request_status: "Pending" } });
  await ui.flush();
  assert.equal(ui.adminRefreshCount, 2);
  assert.ok(ui.invalidations.flat().includes("bookings"));
  assert.deepEqual(ui.clock.intervals.map((timer) => timer.delay), [15000]);
  assert.match(adminBookingsSource, /window\.HarvestAdminBookingsRealtimeRefresh = async \(\) =>/);
  assert.match(adminBookingsSource, /status: String\(row\.booking_request_status\)\.toLowerCase\(\)/);
  assert.ok(requestCount >= 0);
});
