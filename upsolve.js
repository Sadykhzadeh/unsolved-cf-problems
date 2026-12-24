// The upsolve view: the problems of the contests a handle took part in that it has not
// tried, the solved counts, and the notes on the problem ids. Read on first use (see
// loadUpsolve() in script.js), so a visit that does not use the view does not read it.
import { LookupFailure, SETTLE_SECONDS, describeFailure, fetchApi, isFresh, staleCopies } from "./lib.js";
import {
  RATED_PREFIX, attachSolvedCounts, contestNote, contestProgress, contestsInPart, listedCheck, packContest, packProblemset,
  ratedContestIds, ratedKey, shareInFlight, tookPartIn, unpackProblemset, untriedRows, withContests,
} from "./lib-upsolve.js";

export const createUpsolve = ({
  state, byId, text, fill, failureText, waitForTurn, lang, FRESH_FOR, CLOCK_SLACK, refreshList: refreshHost,
}) => {
  const refreshList = () => refreshHost();

// Upsolve: the problems of the contests the handle was rated in that it never
// tried. The problem list is the same for everyone and comes in one language per
// name, so it is kept per language for six hours; the rated contests are kept per
// handle, for the latest few handles. Both are read in the Cache API, the same
// way as the friend, with the same call spacing and retries.
  const PROBLEMSET_CACHE = "unsolved-cf-problemset";
  const PROBLEMSET_FRESH = 6 * 60 * 60 * 1000;

  const readKept = async (key) => {
    try {
      const response = await (await caches.open(PROBLEMSET_CACHE)).match(new URL(key, window.location.href).href);
      const entry = await response?.json();
      return Number.isFinite(entry?.savedAt) ? entry : null;
    } catch {
      return null;
    }
  };

  const writeKept = async (key, value) => {
    try {
      const cache = await caches.open(PROBLEMSET_CACHE);
      await cache.put(new URL(key, window.location.href).href, new Response(JSON.stringify({ savedAt: Date.now(), value }), {
        headers: { "Content-Type": "application/json" },
      }));
    } catch {
      // Not kept; the next visit reads it again.
    }
  };

  // One answer from the API, once the call spacing allows it. Null when nothing
  // wants the answer by then.
  const callApi = async (url, wanted) => {
    if (!await waitForTurn(wanted)) return null;
    const { response, payload } = await fetchApi(url, { again: () => waitForTurn(wanted) });
    if (response.ok && payload?.status === "OK" && payload.result !== undefined) return payload.result;
    throw new LookupFailure(describeFailure(response.status, payload));
  };

  // Every lookup that overlaps another asks for the same list, so they share one
  // request. The request is not tied to the lookup that started it: the list is the
  // same for all of them, and each lookup decides for itself whether to use it.
  const problemsetOnce = shareInFlight((url) => callApi(url, () => true));

  const loadProblemset = async () => {
    const key = `problemset.v1/${lang}`;
    const kept = await readKept(key);
    const usable = kept ? unpackProblemset(kept.value) : null;
    if (usable && isFresh(kept.savedAt, Date.now(), PROBLEMSET_FRESH, CLOCK_SLACK)) {
      return { problems: usable, savedAt: kept.savedAt };
    }
    let result;
    try {
      result = await problemsetOnce(`https://codeforces.com/api/problemset.problems?lang=${encodeURIComponent(lang)}`);
    } catch (error) {
      if (usable) return { problems: usable, savedAt: kept.savedAt };
      throw error;
    }
    const packed = packProblemset(result);
    await writeKept(key, packed);
    return { problems: unpackProblemset(packed), savedAt: Date.now() };
  };

  // Drops the rated contests of all but the latest few handles, which are read again when looked up.
  const keepRated = async () => {
    try {
      const cache = await caches.open(PROBLEMSET_CACHE);
      const prefix = new URL(RATED_PREFIX, window.location.href).href;
      const entries = [];
      for (const request of await cache.keys()) {
        if (!request.url.startsWith(prefix)) continue;
        const entry = await (await cache.match(request))?.json().catch(() => null);
        entries.push({ key: request.url, savedAt: entry?.savedAt });
      }
      for (const key of staleCopies(entries)) await cache.delete(key);
    } catch {
      // Not pruned; the next lookup prunes again.
    }
  };

  // The ids of the contests the handle was rated in.
  const loadRatedContests = async (handle, wanted) => {
    const key = ratedKey(handle);
    const kept = await readKept(key);
    if (kept && isFresh(kept.savedAt, Date.now(), FRESH_FOR, CLOCK_SLACK) && Array.isArray(kept.value)) {
      return { ids: new Set(kept.value), savedAt: kept.savedAt };
    }
    let changes;
    try {
      changes = await callApi(`https://codeforces.com/api/user.rating?handle=${encodeURIComponent(handle)}`, wanted);
    } catch (error) {
      if (kept && Array.isArray(kept.value)) return { ids: new Set(kept.value), savedAt: kept.savedAt };
      throw error;
    }
    if (!changes) return null;
    const ids = [...ratedContestIds(changes)];
    await writeKept(key, ids);
    await keepRated();
    return { ids: new Set(ids), savedAt: Date.now() };
  };

  // The problem list read this visit, and the contests of the handle it was read for,
  // each with the time its copy was saved. Used only while that copy is still fresh, so
  // a page left open for days reads them again. `problems` are `listed`, the problem list, with
  // the problems of `read`, the contests it has only in part, by id (see readContests()).
  let upsolveNumber = 0;
  const upsolveData = { listed: null, problems: null, problemsAt: 0, read: null, handle: "", contests: null, contestsAt: 0 };
  let check = null;
  let checkFor = null;
  let notesFor = null;
  let progress = new Map();

  // The check is built once per history, and kept while the history is the same:
  // a refresh that only changes the view reuses it.
  const listedCheckFor = () => {
    if (checkFor !== state.solved) {
      check = listedCheck(state.solved, state.rows);
      checkFor = state.solved;
    }
    return check;
  };

  // The solved counts come with the problem list. They show in the upsolve view,
  // and when the list is sorted by them.
  const countsShown = () => (byId("upsolve").checked || state.sort.key === "solved")
    && Boolean(upsolveData.problems);

  // The history the notes on the problem ids belong to, or null while none show.
  const shownFor = () => (countsShown() ? state.solved : null);

  // Per contest, how many problems the handle has solved, for the notes on the problem ids.
  const progressFor = () => {
    const want = shownFor();
    if (want !== notesFor) {
      notesFor = want;
      progress = want ? contestProgress(upsolveData.problems, want) : new Map();
    }
    return progress;
  };

  // The never-tried rows: none while the box is unticked, and null until they can be told.
  const extraRows = () => {
    if (countsShown()) attachSolvedCounts(state.rows, upsolveData.problems);
    progressFor();
    if (!byId("upsolve").checked) return [];
    const ready = state.solved && upsolveData.problems && upsolveData.contests
      && upsolveData.handle === state.handle.toLowerCase();
    return ready ? untriedRows(upsolveData.problems, tookPartIn(upsolveData.contests, state.solved.taken), listedCheckFor()) : null;
  };

  const note = (contestId, template) => contestNote(progressFor(), contestId, template);

  // The line for a handle that took part in no contest, so the view has nothing to add.
  // Only in the upsolve view: sorting by the solved counts alone reads no contests.
  const nothingToAdd = () => (byId("upsolve").checked && state.solved && upsolveData.contests
    && tookPartIn(upsolveData.contests, state.solved.taken).size === 0
    ? fill(text.upsolveNoContestText, { handle: state.handle }) : "");

  // Codeforces lists a problem shared by two rounds under one of them, so a Div. 2 round is
  // in the problem list with two or three problems. The rest are read from the submissions
  // made in the contest, which name its problems under its own number: the standings would,
  // but are only given whole, every participant included. The newest thousand hold every
  // problem of nearly every round. A finished contest does not change, so each is read once and kept, one
  // copy per language. A contest that began within the day may still be running.
  const CONTESTS_KEY = `contests.v1/${lang}`;
  const CONTEST_SUBMISSIONS = 1000;
  // How many contests are read between two redraws of the list, so that it does not jump
  // under the pointer every two seconds.
  const CONTESTS_PER_REDRAW = 5;
  // The contests Codeforces refused to show, not asked for again in this visit.
  const refused = new Set();

  const gatherProblems = () => {
    upsolveData.problems = withContests(upsolveData.listed, upsolveData.read);
    notesFor = null;
    progress = new Map();
  };

  const loadContests = async () => {
    const kept = (await readKept(CONTESTS_KEY))?.value;
    return Object.fromEntries(Object.entries(kept ?? {}).filter(([, packed]) => unpackProblemset(packed)));
  };

  // The contests of the handle whose problems are still to be read, newest first.
  const contestsToRead = () => {
    if (!byId("upsolve").checked || !state.solved || !upsolveData.contests || !upsolveData.listed) return [];
    const startOf = new Map(state.solved.starts);
    const settled = (contestId) => !(startOf.get(contestId) > Date.now() / 1000 - SETTLE_SECONDS);
    return contestsInPart(upsolveData.listed, tookPartIn(upsolveData.contests, state.solved.taken))
      .filter((contestId) => !upsolveData.read[contestId] && !refused.has(contestId) && settled(contestId));
  };

  const readContests = async (wanted) => {
    const ids = contestsToRead();
    for (const [at, contestId] of ids.entries()) {
      if (at % CONTESTS_PER_REDRAW === 0) {
        if (at) refreshList();
        byId("upsolveStatus").textContent = fill(text.upsolveSharedText, { count: ids.length - at });
      }
      try {
        const submissions = await callApi(
          `https://codeforces.com/api/contest.status?contestId=${contestId}&lang=${encodeURIComponent(lang)}&from=1&count=${CONTEST_SUBMISSIONS}`,
          wanted,
        );
        if (submissions) {
          upsolveData.read[contestId] = packContest(submissions, contestId);
          gatherProblems();
          await writeKept(CONTESTS_KEY, upsolveData.read);
        }
      } catch (error) {
        // A contest that is not shown to everyone is passed over; anything else would
        // meet the next one too.
        if (!["otherError", "notFound"].includes(error.failure?.kind)) {
          if (wanted()) refreshList();
          throw error;
        }
        refused.add(contestId);
      }
      if (!wanted()) return;
    }
    if (ids.length) refreshList();
  };

  // Reads what the upsolve view needs for the handle on screen, once, and then
  // shows the list with it. A newer call, another handle on its way or the box being
  // unticked drops this one.
  const ensure = async () => {
    const number = ++upsolveNumber;
    const handle = state.handle;
    const wanted = () => number === upsolveNumber && state.handle === handle;
    if (!(byId("upsolve").checked || state.sort.key === "solved") || !state.solved || !handle) return;
    const now = Date.now();
    const problemsReady = Boolean(upsolveData.problems) && isFresh(upsolveData.problemsAt, now, PROBLEMSET_FRESH, CLOCK_SLACK);
    const contestsReady = Boolean(upsolveData.contests) && upsolveData.handle === handle.toLowerCase()
      && isFresh(upsolveData.contestsAt, now, FRESH_FOR, CLOCK_SLACK);
    const ready = problemsReady && (!byId("upsolve").checked || contestsReady);
    if (!ready) byId("upsolveStatus").textContent = fill(text.upsolveLoadingText, { handle });
    try {
      if (!problemsReady) {
        const { problems, savedAt } = await loadProblemset();
        upsolveData.read ??= await loadContests();
        upsolveData.listed = problems;
        upsolveData.problemsAt = savedAt;
        gatherProblems();
      }
      // The solved counts come from the problem list alone; the rated contests are
      // only needed for the never-tried problems, so they wait for the box.
      if (byId("upsolve").checked && !contestsReady) {
        const rated = await loadRatedContests(handle, wanted);
        // An answer for a handle that has left the screen is kept for its next visit only.
        if (!rated || !wanted()) return;
        upsolveData.contests = rated.ids;
        upsolveData.contestsAt = rated.savedAt;
        upsolveData.handle = handle.toLowerCase();
      }
      if (!wanted()) return;
      byId("upsolveStatus").textContent = nothingToAdd();
      refreshList();
      await readContests(wanted);
      if (wanted()) byId("upsolveStatus").textContent = nothingToAdd();
    } catch (error) {
      if (!wanted()) return;
      console.error(error);
      byId("upsolveStatus").textContent = failureText(error, handle);
    }
  };

  // The box was unticked: a request still on its way is dropped.
  const off = () => {
    upsolveNumber++;
    byId("upsolveStatus").textContent = "";
  };

  // Whether problems may still join the list for the handle on screen.
  const reading = () => contestsToRead().length > 0;

  return { ensure, off, extraRows, note, reading, shown: countsShown };
};
