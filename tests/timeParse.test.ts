import { describe, expect, it } from "vitest";
import { ceilMinute, parseQuick, whenText } from "../src/lib/timeParse";

// Mardi 8 décembre 2026, 14:20:30 (heure locale)
const NOW = new Date(2026, 11, 8, 14, 20, 30);
const hm = (d: Date | null) => (d ? `${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` : null);

describe("parseQuick (rappel rapide)", () => {
  const cases: [string, string, string | null][] = [
    ["appeler maman dans 20 min", "Appeler maman", "8/12 14:41"],
    ["réunion dans 1h30", "Réunion", "8/12 15:51"],
    ["boire de l'eau dans une heure", "Boire de l'eau", "8/12 15:21"],
    ["pause dans un quart d'heure", "Pause", "8/12 14:36"],
    ["sortir le linge à 18h", "Sortir le linge", "8/12 18:00"],
    ["dentiste demain 9h30", "Dentiste", "9/12 9:30"],
    ["sport à 8h", "Sport", "9/12 8:00"], // 8 h déjà passée → demain
    ["acheter du pain ce soir", "Acheter du pain", "8/12 20:00"],
    ["rdv après-demain à 14h", "Rdv", "10/12 14:00"],
    ["me rappeler de payer le loyer demain", "Payer le loyer", "9/12 9:00"],
    ["juste un texte", "Juste un texte", null],
  ];
  for (const [text, title, at] of cases)
    it(text, () => {
      const r = parseQuick(text, NOW);
      expect(r.title).toBe(title);
      expect(hm(r.at)).toBe(at);
    });
  it("ne prend pas une heure invalide", () => {
    expect(parseQuick("truc à 27h", NOW).at).toBeNull();
  });
});

describe("affichage", () => {
  it("ceilMinute arrondit à la minute suivante", () => {
    expect(hm(ceilMinute(NOW.getTime()))).toBe("8/12 14:21");
    expect(hm(ceilMinute(new Date(2026, 11, 8, 14, 21, 0).getTime()))).toBe("8/12 14:21");
  });
  it("whenText", () => {
    expect(whenText(new Date(2026, 11, 8, 14, 41), NOW)).toBe("Aujourd'hui à 14 h 41 (dans 20 min)");
    expect(whenText(new Date(2026, 11, 9, 9, 0), NOW)).toBe("Demain à 9 h (dans 18 h 39)");
  });
});
