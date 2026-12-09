// Appairage par QR code entre le PC (serveur) et le téléphone.
// Le QR contient : http://<ip>:<port>/pair#t=<code>&a=<autres adresses>
// - scanné dans l'app Carnet : connexion directe ;
// - scanné avec l'appareil photo : ouvre une page du PC qui propose d'installer / ouvrir Carnet
//   (lien carnet://pair?s=<ip:port>&t=<code>&a=<...>).
import { isNative, saveSettings, testServer } from "../store/sync";

export { pairingUrl, parsePairing } from "./pairingParse";
export type { Pairing } from "./pairingParse";
import { parsePairing, type Pairing } from "./pairingParse";

/** Essaie chaque adresse du PC et garde la première qui répond. */
export async function applyPairing(p: Pairing): Promise<{ ok: boolean; server: string }> {
  const results = await Promise.all(p.servers.map((s) => testServer(s)));
  const i = results.findIndex(Boolean);
  const server = p.servers[i >= 0 ? i : 0];
  saveSettings({ server, token: p.token });
  window.dispatchEvent(new CustomEvent("carnet:paired", { detail: { ok: i >= 0, server } }));
  return { ok: i >= 0, server };
}

/** Liens carnet://pair (QR scanné avec l'appareil photo puis « Ouvrir dans Carnet ») */
export async function listenDeepLinks() {
  if (!isNative) return;
  const { App } = await import("@capacitor/app");
  const handle = (url?: string) => {
    if (url && /^carnet:\/\/quick/i.test(url)) {
      // laisse l'app finir de s'afficher
      setTimeout(() => window.dispatchEvent(new Event("carnet:open-quick")), 300);
      return;
    }
    const p = url && parsePairing(url);
    if (p) applyPairing(p);
  };
  App.addListener("appUrlOpen", (e) => handle(e.url));
  const launch = await App.getLaunchUrl();
  handle(launch?.url);
}
