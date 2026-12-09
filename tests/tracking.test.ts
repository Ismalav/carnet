import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { detectCarrier as detectTs } from "../src/lib/carriers";

const require = createRequire(import.meta.url);
const t = require("../electron/tracking.cjs");

describe("17TRACK (format de la documentation v2.4)", () => {
  const info = {
    latest_status: { status: "InTransit" },
    time_metrics: { estimated_delivery_date: { source: "Official", from: "2026-12-10T00:00:00+01:00", to: "2026-12-10T00:00:00+01:00" } },
    tracking: {
      providers: [
        {
          provider: { name: "Colissimo" },
          events: [
            { time_iso: "2026-12-07T18:00:00+01:00", description: "Pris en charge", location: "Paris" },
            // fuseau différent : doit quand même être trié comme le plus récent
            { time_iso: "2026-12-08T08:30:00Z", description: "Arrived", description_translation: { description: "Arrivé au centre" }, address: { city: "Lyon", country: "FR" } },
          ],
        },
      ],
    },
  };
  it("statut, date prévue, transporteur", () => {
    const r = t.normalize17(info);
    expect(r.status).toBe("InTransit");
    expect(r.eta).toEqual({ date: "2026-12-10", source: "transporteur" });
    expect(r.carrierName).toBe("Colissimo");
  });
  it("événements triés du plus récent au plus ancien, traduits", () => {
    const r = t.normalize17(info);
    expect(r.events[0]).toMatchObject({ text: "Arrivé au centre", location: "Lyon, FR" });
  });
  it("créneau horaire", () => {
    const r = t.normalize17({ latest_status: { status: "OutForDelivery" }, time_metrics: { estimated_delivery_date: { from: "2026-12-10T14:00:00+01:00", to: "2026-12-10T16:00:00+01:00" } } });
    expect(r.eta).toMatchObject({ date: "2026-12-10", time: "14:00", timeTo: "16:00" });
  });
  it("pas encore d'information", () => {
    expect(t.normalize17(null).status).toBe("pending");
  });
});

describe("La Poste", () => {
  const ev = (label: string) => ({ shipment: { event: [{ label, date: "2026-12-11T08:00:00+01:00" }] } });
  it.each([
    ["Votre colis est pris en charge par La Poste", "InTransit"],
    ["Votre colis est en cours de livraison", "OutForDelivery"],
    ["Votre colis est disponible dans votre point de retrait", "AvailableForPickup"],
    ["Votre colis est livré", "Delivered"],
    ["Votre colis n'a pas pu être livré, destinataire absent", "DeliveryFailure"],
  ])("%s → %s", (label, status) => {
    expect(t.normalizeLaPoste(ev(label)).status).toBe(status);
  });
  it("date prévue", () => {
    const r = t.normalizeLaPoste({ shipment: { estimDate: "2026-12-11T00:00:00+01:00", event: [{ label: "En cours d'acheminement", date: "2026-12-08T06:00:00+01:00" }] } });
    expect(r.eta?.date).toBe("2026-12-11");
  });
});

describe("détection du transporteur", () => {
  const nums: [string, string][] = [
    ["6A12345678901", "laposte"],
    ["9L12345678901", "laposte"],
    ["XS123456785FR", "laposte"],
    ["1Z999AA10123456784", "ups"],
    ["TBA123456789012", "amazon"],
    ["12345678", "mondialrelay"],
    ["09445440012345", "dpd"],
    ["LP00123456789012", "cainiao"],
  ];
  it.each(nums)("%s → %s", (n, id) => {
    expect(t.detectCarrier(n).id).toBe(id);
    expect(detectTs(n).id).toBe(id); // l'app et le PC doivent être d'accord
  });
});
