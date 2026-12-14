"use strict";
// A plain tab, where Firefox can show its permission prompt (it can't on the new tab page).
const ORIGINS = ["https://query1.finance.yahoo.com/*", "https://api.open-meteo.com/*", "https://geocoding-api.open-meteo.com/*"];
const out = document.getElementById("out");
document.getElementById("go").addEventListener("click", () => {
  browser.permissions.request({ origins: ORIGINS }).then(
    (ok) => {
      out.textContent = ok ? "Done! You can close this tab: the widgets load in your new tabs." : "Not allowed. You can also turn it on in about:addons → ASCII Animals → Permissions.";
      if (ok) setTimeout(() => window.close(), 1500);
    },
    (e) => (out.textContent = `Firefox refused: ${e.message}. Turn it on in about:addons → ASCII Animals → Permissions.`),
  );
});
