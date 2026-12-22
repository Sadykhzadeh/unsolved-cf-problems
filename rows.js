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

  // The rows built so far, by problem: a re-sort moves them rather than building them
  // again, which took 64 ms for 2500 rows.
  let built = new WeakMap();

  const draw = (problems) => {
    const drawn = problems.map((problem) => {
      if (!built.has(problem)) built.set(problem, build(problem));
      return [built.get(problem), problem];
    });
    // Into one fragment first, and into the page once.
    const fragment = document.createDocumentFragment();
    for (const [tr] of drawn) fragment.append(tr);
    byId("table-list").replaceChildren(fragment);
    return drawn;
  };

  // Forgets the rows, for when what they show besides the problem has changed.
  const forget = () => {
    built = new WeakMap();
  };

  return { draw, forget };
};
