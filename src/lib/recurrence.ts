// Répétitions et rappels des dates
import type { DateValue, Repeat } from "../store/types";

export const REPEAT_LABELS: Record<Repeat, string> = {
  daily: "Tous les jours",
  weekdays: "Du lundi au vendredi",
  weekly: "Toutes les semaines",
  biweekly: "Toutes les 2 semaines",
  monthly: "Tous les mois",
  yearly: "Tous les ans",
};

/** Rappels proposés (minutes avant). Pour une journée entière, la base est 9 h le jour même. */
export const REMIND_TIMED: [number, string][] = [
  [0, "À l'heure de début"],
  [5, "5 min avant"],
  [10, "10 min avant"],
  [15, "15 min avant"],
  [30, "30 min avant"],
  [60, "1 h avant"],
  [120, "2 h avant"],
  [1440, "1 jour avant"],
  [2880, "2 jours avant"],
  [10080, "1 semaine avant"],
];
export const REMIND_ALLDAY: [number, string][] = [
  [0, "Le jour même à 9 h"],
  [1440, "La veille à 9 h"],
  [2880, "2 jours avant à 9 h"],
  [10080, "1 semaine avant à 9 h"],
];

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s: string, n: number) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const diffDays = (a: string, b: string) => Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86400000);

function addMonthsClamped(s: string, n: number) {
  const d = parseYmd(s);
  const day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return ymd(t);
}

export interface Occurrence {
  start: string;
  end: string;
}

/** Toutes les occurrences d'une date qui touchent l'intervalle [from, to] */
export function expand(d: DateValue, from: string, to: string): Occurrence[] {
  const dur = d.end && d.end > d.start ? diffDays(d.start, d.end) : 0;
  const out: Occurrence[] = [];
  const push = (s: string) => {
    const e = addDays(s, dur);
    if (e >= from && s <= to && !d.skip?.includes(s)) out.push({ start: s, end: e });
  };
  if (!d.repeat) {
    push(d.start);
    return out;
  }
  const limit = d.until && d.until < to ? d.until : to;
  const lookFrom = addDays(from, -dur);

  if (d.repeat === "weekdays") {
    let cur = d.start > lookFrom ? d.start : lookFrom;
    for (let i = 0; cur <= limit && i < 1000; i++, cur = addDays(cur, 1)) {
      const wd = parseYmd(cur).getDay();
      if (wd !== 0 && wd !== 6) push(cur);
    }
    return out;
  }

  const step = (i: number) => {
    switch (d.repeat) {
      case "daily":
        return addDays(d.start, i);
      case "weekly":
        return addDays(d.start, 7 * i);
      case "biweekly":
        return addDays(d.start, 14 * i);
      case "monthly":
        return addMonthsClamped(d.start, i);
      default:
        return addMonthsClamped(d.start, 12 * i);
    }
  };
  // On saute directement près du début de l'intervalle
  const gap = Math.max(0, diffDays(d.start, lookFrom));
  const period = d.repeat === "daily" ? 1 : d.repeat === "weekly" ? 7 : d.repeat === "biweekly" ? 14 : d.repeat === "monthly" ? 30.4 : 365.2;
  let i = Math.max(0, Math.floor(gap / period) - 1);
  for (let guard = 0; guard < 1000; guard++, i++) {
    const s = step(i);
    if (s > limit) break;
    push(s);
  }
  return out;
}

/** Heure de début réelle (ms) d'une occurrence ; 9 h pour une journée entière */
export function occurrenceStartMs(day: string, time?: string) {
  const d = parseYmd(day);
  const [h, m] = (time ?? "09:00").split(":").map(Number);
  d.setHours(h, m || 0, 0, 0);
  return d.getTime();
}

export function remindLabel(d: DateValue) {
  if (d.remind === undefined) return "";
  const list = d.time ? REMIND_TIMED : REMIND_ALLDAY;
  return list.find(([m]) => m === d.remind)?.[1] ?? `${d.remind} min avant`;
}
