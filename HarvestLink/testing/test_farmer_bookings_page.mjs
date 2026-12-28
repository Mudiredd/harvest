import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const template = await readFile(new URL("../templates/farmer/bookings/index.html", import.meta.url), "utf8");
const styles = await readFile(new URL("../static/css/farmer-pages.css", import.meta.url), "utf8");
const realtime = await readFile(new URL("../static/js/farmer-bookings-realtime.js", import.meta.url), "utf8");

test("My Bookings page binds fields to live Flask booking records", () => {
  for (const field of ["crop_name", "crop_variety", "public_ref", "requested_quantity", "approved_quantity", "procurement_date", "centre_name", "booking_status_label"]) {
    assert.ok(template.includes(`booking.${field}`), `expected template to render ${field}`);
  }
  assert.match(template, /url_for\('farmer\.booking_request_submitted'/);
  assert.match(template, /url_for\('farmer\.booking_queue'/);
  assert.doesNotMatch(template, /PADDY1025|PREVIEW_BOOKINGS/);
});

test("booking view groups all request lifecycle states and exposes mobile-friendly actions", () => {
  for (const state of ["pending", "approved", "rejected", "cancelled", "completed"]) {
    assert.ok(
      template.includes(`booking_status_key == '${state}'`) ||
        template.includes(`booking-status--{{ booking.booking_status_key }}`) && styles.includes(`.booking-status--${state}`),
      `missing ${state} status presentation`,
    );
  }
  assert.match(template, /booking-summary/);
  assert.match(template, /Browse schedules/);
  assert.match(styles, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(styles, /calc\(184px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(styles, /\.bookings-screen\{position:relative;min-height:100svh;height:auto;overflow:visible/);
  assert.match(styles, /\.bookings-screen \.mobile-bottom-nav\{position:fixed/);
});

test("Supabase realtime rendering keeps all booking groups and summary counts synchronized", () => {
  assert.match(realtime, /data-attention-bookings/);
  assert.match(realtime, /\["rejected", "cancelled"\]\.includes\(booking\.booking_status_key\)/);
  assert.match(realtime, /overviewCounts\[2\]/);
});
