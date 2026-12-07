// Génère toutes les icônes de Carnet à partir d'un dessin SVG.
// Usage : npx electron scripts/make-icons.cjs
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

// Le carnet (dessiné dans une boîte de 512 x 512)
const GLYPH = `
  <rect x="150" y="104" width="220" height="304" rx="28" fill="#ffffff"/>
  <path d="M178 104 h20 v304 h-20 a28 28 0 0 1 -28 -28 v-248 a28 28 0 0 1 28 -28 z" fill="#d6d6d6"/>
  <rect x="226" y="240" width="112" height="18" rx="9" fill="#c4c4c4"/>
  <rect x="226" y="284" width="112" height="18" rx="9" fill="#c4c4c4"/>
  <rect x="226" y="328" width="72" height="18" rx="9" fill="#c4c4c4"/>
  <path d="M296 104 h44 v104 l-22 -20 l-22 20 z" fill="#2383e2"/>`;

const BG = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#3b3b3b"/><stop offset="1" stop-color="#141414"/></linearGradient></defs>`;

const svgSquare = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${BG}
  <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#g)"/>${GLYPH}</svg>`;
const svgRound = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${BG}
  <circle cx="256" cy="256" r="248" fill="url(#g)"/>${GLYPH}</svg>`;
// Icône adaptative Android : le dessin seul, réduit pour rester dans la zone visible
const svgForeground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <g transform="translate(256 256) scale(0.72) translate(-256 -256)">${GLYPH}</g></svg>`;

const jobs = [
  [svgSquare, 512, "build/icon.png"],
  [svgSquare, 256, "electron/icon.png"],
  [svgSquare, 192, "public/icon-192.png"],
];
const android = path.join("android", "app", "src", "main", "res");
for (const [dpi, s] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
  jobs.push([svgSquare, s, path.join(android, `mipmap-${dpi}`, "ic_launcher.png")]);
  jobs.push([svgRound, s, path.join(android, `mipmap-${dpi}`, "ic_launcher_round.png")]);
  jobs.push([svgForeground, Math.round(s * 2.25), path.join(android, `mipmap-${dpi}`, "ic_launcher_foreground.png")]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL("data:text/html,<html><body></body></html>");
  for (const [svg, size, out] of jobs) {
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = ${size};
        const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, ${size}, ${size});
        res(c.toDataURL('image/png'));
      };
      img.onerror = rej;
      img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString("base64"))};
    })`);
    const file = path.join(ROOT, out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
    console.log("ok", out, size);
  }
  // Fond de l'icône adaptative Android
  const bgXml = path.join(ROOT, android, "values", "ic_launcher_background.xml");
  if (fs.existsSync(bgXml)) {
    fs.writeFileSync(bgXml, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1E1E1E</color>\n</resources>\n`);
  }
  app.exit(0);
});
