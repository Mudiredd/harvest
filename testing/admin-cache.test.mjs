import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";

const source = await readFile(new URL("../HarvestLink/static/procurement_center/js/admin-cache.js", import.meta.url), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));

function createHarness({ scope = "7:3", storage = new Map(), fetch = async () => ({ ok: true, status: 200, json: async () => ({ value: true }) }) } = {}) {
  const listeners = new Map();
  const events = [];
  const loading = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const error = {
    open: false,
    message: { textContent: "" },
    retry: { disabled: false, onclick: null },
    querySelector(selector) {
      if (selector === "[data-admin-error-message]") return this.message;
      if (selector === "[data-admin-retry]") return this.retry;
      return null;
    },
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
  const document = {
    body: {
      dataset: { adminScope: scope },
      insertAdjacentHTML() {},
      append() {},
    },
    head: { append() {} },
    querySelector(selector) {
      if (selector === "[data-admin-global-loading]") return loading;
      if (selector === "[data-admin-global-error]") return error;
      if (selector.includes("csrf-token") || selector.includes("csrf_token")) return null;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener(name, callback) { listeners.set(name, callback); },
    createElement() { return { append() {}, requestSubmit() {} }; },
  };
  const sessionStorage = {
    get length() { return storage.size; },
    key(index) { return [...storage.keys()][index] ?? null; },
    getItem(key) { return storage.get(key) ?? null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); },
  };
  const window = {
    sessionStorage,
    setTimeout,
    clearTimeout,
    location: { assign() {} },
    dispatchEvent(event) { events.push(event); },
    addEventListener() {},
  };
  const context = {
    window,
    document,
    sessionStorage,
    fetch,
    Headers,
    AbortController,
    URL,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    console,
  };
  vm.runInNewContext(source, context);
  return { cache: window.HarvestAdminCache, storage, loading, error, events, listeners };
}

test("same-key loads deduplicate concurrent requests and return cached values", async () => {
  let calls = 0;
  let release;
  const harness = createHarness();
  const fetcher = () => {
    calls += 1;
    return new Promise((resolve) => { release = resolve; });
  };
  const first = harness.cache.load("bookings", fetcher);
  const second = harness.cache.load("bookings", fetcher);
  assert.equal(calls, 1);
  assert.equal(harness.loading.open, true);
  release([{ id: 1 }]);
  assert.deepEqual(plain(await first), [{ id: 1 }]);
  assert.deepEqual(plain(await second), [{ id: 1 }]);
  assert.equal(harness.loading.open, false);
  assert.deepEqual(plain(await harness.cache.load("bookings", async () => { calls += 1; return []; })), [{ id: 1 }]);
  assert.equal(calls, 1);
});

test("cache payloads persist per Admin/centre scope and never contain credentials by default", async () => {
  const storage = new Map();
  const first = createHarness({ storage, scope: "7:3" });
  await first.cache.load("schedules", async () => [{ title: "Wheat" }]);
  const otherAdmin = createHarness({ storage, scope: "8:3" });
  assert.deepEqual(plain(await otherAdmin.cache.load("schedules", async () => [{ title: "Other" }])), [{ title: "Other" }]);
  const sameAdmin = createHarness({ storage, scope: "7:3" });
  let calls = 0;
  assert.deepEqual(plain(await sameAdmin.cache.load("schedules", async () => { calls += 1; return [{ title: "Wheat refreshed" }]; })), [{ title: "Wheat refreshed" }]);
  assert.equal(calls, 1);
  assert.equal([...storage.values()].some((value) => String(value).includes("password") || String(value).includes("token")), false);
});

test("wildcard invalidation clears date-specific entries and broadcasts dependencies", async () => {
  const harness = createHarness();
  await harness.cache.load("procurement:2026-12-21", async () => ({ date: "today" }));
  harness.cache.invalidate("procurement:*");
  assert.deepEqual(plain(harness.events.at(-1).detail.keys), ["procurement:*"]);
  let calls = 0;
  await harness.cache.load("procurement:2026-12-21", async () => { calls += 1; return { fresh: true }; });
  assert.equal(calls, 1);
});

test("logout clearing removes scoped data and profile previews from tab storage", async () => {
  const storage = new Map([
    ["harvestlink-admin-data-v1:7:3:bookings", JSON.stringify({ value: [{ farmer: "Private" }] })],
    ["harvestlink-admin-profile-preview-v1:7:3", JSON.stringify({ name: "Admin" })],
    ["harvestlink-admin-profile-preferences-v1:7:3", JSON.stringify({ sms: true })],
  ]);
  const harness = createHarness({ storage, scope: "7:3" });
  harness.cache.clearUserData();
  assert.equal(storage.size, 0);
});

test("empty results cache normally and failed blocking requests show retry without poisoning next request", async () => {
  const harness = createHarness();
  await harness.cache.load("empty", async () => []);
  assert.deepEqual(plain(await harness.cache.load("empty", async () => ["unexpected"])), []);
  await assert.rejects(harness.cache.load("failed", async () => { throw new Error("offline"); }), /offline/);
  assert.equal(harness.error.open, true);
  assert.equal(harness.error.message.textContent, "offline");
  await harness.cache.load("failed", async () => ["recovered"]);
  assert.deepEqual(plain(await harness.cache.load("failed", async () => [])), ["recovered"]);
});

test("authenticated API fetch is same-origin and bypasses HTTP caches", async () => {
  let request;
  const harness = createHarness({ fetch: async (_url, options) => {
    request = options;
    return { ok: true, status: 200, json: async () => [] };
  } });
  await harness.cache.requestJSON("/procurement-center/api/bookings");
  assert.equal(request.credentials, "same-origin");
  assert.equal(request.cache, "no-store");
  assert.equal(request.headers.get("Accept"), "application/json");
});
