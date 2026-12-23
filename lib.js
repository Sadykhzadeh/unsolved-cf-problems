// Everything here works on plain data from the Codeforces API and never
// touches the page, so it can be tested under Node.

const verdicts = [{
  full: "WRONG_ANSWER",
  short: "WA",
  onTest: true,
}, {
  full: "TIME_LIMIT_EXCEEDED",
  short: "TLE",
  onTest: true,
}, {
  full: "COMPILATION_ERROR",
  short: "CE",
}, {
  full: "RUNTIME_ERROR",
  short: "RE",
  onTest: true,
}, {
  full: "CHALLENGED",
  short: "CHL",
  label: "CHALLENGED / HACKED",
}, {
  full: "MEMORY_LIMIT_EXCEEDED",
  short: "MLE",
  onTest: true,
}, {
  full: "IDLENESS_LIMIT_EXCEEDED",
  short: "ILE",
  onTest: true,
}, {
  full: "PRESENTATION_ERROR",
  short: "PE",
  onTest: true,
}, {
  full: "SKIPPED",
  short: "SKIPPED",
}, {
  full: "TESTING",
  short: "TESTING",
}, {
  full: "PARTIAL",
  short: "PARTIAL",
}, {
  full: "FAILED",
  short: "FAILED",
}];

// Exact lookup: a substring match would map a verdict that sits inside
// another one onto the wrong row.
const verdictsByName = new Map(verdicts.map((v) => [v.full, v]));

// Returns [short label, full label]. A submission still in the queue has no
// verdict, and is described by `pending`, in the page's language.
export const verdictLabel = (verdict, pending) => {
  if (!verdict) return ["?", pending];
  const known = verdictsByName.get(verdict);
  if (!known) return [verdict, verdict];
  return [known.short, known.label ?? known.full];
};

// The test a submission failed on, counted from 1 as Codeforces does, and
// whether it was a pretest, for the verdicts that stop on a test; null for
// the rest, and for a submission judged on hacks.
export const failedTest = ({ verdict, passedTestCount, testset }) => {
  if (!verdictsByName.get(verdict)?.onTest || !Number.isInteger(passedTestCount)) return null;
  if (testset === "PRETESTS") return { number: passedTestCount + 1, pretest: true };
  if (/^TESTS\d*$/.test(testset ?? "")) return { number: passedTestCount + 1, pretest: false };
  return null;
};

// How long a Codeforces call may go without delivering anything. Without a
// limit a connection that stalls leaves the page on "Loading..." for as long
// as the tab is open.
export const REQUEST_TIMEOUT_MS = 30000;

// AbortSignal.timeout() aborts with a TimeoutError, which is what a stalled
// call looks like to the code that catches it.
export const isTimeout = (error) => Boolean(error) && error.name === "TimeoutError";

// Fetches a JSON answer and parses it. The limit applies to silence, not to
// the whole call: a history of tens of thousands of submissions can take
// longer than the limit to arrive in full, while a connection that stops
// delivering must still give up. Resolves with the response and the parsed
// body, which is null when the body is not JSON, as an HTML error page is.
// A stall, or an answer past 64MB, throws a TimeoutError.
export const fetchJson = async (url, { idleMs = REQUEST_TIMEOUT_MS, cap = 64e6, fetchFn = fetch } = {}) => {
  const controller = new AbortController();
  const abort = () => controller.abort(new DOMException("No data for too long.", "TimeoutError"));
  let timer = 0;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(abort, idleMs);
  };
  arm();
  try {
    const response = await fetchFn(url, { signal: controller.signal });
    let text = "";
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parts = [];
      let n = 0;
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        arm();
        if ((n += chunk.value.length) > cap) abort();
        parts.push(decoder.decode(chunk.value, { stream: true }));
      }
      text = parts.join("") + decoder.decode();
    }
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      // Not JSON: the caller judges the status instead.
    }
    return { response, payload };
  } finally {
    clearTimeout(timer);
  }
};

// An answer that is not about the question and may be a different one in a
// few seconds: the call limit, or a gateway that is busy.
const isTransient = (httpStatus, payload) => httpStatus === 429 || [502, 503, 504].includes(httpStatus)
  || /call limit/i.test(typeof payload?.comment === "string" ? payload.comment : "");

// fetchJson, made a second time when the first answer was transient. Another
// tab or another person behind the same address spends the call limit too,
// and it passes within the two seconds Codeforces asks for. `again` is the
// caller's way of waiting for its turn; it resolves false when the answer is
// no longer wanted, and without it nothing is repeated.
export const fetchApi = async (url, { again, ...options } = {}) => {
  const first = await fetchJson(url, options);
  if (!again || !isTransient(first.response.status, first.payload) || !await again()) return first;
  return fetchJson(url, options);
};

// acmsguru problems belong to no contest: they come with a problemsetName
// instead of a contestId, and Codeforces files them under contest 99999.
export const problemKey = (problem) => `${problem.contestId ?? problem.problemsetName}|${problem.index}`;

const isGym = (contestId) => +contestId >= 100000;

export const problemLink = (problem) => {
  if (problem.contestId === undefined) {
    return `https://codeforces.com/problemsets/${problem.problemsetName}/problem/99999/${problem.index}`;
  }
  // Gym contests live under a different path.
  return isGym(problem.contestId)
    ? `https://codeforces.com/problemset/gymProblem/${problem.contestId}/${problem.index}`
    : `https://codeforces.com/contest/${problem.contestId}/problem/${problem.index}`;
};

export const submissionLink = (row) => {
  if (row.contestId === undefined) {
    return `https://codeforces.com/problemsets/${row.problemsetName}/submission/99999/${row.submissionId}`;
  }
  return isGym(row.contestId)
    ? `https://codeforces.com/gym/${row.contestId}/submission/${row.submissionId}`
    : `https://codeforces.com/contest/${row.contestId}/submission/${row.submissionId}`;
};

// The handles looked up lately, newest first and each once whatever its case,
// for the field to offer again.
export const rememberHandle = (handles, handle, limit = 8) => {
  const same = (other) => other.toLowerCase() === handle.toLowerCase();
  return handle ? [handle, ...handles.filter((other) => !same(other))].slice(0, limit) : handles;
};

// What was typed into the handle field. A link to a profile or to someone's
// submissions, as copied from the address bar on any Codeforces host, stands
// for the handle in it.
export const parseHandle = (input) => {
  const value = String(input).trim();
  const link = /^(?:https?:\/\/)?(?:[\w-]+\.)*(?:codeforces\.[a-z]+|codeforc\.es)\/(?:profile|submissions)(?=[/?#]|$)\/?([^/?#\s]*)/i.exec(value);
  if (link) return link[1];
  // A bare handle with a slash, query or fragment after it: the handle is what comes first.
  const bare = /^([\w-]+)[/?#]/.exec(value);
  return bare ? bare[1] : value;
};

// Whether a key press is the "/" that jumps to the search box. A Russian (or
// other Cyrillic) layout types a full stop on the key where "/" sits, so that
// key counts too; "/" typed some other way, as Shift+\ there, still does.
export const isSearchKey = (key, code) => key === "/" || (code === "Slash" && key === ".");

// Whether a key press is the P that picks a problem at random. On a layout
// without Latin letters, such as Russian, the key where P sits counts: it
// types "з" there. On one that has P elsewhere, such as Dvorak, P itself does.
export const isPickKey = (key, code) => (/^[a-z]$/i.test(key) ? key.toLowerCase() === "p" : code === "KeyP");

// What a key press does to the highlighted row of the list: "next" and "previous"
// move the highlight, "open" opens the problem. j, k and o are Latin letters, and
// on a layout without them the key where they sit counts, as with P. Enter is named
// by the key itself. A key with Ctrl, Cmd or Alt is left to the browser.
const ROW_LETTERS = { j: "next", k: "previous", o: "open" };
export const rowKeyAction = (key, code, { ctrlKey = false, metaKey = false, altKey = false } = {}) => {
  if (ctrlKey || metaKey || altKey) return null;
  if (key === "Enter") return "open";
  for (const [letter, action] of Object.entries(ROW_LETTERS)) {
    if (/^[a-z]$/i.test(key) ? key.toLowerCase() === letter : code === `Key${letter.toUpperCase()}`) return action;
  }
  return null;
};

// Whether a key press is Escape, which clears the tag filter. Named by the key
// itself, which is the same on every layout.
export const isClearTagsKey = (key) => key === "Escape";

// Whether a key press is ?, which opens the list of keyboard shortcuts.
export const isHelpKey = (key) => key === "?";

// Sorts a failed user.status call into something a person can act on, so
// that Codeforces being down is not reported as a wrong handle.
export const describeFailure = (httpStatus, payload) => {
  const comment = typeof payload?.comment === "string" ? payload.comment : "";
  // "handle: User with handle X not found" - in English whatever the lang
  // parameter says, unlike the validation messages.
  if (/not found/i.test(comment)) return { kind: "notFound", detail: comment };
  if (/call limit/i.test(comment) || httpStatus === 429) {
    return { kind: "rateLimited", detail: comment };
  }
  if (comment.startsWith("handle:")) {
    return { kind: "badHandle", detail: comment.slice("handle:".length).trim() };
  }
  if (httpStatus >= 500 || !payload) return { kind: "unavailable", detail: `HTTP ${httpStatus}` };
  return { kind: "otherError", detail: comment || `HTTP ${httpStatus}` };
};

const NO_CONTEST_SORTS_LAST = 1e9;

// One collator made once: localeCompare with options builds a new one on every
// call, which made sorting 7800 rows by problem take 45 ms.
const byIndex = new Intl.Collator("en", { numeric: true });

// What each sortable column compares, and which way a first click sorts it:
// easiest, most fought over and most recent first.
const SORTS = {
  problem: {
    compare: (a, b) => (a.contestId ?? NO_CONTEST_SORTS_LAST) - (b.contestId ?? NO_CONTEST_SORTS_LAST)
      || byIndex.compare(a.index, b.index),
    descending: true,
  },
  name: { compare: (a, b) => a.name.localeCompare(b.name), descending: false },
  rating: { compare: (a, b) => a.rating - b.rating, descending: false },
  tries: { compare: (a, b) => a.tries - b.tries, descending: true },
  // A problem never tried has no attempt; it counts as the oldest, so it sorts last.
  last: { compare: (a, b) => (a.lastTime ?? 0) - (b.lastTime ?? 0), descending: true },
  // Problems most people solve first; one the problemset does not count sorts last.
  solved: { compare: (a, b) => (a.solvedCount ?? -1) - (b.solvedCount ?? -1), descending: true },
};

export const SORT_KEYS = Object.keys(SORTS);
export const defaultDescending = (key) => SORTS[key].descending;

// A new array; the rows keep their order among equals, so ties stay easiest
// first. Unrated problems have nothing to compare and stay at the bottom
// whichever way the ratings run.
export const sortRows = (rows, key, descending) => {
  const { compare } = SORTS[key] ?? SORTS.rating;
  const sign = descending ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (key === "rating" && (a.rating === undefined || b.rating === undefined)) {
      return (a.rating === undefined) - (b.rating === undefined);
    }
    return sign * compare(a, b);
  });
};

// A link to a problem, as copied from the address bar on any Codeforces host,
// stands for the problem's id: contest, gym, problemset and acmsguru links.
const PROBLEM_LINKS = [
  /\/(?:contest|gym)\/(\d+)\/problem\/(\w+)/i,
  /\/problemset\/(?:problem|gymProblem)\/(\d+)\/(\w+)/i,
  /\/problemsets\/(acmsguru)\/problem\/\d+\/(\w+)/i,
];

const searchText = (query) => {
  const value = String(query).trim();
  if (/^(?:https?:\/\/)?(?:[\w-]+\.)*(?:codeforces\.[a-z]+|codeforc\.es)\//i.test(value)) {
    for (const pattern of PROBLEM_LINKS) {
      const match = pattern.exec(value);
      if (match) return `${match[1]}|${match[2]}`.toLowerCase();
    }
  }
  return value.toLowerCase();
};

export const bound = (value) => {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

// Each tag once, in the order given, and none blank.
const uniqueTags = (tags) => [...new Set([...tags].map(String).filter(Boolean))];

// Normalises what the filter fields hold: an empty or unreadable bound is no
// bound, and the search is case-insensitive. `noGym` leaves out the gym, and
// `noSpecial` the problems Codeforces tags *special: April Fools jokes,
// rounds in Q#, Kotlin or an unknown language, olympiad mirrors. `solvedBy`,
// a check from solvedCheck(), keeps only what someone else has solved,
// `inRound` only the problems tried during a round, live or virtual, and
// `hidden`, a Set of problem keys, leaves out the problems put out of sight.
// `tags` keeps the problems that have all of them, or any of them with
// `tagAny`, as the problemset on Codeforces does. `triesMin` keeps the problems
// tried at least that many times, and `verdict`, a short verdict label as the table
// shows it, the ones whose last attempt ended that way. `days` keeps the problems
// whose last attempt is that many days old or less, as of `now` (seconds).
export const makeFilter = ({
  query = "", min = "", max = "", triesMin = "", tags = [], tagAny = false, verdict = "", days = "", noGym = false,
  noSpecial = false, solvedBy = null, inRound = false, hidden = null, now = Date.now() / 1000,
} = {}) => ({
  query: searchText(query),
  min: bound(min),
  max: bound(max),
  triesMin: bound(triesMin),
  triedSince: bound(days) > 0 ? now - bound(days) * 86400 : null,
  tags: uniqueTags(tags),
  tagAny: Boolean(tagAny),
  verdict: String(verdict).trim().toUpperCase(),
  noGym: Boolean(noGym),
  noSpecial: Boolean(noSpecial),
  solvedBy: typeof solvedBy === "function" ? solvedBy : null,
  inRound: Boolean(inRound),
  hidden: hidden instanceof Set && hidden.size ? hidden : null,
});

// The search matches anywhere in the name, or the problem id from its start,
// written either way the table shows it ("1520F2" or "1520|F2"): "3C" is 3C
// and not 273C, and "1520" is every problem of contest 1520.
export const matchesFilter = (row, filter) => {
  if (filter.hidden?.has(problemKey(row))) return false;
  if (filter.query) {
    const id = problemKey(row).toLowerCase();
    const byId = id.startsWith(filter.query) || id.replace("|", "").startsWith(filter.query);
    if (!byId && !row.name.toLowerCase().includes(filter.query)) return false;
  }
  if (filter.tags.length && !(filter.tagAny ? filter.tags.some((tag) => row.tags.includes(tag))
    : filter.tags.every((tag) => row.tags.includes(tag)))) return false;
  if (filter.noGym && isGym(row.contestId)) return false;
  if (filter.noSpecial && row.tags.includes("*special")) return false;
  if (filter.solvedBy && !filter.solvedBy(row, row.start)) return false;
  if (filter.inRound && !row.inRound) return false;
  if (filter.triesMin !== null && row.tries < filter.triesMin) return false;
  if (filter.verdict && verdictLabel(row.verdict, "")[0] !== filter.verdict) return false;
  if (filter.triedSince !== null && (row.lastTime === undefined || row.lastTime < filter.triedSince)) return false;
  if (filter.min !== null || filter.max !== null) {
    // An unrated problem cannot be said to sit inside a range.
    if (row.rating === undefined) return false;
    if (filter.min !== null && row.rating < filter.min) return false;
    if (filter.max !== null && row.rating > filter.max) return false;
  }
  return true;
};

// One of the rows at random, other than `previous` when there is a choice,
// so asking again always moves on. Undefined for no rows.
export const pickOne = (rows, previous, random = Math.random) => {
  const choices = rows.length > 1 ? rows.filter((row) => row !== previous) : rows;
  return choices[Math.floor(random() * choices.length)];
};

// Which Codeforces rank colour a rating is shown in; none for an unrated problem.
export const rankClass = (rating) => {
  if (typeof rating !== "number") return "";
  if (rating < 1200) return "rank-newbie";
  if (rating < 1400) return "rank-pupil";
  if (rating < 1600) return "rank-specialist";
  if (rating < 1900) return "rank-expert";
  if (rating < 2100) return "rank-cm";
  if (rating < 2400) return "rank-master";
  return "rank-gm";
};

// Every tag among the rows with how many rows carry it, commonest first.
export const tagCounts = (rows) => {
  const counts = new Map();
  for (const row of rows) {
    for (const tag of row.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

// Every verdict among the rows that have one, by its short label, with how many rows
// end on it, commonest first. A row never tried has no verdict and is left out.
export const verdictCounts = (rows) => {
  const counts = new Map();
  for (const row of rows) {
    if (!row.verdict) continue;
    const [short] = verdictLabel(row.verdict, "?");
    counts.set(short, (counts.get(short) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

// The page state that belongs in a link: whose list, and how it is sorted
// and filtered. Defaults are left out so links stay short.
export const readParams = (search) => {
  const params = new URLSearchParams(search);
  const sort = params.get("sort") ?? "";
  const descending = sort.startsWith("-");
  const key = descending ? sort.slice(1) : sort;
  return {
    handle: (params.get("handle") ?? "").trim(),
    sort: Object.hasOwn(SORTS, key) ? { key, descending } : null,
    query: params.get("q") ?? "",
    min: params.get("min") ?? "",
    max: params.get("max") ?? "",
    triesMin: params.get("triesmin") ?? "",
    tags: uniqueTags(params.getAll("tag")),
    tagAny: params.get("tagany") === "1",
    verdict: (params.get("verdict") ?? "").trim().toUpperCase(),
    days: params.get("days") ?? "",
    noGym: params.get("nogym") === "1",
    noSpecial: params.get("nospecial") === "1",
    friend: (params.get("friend") ?? "").trim(),
    inRound: params.get("round") === "1",
    showTags: params.get("tags") === "1",
    upsolve: params.get("upsolve") === "1",
    friendMark: params.get("friendmode") === "mark",
  };
};

export const writeParams = ({
  lang, handle, sort, query = "", min = "", max = "", triesMin = "", tags = [], tagAny = false, verdict = "", days = "",
  noGym = false, noSpecial = false, friend = "", inRound = false, showTags = false, upsolve = false, friendMark = false,
}) => {
  const params = new URLSearchParams();
  if (lang) params.set("lang", lang);
  if (handle) params.set("handle", handle);
  if (sort && !(sort.key === "rating" && !sort.descending)) {
    params.set("sort", `${sort.descending ? "-" : ""}${sort.key}`);
  }
  if (query.trim()) params.set("q", query.trim());
  if (bound(min) !== null) params.set("min", String(bound(min)));
  if (bound(max) !== null) params.set("max", String(bound(max)));
  if (bound(triesMin) !== null) params.set("triesmin", String(bound(triesMin)));
  const chosen = uniqueTags(tags);
  for (const tag of chosen) params.append("tag", tag);
  if (tagAny && chosen.length > 1) params.set("tagany", "1");
  if (verdict.trim()) params.set("verdict", verdict.trim().toUpperCase());
  if (bound(days) > 0) params.set("days", String(bound(days)));
  if (noGym) params.set("nogym", "1");
  if (noSpecial) params.set("nospecial", "1");
  if (friend) params.set("friend", friend);
  if (friend && friendMark) params.set("friendmode", "mark");
  if (inRound) params.set("round", "1");
  if (showTags) params.set("tags", "1");
  if (upsolve) params.set("upsolve", "1");
  // A link that names none of the view would take the sort and switches the
  // visitor remembers, so one that names a list says the default sort outright.
  const names = [...params.keys()].filter((name) => name !== "lang");
  if (names.length && !VIEW_PARAMS.some((name) => params.has(name))) params.set("sort", "rating");
  return params.toString();
};

// How the list is shown, as far as a person sets it once and keeps it that
// way: the sort, the tags column and leaving out the gym and special rounds.
// It is remembered between visits, and a link that says anything about these
// is the view it names, with the rest at their defaults.
export const viewOf = ({ sort, showTags, noGym, noSpecial, upsolve, friendMark }) => ({
  sort, showTags, noGym, noSpecial, upsolve, friendMark,
});

const VIEW_PARAMS = ["sort", "tags", "nogym", "nospecial", "upsolve", "friendmode"];

// What `stored`, the text kept by an earlier visit, says about the view, for a
// link with query `search` that does not say it itself; nothing otherwise, and
// nothing for what is unreadable.
export const rememberedView = (stored, search) => {
  const params = new URLSearchParams(search);
  if (VIEW_PARAMS.some((name) => params.has(name))) return {};
  let saved;
  try {
    saved = JSON.parse(stored);
  } catch {
    return {};
  }
  if (!saved || typeof saved !== "object") return {};
  const view = {};
  const { sort } = saved;
  if (Object.hasOwn(SORTS, sort?.key) && typeof sort.descending === "boolean") {
    view.sort = { key: sort.key, descending: sort.descending };
  }
  for (const name of ["showTags", "noGym", "noSpecial", "upsolve", "friendMark"]) {
    if (typeof saved[name] === "boolean") view[name] = saved[name];
  }
  return view;
};

// Rows as arrays for localStorage: the field names would otherwise be most of
// the bytes, and the storage is shared with every other page on the origin.
const PACKED_FIELDS = [
  "contestId", "index", "name", "rating", "tags", "verdict", "submissionId", "lastTime", "tries", "problemsetName",
  "start", "inRound", "passedTestCount", "testset",
];

export const packRows = (rows) => rows.map((row) => PACKED_FIELDS.map((field) => row[field] ?? null));

// Anything that does not look like a packed row is a sign the stored copy is
// not ours or not this version's, so the whole thing is refused.
export const unpackRows = (packed) => {
  if (!Array.isArray(packed)) return null;
  const rows = [];
  for (const item of packed) {
    if (!Array.isArray(item) || item.length !== PACKED_FIELDS.length) return null;
    const row = {};
    PACKED_FIELDS.forEach((field, i) => {
      if (item[i] !== null) row[field] = item[i];
    });
    const contest = Number.isFinite(row.contestId) || typeof row.problemsetName === "string";
    // A time that is not a number cannot be shown as a date.
    if (!contest || typeof row.index !== "string" || typeof row.name !== "string"
      || (row.lastTime !== undefined && !Number.isFinite(row.lastTime))) {
      return null;
    }
    row.tags = Array.isArray(row.tags) ? row.tags : [];
    rows.push(row);
  }
  return rows;
};

// How long ago, as the [value, unit] Intl.RelativeTimeFormat wants: "now"
// under a minute, then minutes, hours and days.
export const ageParts = (ms) => {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 60) return [0, "second"];
  if (seconds < 3600) return [-Math.floor(seconds / 60), "minute"];
  if (seconds < 86400) return [-Math.floor(seconds / 3600), "hour"];
  return [-Math.floor(seconds / 86400), "day"];
};

// How long ago an attempt was, as the [value, unit] Intl.RelativeTimeFormat wants:
// the largest whole unit, a year or a month counting as 365 or 30 days. Never in
// the future: a time a little ahead of the clock is "now".
const AGE_UNITS = [["year", 365 * 86400], ["month", 30 * 86400], ["day", 86400], ["hour", 3600], ["minute", 60]];
export const relativeAge = (ms) => {
  const seconds = Math.max(0, ms) / 1000;
  for (const [unit, size] of AGE_UNITS) {
    if (seconds >= size) return [-Math.floor(seconds / size), unit];
  }
  return [0, "second"];
};

// The page's sentences with their values filled in: {name} marks a value, and
// one with no value is left as it is.
export const fillText = (template, values) => template.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);

// The counter line: how many problems are listed, and how many of them were
// never tried, when there are any to say.
// The friend part is given only while the friend marks are on: null leaves it out.
export const countText = (listed, untried, { label, untriedLabel, friendLabel = null, friendSolved = null }) => {
  let line = `${label} ${listed}`;
  if (untried > 0) line += `, ${fillText(untriedLabel, { count: untried })}`;
  if (friendSolved !== null) line += `, ${fillText(friendLabel, { count: friendSolved })}`;
  return line;
};





// Why a list has no rows: the handle has not submitted anything, or has
// solved everything it tried. The two want different words.
export const emptyKind = (submissionCount) => (submissionCount === 0 ? "noSubmissions" : "allSolved");

const UNRATED_SORTS_LAST = 1e6;

// Each contest's start time, as the submissions record it: one made in the
// contest or in practice after it carries the contest's start, and a virtual
// one its own, so virtual ones are left out.
const contestStarts = (submissions) => {
  const startOf = new Map();
  for (const item of submissions) {
    const start = item.author?.startTimeSeconds;
    if (item.author?.participantType !== "VIRTUAL" && Number.isFinite(start)) {
      startOf.set(item.problem.contestId, start);
    }
  }
  return startOf;
};

// Whether a summary has a problem solved, given when the problem's contest
// started. A problem shared by a Div. 1 and a Div. 2 round is submitted to
// under either contest, so one solved in one counts as solved in the other:
// same name and rating, in a contest that started at the same second, or one
// numbered up to PARALLEL_GAP away (an online mirror of an onsite round starts
// later but sits close to it). The gym has no parallel rounds, and its problems are
// mostly unrated and often named after their letter, so neighbouring gym
// contests would match by accident.
// Whether a problem can have a parallel copy at all: the gym and acmsguru have none.
export const hasParallel = (problem) => problem.contestId !== undefined && !isGym(problem.contestId);

// How far apart two contests can be numbered and still hold the same problem
// without starting together: the finals of a cup and its online mirror run on
// other days (VK Cup 2015 Finals 562 and 566, ABBYY Cup 3.0 Finals 324 and
// 331). Of all the problems Codeforces lists, the closest two contests
// holding different problems of one name and rating are nine apart.
export const PARALLEL_GAP = 7;

// Whether `copy`, a {contestId, rating, start} seen elsewhere under the same
// name, is the same problem as `problem`, which started at `start`.
const isParallel = (copy, problem, start) => copy.contestId !== problem.contestId
  && (copy.rating ?? null) === (problem.rating ?? null)
  && (Math.abs(copy.contestId - problem.contestId) <= PARALLEL_GAP || (Number.isFinite(start) && start === copy.start));

export const solvedCheck = (summary) => {
  const keys = new Set(summary.keys);
  const byName = new Map();
  for (const [name, rating, contestId, start] of summary.twins) {
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push({ rating, contestId, start });
  }
  return (problem, start) => {
    if (keys.has(problemKey(problem))) return true;
    if (!hasParallel(problem)) return false;
    return (byName.get(problem.name) ?? []).some((other) => isParallel(other, problem, start));
  };
};

// Taking part in the round, officially or not, or in a virtual run of it, as
// opposed to practice afterwards.
const ROUND_PARTICIPATION = new Set(["CONTESTANT", "OUT_OF_COMPETITION", "VIRTUAL"]);

// What the submissions seen so far add up to, so that newer ones can be added
// without reading the older ones again: the key of every solved problem, the
// name, rating, contest, tags and whether its tags are counted of each one outside
// the gym, the start time of every contest seen, and the unsolved rows in the order
// they were first met.
export const emptyState = () => ({ keys: [], twins: [], starts: [], rows: [], solvedTags: {}, taken: [] });

const rowOf = (item, start, inRound) => ({
  contestId: item.problem.contestId,
  problemsetName: item.problem.problemsetName,
  index: item.problem.index,
  name: item.problem.name,
  rating: item.problem.rating,
  tags: item.problem.tags ?? [],
  verdict: item.verdict,
  passedTestCount: item.passedTestCount,
  testset: item.testset,
  submissionId: item.id,
  lastTime: item.creationTimeSeconds,
  tries: 1,
  start,
  inRound,
});

// Adds `delta` to the count of each tag, and drops a tag whose count falls to zero.
const countTags = (counts, tags, delta) => {
  for (const tag of tags) {
    const next = (Object.hasOwn(counts, tag) ? counts[tag] : 0) + delta;
    if (next > 0) counts[tag] = next;
    else delete counts[tag];
  }
};

// A merged row lists one copy of a problem; the others are kept in its `copies`, each
// with its own attempts, so that a copy the listed one has outrun is listed again when
// the listed one is solved in a later part of the history.
const ownTries = (row) => row.tries - (row.copies ?? []).reduce((sum, copy) => sum + copy.tries, 0);

const asCopy = (row) => {
  const { copies, ...rest } = row;
  return { ...rest, tries: ownTries(row) };
};

// Counts an attempt at a row that stays the listed copy.
const absorbAttempt = (row, item, start, inRound) => {
  const key = problemKey(item.problem);
  row.tries += 1;
  if (problemKey(row) === key) {
    row.inRound ||= inRound;
    return;
  }
  row.copies ??= [];
  const copy = row.copies.find((other) => problemKey(other) === key);
  if (copy) {
    copy.tries += 1;
    copy.inRound ||= inRound;
  } else {
    row.copies.push(rowOf(item, start, inRound));
  }
};

// A newer attempt that makes its own copy the listed one: the copies that were listed
// before keep their attempts, and those of the same problem count towards the new row.
// The copies that are not parallel to the new listed problem come back as rows of their own.
const replaceListed = (row, item, start, inRound) => {
  const key = problemKey(item.problem);
  const pool = [asCopy(row), ...(row.copies ?? [])];
  const same = pool.filter((copy) => problemKey(copy) === key);
  const others = pool.filter((copy) => problemKey(copy) !== key);
  const copies = others.filter((copy) => isParallel(copy, item.problem, start));
  Object.assign(row, rowOf(item, start, same.some((copy) => copy.inRound) || inRound), {
    tries: [...same, ...copies].reduce((sum, copy) => sum + copy.tries, 0) + 1,
    copies,
  });
  return others.filter((copy) => !copies.includes(copy));
};

// The state after `submissions`, newest first and all newer than what `state`
// already holds, are added to it. One row per unsolved problem: the problem,
// its newest attempt and how far that got through the tests, how many attempts
// there were, whether any was made during a round and when its contest
// started. The first submission seen for a problem is the latest. A problem
// solved in its parallel round is not unsolved, and the user's own submissions
// are enough to tell. Nor is a problem failed in both copies of a shared round
// two problems: the copies are one row, with the attempts of both counted.
// Folding a history in two parts gives what folding it whole does.
export const foldSubmissions = (state, submissions) => {
  const startOf = new Map(state.starts);
  for (const [contestId, start] of contestStarts(submissions)) {
    if (contestId !== undefined) startOf.set(contestId, start);
  }

  const keys = new Set(state.keys);
  const twins = state.twins.map((twin) => [...twin]);
  const solvedTags = { ...state.solvedTags };
  const taken = new Set(state.taken);
  for (const item of submissions) {
    if (ROUND_PARTICIPATION.has(item.author?.participantType) && item.problem.contestId !== undefined) {
      taken.add(item.problem.contestId);
    }
  }
  const changed = new Set();
  for (const item of submissions) {
    const key = problemKey(item.problem);
    if (item.verdict !== "OK" || keys.has(key)) continue;
    keys.add(key);
    const { problem } = item;
    if (hasParallel(problem)) {
      twins.push([problem.name, problem.rating ?? null, problem.contestId, problem.tags ?? [], false]);
      changed.add(problem.name);
    } else {
      countTags(solvedTags, problem.tags ?? [], 1);
    }
  }
  // A problem solved in more than one copy counts its tags once, in the copy with the
  // lowest contest number that has no lower copy of its own. That depends only on the
  // copies solved, not on the order they were met in, so the counts are the same
  // however the history is folded.
  const copiesByName = new Map();
  for (const twin of twins) {
    if (changed.has(twin[0])) copiesByName.set(twin[0], [...(copiesByName.get(twin[0]) ?? []), twin]);
  }
  for (const name of changed) {
    const copies = copiesByName.get(name);
    for (const twin of copies) {
      const counted = !copies.some((other) => other !== twin && other[2] < twin[2] && isParallel(
        { contestId: other[2], rating: other[1], start: startOf.get(other[2]) ?? null },
        { contestId: twin[2], rating: twin[1] },
        startOf.get(twin[2]) ?? null,
      ));
      if (counted !== twin[4]) {
        countTags(solvedTags, twin[3], counted ? 1 : -1);
        twin[4] = counted;
      }
    }
  }
  const solved = solvedCheck({
    keys: [...keys],
    twins: twins.map(([name, rating, contestId]) => [name, rating, contestId, startOf.get(contestId) ?? null]),
  });

  const unsolved = new Map();
  const rowsByName = new Map();
  const index = (row) => {
    unsolved.set(problemKey(row), row);
    if (hasParallel(row)) {
      if (!rowsByName.has(row.name)) rowsByName.set(row.name, []);
      rowsByName.get(row.name).push(row);
    }
  };
  const older = new Set();
  for (const kept of state.rows) {
    const row = { ...kept, start: startOf.get(kept.contestId) };
    const copies = (kept.copies ?? [])
      .map((copy) => ({ ...copy, start: startOf.get(copy.contestId) }))
      .filter((copy) => !solved(copy, copy.start));
    if (solved(row, row.start)) {
      // The listed copy is solved, the others may not be: they are listed on their own.
      for (const copy of copies) {
        older.add(copy);
        index(copy);
      }
      continue;
    }
    row.copies = copies;
    row.tries = ownTries(kept) + copies.reduce((sum, copy) => sum + copy.tries, 0);
    older.add(row);
    index(row);
  }

  // Rows the new submissions made or touched, in the order they were met; an
  // older row they touch takes its newest attempt from them.
  const front = [];
  for (const item of submissions) {
    const { problem } = item;
    const start = startOf.get(problem.contestId);
    if (solved(problem, start)) continue;
    const inRound = ROUND_PARTICIPATION.has(item.author?.participantType);
    let seen = unsolved.get(problemKey(problem));
    if (!seen && hasParallel(problem)) {
      const named = rowsByName.get(problem.name) ?? [];
      seen = named.find((row) => front.includes(row) && isParallel(row, problem, start))
        ?? named.find((row) => isParallel(row, problem, start));
    }
    if (seen && older.has(seen)) {
      older.delete(seen);
      unsolved.delete(problemKey(seen));
      for (const copy of replaceListed(seen, item, start, inRound)) {
        older.add(copy);
        index(copy);
      }
      unsolved.set(problemKey(seen), seen);
      front.push(seen);
    } else if (seen) {
      absorbAttempt(seen, item, start, inRound);
    } else {
      const row = rowOf(item, start, inRound);
      index(row);
      front.push(row);
    }
  }

  // A row listed by a new attempt absorbs the older rows it is a parallel copy of: a whole
  // history would have merged them into it, however the copies line up in the saved part.
  for (const row of front) {
    if (!hasParallel(row)) continue;
    for (const other of rowsByName.get(row.name) ?? []) {
      if (other === row || !older.has(other) || !isParallel(other, row, row.start)) continue;
      older.delete(other);
      unsolved.delete(problemKey(other));
      row.copies = [...(row.copies ?? []), asCopy(other), ...(other.copies ?? [])];
      row.tries += other.tries;
    }
  }

  return {
    keys: [...keys],
    twins,
    solvedTags,
    taken: [...taken],
    starts: [...startOf],
    rows: [...front, ...older],
  };
};

// Whether a digest carries the per-tag counts of solved problems. A digest
// saved before they were kept lacks them, and is read again from scratch.
export const isTagCounts = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value)
  && Object.values(value).every((count) => Number.isInteger(count) && count >= 0);
export const hasTagCounts = (digest) => isTagCounts(digest?.state?.solvedTags);

// Whether a saved lookup has what the page reads from it. A copy saved before the tag
// counts or the solved problems were kept is looked up again, and so is one whose
// handle is not a string, which a hand-edited copy can have.
export const isUsableSaved = (entry) => Boolean(entry) && typeof entry.handle === "string"
  && Number.isFinite(entry.savedAt) && unpackRows(entry.rows) !== null && Number.isInteger(entry.submissions)
  && isTagCounts(entry.solvedTags) && Array.isArray(entry.solved?.keys) && Array.isArray(entry.solved?.twins)
  && Array.isArray(entry.solved?.starts) && Array.isArray(entry.solved?.taken);


// The rows of a state, easiest first and unrated last; the rows keep their
// order among equals.
// A merged row reads as one row: its copies' attempts are in its tries, and it is a
// round problem when any of its copies was tried in a round.
export const unsolvedRows = (state) => state.rows
  .map(({ copies = [], ...row }) => ({ ...row, inRound: row.inRound || copies.some((copy) => copy.inRound) }))
  .sort((a, b) => (a.rating ?? UNRATED_SORTS_LAST) - (b.rating ?? UNRATED_SORTS_LAST));

export const findUnsolved = (submissions) => unsolvedRows(foldSubmissions(emptyState(), submissions));

// Submissions younger than this may still change: the system tests of a round
// or a hack turn an accepted one into a failed one for a while. They stay out
// of a saved history, and are read again on every refresh.
export const SETTLE_SECONDS = 24 * 60 * 60;

// A saved history is trusted for this long, then read from scratch: a
// submission can be rejudged or skipped days later.
export const REBUILD_AFTER_SECONDS = 3 * 24 * 60 * 60;

// How many of the newest submissions a refresh asks for.
export const NEWEST_COUNT = 300;
export const KEEP_HANDLES = 3;

// A history saved so far: the state of every submission up to `cutoff` (a time
// in seconds), how many of them there were, and when it was last read from
// scratch.
export const emptyDigest = (now) => ({ cutoff: 0, count: 0, builtAt: now, state: emptyState() });

// Whether a copy stamped `savedAt` is fresh at `now`, with `maxAge` the longest
// it is trusted, all in the same unit. A stamp more than `slack` ahead of `now`
// is stale too: a copy saved while the clock ran ahead looks younger than it
// is, and would stay fresh until the clock caught up. A smaller step back is an
// ordinary clock adjustment.
export const isFresh = (savedAt, now, maxAge, slack) => now - savedAt < maxAge && savedAt - now <= slack;

export const CLOCK_SLACK_SECONDS = 60;

// The keys of the saved copies to drop, so that the newest few remain. Each copy is
// { key, savedAt } in milliseconds. One with no stamp, or stamped ahead of the clock, goes
// first: it would otherwise outlast every copy saved since.
export const staleCopies = (copies, now = Date.now()) => {
  const at = ({ savedAt }) => (savedAt <= now + CLOCK_SLACK_SECONDS * 1000 ? savedAt : 0);
  return [...copies].sort((a, b) => at(b) - at(a)).slice(KEEP_HANDLES).map(({ key }) => key);
};

export const isUsableDigest = (digest, now) => Boolean(digest)
  && isFresh(digest.builtAt, now, REBUILD_AFTER_SECONDS, CLOCK_SLACK_SECONDS);

// Whether `newest`, the answer to a request for `asked` of the latest
// submissions, reaches back to what the digest holds, so that nothing between
// the two is missing.
export const reachesDigest = (digest, newest, asked) => newest.length < asked
  || newest.some((item) => item.creationTimeSeconds <= digest.cutoff);

// Adds `submissions`, newest first, to a digest as of `now` (seconds). Those
// the digest already holds are skipped, those old enough to have settled go
// into the new digest, and the rest are only read for the rows, so that what
// they change shows once and is read again next time. The digest ends at the newest
// submission at the latest: with the clock days ahead it would otherwise claim the
// ones still to come. Also returns the rows and how many submissions there are in
// all, and the state with the recent ones in it.
export const advance = (digest, submissions, now) => {
  const newest = submissions[0]?.creationTimeSeconds ?? 0;
  const cutoff = Math.max(digest.cutoff, Math.min(now - SETTLE_SECONDS, newest));
  const settled = submissions.filter((item) => item.creationTimeSeconds > digest.cutoff
    && item.creationTimeSeconds <= cutoff);
  const recent = submissions.filter((item) => item.creationTimeSeconds > cutoff);
  const state = foldSubmissions(digest.state, settled);
  const count = digest.count + settled.length;
  const all = foldSubmissions(state, recent);
  return {
    digest: { cutoff, count, builtAt: digest.builtAt, state },
    state: all,
    rows: unsolvedRows(all),
    submissions: count + recent.length,
  };
};

// What a state says about the problems solved, in the shape solvedCheck() takes.
export const solvedSummary = (state) => {
  const startOf = new Map(state.starts);
  return {
    keys: state.keys,
    twins: state.twins.map(([name, rating, contestId]) => [name, rating, contestId, startOf.get(contestId) ?? null]),
  };
};




// What a history says about the problems solved, with the start of every
// contest it holds, in the shape untriedRows() takes.
export const solvedFor = (state) => ({ ...solvedSummary(state), starts: state.starts, taken: state.taken });

// A request that the server refused, or that never got an answer, with what the page shows.
export class LookupFailure extends Error {
  constructor(failure) {
    super(failure.detail);
    this.failure = failure;
  }
}
