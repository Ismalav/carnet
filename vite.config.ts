import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

export default defineConfig({
  base: "./",
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Une seule instance de Yjs (sinon la synchro casse silencieusement)
  resolve: { dedupe: ["yjs", "react", "react-dom"] },
  build: { outDir: "dist", chunkSizeWarningLimit: 4000 },
  server: { host: true, port: 5173 },
});

