import { useSyncExternalStore } from "react";

// Navigation par hash : #/p/<id>, #/calendar  (+ ?peek=<id> pour l'aperçu d'une page)
export type SpecialView = "calendar" | "parcels";

export interface Route {
  pageId: string | null;
  view: SpecialView | null;
  peek: string | null;
}

function parse(): Route {
  const h = location.hash.replace(/^#\/?/, "");
  const [path, query] = h.split("?");
  const m = path.match(/^p\/([a-z0-9]+)/i);
  const view: SpecialView | null = /^calendar/.test(path) ? "calendar" : /^parcels/.test(path) ? "parcels" : null;
  const peek = new URLSearchParams(query || "").get("peek");
  return { pageId: m ? m[1] : null, view, peek };
}

function build(r: { pageId?: string | null; view?: SpecialView | null; peek?: string | null }) {
  let h = r.view ? `#/${r.view}` : r.pageId ? `#/p/${r.pageId}` : "#/";
  if (r.peek) h += `?peek=${r.peek}`;
  return h;
}

let route = parse();
const ls = new Set<() => void>();
function emit() {
  route = parse();
  ls.forEach((l) => l());
}
window.addEventListener("hashchange", emit);

export function useRoute() {
  return useSyncExternalStore(
    (l) => {
      ls.add(l);
      return () => ls.delete(l);
    },
    () => route
  );
}

export function getRoute() {
  return route;
}

function go(hash: string, replace?: boolean) {
  if (replace) {
    history.replaceState(null, "", hash);
    emit();
  } else location.hash = hash;
}

export function navigate(pageId: string | null, opts: { peek?: string | null; replace?: boolean } = {}) {
  go(build({ pageId, peek: opts.peek }), opts.replace);
}

export function navigateView(view: SpecialView) {
  go(build({ view }));
}

export function openPeek(rowId: string | null) {
  go(build({ pageId: route.pageId, view: route.view, peek: rowId }));
}
