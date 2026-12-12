import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");

// The rows of a lookup are drawn once hide.js is in. Asked for only then, it cost a
// round trip after the answer (or after the saved copy) that the sentences, which
// load beside the page, did not: 389 ms to the first row on a revisit over an 80 ms
// link, 306 ms with the two asked for together.
test("a visit with a handle to look up asks for the hide code while the sentences load", () => {
  const early = /^const hideEarly = ([^;]*);/m.exec(script);
  assert.ok(early, "script.js starts the read of hide.js when it runs, not inside a function");
  assert.match(early[1], /import\("\.\/hide\.js"\)/);
  assert.match(early[1], /searchParams\.get\("handle"\)/, "the handle in the link counts");
  assert.match(early[1], /recall\("handle"\)/, "so does the remembered one");
  assert.match(early[1], /:\s*null/, "a visit with no handle does not download it");
  assert.match(script, /hideLoad \?\?= \(hideEarly \?\? import\("\.\/hide\.js"\)\)/);
});
