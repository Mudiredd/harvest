import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { test } from "node:test";

const source = await readFile(new URL("../HarvestLink/static/js/farmer-cache.js", import.meta.url), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));

function makeHarness({ scope = "farmer-73", storage = new Map(), fetch = async () => ({ ok: true, status: 200, json: async () => ({}) }) } = {}) {
  const listeners = new Map();
  const events = [];
  const formListeners = [];
  const sessionStorage = {
    get length() { return storage.size; },
    key(index) { return [...storage.keys()][index] ?? null; },
    getItem(key) { return storage.get(key) ?? null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); },
  };
  const window = {
    sessionStorage,
    location: { origin: "https://harvest.test", assign(path) { this.path = path; } },
    dispatchEvent(event) { events.push(event); },
    addEventListener() {},
    fetch,
  };
  const document = {
    body: { dataset: { farmerCacheScope: scope }, classList: { contains: () => false } },
    querySelectorAll: () => [],
    addEventListener(name, callback) { listeners.set(name, callback); formListeners.push(callback); },
  };
  const context = {
    window, document, sessionStorage, fetch,
    URL, Request, Headers, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    HTMLFormElement: class HTMLFormElement {},
  };
  vm.runInNewContext(source, context);
  return { cache: window.HarvestFarmerCache, storage, events, listeners, formListeners, window };
}

test("same-key cache loads deduplicate and return cached data while refreshing silently", async () => {
  let calls = 0;
  let release;
  const harness = makeHarness();
  const fetcher = () => {
    calls += 1;
    return new Promise((resolve) => { release = resolve; });
  };
  const first = harness.cache.load("bookings", fetcher);
  const second = harness.cache.load("bookings", fetcher);
  await Promise.resolve();
  assert.equal(calls, 1);
  release([{ public_ref: "BK-1" }]);
  assert.deepEqual(plain(await first), [{ public_ref: "BK-1" }]);
  assert.deepEqual(plain(await second), [{ public_ref: "BK-1" }]);
  assert.deepEqual(plain(await harness.cache.load("bookings", async () => { calls += 1; return []; })), [{ public_ref: "BK-1" }]);
  assert.equal(calls, 1);
});

test("cache-first page data renders cached value and applies its background refresh", async () => {
  const harness = makeHarness();
  await harness.cache.load("schedules:48:2026-12-30:Paddy", async () => ({ slots: [{ id: 1 }] }));
  const rendered = [];
  await harness.cache.loadPageData("schedules:48:2026-12-30:Paddy", async () => ({ slots: [{ id: 2 }] }), (value) => rendered.push(value.slots[0].id), { ttl: -1 });
  assert.deepEqual(rendered, [1]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(rendered, [1, 2]);
});

test("Farmer cache data is isolated by authenticated identity and cleared on logout", async () => {
  const storage = new Map();
  const first = makeHarness({ storage, scope: "farmer-73" });
  await first.cache.load("bookings", async () => [{ private: "Farmer 73" }]);
  const other = makeHarness({ storage, scope: "farmer-81" });
  assert.deepEqual(plain(await other.cache.load("bookings", async () => [{ private: "Farmer 81" }])), [{ private: "Farmer 81" }]);
  assert.ok([...storage.keys()].every((key) => key.startsWith("harvestlink-farmer-data-v1:farmer-81:")));
  first.cache.clearUserData();
  assert.equal(storage.size, 0);
});

test("invalidation prevents an old in-flight response from repopulating a key", async () => {
  const harness = makeHarness();
  let resolveOld;
  const old = harness.cache.load("schedules:48:date:Paddy", () => new Promise((resolve) => { resolveOld = resolve; }));
  await Promise.resolve();
  harness.cache.invalidate("schedules:*");
  const fresh = await harness.cache.load("schedules:48:date:Paddy", async () => ({ fresh: true }));
  resolveOld({ stale: true });
  await old;
  assert.deepEqual(plain(await harness.cache.load("schedules:48:date:Paddy", async () => null)), { fresh: true });
  assert.deepEqual(plain(fresh), { fresh: true });
});

test("authenticated API requests bypass HTTP cache and do not cache Realtime tokens", async () => {
  let request;
  const harness = makeHarness({ fetch: async (_url, options) => {
    request = options;
    return { ok: true, status: 200, json: async () => ({ token: "temporary" }) };
  } });
  const payload = await harness.cache.requestJSON("/farmer/api/schedules");
  assert.equal(request.credentials, "same-origin");
  assert.equal(request.cache, "no-store");
  assert.equal(harness.storage.size, 0);
  assert.equal(payload.token, "temporary");
});
