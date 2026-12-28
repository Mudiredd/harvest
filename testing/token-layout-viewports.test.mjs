import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const css = await readFile(new URL("../HarvestLink/static/css/farmer-pages.css", import.meta.url), "utf8");
const template = await readFile(new URL("../HarvestLink/templates/farmer/tokens/index.html", import.meta.url), "utf8");
const stylesheet = css.slice(css.indexOf("/* Farmer Digital Tokens — responsive, cache-refreshed token cards. */"), css.indexOf("/* Procurement schedule page"));

function mediaBody(query) {
  const start = stylesheet.indexOf(query);
  if (start < 0) return "";
  const open = stylesheet.indexOf("{", start);
  let depth = 1;
  for (let index = open + 1; index < stylesheet.length; index += 1) {
    if (stylesheet[index] === "{") depth += 1;
    if (stylesheet[index] === "}" && --depth === 0) return stylesheet.slice(open + 1, index);
  }
  return "";
}

function gridDeclaration(source) {
  return source.match(/\.token-card-list\{[^}]*grid-template-columns:([^;}]+)/)?.[1] || "";
}

test("token content width and card columns remain balanced at requested viewport widths", () => {
  const desktopGrid = gridDeclaration(mediaBody("@media(min-width:600px)"));
  const wideDesktopGrid = gridDeclaration(mediaBody("@media(min-width:1100px)"));
  const phoneGrid = gridDeclaration(mediaBody("@media(max-width:599px)"));
  const baseGrid = gridDeclaration(stylesheet);
  for (const width of [360, 390, 768, 1366, 1920]) {
    assert.match(stylesheet, /\.token-page-content\{[^}]*width:min\(100%,1040px\)/, `centered capped content at ${width}px`);
    const columns = width < 600 ? phoneGrid || baseGrid : (width >= 1100 ? wideDesktopGrid || desktopGrid : desktopGrid);
    assert.ok(columns, `card grid breakpoint exists at ${width}px`);
    if (width < 600) assert.equal(columns, "minmax(0,1fr)", `single column at ${width}px`);
    else assert.equal(columns, "repeat(2,minmax(0,1fr))", `two balanced columns at ${width}px`);
    assert.doesNotMatch(columns, /\bauto-fill\b|\bauto-fit\b/);
  }
});

test("token cards and text use opaque light surfaces and readable dark foregrounds", () => {
  assert.match(stylesheet, /\.farmer-token-card\{[^}]*background:#fff[^}]*color:#2f3527/);
  assert.match(stylesheet, /\.farmer-token-number\{[^}]*color:#3e4f1d/);
  assert.match(stylesheet, /\.token-page-intro h2\{[^}]*color:#303326/);
  assert.doesNotMatch(stylesheet, /backdrop-filter/);
  for (const status of ["active", "verified", "used", "cancelled"]) assert.match(stylesheet, new RegExp(`\\.token-status-${status}\\{[^}]*--token-accent:#`));
  assert.match(template, /farmer-token-status/);
});
