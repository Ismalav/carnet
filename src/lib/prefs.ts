import { useSyncExternalStore } from "react";

export interface Prefs {
  theme: "light" | "dark" | "system";
  sidebarWidth: number;
  sidebarOpen: boolean;
  expanded: Record<string, boolean>;
  lastPage?: string;
  viewByDb: Record<string, string>;
  calMode?: "month" | "week" | "agenda";
  calHidden?: string[];
  notifEnabled?: boolean;
  notifSound?: boolean;
}

const KEY = "carnet.prefs";
const defaults: Prefs = {
  theme: "system",
  sidebarWidth: 260,
  sidebarOpen: window.innerWidth > 800,
  expanded: {},
  viewByDb: {},
};

let prefs: Prefs = { ...defaults };
try {
  prefs = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  if (window.innerWidth <= 800) prefs.sidebarOpen = false;
} catch {}

const ls = new Set<() => void>();
export function setPrefs(patch: Partial<Prefs> | ((p: Prefs) => Partial<Prefs>)) {
  const p = typeof patch === "function" ? patch(prefs) : patch;
  prefs = { ...prefs, ...p };
  localStorage.setItem(KEY, JSON.stringify(prefs));
  ls.forEach((l) => l());
}
export function getPrefs() {
  return prefs;
}
export function usePrefs() {
  return useSyncExternalStore(
    (l) => {
      ls.add(l);
      return () => ls.delete(l);
    },
    () => prefs
  );
}

const mq = window.matchMedia("(prefers-color-scheme: dark)");
export function useIsDark() {
  const p = usePrefs();
  const sys = useSyncExternalStore(
    (l) => {
      mq.addEventListener("change", l);
      return () => mq.removeEventListener("change", l);
    },
    () => mq.matches
  );
  return p.theme === "dark" || (p.theme === "system" && sys);
}

const mobileMq = window.matchMedia("(max-width: 800px)");
export function useIsMobile() {
  return useSyncExternalStore(
    (l) => {
      mobileMq.addEventListener("change", l);
      return () => mobileMq.removeEventListener("change", l);
    },
    () => mobileMq.matches
  );
}
