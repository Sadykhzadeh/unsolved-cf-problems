import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, submission } from "./page.js";

// script.js run as a whole, in the page it belongs to (see page.js): what a visitor sees
// after a lookup, a refusal, a search or Back, whatever functions it takes to get there.
const HISTORY = [
  submission(1520, "A", "WRONG_ANSWER", { rating: 1200, tags: ["dp"], at: 1_700_000_300 }),
  submission(1521, "B", "OK", { rating: 1400, tags: ["dp"], at: 1_700_000_200 }),
  submission(1522, "C", "TIME_LIMIT_EXCEEDED", { rating: 900, tags: ["graphs"], at: 1_700_000_100 }),
];
const OTHER = [submission(1600, "D", "WRONG_ANSWER", { rating: 1800, tags: ["trees"] })];
const answer = (url) => (url.includes("handle=tourist") ? HISTORY : OTHER);

test("a handle in the link is looked up, and its unsolved problems are listed easiest first", async () => {
  const page = await openPage({ search: "?handle=tourist", answer });
  assert.deepEqual(page.listed(), ["1522|C", "1520|A"]);
  assert.equal(page.text("counter"), "😱 Count of problems: 2");
  assert.deepEqual(page.calls, ["https://codeforces.com/api/user.status?handle=tourist&lang=en"]);
  await page.wait(300);
  assert.equal(page.document.title, "tourist - Unsolved Codeforces Problems");
});

test("a second visit shows the saved list at once, and asks for the newest submissions once it is ten minutes old", async () => {
  const { storage, cached } = await openPage({ search: "?handle=tourist", answer });
  const soon = await openPage({ search: "?handle=tourist", answer, storage, cached, now: 1_800_000_060_000 });
  assert.deepEqual(soon.listed(), ["1522|C", "1520|A"]);
  assert.deepEqual(soon.calls, []);
  const later = await openPage({ search: "?handle=tourist", answer, storage, cached, now: 1_800_000_660_000 });
  assert.deepEqual(later.listed(), ["1522|C", "1520|A"]);
  assert.deepEqual(later.calls, ["https://codeforces.com/api/user.status?handle=tourist&lang=en&from=1&count=300"]);
});

test("a handle Codeforces does not know is said to be unknown, and is not looked up on the next visit", async () => {
  const page = await openPage({
    search: "?handle=nobody",
    answer: () => ({ status: 400, payload: { status: "FAILED", comment: "handle: User with handle nobody not found" } }),
  });
  assert.equal(page.text("counter"), ":( There is no Codeforces user called \"nobody\".");
  assert.deepEqual(page.listed(), []);
  assert.equal(page.storage.get("handle"), "");
});

test("a lookup that fails keeps the saved list on screen and says how old it is", async () => {
  const { storage, cached } = await openPage({ search: "?handle=tourist", answer });
  const page = await openPage({
    search: "?handle=tourist", storage, cached, now: 1_800_000_000_000 + 2 * 3600_000, answer: () => new TypeError("Failed to fetch"),
  });
  assert.deepEqual(page.listed(), ["1522|C", "1520|A"]);
  assert.match(page.text("counter"), /^:\( Could not reach Codeforces\..* Showing what was saved 2 hours ago\.$/);
  assert.equal(page.byId("refresh").getAttribute("aria-disabled"), "false");
});

test("the answer for a handle that was replaced by another meanwhile is dropped", async () => {
  let release;
  const slow = new Promise((resolve) => {
    release = () => resolve(HISTORY);
  });
  const page = await openPage({ search: "?handle=tourist", answer: (url) => (url.includes("handle=tourist") ? slow : OTHER) });
  await page.lookup("Petr");
  await page.wait(2000);
  assert.deepEqual(page.listed(), ["1600|D"]);
  release();
  await page.settle();
  assert.deepEqual(page.listed(), ["1600|D"]);
  assert.match(page.byId("tableCaption").textContent, /Petr/);
});

test("Back returns to the handle, sort and filters of the list before", async () => {
  const page = await openPage({ search: "?handle=tourist&sort=-tries&nogym=1", answer });
  assert.deepEqual(page.listed(), ["1522|C", "1520|A"]);
  await page.wait(300);
  await page.lookup("Petr");
  await page.wait(2000);
  assert.deepEqual(page.listed(), ["1600|D"]);
  assert.deepEqual(page.entries(), ["?handle=tourist&sort=-tries&nogym=1", "?handle=Petr&sort=-tries&nogym=1"]);
  await page.back();
  assert.deepEqual(page.listed(), ["1522|C", "1520|A"]);
  assert.equal(page.byId("handle").value, "tourist");
});

test("typing in the search box narrows the list and the link, and the keys work outside the fields only", async () => {
  const page = await openPage({ search: "?handle=tourist", answer });
  page.press("/");
  assert.equal(page.document.activeElement.id, "searchTask");
  page.type("searchTask", "1520a");
  assert.deepEqual(page.listed(), ["1520|A"]);
  assert.equal(page.text("shown"), "Showing 1 of 2");
  await page.wait(300);
  assert.deepEqual(page.entries(), ["?handle=tourist&q=1520a&sort=rating"]);
  page.press("j");
  await page.settle();
  assert.equal(page.row("1520|A").classList.contains("highlight"), false);
  page.document.activeElement = page.document.body;
  page.press("j");
  await page.settle();
  page.press("o");
  await page.settle();
  assert.deepEqual(page.opened, ["https://codeforces.com/contest/1520/problem/A"]);
});

test("a hidden problem stays hidden on the next visit until it is brought back", async () => {
  const first = await openPage({ search: "?handle=tourist", answer });
  first.row("1522|C").querySelector("button.hide").click();
  assert.deepEqual(first.listed(), ["1520|A"]);
  const second = await openPage({ search: "?handle=tourist", answer, storage: first.storage, cached: first.cached });
  assert.deepEqual(second.listed(), ["1520|A"]);
  second.byId("showHidden").click();
  second.row("1522|C").querySelector("button.hide").click();
  assert.deepEqual(second.listed(), ["1522|C", "1520|A"]);
});

test("the page works with the storage and the cache blocked", async () => {
  const page = await openPage({ search: "?handle=tourist&friend=Petr", answer, writable: () => false });
  globalThis.caches.open = async () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  await page.wait(2000);
  assert.deepEqual(page.calls.length, 2);
  assert.equal(page.text("friendStatus"), "");
  await page.lookup("Petr");
  await page.wait(2000);
  assert.deepEqual(page.byId("tableCaption").textContent, "Problems Petr has tried and not solved");
  assert.equal(page.storage.size, 0);
});
