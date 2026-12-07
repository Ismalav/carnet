// Rappels rapides : « appeler maman dans 20 min », « sortir le linge à 18h », « demain 9h dentiste »…
// Un rappel rapide est un événement de l'Agenda (type « Rappel ») avec une alerte à l'heure pile.
import { createPage, getOrCreateAgenda, getSnapshot, setProp, trashPage, uid, updateSchema } from "../store/doc";
import type { DateValue, PropDef } from "../store/types";
import { dateOf } from "../db/props";
import { addDays, ymd } from "./recurrence";

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Arrondit à la minute suivante (un rappel « dans 10 min » ne doit jamais sonner en avance) */
export function ceilMinute(ms: number) {
  const d = new Date(ms);
  if (d.getSeconds() || d.getMilliseconds()) d.setMinutes(d.getMinutes() + 1, 0, 0);
  return d;
}

export interface Parsed {
  title: string;
  at: Date | null;
}

/** Comprend l'heure écrite dans le texte et la retire du titre */
export function parseQuick(text: string, now = new Date()): Parsed {
  let t = " " + text + " ";
  let at: Date | null = null;
  let dayOffset: number | null = null;
  let time: [number, number] | null = null;

  const take = (re: RegExp) => {
    const m = t.match(re);
    if (m) t = t.replace(m[0], " ");
    return m;
  };

  // « dans 20 min », « dans 1h30 », « dans 2 heures », « dans une heure », « dans 1/4 d'heure »
  let m = take(/\s(?:dans|d'ici)\s+(\d+)\s*h\s*(\d{1,2})\b/i);
  if (m) at = ceilMinute(now.getTime() + (+m[1] * 60 + +m[2]) * 60000);
  if (!at && (m = take(/\s(?:dans|d'ici)\s+(\d+|une?|un quart d'|une demi-?|1\/4 d')\s*(minutes?|mins?|mn|m|heures?|h)\b/i))) {
    const word = m[1].toLowerCase();
    const n = /^\d+$/.test(word) ? +word : /quart|1\/4/.test(word) ? 0.25 : /demi/.test(word) ? 0.5 : 1;
    const unit = /^h/i.test(m[2]) ? 60 : 1;
    at = ceilMinute(now.getTime() + n * unit * 60000);
  }
  if (!at && take(/\s(?:dans|d'ici)\s+(?:un quart d'heure|1\/4 d'heure)\b/i)) at = ceilMinute(now.getTime() + 15 * 60000);
  if (!at && take(/\s(?:dans|d'ici)\s+une demi-?heure\b/i)) at = ceilMinute(now.getTime() + 30 * 60000);

  if (!at) {
    // Jour
    if (take(/\saprès[- ]demain\b/i)) dayOffset = 2;
    else if (take(/\sdemain\b/i)) dayOffset = 1;
    else if (take(/\saujourd'hui\b/i)) dayOffset = 0;
    // Moment de la journée
    if (take(/\sce soir\b/i) || take(/\sdemain soir\b/i)) time = [20, 0];
    else if (take(/\sce midi\b/i) || take(/\s(?:à |a )?midi\b/i)) time = [12, 0];
    else if (take(/\scet après-midi\b/i)) time = [14, 0];
    else if (take(/\sdemain matin\b/i) || take(/\sce matin\b/i) || take(/\sle matin\b/i)) time = [9, 0];
    // Heure : « à 18h », « 18h30 », « 9:15 », « vers 7h »
    const hm = take(/\s(?:à|a|vers|pour)?\s*(\d{1,2})\s*(?:h|:)\s*(\d{2})?(?=\s|$|[.,!?])/i);
    if (hm && +hm[1] < 24 && (!hm[2] || +hm[2] < 60)) time = [+hm[1], hm[2] ? +hm[2] : 0];

    if (time || dayOffset !== null) {
      const [h, mi] = time ?? [9, 0];
      const d = new Date(now);
      d.setHours(h, mi, 0, 0);
      if (dayOffset) d.setDate(d.getDate() + dayOffset);
      // Heure déjà passée aujourd'hui → demain
      else if (dayOffset === null && d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
      at = d;
    }
  }

  const title = t
    .replace(/\s+/g, " ")
    .replace(/\s(?:à|a|de|pour|vers)\s*$/i, "")
    .replace(/^\s*(?:me rappeler de|rappelle[- ]moi de|rappel\s*:?)\s+/i, "")
    .trim();
  return { title: title ? title[0].toUpperCase() + title.slice(1) : "", at };
}

/** Préréglages proposés */
export function presets(now = new Date()): { label: string; at: Date }[] {
  const list = [
    { label: "10 min", at: ceilMinute(now.getTime() + 10 * 60000) },
    { label: "30 min", at: ceilMinute(now.getTime() + 30 * 60000) },
    { label: "1 h", at: ceilMinute(now.getTime() + 60 * 60000) },
    { label: "2 h", at: ceilMinute(now.getTime() + 120 * 60000) },
  ];
  const at = (h: number, dayOff = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOff);
    d.setHours(h, 0, 0, 0);
    return d;
  };
  if (now.getHours() < 12) list.push({ label: "Ce midi", at: at(12) });
  if (now.getHours() < 18) list.push({ label: "Ce soir 18 h", at: at(18) });
  else if (now.getHours() < 20) list.push({ label: "Ce soir 20 h", at: at(20) });
  list.push({ label: "Demain 9 h", at: at(9, 1) });
  return list;
}

export function whenText(d: Date, now = new Date()) {
  const day = ymd(d);
  const today = ymd(now);
  const dayTxt =
    day === today
      ? "aujourd'hui"
      : day === addDays(today, 1)
      ? "demain"
      : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const min = Math.floor((d.getTime() - now.getTime()) / 60000);
  const rel = min < 60 ? `dans ${Math.max(min, 1)} min` : min < 24 * 60 ? `dans ${Math.floor(min / 60)} h${min % 60 ? " " + pad(min % 60) : ""}` : "";
  const hour = `${d.getHours()} h${d.getMinutes() ? " " + pad(d.getMinutes()) : ""}`;
  return `${dayTxt[0].toUpperCase() + dayTxt.slice(1)} à ${hour}${rel ? ` (${rel})` : ""}`;
}

/** Agenda + propriété « Type » avec l'option « Rappel » (créées si besoin) */
function agendaWithReminderType() {
  const { dbId, dateProp } = getOrCreateAgenda();
  const db = getSnapshot().pages.get(dbId)!;
  let type = db.schema?.find((p) => p.type === "select" && p.name === "Type");
  let opt = type?.options?.find((o) => o.name === "Rappel");
  if (!type || !opt) {
    const optId = uid(6);
    const typeId = type?.id ?? uid(6);
    updateSchema(dbId, (s: PropDef[]) => {
      if (!s.some((p) => p.id === typeId)) return [...s, { id: typeId, name: "Type", type: "select", options: [{ id: optId, name: "Rappel", color: "red" }] }];
      return s.map((p) => (p.id === typeId ? { ...p, options: [...(p.options ?? []), { id: optId, name: "Rappel", color: "red" }] } : p));
    });
    return { dbId, dateProp, typeProp: typeId, optId };
  }
  return { dbId, dateProp, typeProp: type.id, optId: opt.id };
}

export function createQuickReminder(title: string, at: Date) {
  const { dbId, dateProp, typeProp, optId } = agendaWithReminderType();
  const date: DateValue = { start: ymd(at), time: hhmm(at), remind: 0 };
  return createPage({ parentId: dbId, title: title.trim() || "Rappel", icon: "⏰", props: { [dateProp]: date, [typeProp]: optId } });
}

/** Annule un rappel : supprime un rappel rapide, ou retire juste l'alerte d'un événement normal */
export function cancelReminder(pageId: string) {
  const page = getSnapshot().pages.get(pageId);
  if (!page) return;
  const db = page.parentId ? getSnapshot().pages.get(page.parentId) : undefined;
  if (page.icon === "⏰") return trashPage(pageId);
  for (const p of db?.schema ?? []) {
    if (p.type !== "date") continue;
    const d = dateOf(page.props?.[p.id]);
    if (d?.remind !== undefined) {
      const { remind, ...rest } = d;
      setProp(pageId, p.id, rest);
    }
  }
}
