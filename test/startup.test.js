import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");

// The rows of a lookup are drawn once hide.js is in, and the weakest tags and the rating
// strip once tags.js and rating-strip.js are. Asked for only then, each cost a round trip
// after the answer (or the saved copy) that the sentences, which load beside the page,
// did not. Over an 80 ms link with a 300 ms API, median of 15 runs: the strip came 67 ms
// sooner on a revisit (441 to 374 ms) and 110 ms sooner on a first lookup (787 to 677 ms),
// the first row at the same time as before (345 and 343 ms; 682 and 676 ms).
test("a visit with a handle to look up asks for the code of the list, the tags and the strip while the sentences load", () => {
  const early = /^const early = ([^;]*);/m.exec(script);
  assert.ok(early, "script.js starts the reads when it runs, not inside a function");
  for (const file of ["hide", "tags", "rating-strip"]) assert.match(early[1], new RegExp(`import\\("\\./${file}\\.js"\\)`));
  assert.match(early[1], /searchParams\.get\("handle"\)/, "the handle in the link counts");
  assert.match(early[1], /recall\("handle"\)/, "so does the remembered one");
  assert.match(early[1], /:\s*\{\}/, "a visit with no handle downloads none of them");
  assert.match(script, /hideLoad \?\?= \(early\.hide \?\? import\("\.\/hide\.js"\)\)/);
  assert.match(script, /tagsLoad \?\?= \(early\.tags \?\? import\("\.\/tags\.js"\)\)/);
  assert.match(script, /ratingLoad \?\?= \(early\.strip \?\? import\("\.\/rating-strip\.js"\)\)/);
});

test("showing or hiding the tags column does not sort and redraw the rows", () => {
  const handler = /byId\("doNotShowTags"\)\.addEventListener\("change", \(\) => \{([\s\S]*?)\n\}\);/.exec(script);
  assert.ok(handler, "the tags switch has its change handler");
  assert.doesNotMatch(handler[1], /render\(\)/, "the rows are in the same order whatever the column shows");
  assert.match(handler[1], /showTagColumn\(\)/);
});

test("a filter that matches no problem says so, in words, rather than showing 0 of the total", () => {
  assert.match(script, /shown === 0 \? text\.noMatchText/, "the list has a sentence for an empty result");
});
