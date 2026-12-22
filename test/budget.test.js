import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

// What a first visit to the English page downloads before a lookup: the page, the
// stylesheet, and every script the page reaches through static imports, plus the
// English sentences, which load beside the page (see script.js). Lazily imported
// modules are not part of it: they are read on first use, and that is the point.
// Raised only on purpose, when a change is worth the bytes. The touch-screen block
// of the stylesheet (a 36px row for the small controls) added 290; asking for hide.js
// with the sentences, a round trip sooner for every visit with a handle, added 57, and
// the narrow-screen rules for the table headers 54, and the smaller table up to 960px 57, and
// asking for tags.js and rating-strip.js with them 36, and finding the copies of a name
// through a map instead of a filter per name in foldSubmissions 20, and showing the tags
// column without sorting and redrawing the rows 13, and the sentence for a filter that
// matches no problem 28, and keeping failed parallel copies listed when a nearby copy is
// solved in a later part of the history (foldSubmissions keeps each copy's attempts) 763,
// and the copies a newer row takes over being kept or listed on their own (95 more).
const FIRST_VISIT_GZIP_BUDGET = 36832;

const root = new URL("../", import.meta.url);
const read = (file) => readFileSync(new URL(file, root));

// The local files the page names in its markup, and the local modules those files
// import statically, followed through the whole graph. Absolute links, fragments and
// queries are not files of this page.
const firstVisitFiles = () => {
  const html = read("index.html").toString("utf8");
  const named = [...html.matchAll(/<(?:link|script)\b[^>]*?\b(?:href|src)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((path) => !/^([a-z]+:|\/\/|#|\?)/i.test(path))
    .map((path) => path.replace(/^\.\//, ""));
  const files = new Set(["index.html", "strings-en.js"]);
  const queue = [...named];
  while (queue.length > 0) {
    const file = queue.shift();
    if (files.has(file)) continue;
    files.add(file);
    if (!file.endsWith(".js")) continue;
    // Static imports only: a dynamic import("...") has no "from" and is not matched.
    for (const match of read(file).toString("utf8").matchAll(/import\s+[^;]*?\sfrom\s+"\.\/([^"]+)"/g)) {
      queue.push(match[1]);
    }
  }
  return [...files];
};

test("the first visit to the English page downloads no more than its budget", () => {
  const files = firstVisitFiles();
  const sizes = files.map((file) => ({ file, gzip: gzipSync(read(file), { level: 9 }).length }));
  const total = sizes.reduce((sum, { gzip }) => sum + gzip, 0);
  assert.ok(
    total <= FIRST_VISIT_GZIP_BUDGET,
    `first visit is ${total} bytes gzipped, over the budget of ${FIRST_VISIT_GZIP_BUDGET}: ${JSON.stringify(sizes)}`,
  );
});

test("the lazily imported modules are not part of the first visit", () => {
  const files = firstVisitFiles();
  const modules = readdirSync(root).filter((file) => file.endsWith(".js"));
  const named = modules
    .flatMap((file) => [...read(file).toString("utf8").matchAll(/\bimport\("\.\/([\w-]+\.js)"\)/g)].map((match) => match[1]));
  assert.ok(named.includes("friend.js"), "the modules read on first use are found");
  for (const lazy of [...named, ...modules.filter((file) => file.startsWith("lib-")), "strings-ru.js"]) {
    assert.equal(files.includes(lazy), false, `${lazy} is read on first use, not on a first visit`);
  }
});
