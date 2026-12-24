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

// A Div. 2 round, 2280, with its Div. 1 round, 2279: the problem list has the two problems
// they share under Div. 1 only.
const named = (contestId, index, name, rating, tags = ["dp"]) => ({ contestId, index, name, rating, tags });
const DIVISIONS = {
  problems: [
    named(2279, "A", "Reverse and Double", 1400), named(2279, "B", "Balanced Subsets", 1700, ["fft"]),
    named(2279, "C", "Anti-Productive", 1800), named(2279, "D", "Meta Graph", 2300),
    named(2280, "A", "Are They the Same?", 1000), named(2280, "B", "Secret String Patterns", 1000),
  ],
  problemStatistics: [{ contestId: 2279, index: "B", solvedCount: 640 }],
};
const inContest = (contestId, ...problems) => problems
  .map(([index, name, rating]) => submission(contestId, index, "OK", { name, rating, at: 1_700_000_000 }));
const SECOND_DIVISION = inContest(2280, ["A", "Are They the Same?", 1000], ["B", "Secret String Patterns", 1000],
  ["C", "Reverse and Double", 1400], ["D", "Balanced Subsets"], ["D", "Balanced Subsets"]);
const TRIED = [
  submission(2280, "B", "WRONG_ANSWER", { name: "Secret String Patterns", rating: 1000, participantType: "CONTESTANT" }),
  submission(2280, "A", "OK", { name: "Are They the Same?", rating: 1000, participantType: "CONTESTANT" }),
];
const division = (contests, { tried = TRIED, rated = [2280] } = {}) => (url) => {
  if (url.includes("problemset.problems")) return DIVISIONS;
  if (url.includes("user.rating")) return rated.map((contestId) => ({ contestId }));
  return url.includes("user.status") ? tried : contests(Number(new URL(url).searchParams.get("contestId")));
};
const contestCalls = (page) => page.calls.filter((url) => url.includes("contest.status"))
  .map((url) => Number(new URL(url).searchParams.get("contestId")));

test("the problems a Div. 2 round shares with Div. 1 are offered under it, and its contest is read once", async () => {
  const answer = division(() => SECOND_DIVISION);
  const page = await openPage({ search: "?handle=tourist&upsolve=1", answer });
  await page.wait(4000);
  assert.deepEqual(page.listed(), ["2280|B"], "the problem list alone has nothing more of this round");
  await page.wait(3000);
  assert.deepEqual(page.listed(), ["2280|B", "2280|C", "2280|D"]);
  assert.equal(page.text("upsolveStatus"), "");
  const cells = page.row("2280|D").children;
  assert.deepEqual([cells[1], cells[2], cells[3], cells[4]].map((cell) => cell.textContent), ["Balanced Subsets", "fft", "1700", "640"],
    "a problem not rated when its contest was read has the rating, tags and count of the listed copy");
  assert.equal(page.row("2280|B").querySelector("a").title, "Solved 1 of 4 in this contest");
  const again = await openPage({ search: "?handle=tourist&upsolve=1", storage: page.storage, cached: page.cached, answer });
  await again.wait(5000);
  assert.deepEqual(again.listed(), ["2280|B", "2280|C", "2280|D"]);
  assert.deepEqual(contestCalls(again), []);
});

test("a problem solved in the Div. 1 round is not offered under the Div. 2 one", async () => {
  const tried = [submission(2279, "B", "OK", { name: "Balanced Subsets", rating: 1700 }), ...TRIED];
  const page = await openPage({ search: "?handle=tourist&upsolve=1", answer: division(() => SECOND_DIVISION, { tried }) });
  await page.wait(8000);
  assert.deepEqual(page.listed(), ["2280|B", "2280|C"]);
});

test("a contest Codeforces does not show is passed over, and a lost connection says so and keeps the rest", async () => {
  let online = false;
  const contests = (contestId) => {
    if (contestId === 2290) return { status: 400, payload: { status: "FAILED", comment: "contestId: Contest is not available" } };
    if (contestId === 2280) return SECOND_DIVISION;
    return online ? inContest(contestId, ["C", "Older", 1500]) : new TypeError("Failed to fetch");
  };
  const page = await openPage({ search: "?handle=tourist&upsolve=1", answer: division(contests, { rated: [1700, 2280, 2290] }) });
  await page.wait(5000);
  assert.equal(page.text("upsolveStatus"), "Reading the problems shared between divisions, contests left: 3...");
  await page.wait(6000);
  assert.deepEqual(contestCalls(page), [2290, 2280, 1700], "the newest first");
  assert.equal(page.text("upsolveStatus"), ":( Could not reach Codeforces. Check your connection and try again.");
  assert.deepEqual(page.listed(), ["2280|B", "2280|C", "2280|D"]);
  online = true;
  page.byId("upsolve").click();
  page.byId("upsolve").click();
  await page.wait(3000);
  assert.deepEqual(contestCalls(page).slice(3), [1700], "only what is still missing is asked for");
  assert.deepEqual(page.listed(), ["2280|B", "2280|C", "1700|C", "2280|D"]);
});

test("a gym contest and a round that may still be running are not read", async () => {
  const running = submission(2300, "A", "WRONG_ANSWER", { participantType: "CONTESTANT" });
  running.author.startTimeSeconds = 1_800_000_000 - 3600;
  const tried = [running, submission(102280, "A", "WRONG_ANSWER", { participantType: "VIRTUAL" }), ...TRIED];
  const page = await openPage({ search: "?handle=tourist&upsolve=1", answer: division(() => SECOND_DIVISION, { tried }) });
  await page.wait(10000);
  assert.deepEqual(contestCalls(page), [2280]);
});

test("a tag of a link waits for the contests that are still to be read", async () => {
  const page = await openPage({ search: "?handle=tourist&upsolve=1&tag=fft", answer: division(() => SECOND_DIVISION) });
  await page.wait(8000);
  assert.deepEqual(page.listed(), ["2280|D"]);
  assert.equal(page.text("chosenTags"), "fft ×");
});

test("looking up another handle stops the reading of contests for the one before", async () => {
  const rated = Array.from({ length: 10 }, (_, i) => 2100 + i);
  const answer = division((contestId) => inContest(contestId, ["A", `Only ${contestId}`]), { rated });
  const page = await openPage({
    search: "?handle=tourist&upsolve=1", answer: (url) => (url.includes("user.rating?handle=Petr") ? [] : answer(url)),
  });
  await page.wait(9000);
  const before = contestCalls(page).length;
  assert.ok(before > 0 && before < 10);
  await page.lookup("Petr");
  await page.wait(20000);
  assert.deepEqual(contestCalls(page).slice(before).filter((contestId) => contestId < 2200), []);
});
