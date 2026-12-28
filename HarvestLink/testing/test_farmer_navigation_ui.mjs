import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const css = await readFile(new URL("../static/css/farmer-pages.css", import.meta.url), "utf8");
const base = await readFile(new URL("../templates/farmer/base.html", import.meta.url), "utf8");
const nav = await readFile(new URL("../templates/farmer/shared/mobile-bottom-nav.html", import.meta.url), "utf8");
const commonJs = await readFile(new URL("../static/js/farmer-pages.js", import.meta.url), "utf8");

test("Farmer bottom nav is fixed, safe-area aware, and marks native active links", () => {
  assert.match(css, /\.mobile-page-body \.mobile-bottom-nav\s*\{[^}]*position:\s*fixed/s);
  assert.match(css, /calc\(8px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.mobile-page-body \.mobile-screen\s*\{[^}]*padding-bottom:\s*calc\(94px \+ env\(safe-area-inset-bottom\)\)/s);
  assert.match(css, /\.mobile-page-body \.mobile-bottom-nav a\.current::before/);
  assert.match(css, /\.mobile-page-body \.mobile-bottom-nav a\.current img/);
  assert.match(nav, /aria-current="page"/);
  assert.match(nav, /url_for\('farmer\.dashboard'\)/);
  assert.match(nav, /url_for\('farmer\.procurement_schedule'\)/);
  assert.match(nav, /url_for\('farmer\.my_bookings'\)/);
});

test("Farmer header back arrows are hidden but navigation/history stays native", () => {
  assert.match(css, /\.mobile-page-body \.screen-back\s*\{\s*display:\s*none\s*!important/);
  assert.match(base, /name="viewport"[^>]*viewport-fit=cover/);
  assert.match(css, /@view-transition\s*\{\s*navigation:\s*auto/);
  assert.doesNotMatch(commonJs, /pushState|replaceState|history\.back/);
  assert.match(commonJs, /form\[data-crop-delete-form\]/);
  assert.match(commonJs, /form\[data-farmer-login-form\]/);
  assert.match(commonJs, /window\.location\.assign\(result\.redirect_url\)/);
});

test("Farmer nav transitions respect reduced-motion preferences", () => {
  assert.match(css, /@media\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.mobile-page-body \.mobile-bottom-nav a\s*,[\s\S]*?transition:none/);
  assert.match(css, /@media\(prefers-reduced-motion:\s*reduce\)\{::view-transition-old\(root\),::view-transition-new\(root\)\{animation:none\}\}/);
});

test("Swipe navigation is limited to the five section tabs and preserves native vertical touch handling", () => {
  const destinations = commonJs.match(/path: "\/farmer\/(?:schedule|bookings|queue|profile)"/g) || [];
  assert.equal(destinations.length, 4);
  assert.match(commonJs, /path: "\/farmer\/", selectors: \["\.farmer-home-screen"\]/);
  assert.match(commonJs, /selectors: \["\.tracking-screen"\]/);
  assert.match(commonJs, /classList\.contains\("auth-page-body"\)/);
  assert.match(commonJs, /target\.closest\(\[/);
  assert.match(commonJs, /event\.touches\.length !== 1/);
  assert.match(commonJs, /Math\.abs\(deltaY\) > Math\.abs\(deltaX\) \* 0\.8/);
  assert.match(commonJs, /touch\.clientX < 28 \|\| touch\.clientX > window\.innerWidth - 28/);
  assert.match(commonJs, /window\.location\.assign\(destination\.path\)/);
  assert.doesNotMatch(commonJs, /preventDefault\(\)[\s\S]*harvestlink-farmer-swipe/);
  assert.match(css, /html\[data-farmer-swipe="left"\]::view-transition-new\(root\)/);
  assert.match(css, /html\[data-farmer-swipe="right"\]::view-transition-new\(root\)/);
});
