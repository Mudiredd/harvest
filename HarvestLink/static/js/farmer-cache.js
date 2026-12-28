(() => {
  "use strict";

  const CACHE_PREFIX = "harvestlink-farmer-data-v1:";
  const scope = document.body?.dataset.farmerCacheScope || "";
  const storage = (() => {
    try { return window.sessionStorage; } catch { return null; }
  })();
  const memory = new Map();
  const pending = new Map();
  const keyGeneration = new Map();
  let generation = 0;
  const scopedPrefix = `${CACHE_PREFIX}${scope}:`;

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function clearOtherScopes() {
    if (!storage || !scope) return;
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (key?.startsWith(CACHE_PREFIX) && !key.startsWith(scopedPrefix)) storage.removeItem(key);
      }
    } catch { /* Session storage is optional. */ }
  }

  function read(key) {
    const cached = memory.get(key);
    if (cached) return cached;
    if (!storage || !scope) return null;
    try {
      const stored = JSON.parse(storage.getItem(`${scopedPrefix}${key}`) || "null");
      if (stored && Number.isFinite(stored.savedAt) && Object.hasOwn(stored, "value")) {
        memory.set(key, stored);
        return stored;
      }
    } catch { /* Ignore malformed or unavailable cache entries. */ }
    return null;
  }

  function write(key, value, ttl) {
    const record = { value: clone(value), savedAt: Date.now(), ttl };
    memory.set(key, record);
    if (storage && scope) {
      try { storage.setItem(`${scopedPrefix}${key}`, JSON.stringify(record)); } catch { /* Quota is non-fatal. */ }
    }
    return record;
  }

  function invalidate(...keys) {
    const targets = keys.flat();
    targets.forEach((key) => {
      const wildcard = key.endsWith("*");
      const prefix = wildcard ? key.slice(0, -1) : key;
      for (const [pendingKey, pendingEntry] of pending.entries()) {
        if (wildcard ? pendingKey.startsWith(prefix) : pendingKey === key) {
          keyGeneration.set(pendingKey, Math.max(keyGeneration.get(pendingKey) || 0, pendingEntry.generation) + 1);
        }
      }
      for (const cachedKey of memory.keys()) {
        if (wildcard ? cachedKey.startsWith(prefix) : cachedKey === key) memory.delete(cachedKey);
      }
      if (storage && scope) {
        try {
          for (let index = storage.length - 1; index >= 0; index -= 1) {
            const storedKey = storage.key(index);
            if (!storedKey?.startsWith(scopedPrefix)) continue;
            const cacheKey = storedKey.slice(scopedPrefix.length);
            if (wildcard ? cacheKey.startsWith(prefix) : cacheKey === key) storage.removeItem(storedKey);
          }
        } catch { /* Storage is optional. */ }
      }
    });
    window.dispatchEvent(new CustomEvent("harvestlink:farmer-cache-invalidated", { detail: { keys: targets } }));
  }

  function request(key, fetcher, options) {
    const active = pending.get(key);
    if (active && active.generation === (keyGeneration.get(key) || 0)) return active.promise;
    const requestGeneration = generation;
    const requestKeyGeneration = keyGeneration.get(key) || 0;
    let promise;
    promise = Promise.resolve().then(fetcher).then((value) => {
      if (requestGeneration === generation && requestKeyGeneration === (keyGeneration.get(key) || 0)) write(key, value, options.ttl);
      return clone(value);
    }).finally(() => {
      if (pending.get(key)?.promise === promise) pending.delete(key);
    });
    pending.set(key, { promise, generation: requestKeyGeneration });
    return promise;
  }

  function requestJSON(url, options = {}) {
    return fetch(url, {
      ...options,
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json", ...options.headers },
    }).then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        clearUserData();
        if (!document.body?.classList.contains("auth-page-body")) window.location.assign("/farmer/login");
        throw new Error("Your Farmer session has expired. Please sign in again.");
      }
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
      return payload;
    });
  }

  function invalidateAfterWrite(method, path) {
    if (["GET", "HEAD", "OPTIONS"].includes(String(method).toUpperCase())) return;
    if (/\/crops\/new$/.test(path)) invalidate("dashboard", "schedules:*");
    else if (/\/crops\/[^/]+\/delete$/.test(path)) invalidate("dashboard", "schedules:*", "bookings", "queue:*");
    else if (/\/preferred-date$/.test(path)) invalidate("schedules:*");
    else if (/\/schedule\/\d+\/book$/.test(path)) invalidate("schedules:*", "bookings", "queue:*");
    else if (/\/bookings\/[^/]+\/request$/.test(path)) invalidate("bookings", "queue:*");
    else if (/\/profile(?:\/password)?$/.test(path)) invalidate("profile");
  }

  function watchSuccessfulWrites() {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      const input = args[0];
      const options = args[1] || {};
      const method = options.method || (input instanceof Request ? input.method : "GET");
      const target = typeof input === "string" ? input : input.url;
      if (response.ok && new URL(target, window.location.origin).origin === window.location.origin) {
        invalidateAfterWrite(method, new URL(target, window.location.origin).pathname);
      }
      return response;
    };
  }

  function load(key, fetcher, options = {}) {
    const ttl = Number.isFinite(options.ttl) ? options.ttl : 20_000;
    const cached = read(key);
    const fresh = cached && Date.now() - cached.savedAt < Math.min(ttl, cached.ttl ?? ttl);
    const active = pending.get(key);
    if (cached && !options.refresh) {
      if (!fresh) {
        const refreshRequest = active && active.generation === (keyGeneration.get(key) || 0)
          ? active.promise
          : request(key, fetcher, { ttl });
        refreshRequest.then((value) => options.onRefresh?.(clone(value))).catch(() => {});
      }
      return Promise.resolve(clone(cached.value));
    }
    const promise = active && active.generation === (keyGeneration.get(key) || 0)
      ? active.promise
      : request(key, fetcher, { ttl });
    if (cached && options.onRefresh) return promise.then((value) => {
      options.onRefresh(clone(value));
      return value;
    });
    return promise;
  }

  async function loadPageData(key, fetcher, render, options = {}) {
    const cached = read(key);
    if (cached) render(clone(cached.value));
    const active = pending.get(key);
    const ttl = Number.isFinite(options.ttl) ? options.ttl : 20_000;
    const fresh = cached && Date.now() - cached.savedAt < Math.min(ttl, cached.ttl ?? ttl);
    if (cached && !options.refresh && fresh) {
      return Promise.resolve(clone(cached.value));
    }
    if (cached && !options.refresh) {
      const refreshRequest = active && active.generation === (keyGeneration.get(key) || 0)
        ? active.promise
        : request(key, fetcher, { ttl });
      refreshRequest.then((value) => render(clone(value))).catch(() => {});
      return Promise.resolve(clone(cached.value));
    }
    const requestPromise = active && active.generation === (keyGeneration.get(key) || 0)
      ? active.promise
      : request(key, fetcher, { ttl });
    return requestPromise.then((value) => {
      render(clone(value));
      return value;
    });
  }

  function clearUserData() {
    generation += 1;
    memory.clear();
    for (const [key, active] of pending.entries()) {
      keyGeneration.set(key, Math.max(keyGeneration.get(key) || 0, active.generation) + 1);
    }
    if (!storage) return;
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (key?.startsWith(CACHE_PREFIX)) storage.removeItem(key);
      }
    } catch { /* Best effort; no credentials are stored. */ }
  }

  clearOtherScopes();
  window.HarvestFarmerCache = { load, loadPageData, requestJSON, invalidate, clearUserData, getScope: () => scope };
  watchSuccessfulWrites();
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.matches(".profile-logout-form")) return;
    invalidateAfterWrite(form.method, new URL(form.action, window.location.origin).pathname);
  }, true);
  document.querySelectorAll("form.profile-logout-form").forEach((form) => form.addEventListener("submit", clearUserData));
})();
