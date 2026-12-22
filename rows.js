// The rows of the list: building one from a problem, and putting them in the table. Read
// with the code that hides a row, when there is a list to draw (see loadHideView()
// in script.js).
import { failedTest, problemKey, problemLink, rankClass, relativeAge, submissionLink, verdictLabel } from "./lib.js";

const cell = (content, title) => {
  const td = document.createElement("td");
  if (title) td.title = title;
  if (content instanceof Node) td.append(content);
  else td.textContent = content;
  return td;
};

// `note` gives the title of a problem's id, and `dress` sets what depends on more than the
// problem: whether it is hidden, picked or highlighted.
export const createRows = ({ byId, text, fill, anchor, lang, relativeTime, note, dress }) => {
  const dateFormat = new Intl.DateTimeFormat(lang, { dateStyle: "medium" });

  const build = (problem) => {
    const href = problemLink(problem);
    const row = document.createElement("tr");

    // The id stays on one line on a phone; see the td rule in styles.css.
    const id = cell(anchor(href, problemKey(problem)));
    id.className = "problemId";
    const progress = note(problem);
    if (progress) id.firstChild.title = progress;
    row.append(id);

    const name = anchor(href, problem.name);
    name.className = "problemName";
    row.append(cell(name));

    // Always built, and hidden by a class on the table body, so showing the
    // tags does not build every row again.
    const tags = cell(problem.tags.length ? problem.tags.join(", ") : "-");
    tags.className = "tags";
    row.append(tags);

    const rating = cell(problem.rating === undefined ? "-" : String(problem.rating), text.ratingTD);
    rating.className = rankClass(problem.rating);
    row.append(rating);

    // Shown only while the problemset has been read; see upsolveShown() in script.js.
    const solvedBy = cell(problem.solvedCount === undefined ? "-" : String(problem.solvedCount));
    solvedBy.className = "solved";
    row.append(solvedBy);
    row.append(cell(String(problem.tries)));

    // A problem never tried has no verdict and no attempt: the date says so in words.
    if (problem.lastTime === undefined) {
      row.append(cell(""));
      const never = cell(text.neverTriedText);
      never.className = "when";
      row.append(never);
    } else {
      // "WA 37" for a wrong answer on test 37: how close the attempt came.
      const [short, full] = verdictLabel(problem.verdict, text.notJudgedText);
      const test = failedTest(problem);
      row.append(test
        ? cell(`${short} ${test.number}`, fill(test.pretest ? text.onPretestText : text.onTestText, {
          verdict: full, test: test.number,
        }))
        : cell(short, full));

      const when = anchor(submissionLink(problem), dateFormat.format(problem.lastTime * 1000));
      const [value, unit] = relativeAge(Date.now() - problem.lastTime * 1000);
      const age = relativeTime.format(value, unit);
      when.title = `${age} (#${problem.submissionId})`;
      const whenCell = cell(when, age);
      whenCell.className = "when";
      row.append(whenCell);
    }

    // Both glyphs are in the button, one of them hidden by CSS: changing the
    // text would change the width of the column, and with it the layout of
    // every row.
    const hide = document.createElement("button");
    hide.type = "button";
    hide.className = "hide";
    const keep = document.createElement("span");
    keep.className = "glyph-keep";
    keep.textContent = "×";
    const back = document.createElement("span");
    back.className = "glyph-back";
    back.textContent = "↩";
    hide.append(keep, back);
    row.append(cell(hide));
    dress(row, problem);

    return row;
  };

  // Everything a row shows, so that the same problem read again keeps its row.
  const shows = (problem) => JSON.stringify([
    problem.name, problem.tags, problem.rating, problem.solvedCount, problem.tries, problem.verdict,
    problem.passedTestCount, problem.testset, problem.lastTime, problem.submissionId, note(problem),
    problem.lastTime && relativeAge(Date.now() - problem.lastTime * 1000),
  ]);

  // The rows on the list by problem key, each with what it shows: a sort moves them, and a
  // refresh builds only the ones that changed. Rows belong to the handle they were built for.
  let kept = new Map();
  let keptFor = "";
  let drawn = [];
  // Where the keyboard focus was in the list before it was drawn: the row, by its place and
  // its problem, and the cell.
  let focus = null;

  const noteFocus = () => {
    const element = document.activeElement;
    const tr = byId("table-list").contains(element) ? element.closest("tr") : null;
    const at = drawn.findIndex(([other]) => other === tr);
    focus = at < 0 ? null : {
      element, at, key: problemKey(drawn[at][1]), cell: [...tr.children].indexOf(element.closest("td")),
    };
  };

  // Moving or replacing a row drops the focus to the page. It goes back to where it was, or
  // when that problem has left the list, to the row now in its place.
  const refocus = () => {
    if (!focus || document.activeElement === focus.element) return;
    const shown = drawn.filter(([tr]) => !tr.hidden);
    const [tr] = shown.find(([, problem]) => problemKey(problem) === focus.key)
      ?? shown.find((row) => drawn.indexOf(row) >= focus.at) ?? shown.at(-1) ?? [];
    const target = tr?.children[focus.cell]?.querySelector("a, button") ?? tr?.querySelector(".problemName");
    target?.focus({ preventScroll: true });
  };

  const draw = (problems, handle) => {
    noteFocus();
    if (handle !== keptFor) kept = new Map();
    keptFor = handle;
    const next = new Map();
    drawn = problems.map((problem) => {
      const key = problemKey(problem);
      const shown = shows(problem);
      let row = kept.get(key);
      if (row?.shown !== shown) row = { tr: build(problem), shown };
      next.set(key, row);
      return [row.tr, problem];
    });
    kept = next;
    place(drawn.map(([tr]) => tr));
    return drawn;
  };

  // Puts the rows in the table in this order. When they are there already nothing is
  // touched, since taking thousands of rows out and in again lays them all out anew.
  const place = (rows) => {
    const table = byId("table-list");
    const there = table.children;
    if (rows.length === there.length && rows.every((tr, i) => tr === there[i])) return;
    // Into one fragment first, and into the page once.
    const fragment = document.createDocumentFragment();
    fragment.append(...rows);
    table.replaceChildren(fragment);
  };

  return { draw, refocus };
};
