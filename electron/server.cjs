// Serveur de synchronisation Carnet.
// - garde le document Yjs "maître" sur le disque (workspace.bin)
// - échange les modifications avec les clients (PC, téléphone, navigateur) via WebSocket
// - sert aussi l'interface web (dossier dist) pour pouvoir ouvrir Carnet depuis un navigateur
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const Y = require("yjs");
const { WebSocketServer } = require("ws");

// Types de messages (1er octet de chaque message binaire)
const MSG_SYNC1 = 0; // "voici mon vecteur d'état, envoie-moi ce qui me manque"
const MSG_SYNC2 = 1; // "voici ce qui te manque"
const MSG_UPDATE = 2; // modification en temps réel

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".json": "application/json",
  ".ico": "image/x-icon",
};

function frame(type, payload) {
  const out = new Uint8Array(payload.length + 1);
  out[0] = type;
  out.set(payload, 1);
  return out;
}

function lanAddresses() {
  const res = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")) res.push(a.address);
    }
  }
  // Réseau de la box en premier, Tailscale (100.x) et le reste ensuite
  const rank = (ip) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : ip.startsWith("100.") ? 4 : 3);
  return res.sort((a, b) => rank(a) - rank(b));
}

// Page ouverte quand on scanne le QR code avec l'appareil photo du téléphone (sans passer par l'app).
// Le code d'appairage est dans le « # » de l'adresse : il n'est jamais envoyé au serveur.
const PAIR_PAGE = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Carnet</title>
<style>
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f7f7f5;color:#37352f;display:flex;justify-content:center;padding:28px 18px}
.c{max-width:420px;width:100%;background:#fff;border-radius:16px;padding:26px 22px;box-shadow:0 4px 18px rgba(0,0,0,.08);text-align:center}
.logo{width:64px;height:64px;border-radius:16px;margin:0 auto 10px;display:block}
h1{font-size:22px;margin:0 0 6px}p{color:#787774;margin:6px 0 18px}
a.b{display:block;padding:14px;border-radius:10px;text-decoration:none;font-weight:600;margin:10px 0}
.p{background:#2383e2;color:#fff}.s{background:#f1f1ef;color:#37352f}
ol{text-align:left;color:#787774;font-size:14px;padding-left:20px}
</style></head><body><div class="c">
<img class="logo" src="/icon-192.png" alt="">
<h1>Carnet</h1><p>Connecte ton téléphone à ton PC.</p>
<a class="b p" id="open" href="#">Ouvrir dans Carnet et connecter</a>
<a class="b s" href="/update/carnet.apk">Installer l'app Carnet (APK)</a>
<ol><li>Pas encore l'app ? Installe-la avec le 2ᵉ bouton (autorise l'installation si Android le demande).</li>
<li>Puis reviens ici et appuie sur « Ouvrir dans Carnet ». Ou, dans l'app : Paramètres › Scanner le QR code.</li></ol>
</div><script>
var h=new URLSearchParams(location.hash.slice(1));
var q="s="+encodeURIComponent(location.host)+"&t="+encodeURIComponent(h.get("t")||"")+(h.get("a")?"&a="+encodeURIComponent(h.get("a")):"");
var fb=encodeURIComponent(location.origin+"/update/carnet.apk");
document.getElementById("open").href=/android/i.test(navigator.userAgent)
 ?"intent://pair?"+q+"#Intent;scheme=carnet;package=local.carnet.app;S.browser_fallback_url="+fb+";end"
 :"carnet://pair?"+q;
</script></body></html>`;

function loadConfig(dataDir) {
  const file = path.join(dataDir, "config.json");
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {}
  if (!cfg.token) {
    // Code d'appairage : 8 caractères faciles à taper (pas de 0/O/1/I)
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    cfg.token = Array.from(crypto.randomBytes(8), (b) => alphabet[b % alphabet.length]).join("");
  }
  if (!cfg.port) cfg.port = 4848;
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  return cfg;
}

/** Lit release/version.json écrit par `npm run release` */
function readUpdateInfo(updateDir) {
  if (!updateDir) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(updateDir, "version.json"), "utf8"));
  } catch {
    return null;
  }
}

function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function startServer({ dataDir, staticDir, updateDir, log = console.log }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const backupDir = path.join(dataDir, "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const cfg = loadConfig(dataDir);
  const dbFile = path.join(dataDir, "workspace.bin");

  // --- Sauvegardes automatiques ---
  // Au démarrage, toutes les 6 h s'il y a eu des changements, et à la fermeture.
  // On garde les 20 plus récentes + une par jour sur 30 jours.
  const listBackups = () => fs.readdirSync(backupDir).filter((f) => /^workspace-.*\.bin$/.test(f)).sort();
  function pruneBackups() {
    const all = listBackups();
    const keep = new Set(all.slice(-20));
    const byDay = new Map();
    const limit = Date.now() - 30 * 86400000;
    for (const f of all) {
      const day = f.slice(10, 20); // workspace-AAAA-MM-JJ...
      const t = Date.parse(day);
      if (!isNaN(t) && t >= limit && !byDay.has(day)) byDay.set(day, f);
    }
    byDay.forEach((f) => keep.add(f));
    for (const f of all) if (!keep.has(f)) fs.rmSync(path.join(backupDir, f), { force: true });
  }
  let lastBackup = null;
  function writeBackup(data) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(backupDir, `workspace-${stamp}.bin`);
    fs.writeFileSync(file, data);
    lastBackup = Date.now();
    pruneBackups();
    return file;
  }

  // --- Chargement du document ---
  const doc = new Y.Doc();
  const tryLoad = (file) => {
    const bytes = new Uint8Array(fs.readFileSync(file));
    const probe = new Y.Doc();
    Y.applyUpdate(probe, bytes); // lève une erreur si le fichier est abîmé
    Y.applyUpdate(doc, bytes);
    return bytes;
  };
  if (fs.existsSync(dbFile)) {
    try {
      writeBackup(tryLoad(dbFile));
    } catch (e) {
      // Fichier abîmé : on le met de côté et on repart de la sauvegarde la plus récente lisible
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const broken = path.join(dataDir, `workspace-illisible-${stamp}.bin`);
      try {
        fs.renameSync(dbFile, broken);
      } catch {}
      log("workspace.bin illisible, mis de côté :", broken, e && e.message);
      for (const f of listBackups().reverse()) {
        try {
          tryLoad(path.join(backupDir, f));
          log("Restauré depuis la sauvegarde", f);
          fs.copyFileSync(path.join(backupDir, f), dbFile);
          break;
        } catch {}
      }
    }
  } else {
    try {
      lastBackup = fs.statSync(path.join(backupDir, listBackups().slice(-1)[0] || "x")).mtimeMs;
    } catch {}
  }
  let changedSinceBackup = false;
  doc.on("update", () => (changedSinceBackup = true));
  function backupNow() {
    changedSinceBackup = false;
    return writeBackup(Y.encodeStateAsUpdate(doc));
  }
  const backupTimer = setInterval(() => {
    if (changedSinceBackup) {
      try {
        backupNow();
      } catch (e) {
        log("Sauvegarde automatique impossible :", e);
      }
    }
  }, 6 * 60 * 60 * 1000);

  // --- Sauvegarde sur disque (écriture atomique, regroupée) ---
  let saveTimer = null;
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const tmp = dbFile + ".tmp";
    fs.writeFileSync(tmp, Y.encodeStateAsUpdate(doc));
    fs.renameSync(tmp, dbFile);
  }
  function scheduleSave() {
    if (!saveTimer) saveTimer = setTimeout(saveNow, 800);
  }

  // --- Clients connectés ---
  const clients = new Set();
  doc.on("update", (update, origin) => {
    scheduleSave();
    const msg = frame(MSG_UPDATE, update);
    for (const ws of clients) {
      if (ws !== origin && ws.readyState === 1) ws.send(msg);
    }
  });

  // --- Serveur HTTP (interface web + infos) ---
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/api/ping") {
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
      res.end(JSON.stringify({ app: "carnet", ok: true }));
      return;
    }
    // Mises à jour : dernière version compilée (dossier release du projet)
    if (url.pathname === "/api/version") {
      const info = readUpdateInfo(updateDir);
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
      res.end(JSON.stringify(info ? { version: info.version, apk: !!info.apk } : { version: null }));
      return;
    }
    if (url.pathname === "/pair") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(PAIR_PAGE);
      return;
    }
    if (url.pathname === "/update/carnet.apk") {
      const info = readUpdateInfo(updateDir);
      const file = info?.apk && path.join(updateDir, info.apk);
      if (!file || !fs.existsSync(file)) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/vnd.android.package-archive",
        "Content-Length": fs.statSync(file).size,
        "Cache-Control": "no-store",
      });
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (!staticDir) {
      res.writeHead(404);
      res.end();
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/" || rel === "") rel = "/index.html";
    const file = path.normalize(path.join(staticDir, rel));
    if (!file.startsWith(path.normalize(staticDir))) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        // SPA : on renvoie index.html
        fs.readFile(path.join(staticDir, "index.html"), (e2, html) => {
          if (e2) {
            res.writeHead(404);
            res.end("Interface introuvable (lance `npm run build`).");
          } else {
            res.writeHead(200, { "Content-Type": MIME[".html"] });
            res.end(html);
          }
        });
        return;
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });

  // --- WebSocket de synchronisation ---
  const wss = new WebSocketServer({ noServer: true, maxPayload: 200 * 1024 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname !== "/sync") return socket.destroy();
    const token = (url.searchParams.get("token") || "").toUpperCase().trim();
    if (token !== cfg.token) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws, req) => {
    clients.add(ws);
    log(`Appareil connecté (${req.socket.remoteAddress}) — ${clients.size} au total`);
    ws.isAlive = true;
    ws.on("pong", () => (ws.isAlive = true));

    ws.on("message", (data) => {
      const buf = new Uint8Array(data);
      const type = buf[0];
      const payload = buf.subarray(1);
      try {
        if (type === MSG_SYNC1) {
          ws.send(frame(MSG_SYNC2, Y.encodeStateAsUpdate(doc, payload)));
          ws.send(frame(MSG_SYNC1, Y.encodeStateVector(doc)));
        } else if (type === MSG_SYNC2 || type === MSG_UPDATE) {
          Y.applyUpdate(doc, payload, ws);
        }
      } catch (e) {
        log("Message invalide :", e.message);
      }
    });
    ws.on("close", () => {
      clients.delete(ws);
      log(`Appareil déconnecté — ${clients.size} restant(s)`);
    });
  });

  // Détection des connexions mortes (téléphone qui sort du Wi-Fi, etc.)
  const heartbeat = setInterval(() => {
    for (const ws of clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 20000);

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(cfg.port, "0.0.0.0", () => {
      log(`Serveur Carnet sur le port ${cfg.port} — code ${cfg.token}`);
      resolve({
        port: cfg.port,
        token: cfg.token,
        dataDir,
        addresses: lanAddresses(),
        stop() {
          clearInterval(heartbeat);
          clearInterval(backupTimer);
          if (saveTimer) saveNow();
          if (changedSinceBackup) {
            try {
              backupNow();
            } catch {}
          }
          for (const ws of clients) ws.terminate();
          server.close();
        },
        flush() {
          if (saveTimer) saveNow();
        },
        backupDir,
        backupInfo() {
          return { dir: backupDir, last: lastBackup, count: listBackups().length };
        },
        backupNow,
      });
    });
  });
}

module.exports = { startServer, lanAddresses, readUpdateInfo, compareVersions };

// Lancement direct possible : `node electron/server.cjs` (serveur sans interface, ex. Raspberry Pi)
if (require.main === module) {
  const dataDir = process.env.CARNET_DATA || path.join(os.homedir(), ".carnet-server");
  startServer({ dataDir, staticDir: path.join(__dirname, "..", "dist") }).then((info) => {
    console.log("Adresses :", info.addresses.map((a) => `${a}:${info.port}`).join(", "));
    const stop = () => {
      info.stop();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}
