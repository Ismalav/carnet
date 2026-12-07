import { useEffect, useSyncExternalStore } from "react";
import { registerPlugin } from "@capacitor/core";
import { isDesktop, isNative, loadSettings, normalizeServer } from "../store/sync";

declare const __APP_VERSION__: string;
export const APP_VERSION = __APP_VERSION__;

type Desktop = {
  checkUpdate: () => Promise<{ current: string; latest: string | null }>;
  installUpdate: () => Promise<{ ok: boolean; error?: string; portable?: boolean }>;
};
const desktop = () => window.carnetDesktop as unknown as Desktop;

interface UpdaterPlugin {
  downloadAndInstall(o: { url: string }): Promise<{ needsPermission: boolean }>;
  addListener(ev: "progress", cb: (d: { percent: number }) => void): Promise<{ remove: () => void }>;
}
const Updater = registerPlugin<UpdaterPlugin>("Updater");

export function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

// ---------- État partagé ----------
export interface UpdateState {
  latest: string | null;
  status: "idle" | "checking" | "installing" | "error" | "permission";
  progress?: number;
  error?: string;
  dismissed?: boolean;
  checkedAt?: number;
}
let state: UpdateState = { latest: null, status: "idle" };
const ls = new Set<() => void>();
function set(p: Partial<UpdateState>) {
  state = { ...state, ...p };
  ls.forEach((l) => l());
}
export function useUpdateState() {
  return useSyncExternalStore(
    (l) => {
      ls.add(l);
      return () => ls.delete(l);
    },
    () => state
  );
}

export async function checkForUpdate(): Promise<string | null> {
  set({ status: "checking", error: undefined });
  try {
    let latest: string | null = null;
    if (isDesktop) {
      latest = (await desktop().checkUpdate()).latest;
    } else if (isNative) {
      const s = loadSettings();
      if (s) {
        const { http } = normalizeServer(s.server);
        const ctrl = new AbortController();
        setTimeout(() => ctrl.abort(), 5000);
        const r = await fetch(`${http}/api/version`, { signal: ctrl.signal, cache: "no-store" });
        const j = await r.json();
        if (j.version && j.apk && compareVersions(j.version, APP_VERSION) > 0) latest = j.version;
      }
    }
    set({ latest, status: "idle", checkedAt: Date.now() });
    return latest;
  } catch {
    set({ status: "idle", checkedAt: Date.now() });
    return null;
  }
}

export async function installUpdate() {
  set({ status: "installing", progress: 0, error: undefined });
  try {
    if (isDesktop) {
      const r = await desktop().installUpdate();
      if (!r.ok) throw new Error(r.error);
      if (r.portable) set({ status: "idle" });
      // sinon l'application se ferme puis se relance toute seule
      return;
    }
    if (isNative) {
      const s = loadSettings();
      if (!s) throw new Error("Pas de PC configuré");
      const { http } = normalizeServer(s.server);
      const sub = await Updater.addListener("progress", (d) => set({ progress: d.percent }));
      try {
        const r = await Updater.downloadAndInstall({ url: `${http}/update/carnet.apk` });
        set({ status: r.needsPermission ? "permission" : "idle" });
      } finally {
        sub.remove();
      }
    }
  } catch (e) {
    set({ status: "error", error: (e as Error).message || String(e) });
  }
}

export function dismissUpdate() {
  set({ dismissed: true });
}

/** Vérifie au démarrage, puis toutes les 30 minutes et au retour dans l'app */
export function useAutoUpdateCheck() {
  useEffect(() => {
    if (!isDesktop && !isNative) return;
    const t0 = setTimeout(checkForUpdate, 3000);
    const iv = setInterval(checkForUpdate, 30 * 60 * 1000);
    const onVis = () => {
      if (document.visibilityState === "visible" && Date.now() - (state.checkedAt ?? 0) > 5 * 60 * 1000) checkForUpdate();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(t0);
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
}
