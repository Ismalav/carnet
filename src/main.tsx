import { createRoot } from "react-dom/client";
import "./styles.css";
import { whenLoaded } from "./store/doc";
import { isNative, loadSettings, sync } from "./store/sync";

async function boot() {
  const root = createRoot(document.getElementById("root")!);
  root.render(<div className="boot">📓</div>);

  // 1. On charge d'abord la copie locale (IndexedDB) : l'app marche hors-ligne
  await Promise.race([whenLoaded, new Promise((r) => setTimeout(r, 4000))]);
  // 2. Puis on se connecte au PC si configuré
  sync.configure(loadSettings());

  if (isNative) {
    // Bouton retour Android : ferme l'aperçu / revient en arrière / quitte
    const { App: CapApp } = await import("@capacitor/app");
    CapApp.addListener("backButton", ({ canGoBack }) => {
      if (document.querySelector(".popover, .modal-backdrop")) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        return;
      }
      if (canGoBack) history.back();
      else CapApp.exitApp();
    });
  }

  const { App } = await import("./App");
  root.render(<App />);
}

boot();
