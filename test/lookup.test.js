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
  assert.equal(page.text("exportStatus"), "Problems copied as a Markdown table: 1.");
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
  assert.equal(page.text("exportStatus"), "Problems copied as a Markdown table: 2.");
});

test("while a saved list is checked for changes the page says so, until the answer or the failure is in", async () => {
  const saved = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  let finish;
  const page = await openPage({
    search: "?handle=tourist", storage: saved.storage, cached: saved.cached, now: OPENED + 2 * HOUR,
    answer: () => new Promise((resolve) => { finish = resolve; }),
  });
  assert.deepEqual(page.listed(), ["1522|C", "1520|A"]);
  assert.equal(page.text("savedAgo"), "Checking Codeforces for changes...");
  finish(HISTORY);
  await page.settle();
  assert.equal(page.text("savedAgo"), "Updated just now.");
  await page.wait(2 * 60_000);
  assert.equal(page.text("savedAgo"), "Updated 2 minutes ago.");
  page.byId("refresh").click();
  await page.settle();
  assert.equal(page.text("savedAgo"), "Checking Codeforces for changes...");
  finish(new TypeError("Failed to fetch"));
  await page.settle();
  assert.equal(page.text("savedAgo"), "Updated 2 minutes ago.");
});

test("opening and closing About during a lookup leaves the line on what became of it", async () => {
  let finish;
  const page = await openPage({ search: "?handle=tourist", answer: () => new Promise((resolve) => { finish = resolve; }) });
  const about = async () => {
    page.byId("about").click();
    await page.settle();
  };
  await about();
  assert.equal(page.text("counter"), "");
  await about();
  assert.equal(page.text("counter"), "Loading the submissions of tourist...");
  await about();
  finish(new TypeError("Failed to fetch"));
  await page.settle();
  await about();
  assert.equal(page.text("counter"), ":( Could not reach Codeforces. Check your connection and try again.");
  await about();
  await about();
  assert.equal(page.text("counter"), ":( Could not reach Codeforces. Check your connection and try again.");
});

test("searching for the same handle with About open brings the list back, also when the search fails", async () => {
  let answer = HISTORY;
  const page = await openPage({ search: "?handle=tourist", answer: () => answer });
  page.byId("about").click();
  await page.settle();
  assert.deepEqual(page.listed(), []);
  answer = new TypeError("Failed to fetch");
  await page.lookup("tourist");
  await page.wait(2000);
  assert.deepEqual(page.listed(), ["1522|C", "1520|A"]);
  assert.match(page.text("counter"), /Showing what was saved/);
  assert.equal(page.byId("filters").hidden, false);
});

const LOOKUPS = "unsolved-cf-problems:lookups";

test("a lookup is saved although the copies kept before it are damaged or stamped ahead of the clock", async () => {
  const seed = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  const store = JSON.parse(seed.storage.get(LOOKUPS));
  const [copy] = Object.values(store.entries);
  store.entries = {
    "en:broken": null,
    "en:a": { ...copy, savedAt: OPENED + 1000 * HOUR },
    "en:b": { ...copy, savedAt: OPENED + 2000 * HOUR },
    "en:c": { ...copy, savedAt: OPENED + 3000 * HOUR },
  };
  const page = await openPage({
    search: "?handle=Petr", answer: () => HISTORY, storage: new Map([[LOOKUPS, JSON.stringify(store)]]),
  });
  assert.equal(page.text("counter"), "😱 Count of problems: 2");
  const kept = Object.keys(JSON.parse(page.storage.get(LOOKUPS)).entries);
  assert.equal(kept.length, 3);
  assert.ok(kept.includes("en:petr"), "the lookup just made is kept");
});

test("a saved list with a damaged time is looked up again instead of leaving the page empty", async () => {
  const { storage } = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  storage.set(LOOKUPS, storage.get(LOOKUPS).replace("1700000300", "\"yesterday\""));
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY, storage });
  assert.deepEqual(page.listed(), ["1522|C", "1520|A"]);
  assert.equal(page.calls.length, 1);
});

test("a clock set back between two lookups does not hold the second one", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  page.setClock(OPENED - HOUR);
  await page.lookup("Petr");
  assert.equal(page.calls.length, 1, "calls stay two seconds apart");
  await page.wait(2000);
  assert.equal(page.calls.length, 2);
  assert.equal(page.byId("tableCaption").textContent, "Problems Petr has tried and not solved");
});

test("with a clock two days ahead, a refresh still finds what was solved since", async () => {
  const at = OPENED / 1000;
  const failed = submission(1520, "A", "WRONG_ANSWER", { at: at - 3600 });
  const submissions = [failed];
  const page = await openPage({ search: "?handle=tourist", answer: () => submissions, now: OPENED + 48 * HOUR });
  assert.deepEqual(page.listed(), ["1520|A"]);
  submissions.unshift(submission(1520, "A", "OK", { at: at - 60 }));
  page.byId("refresh").click();
  await page.wait(2000);
  assert.equal(page.calls.length, 2);
  assert.match(page.text("counter"), /^Congratulations/);
});

const CONTEST = {
  problems: [
    { contestId: 1520, index: "A", name: "Problem 1520A", rating: 1200, tags: ["dp"] },
    { contestId: 1520, index: "F", name: "Problem 1520F", rating: 2100, tags: ["flows"] },
  ],
  problemStatistics: [{ contestId: 1520, index: "F", solvedCount: 77 }],
};
const api = (url) => (url.includes("problemset.problems") ? CONTEST : url.includes("user.rating") ? [{ contestId: 1520 }] : HISTORY);

test("a link that filters the never-tried problems by a tag keeps the tag while they load", async () => {
  const page = await openPage({ search: "?handle=tourist&upsolve=1&tag=flows", answer: api });
  assert.equal(page.text("chosenTags"), "flows ×");
  await page.wait(5000);
  assert.deepEqual(page.listed(), ["1520|F"]);
  assert.equal(new URLSearchParams(page.entries().at(-1)).get("tag"), "flows");
});

test("a link's tag and verdict wait for the fresh list when the saved one has neither", async () => {
  const saved = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  const newer = submission(1700, "E", "MEMORY_LIMIT_EXCEEDED", { tags: ["fft"], at: OPENED / 1000 + 60 });
  const page = await openPage({
    search: "?handle=tourist&tag=fft&verdict=MLE", storage: saved.storage, cached: saved.cached, now: OPENED + 2 * HOUR,
    answer: () => [newer, ...HISTORY],
  });
  assert.deepEqual(page.listed(), ["1700|E"]);
  assert.equal(page.byId("verdictFilter").value, "MLE");
});

test("a tag and a verdict that no problem of the next handle has are dropped", async () => {
  const page = await openPage({
    search: "?handle=tourist&tag=dp&verdict=WA", answer: (url) => (url.includes("tourist") ? HISTORY : [HISTORY[1]]),
  });
  assert.deepEqual(page.listed(), ["1520|A"]);
  await page.lookup("Petr");
  await page.wait(2000);
  assert.deepEqual(page.listed(), ["1522|C"]);
  assert.equal(page.text("chosenTags"), "");
  await page.wait(300);
  assert.equal(page.entries().at(-1), "?handle=Petr&sort=rating");
});

test("a friend's list that arrives while About is open does not put the counter over it", async () => {
  const page = await openPage({ search: "?handle=tourist&friend=Petr&friendmode=mark", answer: () => HISTORY });
  page.byId("about").click();
  await page.wait(2000);
  assert.equal(page.calls.length, 2);
  assert.equal(page.text("counter"), "");
  page.byId("about").click();
  await page.settle();
  assert.equal(page.text("counter"), "😱 Count of problems: 2, 0 of these your friend has solved");
});

test("a friend whose code cannot be downloaded is said so, stays in the link, and loads on the next try", async () => {
  const page = await openPage({ search: "?handle=tourist&friend=Petr", answer: () => HISTORY, without: ["friend.js"] });
  await page.wait(300);
  assert.equal(page.text("friendStatus"), ":( Could not reach Codeforces. Check your connection and try again.");
  assert.equal(new URLSearchParams(page.entries().at(-1)).get("friend"), "Petr");
  page.download("friend.js");
  page.type("friend", "Petr", "change");
  await page.wait(2000);
  assert.equal(page.text("friendStatus"), "");
  assert.equal(page.calls.length, 2);
});

test("the upsolve box says when its code cannot be downloaded, until it is unticked", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: api, without: ["upsolve.js"] });
  page.byId("upsolve").click();
  await page.settle();
  assert.equal(page.text("upsolveStatus"), ":( Could not reach Codeforces. Check your connection and try again.");
  page.byId("upsolve").click();
  assert.equal(page.text("upsolveStatus"), "");
  page.download("upsolve.js");
  page.byId("upsolve").click();
  await page.wait(5000);
  assert.deepEqual(page.listed(), ["1522|C", "1520|A", "1520|F"]);
});

test("a handle that solved everything it tried can still ask for the problems it never tried", async () => {
  const solved = [submission(1520, "A", "OK", { rating: 1200, tags: ["dp"] })];
  const page = await openPage({ search: "?handle=tourist", answer: (url) => (url.includes("user.status") ? solved : api(url)) });
  assert.match(page.text("counter"), /^Congratulations/);
  assert.equal(page.byId("filters").hidden, false);
  assert.equal(page.byId("filters").classList.contains("only-upsolve"), true);
  page.byId("upsolve").click();
  await page.settle();
  assert.equal(page.text("upsolveStatus"), "Loading the problem list and the contests of tourist...");
  await page.wait(5000);
  assert.deepEqual(page.listed(), ["1520|F"]);
  assert.equal(page.byId("filters").classList.contains("only-upsolve"), false);
  page.byId("upsolve").click();
  assert.match(page.text("counter"), /^Congratulations/);
});

test("a handle with no submissions gets no filters", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => [] });
  assert.equal(page.text("counter"), "There are no submissions from this user yet.");
  assert.equal(page.byId("filters").hidden, true);
});

test("the About button tells a screen reader whether its panel is open, also once a lookup closed it", async () => {
  const page = await openPage({ search: "?handle=tourist", answer: () => HISTORY });
  const expanded = () => page.byId("about").getAttribute("aria-expanded");
  const about = async () => {
    page.byId("about").click();
    await page.settle();
  };
  assert.equal(expanded(), "false");
  await about();
  assert.equal(expanded(), "true");
  await about();
  assert.equal(expanded(), "false");
  await about();
  await page.lookup("tourist");
  assert.equal(expanded(), "false");
  await about();
  await page.lookup("Petr");
  assert.equal(expanded(), "false");
});
