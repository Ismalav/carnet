// Rappels Carnet sur PC : petites fenêtres maison (pas les notifications Windows)
// empilées en bas à droite de l'écran, toujours au premier plan, sans voler le focus.
const { BrowserWindow, screen, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");

const W = 400; // inclut une marge transparente pour l'ombre
const H = 150;
const GAP = 4;
const MAX_VISIBLE = 4;
const AUTO_CLOSE_MS = 2 * 60000;

function setupNotifications({ userDataDir, openPage }) {
  const firedFile = path.join(userDataDir, "notified.json");
  let fired = {}; // key -> moment du rappel
  try {
    fired = JSON.parse(fs.readFileSync(firedFile, "utf8"));
  } catch {}
  const saveFired = () => {
    const limit = Date.now() - 3 * 86400000;
    for (const k in fired) if (fired[k] < limit) delete fired[k];
    try {
      fs.writeFileSync(firedFile, JSON.stringify(fired));
    } catch {}
  };

  let reminders = [];
  let snoozed = [];
  let opts = { sound: true, theme: "light" };
  const popups = []; // { win, data }
  const queue = [];

  function layout() {
    const wa = screen.getPrimaryDisplay().workArea;
    popups.forEach((p, i) => {
      if (p.win.isDestroyed()) return;
      p.win.setBounds({ x: wa.x + wa.width - W - 8, y: wa.y + wa.height - (i + 1) * (H + GAP) - 8, width: W, height: H });
    });
  }

  function show(data) {
    if (popups.length >= MAX_VISIBLE) return queue.push(data);
    const win = new BrowserWindow({
      width: W,
      height: H,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      show: false,
      hasShadow: false,
      backgroundColor: "#00000000",
      webPreferences: {
        preload: path.join(__dirname, "notif-preload.cjs"),
        contextIsolation: true,
        sandbox: true,
        autoplayPolicy: "no-user-gesture-required",
      },
    });
    win.setAlwaysOnTop(true, "screen-saver");
    const p = { win, data };
    popups.push(p);
    layout();
    win.loadFile(path.join(__dirname, "notification.html"));
    win.webContents.once("did-finish-load", () => {
      if (win.isDestroyed()) return;
      win.webContents.send("notif:data", { ...data, sound: opts.sound, theme: opts.theme });
      win.showInactive();
    });
    p.timer = setTimeout(() => close(win), AUTO_CLOSE_MS);
    win.on("closed", () => {
      clearTimeout(p.timer);
      const i = popups.indexOf(p);
      if (i >= 0) popups.splice(i, 1);
      layout();
      if (queue.length && popups.length < MAX_VISIBLE) show(queue.shift());
    });
  }

  function close(win) {
    if (win && !win.isDestroyed()) win.close();
  }

  function tick() {
    const now = Date.now();
    let changed = false;
    const due = (r) => r.at <= now && r.at > now - 15 * 60000 && !fired[r.key];
    for (const r of [...reminders, ...snoozed]) {
      if (!due(r)) continue;
      fired[r.key] = r.at;
      changed = true;
      show(r);
    }
    snoozed = snoozed.filter((r) => !fired[r.key]);
    if (changed) saveFired();
  }
  setInterval(tick, 15000);

  ipcMain.on("carnet:set-reminders", (_e, list, o) => {
    reminders = Array.isArray(list) ? list : [];
    if (o) opts = { ...opts, ...o };
    tick();
  });

  ipcMain.on("carnet:test-notification", (_e, o) => {
    if (o) opts = { ...opts, ...o };
    const now = Date.now();
    show({
      key: "test:" + now,
      at: now,
      startAt: now + 10 * 60000,
      pageId: null,
      title: "Rappel de test",
      when: "Les rappels de Carnet fonctionnent !",
      source: "Carnet",
      icon: "🔔",
    });
  });

  // Alerte immédiate (ex. : colis en cours de livraison)
  ipcMain.on("carnet:notify-now", (_e, d) => {
    if (!d || !d.title) return;
    const now = Date.now();
    show({ key: "now:" + now, at: now, startAt: now, pageId: d.pageId || null, title: d.title, when: d.when || "", source: d.source || "Carnet", icon: d.icon || "🔔", sound: d.sound });
  });

  ipcMain.on("notif:action", (e, action) => {
    const p = popups.find((x) => !x.win.isDestroyed() && x.win.webContents === e.sender);
    if (!p) return;
    if (action === "open" && p.data.pageId) openPage(p.data.pageId);
    if (action === "snooze") {
      const at = Date.now() + 10 * 60000;
      snoozed.push({ ...p.data, key: `${p.data.key}:snooze:${at}`, at });
    }
    close(p.win);
  });

  screen.on("display-metrics-changed", layout);
}

module.exports = { setupNotifications };
