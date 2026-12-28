import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const script = await readFile(new URL("../static/js/farmer-pages.js", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../templates/farmer/partials/dashboard-content.html", import.meta.url), "utf8");
const form = await readFile(new URL("../templates/farmer/crops/form.html", import.meta.url), "utf8");
const route = await readFile(new URL("../routes/farmer_routes.py", import.meta.url), "utf8");

test("crop deletion uses fetch with the existing POST form, CSRF field, and confirmation", () => {
  assert.match(dashboard, /data-crop-delete-form/);
  assert.match(dashboard, /onsubmit="return confirm\('Delete this crop submission\? This cannot be undone\.'\);"/);
  assert.match(dashboard, /name="csrf_token"/);
  assert.match(script, /form\.addEventListener\("submit", async \(event\) =>/);
  assert.match(script, /method: "POST"/);
  assert.match(script, /body: new FormData\(form\)/);
  assert.match(script, /headers: \{ Accept: "application\/json" \}/);
  assert.match(script, /credentials: "same-origin"/);
  assert.match(script, /card\.remove\(\)/);
  assert.match(script, /textContent = result\.message/);
  assert.match(script, /submitButton\.disabled = false/);
  assert.match(route, /if wants_json:\s+return jsonify\(message="Crop submission deleted\."/);
});

test("successful submission has one dashboard response and Continue dismisses its dialog", () => {
  assert.match(route, /return redirect\(url_for\(\s+"farmer\.dashboard", submission_id=inserted_submission\["id"\]/);
  assert.doesNotMatch(form, /data-crop-saved-dialog[\s\S]*?<form[^>]*action=/);
  assert.doesNotMatch(form, /data-crop-saved-dialog[\s\S]*?class="auth-submit" href=/);
  assert.match(dashboard, /data-crop-saved-dialog/);
  assert.match(dashboard, /data-close-crop-saved>Continue<\/button>/);
  assert.match(script, /querySelector\("\[data-close-crop-saved\]"\)\?\.addEventListener\("click"/);
  assert.match(dashboard, /id="submitted-crop-\{\{ submission\.id \}\}"/);
  assert.match(dashboard, /getElementById\("submitted-crop-\{\{ focus_submission_id \}\}"\)/);
});