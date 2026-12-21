import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");

// The rows are drawn once hide.js is in. Kept as one promise, a download of it that dropped
// once stayed rejected: the counter stayed on "Loading the submissions of ..." with no rows,
// for that handle and every later one, until the page was reloaded.
test("a download of hide.js that failed is made again, and the list says so instead of staying on Loading", () => {
  const loader = /const loadHideView = \(\) => \{([\s\S]*?)\n\};/.exec(script);
  assert.ok(loader, "script.js has loadHideView");
  assert.match(loader[1], /\(error\) => \{[^}]*hideLoad = null;[^}]*early\.hide = null;[^}]*throw error;/, "the kept promise and the early one are dropped when the import rejects");
  const show = /const showResults = \(\) => \{([\s\S]*?)const counter = /.exec(script);
  assert.ok(show, "script.js has showResults");
  assert.match(show[1], /loadHideView\(\)\.then\(\(\) => showResults\(\), \(error\) => \{[^}]*byId\("counter"\)\.textContent = failureText\(error, state\.handle\);/, "the counter says why the rows are not drawn");
});
