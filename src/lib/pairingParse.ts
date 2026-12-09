// Contenu du QR code d'appairage (fonctions pures, testées dans tests/pairing.test.ts)
export interface Pairing {
  servers: string[]; // ip:port, par ordre de préférence
  token: string;
}

export function pairingUrl(addresses: string[], port: number, token: string) {
  const [first, ...rest] = addresses;
  const alt = rest.map((a) => `${a}:${port}`).join(",");
  return `http://${first}:${port}/pair#t=${token}${alt ? "&a=" + alt : ""}`;
}

/** Lit le contenu d'un QR code ou d'un lien carnet:// ; null si ce n'est pas un QR Carnet */
export function parsePairing(text: string): Pairing | null {
  try {
    const u = new URL(text.trim());
    let main: string | null = null;
    let params: URLSearchParams;
    if (u.protocol === "carnet:") {
      // carnet://pair?s=...  (selon le navigateur, « pair » est l'hôte ou le chemin)
      params = new URLSearchParams(u.search);
      main = params.get("s");
    } else if ((u.protocol === "http:" || u.protocol === "https:") && u.pathname.replace(/\/+$/, "") === "/pair") {
      params = new URLSearchParams(u.hash.slice(1));
      main = u.host;
    } else return null;
    const token = (params.get("t") || "").trim().toUpperCase();
    if (!main || !token) return null;
    const alt = (params.get("a") || "").split(",").map((s) => s.trim()).filter(Boolean);
    return { servers: [main, ...alt.filter((a) => a !== main)], token };
  } catch {
    return null;
  }
}
