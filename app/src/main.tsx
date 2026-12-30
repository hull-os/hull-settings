import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { followSystemTheme } from "@chris/tokens/runtime";
import { App } from "./App";
import { call } from "./api";

// Follow the desktop-wide theme (chosen with `ui-theme`, or on the Appearance page).
followSystemTheme(
  () => call<string>("system_theme"),
  3000,
  () => call<Record<string, string>>("theme_overrides_get"), // the person's own colour edits (Appearance → Colours)
);

// glass: the window (glasshost) is transparent and the lower surfaces see-through, so the wallpaper shows (tokens [glass])
document.documentElement.setAttribute("data-glass", "");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
