import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const template = await readFile(new URL("../HarvestLink/templates/farmer/queue/detail.html", import.meta.url), "utf8");
const css = await readFile(new URL("../HarvestLink/static/css/farmer-pages.css", import.meta.url), "utf8");
const realtime = await readFile(new URL("../HarvestLink/static/js/farmer-queue-realtime.js", import.meta.url), "utf8");

test("queue page shows live booking facts and status-oriented progress controls", () => {
  for (const selector of ["data-live-crop", "data-live-token", "data-live-approved", "data-live-date", "data-live-centre", "data-live-queue-position", "data-live-queue-ahead", "data-live-queue-wait", "data-live-queue-explainer"]) {
    assert.ok(template.includes(selector), `missing ${selector}`);
  }
  assert.match(template, /data-queue-progress-fill/);
  assert.match(realtime, /queue_entries/);
  assert.match(realtime, /data-queue-progress-fill/);
  assert.match(realtime, /data-live-queue-explainer/);
});

test("reschedule link is rendered only from the backend permission flag", () => {
  assert.match(template, /booking\.reschedule_allowed/);
  assert.match(template, /booking\.queue_active/);
  assert.match(realtime, /booking\.reschedule_allowed === false/);
  assert.match(css, /\.queue-reschedule-locked/);
});

test("queue page CSS has light cards, responsive laptop container, phone layout and reduced motion", () => {
  assert.match(css, /\.queue-booking-card,\.queue-live-card[^\{]*\{[^}]*background:#fff/);
  assert.match(css, /\.queue-page-content[^\{]*\{[^}]*width:min\(100%,1040px\)/);
  assert.match(css, /@media\(min-width:600px\)\{\.tracking-screen/);
  assert.match(css, /@media\(max-width:360px\)\{\.queue-page-content/);
  assert.match(css, /\.queue-progress-track>span[^\{]*\{[^}]*transition:width/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\.queue-booking-card/);
});
