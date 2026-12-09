import { describe, expect, it } from "vitest";
import { pairingUrl, parsePairing } from "../src/lib/pairingParse";

describe("QR code d'appairage", () => {
  it("aller-retour : le QR du PC est relu par le téléphone", () => {
    const url = pairingUrl(["192.168.1.12", "100.64.0.3"], 4848, "ABCD2345");
    expect(url).toBe("http://192.168.1.12:4848/pair#t=ABCD2345&a=100.64.0.3:4848");
    expect(parsePairing(url)).toEqual({ servers: ["192.168.1.12:4848", "100.64.0.3:4848"], token: "ABCD2345" });
  });
  it("lien carnet:// (page ouverte par l'appareil photo)", () => {
    expect(parsePairing("carnet://pair?s=192.168.1.12%3A4848&t=abcd2345")).toEqual({ servers: ["192.168.1.12:4848"], token: "ABCD2345" });
  });
  it("refuse les autres QR codes", () => {
    expect(parsePairing("https://example.com/")).toBeNull();
    expect(parsePairing("bonjour")).toBeNull();
    expect(parsePairing("http://192.168.1.12:4848/pair")).toBeNull(); // sans code
  });
});
