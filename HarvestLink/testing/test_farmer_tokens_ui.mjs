import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const template = await readFile(new URL("../templates/farmer/tokens/index.html", import.meta.url), "utf8");
const styles = await readFile(new URL("../static/css/farmer-pages.css", import.meta.url), "utf8");
const script = await readFile(new URL("../static/js/farmer-tokens.js", import.meta.url), "utf8");
const routes = await readFile(new URL("../routes/farmer_routes.py", import.meta.url), "utf8");

test("Farmer token page renders actual token facts, queue details and lifecycle status classes", () => {
  for (const field of ["token.token_number", "token.crop_name", "token.approved_quantity_display", "token.procurement_date", "token.centre_name", "token.token_status_label"]) {
    assert.ok(template.includes(field), `template should display ${field}`);
  }
  assert.match(template, /token\.queue_position is not none/);
  for (const status of ["active", "verified", "used", "cancelled"]) assert.ok(styles.includes(`.token-status-${status}`));
  assert.match(routes, /status_labels = \{"Active": \("active", "Active"\)/);
});

test("token snapshots use the existing Farmer-owned query and no-store API", () => {
  assert.match(routes, /@farmer_bp\.get\("\/api\/tokens"\)/);
  assert.match(routes, /response\.headers\["Cache-Control"\] = "no-store"/);
  assert.match(routes, /WHERE b\.farmer_id = \?/);
  assert.match(script, /HarvestFarmerCache\.loadPageData/);
  assert.match(script, /requestJSON\("\/farmer\/api\/tokens"\)/);
  assert.match(script, /ttl: 15000/);
});

test("queue details are derived only for live waiting/called queue states", () => {
  assert.match(routes, /"queue_position"\]\s+is not None/);
  assert.match(routes, /"Now serving" if item\["queue_status"\] in \{"Called", "In Service"\}/);
  assert.match(routes, /f"~ \{item\['ahead'\] \* 15\} minutes" if item\["queue_status"\] == "Waiting"/);
  assert.match(script, /\["Waiting", "Called", "In Service"\]/);
});

test("token page includes reduced-motion-aware responsive cards and loading/empty/error states", () => {
  assert.match(template, /data-token-skeletons/);
  assert.match(template, /data-token-empty/);
  assert.match(template, /data-token-error/);
  assert.match(styles, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(styles, /@media\(min-width:600px\)/);
  assert.match(script, /data-token-retry/);
});
