# Pixel Menagerie New Tab for Firefox

A Firefox port of the Chrome extension
[Ascii-Animals-extension](https://github.com/Pawan-webdeveloper/Ascii-Animals-extension)
by Pawan-webdeveloper (MIT licence, see `LICENSE`), with a few additions.

It replaces the New Tab page with pixel and ASCII animals drifting around a search
bar: butterflies, koi, jellyfish, dragonflies, frogs, cranes, crabs, and five
animals added in this version: sea turtles, fireflies, dragons, schools of fish and
parrots.

![Parrots around the search bar, in the tropical forest](docs/screenshots/parrots.jpg)

Firefox 140 or later is required.

## Features

- **12 animals**, picked from the burger menu (top left) or with the keyboard.
- **Backgrounds** for each animal: forest, tropical forest, meadow, night glade, pond,
  seabed, beach, sky or starry night. Clouds drift across the sky, waves break on the
  beach and leave foam and dark wet sand behind, a waterfall runs in the tropical
  forest, mist and glowing mushrooms fill the glade, and stars shoot through the
  night. Each animal comes with the one that suits it (dragons over the forest, cranes
  in the sky…) and remembers the one you pick instead, or none.
- **Dragons** breathe fire when you click them, and now and then snort a few sparks.
  Over the forest, the fire sets the tree below alight, sometimes a few neighbours
  too: they burn slowly, smoke, then stay as ash until the next tab. Under the sea,
  dragons blow bubbles instead.
- **Butterflies** come down to the flowers of the meadow. They sit with their wings
  closing and opening, uncoil their proboscis to drink, and leave dusted with pollen.
  As real ones do, they mostly go on to a flower of the same kind, and pollinate it: it
  loses its petals, makes seeds, and a new flower grows nearby.
- **Parrots** fly between the branches of the tropical forest, and sit on them for a
  while.
- **Koi** come and eat when you click the water.
- **Fish schools**: small fish of different colours swim in schools. Move the mouse
  close to a school and it follows the cursor, circling round it; click to scatter
  it.
- **Widgets** around the search bar: stock quotes, weather, calendar and notes.
- A classic search bar with **suggestions**: it completes the address of the sites you
  often visit ("you" → youtube.com), and lists matching sites, pages from your history
  and bookmarks, past searches, and what your search engine suggests. See
  [Search bar](#search-bar).
- Your most visited sites shown by their name ("Gmail", "YouTube") rather than their
  address.

| An address completed while typing | Pages, past searches and suggestions |
| --- | --- |
| ![The search bar completing "you" into youtube.com](docs/screenshots/search-address.jpg) | ![Pages, a past search and Google suggestions under the search bar](docs/screenshots/search-suggestions.jpg) |

| Butterflies on the flowers of the meadow | Dragons over the forest |
| --- | --- |
| ![Butterflies flying and feeding among the flowers](docs/screenshots/butterflies.jpg) | ![Two dragons breathing fire over the trees](docs/screenshots/dragons-forest.jpg) |

| Crabs on the beach | Cranes in the sky |
| --- | --- |
| ![Crabs on the sand while a wave comes in](docs/screenshots/crabs-beach.jpg) | ![Cranes flying among the clouds](docs/screenshots/cranes-sky.jpg) |

| Dragons in the starry night | Schools of fish on the seabed |
| --- | --- |
| ![A dragon breathing fire near the moon](docs/screenshots/dragons-night.jpg) | ![Schools of small fish of different colours](docs/screenshots/fish-schools.jpg) |

| The burger menu | Widgets over the pond |
| --- | --- |
| ![Menu with animals, backgrounds and widgets](docs/screenshots/menu.jpg) | ![Stock, weather, calendar and notes widgets](docs/screenshots/widgets.jpg) |

## Installation

### Quick try (temporary)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Pick the `manifest.json` file of this folder.
4. Open a new tab.

The extension is removed when Firefox closes.

### Permanent install

Regular Firefox only keeps extensions signed by Mozilla. Signing is free and does
not publish anything:

1. Sign in at <https://addons.mozilla.org/developers/> with a Mozilla account. Mozilla
   requires two-factor authentication there: turn it on first in the account's settings.
2. Choose **Submit a New Add-on**, then **On your own**: the extension is signed but
   does not appear in the public catalogue.
3. Upload the zip made by `web-ext build` (the command is in
   [docs/amo-listing.md](docs/amo-listing.md)).
4. Wait for the automatic checks, then download the signed `.xpi` file. They can take up
   to 24 hours, or longer if Mozilla picks the version for a manual review.
5. Drag it into a Firefox window, or go to `about:addons`, gear icon,
   **Install Add-on From File...**.

With Firefox Developer Edition or Nightly, you can instead set
`xpinstall.signatures.required` to `false` in `about:config` and install the zip
renamed to `.xpi`, unsigned.

On the first new tab, Firefox says an extension changed the page: choose to keep
the changes. The setting lives in *Settings > Home > New tabs*.

## Usage

| Key | Action |
| --- | --- |
| `1` to `9`, `0`, `-`, `=` | Switch animal (`0` is dragons, `-` is fish schools, `=` is parrots). On other keyboard layouts, the same places on the number row, without Shift: `&` to `à`, then `)` and `=` on a French one |
| `/` | Focus the search bar and open its list |
| `Enter` | Search with Firefox's default engine, or open the typed address (add a `/` to open an unusual one) |
| `Down`, `Up` in the search bar | Pick a suggestion |
| `Backspace` in the search bar | Remove the completed end of an address, to search for the word instead |
| `Esc` | In the search bar, close the list and bring back what you typed; elsewhere, close the menu or the Tweaks panel |
| `Down` on the menu button, then `Up`, `Down`, `Home`, `End`, `Enter` | Pick from the menu with the keyboard; `Left` and `Right` move between the columns (animals, backgrounds, widgets) |

Clicking an empty spot feeds the koi or scares the other animals away. Dragons
don't flee: clicking one makes it breathe fire.

As in Chrome, Firefox puts the cursor in the address bar when a tab opens: press
`/` or click the page's search bar to type there.

The **Tweaks** button (top right) sets your name for the greeting, the clock format,
the top sites row, the suggestions, a random animal on each tab, and for each animal its
density, speed, direction, size, sway, trails and blur.

## Search bar

Click the empty bar to see the sites you visit most, or start typing:

- The address of a site you often visit is completed as you type: "you" becomes
  youtube.com, and `Enter` opens it. The search for "you" stays just below.
- The list shows the sites and pages that match, then your past searches and the
  suggestions of your search engine. A star marks a bookmark.
- `Ctrl`+click or a middle click on a suggestion opens it in a new tab.

The suggestions come from three sources. Only the first is on from the start:

| Source | What it adds | How to turn it on |
| --- | --- | --- |
| Most visited sites | Up to 100 sites, one per domain, from the list Firefox keeps | Always on |
| History and bookmarks | The exact pages you have visited, less visited sites, bookmarks and past searches | **History and bookmarks**, at the bottom of the list |
| Search engine | Suggestions from Firefox's default engine: Google, Bing, DuckDuckGo, Ecosia or Qwant | **Google suggestions** (or the name of your engine), at the bottom of the list |

Firefox asks you to confirm each one. You can turn them on and off later in the Tweaks,
under *Search bar*, or turn off the suggestions altogether. What leaves your computer is
described in [Privacy](#privacy).

## Performance

The page is made to cost as little as possible:

- The animals move at 20 frames a second, and at 12 once the page hasn't been
  touched (mouse, keyboard) for a minute. Nothing is drawn while the tab is in the
  background or the window is minimised.
- Firefox only has three layers to put together on each frame: the cells, the grid
  with the ASCII glyphs, and the out-of-focus foreground, which is blurred on a
  small image and updated every other frame.
- The clock only updates the page when the minute changes; widgets stop their
  timers while the tab is hidden.

To save more, in **Tweaks**: turn off *Foreground blur*, lower *Density*, or raise
*Cell size* (fewer, bigger cells).

## Widgets

Tick them in the Widgets column of the menu. They stack up in columns, which leave out
the clock, the search bar and the top sites: from the bottom left corner first, then on
the right, then in the middle. A widget with no place left is hidden.

Drag a widget to move it: hold any part of it that isn't a button, a field or the
chart. The free places light up, and it goes to the nearest one, right against its
neighbours. Drop it on another widget and the two trade places. The others stay where
they are, and each one keeps its place in the next tabs. They all hide when the window is small (under 700 px wide or 460 px high).

| Widget | What it shows |
| --- | --- |
| Stocks | One widget for each share, fund, index, currency or crypto you pick: price, change, and a chart over 1 day, 1 week, 1 month or 1 year. Hover the chart for the price at that time or date. |
| Weather | The weather in a city of your choice: temperature, sky, feels like, wind, highs and lows, and the next 3 days. |
| Calendar | The current month with week numbers. The arrows change month; click the title to come back to today. |
| Notes | A notepad, saved as you type and shared between open tabs. |

To add a stock, type a name or a ticker in the field over the Widgets column, and
pick a result: it joins the list, already ticked. DCAM.PA and WPEA.PA are there to
start with, and the list holds up to 20. To take one off, use the `×` on its row, or
`Delete` with the keyboard.

Quotes come from Yahoo Finance; prices may be about 15 minutes late. They
refresh every minute while the market is open, every 10 minutes otherwise, and only
while the tab is visible. Weather comes from Open-Meteo and refreshes every
15 minutes; when it can't, the widget says when its forecast is from.

The extension reaches neither site on its own: the stock widgets, the stock search and the
weather first show an **Allow** button, and Firefox asks you to confirm. Allowing one site
doesn't allow the other. To take it back, go to `about:addons`, pick the extension, then
**Permissions and data**.

## Differences from the Chrome version

| Chrome | Firefox |
| --- | --- |
| `chrome.*` API | `browser.*` API (promise based) |
| Favicons from the internal `/_favicon/` URL and the `favicon` permission | Favicons from `topSites.get({ includeFavicon: true })`; a globe for sites without one, and black icons turned white to stand out |
| Settings synced with the Google account | Settings synced with the Firefox account (`storage.sync`) |
| Sliders styled with `::-webkit-slider-*` | Sliders styled with `::-moz-range-*` |
| Frosted glass search bar on two lines, shortcuts inside it | Classic opaque search bar on one line, shortcuts below it |
| 7 animals | 12: sea turtles (`8`), fireflies (`9`), dragons (`0`), fish schools (`-`) and parrots (`=`) added |
| Search bar without suggestions | Suggestions and completed addresses, from the top sites, the history and bookmarks, and the default search engine |
| Shortcuts: the page title if 22 characters or less, otherwise the address (`mail.google.com`) | The site name taken from the title ("Gmail", "YouTube"), without counters or email addresses |
| Row of 7 animals at the top centre | Compact burger menu at the top left, with a small pixel icon for each animal, drawn by the same code as the scene |
| Glass: blur plus an SVG distortion (`url(#glass-warp)`) in `backdrop-filter` | Glass: blur only. Firefox ignores the whole `backdrop-filter` when it contains that SVG filter |
| "Show top sites" off: the row stayed visible (`display: flex` beat `hidden`) | The row is hidden |
| Plain background | Backgrounds to choose from (forest, tropical forest, meadow, night glade, pond, seabed, beach, sky, starry night, or none), with a default one and your pick remembered for each animal |
| Can be allowed in private windows | Never runs in private windows (`"incognito": "not_allowed"`) |
| None | Widgets: quotes of the stocks you pick, weather, calendar, notes |
| None | Manifest: `gecko` id and data collection declaration, required by addons.mozilla.org. Nothing is collected or reached at install: the stocks, the weather and the search suggestions each ask first |

The "most visited sites" are those Firefox considers visited often enough: on a
new profile the row stays empty at first.

## Privacy

No tracking: fonts and code ship with the extension. Settings are stored by
Firefox, and the browsing history is only used locally, to show the shortcuts and the
suggestions.

The search bar sends nothing while you type, unless you allow the suggestions of your
search engine. It then sends that engine what you type, once you pause, without cookies.
Addresses, e-mails and long texts are never sent that way.

The extension doesn't run in private windows, so that nothing from them is ever saved:
Firefox shows its own new tab there.

Widgets make no request until you allow it in Firefox, and then only when they are
turned on, or when you search for a stock. Firefox asks on each device, even when your
widgets come from another one through Firefox Sync.

- Stocks ask Yahoo Finance (`query1.finance.yahoo.com`) for the price. Only the
  ticker is sent, without cookies. The search for a stock sends what you type in its
  field, once you pause. Firefox calls this data "search terms", as for the suggestions
  of the search bar, but each one has its own site to allow.
- Weather sends the chosen city to Open-Meteo, then its coordinates to get the
  forecast. Firefox calls this data "location".
- Calendar and Notes make no requests. Notes stay in the browser
  (`storage.local`).

## Licence

Code under the MIT licence (c) 2026 Pawan-webdeveloper. Geist and Geist Mono fonts
(c) Vercel, under the SIL Open Font License 1.1 (`fonts/OFL.txt`).
