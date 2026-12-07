// Calcule les rappels à venir et les confie au PC (fenêtres Carnet) ou au téléphone (notifications Android).
import { useEffect } from "react";
import type { PageData } from "../store/types";
import { displayTitle, getSnapshot, isInTrash, subscribe } from "../store/doc";
import { dateOf } from "../db/props";
import { addDays, expand, occurrenceStartMs, parseYmd, ymd } from "./recurrence";
import { isDesktop, isNative } from "../store/sync";
import { getPrefs, useIsDark } from "./prefs";
import { navigate } from "./router";

export interface Reminder {
  key: string;
  at: number; // moment du rappel (ms)
  startAt: number; // début de l'événement (ms)
  pageId: string;
  title: string;
  when: string; // « Aujourd'hui · 14:00–15:00 »
  source: string; // nom de la base
  icon: string;
}

function whenLabel(day: string, time?: string, endTime?: string) {
  const today = ymd(new Date());
  const tomorrow = addDays(today, 1);
  const d =
    day === today
      ? "Aujourd'hui"
      : day === tomorrow
      ? "Demain"
      : parseYmd(day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  if (!time) return `${d} · toute la journée`;
  return `${d} · ${time}${endTime ? "–" + endTime : ""}`;
}

/** Rappels dont l'heure tombe entre fromMs et toMs */
export function computeReminders(pages: Map<string, PageData>, fromMs: number, toMs: number): Reminder[] {
  const out: Reminder[] = [];
  const from = ymd(new Date(fromMs));
  // un rappel peut être jusqu'à 1 semaine avant l'événement
  const to = addDays(ymd(new Date(toMs)), 8);
  pages.forEach((db) => {
    if (db.kind !== "database" || isInTrash(pages, db.id)) return;
    const dateProps = (db.schema ?? []).filter((p) => p.type === "date");
    if (!dateProps.length) return;
    pages.forEach((row) => {
      if (row.parentId !== db.id || row.trashed) return;
      for (const prop of dateProps) {
        const d = dateOf(row.props?.[prop.id]);
        if (!d || d.remind === undefined) continue;
        for (const occ of expand(d, from, to)) {
          const startAt = occurrenceStartMs(occ.start, d.time);
          const at = startAt - d.remind * 60000;
          if (at < fromMs || at > toMs) continue;
          out.push({
            key: `${row.id}:${prop.id}:${occ.start}:${d.time ?? ""}:${d.remind}`,
            at,
            startAt,
            pageId: row.id,
            title: displayTitle(row),
            when: whenLabel(occ.start, d.time, d.endTime),
            source: displayTitle(db),
            icon: row.icon || db.icon || "📅",
          });
        }
      }
    });
  });
  return out.sort((a, b) => a.at - b.at);
}

// ---------- Envoi au PC / téléphone ----------
type DesktopApi = {
  setReminders?: (list: Reminder[], opts: { sound: boolean; theme: string }) => void;
  onOpenPage?: (cb: (id: string) => void) => void;
  testNotification?: (opts: { sound: boolean; theme: string }) => void;
};
const desktop = () => window.carnetDesktop as unknown as DesktopApi;

let lastSig = "";

async function pushNative(list: Reminder[]) {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== "granted") return;
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  if (!list.length) return;
  await LocalNotifications.schedule({
    notifications: list.slice(0, 60).map((r) => ({
      id: hashId(r.key),
      title: `${r.icon} ${r.title}`,
      body: `${r.when} — ${r.source}`,
      largeBody: `${r.when}\n${r.source}`,
      schedule: { at: new Date(r.at), allowWhileIdle: true },
      channelId: "carnet-rappels",
      smallIcon: "ic_stat_carnet",
      iconColor: "#2383E2",
      extra: { pageId: r.pageId },
      autoCancel: true,
    })),
  });
}

function hashId(s: string) {
  let h = 0;
  for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return Math.abs(h) % 2000000000;
}

export function notifPrefs() {
  const p = getPrefs();
  return { enabled: p.notifEnabled !== false, sound: p.notifSound !== false };
}

function sync(theme: string) {
  const { enabled, sound } = notifPrefs();
  const now = Date.now();
  // PC : 10 min de rattrapage (ordinateur en veille) + 2 jours à l'avance ; téléphone : 14 jours
  const list = enabled ? computeReminders(getSnapshot().pages, now - (isDesktop ? 10 * 60000 : 0), now + (isDesktop ? 2 : 14) * 86400000) : [];
  const sig = JSON.stringify([list.map((r) => r.key + r.title + r.when), sound, theme]);
  if (sig === lastSig) return;
  lastSig = sig;
  if (isDesktop) desktop().setReminders?.(list, { sound, theme });
  else if (isNative) pushNative(list).catch(() => (lastSig = ""));
}

export async function ensureNativeSetup(ask: boolean) {
  if (!isNative) return "unsupported";
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  let perm = await LocalNotifications.checkPermissions();
  if (perm.display !== "granted" && ask) perm = await LocalNotifications.requestPermissions();
  try {
    await LocalNotifications.createChannel({
      id: "carnet-rappels",
      name: "Rappels Carnet",
      description: "Rappels des événements du calendrier",
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: "#2383E2",
    });
  } catch {}
  lastSig = "";
  return perm.display;
}

export function testNotification() {
  const { sound } = notifPrefs();
  const theme = document.documentElement.dataset.theme ?? "light";
  if (isDesktop) return desktop().testNotification?.({ sound, theme });
  if (isNative)
    import("@capacitor/local-notifications").then(({ LocalNotifications }) =>
      LocalNotifications.schedule({
        notifications: [
          {
            id: 1,
            title: "🔔 Rappel de test",
            body: "Les rappels de Carnet fonctionnent !",
            schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true },
            channelId: "carnet-rappels",
            smallIcon: "ic_stat_carnet",
            iconColor: "#2383E2",
          },
        ],
      })
    );
}

/** À monter une fois dans l'app */
export function useReminderSync() {
  const dark = useIsDark();
  useEffect(() => {
    if (!isDesktop && !isNative) return;
    const theme = dark ? "dark" : "light";
    let t: any;
    const schedule = () => {
      clearTimeout(t);
      t = setTimeout(() => sync(theme), 1500);
    };
    lastSig = "";
    schedule();
    const unsub = subscribe(schedule);
    const iv = setInterval(() => sync(theme), 15 * 60000); // fait avancer la fenêtre de calcul
    const onPrefs = () => schedule();
    window.addEventListener("carnet:notif-prefs", onPrefs);
    return () => {
      clearTimeout(t);
      clearInterval(iv);
      unsub();
      window.removeEventListener("carnet:notif-prefs", onPrefs);
    };
  }, [dark]);

  useEffect(() => {
    if (isDesktop) desktop().onOpenPage?.((id) => navigate(id));
    if (isNative) {
      ensureNativeSetup(false);
      let handle: { remove: () => void } | undefined;
      import("@capacitor/local-notifications").then(({ LocalNotifications }) =>
        LocalNotifications.addListener("localNotificationActionPerformed", (a) => {
          const id = a.notification.extra?.pageId;
          if (id) navigate(id);
        }).then((h) => (handle = h))
      );
      return () => handle?.remove();
    }
  }, []);
}
