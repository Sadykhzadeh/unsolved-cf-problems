import { test } from "node:test";
import assert from "node:assert/strict";
import { createRatingStrip } from "../rating-strip.js";
import en from "../strings-en.js";

// rating-strip.js builds its bands in the page and reads the rating fields. Small
// stand-ins for the elements and for document.createElement are enough to build the
// strip, click a band and read back the fields and the pressed state.
const element = (tag) => ({
  tag,
  children: [],
  attributes: {},
  dataset: new Proxy({}, { set(target, key, value) { target[key] = String(value); return true; } }),
  style: {},
  className: "",
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  },
  append(...nodes) {
    this.children.push(...nodes);
  },
  focus() {
    globalThis.focused = this;
  },
  closest(selector) {
    return selector === "button.rating-band" && this.tag === "button" ? this : null;
  },
});

const page = (rows, { about = false } = {}) => {
  const listeners = {};
  const counts = { applied: 0, synced: 0 };
  const elements = {
    ratingStrip: { hidden: true },
    ratingStripLabel: {},
    ratingBars: {
      children: [],
      replaceChildren(...nodes) {
        this.children = nodes;
      },
      addEventListener(type, handler) {
        listeners[type] = handler;
      },
    },
    minRating: { value: "" },
    maxRating: { value: "" },
  };
  globalThis.document = { createElement: element };
  const strip = createRatingStrip({
    byId: (id) => elements[id],
    text: en,
    listRows: () => rows,
    aboutOpen: () => about,
    applyFilters: () => counts.applied++,
    syncUrl: () => counts.synced++,
  });
  const bandAt = (from) => elements.ratingBars.children.find((band) => band.dataset.from === String(from));
  const press = (band, key) => {
    const event = { key, target: band, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    listeners.keydown(event);
    return event;
  };
  return { strip, elements, counts, bandAt, click: (band) => listeners.click({ target: band }), press };
};

const rows = [{ rating: 1500 }, { rating: 1520 }, { rating: 1700 }, { rating: undefined }];

test("the strip shows one band a hundred wide per rating range, and says how many problems it holds", () => {
  const view = page(rows);
  view.strip.show();
  assert.equal(view.elements.ratingStrip.hidden, false);
  const bands = view.elements.ratingBars.children;
  assert.deepEqual(bands.map((band) => band.dataset.from), ["1500", "1600", "1700"]);
  assert.equal(bands[0].attributes["aria-label"], "Rating 1500 to 1599: 2 unsolved, filter by this range");
  assert.equal(bands[1].attributes["aria-label"], "Rating 1600 to 1699: 0 unsolved, filter by this range");
});

test("a band's bar is as tall as its share of the fullest band, and an empty one has none", () => {
  const view = page([{ rating: 1500 }, { rating: 1501 }, { rating: 1900 }]);
  view.strip.show();
  assert.equal(view.bandAt(1500).children[0].style.height, "100%");
  assert.equal(view.bandAt(1900).children[0].style.height, "50%");
  assert.equal(view.bandAt(1600).children[0].style.height, "0");
});

test("clicking a band keeps only its ratings, and clicking the chosen band again clears the fields", () => {
  const view = page(rows);
  view.strip.show();
  view.click(view.bandAt(1500));
  assert.deepEqual([view.elements.minRating.value, view.elements.maxRating.value], ["1500", "1599"]);
  assert.equal(view.counts.applied, 1);
  assert.equal(view.counts.synced, 1);
  view.strip.mark();
  assert.equal(view.bandAt(1500).attributes["aria-pressed"], "true");
  view.click(view.bandAt(1500));
  assert.deepEqual([view.elements.minRating.value, view.elements.maxRating.value], ["", ""]);
  view.strip.mark();
  assert.equal(view.bandAt(1500).attributes["aria-pressed"], "false");
});

test("the strip stays hidden while the about page is open or no problem is rated", () => {
  const about = page(rows, { about: true });
  about.strip.show();
  assert.equal(about.elements.ratingStrip.hidden, true);
  const unrated = page([{ rating: undefined }]);
  unrated.strip.show();
  assert.equal(unrated.elements.ratingStrip.hidden, true);
});

// Twenty-seven bands (800 to 3500) were twenty-seven Tab stops between the filters and
// the table. The strip is one stop, and the arrow keys move along it.
const stops = (view) => view.elements.ratingBars.children.filter((band) => band.tabIndex === 0).map((band) => band.dataset.from);

test("the strip is one Tab stop, on the first band, and the arrow keys move it along the bands", () => {
  const view = page(rows);
  view.strip.show();
  assert.deepEqual(stops(view), ["1500"]);
  assert.ok(view.elements.ratingBars.children.every((band) => band.tabIndex === 0 || band.tabIndex === -1));
  assert.equal(view.press(view.bandAt(1500), "ArrowRight").defaultPrevented, true);
  assert.equal(globalThis.focused, view.bandAt(1600));
  assert.deepEqual(stops(view), ["1600"]);
  view.press(view.bandAt(1600), "ArrowDown");
  assert.deepEqual(stops(view), ["1700"]);
  view.press(view.bandAt(1700), "ArrowRight");
  assert.deepEqual(stops(view), ["1700"], "it stops at the last band");
  view.press(view.bandAt(1700), "ArrowLeft");
  assert.deepEqual(stops(view), ["1600"]);
  view.press(view.bandAt(1600), "ArrowUp");
  view.press(view.bandAt(1500), "ArrowLeft");
  assert.deepEqual(stops(view), ["1500"], "it stops at the first band");
  view.press(view.bandAt(1500), "End");
  assert.deepEqual(stops(view), ["1700"]);
  assert.equal(globalThis.focused, view.bandAt(1700));
  view.press(view.bandAt(1700), "Home");
  assert.deepEqual(stops(view), ["1500"]);
});

test("another key is left to the browser, and the chosen band is the stop when the strip is drawn again", () => {
  const view = page(rows);
  view.strip.show();
  assert.equal(view.press(view.bandAt(1500), "a").defaultPrevented, false);
  assert.equal(view.press(view.bandAt(1500), "Enter").defaultPrevented, false);
  view.click(view.bandAt(1700));
  view.strip.mark();
  assert.deepEqual(stops(view), ["1700"]);
  view.strip.show();
  assert.deepEqual(stops(view), ["1700"]);
  view.click(view.bandAt(1700));
  view.strip.show();
  assert.deepEqual(stops(view), ["1700"], "clearing the band leaves the stop where it was");
});
