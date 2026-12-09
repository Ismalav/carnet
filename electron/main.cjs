// Application PC Carnet (Electron)
// Lance le serveur de synchro puis ouvre la fenêtre. Fermer la fenêtre la réduit
// dans la zone de notification pour que le téléphone puisse continuer à synchroniser.
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain, dialog, globalShortcut } = require("electron");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { spawn } = require("child_process");
const { startServer, readUpdateInfo, compareVersions } = require("./server.cjs");
const { setupNotifications } = require("./notifications.cjs");
const { setupTracking } = require("./tracking.cjs");

let win = null;
let tray = null;
let server = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

app.on("second-instance", () => showWindow());

// Identifiant Windows : la barre des tâches affiche l'icône et le nom de Carnet (et pas ceux d'Electron)
app.setAppUserModelId("local.carnet.app");

const ICON_PATH = path.join(__dirname, "icon.png");
function makeIcon(size) {
  return nativeImage.createFromPath(ICON_PATH).resize({ width: size, height: size, quality: "best" });
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(hidden = false) {
  win = new BrowserWindow({
    show: !hidden,
    width: 1300,
    height: 850,
    minWidth: 420,
    minHeight: 400,
    title: "Carnet",
    icon: makeIcon(256),
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false, // les rappels doivent partir même fenêtre cachée
    },
  });
  win.webContents.session.setSpellCheckerLanguages(["fr", "en-US"]);

  const devUrl = process.env.CARNET_DEV_URL;
  win.loadURL(devUrl || `http://127.0.0.1:${server.port}/`);

  // Liens externes -> navigateur
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    const local = url.startsWith(`http://127.0.0.1:${server.port}`) || (devUrl && url.startsWith(devUrl));
    if (!local) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });

  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on("closed", () => (win = null));
}

function showQuickReminder() {
  showWindow();
  win?.webContents.send("carnet:show-quick");
}

function createTray() {
  tray = new Tray(makeIcon(32));
  tray.setToolTip(`Carnet — synchro active (code ${server.token})`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Ouvrir Carnet", click: showWindow },
      { label: "⏰ Rappel rapide…   (Ctrl+Alt+R)", click: showQuickReminder },
      {
        label: "QR code pour connecter le téléphone",
        click: () => {
          showWindow();
          win?.webContents.send("carnet:show-pairing");
        },
      },
      { label: `Code d'appairage : ${server.token}`, enabled: false },
      ...server.addresses.map((a) => ({ label: `Adresse : ${a}:${server.port}`, enabled: false })),
      { type: "separator" },
      { label: "Ouvrir le dossier des données", click: () => shell.openPath(server.dataDir) },
      { label: "Ouvrir les sauvegardes automatiques", click: () => shell.openPath(server.backupDir) },
      { type: "separator" },
      {
        label: "Quitter (arrête la synchro)",
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("click", showWindow);
}

// ---------- Démarrage avec Windows ----------
// Activé par défaut (une seule fois) : sans ça, après un redémarrage du PC, plus de synchro,
// de rappels ni de suivi de colis tant que Carnet n'est pas ouvert à la main.
const START_HIDDEN_ARG = "--au-demarrage";
const launchedAtLogin = process.argv.includes(START_HIDDEN_ARG);
function prefsFile() {
  return path.join(app.getPath("userData"), "desktop.json");
}
function readDesktopPrefs() {
  try {
    return JSON.parse(fs.readFileSync(prefsFile(), "utf8"));
  } catch {
    return {};
  }
}
function setAutoStart(on) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return false;
  app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: [START_HIDDEN_ARG] });
  fs.writeFileSync(prefsFile(), JSON.stringify({ ...readDesktopPrefs(), autoStart: on, autoStartSet: true }));
  return true;
}
function autoStartState() {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return { available: false, on: false };
  return { available: true, on: app.getLoginItemSettings({ path: process.execPath, args: [START_HIDDEN_ARG] }).openAtLogin };
}
ipcMain.handle("carnet:autostart", () => autoStartState());
ipcMain.handle("carnet:set-autostart", (_e, on) => {
  setAutoStart(!!on);
  return autoStartState();
});

// ---------- Sauvegardes ----------
ipcMain.handle("carnet:backup-info", () => server?.backupInfo());
ipcMain.handle("carnet:backup-now", () => {
  server?.backupNow();
  return server?.backupInfo();
});
ipcMain.on("carnet:open-backups", () => server && shell.openPath(server.backupDir));

ipcMain.on("carnet:server-info", (e) => {
  e.returnValue = server
    ? { port: server.port, token: server.token, addresses: server.addresses, dataDir: server.dataDir, version: app.getVersion() }
    : null;
});

// ---------- Mises à jour ----------
// Les nouvelles versions sont compilées dans le dossier release du projet (npm run release).
const UPDATE_DIR = process.env.CARNET_UPDATE_DIR || path.join(os.homedir(), "carnet", "release");

ipcMain.handle("carnet:check-update", () => {
  const info = readUpdateInfo(UPDATE_DIR);
  if (!info?.version || !info.pc) return { current: app.getVersion(), latest: null };
  const installer = path.join(UPDATE_DIR, info.pc);
  const newer = compareVersions(info.version, app.getVersion()) > 0 && fs.existsSync(installer);
  return { current: app.getVersion(), latest: newer ? info.version : null };
});

ipcMain.handle("carnet:install-update", () => {
  const info = readUpdateInfo(UPDATE_DIR);
  const installer = info?.pc && path.join(UPDATE_DIR, info.pc);
  if (!installer || !fs.existsSync(installer)) return { ok: false, error: "Installeur introuvable" };
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    // Version portable : on montre simplement la nouvelle version
    shell.showItemInFolder(path.join(UPDATE_DIR, info.portable || info.pc));
    return { ok: true, portable: true };
  }
  const appSrc = info.app && path.join(UPDATE_DIR, info.app);
  if (app.isPackaged && appSrc && fs.existsSync(path.join(appSrc, "Carnet.exe"))) {
    // Copie directe de la nouvelle version (l'installeur NSIS plante sur certaines versions de Windows
    // et peut laisser Carnet désinstallé). Le script attend la fermeture de Carnet puis le relance.
    const script = path.join(os.tmpdir(), "carnet-updater.ps1");
    fs.writeFileSync(script, "﻿" + fs.readFileSync(path.join(__dirname, "updater.ps1"), "utf8"));
    fs.writeFileSync(
      path.join(os.tmpdir(), "carnet-updater.json"),
      JSON.stringify({ pid: process.pid, source: appSrc, dest: path.dirname(process.execPath), version: info.version })
    );
    // Passer par « cmd start » : un processus lancé directement est tué quand Carnet se ferme
    spawn("cmd.exe", ["/c", "start", '""', "/b", "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    }).unref();
  } else {
    // Ancien mode : installation silencieuse puis relance automatique de Carnet
    spawn(installer, ["/S", "--force-run"], { detached: true, stdio: "ignore" }).unref();
  }
  setTimeout(() => {
    quitting = true;
    app.quit();
  }, 300);
  return { ok: true };
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  try {
    server = await startServer({
      dataDir: path.join(app.getPath("userData"), "data"),
      staticDir: path.join(__dirname, "..", "dist"),
      updateDir: UPDATE_DIR,
    });
  } catch (e) {
    dialog.showErrorBox(
      "Carnet",
      `Impossible de démarrer le serveur de synchro (port déjà utilisé ?)\n\n${e.message}`
    );
    app.exit(1);
    return;
  }
  createWindow(launchedAtLogin);
  createTray();
  if (!readDesktopPrefs().autoStartSet) setAutoStart(true);
  // Raccourci utilisable depuis n'importe quelle application
  try {
    globalShortcut.register("CommandOrControl+Alt+R", showQuickReminder);
  } catch {}
  setupTracking({ userDataDir: app.getPath("userData") });
  setupNotifications({
    userDataDir: app.getPath("userData"),
    openPage: (id) => {
      showWindow();
      win?.webContents.send("carnet:open-page", id);
    },
  });
});

app.on("before-quit", () => {
  quitting = true;
  globalShortcut.unregisterAll();
  if (server) server.stop();
});

app.on("window-all-closed", (e) => {
  // On reste actif dans la zone de notification
});
