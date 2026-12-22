// The whole page under Node: index.html read into a small stand-in for the browser's
// document, with a history, a storage, a cache, a clock and a Codeforces that answers from
// the test, and script.js run in it as it is. Only what the page uses is here, and nothing
// is laid out: a test can tell what the page holds, not how it looks.
import { mock } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import * as modules from "node:module";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const VOID = new Set(["meta", "link", "input", "br", "img"]);

const camel = (name) => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
const dashed = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

class Node {
  parentElement = null;

  get nextSibling() {
    const siblings = this.parentElement?.childNodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  get isConnected() {
    let node = this;
    while (node.parentElement) node = node.parentElement;
    return node.localName === "html";
  }

  remove() {
    const { document } = globalThis;
    if (!this.parentElement) return;
    const siblings = this.parentElement.childNodes;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
    // As in a browser, an element taken out of the page takes the focus with it.
    if (document && !document.activeElement.isConnected) document.activeElement = document.body;
  }
}

class Text extends Node {
  constructor(data) {
    super();
    this.data = String(data);
  }

  get textContent() {
    return this.data;
  }
}

class Listeners extends Node {
  #listeners = new Map();

  addEventListener(type, listener) {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  hear(event) {
    for (const listener of this.#listeners.get(event.type) ?? []) listener(event);
  }
}

// One simple selector: a tag, an id, classes and attributes, in any mix.
const matchesSimple = (element, selector) => {
  for (const [part] of selector.matchAll(/^[\w-]+|#[\w-]+|\.[\w-]+|\[[^\]]+\]/g)) {
    if (part[0] === "#" && element.id !== part.slice(1)) return false;
    if (part[0] === "." && !element.classList.contains(part.slice(1))) return false;
    if (part[0] === "[") {
      const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
      if (!element.hasAttribute(name) || (value !== undefined && element.getAttribute(name) !== value)) return false;
    }
    if (/^\w/.test(part) && element.localName !== part) return false;
  }
  return true;
};

const matches = (element, selector) => selector.split(",").some((one) => {
  const steps = one.trim().split(/\s+/);
  if (!matchesSimple(element, steps.pop())) return false;
  let above = element.parentElement;
  while (steps.length) {
    while (above && !matchesSimple(above, steps.at(-1))) above = above.parentElement;
    if (!above) return false;
    steps.pop();
    above = above.parentElement;
  }
  return true;
});

class HTMLElement extends Listeners {
  childNodes = [];
  style = {};
  scrolled = 0;
  #attributes = new Map();

  constructor(localName) {
    super();
    this.localName = localName;
    this.dataset = new Proxy({}, {
      get: (_, name) => this.getAttribute(`data-${dashed(name)}`) ?? undefined,
      set: (_, name, value) => {
        this.setAttribute(`data-${dashed(name)}`, value);
        return true;
      },
      deleteProperty: (_, name) => {
        this.removeAttribute(`data-${dashed(name)}`);
        return true;
      },
    });
    this.classList = {
      contains: (name) => this.className.split(/\s+/).includes(name),
      toggle: (name, on = !this.classList.contains(name)) => {
        const names = this.className.split(/\s+/).filter((other) => other && other !== name);
        this.className = [...names, ...(on ? [name] : [])].join(" ");
        return on;
      },
      add: (name) => this.classList.toggle(name, true),
      remove: (name) => this.classList.toggle(name, false),
    };
  }

  getAttribute(name) {
    return this.#attributes.get(name) ?? null;
  }

  setAttribute(name, value) {
    this.#attributes.set(name, String(value));
  }

  hasAttribute(name) {
    return this.#attributes.has(name);
  }

  removeAttribute(name) {
    this.#attributes.delete(name);
  }

  get children() {
    return this.childNodes.filter((node) => node instanceof HTMLElement);
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }

  insertBefore(node, before) {
    // Moving a node takes it out first, and the focus with it, as in a browser.
    node.remove();
    node.parentElement = this;
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
    return node;
  }

  get textContent() {
    return this.childNodes.map((node) => node.textContent).join("");
  }

  set textContent(value) {
    this.replaceChildren(...(value === "" ? [] : [String(value)]));
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof DocumentFragment) {
        this.append(...node.childNodes.splice(0));
        continue;
      }
      const child = node instanceof Node ? node : new Text(node);
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.childNodes.push(child);
    }
  }

  replaceChildren(...nodes) {
    // All at once: taking a table's rows out one by one is slow with thousands of them.
    const gone = this.childNodes;
    this.childNodes = [];
    for (const node of gone) node.parentElement = null;
    const { document } = globalThis;
    if (gone.length && document && !document.activeElement.isConnected) document.activeElement = document.body;
    this.append(...nodes);
  }

  contains(node) {
    for (let at = node; at; at = at.parentElement) if (at === this) return true;
    return false;
  }

  matches(selector) {
    return matches(this, selector);
  }

  closest(selector) {
    for (let at = this; at; at = at.parentElement) if (matches(at, selector)) return at;
    return null;
  }

  * descendants() {
    for (const child of this.children) {
      yield child;
      yield* child.descendants();
    }
  }

  querySelectorAll(selector) {
    return [...this.descendants()].filter((element) => matches(element, selector));
  }

  querySelector(selector) {
    for (const element of this.descendants()) if (matches(element, selector)) return element;
    return null;
  }

  // Whether the element or one it is in is hidden, so that a person cannot get at it.
  get outOfSight() {
    for (let at = this; at; at = at.parentElement) if (at.hidden) return true;
    return false;
  }

  focus() {
    if (this.isConnected && !this.outOfSight && !this.disabled) globalThis.document.activeElement = this;
  }

  scrollIntoView() {
    this.scrolled += 1;
  }

  click() {
    if (this.disabled) return;
    if (this.localName === "input" && this.type === "checkbox") {
      this.checked = !this.checked;
      fire(this, "click");
      fire(this, "input");
      fire(this, "change");
      return;
    }
    fire(this, "click");
  }
}

// The attributes the page reads and writes as properties.
for (const name of ["id", "title", "type", "href", "target", "rel", "scope", "placeholder", "download", "lang"]) {
  Object.defineProperty(HTMLElement.prototype, name, {
    get() {
      return this.getAttribute(name) ?? "";
    },
    set(value) {
      this.setAttribute(name, value);
    },
  });
}
for (const [property, name] of [["className", "class"], ["colSpan", "colspan"]]) {
  Object.defineProperty(HTMLElement.prototype, property, {
    get() {
      return this.getAttribute(name) ?? "";
    },
    set(value) {
      this.setAttribute(name, value);
    },
  });
}
Object.defineProperty(HTMLElement.prototype, "tabIndex", {
  get() {
    return Number(this.getAttribute("tabindex") ?? (["a", "button", "input", "select"].includes(this.localName) ? 0 : -1));
  },
  set(value) {
    this.setAttribute("tabindex", value);
  },
});
for (const name of ["hidden", "disabled", "open"]) {
  Object.defineProperty(HTMLElement.prototype, name, {
    get() {
      return this.hasAttribute(name);
    },
    set(on) {
      if (on) this.setAttribute(name, "");
      else this.removeAttribute(name);
    },
  });
}

class HTMLInputElement extends HTMLElement {
  checked = false;
  #value = "";

  get value() {
    return this.#value;
  }

  // A number field holds a number or nothing.
  set value(value) {
    this.#value = this.type === "number" && !Number.isFinite(Number.parseFloat(value)) ? "" : String(value);
  }

  select() {}
}

class HTMLSelectElement extends HTMLElement {
  #value = "";

  get value() {
    return this.children.some((option) => option.value === this.#value) ? this.#value : "";
  }

  set value(value) {
    this.#value = String(value);
  }
}

class HTMLButtonElement extends HTMLElement {}
class HTMLAnchorElement extends HTMLElement {}
class HTMLTextAreaElement extends HTMLElement {}
class HTMLDialogElement extends HTMLElement {
  showModal() {
    this.open = true;
  }

  close() {
    this.open = false;
  }
}

class DocumentFragment extends HTMLElement {}

class Option extends HTMLElement {
  constructor(label = "", value = label) {
    super("option");
    this.textContent = label;
    this.value = String(value);
  }
}

const ELEMENTS = {
  a: HTMLAnchorElement,
  button: HTMLButtonElement,
  dialog: HTMLDialogElement,
  input: HTMLInputElement,
  select: HTMLSelectElement,
  textarea: HTMLTextAreaElement,
};
const create = (localName) => new (ELEMENTS[localName] ?? HTMLElement)(localName);

const fire = (target, type, init = {}) => {
  let stopped = false;
  const event = {
    type,
    target,
    key: "",
    code: "",
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      stopped = true;
    },
    ...init,
  };
  for (let at = target; at && !stopped; at = at.parentElement) at.hear(event);
  if (!stopped) globalThis.document.hear(event);
  return event;
};

const parse = (source) => {
  const root = new HTMLElement("root");
  let at = root;
  const text = (value) => value.replaceAll("&amp;", "&").replaceAll("&quot;", "\"");
  for (const [, comment, tag, attributes, words] of source.matchAll(/(<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)|<(\/?[a-z]\w*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/gi)) {
    if (comment) continue;
    if (words !== undefined) {
      if (words.trim()) at.append(text(words.trim()));
      continue;
    }
    if (tag[0] === "/") {
      at = at.parentElement;
      continue;
    }
    const element = create(tag);
    for (const [, name, value] of attributes.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) element.setAttribute(name, text(value ?? ""));
    at.append(element);
    if (!VOID.has(tag)) at = element;
  }
  // The page itself has nothing above it, which is how an element knows it is in the page.
  const page = root.children[0];
  page.parentElement = null;
  return page;
};

// Every module but the script is loaded beforehand, so that a page asking for one gets it
// without waiting for the disk.
const root = new URL("../", import.meta.url);
for (const file of readdirSync(root).filter((name) => name.endsWith(".js") && name !== "script.js")) {
  await import(new URL(file, root).href);
}

const BASE = "https://example.test/app/";
let runs = 0;

// The files whose download fails, by name, for the page that asks for them now.
let missing = new Set();
modules.registerHooks?.({
  resolve: (specifier, context, next) => {
    if (missing.has(specifier.replace("./", ""))) throw new TypeError(`Failed to fetch ${specifier}`);
    return next(specifier, context);
  },
});

// Opens the page at `search`, with what `storage` (a Map) and `cached` (a Map of address to
// text) hold, and Codeforces answering through `answer(url)`: a result, an { status,
// payload } to answer something else with, an Error to throw, or a promise of any of them.
// `writable` says whether the storage takes a value, and `without` names the modules that
// cannot be downloaded.
export const openPage = async ({
  search = "", storage = new Map(), cached = new Map(), answer = () => [], now = 1_800_000_000_000, writable = () => true,
  without = [],
} = {}) => {
  missing = new Set(without);
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now });
  const documentElement = parse(html);
  const document = new Listeners();
  const body = documentElement.querySelector("body");
  Object.assign(document, {
    documentElement,
    body,
    activeElement: body,
    title: "",
    getElementById: (id) => documentElement.querySelector(`#${id}`),
    querySelectorAll: (selector) => documentElement.querySelectorAll(selector),
    createElement: create,
    createTextNode: (data) => new Text(data),
    createDocumentFragment: () => new DocumentFragment("#fragment"),
  });
  const ids = new Map([...documentElement.descendants()].filter((element) => element.id).map((element) => [element.id, element]));
  document.getElementById = (id) => ids.get(id) ?? documentElement.querySelector(`#${id}`);

  const window = new Listeners();
  const entries = [new URL(search, BASE).href];
  let entry = 0;
  window.location = {
    get href() {
      return entries[entry];
    },
    get search() {
      return new URL(entries[entry]).search;
    },
    get pathname() {
      return new URL(entries[entry]).pathname;
    },
  };
  const history = {
    state: null,
    pushState: (state, _, url) => {
      entries.splice(++entry, Infinity, new URL(url, BASE).href);
    },
    replaceState: (state, _, url) => {
      entries[entry] = new URL(url, BASE).href;
    },
  };

  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => {
      if (!writable(key, String(value))) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      storage.set(key, String(value));
    },
  };
  const address = (request) => new URL(request.url ?? request, BASE).href;
  const headers = new Map();
  const cache = {
    match: async (request) => (cached.has(address(request))
      ? new Response(cached.get(address(request)), { headers: headers.get(address(request)) }) : undefined),
    put: async (request, response) => {
      headers.set(address(request), Object.fromEntries(response.headers));
      cached.set(address(request), await response.text());
    },
    keys: async () => [...cached.keys()].map((url) => ({ url })),
    delete: async (request) => cached.delete(address(request)),
  };

  // The time since the page was opened, which setting the clock does not change.
  let elapsed = 0;
  const calls = [];
  const opened = [];
  const copied = [];
  const fetch = async (url, { signal } = {}) => {
    calls.push(url);
    const aborted = new Promise((_, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason));
    });
    const found = await Promise.race([answer(url), aborted]);
    if (found instanceof Error) throw found;
    const { status = 200, payload = { status: "OK", result: found } } = found?.payload !== undefined ? found : {};
    return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), { status });
  };

  const globals = {
    window, document, history, localStorage, fetch, Node, Option, HTMLElement, HTMLInputElement, HTMLSelectElement,
    HTMLButtonElement, HTMLAnchorElement, HTMLTextAreaElement,
    caches: { open: async () => cache },
    performance: { now: () => elapsed },
    navigator: { clipboard: { writeText: async (value) => copied.push(value) } },
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  document.addEventListener("click", ({ target }) => {
    if (target.localName === "a" && target.target === "_blank") opened.push(target.href);
  });

  // Lets everything that waits for a promise, an import or an answer run.
  const settle = async () => {
    for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  // Lets `ms` pass, in steps, so that what one timer starts is there for the next.
  const wait = async (ms) => {
    await settle();
    for (let left = ms; left > 0; left -= 250) {
      elapsed += Math.min(250, left);
      mock.timers.tick(Math.min(250, left));
      await settle();
    }
  };

  const byId = (id) => document.getElementById(id);
  const type = (id, value, event = "input") => {
    byId(id).focus();
    byId(id).value = value;
    fire(byId(id), event);
  };
  const page = {
    byId, calls, opened, copied, storage, cached, document, window, settle, wait, type,
    // A key pressed where the focus is, and the click a browser makes of Enter on a button or a link.
    press: (key, init = {}) => {
      const target = document.activeElement;
      const event = fire(target, "keydown", { key, ...init });
      if (key === "Enter" && !event.defaultPrevented && (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement)) target.click();
      fire(document.activeElement, "keyup", { key, ...init });
      return event;
    },
    lookup: async (handle) => {
      byId("handle").value = handle;
      byId("start").click();
      await settle();
    },
    back: async () => {
      entry -= 1;
      window.hear({ type: "popstate" });
      await settle();
    },
    entries: () => entries.slice(0, entry + 1).map((url) => new URL(url).search),
    text: (id) => (byId(id).outOfSight ? "" : byId(id).textContent),
    setClock: (time) => mock.timers.setTime(time),
    download: (file) => missing.delete(file),
    // The problem ids on screen, in order.
    listed: () => (byId("table-main").outOfSight ? [] : byId("table-list").children
      .filter((tr) => !tr.hidden).map((tr) => tr.querySelector(".problemId")?.textContent)),
    row: (id) => byId("table-list").children.find((tr) => tr.querySelector(".problemId")?.textContent === id),
    fire,
  };

  await import(`../script.js?run=${runs++}`);
  document.hear({ type: "DOMContentLoaded" });
  await settle();
  return page;
};

// A submission as user.status gives it.
let nextId = 1;
export const submission = (contestId, index, verdict, {
  name = `Problem ${contestId}${index}`, rating, tags = [], at = 1_700_000_000, participantType = "PRACTICE", ...rest
} = {}) => ({
  id: nextId++,
  contestId,
  creationTimeSeconds: at,
  problem: { contestId, index, name, rating, tags },
  author: { participantType, startTimeSeconds: 1_600_000_000 + contestId },
  verdict,
  testset: "TESTS",
  passedTestCount: 3,
  ...rest,
});
