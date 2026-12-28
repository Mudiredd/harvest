import { createClient } from "@supabase/supabase-js";

const configElement = document.getElementById("harvestlink-realtime-config");
const config = window.harvestlinkRealtimeConfig || (() => {
  try {
    return configElement ? JSON.parse(configElement.textContent || "{}") : {};
  } catch {
    return {};
  }
})();
let client = null;

export function getQueueRealtimeClient() {
  if (!config.url || !config.key || !config.token) return null;
  if (!client) {
    client = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { heartbeatIntervalMs: 15000 },
    });
  }
  if (config.token) client.realtime.setAuth(config.token);
  return client;
}

export function getQueueRealtimeConfigStatus() {
  return {
    configured: Boolean(config.url && config.key && config.token),
    url: config.url || null,
    hasPublishableKey: Boolean(config.key),
    hasScopedToken: Boolean(config.token),
  };
}
