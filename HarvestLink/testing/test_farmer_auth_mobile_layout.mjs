import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const base = await readFile(new URL("../templates/farmer/base.html", import.meta.url), "utf8");
const css = await readFile(new URL("../static/css/farmer-pages.css", import.meta.url), "utf8");
const js = await readFile(new URL("../static/js/farmer-pages.js", import.meta.url), "utf8");
const login = await readFile(new URL("../templates/farmer/auth/login.html", import.meta.url), "utf8");
const register = await readFile(new URL("../templates/farmer/auth/register.html", import.meta.url), "utf8");
const recovery = await readFile(new URL("../templates/farmer/auth/forgot_password.html", import.meta.url), "utf8");

test("auth-only body class scopes viewport clipping away from regular Farmer pages", () => {
  assert.match(base, /auth-page-body/);
  assert.match(css, /\.auth-page-body\{[^}]*height:var\(--auth-viewport-height,100dvh\);overflow:hidden/s);
  assert.match(css, /\.auth-page-body>\.auth-screen\{[^}]*overflow-y:auto;overflow-x:hidden/s);
  assert.match(css, /\.mobile-page-body\.auth-page-body>\.mobile-screen\.auth-screen\s*\{\s*padding-bottom:\s*max\(12px, env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.farmer-home-screen \.dashboard-scroll-content\{display:block;min-height:0;flex:none;overflow:visible/);
});

test("keyboard resizing uses VisualViewport only on authentication pages", () => {
  assert.match(js, /document\.body\.classList\.contains\("auth-page-body"\)/);
  assert.match(js, /window\.visualViewport\.addEventListener\("resize"/);
  assert.match(js, /--auth-viewport-height/);
  assert.match(js, /window\.visualViewport\.addEventListener\("scroll"/);
});

test("auth presentation changes leave server-driven forms and validations intact", () => {
  assert.match(login, /method="post" action="\{\{ url_for\('farmer\.login'\) \}\}"/);
  assert.match(login, /name="csrf_token"/);
  assert.match(login, /name="mobile"[^>]*required/);
  assert.match(login, /name="password" type="password"[^>]*required/);
  assert.match(register, /method="post" action="\{\{ url_for\('farmer\.register_submit'\) \}\}"/);
  assert.match(register, /name="mobile"[^>]*pattern="\[0-9\]\{10\}"/);
  assert.match(register, /name="password" type="password"[^>]*minlength="8"/);
  assert.match(recovery, /method="post" action="\{\{ url_for\('farmer\.forgot_password'\) \}\}"/);
  assert.match(recovery, /name="csrf_token"/);
});

test("Farmer login shows the themed loading dialog and only welcomes after authentication", () => {
  assert.match(login, /data-farmer-login-form/);
  assert.match(login, /data-farmer-login-loading/);
  assert.match(login, /Welcome to HarvestLink!/);
  assert.match(login, /Verifying your details\.\.\./);
  assert.match(css, /\.auth-loading-dialog\{width:min\(340px,calc\(100% - 40px\)\)/);
  assert.match(css, /\.auth-loading-spinner\{[^}]*animation:auth-spin/s);
  assert.match(js, /farmerLoginForm\.reportValidity\(\)/);
  assert.match(js, /farmerLoginForm\.dataset\.submitting === "true"/);
  assert.match(js, /farmerLoginDialog\.showModal\(\)/);
  assert.match(js, /if \(!response\.ok\) throw new Error/);
  assert.match(js, /loginTitle\.textContent = "Login successful! Welcome back\."/);
  assert.ok(js.indexOf('loginTitle.textContent = "Login successful! Welcome back."') > js.indexOf("if (!response.ok) throw new Error"));
  assert.match(js, /farmerLoginDialog\.close\(\)/);
  assert.match(js, /loginError\.textContent = error instanceof Error \? error\.message/);
});
