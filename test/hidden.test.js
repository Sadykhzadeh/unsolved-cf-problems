import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A rule that sets `display` beats the browser's own for the hidden attribute, so an
// element the markup starts out hidden, and such a rule reaches, needs one of its own that
// hides it: the touch-screen rules showed the box for hidden problems to everybody.
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const css = read("styles/styles.css").replace(/\/\*[\s\S]*?\*\//g, "");

test("an element that starts out hidden is not shown by a style rule for its kind", () => {
  const shown = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /(?:^|[;\s])display:\s*(?!none)/.test(body))
    .flatMap(([, selectors]) => selectors.split(",").map((selector) => selector.trim()));
  const hidden = [...read("index.html").matchAll(/<(\w+)([^>]*\shidden(?=[\s>])[^>]*)>/g)].map(([, tag, attributes]) => ({
    tag, id: /\sid="([^"]+)"/.exec(attributes)[1], classes: (/\sclass="([^"]+)"/.exec(attributes)?.[1] ?? "").split(" "),
  }));
  assert.ok(hidden.length > 5, "the hidden elements are found");
  for (const { tag, id, classes } of hidden) {
    const reached = shown.some((selector) => selector === tag || selector === `#${id}` || classes.some((name) => selector === `.${name}`));
    if (reached) assert.match(css, new RegExp(`#${id}\\[hidden\\][^{}]*\\{[^{}]*display:\\s*none`), `#${id} shows although it is hidden`);
  }
});
