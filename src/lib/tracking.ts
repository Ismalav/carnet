// Suivi automatique des colis (tourne dans l'app PC, toujours allumée) :
// interroge les transporteurs via le processus principal, met à jour les colis,
// crée / met à jour l'événement « 📦 Livraison » de l'Agenda et prévient des changements.
import { useEffect } from "react";
import { createPage, getSnapshot, setProp, trashPage, updatePage } from "../store/doc";
import type { DateValue } from "../store/types";
import { isDesktop } from "../store/sync";
import { getParcels, isDone, effectiveEta, parcelsMap, subscribeParcels, updateParcel, type Parcel } from "../store/parcels";
import { agendaWithType } from "./quickReminder";
import { parseYmd } from "./recurrence";
import { STATUS_LABEL } from "./carriers";

type TrackResult = Partial<Parcel> & { ok: boolean; noKey?: boolean; notFound?: boolean; permanent?: boolean; error?: string };

interface TrackingApi {
  keys: () => Promise<{ k17: string; laposte: string }>;
  setKey: (which: "k17" | "laposte", v: string) => Promise<boolean>;
  test: (which: "k17" | "laposte") => Promise<{ ok: boolean; info?: string; error?: string }>;
  track: (p: { number: string; registered17?: boolean }) => Promise<TrackResult>;
}
export const trackingApi = () => (window.carnetDesktop as any)?.tracking as TrackingApi | undefined;
const notifyNow = (d: { title: string; when?: string; source?: string; icon?: string; pageId?: string | null }) => (window.carnetDesktop as any)?.notifyNow?.(d);

export const parcelName = (p: Parcel) => p.name || `Colis ${p.carrierName && !/inconnu|détecter/.test(p.carrierName) ? p.carrierName + " " : ""}${p.number.slice(-6)}`;

export function etaText(p: Parcel) {
  const eta = effectiveEta(p);
  if (!eta) return "";
  const fmt = (s: string) => parseYmd(s).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  let t = fmt(eta.date);
  if (eta.dateTo) t = `entre ${t} et ${fmt(eta.dateTo)}`;
  if (eta.time) t += ` · ${eta.time}${eta.timeTo ? "–" + eta.timeTo : ""}`;
  return t;
}

/** Délai avant la prochaine vérification selon l'état du colis */
function interval(p: Parcel) {
  if (p.error) return 60 * 60000;
  switch (p.status) {
    case "OutForDelivery":
      return 20 * 60000;
    case "AvailableForPickup":
    case "DeliveryFailure":
      return 60 * 60000;
    case "pending":
    case "NotFound":
      return 90 * 60000;
    default:
      return 2 * 60 * 60000;
  }
}

const due = (p: Parcel, now: number) =>
  !isDone(p) &&
  (!p.lastCheck || (p.refreshRequested ?? 0) > p.lastCheck || (!p.errorPermanent && !p.error?.startsWith("Aucune clé") && now - p.lastCheck > interval(p)));

// ---------- Calendrier ----------
function eventDate(p: Parcel): DateValue | null {
  if (p.status === "Delivered") {
    const d = (p.deliveredAt || "").slice(0, 10) || effectiveEta(p)?.date;
    return d ? { start: d } : null;
  }
  const eta = effectiveEta(p);
  if (!eta) return null;
  if (eta.time) return { start: eta.date, end: eta.date, time: eta.time, endTime: eta.timeTo, remind: 30 };
  return { start: eta.date, ...(eta.dateTo ? { end: eta.dateTo } : {}), remind: 0 }; // rappel le jour même à 9 h
}

export function syncParcelEvent(p: Parcel) {
  const pages = getSnapshot().pages;
  const ev = p.eventId ? pages.get(p.eventId) : undefined;
  const alive = ev && !ev.trashed;
  if (p.archived && p.status !== "Delivered") {
    if (alive) trashPage(ev!.id);
    return;
  }
  const date = eventDate(p);
  if (!date) return;
  const delivered = p.status === "Delivered";
  if (delivered && !alive) return; // pas d'événement à créer pour un colis déjà livré
  const title = delivered ? `Livré : ${parcelName(p)}` : `Livraison : ${parcelName(p)}`;
  const icon = delivered ? "✅" : "📦";
  const { dbId, dateProp, typeProp, optId } = agendaWithType("Colis", "brown");
  if (alive) {
    if (ev!.title !== title || ev!.icon !== icon) updatePage(ev!.id, { title, icon });
    if (JSON.stringify(ev!.props?.[dateProp]) !== JSON.stringify(date)) setProp(ev!.id, dateProp, date);
    return;
  }
  const id = createPage({ parentId: dbId, title, icon: "📦", props: { [dateProp]: date, [typeProp]: optId } });
  updateParcel(p.id, { eventId: id });
}

// ---------- Vérification ----------
const NOTABLE: Record<string, { icon: string; title: string }> = {
  OutForDelivery: { icon: "🛵", title: "Ton colis arrive aujourd'hui" },
  AvailableForPickup: { icon: "🏪", title: "Colis disponible en point de retrait" },
  Delivered: { icon: "✅", title: "Colis livré" },
  DeliveryFailure: { icon: "⚠️", title: "Échec de livraison" },
  Exception: { icon: "⚠️", title: "Problème sur ton colis" },
};

let running = false;

export async function checkParcel(p: Parcel) {
  const api = trackingApi();
  if (!api) return;
  const r = await api.track({ number: p.number, registered17: p.registered17 });
  const now = Date.now();
  const fresh = parcelsMap.get(p.id);
  if (!fresh) return; // supprimé entre-temps
  if (!r.ok) {
    updateParcel(p.id, {
      lastCheck: now,
      error: r.error || "Erreur",
      errorPermanent: !!r.permanent || !!r.noKey,
      carrierId: r.carrierId ?? fresh.carrierId,
      carrierName: fresh.carrierName || r.carrierName,
      ...(r.registered17 !== undefined ? { registered17: r.registered17 } : {}),
      ...(r.noKey ? { status: fresh.status } : {}),
    });
    return;
  }
  const patch: Partial<Parcel> = {
    lastCheck: now,
    error: null,
    errorPermanent: false,
    status: r.status ?? fresh.status,
    statusText: r.statusText,
    events: r.events?.length ? r.events : fresh.events,
    eta: r.eta ?? fresh.eta ?? null, // on garde la dernière date connue si le transporteur ne la redonne pas
    deliveredAt: r.deliveredAt ?? null,
    source: r.source ?? null,
    carrierId: r.carrierId ?? fresh.carrierId,
    carrierName: r.carrierName || fresh.carrierName,
    ...(r.registered17 !== undefined ? { registered17: r.registered17 } : {}),
  };
  updateParcel(p.id, patch);
  const next = parcelsMap.get(p.id)!;

  // Alertes (pas lors de la toute première vérification)
  if (fresh.lastCheck) {
    const name = parcelName(next);
    if (next.status !== fresh.status && NOTABLE[next.status]) {
      const n = NOTABLE[next.status];
      notifyNow({ icon: n.icon, title: `${n.title} : ${name}`, when: next.events[0]?.text || STATUS_LABEL[next.status], source: next.carrierName || "Colis" });
    } else if (next.eta?.date && next.eta.date !== fresh.eta?.date && !next.manualEta) {
      notifyNow({
        icon: "📅",
        title: `${fresh.eta ? "Nouvelle date de livraison" : "Date de livraison connue"} : ${name}`,
        when: `Livraison prévue ${etaText(next)} — ajoutée au calendrier`,
        source: next.carrierName || "Colis",
      });
    }
  }
}

async function runDue() {
  if (running) return;
  running = true;
  try {
    const now = Date.now();
    for (const p of getParcels().filter((x) => due(x, now))) {
      await checkParcel(p);
      await new Promise((r) => setTimeout(r, 700)); // limite de débit des API
    }
  } finally {
    running = false;
  }
}

/** À monter une fois dans l'app (seul le PC fait le suivi, pour éviter les doublons) */
export function useParcelTracking() {
  useEffect(() => {
    if (!isDesktop || !trackingApi()) return;
    let t: any;
    const soon = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        runDue();
        getParcels().forEach(syncParcelEvent);
      }, 1500);
    };
    soon();
    const unsub = subscribeParcels(soon);
    const iv = setInterval(runDue, 60000);
    const onKeys = () => {
      // nouvelle clé : on revérifie les colis en erreur
      getParcels()
        .filter((p) => p.error && !isDone(p))
        .forEach((p) => updateParcel(p.id, { refreshRequested: Date.now() }));
    };
    window.addEventListener("carnet:tracking-keys", onKeys);
    return () => {
      clearTimeout(t);
      clearInterval(iv);
      unsub();
      window.removeEventListener("carnet:tracking-keys", onKeys);
    };
  }, []);
}
