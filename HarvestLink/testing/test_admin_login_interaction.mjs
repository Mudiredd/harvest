import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const login = await readFile(new URL("../templates/procurement_center/auth/login.html", import.meta.url), "utf8");
const layout = await readFile(new URL("../static/procurement_center/css/admin-layout.css", import.meta.url), "utf8");
const components = await readFile(new URL("../static/procurement_center/css/admin-components.css", import.meta.url), "utf8");
const script = await readFile(new URL("../static/procurement_center/js/admin-auth.js", import.meta.url), "utf8");

test("Admin Login alone exposes the loading dialog and uses native required validation", () => {
  assert.match(login, /data-admin-login-form/);
  assert.match(login, /name="identity"[^>]*required/);
  assert.match(login, /name="password" type="password"[^>]*required/);
  assert.match(login, /data-admin-login-loading/);
  assert.match(login, /Welcome to HarvestLink!/);
  assert.match(login, /Verifying your admin credentials\.\.\./);
  assert.match(script, /adminLoginForm\.reportValidity\(\)/);
  assert.match(script, /adminLoginDialog\.showModal\(\)/);
  assert.match(script, /adminLoginForm\.dataset\.submitting === "true"/);
  assert.match(script, /method: "POST"/);
  assert.match(script, /headers: \{ Accept: "application\/json" \}/);
  assert.match(script, /title\.textContent = "Login successful! Welcome back\."/);
  assert.ok(script.indexOf('title.textContent = "Login successful! Welcome back."') > script.indexOf("if (!response.ok) throw new Error"));
  assert.match(script, /adminLoginDialog\.close\(\)/);
  assert.match(script, /errorMessage\.classList\.add\("visible"\)/);
});

test("Admin Login layout adapts to viewport and on-screen keyboard constraints", () => {
  assert.match(layout, /min-height: 100dvh/);
  assert.match(layout, /grid-template-columns: minmax\(280px, 38%\) minmax\(440px, 62%\)/);
  assert.match(layout, /@media \(max-width: 900px\)/);
  assert.match(layout, /@media \(max-width: 680px\)/);
  assert.match(layout, /@media \(max-height: 560px\) and \(max-width: 680px\)/);
  assert.match(layout, /overflow-x: hidden/);
  assert.match(components, /\.admin-auth-loading-dialog\{?/);
  assert.match(components, /admin-auth-loading-spinner/);
  assert.match(components, /prefers-reduced-motion/);
});

test("Admin authentication JavaScript is isolated from Farmer Login", () => {
  assert.match(login, /admin-auth\.js/);
  assert.doesNotMatch(login, /farmer-login/);
  assert.doesNotMatch(script, /farmer-login|farmer-login-loading/);
});