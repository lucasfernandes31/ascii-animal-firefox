# addons.mozilla.org listing

The texts to paste in the submission form. This folder isn't part of the package.

Build the package from the root of the repository:

```
npx web-ext lint
npx web-ext build --overwrite-dest --ignore-files README.md docs "docs/**"
```

The zip goes to `web-ext-artifacts/`, which git ignores.

## Form

- **Name**: Pixel Menagerie New Tab
- **Platform**: Firefox for desktop only. Don't tick Firefox for Android.
- **Does it need its source code?** No: nothing is minified, bundled or generated.
- **Licence**: MIT.
- **Support website**: https://github.com/lucasfernandes31/ascii-animal-firefox

## Summary

250 characters at most.

```
Replaces the new tab page with pixel and ASCII animals drifting over living backgrounds, behind a search bar with suggestions. Optional widgets: stock prices, weather, calendar and notes. Nothing is sent to a website before you agree.
```

## Description

```
**This extension replaces your new tab page.** Firefox asks you to keep the change the first time you open a tab.

Pixel and ASCII animals drift around a search bar: butterflies, koi, jellyfish, dragonflies, frogs, cranes, crabs, sea turtles, fireflies, dragons, schools of fish and parrots.

**What you get**

- 12 animals, and backgrounds that live with them: butterflies feed on the flowers of the meadow, waves break on the beach, dragons set the forest alight. Click to feed the koi, scatter the others or make a dragon breathe fire.
- A search bar that uses your default search engine, completes the addresses of the sites you often visit, and suggests pages and searches.
- Your most visited sites.
- Optional widgets you can drag around: stock prices, weather, calendar and notes.
- Sliders for the number of animals, their speed, size and more.

**What it sends, and when**

Nothing at first. Each of these is off until you click its button and accept Firefox's prompt:

- Stock prices: the ticker of the stocks you show, and what you type in the stock search, go to Yahoo Finance.
- Weather: the city you type, then its position, go to Open-Meteo.
- Search suggestions: what you type in the search bar goes to your default search engine (Google, Bing, DuckDuckGo, Ecosia or Qwant). Addresses, e-mail addresses and long texts are not sent.

As with any search bar, the search itself goes to your search engine when you press Enter.

**History and bookmarks**

If you allow it, the search bar also suggests pages from your history and bookmarks. They stay on your computer. Firefox announces this permission as "Read and modify bookmarks" because it has no read-only version: the extension only searches your bookmarks, and never adds, changes or deletes one.

You can take back any of these in about:addons, under Permissions and data.

The extension doesn't run in private windows. There are no ads, no tracking and no account. The code is open source, under the MIT licence.

This is a fork of [Ascii-Animals-extension](https://github.com/Pawan-webdeveloper/Ascii-Animals-extension), a Chrome extension by Pawan-webdeveloper. This version adds five animals, the living backgrounds, the widgets and the search suggestions.
```

## Privacy policy

```
The author of this extension receives no data. There is no server, no account, no analytics and no advertising.

**What stays in Firefox**

Your settings (including the name shown in the greeting, your stocks and your weather city) are stored by Firefox. If you use Firefox Sync for add-ons, Firefox syncs them between your devices. Your notes, and the last prices and forecasts received, are stored on your device only.

Your most visited sites and, if you allow it, your history and bookmarks are read on your device to show shortcuts and suggestions. They are never sent anywhere. Your bookmarks are never modified.

The extension doesn't run in private windows, so it stores nothing from them.

**What is sent, only after you accept Firefox's prompt**

- Yahoo Finance (query1.finance.yahoo.com): the ticker and period of each stock widget you show, when the widget loads and then every 1 to 10 minutes while the tab is visible; and the words you type in the stock search, when you pause.
- Open-Meteo (geocoding-api.open-meteo.com and api.open-meteo.com): the name of the city you enter and your browser's language, each time you set it; then the coordinates of that city, when the widget loads and every 15 minutes while the tab is visible. The extension never asks for your device's location.
- Your default search engine, if it is Google, Bing, DuckDuckGo, Ecosia or Qwant: the text you type in the search bar, when you pause, to get suggestions. Addresses, e-mail addresses and texts over 80 characters are not sent.

These requests carry no cookies and no identifier added by the extension. Like any website you visit, these services see your IP address, and handle the requests under their own privacy policies.

When you press Enter in the search bar, or pick a search in its list, Firefox runs the search with your default search engine, as its own address bar does.

**Your choices**

You can take back each permission at any time in about:addons, under Permissions and data. The search bar's sources can also be turned off in the Tweaks panel. Removing the extension deletes its data from your device.

Questions: https://github.com/lucasfernandes31/ascii-animal-firefox/issues
```

## Notes to the reviewer

3000 characters at most.

```
WHAT IT DOES
Replaces the new tab page with a page contained in the package. This is its main purpose, stated in the summary and the description. No account needed.

SOURCE
Plain JavaScript, CSS and HTML: no build step, library, minification or remote code. If a tool reports search.js as possibly minified, it is a false positive: it is hand-written and commented, with a few long lines.
Every network request goes through getJSON() in widgets.js: HTTPS, no cookies.

CONSENT
No host_permissions; data collection is "required": ["none"]. Each feature checks its site and its data type before every request, and asks for both in one permissions.request(), straight from a click.

1. Stocks: query1.finance.yahoo.com, searchTerms
Sent: the ticker of each stock widget shown (on load, then every 1 to 10 min while visible), and the text of the stock search when typing pauses.
Test: menu (top left) > Widgets > type "apple" or tick DCAM.PA > Allow.
Why searchTerms: the user types words to search, and the ticker is the result they pick. financialAndPaymentInfo is about the user's own finances, which we never handle. Tell us if you prefer another category.

2. Weather: geocoding-api and api.open-meteo.com, locationInfo
Sent: the city typed and the browser's language, then the city's coordinates (on load, then every 15 min while visible). No geolocation.
Test: menu > Widgets > Weather > type a city > Set.

3. Search suggestions: the default engine only (Google, Bing, DuckDuckGo, Ecosia or Qwant), searchTerms
Sent: the text of the search bar when typing pauses, except addresses, e-mails and texts over 80 characters.
Test: click the search bar > "Google suggestions" > accept > type a word.

Stocks and suggestions share searchTerms, but each needs its own site: accepting one never turns the other on. Turning the suggestions off (Tweaks) removes the engines' sites, and searchTerms unless the stocks still use it.

SEARCHES
They run through browser.search.query() with the default engine, which is not changed. Searches are not recorded, redirected or intercepted.

PERMISSIONS
storage: settings, notes. search: search with the default engine and know its name. topSites: shortcuts, suggestions.
history (optional): history.search() only. bookmarks (optional): bookmarks.search() only. Firefox says "Read and modify bookmarks", as no read-only permission exists, but bookmarks are never created, changed or removed. All of this stays on the device.

PRIVATE WINDOWS
"incognito": "not_allowed", because the page saves settings and notes.

ANDROID
Desktop only: no gecko_android key on purpose, hence the linter's warning.

FORK
Of https://github.com/Pawan-webdeveloper/Ascii-Animals-extension (MIT, credited in LICENSE). Added: five animals, backgrounds, widgets, search suggestions.
```
