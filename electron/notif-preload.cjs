const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("carnetNotif", {
  onData: (cb) => ipcRenderer.on("notif:data", (_e, d) => cb(d)),
  action: (a) => ipcRenderer.send("notif:action", a),
});
