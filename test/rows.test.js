import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, submission } from "./page.js";

// The rows of the list through a refresh, a sort and the upsolve view: which ones are built
// again, and where the keyboard focus goes. script.js runs in its page (see page.js).
const OPENED = 1_800_000_000_000;
const HISTORY = [
  submission(1520, "A", "WRONG_ANSWER", { rating: 1200, tags: ["dp"], at: 1_700_000_300 }),
  submission(1521, "B", "WRONG_ANSWER", { rating: 1400, tags: ["dp"], at: 1_700_000_200 }),
  submission(1522, "C", "TIME_LIMIT_EXCEEDED", { rating: 900, tags: ["graphs"], at: 1_700_000_100 }),
];
const since = (...submissions) => [...submissions, ...HISTORY];
const later = OPENED / 1000 + 60;

// Opens the page and counts the rows it builds and the times it fills the table from here on.
const watch = (page) => {
  const seen = { built: 0, filled: 0 };
  const { createElement } = page.document;
  page.document.createElement = (tag) => {
    if (tag === "tr") seen.built += 1;
    return createElement(tag);
  };
  const table = page.byId("table-list");
  const { replaceChildren } = table;
  table.replaceChildren = (...nodes) => {
    seen.filled += 1;
    replaceChildren.apply(table, nodes);
  };
  return seen;
};

const refresh = async (page) => {
  await page.wait(2000);
  page.byId("refresh").click();
  await page.settle();
};

test("a refresh that finds nothing new leaves the rows in the page alone", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  const seen = watch(page);
  await refresh(page);
  assert.equal(page.calls.length, 2);
  assert.deepEqual(seen, { built: 0, filled: 0 });
  assert.deepEqual(page.listed(), ["1522|C", "1520|A", "1521|B"]);
});

test("a refresh builds only the rows that changed, and drops the solved ones", async () => {
  let answer = HISTORY;
  const page = await openPage({ search: "?handle=tourist", answer: () => answer });
  const kept = page.row("1521|B");
  const seen = watch(page);
  answer = since(
    submission(1520, "A", "TIME_LIMIT_EXCEEDED", { rating: 1200, tags: ["dp"], at: later }),
    submission(1522, "C", "OK", { rating: 900, tags: ["graphs"], at: later }),
  );
  await refresh(page);
  assert.deepEqual(page.listed(), ["1520|A", "1521|B"]);
  assert.equal(page.row("1520|A").children[5].textContent, "2");
  assert.equal(page.row("1520|A").children[6].textContent, "TLE 4");
  assert.equal(page.row("1521|B"), kept);
  assert.equal(seen.built, 1);
});

test("the rows of one handle are not kept for the next", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  page.row("1520|A").querySelector("button.hide").click();
  await page.lookup("Petr");
  await page.wait(2000);
  assert.deepEqual(page.listed(), ["1522|C", "1520|A", "1521|B"]);
  assert.equal(page.row("1520|A").classList.contains("dismissed"), false);
});

test("the solved counts and the notes on the problem ids reach the rows already on the list", async () => {
  const rest = ["B", "C", "D"].map((index) => ({ contestId: 1520, index, name: `Problem 1520${index}`, tags: [] }));
  const problems = [...HISTORY.map(({ problem }) => problem), ...rest];
  const api = (url) => (url.includes("problemset.problems")
    ? { problems, problemStatistics: [{ contestId: 1520, index: "A", solvedCount: 77 }] }
    : url.includes("user.rating") ? [] : HISTORY);
  const page = await openPage({ search: "?handle=tourist", answer: api });
  const cells = () => page.row("1520|A").children;
  assert.equal(cells()[4].textContent, "-");
  page.byId("upsolve").click();
  await page.wait(5000);
  assert.equal(cells()[4].textContent, "77");
  assert.equal(cells()[0].querySelector("a").title, "Solved 0 of 4 in this contest");
  page.byId("upsolve").click();
  assert.equal(cells()[0].querySelector("a").title, "");
});

test("the keyboard focus stays on its row through a refresh, and moves to the next one when it is solved", async () => {
  let answer = HISTORY;
  const page = await openPage({ search: "?handle=tourist", answer: () => answer });
  const focused = () => [page.document.activeElement.className, page.document.activeElement.closest("tr")?.querySelector(".problemId").textContent];
  // Refresh itself takes a click, so the list is searched for again from the handle field.
  const again = async () => {
    await page.wait(2000);
    page.byId("start").click();
    await page.settle();
  };
  page.row("1520|A").querySelector("button.hide").focus();
  answer = since(submission(1520, "A", "TIME_LIMIT_EXCEEDED", { rating: 1200, tags: ["dp"], at: later }));
  await again();
  assert.deepEqual(focused(), ["hide", "1520|A"], "its row was built again");
  answer = [submission(1522, "C", "OK", { rating: 900, at: later }), ...answer];
  await again();
  assert.deepEqual(focused(), ["hide", "1520|A"], "its row moved");
  answer = [submission(1520, "A", "OK", { rating: 1200, tags: ["dp"], at: later }), ...answer];
  await again();
  assert.deepEqual(focused(), ["hide", "1521|B"], "its problem was solved");
});

test("drawing the list does not take the focus from a field", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  page.byId("searchTask").focus();
  page.byId("ratingLabel").click();
  assert.equal(page.document.activeElement.id, "searchTask");
});
