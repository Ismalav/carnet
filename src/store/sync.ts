// Client de synchronisation : se connecte au serveur intégré à l'app PC.
// Protocole (messages binaires, 1er octet = type) :
//   0 SYNC1  : vecteur d'état  -> l'autre répond avec SYNC2 (ce qui nous manque)
//   1 SYNC2  : mise à jour manquante
//   2 UPDATE : modification en temps réel
import * as Y from "yjs";
import { ydoc } from "./doc";

export type SyncStatus = "disabled" | "connecting" | "connected" | "offline" | "unauthorized";

export interface SyncSettings {
  server: string; // ex. 192.168.1.20:4848
  token: string;
}

declare global {
  interface Window {
    carnetDesktop?: {
      serverInfo: { port: number; token: string; addresses: string[]; dataDir: string } | null;
      onShowPairing?: (cb: () => void) => void;
      onShowQuick?: (cb: () => void) => void;
    };
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }
}

export const isDesktop = !!window.carnetDesktop?.serverInfo;
export const isNative = !!window.Capacitor?.isNativePlatform?.();

const KEY = "carnet.sync";

export function loadSettings(): SyncSettings | null {
  if (isDesktop) {
    const i = window.carnetDesktop!.serverInfo!;
    return { server: `127.0.0.1:${i.port}`, token: i.token };
  }
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && s.server) return s;
  } catch {}
  return null;
}

export function saveSettings(s: SyncSettings | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
  sync.configure(s);
}

/** "http://192.168.1.5:4848/" -> { http: "http://192.168.1.5:4848", ws: "ws://192.168.1.5:4848" } */
export function normalizeServer(input: string) {
  let s = input.trim().replace(/\/+$/, "");
  if (!/^[a-z]+:\/\//i.test(s)) s = "http://" + s;
  const u = new URL(s);
  if (!u.port && u.protocol === "http:") u.port = "4848";
  const http = `${u.protocol}//${u.host}`;
  const ws = http.replace(/^http/, "ws");
  return { http, ws };
}

function frame(type: number, payload: Uint8Array) {
  const out = new Uint8Array(payload.length + 1);
  out[0] = type;
  out.set(payload, 1);
  return out;
}

class SyncClient {
  status: SyncStatus = "disabled";
  lastSync = 0;
  /** true dès que l'état complet du serveur a été reçu au moins une fois */
  synced = false;
  private settings: SyncSettings | null = null;
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: any = null;
  private listeners = new Set<() => void>();
  private opened = false;

  constructor() {
    ydoc.on("update", (update: Uint8Array, origin: any) => {
      if (origin === this) return;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(frame(2, update));
        this.lastSync = Date.now();
      }
    });
    window.addEventListener("online", () => this.reconnectSoon(200));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.status !== "connected") this.reconnectSoon(100);
    });
  }

  subscribe(l: () => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }
  private setStatus(s: SyncStatus) {
    this.status = s;
    this.emit();
  }

  configure(s: SyncSettings | null) {
    this.settings = s;
    this.disconnect();
    if (!s) return this.setStatus("disabled");
    this.retry = 0;
    this.connect();
  }

  private disconnect() {
    clearTimeout(this.timer);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  private reconnectSoon(delay?: number) {
    if (!this.settings) return;
    clearTimeout(this.timer);
    const d = delay ?? Math.min(30000, 1000 * 2 ** this.retry++);
    this.timer = setTimeout(() => this.connect(), d);
  }

  private async connect() {
    if (!this.settings) return;
    this.disconnect();
    this.setStatus("connecting");
    let urls;
    try {
      urls = normalizeServer(this.settings.server);
    } catch {
      return this.setStatus("offline");
    }
    const ws = new WebSocket(`${urls.ws}/sync?token=${encodeURIComponent(this.settings.token.trim().toUpperCase())}`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.opened = false;

    ws.onopen = () => {
      this.opened = true;
      this.retry = 0;
      ws.send(frame(0, Y.encodeStateVector(ydoc)));
      this.lastSync = Date.now();
      this.setStatus("connected");
    };
    ws.onmessage = (ev) => {
      const buf = new Uint8Array(ev.data as ArrayBuffer);
      const type = buf[0];
      const payload = buf.subarray(1);
      if (type === 0) {
        ws.send(frame(1, Y.encodeStateAsUpdate(ydoc, payload)));
      } else if (type === 1 || type === 2) {
        Y.applyUpdate(ydoc, payload, this);
        if (type === 1) this.synced = true;
      }
      this.lastSync = Date.now();
      this.emit();
    };
    ws.onclose = async () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.opened) {
        // Le serveur répond-il ? Si oui, c'est le code qui est faux.
        try {
          const ctrl = new AbortController();
          setTimeout(() => ctrl.abort(), 3000);
          const r = await fetch(`${urls.http}/api/ping`, { signal: ctrl.signal });
          if (r.ok) {
            this.setStatus("unauthorized");
            this.reconnectSoon(15000);
            return;
          }
        } catch {}
      }
      this.setStatus("offline");
      this.reconnectSoon();
    };
    ws.onerror = () => {};
  }

  /** Force une reconnexion immédiate */
  retryNow() {
    this.retry = 0;
    this.reconnectSoon(0);
  }
}

export const sync = new SyncClient();

export async function testServer(server: string): Promise<boolean> {
  try {
    const { http } = normalizeServer(server);
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(`${http}/api/ping`, { signal: ctrl.signal });
    const j = await r.json();
    return j.app === "carnet";
  } catch {
    return false;
  }
}
