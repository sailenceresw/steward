"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { THEME_KEY as KEY } from "@/lib/theme";

export function ThemeToggle() {
  const [light, setLight] = useState(false);
  useEffect(() => setLight(document.documentElement.dataset.theme === "light"), []);
  function toggle() {
    const next = !light;
    setLight(next);
    if (next) document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem(KEY, next ? "light" : "dark");
    } catch {
      // Private windows can refuse storage; the choice then lasts for this page only.
    }
  }
  return (
    <button className="btn btn-ghost btn-sm h-8 w-8 p-0" onClick={toggle} aria-label={light ? "Switch to dark desk" : "Switch to light desk"} title={light ? "Dark desk" : "Light desk"}>
      {light ? <Moon size={15} /> : <Sun size={15} />}
    </button>
  );
}
