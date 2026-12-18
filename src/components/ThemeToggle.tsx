"use client";
// Light/dark switch for every header (landing pages and all portals). The root layout applies the saved theme
// before first paint; this button renders both icons and lets CSS show the right one, so the icon is correct
// from the first frame too, before React has hydrated.
import { Moon, Sun } from "lucide-react";
import { setTheme, useTheme } from "@/lib/theme";

export function ThemeToggle() {
  const theme = useTheme();
  const label = theme === "light" ? "Switch to dark mode" : "Switch to light mode";
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
      className="btn-press group relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-600 ring-1 ring-inset ring-slate-900/10 transition-colors duration-200 hover:bg-slate-900/5 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
      data-testid="theme-toggle"
    >
      {/* Dark (default): offer the sun. Light: offer the moon. */}
      <Sun aria-hidden strokeWidth={1.5} className="h-4 w-4 [[data-theme=light]_&]:hidden" />
      <Moon aria-hidden strokeWidth={1.5} className="hidden h-4 w-4 [[data-theme=light]_&]:block" />
      <span
        aria-hidden
        className="pointer-events-none invisible absolute right-0 top-full z-50 mt-2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100"
      >
        {label}
      </span>
    </button>
  );
}
