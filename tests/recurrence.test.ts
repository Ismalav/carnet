import { describe, expect, it } from "vitest";
import { addDays, diffDays, expand, occurrenceStartMs, remindLabel } from "../src/lib/recurrence";

const starts = (o: { start: string }[]) => o.map((x) => x.start);

describe("expand (répétitions)", () => {
  it("date simple : présente seulement si dans l'intervalle", () => {
    expect(starts(expand({ start: "2026-12-10" }, "2026-12-01", "2026-12-31"))).toEqual(["2026-12-10"]);
    expect(expand({ start: "2026-11-10" }, "2026-12-01", "2026-12-31")).toEqual([]);
  });
  it("événement sur plusieurs jours qui commence avant l'intervalle", () => {
    expect(expand({ start: "2026-11-29", end: "2026-12-02" }, "2026-12-01", "2026-12-31")).toEqual([{ start: "2026-11-29", end: "2026-12-02" }]);
  });
  it("tous les jours, avec date de fin et jours sautés", () => {
    const r = expand({ start: "2026-12-01", repeat: "daily", until: "2026-12-05", skip: ["2026-12-03"] }, "2026-11-01", "2026-12-31");
    expect(starts(r)).toEqual(["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-05"]);
  });
  it("du lundi au vendredi", () => {
    // 2026-12-07 est un lundi
    const r = expand({ start: "2026-12-07", repeat: "weekdays" }, "2026-12-07", "2026-12-13");
    expect(starts(r)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
  });
  it("toutes les semaines / 2 semaines, longtemps après le début", () => {
    expect(starts(expand({ start: "2024-01-03", repeat: "weekly" }, "2026-12-01", "2026-12-14"))).toEqual(["2026-12-02", "2026-12-09"]);
    expect(starts(expand({ start: "2026-11-04", repeat: "biweekly" }, "2026-12-01", "2026-12-31"))).toEqual(["2026-12-02", "2026-12-16", "2026-12-30"]);
  });
  it("tous les mois : le 31 devient le dernier jour des mois courts", () => {
    const r = expand({ start: "2027-01-31", repeat: "monthly" }, "2027-01-01", "2027-04-30");
    expect(starts(r)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
  it("tous les ans : 29 février", () => {
    expect(starts(expand({ start: "2024-02-29", repeat: "yearly" }, "2027-01-01", "2028-12-31"))).toEqual(["2027-02-28", "2028-02-29"]);
  });
});

describe("dates", () => {
  it("addDays / diffDays traversent les changements d'heure", () => {
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(diffDays("2026-03-28", "2026-03-30")).toBe(2);
  });
  it("heure de début : 9 h pour une journée entière", () => {
    expect(new Date(occurrenceStartMs("2026-12-10")).getHours()).toBe(9);
    const d = new Date(occurrenceStartMs("2026-12-10", "14:30"));
    expect([d.getHours(), d.getMinutes()]).toEqual([14, 30]);
  });
  it("libellé du rappel", () => {
    expect(remindLabel({ start: "x", time: "10:00", remind: 10 })).toBe("10 min avant");
    expect(remindLabel({ start: "x", remind: 1440 })).toBe("La veille à 9 h");
  });
});
