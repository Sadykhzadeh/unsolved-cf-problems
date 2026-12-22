import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles/styles.css", import.meta.url), "utf8");
const header = "@media (pointer: coarse)";

// The text of the block opened by `header`, up to its matching brace.
const touchBlock = () => {
  const start = css.indexOf(header);
  assert.notEqual(start, -1, "the stylesheet has a block for a coarse pointer");
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error("unclosed block");
};

test("on a touch screen the small buttons, links, fields and labels are at least 32px tall", () => {
  const block = touchBlock().replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = block.split("}").map((part) => part.split("{").slice(-2));
  for (const selector of ["#refresh", "#pick", "#copyMarkdown", "#downloadCsv", ".tag-chip", "summary", ".check", "#filters input", "#handle", "td a", ".sort", ".hide"]) {
    const rule = rules.find(([head, body]) => body && head.split(",").some((part) => part.trim() === selector));
    assert.ok(rule, `${selector} is made bigger for a finger`);
    const height = /min-height:\s*(\d+)px/.exec(rule[1]) ?? /padding:\s*(\d+)px 0/.exec(rule[1]);
    assert.ok(height && Number(height[1]) >= 10, `${selector} has a height or padding`);
  }
  assert.ok([...block.matchAll(/min-height:\s*(\d+)px/g)].every((match) => Number(match[1]) >= 32));
});

// The date may wrap on a phone (the narrow-screen rule says so), but the rule that
// keeps it on one line is written after that block and has the same specificity as
// a bare `.when`, so it won and the Russian dates ("13 июл. 2014 г.") held the
// table 22px wider than its box at 360px.
test("the narrow-screen rule that lets a date wrap beats the one that keeps it on a line", () => {
  const narrow = css.slice(css.indexOf("@media only screen and (max-width: 600px)"));
  const wrap = /([^\s{},]*\.when)\s*\{\s*white-space:\s*normal/.exec(narrow);
  assert.ok(wrap, "the narrow-screen block lets a date wrap");
  const base = /(?:^|\n)\.when\s*\{\s*white-space:\s*nowrap/.exec(css);
  assert.ok(base, "the date does not wrap by default");
  const moreSpecific = wrap[1] !== ".when";
  const later = css.indexOf(wrap[0]) > base.index;
  assert.ok(moreSpecific || later, "the wrapping rule is not overridden by the default one");
});

test("a panel's summary keeps the arrow that says it opens", () => {
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(",").some((selector) => selector.trim() === "summary")) continue;
    assert.doesNotMatch(body, /display:/, "a summary that is not a list item has no arrow");
  }
});

test("the mouse layout does not take the touch sizes", () => {
  assert.ok(!/min-height:\s*36px/.test(css.replace(touchBlock(), "")));
});

// The narrow-screen rule lets any cell break inside a word, so a tags column
// squeezed to a few pixels became a stack of single letters, 480px tall for one
// problem. Tags keep to word breaks and the table scrolls sideways instead.
test("the narrow-screen block keeps tags from breaking inside a word", () => {
  const narrow = css.slice(css.indexOf("@media only screen and (max-width: 600px)"));
  const rule = /td\.tags\s*\{([^}]*)\}/.exec(narrow);
  assert.ok(rule, "the narrow-screen block has a rule for td.tags");
  assert.match(rule[1], /overflow-wrap:\s*normal/);
  assert.match(rule[1], /min-width:\s*\d/);
  assert.ok(narrow.indexOf("td.tags") > narrow.indexOf("overflow-wrap: anywhere"), "it comes after the rule it overrides");
});

// The Russian headers are single long words, and with their padding and the page's
// 8px margin on each side the table was 27px wider than a 360px screen (37px on a
// touch screen, where the hide button is wider): it scrolled sideways with nothing
// wrong in the data. Measured in a browser after the change: 360px at 360, 375 and 390.
test("the narrow-screen block shrinks the headers and lets the table into the page margin", () => {
  const narrow = css.slice(css.indexOf("@media only screen and (max-width: 600px)"));
  const header = /\n\s{4}th\s*\{([^}]*)\}/.exec(narrow);
  assert.ok(header, "the narrow-screen block has a rule for th alone");
  assert.ok(Number(/font-size:\s*(\d+)px/.exec(header[1])?.[1]) <= 11, "headers are 11px or less");
  assert.match(header[1], /padding:\s*\d+px 0[;\s]/, "headers have no side padding");
  const scroll = /\.table-scroll\s*\{([^}]*)\}/.exec(narrow);
  assert.ok(scroll, "the narrow-screen block has a rule for .table-scroll");
  assert.match(scroll[1], /margin:\s*0 -8px/);
});

// Between a phone and a laptop the table kept the 23px of the page, and its narrowest
// width, set by the headers and the tags column, was 750px in English and 930px in
// Russian with the tags on: it scrolled sideways on every tablet. Measured in a browser
// every pixel from 600 to 1000, in both languages, with and without tags, for every sort.
test("the table is smaller between the phone and the laptop widths", () => {
  const block = /@media only screen and \(min-width: (\d+)px\) and \(max-width: (\d+)px\)\s*\{\s*table\s*\{([^}]*)\}/.exec(css);
  assert.ok(block, "the stylesheet has a block for the widths above the phone rule");
  assert.equal(Number(block[1]), 601, "it starts where the phone rule stops");
  assert.ok(Number(block[2]) >= 940, "it reaches the width the widest table needs");
  assert.ok(Number(/font-size:\s*(\d+)px/.exec(block[3])?.[1]) <= 14);
});
