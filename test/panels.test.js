import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, submission } from "./page.js";

// The upsolve view and the panels over the list, through lookups that overlap and lists
// that are drawn again: script.js runs in its page (see page.js).
const HISTORY = [
  submission(1520, "A", "WRONG_ANSWER", { rating: 1200, tags: ["dp"], at: 1_700_000_300, participantType: "PRACTICE" }),
  submission(1522, "C", "TIME_LIMIT_EXCEEDED", { rating: 1500, tags: ["graphs"], at: 1_700_000_100 }),
];
const PROBLEMSET = {
  problems: [
    { contestId: 1520, index: "F", name: "Problem 1520F", rating: 2100, tags: ["flows"] },
    { contestId: 1600, index: "G", name: "Problem 1600G", rating: 2400, tags: ["fft"] },
  ],
  problemStatistics: [],
};

test("the contests of the handle looked up before do not replace those of the one on screen", async () => {
  let release;
  const slow = new Promise((resolve) => {
    release = () => resolve([{ contestId: 1520 }]);
  });
  const page = await openPage({
    search: "?handle=tourist&upsolve=1",
    answer: (url) => (url.includes("problemset.problems") ? PROBLEMSET
      : url.includes("user.rating?handle=tourist") ? slow
        : url.includes("user.rating") ? [{ contestId: 1600 }] : HISTORY),
  });
  await page.wait(5000);
  assert.ok(page.calls.at(-1).includes("user.rating?handle=tourist"));
  await page.lookup("Petr");
  await page.wait(5000);
  assert.deepEqual(page.listed(), ["1520|A", "1522|C", "1600|G"]);
  release();
  await page.settle();
  page.byId("friendMark").click();
  assert.deepEqual(page.listed(), ["1520|A", "1522|C", "1600|G"], "the list is drawn again with Petr's contests");
});

test("a problem without a contest in the problem list does not cost the never-tried ones", async () => {
  const problems = [{ problemsetName: "acmsguru", index: "553", name: "Sculpture", tags: [] }, ...PROBLEMSET.problems];
  const page = await openPage({
    search: "?handle=tourist&upsolve=1",
    answer: (url) => (url.includes("problemset.problems") ? { problems, problemStatistics: [] }
      : url.includes("user.rating") ? [{ contestId: 1520 }] : HISTORY),
  });
  await page.wait(5000);
  assert.deepEqual(page.listed(), ["1520|A", "1522|C", "1520|F"]);
});

test("sorting the By tag table from the keyboard keeps the focus on the column", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  page.byId("byTag").open = true;
  page.fire(page.byId("byTag"), "toggle");
  await page.settle();
  const tags = () => page.byId("byTagBody").querySelectorAll("button.tag-chip").map((chip) => chip.textContent);
  const button = () => page.byId("byTagBody").querySelector("button[data-key=\"median\"]");
  button().focus();
  page.press("Enter");
  assert.deepEqual(tags(), ["graphs", "dp"]);
  assert.equal(page.document.activeElement, button());
  page.press("Enter");
  assert.deepEqual(tags(), ["dp", "graphs"]);
  assert.equal(page.document.activeElement, button());
});

test("a refresh leaves the focus on the weak tag or the rating band it was on", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  const again = async () => {
    await page.wait(2000);
    page.byId("start").click();
    await page.settle();
  };
  page.byId("weakTagsList").querySelector("[data-tag=\"graphs\"]").focus();
  await again();
  assert.equal(page.document.activeElement.dataset.tag, "graphs");
  page.byId("ratingBars").children[0].focus();
  page.press("End");
  assert.equal(page.document.activeElement.dataset.from, "1500");
  await again();
  assert.equal(page.document.activeElement.dataset.from, "1500");
  assert.equal(page.document.activeElement.isConnected, true);
});
