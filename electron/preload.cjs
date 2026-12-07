const { contextBridge, ipcRenderer } = require("electron");

const info = ipcRenderer.sendSync("carnet:server-info");

contextBridge.exposeInMainWorld("carnetDesktop", {
  serverInfo: info,
  checkUpdate: () => ipcRenderer.invoke("carnet:check-update"),
  installUpdate: () => ipcRenderer.invoke("carnet:install-update"),
  setReminders: (list, opts) => ipcRenderer.send("carnet:set-reminders", list, opts),
  testNotification: (opts) => ipcRenderer.send("carnet:test-notification", opts),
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
