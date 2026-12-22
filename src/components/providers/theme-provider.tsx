"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Theme = "light" | "dark";

type ThemeContextValue = {
  theme: Theme;
  ready: boolean;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyTheme(theme: Theme, persist = true) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");

  if (persist) {
    try {
      localStorage.setItem("kernel0-theme", theme);
    } catch {
      // The theme remains active for this session if storage is unavailable.
    }
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = (() => {
      try {
        return localStorage.getItem("kernel0-theme");
      } catch {
        return null;
      }
    })();

    const initial: Theme = saved === "dark" || saved === "light"
      ? saved
      : document.documentElement.dataset.theme === "dark"
        ? "dark"
        : "light";

    applyTheme(initial, false);
    setTheme(initial);
    setReady(true);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== "kernel0-theme") return;
      if (event.newValue !== "light" && event.newValue !== "dark") return;
      applyTheme(event.newValue, false);
      setTheme(event.newValue);
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      applyTheme(next);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ theme, ready, toggleTheme }), [theme, ready, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider.");
  return value;
}
