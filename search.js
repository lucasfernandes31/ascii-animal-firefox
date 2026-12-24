"use strict";
/* =========================================================================
   The search bar: a list of suggestions, and addresses completed while typing.

   They come from three places. Your most visited sites, which the extension
   can always read; your history and bookmarks, and the suggestions of your
   search engine, only once you have allowed them. Loaded before newtab.js,
   whose functions are only used later, when the page runs.
   ========================================================================= */

// The search engines that give suggestions, recognised by their name in Firefox.
// Each answers [typed text, [suggestion, …], …].
const SUGGESTERS = [
  { name: "Google", match: /^google/i, origin: "https://suggestqueries.google.com/*", url: "https://suggestqueries.google.com/complete/search?client=firefox&ie=utf-8&oe=utf-8&q=" },
  { name: "Bing", match: /^bing/i, origin: "https://www.bing.com/*", url: "https://www.bing.com/osjson.aspx?query=" },
  { name: "DuckDuckGo", match: /^duckduckgo/i, origin: "https://ac.duckduckgo.com/*", url: "https://ac.duckduckgo.com/ac/?type=list&q=" },
  { name: "Ecosia", match: /^ecosia/i, origin: "https://ac.ecosia.org/*", url: "https://ac.ecosia.org/autocomplete?type=list&q=" },
  { name: "Qwant", match: /^qwant/i, origin: "https://api.qwant.com/*", url: "https://api.qwant.com/v3/suggest?client=opensearch&q=" },
];

const PAGES_ACCESS = { permissions: ["history", "bookmarks"] };
const wordsAccess = (S) => ({ origins: [S.origin], data_collection: ["searchTerms"] });

const SITE_ROWS = 4; // with searches under them; more when there are none
const WORD_ROWS = 5;
const ASK_KEY = "asciiNewtab.suggestAsked"; // "Not now" was picked in the list

// What the list can draw on. `engine` is Firefox's default search engine, `suggester`
// its entry above (null when it has none).
const sources = { engine: "", suggester: SUGGESTERS[0], pages: false, words: false, top: [], hosts: new Map(), icons: new Map(), at: 0, accessAt: 0 };

// in a private window, nothing is read from the history or sent while typing
const isPrivate = () => !!(ext && ext.extension && ext.extension.inIncognitoContext);

// lower case, without accents
const bare = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// a web address, or null: a bookmark can also hold a script or a local file
function webUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

const hostName = (u) => u.host.replace(/^www\./, "");

function shortUrl(u) {
  let rest = u.pathname + u.search;
  try {
    rest = decodeURI(rest);
  } catch {
    /* badly encoded: shown as it is */
  }
  return hostName(u) + rest.replace(/\/$/, "");
}

// The words of a search made on a results page of a search engine; "" for its other
// pages that only pass through; null for any other site.
function searchedWords(u) {
  if (!/(^|\.)(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|ecosia\.org|qwant\.com)$/.test(u.hostname)) return null;
  if (u.pathname === "/url") return "";
  if (u.pathname !== "/search" && !(u.pathname === "/" && u.searchParams.has("q"))) return null;
  return (u.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 100);
}

async function refreshAccess(force) {
  if (!force && Date.now() - sources.accessAt < 10e3) return;
  sources.accessAt = Date.now();
  const secret = isPrivate();
  try {
    const engines = ext && ext.search && ext.search.get ? await ext.search.get() : [];
    const chosen = engines.find((e) => e.isDefault);
    if (chosen) {
      sources.engine = chosen.name;
      sources.suggester = SUGGESTERS.find((S) => S.match.test(chosen.name)) || null;
    }
  } catch {
    /* keep the last one known */
  }
  sources.pages = !secret && !!(ext && ext.permissions) && (await hasPermissions(PAGES_ACCESS));
  sources.words = !secret && !!sources.suggester && (await hasPermissions(wordsAccess(sources.suggester)));
}

// allowed or taken back, here, in another tab or in about:addons
if (globalThis.browser && browser.permissions && browser.permissions.onAdded) {
  for (const change of [browser.permissions.onAdded, browser.permissions.onRemoved]) change.addListener(() => (sources.accessAt = sources.at = 0));
}

// The most visited sites, with their icons, and every site often visited: they
// complete the addresses.
async function refreshSites() {
  if (Date.now() - sources.at < 60e3) return;
  sources.at = Date.now();
  let top = [];
  let visits = [];
  try {
    if (ext && ext.topSites) top = await ext.topSites.get({ includeFavicon: true, limit: 100 });
    if (sources.pages) visits = await ext.history.search({ text: "", startTime: Date.now() - 90 * 864e5, maxResults: 1500 });
  } catch {
    /* no sites to offer */
  }
  const hosts = new Map();
  const add = (u, title, points) => {
    const name = hostName(u);
    const known = hosts.get(name);
    if (known) {
      known.points += points;
      known.title ||= title;
    } else hosts.set(name, { url: `${u.origin}/`, points, title });
  };
  sources.top = [];
  sources.icons = new Map();
  top.forEach((site, n) => {
    const u = webUrl(site.url);
    if (!u || searchedWords(u) !== null) return;
    if (site.favicon) sources.icons.set(hostName(u), site.favicon);
    sources.top.push({ u, title: siteName(site), full: site.title || "", points: 45 - n * 0.35 });
    add(u, siteName(site), 40 - n * 0.3);
  });
  for (const page of visits) {
    const u = webUrl(page.url);
    // the title of its home page names a site
    if (u) add(u, u.pathname === "/" && !u.search ? siteName(page) : "", Math.min(8, page.visitCount || 0));
  }
  // a site seen once or twice shouldn't get in the way of a search
  sources.hosts = new Map([...hosts].filter(([, s]) => s.points >= 4));
}

// "you" → youtube.com, from the sites often visited
function completeAddress(typed) {
  if (!/^[a-z0-9][a-z0-9.-]+$/i.test(typed)) return null;
  const start = typed.toLowerCase().replace(/^www\./, "");
  if (!start) return null;
  let best = null;
  for (const [name, site] of sources.hosts) if (name.startsWith(start) && (!best || site.points > best.points)) best = { name, ...site };
  return best && { text: typed + best.name.slice(start.length), name: best.name, url: best.url, title: best.title };
}

// How well a page fits the words typed: 0 when one of them is missing.
function fit(words, u, title) {
  const name = hostName(u);
  const address = bare(shortUrl(u));
  const text = bare(title);
  let points = 0;
  for (const w of words) {
    if (name.startsWith(w)) points += 60;
    else if (name.split(/[.-]/).some((part) => part.startsWith(w))) points += 45;
    else if (text.split(/[^\p{L}\p{N}]+/u).some((part) => part.startsWith(w))) points += 35;
    else if (w.length > 2 && (address.includes(w) || text.includes(w))) points += 8;
    else return 0;
  }
  return points / words.length;
}

async function findPages(typed) {
  const found = { pages: [], searches: [] };
  if (!sources.pages) return found;
  const words = bare(typed).split(/\s+/).filter(Boolean);
  const [visits, marks] = await Promise.all([
    ext.history.search({ text: typed, startTime: 0, maxResults: 100 }).catch(() => []),
    ext.bookmarks.search({ query: typed }).catch(() => []),
  ]);
  const seen = new Set();
  for (const v of visits) {
    const u = webUrl(v.url);
    if (!u) continue;
    const asked = searchedWords(u);
    if (asked === null) {
      const days = (Date.now() - (v.lastVisitTime || 0)) / 864e5;
      found.pages.push({ u, full: v.title || "", points: Math.min(30, 7 * Math.log2(1 + (v.visitCount || 0))) + (days < 3 ? 10 : days < 30 ? 5 : 0) });
    } else if (asked && !seen.has(bare(asked)) && words.every((w) => bare(asked).includes(w))) {
      seen.add(bare(asked));
      found.searches.push(asked);
    }
  }
  for (const m of marks.slice(0, 60)) {
    const u = m.url && webUrl(m.url);
    if (u) found.pages.push({ u, full: m.title || "", points: 16, marked: true });
  }
  return found;
}

// The pages that fit best, each one once, and no more than three from the same site.
function rankPages(typed, pages, max) {
  const words = bare(typed).split(/\s+/).filter(Boolean);
  const best = new Map();
  for (const p of pages) {
    const good = fit(words, p.u, `${p.title || ""} ${p.full}`);
    if (!good) continue;
    const key = shortUrl(p.u);
    const known = best.get(key);
    // the same page from two places: its points add up
    if (known) {
      known.points += p.points;
      known.marked ||= p.marked;
      known.full ||= p.full;
    } else best.set(key, { ...p, key, points: good + p.points - Math.min(12, key.length / 12) });
  }
  const perSite = new Map();
  return [...best.values()]
    .sort((a, b) => b.points - a.points)
    .filter((p) => {
      const n = (perSite.get(hostName(p.u)) || 0) + 1;
      perSite.set(hostName(p.u), n);
      return n <= 3;
    })
    .slice(0, max);
}

// Never sent: anything that looks like an address, an e-mail or a long pasted text.
const canSend = (text) => text.length > 1 && text.length <= 80 && !/[@\\]|:\/\//.test(text) && !looksLikeUrl(text);

const wordsCache = new Map();

async function askEngine(text) {
  const key = `${sources.suggester.name}:${text}`;
  if (wordsCache.has(key)) return wordsCache.get(key);
  const json = await getJSON(sources.suggester.url + encodeURIComponent(text));
  const list = Array.isArray(json) && Array.isArray(json[1]) ? json[1].filter((s) => typeof s === "string" && s).slice(0, 10) : [];
  if (wordsCache.size > 200) wordsCache.clear();
  wordsCache.set(key, list);
  return list;
}

/* ---------- opening ---------- */

function openAddress(url, newTab) {
  if (!newTab) window.location.href = url;
  else if (ext && ext.tabs && ext.tabs.create) ext.tabs.create({ url, active: false });
  else window.open(url, "_blank");
}

function searchFor(text, newTab) {
  const fallback = () => openAddress(`https://www.google.com/search?q=${encodeURIComponent(text)}`, newTab);
  // the user's default search engine, as set in Firefox
  if (ext && ext.search && ext.search.query) ext.search.query({ text, disposition: newTab ? "NEW_TAB" : "CURRENT_TAB" }).catch(fallback);
  else fallback();
}

function typedAddress(text) {
  const local = /^(localhost|127\.|\d{1,3}(\.\d{1,3}){3})/i.test(text);
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${local ? "http" : "https"}://${text}`;
}

/* ---------- the bar and its list ---------- */

const ROW_ICONS = {
  search: "M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13M15.5 15.5l5 5",
  past: "M12 4a8 8 0 1 1-7.4 5M4 4.5V9h4.5M12 8v4.5l3 1.8",
};

function rowIcon(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", ROW_ICONS[name]);
  svg.append(path);
  return svg;
}

const searchBar = { open: () => {} }; // filled in by setupComposer, for the "/" key

function setupComposer() {
  const form = $("composer");
  const input = $("query");
  const send = $("send");
  const box = $("suggest");
  const list = $("suggestList");
  const more = $("suggestMore");

  let typed = ""; // what the user wrote, without the completed end
  let completed = null; // the address the bar was completed with
  let rows = [];
  let active = -1; // the row picked with the arrows; 0 is what Enter does anyway
  let moved = false;
  let drawn = ""; // what the list shows
  let asked = 0; // number of the last change: late answers to older ones are dropped
  let timer = 0;
  let found = { pages: [], searches: [] };
  let words = [];

  function siteRow(p) {
    const home = p.u.pathname === "/" && !p.u.search;
    const title = p.title || (home ? siteName({ url: p.u.href, title: p.full }) : p.full) || shortUrl(p.u);
    return { kind: "site", url: p.u.href, title, note: shortUrl(p.u), fill: shortUrl(p.u), icon: sources.icons.get(hostName(p.u)), marked: p.marked };
  }

  function buildRows() {
    if (!typed) return sources.top.slice(0, 8).map(siteRow);
    const out = [];
    const searchRow = { kind: "search", text: typed, note: `Search with ${sources.engine || "Google"}`, fill: typed };
    if (completed) out.push({ kind: "site", url: completed.url, title: completed.title || completed.name, note: completed.name, fill: completed.text, icon: sources.icons.get(completed.name) }, searchRow);
    else if (looksLikeUrl(typed)) out.push({ kind: "site", url: typedAddress(typed), title: typed, note: "Open this address", fill: typed });
    else out.push(searchRow);

    const known = [...found.searches.slice(0, 2), ...words.filter((w) => !found.searches.slice(0, 2).some((s) => bare(s) === bare(w)))].filter((w) => bare(w) !== bare(typed));
    const first = out[0].kind === "site" && webUrl(out[0].url);
    const pages = rankPages(typed, [...sources.top, ...found.pages], 12).filter((p) => !first || p.key !== shortUrl(first));
    out.push(...pages.slice(0, known.length ? SITE_ROWS : 7).map(siteRow));
    known.slice(0, WORD_ROWS).forEach((text) => out.push({ kind: "search", text, fill: text, past: found.searches.includes(text) }));
    return out;
  }

  function drawRow(row, n) {
    const li = h("li", { role: "option", id: `suggest-${n}`, class: "suggest-row", title: row.kind === "site" ? row.url : null });
    if (row.kind === "site") {
      li.append(siteIcon(row.icon), h("span", { class: "suggest-text", text: row.title }), h("span", { class: "suggest-note", text: row.note === row.title ? "" : row.note }));
      if (row.marked) li.append(h("span", { class: "suggest-mark", title: "Bookmark", text: "★" }));
    } else {
      // what the suggestion adds to the text stands out
      const same = typed && bare(row.text).startsWith(bare(typed)) && row.text.length > typed.length ? typed.length : 0;
      li.append(rowIcon(row.past ? "past" : "search"), h("span", { class: "suggest-text" }, h("span", { class: same ? "suggest-typed" : null, text: row.text.slice(0, same || undefined) }), same ? row.text.slice(same) : ""));
      if (row.note) li.append(h("span", { class: "suggest-note", text: row.note }));
    }
    li.addEventListener("click", (ev) => run(row, ev.ctrlKey || ev.metaKey));
    li.addEventListener("auxclick", (ev) => {
      if (ev.button === 1) run(row, true);
    });
    return li;
  }

  function draw() {
    if (moved) return; // the arrows are on a row: the list stays put
    rows = buildRows();
    // the same rows stay in place, so that a click under way isn't lost
    const now = JSON.stringify([typed, rows]);
    if (now !== drawn) list.replaceChildren(...rows.map(drawRow));
    drawn = now;
    list.setAttribute("aria-label", typed ? "Suggestions" : "Your most visited sites");
    drawMore();
    active = typed && rows.length ? 0 : -1;
    paintActive();
    const show = rows.length > 0 || !more.hidden;
    box.hidden = !show;
    input.setAttribute("aria-expanded", String(show));
    if (show) box.style.maxHeight = `${Math.max(120, window.innerHeight - form.getBoundingClientRect().bottom - 24)}px`;
  }

  // The line that offers the other sources, until they are allowed or put off.
  function drawMore() {
    const asks = [];
    if (ext && ext.permissions && !isPrivate() && !readLocal(ASK_KEY, null)) {
      if (!sources.pages) asks.push(["History and bookmarks", PAGES_ACCESS]);
      if (!sources.words && sources.suggester) asks.push([`${sources.suggester.name} suggestions`, wordsAccess(sources.suggester)]);
    }
    more.hidden = !asks.length;
    if (!asks.length) return more.replaceChildren();
    more.replaceChildren(
      h("span", { text: "Also suggest from:" }),
      ...asks.map(([text, access]) => h("button", { type: "button", class: "suggest-allow", text, onclick: () => allow(access) })),
      h("button", {
        type: "button",
        class: "suggest-later",
        text: "Not now",
        onclick: () => {
          writeLocal(ASK_KEY, { later: true });
          draw();
        },
      }),
    );
  }

  // straight from the click: Firefox only asks the user after a user action
  function allow(access) {
    askPermissions(access).then(async () => {
      sources.at = 0;
      await refreshAccess(true);
      input.focus();
      update();
    });
  }

  function paintActive() {
    [...list.children].forEach((li, n) => {
      li.classList.toggle("active", n === active);
      li.setAttribute("aria-selected", String(n === active));
    });
    if (active >= 0 && !box.hidden) {
      input.setAttribute("aria-activedescendant", `suggest-${active}`);
      list.children[active].scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  function close() {
    clearTimeout(timer);
    asked++;
    moved = false;
    active = -1;
    box.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  async function update() {
    clearTimeout(timer);
    const mine = ++asked;
    moved = false;
    send.disabled = input.value.trim() === "";
    if (!settings.suggest) return close();
    // what still fits stays on screen until the new answers are in
    words = typed ? words.filter((w) => bare(w).startsWith(bare(typed))) : [];
    found = { pages: found.pages, searches: typed ? found.searches.filter((w) => bare(w).includes(bare(typed))) : [] };
    draw();
    await refreshAccess();
    await refreshSites();
    if (mine !== asked) return;
    draw();
    if (!typed) return;
    const text = typed;
    if (sources.words && canSend(text)) {
      timer = setTimeout(async () => {
        const answer = await askEngine(text).catch(() => []);
        if (mine !== asked) return;
        words = answer;
        draw();
      }, 130); // once the typing pauses
    } else words = [];
    const local = await findPages(text);
    if (mine !== asked) return;
    found = local;
    draw();
  }

  function run(row, newTab) {
    if (!newTab) close();
    if (row.kind === "site") openAddress(row.url, newTab);
    else searchFor(row.text, newTab);
  }

  function move(by) {
    if (box.hidden || !rows.length) return update();
    moved = true;
    active = active < 0 ? (by > 0 ? 0 : rows.length - 1) : (active + by + rows.length) % rows.length;
    input.value = rows[active].fill;
    send.disabled = false;
    paintActive();
  }

  input.addEventListener("input", (ev) => {
    typed = input.value.trim();
    completed = null;
    // complete only what is being written at the end, never what is being erased
    const writing = !ev.isComposing && (ev.inputType || "").startsWith("insert") && input.selectionStart === input.value.length && input.value === typed;
    if (settings.suggest && writing) {
      completed = completeAddress(typed);
      if (completed && completed.text !== typed) {
        input.value = completed.text;
        input.setSelectionRange(typed.length, completed.text.length);
      }
    }
    update();
  });
  input.addEventListener("click", () => {
    if (box.hidden) update();
  });
  input.addEventListener("blur", close);
  // a click in the list must not take the focus away from the bar
  box.addEventListener("pointerdown", (ev) => ev.preventDefault());
  box.addEventListener("mousedown", (ev) => ev.preventDefault());

  input.addEventListener("keydown", (ev) => {
    if (ev.isComposing) return;
    if (ev.key === "ArrowDown") move(1);
    else if (ev.key === "ArrowUp" && !box.hidden) move(-1);
    else if (ev.key === "Escape" && !box.hidden) {
      if (moved || completed) input.value = typed;
      completed = null;
      send.disabled = input.value.trim() === "";
      close();
      ev.stopPropagation(); // Escape would also close the menu or the Tweaks
    } else return;
    ev.preventDefault();
  });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    if (moved && rows[active]) return run(rows[active]);
    const target = completed && completed.text === text ? completed.url : looksLikeUrl(text) ? typedAddress(text) : "";
    close();
    if (target) openAddress(target);
    else searchFor(text);
  });

  searchBar.open = () => {
    input.focus();
    if (box.hidden) update();
  };

  // ready before the first key: the completion can't wait for an answer
  refreshAccess().then(refreshSites);
}

/* ---------- the two switches in the Tweaks ---------- */

const suggestAccess = {
  pages: { on: () => sources.pages, access: () => PAGES_ACCESS },
  words: { on: () => sources.words, access: () => sources.suggester && wordsAccess(sources.suggester) },
};

// What to take back when the engine's suggestions are turned off: the address of every
// engine, so that changing the default one doesn't bring them back. The consent to send
// search terms is shared with the stocks: it stays as long as they can reach their site.
async function wordsToDrop() {
  const stocks = await hasPermissions({ origins: STOCK_ACCESS.origins });
  const drop = { origins: SUGGESTERS.map((S) => S.origin) };
  return stocks ? drop : { ...drop, data_collection: ["searchTerms"] };
}

async function switchAccess(kind) {
  const source = suggestAccess[kind];
  const access = source.access();
  if (!access) return;
  if (source.on()) {
    await ext.permissions.remove(kind === "words" ? await wordsToDrop() : access).catch(() => false);
    writeLocal(ASK_KEY, { later: true }); // turned off on purpose: the list won't offer it again
  } else await askPermissions(access);
  sources.at = 0;
  await refreshAccess(true);
  await refreshSites();
}
