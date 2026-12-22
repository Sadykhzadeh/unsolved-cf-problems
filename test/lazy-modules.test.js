import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");

// The rows are drawn once hide.js is in. Kept as one promise, a download of it that dropped
// once stayed rejected: the counter stayed on "Loading the submissions of ..." with no rows,
// for that handle and every later one, until the page was reloaded.
test("a download of hide.js that failed is made again, and the list says so instead of staying on Loading", () => {
  const show = /const showResults = \(\) => \{([\s\S]*?)const counter = /.exec(script);
  assert.ok(show, "script.js has showResults");
  assert.match(show[1], /loadHideView\(\)\.then\(\(\) => showResults\(\), \(error\) => \{[^}]*byId\("counter"\)\.textContent = failureText\(error, state\.handle\);/, "the counter says why the rows are not drawn");
});

const once = new Function(`${/^const once = [\s\S]*?\n\};$/m.exec(script)[0]}\nreturn once;`)();

// The other modules read on first use (the weakest tags, the rating strip, the upsolve view,
// the friend, the By tag table, the comparison, the solved-since line, the shortcuts and
// their help, About) shared the flaw: one failed download left the view dead until a reload.
test("a module whose download failed is downloaded again by the next call, and one that came is kept", async () => {
  let calls = 0;
  const load = once(async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("Failed to fetch");
    return { calls };
  });
  const first = load();
  assert.equal(first, load(), "calls made while it downloads share the download");
  await assert.rejects(first, TypeError);
  const second = await load();
  assert.equal(second.calls, 2, "the next call downloads it again");
  assert.equal(await load(), second, "a download that came is kept");
  assert.equal(calls, 2);
});

test("every module the script reads on first use is read through once, so none is kept as a rejected import", () => {
  // The export code is awaited where it is used, so a click after a failure asks again.
  const imports = [...script.matchAll(/^(?!.*await import).*import\("\.\/(\w[\w-]*)\.js"\).*$/gm)];
  assert.ok(imports.length >= 11, "the lines that read a module on first use are found");
  for (const [line, file] of imports) assert.match(line, /once\(\(\) => import\(/, `${file}.js is read through once`);
  assert.doesNotMatch(script, /\w+Load \?\?= /);
});
