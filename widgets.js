"use strict";

/* =========================================================================
   Widgets: small cards around the search bar, turned on in the menu

   This file loads before newtab.js. Its functions use newtab.js helpers
   ($, ext, settings, saveSettings, iconCanvas, clamp…) only once the page
   has booted, so the load order doesn't matter to them.
   ========================================================================= */

// What each widget needs before its first request: the sites, and the user's consent to
// send them something. Stocks send the words typed in their search, and the ticker picked
// from its results: search terms, for lack of a closer category in Firefox. The suggestions
// of the search bar use the same consent (see search.js), but not the same site.
const STOCK_ACCESS = { origins: ["https://query1.finance.yahoo.com/*"], data_collection: ["searchTerms"] };
const WEATHER_ACCESS = { origins: ["https://api.open-meteo.com/*", "https://geocoding-api.open-meteo.com/*"], data_collection: ["locationInfo"] };
const NOTES_KEY = "asciiNewtab.notes"; // storage.local, so notes survive clearing history
const WIDGET_CACHE_KEY = "asciiNewtab.widgetCache"; // last quotes and forecast, so a new tab shows them at once
const WIDGET_PREFS_KEY = "asciiNewtab.widgetPrefs"; // chart range of each stock

const UP = [74, 222, 128];
const DOWN = [248, 113, 113];

/* ---------- tiny helpers ---------- */

// build an element; children are nodes or strings (always set as text)
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function readLocal(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v && typeof v === "object" ? v : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* a full or blocked storage only costs the cache */
  }
}

// `isValid` checks the data: the cache may come from an older version of the
// extension, with other fields in it
function cacheGet(key, isValid) {
  const c = readLocal(WIDGET_CACHE_KEY, {})[key];
  return c && typeof c.at === "number" && c.data && isValid(c.data) ? c : null;
}

function cachePut(key, data) {
  const all = readLocal(WIDGET_CACHE_KEY, {});
  all[key] = { at: Date.now(), data };
  writeLocal(WIDGET_CACHE_KEY, all);
}

async function getJSON(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(url, { credentials: "omit", cache: "no-store", signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// has the user allowed all of this?
async function hasPermissions(request) {
  if (!ext || !ext.permissions) return true; // page opened outside the extension: just try
  try {
    return await ext.permissions.contains(request);
  } catch {
    return false;
  }
}

// Must run straight from a click or a submit, before any await: Firefox only
// shows the permission prompt for a user action. A request that fails is a no.
function askPermissions(request) {
  if (!ext || !ext.permissions) return Promise.resolve(true); // page opened outside the extension
  try {
    return ext.permissions.request(request).catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

function openGrantPage() {
  const url = ext.runtime.getURL("grant.html");
  if (ext.tabs && ext.tabs.create) ext.tabs.create({ url });
  else window.open(url, "_blank");
}

// once access is given, here or in another tab, reload the widgets
if (globalThis.browser && browser.permissions && browser.permissions.onAdded) {
  browser.permissions.onAdded.addListener(() => {
    for (const m of mountedWidgets.values()) if (m.wake) m.wake();
  });
}

// "12 Mar"
const dateText = (sec) => new Date(sec * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });

// "3:45 PM" today, "Mon 3:45 PM" in the last days, the date before that
function timeText(sec) {
  const d = new Date(sec * 1000);
  const now = new Date();
  const clock = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: !settings.clock24 });
  if (d.toDateString() === now.toDateString()) return clock;
  if (now - d > 7 * 86400e3 || d.getDay() === now.getDay()) return dateText(sec);
  return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${clock}`;
}

/* ---------- pixel icons ---------- */

// fill a canvas cell by cell from a sampler: (x, y in 0..1, i, j) → colour or null
function paintPixels(canvas, px, cells, sample) {
  const g = canvas.getContext("2d");
  g.clearRect(0, 0, canvas.width, canvas.height);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const c = sample((i + 0.5) / cells, (j + 0.5) / cells, i, j);
      if (!c) continue;
      g.fillStyle = rgba(c, c[3] ?? 1);
      g.fillRect(i * px, j * px, px, px);
    }
  }
}

function pixelCanvas(cssSize, cells, className) {
  const dpr = window.devicePixelRatio || 1;
  const px = Math.max(1, Math.round((cssSize * dpr) / cells));
  const canvas = h("canvas", { class: className, "aria-hidden": "true" });
  canvas.width = canvas.height = cells * px;
  canvas.style.width = canvas.style.height = `${(cells * px) / dpr}px`;
  return { canvas, px };
}

// a little stock chart: a rising line over a soft area, on an axis
const chartIcon = (col) => (x, y) => {
  const pts = [
    [0.08, 0.7],
    [0.34, 0.48],
    [0.55, 0.62],
    [0.92, 0.16],
  ];
  if (y > 0.84) return y < 0.95 && x > 0.04 && x < 0.96 ? [120, 128, 145] : null;
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, y0] = pts[k];
    const [x1, y1] = pts[k + 1];
    if (x < x0 || x > x1) continue;
    const slope = (y1 - y0) / (x1 - x0);
    const ly = y0 + slope * (x - x0);
    if (Math.abs(y - ly) < 0.075 * Math.hypot(1, slope)) return col;
    return y > ly ? [...col, 0.25] : null;
  }
  return null;
};

const calendarIcon = (x, y, i, j) => {
  if (x < 0.1 || x > 0.9 || y < 0.16 || y > 0.9) return null;
  if (y < 0.36) return (x < 0.16 || x > 0.84) && y < 0.2 ? null : [236, 92, 92];
  return (i + j) % 2 === 0 && y > 0.44 && x > 0.18 && x < 0.82 && y < 0.84 ? [150, 158, 176] : [232, 236, 243];
};

const notesIcon = (x, y) => {
  if (x < 0.14 || x > 0.86 || y < 0.12 || y > 0.88) return null;
  if (x + y > 1.5) return x + y > 1.62 ? null : [196, 160, 40]; // the folded corner
  if ((y > 0.3 && y < 0.38) || (y > 0.5 && y < 0.58 && x < 0.74) || (y > 0.7 && y < 0.78 && x < 0.6)) return [150, 120, 30];
  return [250, 214, 90];
};

/* ---------- weather icons ---------- */

const SUN = [255, 204, 77];
const SUN_RAY = [255, 166, 64];
const CLOUD = [214, 222, 236];
const CLOUD_SHADE = [158, 168, 186];
const STORM_CLOUD = [126, 134, 152];
const STORM_SHADE = [94, 100, 116];
const RAIN = [96, 165, 250];
const SNOWFLAKE = [240, 246, 255];
const BOLT = [253, 224, 71];
const MOON = [226, 232, 240];
const MIST = [170, 178, 194];

function sunAt(x, y, cx, cy, r) {
  const dx = x - cx;
  const dy = y - cy;
  const d = Math.hypot(dx, dy);
  if (d < r) return SUN;
  if (d > r * 1.4 && d < r * 2) {
    const a = Math.atan2(dy, dx) / (Math.PI / 4);
    if (Math.abs(a - Math.round(a)) < 0.2) return SUN_RAY;
  }
  return null;
}

function moonAt(x, y, cx, cy, r) {
  if (Math.hypot(x - cx, y - cy) > r) return null;
  return Math.hypot(x - cx - r * 0.5, y - cy + r * 0.35) > r * 0.78 ? MOON : null;
}

// three puffs on a flat base; (ox, oy) is the top left, s the size
function cloudAt(x, y, ox, oy, s, col = CLOUD, shade = CLOUD_SHADE) {
  const u = (x - ox) / s;
  const v = (y - oy) / s;
  const inside =
    Math.hypot(u - 0.3, v - 0.6) < 0.2 ||
    Math.hypot(u - 0.54, v - 0.47) < 0.26 ||
    Math.hypot(u - 0.77, v - 0.62) < 0.17 ||
    (u > 0.3 && u < 0.78 && v > 0.6 && v < 0.79);
  if (!inside) return null;
  return v > 0.69 ? shade : col;
}

function segmentNear(x, y, x0, y0, x1, y1, w) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const t = clamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) < w;
}

function weatherShape(kind, x, y) {
  const high = (col, shade) => cloudAt(x, y, 0.04, -0.12, 0.92, col, shade); // leaves room below for rain
  switch (kind) {
    case "clear":
      return sunAt(x, y, 0.5, 0.5, 0.22);
    case "night":
      return moonAt(x, y, 0.5, 0.5, 0.3);
    case "partly":
      return cloudAt(x, y, 0.16, 0.22, 0.84) || sunAt(x, y, 0.38, 0.36, 0.16);
    case "partly-night":
      return cloudAt(x, y, 0.16, 0.22, 0.84) || moonAt(x, y, 0.38, 0.34, 0.22);
    case "cloud":
      return cloudAt(x, y, 0.04, 0.04, 0.92);
    case "fog":
      if (y > 0.28 && y < 0.36 && x > 0.18 && x < 0.86) return MIST;
      if (y > 0.46 && y < 0.54 && x > 0.1 && x < 0.76) return MIST;
      if (y > 0.64 && y < 0.72 && x > 0.24 && x < 0.9) return MIST;
      return null;
    case "drizzle":
      return high() || ([0.3, 0.52, 0.74].some((k, n) => Math.hypot(x - k + (n % 2) * 0.04, y - (n % 2 ? 0.9 : 0.8)) < 0.05) ? RAIN : null);
    case "rain":
      return high() || ([0.32, 0.52, 0.72].some((k) => segmentNear(x, y, k + 0.05, 0.7, k - 0.05, 0.92, 0.045)) ? RAIN : null);
    case "snow":
      return (
        high() ||
        ([
          [0.3, 0.8],
          [0.52, 0.9],
          [0.72, 0.8],
        ].some(([cx, cy]) => (Math.abs(x - cx) < 0.025 && Math.abs(y - cy) < 0.08) || (Math.abs(y - cy) < 0.025 && Math.abs(x - cx) < 0.08))
          ? SNOWFLAKE
          : null)
      );
    case "storm": {
      const c = high(STORM_CLOUD, STORM_SHADE);
      if (c) return c;
      const bolt = segmentNear(x, y, 0.56, 0.62, 0.44, 0.8, 0.05) || segmentNear(x, y, 0.44, 0.8, 0.58, 0.8, 0.04) || segmentNear(x, y, 0.58, 0.8, 0.46, 0.97, 0.045);
      return bolt ? BOLT : null;
    }
  }
  return null;
}

// WMO weather codes, as used by Open-Meteo
function weatherKind(code, day = true) {
  if (code <= 1) return day ? "clear" : "night";
  if (code === 2) return day ? "partly" : "partly-night";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloud";
}

const WEATHER_TEXT = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light showers",
  81: "Showers",
  82: "Heavy showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm, hail",
  99: "Thunderstorm, hail",
};

function weatherIcon(code, day, cssSize, cells) {
  const kind = weatherKind(code, day);
  const { canvas, px } = pixelCanvas(cssSize, cells, "w-wicon");
  paintPixels(canvas, px, cells, (x, y) => weatherShape(kind, x, y));
  canvas.dataset.kind = kind;
  return canvas;
}

/* ---------- stock quote ---------- */

const STOCK_RANGES = [
  { id: "1d", label: "1D", query: "range=1d&interval=5m", span: "today" },
  { id: "5d", label: "1W", query: "range=5d&interval=30m", span: "1 week" },
  { id: "1mo", label: "1M", query: "range=1mo&interval=1d", span: "1 month", daily: true },
  { id: "1y", label: "1Y", query: "range=1y&interval=1d", span: "1 year", daily: true },
];

const MINOR_CURRENCIES = { GBp: "GBP", GBX: "GBP", ZAc: "ZAR", ILA: "ILS" };

function parseQuote(json, range) {
  const r = json && json.chart && json.chart.result && json.chart.result[0];
  const m = r && r.meta;
  // London, Johannesburg and Tel Aviv quote in hundredths of the currency
  const minor = m && MINOR_CURRENCIES[m.currency];
  const unit = minor ? 100 : 1;
  if (!m || typeof m.regularMarketPrice !== "number") throw new Error("no quote in the answer");
  const ts = r.timestamp || [];
  const closes = (r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || [];
  const points = [];
  for (let i = 0; i < ts.length; i++) if (typeof closes[i] === "number" && Number.isFinite(closes[i])) points.push([ts[i], closes[i] / unit]);
  // the latest trade can be newer than the last 5 minute bar
  if (range === "1d" && m.regularMarketTime && points.length && m.regularMarketTime > points[points.length - 1][0]) points.push([m.regularMarketTime, m.regularMarketPrice / unit]);
  const period = (m.currentTradingPeriod && m.currentTradingPeriod.regular) || {};
  const prev = typeof m.chartPreviousClose === "number" ? m.chartPreviousClose : typeof m.previousClose === "number" ? m.previousClose : null;
  const price = m.regularMarketPrice / unit;
  // an index is a number of points, not an amount
  const currency = m.instrumentType === "INDEX" ? "" : minor || (/^[A-Z]{3}$/.test(m.currency) ? m.currency : "");
  return {
    symbol: String(m.symbol || ""),
    name: String(m.longName || m.shortName || m.symbol || ""),
    currency,
    digits: priceDigits(price, currency, minor ? 4 : m.priceHint),
    price,
    prev: prev === null ? null : prev / unit,
    time: m.regularMarketTime || 0,
    start: period.start || 0,
    end: period.end || 0,
    range,
    points,
  };
}

// Digits after the decimal point: small prices are quoted to the tenth of a cent on
// Euronext, exchange rates to 4 digits, and some cryptos are worth far less than a cent.
function priceDigits(price, currency, hint) {
  if (price > 0 && price < 0.01) return Math.min(12, Math.ceil(-Math.log10(price)) + 2);
  return Math.max(currency === "EUR" && price < 100 ? 3 : 2, Number.isInteger(hint) ? Math.min(hint, 6) : 0);
}

const isQuote = (q) => typeof q.price === "number" && Array.isArray(q.points) && q.points.every(Array.isArray);

const marketOpen = (q) => q.start > 0 && Date.now() / 1000 >= q.start && Date.now() / 1000 < q.end;

// The chart is drawn in cells, like the animals: a line with a soft area
// under it, and the previous close as a dotted line.
function drawChart(canvas, q, col, hoverCol) {
  const dpr = window.devicePixelRatio || 1;
  const cssW = (canvas.parentElement && canvas.parentElement.clientWidth) || 210; // not laid out yet
  const cp = Math.max(2, Math.round(2 * dpr)); // one cell = 2 CSS pixels
  const cols = Math.max(20, Math.floor((cssW * dpr) / cp));
  const rows = Math.floor((50 * dpr) / cp);
  canvas.width = cols * cp;
  canvas.height = rows * cp;
  canvas.style.width = `${(cols * cp) / dpr}px`;
  canvas.style.height = `${(rows * cp) / dpr}px`;
  const g = canvas.getContext("2d");
  g.clearRect(0, 0, canvas.width, canvas.height);
  const pts = q.points;
  if (pts.length < 2) return null;

  // a day chart spans the whole session, so it fills up as the day goes on
  let t0 = pts[0][0];
  let t1 = pts[pts.length - 1][0];
  if (q.range === "1d" && q.start && q.end && t0 >= q.start - 60 && t1 <= q.end + 60) {
    t0 = q.start;
    t1 = q.end;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const [, v] of pts) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (q.prev) {
    lo = Math.min(lo, q.prev);
    hi = Math.max(hi, q.prev);
  }
  const pad = (hi - lo) * 0.14 || hi * 0.002 || 1;
  lo -= pad;
  hi += pad;
  const yOf = (v) => clamp(Math.round((1 - (v - lo) / (hi - lo)) * (rows - 1)), 0, rows - 1);
  const xOf = (t) => ((t - t0) / (t1 - t0 || 1)) * (cols - 1);

  // the value under each column, up to the last point
  const last = Math.min(cols - 1, Math.round(xOf(pts[pts.length - 1][0])));
  const first = Math.max(0, Math.round(xOf(pts[0][0])));
  const vals = [];
  let k = 0;
  for (let i = first; i <= last; i++) {
    const t = t0 + (i / (cols - 1)) * (t1 - t0);
    while (k < pts.length - 2 && pts[k + 1][0] < t) k++;
    const [ta, va] = pts[k];
    const [tb, vb] = pts[Math.min(k + 1, pts.length - 1)];
    const f = tb > ta ? clamp((t - ta) / (tb - ta), 0, 1) : 0;
    vals.push([i, va + (vb - va) * f, ta + (tb - ta) * f]);
  }

  if (q.prev) {
    const yb = yOf(q.prev);
    g.fillStyle = "rgba(226, 232, 245, 0.26)";
    for (let i = 0; i < cols; i += 3) g.fillRect(i * cp, yb * cp, cp, cp);
  }
  let prevY = null;
  for (const [i, v] of vals) {
    const y = yOf(v);
    g.fillStyle = rgba(col, 0.13);
    g.fillRect(i * cp, (y + 1) * cp, cp, (rows - y - 1) * cp);
    const a = prevY === null ? y : Math.min(y, prevY);
    const b = prevY === null ? y : Math.max(y, prevY);
    g.fillStyle = rgba(col, 1);
    g.fillRect(i * cp, a * cp, cp, (b - a + 1) * cp);
    prevY = y;
  }
  // the latest price: a brighter 2×2 dot
  const [li, lv] = vals[vals.length - 1];
  g.fillStyle = "rgba(255, 255, 255, 0.9)";
  g.fillRect(Math.max(0, li - 1) * cp, Math.max(0, yOf(lv) - 1) * cp, cp * 2, cp * 2);
  if (hoverCol !== undefined && hoverCol !== null) {
    const hv = vals.find(([i]) => i === hoverCol) || null;
    if (hv) {
      g.fillStyle = "rgba(226, 232, 245, 0.35)";
      g.fillRect(hv[0] * cp, 0, cp, rows * cp);
      g.fillStyle = "#fff";
      g.fillRect(hv[0] * cp, yOf(hv[1]) * cp, cp, cp);
    }
  }
  return { vals, cols, cp };
}

function mountStock(W) {
  const prefs = readLocal(WIDGET_PREFS_KEY, {});
  let range = STOCK_RANGES.some((r) => r.id === (prefs[W.id] && prefs[W.id].range)) ? prefs[W.id].range : "1d";
  let q = null;
  let timer = 0;
  let loading = ""; // the range being fetched
  let chart = null;

  const status = h("span", { class: "w-status" });
  const name = h("div", { class: "w-sub" });
  const price = h("span", { class: "w-big" });
  const change = h("span", { class: "w-change" });
  const priceRow = h("div", { class: "w-price-row" }, price, change);
  const canvas = h("canvas", { class: "w-chart", "aria-hidden": "true" });
  const updated = h("span", { class: "w-faint w-updated" });
  const note = h("p", { class: "w-note", hidden: true });
  const rangeButtons = STOCK_RANGES.map((r) =>
    h("button", { type: "button", class: "w-btn", "aria-pressed": String(r.id === range), text: r.label, title: `Chart: ${r.span}`, onclick: () => setRange(r.id) }),
  );
  const el = h(
    "article",
    { class: "widget widget-stock", "data-widget": W.id, "aria-label": `${W.label} stock price` },
    h("header", { class: "w-head" }, h("span", { class: "w-title", text: W.label }), status),
    name,
    priceRow,
    h("div", { class: "w-chart-box" }, canvas),
    h("footer", { class: "w-foot" }, h("div", { class: "w-ranges", role: "group", "aria-label": "Chart range" }, rangeButtons), updated),
    note,
  );
  name.textContent = W.title;
  el.title = "Quotes from Yahoo Finance; prices may be delayed by about 15 minutes";

  const cacheKey = () => `quote:${W.symbol}:${range}`;

  function money(v, options) {
    const digits = q.digits ?? priceDigits(q.price, q.currency); // no digits in the cache of older versions
    const style = q.currency ? { style: "currency", currency: q.currency } : {};
    return new Intl.NumberFormat(undefined, { ...style, minimumFractionDigits: digits, maximumFractionDigits: digits, ...options }).format(v);
  }

  function render() {
    const waiting = !!q && q.range !== range; // still showing the previous range, greyed out
    el.classList.toggle("waiting", waiting);
    if (!q) {
      price.textContent = "—";
      change.textContent = "";
      updated.textContent = loading ? "Loading…" : "";
      return;
    }
    name.textContent = (q.name || W.title).replace(/\s+UCITS ETF.*$/i, ""); // the fund's name fits on one line
    price.textContent = money(q.price);
    const diff = q.prev ? q.price - q.prev : 0;
    const up = diff >= 0;
    const r = STOCK_RANGES.find((x) => x.id === q.range) || STOCK_RANGES[0];
    const span = q.range === "1d" && q.time && new Date(q.time * 1000).toDateString() !== new Date().toDateString() ? "last session" : r.span;
    change.textContent = "";
    if (q.prev) {
      const pct = new Intl.NumberFormat(undefined, { style: "percent", signDisplay: "always", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(diff / q.prev);
      change.append(`${up ? "▲" : "▼"} ${pct}`, h("span", { class: "w-faint", text: ` ${span}` }));
      change.title = `${money(diff, { signDisplay: "always" })} (${span})`;
    }
    change.classList.toggle("up", up);
    change.classList.toggle("down", !up);
    // a long price stays on one line: without the period first, then in smaller type
    for (const fit of ["", " tight", " tight small"]) {
      priceRow.className = `w-price-row${fit}`;
      if (priceRow.scrollWidth <= priceRow.clientWidth) break;
    }
    const open = marketOpen(q);
    status.textContent = open ? "Open" : "Closed";
    status.classList.toggle("open", open);
    updated.textContent = waiting ? "Loading…" : q.time ? timeText(q.time) : "";
    chart = drawChart(canvas, q, up ? UP : DOWN);
  }

  function showNote(text, action) {
    note.textContent = "";
    note.hidden = !text;
    if (!text) return;
    note.append(text);
    if (action) note.append(" ", h("button", { type: "button", class: "w-link", text: action.label, onclick: action.run }));
  }

  function schedule() {
    clearTimeout(timer);
    if (document.hidden) return;
    timer = setTimeout(() => refresh(false), q && marketOpen(q) ? 60e3 : 10 * 60e3);
  }

  // nothing new for the range just picked: show its last chart, or only the price
  function settle(cached) {
    if (!q || q.range === range) return;
    q = cached ? { ...cached.data, range, at: cached.at } : { ...q, range, at: 0, prev: null, points: [] };
  }

  async function refresh(force) {
    clearTimeout(timer);
    const cached = cacheGet(cacheKey(), isQuote);
    const fresh = cached && Date.now() - cached.at < (marketOpen(cached.data) ? 55e3 : 9 * 60e3);
    // after a click on another range, an outdated chart would be replaced right
    // away by the new one: better to change once
    if (cached && (!q || (q.range === range ? cached.at > (q.at || 0) : fresh))) {
      q = { ...cached.data, range, at: cached.at };
      render();
    }
    const want = range;
    if ((fresh && !force) || loading === want) return schedule();
    const allowed = await hasPermissions(STOCK_ACCESS);
    if (want !== range) return; // another range was picked meanwhile, with its own refresh
    if (!allowed) {
      settle(cached);
      showNote("The price needs your OK to send the ticker to Yahoo Finance.", { label: "Allow", run: () => askPermissions(STOCK_ACCESS) }); // a yes wakes the widgets (see onAdded)
      return render();
    }
    loading = want;
    if (!q) render();
    try {
      const sel = STOCK_RANGES.find((r) => r.id === want);
      const data = parseQuote(await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(W.symbol)}?${sel.query}&includePrePost=false`), want);
      cachePut(`quote:${W.symbol}:${want}`, data);
      if (want !== range) return;
      q = { ...data, at: Date.now() };
      showNote("");
    } catch {
      if (want !== range) return;
      settle(cached);
      showNote(q ? "Offline: showing the last price." : "Couldn't load the price.", { label: "Retry", run: () => refresh(true) });
    } finally {
      if (loading === want) loading = "";
    }
    render();
    schedule();
  }

  function setRange(id) {
    if (id === range) return;
    range = id;
    const all = readLocal(WIDGET_PREFS_KEY, {});
    all[W.id] = { ...all[W.id], range };
    writeLocal(WIDGET_PREFS_KEY, all);
    rangeButtons.forEach((b, n) => b.setAttribute("aria-pressed", String(STOCK_RANGES[n].id === range)));
    refresh(false);
    render();
  }

  // hovering the chart shows the price at that time, or on that day when there is one price a day
  canvas.addEventListener("pointermove", (ev) => {
    if (!q || !chart || q.range !== range) return;
    const r = canvas.getBoundingClientRect();
    const i = Math.floor(((ev.clientX - r.left) / r.width) * chart.cols);
    const hv = chart.vals.find(([c]) => c === i);
    if (!hv) return;
    drawChart(canvas, q, q.prev && q.price < q.prev ? DOWN : UP, i);
    const { daily } = STOCK_RANGES.find((x) => x.id === q.range) || STOCK_RANGES[0];
    updated.textContent = `${(daily ? dateText : timeText)(hv[2])} · ${money(hv[1])}`;
  });
  canvas.addEventListener("pointerleave", render);

  render();
  refresh(false);
  return {
    el,
    wake: () => refresh(false),
    sleep: () => clearTimeout(timer),
    redraw: render,
    destroy: () => clearTimeout(timer),
  };
}

/* ---------- the stocks to choose from ---------- */

const DEFAULT_STOCKS = [
  { symbol: "DCAM.PA", name: "Amundi PEA Monde (MSCI World)" },
  { symbol: "WPEA.PA", name: "iShares MSCI World Swap PEA" },
];
const MAX_STOCKS = 20; // the settings have to fit in Firefox Sync
const STOCK_IDS = { "DCAM.PA": "dcam", "WPEA.PA": "wpea" }; // ids already in the settings of older versions
const STOCK_COLORS = [UP, [96, 190, 250], [251, 146, 60], [192, 132, 252], [250, 204, 21], [244, 114, 182]];

const isSymbol = (v) => typeof v === "string" && /^[\w.^=&-]{1,24}$/.test(v);

// a list that was never saved gives the default one; an emptied list stays empty
function cleanStocks(raw) {
  if (!Array.isArray(raw)) return structuredClone(DEFAULT_STOCKS);
  const stocks = new Map();
  for (const s of raw) {
    if (!s || !isSymbol(s.symbol) || stocks.has(s.symbol) || stocks.size >= MAX_STOCKS) continue;
    stocks.set(s.symbol, { symbol: s.symbol, name: typeof s.name === "string" && s.name ? s.name.slice(0, 80) : s.symbol });
  }
  return [...stocks.values()];
}

const stockId = (symbol) => STOCK_IDS[symbol] || `stock:${symbol}`;

// add a stock to the menu, and show it
function addStock(stock) {
  settings.stocks = cleanStocks([...settings.stocks, stock]);
  setShownWidgets([...settings.widgets, stockId(stock.symbol)]);
}

function removeStock(id) {
  const gone = settings.stocks.find((s) => stockId(s.symbol) === id);
  if (!gone) return;
  settings.stocks = settings.stocks.filter((s) => s !== gone);
  setShownWidgets(settings.widgets);
  const cache = readLocal(WIDGET_CACHE_KEY, {});
  for (const r of STOCK_RANGES) delete cache[`quote:${gone.symbol}:${r.id}`];
  writeLocal(WIDGET_CACHE_KEY, cache);
}

async function searchStocks(query) {
  const json = await getJSON(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0`);
  const quotes = (json && Array.isArray(json.quotes) && json.quotes) || [];
  return quotes
    .filter((r) => r && isSymbol(r.symbol) && r.isYahooFinance !== false)
    .map((r) => ({ symbol: r.symbol, name: String(r.longname || r.shortname || r.symbol), about: [r.symbol, r.exchDisp, r.typeDisp].filter(Boolean).join(" · ") }));
}

// The search field over the Widgets column. Its results take the place of the list
// of widgets until one is picked or the field is emptied.
function setupStockSearch(onChange) {
  const input = $("stockSearch");
  const results = $("stockResults");
  const note = $("stockNote");
  let hits = [];
  let active = 0;
  let timer = 0;
  let asked = 0; // number of the last search: the answers to older ones are dropped

  function show(found, text = "", action) {
    hits = found;
    results.replaceChildren(
      ...hits.map((s, n) =>
        h(
          "li",
          { role: "option", id: `stock-hit-${n}`, class: "stock-hit", title: s.name, onpointermove: () => setActive(n), onclick: () => choose(n) },
          h("span", { text: s.name }),
          h("span", { class: "w-faint", text: s.about }),
        ),
      ),
    );
    results.hidden = !hits.length;
    input.setAttribute("aria-expanded", String(!!hits.length));
    $("widgetList").hidden = !!hits.length;
    note.textContent = text;
    note.hidden = !text;
    if (action) note.append(" ", h("button", { type: "button", class: "w-link", text: action.label, onclick: action.run }));
    if (hits.length) setActive(0);
    else input.removeAttribute("aria-activedescendant");
  }

  function setActive(n) {
    active = (n + hits.length) % hits.length;
    [...results.children].forEach((li, i) => {
      li.classList.toggle("active", i === active);
      li.setAttribute("aria-selected", String(i === active));
    });
    input.setAttribute("aria-activedescendant", `stock-hit-${active}`);
    results.children[active].scrollIntoView({ block: "nearest" });
  }

  function clear() {
    clearTimeout(timer);
    asked++;
    input.value = "";
    show([]);
  }

  function choose(n) {
    const { symbol, name } = hits[n];
    if (settings.stocks.length >= MAX_STOCKS && !settings.stocks.some((s) => s.symbol === symbol)) {
      return show([], `The list is full (${MAX_STOCKS} stocks): remove one first.`);
    }
    addStock({ symbol, name });
    clear();
    onChange();
  }

  async function search() {
    clearTimeout(timer);
    const mine = ++asked;
    const query = input.value.trim();
    if (!query) return show([]);
    const allowed = await hasPermissions(STOCK_ACCESS);
    if (mine !== asked) return;
    if (!allowed) return show([], "The search needs your OK to send what you type to Yahoo Finance.", { label: "Allow", run: () => askPermissions(STOCK_ACCESS).then((ok) => ok && search()) });
    try {
      const found = await searchStocks(query);
      if (mine === asked) show(found, found.length ? "" : `Nothing found for “${query}”.`);
    } catch {
      if (mine === asked) show([], "Couldn't reach Yahoo Finance.", { label: "Retry", run: search });
    }
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    asked++;
    if (!input.value.trim()) return show([]);
    timer = setTimeout(search, 300); // once the typing pauses
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.isComposing) return;
    if (ev.key === "Escape" && input.value) clear();
    else if (ev.key === "Enter") hits.length ? choose(active) : search();
    else if (hits.length && (ev.key === "ArrowDown" || ev.key === "ArrowUp")) setActive(active + (ev.key === "ArrowDown" ? 1 : -1));
    else return;
    ev.preventDefault();
    ev.stopPropagation(); // Escape would close the menu
  });
}

/* ---------- weather ---------- */

function cleanPlace(p) {
  if (!p || typeof p !== "object") return null;
  const lat = Number(p.lat);
  const lon = Number(p.lon);
  if (typeof p.name !== "string" || !p.name || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { name: p.name.slice(0, 80), country: typeof p.country === "string" ? p.country.slice(0, 60) : "", lat, lon };
}

function parseWeather(j) {
  const c = j && j.current;
  const d = j && j.daily;
  if (!c || !d || typeof c.temperature_2m !== "number" || !Array.isArray(d.time)) throw new Error("no forecast in the answer");
  return {
    temp: c.temperature_2m,
    feels: c.apparent_temperature,
    code: c.weather_code,
    wind: c.wind_speed_10m,
    day: c.is_day !== 0,
    days: d.time.slice(0, 4).map((t, i) => ({ date: String(t), code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i] })),
  };
}

const isForecast = (d) => typeof d.temp === "number" && Array.isArray(d.days) && d.days.every((x) => x && typeof x.date === "string");

const deg = (v) => (typeof v === "number" && Number.isFinite(v) ? `${Math.round(v)}°` : "–");

function mountWeather(W) {
  let timer = 0;
  let data = null;
  let dataAt = 0; // when it was fetched
  let placeKey = "";
  let editing = false;

  const place = h("button", { type: "button", class: "w-btn w-place", title: "Change the city" });
  const body = h("div", { class: "w-weather" });
  const input = h("input", { class: "w-input", type: "text", maxlength: "60", placeholder: "City, e.g. Lyon", "aria-label": "City", spellcheck: "false" });
  const form = h(
    "form",
    { class: "w-city", autocomplete: "off" },
    input,
    h("button", { type: "submit", class: "w-btn w-btn-solid", text: "Set" }),
  );
  const note = h("p", { class: "w-note", hidden: true });
  const el = h("article", { class: "widget widget-weather", "data-widget": W.id, "aria-label": "Weather" }, h("header", { class: "w-head" }, h("span", { class: "w-title", text: "Weather" }), place), body, form, note);
  el.title = "Forecast from Open-Meteo";

  place.addEventListener("click", () => {
    editing = !editing;
    render();
    if (editing) input.focus();
  });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const query = input.value.trim();
    if (!query) return;
    // the city goes to Open-Meteo, so Firefox asks before any location leaves the browser
    const consent = askPermissions(WEATHER_ACCESS);
    consent.then(async (ok) => {
      if (!ok) return showNote("The forecast needs your OK to send the city to Open-Meteo.");
      showNote("Looking up…");
      try {
        const lang = (navigator.language || "en").slice(0, 2);
        const res = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=${encodeURIComponent(lang)}&format=json`);
        const hit = res && res.results && res.results[0];
        const p = hit && cleanPlace({ name: hit.name, country: hit.country, lat: hit.latitude, lon: hit.longitude });
        if (!p) return showNote(`No city called “${query}”.`);
        settings.weatherPlace = p;
        saveSettings();
        editing = false;
        input.value = "";
        showNote("");
        sync();
      } catch {
        showNote("Couldn't reach Open-Meteo. Check the connection and try again.");
      }
    });
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !settings.weatherPlace) return;
    editing = false;
    render();
  });

  function showNote(text, action) {
    note.textContent = text;
    note.hidden = !text;
    if (action) note.append(" ", h("button", { type: "button", class: "w-link", text: action.label, onclick: action.run }));
  }

  function render() {
    const p = settings.weatherPlace;
    place.textContent = p ? `${p.name} ✎` : "";
    place.hidden = !p;
    form.hidden = !(editing || !p);
    body.hidden = !p || !data;
    if (!p) {
      showNote(note.hidden || note.textContent.startsWith("Pick") ? "Pick a city for the forecast." : note.textContent);
      return;
    }
    if (!data) return;
    body.textContent = "";
    const today = data.days[0] || {};
    body.append(
      h(
        "div",
        { class: "w-now" },
        weatherIcon(data.code, data.day, 40, 16),
        h("div", {}, h("div", { class: "w-big", text: deg(data.temp) }), h("div", { class: "w-sub", text: WEATHER_TEXT[data.code] || "" })),
        h("div", { class: "w-hilo" }, h("span", { text: `↑ ${deg(today.max)}` }), h("span", { class: "w-faint", text: `↓ ${deg(today.min)}` })),
      ),
      h("div", { class: "w-meta w-faint", text: `Feels ${deg(data.feels)} · Wind ${Math.round(data.wind || 0)} km/h` }),
      h(
        "div",
        { class: "w-days" },
        data.days.slice(1, 4).map((d) =>
          h(
            "div",
            { class: "w-day", title: WEATHER_TEXT[d.code] || "" },
            h("span", { class: "w-faint", text: new Date(`${d.date}T12:00`).toLocaleDateString(undefined, { weekday: "short" }) }),
            weatherIcon(d.code, true, 18, 10),
            h("span", {}, deg(d.max), h("span", { class: "w-faint", text: ` ${deg(d.min)}` })),
          ),
        ),
      ),
    );
    el.title = `Forecast for ${p.name}${p.country ? `, ${p.country}` : ""}, from Open-Meteo`;
  }

  function schedule() {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(() => refresh(false), 15 * 60e3);
  }

  const cacheKey = (p) => (p ? `weather:${p.lat.toFixed(3)},${p.lon.toFixed(3)}` : "");

  async function refresh(force) {
    clearTimeout(timer);
    const p = settings.weatherPlace;
    if (!p) return render();
    const key = cacheKey(p);
    const cityChanged = () => cacheKey(settings.weatherPlace) !== key; // the new city has its own refresh
    const cached = cacheGet(key, isForecast);
    if (cached) {
      data = cached.data;
      dataAt = cached.at;
    }
    render();
    if (cached && !force && Date.now() - cached.at < 14 * 60e3) return schedule();
    // the city can come from another device through Firefox Sync, so the
    // consent given there has to be asked for here too
    const allowed = await hasPermissions(WEATHER_ACCESS);
    if (cityChanged()) return;
    if (!allowed) {
      showNote("The forecast needs your OK to send the city's position to Open-Meteo.", { label: "Allow", run: () => askPermissions(WEATHER_ACCESS) }); // a yes wakes the widgets (see onAdded)
      return render();
    }
    try {
      const j = await getJSON(
        `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`,
      );
      const fresh = parseWeather(j);
      cachePut(key, fresh);
      if (cityChanged()) return;
      data = fresh;
      dataAt = Date.now();
      showNote("");
    } catch {
      if (cityChanged()) return;
      // an old forecast is better than none, as long as it says so
      showNote(data ? `Forecast from ${timeText(dataAt / 1000)} (couldn't refresh).` : "Couldn't load the forecast.", { label: "Retry", run: () => refresh(true) });
    }
    render();
    schedule();
  }

  // the city can change in another tab
  function sync() {
    const p = settings.weatherPlace;
    const k = p ? `${p.lat},${p.lon}` : "";
    if (k === placeKey) return;
    placeKey = k;
    data = null;
    refresh(false);
  }

  sync();
  render();
  return { el, sync, wake: () => refresh(false), sleep: () => clearTimeout(timer), redraw: render, destroy: () => clearTimeout(timer) };
}

/* ---------- calendar ---------- */

// first day of the week for the browser's language: 0 = Sunday, 1 = Monday…
function weekStart() {
  try {
    const loc = new Intl.Locale(navigator.language || "en");
    const info = (loc.getWeekInfo && loc.getWeekInfo()) || loc.weekInfo;
    if (info && info.firstDay) return info.firstDay % 7;
  } catch {
    /* older engines */
  }
  return 1;
}

function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y0) / 86400000 + 1) / 7);
}

function mountCalendar(W) {
  const ws = weekStart();
  const weeks = ws === 1; // ISO week numbers go with weeks that start on Monday
  let shown = new Date();
  shown.setDate(1);
  let todayKey = "";
  let timer = 0;

  const title = h("button", { type: "button", class: "w-btn w-month", title: "Back to this month" });
  const grid = h("div", { class: `w-cal${weeks ? " weeks" : ""}`, role: "grid", "aria-label": "Calendar" });
  const step = (n) => () => {
    shown = new Date(shown.getFullYear(), shown.getMonth() + n, 1);
    render();
  };
  const el = h(
    "article",
    { class: "widget widget-calendar", "data-widget": W.id, "aria-label": "Calendar" },
    h(
      "header",
      { class: "w-head" },
      title,
      h(
        "span",
        { class: "w-nav" },
        h("button", { type: "button", class: "w-btn", "aria-label": "Previous month", text: "‹", onclick: step(-1) }),
        h("button", { type: "button", class: "w-btn", "aria-label": "Next month", text: "›", onclick: step(1) }),
      ),
    ),
    grid,
  );
  title.addEventListener("click", () => {
    shown = new Date();
    shown.setDate(1);
    render();
  });

  function render() {
    const now = new Date();
    todayKey = now.toDateString();
    const month = shown.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    title.textContent = month.charAt(0).toUpperCase() + month.slice(1);
    grid.textContent = "";
    const head = h("div", { class: "w-cal-row head", role: "row" });
    if (weeks) head.append(h("span", { class: "w-wk", role: "columnheader", "aria-label": "Week", text: "" }));
    for (let k = 0; k < 7; k++) {
      const d = new Date(2024, 0, 7 + ws + k); // 7 January 2024 was a Sunday
      head.append(h("span", { role: "columnheader", "aria-label": d.toLocaleDateString(undefined, { weekday: "long" }), text: d.toLocaleDateString(undefined, { weekday: "narrow" }) }));
    }
    grid.append(head);
    const offset = (new Date(shown.getFullYear(), shown.getMonth(), 1).getDay() - ws + 7) % 7;
    for (let r = 0; r < 6; r++) {
      const row = h("div", { class: "w-cal-row", role: "row" });
      const rowStart = new Date(shown.getFullYear(), shown.getMonth(), 1 - offset + r * 7);
      if (weeks) row.append(h("span", { class: "w-wk", role: "rowheader", text: String(isoWeek(rowStart)) }));
      for (let k = 0; k < 7; k++) {
        const d = new Date(shown.getFullYear(), shown.getMonth(), 1 - offset + r * 7 + k);
        const cls = [d.getMonth() !== shown.getMonth() && "out", d.toDateString() === todayKey && "today", (d.getDay() === 0 || d.getDay() === 6) && "weekend"].filter(Boolean).join(" ");
        row.append(h("span", { class: cls, role: "gridcell", "aria-label": d.toLocaleDateString(undefined, { dateStyle: "full" }), "aria-current": d.toDateString() === todayKey ? "date" : null, text: String(d.getDate()) }));
      }
      grid.append(row);
    }
  }

  // move to the new day at midnight
  function wake() {
    clearInterval(timer);
    if (new Date().toDateString() !== todayKey) render();
    timer = setInterval(() => {
      if (new Date().toDateString() !== todayKey) render();
    }, 60e3);
  }

  render();
  wake();
  return { el, wake, sleep: () => clearInterval(timer), destroy: () => clearInterval(timer) };
}

/* ---------- notes ---------- */

function mountNotes(W) {
  let saveTimer = 0; // not 0: what is typed here isn't saved yet
  let savedTimer = 0;
  const saved = h("span", { class: "w-faint w-saved" });
  const area = h("textarea", { class: "w-notes", maxlength: "4000", placeholder: "Jot something down…", "aria-label": "Notes", spellcheck: "true" });
  area.readOnly = true; // until the saved text is in: typing before that would replace it
  const el = h("article", { class: "widget widget-notes", "data-widget": W.id, "aria-label": "Notes" }, h("header", { class: "w-head" }, h("span", { class: "w-title", text: "Notes" }), saved), area);

  const local = ext && ext.storage && ext.storage.local;

  // Show the text saved by another tab, even in a focused field: a tab left in
  // the background keeps its focus, and would later save its old text over the
  // new one. Only what is being typed here comes first.
  function show(v) {
    if (saveTimer || v === area.value) return;
    const { selectionStart, selectionEnd } = area;
    area.value = v;
    area.setSelectionRange(selectionStart, selectionEnd);
  }

  async function load() {
    try {
      const v = local ? (await local.get(NOTES_KEY))[NOTES_KEY] : localStorage.getItem(NOTES_KEY);
      if (typeof v === "string") show(v);
    } catch {
      /* nothing saved yet */
    }
    area.readOnly = false;
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const v = area.value.slice(0, 4000);
    try {
      if (local) local.set({ [NOTES_KEY]: v }).catch(() => {});
      else localStorage.setItem(NOTES_KEY, v);
    } catch {
      /* best effort */
    }
    saved.textContent = "Saved";
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => (saved.textContent = ""), 1400);
  }

  area.addEventListener("input", () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  });
  // save at once what is waiting: the tab may be closed next
  const flush = () => {
    if (saveTimer) save();
  };
  area.addEventListener("blur", flush);

  // the same notes in every open tab
  const onChange = (changes, area_) => {
    if (area_ === "local" && changes[NOTES_KEY]) show(changes[NOTES_KEY].newValue || "");
  };
  if (local && ext.storage.onChanged) ext.storage.onChanged.addListener(onChange);

  load();
  return {
    el,
    wake: load,
    sleep: flush,
    shrink: () => (area.style.height = ""), // undo a manual resize
    destroy: () => {
      flush();
      if (local && ext.storage.onChanged) ext.storage.onChanged.removeListener(onChange);
    },
  };
}

/* ---------- the list, and where they go on the page ---------- */

const OTHER_WIDGETS = [
  { id: "weather", label: "Weather", title: "Weather for a city, from Open-Meteo", mount: mountWeather, pixel: (x, y) => weatherShape("partly", x, y) },
  { id: "calendar", label: "Calendar", title: "This month", mount: mountCalendar, pixel: calendarIcon },
  { id: "notes", label: "Notes", title: "A note kept in this browser", mount: mountNotes, pixel: notesIcon },
];

// every widget of the menu, in order: the stocks picked by the user, then the others
function allWidgets(stocks) {
  const stockWidgets = stocks.map(({ symbol, name }, n) => ({
    id: stockId(symbol),
    label: symbol,
    title: name,
    symbol,
    removable: true,
    mount: mountStock,
    pixel: chartIcon(STOCK_COLORS[n % STOCK_COLORS.length]),
  }));
  return [...stockWidgets, ...OTHER_WIDGETS];
}

function drawWidgetIcon(W) {
  const { canvas, px, cells } = iconCanvas();
  paintPixels(canvas, px, cells, W.pixel);
  return canvas;
}

function orderWidgets(raw, stocks) {
  return Array.isArray(raw) ? allWidgets(stocks).filter((w) => raw.includes(w.id)).map((w) => w.id) : [];
}

function toggleWidget(id) {
  const on = new Set(settings.widgets);
  if (on.has(id)) on.delete(id);
  else on.add(id);
  setShownWidgets([...on]);
}

function setShownWidgets(ids) {
  pinWidgets(); // the others don't move
  settings.widgets = orderWidgets(ids, settings.stocks);
  settings.widgetPos = cleanWidgetPos(settings.widgetPos, settings.widgets);
  saveSettings();
}

// A place is a column (see widgetColumns) and a distance from the bottom of the window,
// like "l0:194". Version 1.14.0 had row numbers there instead: they still give the order.
function cleanWidgetPos(raw, shown) {
  const pos = {};
  if (!raw || typeof raw !== "object") return pos;
  for (const id of shown) if (typeof raw[id] === "string" && /^[lmr]\d{1,2}:\d{1,4}$/.test(raw[id])) pos[id] = raw[id];
  return pos;
}

let widgetRoot = null;
let drag = null; // the widget being moved: { id, el, … }
const mountedWidgets = new Map(); // id → { el, place, wake, sleep, sync, redraw, shrink, destroy }
// place the widgets again when one of them, or the row of top sites, changes size
const sizeWatch = new ResizeObserver(() => layoutWidgets());

// show the widgets that are on, in list order, without moving the others
// (moving a node would take the focus away from a note being typed)
function syncWidgets() {
  if (!widgetRoot) return;
  const want = settings.widgets;
  const all = allWidgets(settings.stocks);
  for (const [id, m] of mountedWidgets) {
    if (want.includes(id)) continue;
    if (drag && drag.id === id) stopDrag();
    m.destroy();
    sizeWatch.unobserve(m.el);
    m.el.remove();
    mountedWidgets.delete(id);
  }
  for (const W of all) {
    if (!want.includes(W.id)) continue;
    const m = mountedWidgets.get(W.id);
    if (m) {
      if (m.sync) m.sync();
      continue;
    }
    const next = all.slice(all.indexOf(W) + 1).find((w) => mountedWidgets.has(w.id));
    try {
      const made = W.mount(W);
      mountedWidgets.set(W.id, made);
      makeDraggable(W.id, made.el);
      widgetRoot.insertBefore(made.el, next ? mountedWidgets.get(next.id).el : null);
      sizeWatch.observe(made.el);
      if (made.redraw) made.redraw(); // now that it has its real width
    } catch (err) {
      console.error(`The ${W.id} widget failed`, err); // the rest of the page works without it
    }
  }
  layoutWidgets();
  // from now on, the new ones have a place too
  for (const [id, m] of mountedWidgets) if (m.place && !settings.widgetPos[id]) settings.widgetPos = cleanWidgetPos({ ...settings.widgetPos, [id]: m.place }, settings.widgets);
}

const WIDGET_WIDTH = 236; // as in newtab.css
const WIDGET_GAP = 8;
const WIDGET_EDGE = 14; // from the edges of the window
const WIDGET_TOP = 56; // under the top bar

// The columns where widgets stack up, in the order they fill up: on the left (l0, l1…),
// on the right (r0…), then in the middle (m0…). `zones` are the heights they can use,
// as [from, to] from the bottom of the window: in the middle, the clock, the search bar
// and the top sites are left out. `boxes` are the widgets already there.
function widgetColumns() {
  const comp = $("composer").getBoundingClientRect();
  const nav = $("shortcuts").getBoundingClientRect();
  const across = WIDGET_WIDTH + WIDGET_GAP;
  const fit = (width) => Math.max(0, Math.floor((width + WIDGET_GAP) / across));
  const beside = fit(comp.left - 12 - WIDGET_EDGE); // the same on both sides: the search bar is centred
  const between = window.innerWidth - 2 * WIDGET_EDGE - 2 * beside * across;
  const middle = fit(between);
  const middleLeft = WIDGET_EDGE + beside * across + Math.round((between - middle * across + WIDGET_GAP) / 2);
  const ceiling = window.innerHeight - WIDGET_TOP;
  const under = Math.floor(window.innerHeight - (nav.height ? nav.bottom : comp.bottom) - 12);
  const over = Math.ceil(window.innerHeight - $("clock").getBoundingClientRect().top + 12);

  const columns = [];
  const add = (id, left, zones) => columns.push({ id, left, zones: zones.filter(([from, to]) => to > from), boxes: [] });
  for (let n = 0; n < beside; n++) add(`l${n}`, WIDGET_EDGE + n * across, [[WIDGET_EDGE, ceiling]]);
  for (let n = 0; n < beside; n++) add(`r${n}`, window.innerWidth - WIDGET_EDGE - WIDGET_WIDTH - n * across, [[WIDGET_EDGE, ceiling]]);
  for (let n = 0; n < middle; n++) add(`m${n}`, middleLeft + n * across, [[WIDGET_EDGE, under], [over, ceiling]]);
  return columns;
}

// the heights still free in a column where a widget this high fits, from the bottom up
function freeSpans(column, height) {
  let spans = column.zones;
  for (const box of column.boxes) {
    spans = spans.flatMap(([from, to]) => {
      if (box.to + WIDGET_GAP <= from || box.from - WIDGET_GAP >= to) return [[from, to]];
      return [
        [from, box.from - WIDGET_GAP],
        [box.to + WIDGET_GAP, to],
      ];
    });
  }
  return spans.filter(([from, to]) => to - from >= height);
}

const parsePlace = (place) => {
  const [column, from] = (place || "").split(":");
  return { column, from: Number(from) };
};

// Where each widget goes, as id → { column, from }: its own place, or just over the
// widget below when that one has grown. Those without a place yet, or whose place isn't
// in a window of this size, take the first free one. The ones left out have no room.
function arrangeWidgets(pos) {
  const columns = widgetColumns();
  const at = new Map();
  const heightOf = (id) => mountedWidgets.get(id).el.offsetHeight;
  const put = (id, column, from) => {
    column.boxes.push({ from, to: from + heightOf(id) });
    at.set(id, { column, from });
  };

  const shown = settings.widgets.filter((id) => mountedWidgets.has(id));
  const settled = [];
  for (const id of shown) {
    const { column: name, from } = parsePlace(pos[id]);
    const column = columns.find((c) => c.id === name);
    if (column) settled.push({ id, column, from });
  }
  settled.sort((a, b) => a.from - b.from); // from the bottom up
  for (const { id, column, from } of settled) {
    const height = heightOf(id);
    const near = freeSpans(column, height).map(([lo, hi]) => clamp(from, lo, hi - height));
    if (near.length) put(id, column, near.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a)));
  }

  // the sides one column after the other, then the lowest place in the middle
  for (const id of shown) {
    if (at.has(id)) continue;
    const free = columns.map((column) => ({ column, span: freeSpans(column, heightOf(id))[0] })).filter((f) => f.span);
    const middle = free.filter((f) => f.column.id[0] === "m").sort((a, b) => a.span[0] - b.span[0]);
    const spot = free.find((f) => f.column.id[0] !== "m") || middle[0];
    if (spot) put(id, spot.column, spot.span[0]);
  }
  return at;
}

function layoutWidgets() {
  if (!widgetRoot || drag) return; // dropping the widget lays them out
  let at = arrangeWidgets(settings.widgetPos);
  const cramped = [...mountedWidgets].filter(([id, m]) => m.shrink && !at.has(id));
  if (cramped.length) {
    for (const [, m] of cramped) m.shrink();
    at = arrangeWidgets(settings.widgetPos);
  }
  for (const [id, m] of mountedWidgets) {
    const spot = at.get(id);
    m.place = spot ? `${spot.column.id}:${spot.from}` : "";
    m.el.classList.toggle("no-room", !spot);
    if (spot) placeAt(m.el, spot.column.left, window.innerHeight - spot.from - m.el.offsetHeight);
  }
}

function placeAt(el, left, top) {
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

// Where every widget is now. One that is only away from its column in a small window
// keeps the place it has in a bigger one.
function currentPlaces() {
  const pos = { ...settings.widgetPos };
  for (const [id, m] of mountedWidgets) {
    if (m.place && (!pos[id] || parsePlace(pos[id]).column === parsePlace(m.place).column)) pos[id] = m.place;
  }
  return pos;
}

// remember it, so that moving, adding or removing a widget leaves the others alone
function pinWidgets() {
  settings.widgetPos = cleanWidgetPos(currentPlaces(), settings.widgets);
}

// The places once widgets `a` and `b` have traded theirs, or null when one is too high
// for the other's place, or would push a neighbour out of its column.
function tradePlaces(a, b) {
  const now = new Map([...mountedWidgets].filter(([, m]) => m.place).map(([id, m]) => [id, { ...parsePlace(m.place), height: m.el.offsetHeight }]));
  const A = now.get(a);
  const B = now.get(b);
  if (!A || !B) return null;
  const pos = { ...currentPlaces(), [a]: `${B.column}:${B.from}`, [b]: `${A.column}:${A.from}` };
  // one on top of the other: they stay side by side, whatever their heights
  const [low, high] = A.from < B.from ? [a, b] : [b, a];
  const L = now.get(low);
  const H = now.get(high);
  if (A.column === B.column && H.from - L.from - L.height === WIDGET_GAP) pos[low] = `${L.column}:${L.from + H.height + WIDGET_GAP}`;

  const works = (next, slack) => {
    const at = arrangeWidgets(next);
    for (const [id, { column }] of now) {
      const spot = at.get(id);
      if (!spot || spot.column.id !== (id === a ? B.column : id === b ? A.column : column)) return false;
    }
    // not on the other side of the search bar
    return [a, b].every((id) => Math.abs(at.get(id).from - parsePlace(next[id]).from) <= slack);
  };
  if (works(pos, 100)) return pos;

  // short of room: close the gaps in both columns, when they are on the sides
  if (A.column[0] === "m" || B.column[0] === "m") return null;
  const packed = { ...pos };
  for (const column of new Set([A.column, B.column])) {
    [...now.keys()]
      .filter((id) => parsePlace(pos[id]).column === column)
      .sort((x, y) => parsePlace(pos[x]).from - parsePlace(pos[y]).from)
      .forEach((id, n) => (packed[id] = `${column}:${n}`)); // the order is enough, see cleanWidgetPos
  }
  return works(packed, Infinity) ? packed : null;
}

function stopDrag() {
  if (drag.marks) for (const mark of drag.marks) mark.remove();
  if (drag.swap) drag.swap.el.classList.remove("swap");
  drag.el.classList.remove("dragging");
  drag = null;
}

// Drag a widget by any part that isn't a control. Dropped on another widget, it trades
// places with it. Otherwise it goes to the nearest free place; they show meanwhile.
function makeDraggable(id, el) {
  el.querySelector(".w-head").title = "Drag to move";

  function lift() {
    drag.trades = new Map(); // id → the places after trading with that widget, or null
    const height = el.offsetHeight;
    const columns = widgetColumns();
    for (const m of mountedWidgets.values()) {
      if (m.el === el || !m.place) continue;
      const { column: name, from } = parsePlace(m.place);
      const column = columns.find((c) => c.id === name);
      if (column) column.boxes.push({ from, to: from + m.el.offsetHeight });
    }
    // in each free space, as many places as fit, one on top of the other
    drag.places = [];
    for (const column of columns) {
      for (const [lo, hi] of freeSpans(column, height)) {
        for (let from = lo; from + height <= hi; from += height + WIDGET_GAP) {
          drag.places.push({ id: `${column.id}:${from}`, left: column.left, top: window.innerHeight - from - height });
        }
      }
    }
    drag.marks = drag.places.map((p) => {
      const mark = h("div", { class: "w-place-mark", "aria-hidden": "true" });
      mark.style.height = `${height}px`;
      placeAt(mark, p.left, p.top);
      return mark;
    });
    widgetRoot.prepend(...drag.marks); // under the widgets
    el.classList.add("dragging");
  }

  // the widget at least half covered by this one (or that covers half of it), if they can trade
  function under(left, top) {
    const height = el.offsetHeight;
    for (const [other, m] of mountedWidgets) {
      if (m.el === el || !m.place) continue;
      const w = Math.min(left, m.el.offsetLeft) + WIDGET_WIDTH - Math.max(left, m.el.offsetLeft);
      const tall = Math.min(top + height, m.el.offsetTop + m.el.offsetHeight) - Math.max(top, m.el.offsetTop);
      if (w <= 0 || tall <= 0 || w * tall < 0.5 * WIDGET_WIDTH * Math.min(height, m.el.offsetHeight)) continue;
      if (!drag.trades.has(other)) drag.trades.set(other, tradePlaces(id, other));
      const pos = drag.trades.get(other);
      if (pos) return { el: m.el, pos };
    }
    return null;
  }

  el.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !ev.isPrimary) return;
    // the calendar's title is a button, but also most of its top row
    const title = ev.target.closest(".w-month");
    if (!title && ev.target.closest("button, input, textarea, a, .w-chart")) return;
    drag = { id, el, title, places: null, marks: null, target: null, swap: null, trades: null, x: ev.clientX, y: ev.clientY, left: el.offsetLeft, top: el.offsetTop };
    el.setPointerCapture(ev.pointerId);
  });
  el.addEventListener("pointermove", (ev) => {
    if (!drag || drag.el !== el) return;
    const dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (!drag.places) {
      if (Math.hypot(dx, dy) < 4) return; // a click, so far
      lift();
    }
    const left = clamp(drag.left + dx, 0, Math.max(0, window.innerWidth - WIDGET_WIDTH));
    const top = clamp(drag.top + dy, 0, Math.max(0, window.innerHeight - el.offsetHeight));
    placeAt(el, left, top);
    const far = (p) => Math.hypot(p.left - left, p.top - top);
    if (drag.swap) drag.swap.el.classList.remove("swap");
    drag.swap = under(left, top);
    if (drag.swap) drag.swap.el.classList.add("swap");
    drag.target = drag.swap ? null : drag.places.reduce((best, p) => (best && far(best) <= far(p) ? best : p), null);
    drag.marks.forEach((mark, n) => mark.classList.toggle("target", drag.places[n] === drag.target));
  });

  // also runs after pointerup; a cancelled drag puts the widget back
  const end = (dropped) => {
    if (!drag || drag.el !== el) return;
    const { title, target, swap, places } = drag;
    const before = [...mountedWidgets.values()].map((m) => ({ el: m.el, left: m.el.offsetLeft, top: m.el.offsetTop }));
    stopDrag();
    if (dropped && (target || swap)) {
      const pos = swap ? swap.pos : { ...currentPlaces(), [id]: target.id };
      settings.widgetPos = cleanWidgetPos(pos, settings.widgets);
      saveSettings();
    }
    layoutWidgets();
    if (dropped && title && !places) title.click(); // the captured pointer took its click away
    if (!places || reducedMotion.matches) return;
    for (const { el: moved, left, top } of before) {
      if (moved.offsetLeft === left && moved.offsetTop === top) continue;
      moved.animate({ left: [`${left}px`, moved.style.left], top: [`${top}px`, moved.style.top] }, { duration: 160, easing: "ease-out" });
    }
  };
  el.addEventListener("pointerup", () => end(true));
  el.addEventListener("lostpointercapture", () => end(false));
}

function setupWidgets() {
  widgetRoot = $("widgets");
  sizeWatch.observe($("shortcuts"));
  document.addEventListener("visibilitychange", () => {
    for (const m of mountedWidgets.values()) {
      if (document.hidden) {
        if (m.sleep) m.sleep();
      } else if (m.wake) m.wake();
    }
  });
  // charts are drawn for a pixel density, and for a width they don't have while hidden
  const look = () => `${window.devicePixelRatio} ${widgetRoot.offsetWidth > 0}`;
  let drawn = look();
  window.addEventListener("resize", () => {
    layoutWidgets();
    if (look() === drawn) return;
    drawn = look();
    for (const m of mountedWidgets.values()) if (m.redraw) m.redraw();
  });
  syncWidgets();
}
