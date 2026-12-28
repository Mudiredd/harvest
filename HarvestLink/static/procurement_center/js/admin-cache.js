(() => {
  "use strict";

  const CACHE_PREFIX = "harvestlink-admin-data-v1:";
  const DEFAULT_TTL = 30_000;
  const memory = new Map();
  const pending = new Map();
  const scope = document.body?.dataset.adminScope || "unknown";
  const scopedPrefix = `${CACHE_PREFIX}${scope}:`;
  const storage = (() => {
    try { return window.sessionStorage; } catch (_error) { return null; }
  })();

  // Session storage is tab-scoped and keys are Admin/centre scoped; no credentials are stored.
  if (storage) {
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (key?.startsWith(CACHE_PREFIX) && !key.startsWith(scopedPrefix)) storage.removeItem(key);
        if ((key?.startsWith("harvestlink-admin-profile-preview-v1:")
          || key?.startsWith("harvestlink-admin-profile-preferences-v1:"))
          && !key.endsWith(`:${scope}`)) storage.removeItem(key);
      }
    } catch (_error) { /* Storage is optional; scope-specific keys still isolate records. */ }
  }

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function read(key) {
    const memoryValue = memory.get(key);
    if (memoryValue) return memoryValue;
    if (!storage) return null;
    try {
      const stored = JSON.parse(storage.getItem(`${scopedPrefix}${key}`) || "null");
      if (stored && Number.isFinite(stored.savedAt) && Object.hasOwn(stored, "value")) {
        memory.set(key, stored);
        return stored;
      }
    } catch (_error) { /* Ignore malformed or unavailable cache entries. */ }
    return null;
  }

  function write(key, value, ttl) {
    const record = { value: clone(value), savedAt: Date.now(), ttl };
    memory.set(key, record);
    if (storage) {
      try { storage.setItem(`${scopedPrefix}${key}`, JSON.stringify(record)); } catch (_error) { /* Quota is non-fatal. */ }
    }
    return record;
  }

  let blockingCount = 0;
  let deferredError = null;
  function showLoading() {
    blockingCount += 1;
    const dialog = document.querySelector("[data-admin-global-loading]");
    if (dialog && !dialog.open) dialog.showModal();
  }

  function hideLoading() {
    blockingCount = Math.max(0, blockingCount - 1);
    if (blockingCount) return;
    const dialog = document.querySelector("[data-admin-global-loading]");
    if (dialog?.open) dialog.close();
    if (deferredError) {
      const { error, retry } = deferredError;
      deferredError = null;
      showError(error, retry);
    }
  }

  function showError(error, retry) {
    if (blockingCount) {
      deferredError = { error, retry };
      return;
    }
    const dialog = document.querySelector("[data-admin-global-error]");
    if (!dialog) return;
    const message = dialog.querySelector("[data-admin-error-message]");
    const retryButton = dialog.querySelector("[data-admin-retry]");
    message.textContent = error?.message || "Please check your connection and try again.";
    retryButton.onclick = async () => {
      retryButton.disabled = true;
      try {
        await retry();
        if (dialog.open) dialog.close();
      } catch (retryError) {
        message.textContent = retryError?.message || "The latest information could not be loaded. Please retry.";
      } finally {
        retryButton.disabled = false;
      }
    };
    if (!dialog.open) dialog.showModal();
  }

  function fetchJSON(url, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set("Accept", "application/json");
    const method = String(options.method || "GET").toUpperCase();
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      const csrf = document.querySelector('meta[name="csrf-token"]')?.content
        || document.querySelector('input[name="csrf_token"]')?.value;
      if (csrf) headers.set("X-CSRF-Token", csrf);
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 25_000);
    return fetch(url, {
      ...options,
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      signal: options.signal || controller.signal,
    }).then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401 || response.redirected && new URL(response.url).pathname.endsWith("/login")) {
        clearUserData();
        window.location.assign("/procurement-center/login");
        throw new Error("Your Admin session has expired. Please sign in again.");
      }
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
      return payload;
    }).finally(() => window.clearTimeout(timeout));
  }

  function load(key, fetcher, options = {}) {
    const ttl = Number.isFinite(options.ttl) ? options.ttl : DEFAULT_TTL;
    const cached = read(key);
    const isFresh = cached && Date.now() - cached.savedAt < Math.min(ttl, cached.ttl || ttl);
    if (cached && !options.refresh) {
      if (!isFresh) {
        request(key, fetcher, { ...options, ttl, blocking: false })
          .then((value) => options.onRefresh?.(clone(value)))
          .catch(() => {});
      }
      return Promise.resolve(clone(cached.value));
    }
    return request(key, fetcher, { ...options, ttl, blocking: !cached && options.blocking !== false });
  }

  function request(key, fetcher, options) {
    if (pending.has(key)) return pending.get(key);
    let promise;
    promise = (async () => {
      if (options.blocking) showLoading();
      try {
        let timeoutId;
        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = window.setTimeout(() => reject(new Error("The request timed out. Check your connection and retry.")), 30_000);
        });
        const value = await Promise.race([fetcher(), timeoutPromise]).finally(() => window.clearTimeout(timeoutId));
        write(key, value, options.ttl);
        return clone(value);
      } catch (error) {
        if (pending.get(key) === promise) pending.delete(key);
        if (options.blocking) showError(error, () => request(key, fetcher, { ...options, blocking: false, refresh: true }).then((value) => {
          options.onRefresh?.(clone(value));
          return value;
        }));
        throw error;
      } finally {
        if (options.blocking) hideLoading();
        if (pending.get(key) === promise) pending.delete(key);
      }
    })();
    pending.set(key, promise);
    return promise;
  }

  function invalidate(...keys) {
    const invalidationKeys = keys.flat();
    invalidationKeys.forEach((key) => {
      const wildcard = key.endsWith("*");
      const prefix = wildcard ? key.slice(0, -1) : key;
      for (const cachedKey of memory.keys()) {
        if (wildcard ? cachedKey.startsWith(prefix) : cachedKey === key) memory.delete(cachedKey);
      }
      if (storage) {
        try {
          for (let index = storage.length - 1; index >= 0; index -= 1) {
            const storedKey = storage.key(index);
            if (!storedKey?.startsWith(scopedPrefix)) continue;
            const cacheKey = storedKey.slice(scopedPrefix.length);
            if (wildcard ? cacheKey.startsWith(prefix) : cacheKey === key) storage.removeItem(storedKey);
          }
        } catch (_error) { /* Storage is optional. */ }
      }
    });
    window.dispatchEvent(new CustomEvent("harvestlink:admin-cache-invalidated", { detail: { keys: invalidationKeys } }));
  }

  function clearUserData() {
    memory.clear();
    pending.forEach((_value, key) => {
      try { storage?.removeItem(`${scopedPrefix}${key}`); } catch (_error) { /* Storage is optional. */ }
    });
    if (storage) {
      try {
        for (let index = storage.length - 1; index >= 0; index -= 1) {
          const key = storage.key(index);
          if (key?.startsWith(CACHE_PREFIX)
            || key?.startsWith("harvestlink-admin-profile-preview-v1:")
            || key?.startsWith("harvestlink-admin-profile-preferences-v1:")
            || key?.startsWith("harvestlink-admin-rescheduling-preview-v1:")) storage.removeItem(key);
        }
        storage.removeItem("harvestlink-admin-profile-preview-v1");
        storage.removeItem("harvestlink-admin-profile-preferences-v1");
        storage.removeItem("harvestlink-admin-rescheduling-preview-v1");
      } catch (_error) { /* Best effort; no credentials are stored here. */ }
    }
  }

  function installDialogs() {
    if (document.querySelector("[data-admin-global-loading]")) return;
    const logo = document.querySelector(".admin-brand img")?.cloneNode(true);
    if (logo) {
      logo.alt = "HarvestLink";
      logo.className = "admin-global-brand";
    }
    document.body.insertAdjacentHTML("beforeend", `
      <dialog class="admin-global-dialog" data-admin-global-loading aria-labelledby="admin-loading-title" aria-describedby="admin-loading-message"><div class="admin-global-dialog__content"><div data-admin-global-brand></div><div class="admin-global-spinner" aria-hidden="true"></div><h2 id="admin-loading-title">Getting your data...</h2><p id="admin-loading-message">Please wait while we load the latest information.</p></div></dialog>
      <dialog class="admin-global-dialog" data-admin-global-error aria-labelledby="admin-error-title"><div class="admin-global-dialog__content"><h2 id="admin-error-title">Could not load your data</h2><p data-admin-error-message role="alert"></p><div class="admin-global-dialog__actions"><button type="button" data-admin-retry>Retry</button></div></div></dialog>
    `);
    if (logo) document.querySelector("[data-admin-global-brand]")?.append(logo);
  }

  installDialogs();
  document.querySelectorAll("[data-admin-logout-form]").forEach((form) => form.addEventListener("submit", clearUserData));
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (link?.textContent.trim().toLowerCase() !== "logout") return;
    clearUserData();
    if (!link.href.includes("/procurement-center/login")) return;
    event.preventDefault();
    const existing = document.querySelector("[data-admin-logout-form]");
    if (existing) return existing.requestSubmit();
    const token = document.querySelector('meta[name="csrf-token"]')?.content;
    if (!token) return;
    const form = document.createElement("form");
    form.method = "post";
    form.action = "/procurement-center/logout";
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "csrf_token";
    input.value = token;
    form.append(input);
    document.body.append(form);
    form.requestSubmit();
  }, true);

  window.HarvestAdminCache = { load, requestJSON: fetchJSON, invalidate, clearUserData, reportError: showError, getScope: () => scope };
})();
