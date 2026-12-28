import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const template = await readFile(new URL("../templates/procurement_center/queue/queue_management.html", import.meta.url), "utf8");
const script = await readFile(new URL("../static/procurement_center/js/admin-queue.js", import.meta.url), "utf8");
const styles = await readFile(new URL("../static/procurement_center/css/admin-queue.css", import.meta.url), "utf8");
const routes = await readFile(new URL("../routes/admin_routes.py", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
const scannerBundle = await readFile(new URL("../static/procurement_center/js/jsqr.bundle.js", import.meta.url), "utf8");

test("Manage Queue places QR scanning beside the existing Token ID input", () => {
  assert.match(template, /id="verify-token-id"/);
  assert.match(template, /queue-token-input-row[\s\S]*data-open-scanner/);
  assert.match(template, /data-verify-form[\s\S]*Verify Token/);
  assert.match(template, /data-scanner-dialog/);
  assert.match(template, /data-close-scanner/);
  assert.match(template, /data-scanner-message/);
  assert.match(template, /procurement_center\/js\/jsqr\.bundle\.js/);
  assert.doesNotMatch(template, /cdnjs\.cloudflare\.com\/ajax\/libs\/jsQR/);
  assert.match(scannerBundle, /jsQR/);
  assert.equal(packageJson.dependencies.jsqr, "1.4.0");
  assert.match(styles, /\.queue-token-input-row\s*\{/);
  assert.match(styles, /@media \(max-width: 768px\)/);
});

test("manual and scanned tokens share strict format validation and existing backend submission", () => {
  assert.match(script, /\^HL-BKG-\[0-9A-Fa-f\]\{10\}\$/);
  assert.match(script, /Token ID must match HL-BKG-/);
  assert.match(script, /Scanned QR is not a valid token ID/);
  assert.match(script, /requestSubmit\(\)/);
  assert.match(script, /async function verifyToken\(\)/);
  assert.match(script, /api\("\/procurement-center\/api\/queue\/scan"/);
  assert.match(script, /if \(verificationInFlight\) return/);
  assert.match(script, /clearVerificationInputs\(\)/);
});

test("manual and scanned verification show the loading dialog and preserve backend errors", () => {
  assert.match(template, /data-verification-loading/);
  assert.match(template, /Getting your details\.\.\./);
  assert.match(template, /Please wait while we verify your token\./);
  assert.match(template, /data-verification-loading-backdrop/);
  assert.match(styles, /\.verification-loading-spinner/);
  assert.match(script, /function showVerificationLoading\(\)/);
  assert.match(script, /function hideVerificationLoading\(\)/);
  assert.match(script, /showVerificationLoading\(\);[\s\S]*api\("\/procurement-center\/api\/queue\/scan"/);
  assert.match(script, /catch \(error\) \{\s*hideVerificationLoading\(\);\s*showVerification\(error\.message, "invalid"\);/);
  assert.match(script, /if \(verificationInFlight\) return/);
  assert.match(script, /tokenInput\.value = String\(tokenId\)\.trim\(\);[\s\S]*requestSubmit\(\)/);
});

test("scanner handles camera failure and stops streams on close or successful read", () => {
  assert.match(script, /!navigator\.mediaDevices\?\.getUserMedia/);
  assert.match(script, /Camera permission was denied/);
  assert.match(script, /Camera could not start on this device/);
  assert.match(script, /track\.stop\(\)/);
  assert.match(script, /function closeScanner\(\) \{ stopScanner\(\)/);
  assert.match(script, /if \(verificationInFlight \|\| cameraStartInFlight \|\| cameraStream \|\| scanning\) return/);
});

test("server verification remains centre-scoped and validates booking/token status", () => {
  const routeDefinition = routes.split('@admin_bp.post("/api/queue/scan")')[1].split('\ndef scan_farmer_token():')[0];
  const routeBody = routes.split('def scan_farmer_token():')[1].split('\n@', 1)[0];
  assert.match(routeDefinition, /@admin_login_required/);
  assert.match(routeBody, /slot\.centre_id=\?/);
  assert.match(routeBody, /booking_request_status.*Approved/);
  assert.match(routeBody, /token_status.*Active/);
  assert.match(routeBody, /verified_at/);
  assert.match(routeBody, /queue_entries WHERE booking_id=\?/);
});