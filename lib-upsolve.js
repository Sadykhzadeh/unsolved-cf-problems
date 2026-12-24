// The upsolve view's rules: which problems count, what a contest's progress is, and the
// saved copies of the problem list. Loaded with the view (see upsolve.js), not on a plain lookup.
import { PARALLEL_GAP, fillText, hasParallel, problemKey, solvedCheck } from "./lib.js";

// The key the rated contests of a handle are kept under, encoded as the history and
// friend keys are, so that a handle cannot change the path it is kept at.
export const RATED_PREFIX = "rating.v1/";
export const ratedKey = (handle) => `${RATED_PREFIX}${encodeURIComponent(handle.toLowerCase())}`;

// The ids of the contests a handle was rated in, from user.rating. Only rated
// contests are listed there: a virtual run or an unrated round is not.
export const ratedContestIds = (ratingChanges) => new Set(ratingChanges.map((change) => change.contestId));

// The contests a handle took part in: those in its rating history, and those its
// submissions were made in as a contestant, a virtual participant or out of
// competition (see taken in foldSubmissions()).
export const tookPartIn = (ratedIds, taken) => new Set([...ratedIds, ...taken]);

// The problems of the contests a handle was rated in that it has neither solved
// nor tried, as rows for the list: no attempt, zero tries. A problem solved in
// its parallel round counts as solved, as in solvedCheck(). `rows` are the
// problems already listed as attempted, and stay the only row of their problem:
// a copy of one of them in a parallel round is the same problem, as in foldSubmissions().
// The check untriedRows() needs, built once for a history and the rows listed from it,
// as the page keeps it: whether a problem is solved or listed already, and the
// start of each contest the handle entered.
export const listedCheck = (solved, rows) => {
  const startOf = new Map(solved.starts);
  const known = solvedCheck({
    keys: [...solved.keys, ...rows.map(problemKey)],
    twins: [
      ...solved.twins,
      ...rows.filter(hasParallel).map((row) => [row.name, row.rating ?? null, row.contestId, startOf.get(row.contestId) ?? null]),
    ],
  });
  return { startOf, isKnown: (problem) => known(problem, startOf.get(problem.contestId)) };
};

export const untriedRows = (problems, contestIds, check) => {
  const { startOf } = check;
  // Of two untried copies of one problem, in parallel rounds the handle took part in, the
  // first is the only row.
  const copies = new Map();
  const firstCopy = (problem) => {
    if (!hasParallel(problem)) return true;
    const twins = copies.get(problem.name) ?? [];
    const start = startOf.get(problem.contestId) ?? null;
    if (solvedCheck({ keys: [], twins })(problem, start)) return false;
    copies.set(problem.name, [...twins, [problem.name, problem.rating ?? null, problem.contestId, start]]);
    return true;
  };
  return problems
    .filter((problem) => contestIds.has(problem.contestId))
    .filter((problem) => !check.isKnown(problem))
    .filter(firstCopy)
    .map((problem) => ({
      contestId: problem.contestId,
      index: problem.index,
      name: problem.name,
      rating: problem.rating,
      solvedCount: problem.solvedCount,
      tags: problem.tags,
      tries: 0,
      start: startOf.get(problem.contestId) ?? null,
      inRound: false,
    }));
};

const isPackedProblem = (item) => Array.isArray(item) && item.length === 6 && Number.isInteger(item[0])
  && typeof item[1] === "string" && typeof item[2] === "string" && Array.isArray(item[4]);

// The problemset as it is kept between visits: one array per problem, with its
// solved count from problemStatistics, which the call returns beside the list. A
// problem with no contest, index or name cannot be listed and is left out, so that one
// of them does not cost the rest.
export const packProblemset = ({ problems, problemStatistics }) => {
  const solvedCount = new Map(problemStatistics.map((stat) => [`${stat.contestId}|${stat.index}`, stat.solvedCount]));
  return problems.map((problem) => [
    problem.contestId, problem.index, problem.name, problem.rating ?? null, problem.tags ?? [],
    solvedCount.get(`${problem.contestId}|${problem.index}`) ?? null,
  ]).filter(isPackedProblem);
};

// Anything that does not look like a packed problem refuses the whole copy.
export const unpackProblemset = (packed) => {
  if (!Array.isArray(packed)) return null;
  const problems = [];
  for (const item of packed) {
    if (!isPackedProblem(item)) return null;
    problems.push({
      contestId: item[0],
      index: item[1],
      name: item[2],
      rating: item[3] ?? undefined,
      tags: item[4],
      solvedCount: item[5] ?? undefined,
    });
  }
  return problems;
};

// Whether the problemset lists only some of a contest's problems, judged from the indices
// it lists: the ones shared with another round are listed there (see listedCopies()), and
// nothing in the list says so. No ordinary round has fewer than four problems, and a problem
// listed elsewhere can leave a gap between the letters.
export const isListedInPart = (indices) => {
  const letters = new Set(indices.map((index) => index[0]));
  return letters.size < 4 || [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].slice(0, letters.size).some((letter) => !letters.has(letter));
};

// How many problems of each contest the problemset lists, and how many of them
// the handle has solved (a parallel-round copy counts, as in solvedCheck()), as a
// Map from contest id to { solved, total }. A contest listed in part is left out, since
// its total would be wrong.
export const contestProgress = (problems, solved) => {
  const startOf = new Map(solved.starts);
  const known = solvedCheck(solved);
  const listed = new Map();
  for (const problem of problems) {
    if (!listed.has(problem.contestId)) listed.set(problem.contestId, []);
    listed.get(problem.contestId).push(problem);
  }
  const progress = new Map();
  for (const [contestId, own] of listed) {
    if (isListedInPart(own.map(({ index }) => index))) continue;
    const start = startOf.get(contestId) ?? null;
    progress.set(contestId, { solved: own.filter((problem) => known(problem, start)).length, total: own.length });
  }
  return progress;
};

// The note on a problem id: its contest's progress, or nothing for a contest the
// progress does not cover.
export const contestNote = (progress, contestId, template) => {
  const entry = progress.get(contestId);
  return entry ? fillText(template, entry) : "";
};

// Overlapping calls with the same key share one run of `load`: a call made while
// a run is still in flight gets that run's answer, and a call made after it has
// settled starts another. Nothing is kept beyond the run itself.
export const shareInFlight = (load) => {
  const inFlight = new Map();
  return (key) => {
    if (!inFlight.has(key)) {
      const run = Promise.resolve().then(() => load(key)).finally(() => inFlight.delete(key));
      inFlight.set(key, run);
    }
    return inFlight.get(key);
  };
};

// Finds the copy of a problem that the problemset does list. Codeforces lists a problem
// shared by two rounds once, as a rule under Div. 1, so a problem met in the Div. 2 round is
// not there under its own contest. A copy has the same name and rating in a contest numbered
// close by, as in solvedCheck(); a problem with no rating yet takes the rating of its copy.
const listedCopies = (problems, wanted) => {
  const byName = new Map(wanted.map(({ name }) => [name, []]));
  for (const problem of problems) byName.get(problem.name)?.push(problem);
  return ({ contestId, name, rating }) => {
    const near = byName.get(name).filter((copy) => Math.abs(copy.contestId - contestId) <= PARALLEL_GAP);
    return near.find((copy) => copy.rating === rating) ?? (rating === undefined ? near[0] : undefined);
  };
};

// Sets each row's solved count from the problemset, for the rows that are listed, under
// their own contest or as a copy. A problem the problemset does not know keeps no count.
export const attachSolvedCounts = (rows, problems) => {
  const listed = new Map(problems.map((problem) => [problemKey(problem), problem]));
  const copyOf = listedCopies(problems, rows.filter((row) => !listed.has(problemKey(row))));
  for (const row of rows) row.solvedCount = (listed.get(problemKey(row)) ?? copyOf(row))?.solvedCount;
  return rows;
};

// The contests the problemset lists in part, newest first: the ones whose other problems
// have to be read from the contest itself. The gym is not in the problemset at all.
export const contestsInPart = (problems, contestIds) => {
  const indices = new Map([...contestIds].filter((contestId) => hasParallel({ contestId })).map((contestId) => [contestId, []]));
  for (const { contestId, index } of problems) indices.get(contestId)?.push(index);
  return [...indices].filter(([, listed]) => isListedInPart(listed)).map(([contestId]) => contestId).sort((a, b) => b - a);
};

// The problems of a contest as they are kept between visits, from the submissions made in it.
export const packContest = (submissions, contestId) => {
  const problems = new Map();
  for (const { problem } of submissions) {
    if (problem?.contestId === contestId) {
      problems.set(problem.index, [contestId, problem.index, problem.name, problem.rating ?? null, problem.tags ?? [], null]);
    }
  }
  return [...problems.values()].filter(isPackedProblem);
};

// The problemset with the problems it lacks of the contests read, each with the rating, tags
// and solved count of the copy that is listed: a contest is read once, often before its
// problems are rated.
export const withContests = (problems, contests) => {
  const listed = new Set(problems.map(problemKey));
  const missing = unpackProblemset(Object.values(contests).flat()).filter((problem) => !listed.has(problemKey(problem)));
  const copyOf = listedCopies(problems, missing);
  return problems.concat(missing.map((problem) => {
    const { rating, tags, solvedCount } = copyOf(problem) ?? problem;
    return { ...problem, rating, tags, solvedCount };
  }));
};
