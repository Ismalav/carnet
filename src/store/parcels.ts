// Colis suivis : stockés dans le document partagé (synchronisés PC ↔ téléphone).
import { useSyncExternalStore } from "react";
import { ydoc, uid } from "./doc";

export type ParcelStatus =
  | "pending"
  | "NotFound"
  | "InfoReceived"
  | "InTransit"
  | "OutForDelivery"
  | "AvailableForPickup"
  | "Delivered"
  | "DeliveryFailure"
  | "Exception"
  | "Expired";

export interface ParcelEvent {
  date: string | null;
  text: string;
  location?: string;
}

export interface Eta {
  date: string; // AAAA-MM-JJ
  dateTo?: string;
  time?: string; // HH:MM
  timeTo?: string;
  source?: string | null;
}

export interface Parcel {
  id: string;
  number: string;
  name: string;
  carrierId?: string;
  carrierName?: string;
  status: ParcelStatus;
  statusText?: string;
  events: ParcelEvent[];
  eta?: Eta | null; // date trouvée par le suivi
  manualEta?: string | null; // date saisie à la main (AAAA-MM-JJ)
  deliveredAt?: string | null;
  source?: "17track" | "laposte" | null;
  registered17?: boolean;
  eventId?: string | null; // événement de l'Agenda
  createdAt: number;
  updatedAt: number;
  lastCheck?: number;
  refreshRequested?: number;
  error?: string | null;
  errorPermanent?: boolean; // erreur qui ne se corrigera pas toute seule
  archived?: boolean;
}

export const parcelsMap = ydoc.getMap<Parcel>("parcels");

let cache: Parcel[] = [];
let dirty = true;
const ls = new Set<() => void>();
parcelsMap.observe(() => {
  dirty = true;
  ls.forEach((l) => l());
});

export function getParcels(): Parcel[] {
  if (dirty) {
    cache = [...parcelsMap.values()].sort((a, b) => b.createdAt - a.createdAt);
    dirty = false;
  }
  return cache;
}

export function useParcels() {
  return useSyncExternalStore(
    (l) => {
      ls.add(l);
      return () => ls.delete(l);
    },
    getParcels
  );
}

export function subscribeParcels(l: () => void) {
  ls.add(l);
  return () => ls.delete(l);
}

export const cleanNumber = (n: string) => n.replace(/\s+/g, "").toUpperCase();

export function addParcel(number: string, name: string, manualEta?: string | null, carrier?: { id: string; name: string }): string {
  const num = cleanNumber(number);
  const existing = getParcels().find((p) => p.number === num);
  if (existing) {
    updateParcel(existing.id, { archived: false, refreshRequested: Date.now(), ...(name ? { name } : {}) });
    return existing.id;
  }
  const id = uid();
  const now = Date.now();
  parcelsMap.set(id, {
    id,
    number: num,
    name: name.trim(),
    carrierId: carrier?.id,
    carrierName: carrier?.name,
    status: "pending",
    events: [],
    manualEta: manualEta || null,
    createdAt: now,
    updatedAt: now,
    refreshRequested: now,
  });
  return id;
}

export function updateParcel(id: string, patch: Partial<Parcel>) {
  const p = parcelsMap.get(id);
  if (!p) return;
  parcelsMap.set(id, { ...p, ...patch, updatedAt: Date.now() });
}

export function removeParcel(id: string) {
  parcelsMap.delete(id);
}

export const isDone = (p: Parcel) => p.status === "Delivered" || p.status === "Expired" || !!p.archived;

/** Date de livraison retenue : celle saisie à la main, sinon celle du transporteur */
export function effectiveEta(p: Parcel): Eta | null {
  if (p.manualEta) return { date: p.manualEta, source: "toi" };
  return p.eta ?? null;
}
