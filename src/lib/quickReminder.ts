// Rappels rapides : « appeler maman dans 20 min », « sortir le linge à 18h », « demain 9h dentiste »…
// Un rappel rapide est un événement de l'Agenda (type « Rappel ») avec une alerte à l'heure pile.
import { createPage, getOrCreateAgenda, getSnapshot, setProp, trashPage, uid, updateSchema } from "../store/doc";
import type { DateValue, PropDef } from "../store/types";
import { dateOf } from "../db/props";
import { ymd } from "./recurrence";

export { ceilMinute, parseQuick, presets, whenText } from "./timeParse";
export type { Parsed } from "./timeParse";
import { hhmm } from "./timeParse";

/** Agenda + propriété « Type » avec l'option demandée (« Rappel », « Colis »…), créées si besoin */
export function agendaWithType(optName: string, color: "red" | "brown" | "blue" | "green" | "orange" = "red") {
  const { dbId, dateProp } = getOrCreateAgenda();
  const db = getSnapshot().pages.get(dbId)!;
  const type = db.schema?.find((p) => p.type === "select" && p.name === "Type");
  const opt = type?.options?.find((o) => o.name === optName);
  if (!type || !opt) {
    const optId = uid(6);
    const typeId = type?.id ?? uid(6);
    updateSchema(dbId, (s: PropDef[]) => {
      if (!s.some((p) => p.id === typeId)) return [...s, { id: typeId, name: "Type", type: "select", options: [{ id: optId, name: optName, color }] }];
      return s.map((p) => (p.id === typeId ? { ...p, options: [...(p.options ?? []), { id: optId, name: optName, color }] } : p));
    });
    return { dbId, dateProp, typeProp: typeId, optId };
  }
  return { dbId, dateProp, typeProp: type.id, optId: opt.id };
}

export function createQuickReminder(title: string, at: Date) {
  const { dbId, dateProp, typeProp, optId } = agendaWithType("Rappel", "red");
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
