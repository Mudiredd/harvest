import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";

const source = await readFile(new URL("../HarvestLink/static/js/farmer-queue-realtime.js", import.meta.url), "utf8");
const bookingsSource = await readFile(new URL("../HarvestLink/static/js/farmer-bookings-realtime.js", import.meta.url), "utf8");
const realtimePolicy = await readFile(new URL("../HarvestLink/database/migrations/013_queue_realtime_signed_identity.sql", import.meta.url), "utf8");

function node(attributes = {}) {
  return {
    dataset: { ...attributes },
    textContent: "",
    hidden: false,
    innerHTML: "",
    replacedWith(replacement) { this.replacement = replacement; },
    replaceChildren(...children) {
      this.children = [...children];
      this.textContent = children.map((child) => child?.textContent ?? "").join("");
    },
    remove() { this.removed = true; },
    querySelector(selector) { return this.children?.[selector] || null; },
    querySelectorAll(selector) { return this.children?.[selector] || []; },
    after(replacement) { this.nextSibling = replacement; },
  };
}

function harness(initialBooking) {
  const root = node({ bookingRef: initialBooking?.public_ref || "", bookingId: initialBooking?.booking_id || "" });
  const status = node();
  const queueStatus = node();
  const currentStatusCard = node();
  let insertedCompleted = null;
  let insertedPosition = null;
  let insertedNotJoined = null;
  let insertedPositionFields = {};
  const liveElements = new Map();
  const liveNode = (key) => {
    if (!liveElements.has(key)) liveElements.set(key, node());
    return liveElements.get(key);
  };
  currentStatusCard.after = (replacement) => {
    currentStatusCard.nextSibling = replacement;
    if (replacement.dataset.liveQueueCompleted !== undefined) insertedCompleted = replacement;
  };
  const positionSection = initialBooking?.queue_joined ? node() : null;
  const notJoined = initialBooking?.queue_joined ? null : node();
  if (positionSection) {
    positionSection.dataset.liveQueuePositionSection = "";
    positionSection.remove = () => {
      positionSection.removed = true;
      insertedPosition = null;
    };
  }
  if (notJoined) {
    notJoined.dataset.liveQueueNotJoined = "";
    notJoined.remove = () => { notJoined.removed = true; insertedNotJoined = null; };
  }
  const completed = initialBooking?.queue_completed ? node() : null;
  const liveProcurementStatus = node();
  liveProcurementStatus.remove = () => { liveProcurementStatus.removed = true; };
  const allStatuses = [queueStatus];
  root.querySelector = (selector) => ({
    "[data-queue-live-status]": status,
    "[data-live-queue-position-section]": insertedPosition || (positionSection?.removed ? null : positionSection),
    "[data-live-queue-not-joined]": insertedNotJoined || (notJoined?.removed ? null : notJoined),
    "[data-live-queue-completed]": insertedCompleted || (completed?.removed ? null : completed),
    "[data-live-queue-procurement-status]": liveProcurementStatus.removed ? null : liveProcurementStatus,
    "[data-live-crop]": liveNode("crop"),
    "[data-live-token]": liveNode("token"),
    "[data-live-approved]": liveNode("approved"),
    "[data-live-date]": liveNode("date"),
    "[data-live-centre]": liveNode("centre"),
    "[data-live-queue-badge]": liveNode("badge"),
    "[data-live-queue-explainer]": liveNode("explainer"),
    "[data-queue-progress-fill]": liveNode("progress"),
    ".queue-live-card": liveNode("live-card"),
    ".queue-live-heading": liveNode("live-heading"),
    ".queue-page-content": liveNode("page-content"),
    ".current-status-card": currentStatusCard,
  })[selector] || null;
  root.querySelectorAll = (selector) => ({
    "[data-live-queue-position]": (insertedPosition || (positionSection && !positionSection.removed)) ? [insertedPositionFields.position || (insertedPositionFields.position = node())] : [],
    "[data-live-queue-ahead]": (insertedPosition || (positionSection && !positionSection.removed)) ? [insertedPositionFields.ahead || (insertedPositionFields.ahead = node())] : [],
    "[data-live-queue-wait]": (insertedPosition || (positionSection && !positionSection.removed)) ? [insertedPositionFields.wait || (insertedPositionFields.wait = node())] : [],
    "[data-live-queue-status]": allStatuses,
  })[selector] || [];

  let fetchCount = 0;
  const intervals = new Map();
  let nextIntervalId = 0;
  let callback;
  let subscribed;
  const channel = {
    on(_kind, filter, callbackOrOptions, maybeCallback) {
      callback = typeof maybeCallback === "function" ? maybeCallback : callbackOrOptions;
      return this;
    },
    subscribe(fn) { subscribed = fn; fn("SUBSCRIBED"); return this; },
  };
  const realtime = {
    channel() { return channel; },
    removeChannel() {},
    realtime: { setAuth() {} },
  };
  const snapshots = initialBooking?.booking_id ? [] : [initialBooking];
  const context = {
    window: {
      addEventListener() {},
      setTimeout() { return 1; },
      HarvestFarmerCache: {
        async loadPageData(_key, fetcher, render) {
          const value = await fetcher();
          render(value);
          return value;
        },
        requestJSON: async (url) => {
          const response = await context.fetch(url);
          return response.json();
        },
        invalidate() {},
      },
    },
    document: {
      hidden: false,
      querySelector() { return root; },
      getElementById() { return { textContent: JSON.stringify({ url: "https://test.supabase.co", key: "public-key", token: "jwt" }) }; },
      addEventListener() {},
      createTextNode(text) { return { textContent: String(text), nodeType: 3 }; },
      createElement(tag) {
        const element = node();
        element.tagName = tag;
        element.classList = { add() {}, remove() {} };
        element.style = { setProperty() {} };
        element.append = (...children) => { element.children = [...(element.children || []), ...children]; };
        element.classList = { add() {}, remove() {} };
        element.remove = () => { element.removed = true; };
        element.replaceWith = (replacement) => {
          element.removed = true;
          replacement.dataset.liveQueuePositionSection = "";
          replacement.remove = () => { if (insertedPosition === replacement) insertedPosition = null; };
          replacement.querySelector = (selector) => {
            const field = selector.includes("position-number") || selector === "[data-live-queue-position]" ? "position"
              : selector.includes("ahead") ? "ahead"
                : selector.includes("wait") ? "wait"
                  : selector.includes("explainer") ? "explainer"
                    : selector.includes("progress-fill") ? "progress" : "other";
            return insertedPositionFields[field] || (insertedPositionFields[field] = node());
          };
          insertedPosition = replacement;
        };
        element.querySelector = () => {
          const value = node();
          allStatuses.push(value);
          return value;
        };
        return element;
      },
    },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    crypto: { randomUUID: () => "test-channel" },
    setTimeout(fn, delay) { if (delay <= 150) queueMicrotask(fn); return 1; },
    clearTimeout() {},
    setInterval(fn, delay) { const id = ++nextIntervalId; intervals.set(id, { fn, delay }); return id; },
    clearInterval(id) { intervals.delete(id); },
    fetch: async () => ({ ok: true, status: 200, json: async () => { fetchCount += 1; return snapshots.shift() || initialBooking; } }),
    console,
  };
  context.getQueueRealtimeClient = () => realtime;
  vm.runInNewContext(source.replace(/^import .* from .*;\n/gm, ""), context);
  return {
    root,
    get completed() { return root.querySelector("[data-live-queue-completed]"); },
    get notJoined() { return root.querySelector("[data-live-queue-not-joined]"); },
    get positionSection() { return root.querySelector("[data-live-queue-position-section]"); },
    get position() { return insertedPositionFields.position || (insertedPosition || positionSection)?.position || liveNode("position"); },
    get ahead() { return insertedPositionFields.ahead || (insertedPosition || positionSection)?.ahead; },
    get wait() { return insertedPositionFields.wait || (insertedPosition || positionSection)?.wait; },
    queueStatus, status,
    emit(payload) { callback(payload); },
    setNextSnapshot(value) { snapshots.push(value); },
    get fetchCount() { return fetchCount; },
    get subscribed() { return subscribed; },
    get rawFetchCount() { return fetchCount; },
    async fireIntervals() {
      for (const interval of intervals.values()) interval.fn();
      await new Promise((resolve) => setImmediate(resolve));
    },
    get intervalDelays() { return [...intervals.values()].map((interval) => interval.delay); },
  };
}

test("signed farmer app_metadata authorizes ownership without comparing numeric ID to UUID sub", () => {
  const farmerPolicy = realtimePolicy.split("#>> '{app_metadata,harvestlink_scope}' = 'admin'")[0];
  assert.match(farmerPolicy, /booking\.farmer_id = CASE/);
  assert.match(farmerPolicy, /app_metadata,farmer_id/);
  assert.doesNotMatch(farmerPolicy, /->> 'sub'\s*=\s*[^\n]*farmer_id/);
});

test("farmer queue refreshes periodically even when Realtime reports subscribed", async () => {
  const current = {
    booking_id: 81, public_ref: "BK-81", queue_joined: true,
    queue_position: 3, ahead: 2, waiting_time: "~ 30 minutes", queue_status: "Waiting",
  };
  const updated = { ...current, queue_position: 1, ahead: 0, waiting_time: "Now serving", queue_status: "Called" };
  const ui = harness(current);
  assert.deepEqual(ui.intervalDelays, [10000]);
  ui.setNextSnapshot(updated);
  await ui.fireIntervals();
  assert.equal(ui.position.textContent, "1");
  assert.equal(ui.queueStatus.textContent, "Called");
  assert.equal(ui.fetchCount, 1);
});

test("farmer queue fields update from an authorized snapshot without navigation", async () => {
  const current = {
    booking_id: 81, public_ref: "BK-81", queue_joined: true,
    queue_position: 3, ahead: 2, waiting_time: "~ 30 minutes", queue_status: "Waiting",
  };
  const updated = { ...current, queue_position: 1, ahead: 0, waiting_time: "Now serving", queue_status: "Called" };
  const ui = harness(current);
  await new Promise((resolve) => setImmediate(resolve));
  ui.setNextSnapshot(updated);
  ui.emit({ new: { booking_id: 81 } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ui.position.textContent, "1");
  assert.equal(ui.ahead.textContent, "0");
  assert.equal(ui.wait.textContent, "Now serving");
  assert.equal(ui.queueStatus.textContent, "Called");
  assert.equal(ui.fetchCount, 1);
});

test("checked-in display is inserted after the initial snapshot finds an unchecked booking", async () => {
  const unchecked = { booking_id: 81, public_ref: "BK-81", queue_joined: false, queue_status: null };
  const checkedIn = { ...unchecked, queue_joined: true, queue_position: 1, ahead: 0, queue_status: "Waiting" };
  const ui = harness(unchecked);
  await new Promise((resolve) => setImmediate(resolve));
  ui.setNextSnapshot(checkedIn);
  ui.emit({ new: { booking_id: 81 } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ui.root.dataset.bookingId, 81);
  assert.equal(ui.fetchCount, 1);
});

test("completed snapshot removes queue tracking and displays terminal completion", async () => {
  const waiting = {
    booking_id: 81, public_ref: "BK-81", queue_joined: true,
    queue_position: 2, ahead: 1, waiting_time: "~ 15 minutes", queue_status: "Waiting",
  };
  const completed = {
    ...waiting, queue_completed: true, queue_joined: false,
    queue_position: null, ahead: 0, waiting_time: null, queue_status: "Completed",
  };
  const ui = harness(waiting);
  await new Promise((resolve) => setImmediate(resolve));
  ui.setNextSnapshot(completed);
  ui.emit({ new: { booking_id: 81, queue_status: "Completed" } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ui.positionSection, null);
  assert.equal(ui.notJoined, null);
  assert.ok(ui.completed);
  assert.match(ui.completed.innerHTML, /Procurement Completed/);
  assert.equal(ui.fetchCount, 1);
});

test("My Bookings moves a booking to Completed on queue_entries Realtime snapshot", async () => {
  const root = node({ realtimeAttached: "false" });
  const activeList = node();
  activeList.replaceChildren = (...children) => { activeList.children = children; };
  activeList.append = (...children) => { activeList.children.push(...children); };
  const attentionList = node();
  attentionList.replaceChildren = (...children) => { attentionList.children = children; };
  attentionList.append = (...children) => { attentionList.children.push(...children); };
  const attentionSection = node();
  const completedList = node();
  completedList.replaceChildren = (...children) => { completedList.children = children; };
  completedList.append = (...children) => { completedList.children.push(...children); };
  const completedSection = node();
  const activeCount = node();
  const completedCount = node();
  const intervals = new Map();
  let nextIntervalId = 0;
  const summaryCounts = [node(), node(), node()];
  root.querySelector = (selector) => ({
    "[data-active-bookings]": activeList,
    "[data-attention-bookings]": attentionList,
    "[data-attention-bookings-section]": attentionSection,
    "[data-completed-bookings]": completedList,
    "[data-completed-bookings-section]": completedSection,
    "[data-active-booking-count]": activeCount,
    "[data-completed-booking-count]": completedCount,
  })[selector] || null;
  root.querySelectorAll = (selector) => selector === ".booking-summary strong" ? summaryCounts : [];

  let eventCallback;
  const channel = {
    on(_kind, _filter, callback) { eventCallback = callback; return this; },
    subscribe(callback) { callback("SUBSCRIBED"); return this; },
  };
  const realtime = { channel() { return channel; }, removeChannel() {}, realtime: { setAuth() {} } };
  let responseBookings = [{
    booking_id: 81, public_ref: "BK-81", crop_name: "Paddy", centre_name: "Centre A",
    procurement_date: "2026-12-19", requested_quantity: 12, approved_quantity: 10,
    quantity_unit: "Quintal", booking_request_status: "Approved", queue_status: "Waiting",
    queue_active: true, queue_position: 2, ahead: 1, waiting_time: "~ 15 minutes", token_number: "T-81",
  }];
  const context = {
    window: {
      addEventListener() {},
      HarvestFarmerCache: {
        async loadPageData(_key, fetcher, render) {
          const value = await fetcher();
          render(value);
          return value;
        },
        requestJSON: async (url) => {
          const response = await context.fetch(url);
          return response.json();
        },
        invalidate() {},
      },
    },
    document: {
      hidden: false,
      querySelector() { return root; },
      addEventListener() {},
      createTextNode(text) {
        return { textContent: String(text), nodeType: 3 };
      },
      createElement(tag) {
        return {
          tagName: tag, dataset: {}, children: [], className: "", _textContent: "", attributes: {},
          get lastElementChild() { return this.children.at(-1); },
          set textContent(value) { this._textContent = value; },
          get textContent() { return this._textContent; },
          append(...children) { this.children.push(...children); },
          setAttribute(name, value) { this.attributes[name] = value; },
        };
      },
    },
    crypto: { randomUUID: () => "bookings-channel" },
    setTimeout(fn, delay) { if (delay <= 150) queueMicrotask(fn); return 1; },
    clearTimeout() {},
    setInterval(fn, delay) { const id = ++nextIntervalId; intervals.set(id, { fn, delay }); return id; },
    clearInterval(id) { intervals.delete(id); },
    fetch: async (url) => url === "/farmer/api/bookings"
      ? { ok: true, status: 200, json: async () => ({ bookings: responseBookings }) }
      : { ok: true, status: 200, json: async () => ({ token: "renewed" }) },
    console,
  };
  context.getQueueRealtimeClient = () => realtime;
  vm.runInNewContext(bookingsSource.replace(/^import .* from .*;\n/gm, ""), context);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([...intervals.values()].map((interval) => interval.delay), [10000]);
  assert.equal(activeList.children[0].dataset.bookingRef, "BK-81");
  assert.equal(completedList.children.length, 0);

  responseBookings = [{
    ...responseBookings[0], queue_status: "Completed", queue_completed: true,
    queue_active: false, queue_position: null, waiting_time: null,
  }];
  eventCallback({ new: { booking_id: 81, queue_status: "Completed" } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(activeList.children.length, 1);
  assert.equal(activeList.children[0].className, "mobile-empty-state");
  assert.equal(completedList.children[0].dataset.bookingRef, "BK-81");
  assert.equal(completedSection.hidden, false);
  assert.equal(completedCount.textContent, "1");
  assert.equal(completedList.children[0].children[3].textContent, "Procurement Completed");
});

test("admin queue realtime refresh bypasses cached results", async () => {
  const adminQueue = await readFile(new URL("../HarvestLink/static/procurement_center/js/admin-queue.js", import.meta.url), "utf8");
  assert.match(adminQueue, /window\.harvestlinkRefreshQueue = refreshQueue;/);
  assert.match(adminQueue, /await refreshQueue\(\);/);
  assert.match(adminQueue, /readQueue\(\{ blocking: false, refresh: true \}\)/);
});