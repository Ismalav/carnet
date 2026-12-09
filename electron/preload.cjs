const { contextBridge, ipcRenderer } = require("electron");

const info = ipcRenderer.sendSync("carnet:server-info");

contextBridge.exposeInMainWorld("carnetDesktop", {
  serverInfo: info,
  checkUpdate: () => ipcRenderer.invoke("carnet:check-update"),
  installUpdate: () => ipcRenderer.invoke("carnet:install-update"),
  setReminders: (list, opts) => ipcRenderer.send("carnet:set-reminders", list, opts),
  testNotification: (opts) => ipcRenderer.send("carnet:test-notification", opts),
  notifyNow: (data) => ipcRenderer.send("carnet:notify-now", data),
  autoStart: () => ipcRenderer.invoke("carnet:autostart"),
  setAutoStart: (on) => ipcRenderer.invoke("carnet:set-autostart", on),
  backupInfo: () => ipcRenderer.invoke("carnet:backup-info"),
  backupNow: () => ipcRenderer.invoke("carnet:backup-now"),
  openBackups: () => ipcRenderer.send("carnet:open-backups"),
  tracking: {
    keys: () => ipcRenderer.invoke("carnet:tracking-keys"),
    setKey: (which, value) => ipcRenderer.invoke("carnet:tracking-set-key", which, value),
    test: (which) => ipcRenderer.invoke("carnet:tracking-test", which),
    track: (parcel) => ipcRenderer.invoke("carnet:track", parcel),
  },
  onShowPairing: (cb) => {
    ipcRenderer.removeAllListeners("carnet:show-pairing");
    ipcRenderer.on("carnet:show-pairing", () => cb());
  },
  onShowQuick: (cb) => {
    ipcRenderer.removeAllListeners("carnet:show-quick");
    ipcRenderer.on("carnet:show-quick", () => cb());
  },
  onOpenPage: (cb) => {
    ipcRenderer.removeAllListeners("carnet:open-page");
    ipcRenderer.on("carnet:open-page", (_e, id) => cb(id));
  },
});
