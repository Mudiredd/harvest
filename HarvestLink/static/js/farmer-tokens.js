document.addEventListener("DOMContentLoaded", () => {
  const root = document.querySelector("[data-farmer-token-list]");
  const list = root?.querySelector("[data-token-cards]");
  if (!root || !list || !window.HarvestFarmerCache) return;

  const count = root.querySelector("[data-token-count]");
  const error = root.querySelector("[data-token-error]");
  const retry = root.querySelector("[data-token-retry]");
  let pending = null;

  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const waitingStatus = (token) => ["Waiting", "Called", "In Service"].includes(token.queue_status);
  const statusLabel = (token) => token.token_status_label || token.token_status || "Unknown";
  const statusClassFor = (token) => {
    const status = String(token.token_status || "").toLowerCase();
    if (status === "active") return "active";
    if (status === "used") return "used";
    if (status === "cancelled") return "cancelled";
    if (status === "verified") return "verified";
    return String(token.token_status_class || "unknown").toLowerCase();
  };

  function render(tokens) {
    const records = Array.isArray(tokens) ? tokens : [];
    const previous = new Map([...list.querySelectorAll("[data-token-card]")].map((card) => [card.dataset.tokenNumber, card.dataset.tokenStatus]));
    count.textContent = String(records.length);
    list.replaceChildren();
    if (!records.length) {
      const empty = root.querySelector("[data-server-empty]") || document.createElement("div");
      if (!empty.isConnected) {
        empty.className = "farmer-token-empty";
        empty.innerHTML = '<div class="farmer-token-empty-art" aria-hidden="true"><span>▦</span><i>✦</i><b>✓</b></div><span class="token-page-eyebrow">Nothing to show yet</span><h2>No digital tokens yet</h2><p>A token appears here after you book a schedule and the procurement centre approves your request.</p><a class="farmer-token-empty-action" href="/farmer/schedule">Explore schedules <span aria-hidden="true">→</span></a>';
        empty.dataset.tokenEmpty = "";
      }
      empty.hidden = false;
      list.append(empty);
      return;
    }

    root.querySelector("[data-server-empty]")?.remove();
    const fragment = document.createDocumentFragment();
    records.forEach((token) => {
      const statusClass = statusClassFor(token);
      const card = document.createElement("a");
      card.className = `farmer-token-card token-status-${statusClass}`;
      card.href = `/farmer/tokens/${encodeURIComponent(token.public_ref)}`;
      card.dataset.tokenCard = "";
      card.dataset.tokenStatus = statusClass;
      card.dataset.tokenNumber = token.token_number || "";
      const queueDetails = waitingStatus(token) && token.queue_position != null
        ? `<div class="farmer-token-queue"><span class="farmer-token-fact-icon" aria-hidden="true">≋</span><span><small>Queue position</small><strong>${escapeHTML(token.queue_position)}${token.waiting_time ? `<em> · ${escapeHTML(token.waiting_time)}</em>` : ""}</strong></span></div>`
        : "";
      const variety = token.crop_variety ? `<span> · ${escapeHTML(token.crop_variety)}</span>` : "";
      card.innerHTML = `
        <div class="farmer-token-card-top"><span class="farmer-token-crop-icon" aria-hidden="true">${/paddy|rice/i.test(token.crop_name || "") ? "🌾" : "✳"}</span><span class="farmer-token-status"><span class="farmer-token-status-dot" aria-hidden="true"></span>${escapeHTML(statusLabel(token))}</span></div>
        <div class="farmer-token-number-label">DIGITAL TOKEN</div>
        <strong class="farmer-token-number">${escapeHTML(token.token_number)}</strong>
        <h3 class="farmer-token-crop">${escapeHTML(token.crop_name)}${variety}</h3>
        <div class="farmer-token-facts">
          <div class="farmer-token-fact"><span class="farmer-token-fact-icon" aria-hidden="true">◷</span><span><small>Procurement date</small><strong>${escapeHTML(token.procurement_date)}</strong></span></div>
          <div class="farmer-token-fact"><span class="farmer-token-fact-icon" aria-hidden="true">↗</span><span><small>Approved quantity</small><strong>${escapeHTML(token.approved_quantity_display)} ${escapeHTML(token.quantity_unit)}</strong></span></div>
          <div class="farmer-token-fact farmer-token-fact-wide"><span class="farmer-token-fact-icon" aria-hidden="true">⌖</span><span><small>Procurement centre</small><strong>${escapeHTML(token.centre_name)}</strong></span></div>${queueDetails}
        </div>
        <span class="farmer-token-open">View token <span aria-hidden="true">→</span></span>`;
      if (previous.has(card.dataset.tokenNumber) && previous.get(card.dataset.tokenNumber) !== statusClass) {
        card.classList.add("farmer-token-status-changed");
        setTimeout(() => card.classList.remove("farmer-token-status-changed"), 650);
      }
      fragment.append(card);
    });
    list.append(fragment);
  }

  async function refresh({ force = false } = {}) {
    if (pending) return pending;
    if (force) window.HarvestFarmerCache.invalidate("tokens");
    const hasCards = Boolean(list.querySelector("[data-token-card]"));
    const hasEmptyState = Boolean(list.querySelector("[data-token-empty]"));
    const skeletons = root.querySelector("[data-token-skeletons]");
    skeletons.hidden = hasCards || hasEmptyState;
    pending = window.HarvestFarmerCache.loadPageData(
      "tokens",
      () => window.HarvestFarmerCache.requestJSON("/farmer/api/tokens"),
      (payload) => render(payload.tokens),
      { ttl: 15000, refresh: force },
    ).then(() => {
      error.hidden = true;
    }).catch(() => {
      error.hidden = false;
    }).finally(() => { skeletons.hidden = true; pending = null; });
    return pending;
  }

  retry?.addEventListener("click", () => refresh({ force: true }));
  document.addEventListener("harvestlink:farmer-tokens-refresh", () => refresh({ force: true }));
  window.addEventListener("focus", () => refresh({ force: true }));
  window.addEventListener("harvestlink:farmer-cache-invalidated", (event) => {
    if (event.detail?.keys?.some((key) => key === "tokens" || key === "bookings" || key === "queue:*")) refresh({ force: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh({ force: true });
  });
  refresh();
});
