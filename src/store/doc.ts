// Le document Yjs contient tout l'espace de travail :
//  - map "pages" : une Y.Map par page (titre, icône, parent, propriétés de base de données…)
//  - un Y.XmlFragment "c:<id>" par page : le contenu (blocs) édité par BlockNote
// Yjs est un CRDT : les modifications faites hors-ligne sur le PC et le téléphone
// fusionnent automatiquement sans conflit à la reconnexion.
import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import { useSyncExternalStore } from "react";
import type { PageData, PropDef, ViewDef, ViewType } from "./types";

export const ydoc = new Y.Doc();
export const pagesMap = ydoc.getMap<Y.Map<any>>("pages");

export function uid(len = 10) {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => a[b % a.length]).join("");
}

export function contentFragment(id: string) {
  return ydoc.getXmlFragment("c:" + id);
}

// ---------- Persistance locale (IndexedDB) ----------
export const persistence = new IndexeddbPersistence("carnet-workspace", ydoc);
export const whenLoaded: Promise<void> = new Promise((res) => {
  persistence.once("synced", () => res());
});

// ---------- Instantané réactif pour React ----------
type Snapshot = { pages: Map<string, PageData>; version: number };
let snapshot: Snapshot = { pages: new Map(), version: 0 };
const listeners = new Set<() => void>();

function toData(m: Y.Map<any>): PageData {
  const o = m.toJSON() as PageData;
  return {
    ...o,
    title: o.title ?? "",
    icon: o.icon ?? "",
    cover: o.cover ?? "",
    parentId: o.parentId ?? null,
    kind: o.kind ?? "page",
    order: o.order ?? 0,
    favorite: !!o.favorite,
    trashed: !!o.trashed,
    props: o.props ?? {},
  };
}

function rebuildAll() {
  const pages = new Map<string, PageData>();
  pagesMap.forEach((m, id) => {
    if (m instanceof Y.Map) pages.set(id, toData(m));
  });
  snapshot = { pages, version: snapshot.version + 1 };
}
rebuildAll();

pagesMap.observeDeep((events) => {
  const changed = new Set<string>();
  for (const e of events) {
    if (e.target === pagesMap) e.changes.keys.forEach((_, k) => changed.add(k));
    else if (e.path.length) changed.add(String(e.path[0]));
  }
  const pages = new Map(snapshot.pages);
  for (const id of changed) {
    const m = pagesMap.get(id);
    if (m instanceof Y.Map) pages.set(id, toData(m));
    else pages.delete(id);
  }
  snapshot = { pages, version: snapshot.version + 1 };
  listeners.forEach((l) => l());
});

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function getSnapshot() {
  return snapshot;
}
export function useWorkspace() {
  return useSyncExternalStore(subscribe, getSnapshot);
}
export function usePage(id: string | null | undefined) {
  const s = useWorkspace();
  return id ? s.pages.get(id) : undefined;
}

// ---------- Requêtes ----------
export function isInTrash(pages: Map<string, PageData>, id: string): boolean {
  let cur = pages.get(id);
  let guard = 0;
  while (cur && guard++ < 200) {
    if (cur.trashed) return true;
    cur = cur.parentId ? pages.get(cur.parentId) : undefined;
  }
  return false;
}

export function isDbRow(pages: Map<string, PageData>, p: PageData) {
  return !!p.parentId && pages.get(p.parentId)?.kind === "database";
}

export function childrenOf(pages: Map<string, PageData>, parentId: string | null) {
  const res: PageData[] = [];
  pages.forEach((p) => {
    if (p.parentId === parentId && !p.trashed) res.push(p);
  });
  return res.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export function ancestors(pages: Map<string, PageData>, id: string) {
  const res: PageData[] = [];
  let cur = pages.get(id);
  let guard = 0;
  while (cur?.parentId && guard++ < 200) {
    const parent = pages.get(cur.parentId);
    if (!parent) break;
    res.unshift(parent);
    cur = parent;
  }
  return res;
}

export function displayTitle(p?: PageData) {
  return p?.title?.trim() || "Sans titre";
}

export function defaultIcon(p?: PageData) {
  if (!p) return "📄";
  if (p.icon) return p.icon;
  return p.kind === "database" ? "🗃️" : "📄";
}

// ---------- Mutations ----------
function getMap(id: string) {
  return pagesMap.get(id);
}

function nextOrder(parentId: string | null) {
  let max = 0;
  pagesMap.forEach((m) => {
    if ((m.get("parentId") ?? null) === parentId) max = Math.max(max, m.get("order") ?? 0);
  });
  return max + 1;
}

export function createPage(opts: Partial<PageData> & { parentId?: string | null } = {}): string {
  const id = uid();
  const now = Date.now();
  ydoc.transact(() => {
    const m = new Y.Map<any>();
    const { props, ...rest } = opts;
    const base: Record<string, any> = {
      id,
      title: "",
      icon: "",
      cover: "",
      kind: "page",
      createdAt: now,
      updatedAt: now,
      favorite: false,
      trashed: false,
      ...rest,
      parentId: opts.parentId ?? null,
      order: opts.order ?? nextOrder(opts.parentId ?? null),
    };
    for (const [k, v] of Object.entries(base)) if (v !== undefined) m.set(k, v);
    const pm = new Y.Map<any>();
    for (const [k, v] of Object.entries(props ?? {})) pm.set(k, v);
    m.set("props", pm);
    pagesMap.set(id, m);
  });
  return id;
}

export function updatePage(id: string, patch: Partial<PageData>, touch = true) {
  const m = getMap(id);
  if (!m) return;
  ydoc.transact(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (k === "props") continue;
      if (v === undefined) m.delete(k);
      else m.set(k, v);
    }
    if (touch) m.set("updatedAt", Date.now());
  });
}

export function touchPage(id: string) {
  const m = getMap(id);
  if (m) m.set("updatedAt", Date.now());
}

export function setProp(id: string, propId: string, value: any) {
  const m = getMap(id);
  if (!m) return;
  ydoc.transact(() => {
    let pm = m.get("props");
    if (!(pm instanceof Y.Map)) {
      pm = new Y.Map();
      m.set("props", pm);
    }
    if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length))
      pm.delete(propId);
    else pm.set(propId, value);
    m.set("updatedAt", Date.now());
  });
}

export function trashPage(id: string) {
  updatePage(id, { trashed: true, trashedAt: Date.now() }, false);
}

export function restorePage(id: string) {
  const m = getMap(id);
  if (!m) return;
  ydoc.transact(() => {
    m.set("trashed", false);
    m.delete("trashedAt");
    // si le parent n'existe plus, on remonte la page à la racine
    const parentId = m.get("parentId");
    if (parentId && !pagesMap.has(parentId)) m.set("parentId", null);
  });
}

function descendantIds(id: string): string[] {
  const res: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    pagesMap.forEach((m, cid) => {
      if (m.get("parentId") === cur) {
        res.push(cid);
        stack.push(cid);
      }
    });
  }
  return res;
}

export function deleteForever(id: string) {
  ydoc.transact(() => {
    for (const pid of [id, ...descendantIds(id)]) {
      const frag = contentFragment(pid);
      if (frag.length) frag.delete(0, frag.length);
      pagesMap.delete(pid);
    }
  });
}

export function emptyTrash() {
  const ids: string[] = [];
  pagesMap.forEach((m, id) => {
    if (m.get("trashed")) ids.push(id);
  });
  ids.forEach(deleteForever);
}

export function movePage(id: string, newParentId: string | null, beforeId?: string | null) {
  // Empêche de déplacer une page dans elle-même ou ses descendants
  if (newParentId && (newParentId === id || descendantIds(id).includes(newParentId))) return;
  const pages = snapshot.pages;
  const siblings = childrenOf(pages, newParentId).filter((p) => p.id !== id);
  let order: number;
  if (beforeId) {
    const idx = siblings.findIndex((p) => p.id === beforeId);
    if (idx === -1) order = (siblings.at(-1)?.order ?? 0) + 1;
    else {
      const prev = siblings[idx - 1]?.order ?? siblings[idx].order - 1;
      order = (prev + siblings[idx].order) / 2;
    }
  } else order = (siblings.at(-1)?.order ?? 0) + 1;
  updatePage(id, { parentId: newParentId, order }, false);
}

export function duplicatePage(id: string, parentId?: string | null, deep = true): string | null {
  const src = getMap(id);
  if (!src) return null;
  let newId = "";
  ydoc.transact(() => {
    const data = src.toJSON() as PageData;
    const isRoot = parentId === undefined;
    newId = createPage({
      ...data,
      id: undefined as any,
      title: isRoot ? (data.title ? data.title + " (copie)" : "") : data.title,
      parentId: isRoot ? data.parentId : parentId,
      order: isRoot ? data.order + 0.001 : data.order,
      favorite: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    // createPage écrase l'id : on le corrige
    getMap(newId)!.set("id", newId);
    const from = contentFragment(id);
    const to = contentFragment(newId);
    to.insert(0, from.toArray().map((n: any) => n.clone()));
    if (deep) {
      pagesMap.forEach((m, cid) => {
        if (m.get("parentId") === id) duplicatePage(cid, newId, true);
      });
    }
  });
  return newId;
}

// ---------- Bases de données ----------
const OPT_COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export function randomColor() {
  return OPT_COLORS[Math.floor(Math.random() * OPT_COLORS.length)];
}

export function defaultView(type: ViewType, schema: PropDef[]): ViewDef {
  const names: Record<ViewType, string> = {
    table: "Tableau",
    board: "Kanban",
    list: "Liste",
    gallery: "Galerie",
    calendar: "Calendrier",
  };
  const v: ViewDef = { id: uid(), name: names[type], type, filters: [], sorts: [], hidden: [] };
  if (type === "board") v.groupBy = schema.find((p) => p.type === "status" || p.type === "select")?.id;
  if (type === "calendar") v.dateProp = schema.find((p) => p.type === "date")?.id;
  return v;
}

export function defaultSchema(): PropDef[] {
  return [
    { id: "title", name: "Nom", type: "title" },
    {
      id: uid(6),
      name: "Statut",
      type: "status",
      options: [
        { id: uid(6), name: "À faire", color: "red" },
        { id: uid(6), name: "En cours", color: "yellow" },
        { id: uid(6), name: "Terminé", color: "green" },
      ],
    },
    { id: uid(6), name: "Date", type: "date" },
    { id: uid(6), name: "Étiquettes", type: "multi_select", options: [] },
  ];
}

export function makeDatabase(id: string, viewType: ViewType = "table") {
  const schema = defaultSchema();
  updatePage(id, { kind: "database", schema, views: [defaultView(viewType, schema)] });
}

export function createDatabase(parentId: string | null, viewType: ViewType = "table", title = "") {
  const id = createPage({ parentId, title });
  makeDatabase(id, viewType);
  return id;
}

export function updateSchema(dbId: string, fn: (s: PropDef[]) => PropDef[]) {
  const m = getMap(dbId);
  if (!m) return;
  const cur = (m.get("schema") as PropDef[]) ?? [];
  m.set("schema", fn(structuredClone(cur)));
}

export function updateViews(dbId: string, fn: (v: ViewDef[]) => ViewDef[]) {
  const m = getMap(dbId);
  if (!m) return;
  const cur = (m.get("views") as ViewDef[]) ?? [];
  m.set("views", fn(structuredClone(cur)));
}

export function updateView(dbId: string, viewId: string, patch: Partial<ViewDef>) {
  updateViews(dbId, (vs) => vs.map((v) => (v.id === viewId ? { ...v, ...patch } : v)));
}

// ---------- Agenda (base par défaut du calendrier) ----------
export const metaMap = ydoc.getMap<any>("meta");

/** Base « Agenda » où vont les événements créés depuis le calendrier (créée au besoin) */
export function getOrCreateAgenda(): { dbId: string; dateProp: string } {
  const existing = metaMap.get("agendaDb");
  const p = existing ? snapshot.pages.get(existing) : undefined;
  if (p && !p.trashed && p.kind === "database") {
    const date = p.schema?.find((x) => x.type === "date");
    if (date) return { dbId: p.id, dateProp: date.id };
  }
  const dateId = uid(6);
  const id = createPage({ title: "Agenda", icon: "📅" });
  const schema: PropDef[] = [
    { id: "title", name: "Événement", type: "title" },
    { id: dateId, name: "Date", type: "date" },
    { id: uid(6), name: "Lieu", type: "text" },
    {
      id: uid(6),
      name: "Type",
      type: "select",
      options: [
        { id: uid(6), name: "Perso", color: "blue" },
        { id: uid(6), name: "Travail", color: "orange" },
        { id: uid(6), name: "Rendez-vous", color: "green" },
      ],
    },
  ];
  const cal = defaultView("calendar", schema);
  updatePage(id, { kind: "database", schema, views: [cal, defaultView("table", schema)] });
  metaMap.set("agendaDb", id);
  return { dbId: id, dateProp: dateId };
}

// ---------- Texte brut d'une page (recherche) ----------
export function plainText(id: string, max = 20000): string {
  const out: string[] = [];
  let size = 0;
  const walk = (node: any) => {
    if (size > max) return;
    if (node instanceof Y.XmlText) {
      const s = node
        .toDelta()
        .map((d: any) => (typeof d.insert === "string" ? d.insert : ""))
        .join("");
      out.push(s);
      size += s.length;
    } else if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
      node.toArray().forEach(walk);
      if (node instanceof Y.XmlElement && node.nodeName === "blockContainer") out.push("\n");
    }
  };
  walk(contentFragment(id));
  return out.join(" ");
}

// ---------- Sauvegarde complète ----------
export function exportBackup(): Uint8Array {
  return Y.encodeStateAsUpdate(ydoc);
}
export function importBackup(data: Uint8Array) {
  Y.applyUpdate(ydoc, data);
}
