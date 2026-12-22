import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, submission } from "./page.js";

// What the page shows while a lookup is under way, when it fails, and when what the
// browser kept is damaged: script.js run in its page (see page.js).
const HISTORY = [
  submission(1520, "A", "WRONG_ANSWER", { rating: 1200, tags: ["dp"], at: 1_700_000_300 }),
  submission(1522, "C", "TIME_LIMIT_EXCEEDED", { rating: 900, tags: ["graphs"], at: 1_700_000_100 }),
];
const OPENED = 1_800_000_000_000;
const HOUR = 3600_000;

test("the list on screen is copied as Markdown and downloaded as CSV, as filtered", async () => {
  const page = await openPage({ search: "?handle=tourist&tag=dp", answer: () => HISTORY });
  page.byId("copyMarkdown").click();
  await page.settle();
  assert.equal(page.copied.length, 1);
  assert.match(page.copied[0], /1520\\\|A/);
  assert.doesNotMatch(page.copied[0], /1522/);
  assert.equal(page.text("exportStatus"), "Copied 1 problems as a Markdown table.");
  const files = [];
  const { createObjectURL } = URL;
  URL.createObjectURL = (blob) => {
    files.push(blob);
    return "blob:list";
  };
  try {
    page.byId("downloadCsv").click();
    await page.settle();
  } finally {
    URL.createObjectURL = createObjectURL;
  }
  const bytes = new Uint8Array(await files[0].arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "the file starts with a byte order mark");
  assert.match(new TextDecoder().decode(bytes), /\r\n1520\|A,Problem 1520A,1200,,dp,1,WA 4,/);
});

test("an export whose code cannot be downloaded says so, and works once it can be", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY, without: ["export.js"] });
  page.byId("copyMarkdown").click();
  await page.settle();
  assert.equal(page.text("exportStatus"), "Could not copy here. Download the CSV instead.");
  page.byId("downloadCsv").click();
  await page.settle();
  assert.equal(page.text("exportStatus"), "Could not download the CSV here.");
  page.download("export.js");
  page.byId("copyMarkdown").click();
  await page.settle();
  assert.equal(page.text("exportStatus"), "Copied 2 problems as a Markdown table.");
});
