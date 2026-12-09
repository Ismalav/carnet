import { useCallback, useEffect, useState } from "react";
import { Sidebar, ModalKind } from "./components/Sidebar";
import { PageView } from "./components/PageView";
import { SearchModal, TrashModal, SettingsModal, MoveModal, Onboarding } from "./components/Modals";
import { SyncBadge } from "./components/SyncBadge";
import { UpdateBanner } from "./components/UpdateBanner";
import { CalendarPage } from "./components/CalendarPage";
import { useReminderSync } from "./lib/reminders";
import { listenDeepLinks } from "./lib/pairing";
import { QuickReminderModal } from "./components/QuickReminder";
import { ParcelsPage } from "./components/ParcelsPage";
import { useParcelTracking } from "./lib/tracking";
import {
  ancestors,
  childrenOf,
  createPage,
  defaultIcon,
  displayTitle,
  duplicatePage,
  isInTrash,
  trashPage,
  updatePage,
  usePage,
  useWorkspace,
} from "./store/doc";
import { isDesktop, loadSettings, sync } from "./store/sync";
import { navigate, openPeek, useRoute } from "./lib/router";
import { getPrefs, setPrefs, useIsDark, useIsMobile, usePrefs } from "./lib/prefs";
import { Icon } from "./ui/Icon";
import { Menu, Modal } from "./ui/Popover";
import { openEditors } from "./editor/PageEditor";
import { pickFile, saveFile, slugify } from "./lib/files";
import { createWelcome } from "./lib/welcome";
import { valueToText, fmtDateTime } from "./db/props";
import type { PageData } from "./store/types";
import { getRoute } from "./lib/router";

const ONBOARD_KEY = "carnet.onboarded";

export function App() {
  const route = useRoute();
  const prefs = usePrefs();
  const dark = useIsDark();
  useReminderSync();
  useParcelTracking();
  const mobile = useIsMobile();
  const { pages } = useWorkspace();
  const [modal, setModal] = useState<ModalKind>(null);
  const [onboarding, setOnboarding] = useState(() => !isDesktop && !loadSettings() && !localStorage.getItem(ONBOARD_KEY) && pages.size === 0);

  // QR code / lien carnet://pair : connexion au PC, on sort de l'écran d'accueil
  useEffect(() => {
    listenDeepLinks();
    const onPaired = () => {
      localStorage.setItem(ONBOARD_KEY, "1");
      setOnboarding(false);
    };
    window.addEventListener("carnet:paired", onPaired);
    // PC : « QR code pour le téléphone » depuis l'icône de la barre des tâches
    window.carnetDesktop?.onShowPairing?.(() => setModal("settings"));
    // Rappel rapide : bouton du calendrier, icône de la barre des tâches, raccourci Android
    const onQuick = () => {
      setOnboarding(false);
      setModal("quick");
    };
    window.addEventListener("carnet:open-quick", onQuick);
    const onSettings = () => setModal("settings");
    window.addEventListener("carnet:open-settings", onSettings);
    window.carnetDesktop?.onShowQuick?.(onQuick);
    return () => {
      window.removeEventListener("carnet:paired", onPaired);
      window.removeEventListener("carnet:open-quick", onQuick);
      window.removeEventListener("carnet:open-settings", onSettings);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#191919" : "#ffffff");
  }, [dark]);

  // Page de bienvenue : sur le PC après la 1re synchro, ailleurs en mode autonome
  useEffect(() => {
    const check = () => {
      if (pages.size > 0 || onboarding) return;
      if (isDesktop ? sync.synced : !loadSettings()) {
        const id = createWelcome();
        if (id && !getRoute().pageId && !getRoute().view) navigate(id, { replace: true });
      }
    };
    check();
    const unsub = sync.subscribe(check);
    return () => {
      unsub();
    };
  }, [pages.size, onboarding]);

  // Ouvre la dernière page consultée
  useEffect(() => {
    if (route.view) {
      document.title = (route.view === "calendar" ? "Calendrier" : "Colis") + " — Carnet";
      return;
    }
    if (route.pageId) {
      if (getPrefs().lastPage !== route.pageId) setPrefs({ lastPage: route.pageId });
      const p = pages.get(route.pageId);
      document.title = p ? `${displayTitle(p)} — Carnet` : "Carnet";
      return;
    }
    const last = getPrefs().lastPage;
    if (last && pages.has(last) && !isInTrash(pages, last)) navigate(last, { replace: true });
    else {
      const first = childrenOf(pages, null)[0];
      if (first) navigate(first.id, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.pageId, route.view, pages.size]);

  const newPage = useCallback(() => {
    const id = createPage({ parentId: null });
    navigate(id);
  }, []);

  // Raccourcis clavier
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "k" || k === "p") {
        e.preventDefault();
        setModal("search");
      } else if (k === "n" && !e.shiftKey) {
        e.preventDefault();
        newPage();
      } else if (k === "j") {
        e.preventDefault();
        setModal("quick");
      } else if (k === "\\") {
        e.preventDefault();
        setPrefs((p) => ({ sidebarOpen: !p.sidebarOpen }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newPage]);

  if (onboarding) {
    return (
      <Onboarding
        onDone={() => {
          localStorage.setItem(ONBOARD_KEY, "1");
          setOnboarding(false);
        }}
      />
    );
  }

  const closeModal = () => setModal(null);

  return (
    <div className={"app" + (prefs.sidebarOpen ? " sidebar-open" : "") + (mobile ? " mobile" : "")}>
      <Sidebar openModal={setModal} />
      <main className="main" style={!mobile && prefs.sidebarOpen ? { marginLeft: prefs.sidebarWidth } : undefined}>
        <UpdateBanner />
        <Topbar pageId={route.view ? null : route.pageId} view={route.view} openModal={setModal} />
        <div className="main-scroll">
          {route.view === "calendar" ? (
            <CalendarPage />
          ) : route.view === "parcels" ? (
            <ParcelsPage />
          ) : route.pageId ? (
            <PageView key={route.pageId} pageId={route.pageId} />
          ) : (
            <Home onNew={newPage} />
          )}
        </div>
      </main>

      {route.peek && <Peek rowId={route.peek} />}

      {modal === "search" && <SearchModal onClose={closeModal} />}
      {modal === "trash" && <TrashModal onClose={closeModal} />}
      {modal === "settings" && <SettingsModal onClose={closeModal} />}
      {modal === "quick" && <QuickReminderModal onClose={closeModal} />}
      {modal && typeof modal === "object" && "move" in modal && <MoveModal pageId={modal.move} onClose={closeModal} />}
    </div>
  );
}

function Home({ onNew }: { onNew: () => void }) {
  return (
    <div className="home">
      <div className="onboarding-logo">📓</div>
      <h1>Carnet</h1>
      <p className="muted">Aucune page ouverte.</p>
      <button className="btn-primary" onClick={onNew}>
        Nouvelle page
      </button>
    </div>
  );
}

function Peek({ rowId }: { rowId: string }) {
  const page = usePage(rowId);
  const close = () => openPeek(null);
  return (
    <Modal onClose={close} className="peek" wide>
      <div className="peek-head">
        <button className="icon-btn" onClick={close} title="Fermer">
          <Icon name="close" />
        </button>
        <button className="tool-btn" onClick={() => navigate(rowId)}>
          <Icon name="maximize" size={14} /> Ouvrir en pleine page
        </button>
        <span className="spacer" />
        {page && <PageMenuButton page={page} afterTrash={close} />}
      </div>
      <div className="peek-body">
        <PageView pageId={rowId} inPeek />
      </div>
    </Modal>
  );
}

function Topbar({ pageId, view, openModal }: { pageId: string | null; view?: string | null; openModal: (m: ModalKind) => void }) {
  const { pages } = useWorkspace();
  const prefs = usePrefs();
  const mobile = useIsMobile();
  const page = pageId ? pages.get(pageId) : undefined;
  const crumbs = page ? [...ancestors(pages, page.id), page] : [];
  const shown = mobile ? crumbs.slice(-1) : crumbs.length > 4 ? [crumbs[0], null, ...crumbs.slice(-2)] : crumbs;

  return (
    <header className="topbar">
      {(!prefs.sidebarOpen || mobile) && (
        <button className="icon-btn" onClick={() => setPrefs({ sidebarOpen: true })} title="Ouvrir la barre latérale">
          <Icon name="menu" />
        </button>
      )}
      <nav className="crumbs">
        {view && (
          <span className="crumb">
            <span>{view === "calendar" ? "📅" : "📦"}</span>
            <span className="crumb-title">{view === "calendar" ? "Calendrier" : "Colis"}</span>
          </span>
        )}
        {shown.map((c, i) =>
          c ? (
            <span key={c.id} className="crumb-wrap">
              {i > 0 && <span className="crumb-sep">/</span>}
              <button className="crumb" onClick={() => navigate(c.id)}>
                <span>{defaultIcon(c)}</span>
                <span className="crumb-title">{displayTitle(c)}</span>
              </button>
            </span>
          ) : (
            <span key={"e" + i} className="crumb-wrap">
              <span className="crumb-sep">/</span>
              <span className="crumb">…</span>
            </span>
          )
        )}
      </nav>
      <span className="spacer" />
      {page && !mobile && <span className="muted small hide-mobile">Modifiée {relTime(page.updatedAt)}</span>}
      {mobile && (
        <button className="icon-btn" onClick={() => openModal("search")}>
          <Icon name="search" />
        </button>
      )}
      <SyncBadge compact onClick={() => openModal("settings")} />
      {page && (
        <>
          <button
            className={"icon-btn" + (page.favorite ? " fav" : "")}
            title={page.favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
            onClick={() => updatePage(page.id, { favorite: !page.favorite, favOrder: Date.now() }, false)}
          >
            <Icon name={page.favorite ? "star-filled" : "star"} />
          </button>
          <PageMenuButton page={page} openModal={openModal} />
        </>
      )}
    </header>
  );
}

function relTime(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return "le " + fmtDateTime(ts);
}

function exportCsv(db: PageData, pages: Map<string, PageData>) {
  const schema = db.schema ?? [];
  const rows = childrenOf(pages, db.id);
  const esc = (s: string) => (/[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [schema.map((p) => esc(p.name)).join(",")];
  for (const r of rows) lines.push(schema.map((p) => esc(valueToText(r, p))).join(","));
  saveFile(`${slugify(displayTitle(db))}.csv`, "﻿" + lines.join("\n"), "text/csv");
}

function PageMenuButton({ page, openModal, afterTrash }: { page: PageData; openModal?: (m: ModalKind) => void; afterTrash?: () => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { pages } = useWorkspace();
  const isDb = page.kind === "database";
  return (
    <>
      <button className="icon-btn" onClick={(e) => setAnchor(e.currentTarget)} title="Options de la page">
        <Icon name="dots" />
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          placement="bottom-end"
          onClose={() => setAnchor(null)}
          items={[
            { header: "Style" },
            { label: "Police par défaut", checked: (page.font ?? "sans") === "sans", onClick: () => updatePage(page.id, { font: "sans" }, false) },
            { label: "Police serif", checked: page.font === "serif", onClick: () => updatePage(page.id, { font: "serif" }, false) },
            { label: "Police mono", checked: page.font === "mono", onClick: () => updatePage(page.id, { font: "mono" }, false) },
            { divider: true },
            { label: "Petit texte", checked: !!page.smallText, onClick: () => updatePage(page.id, { smallText: !page.smallText }, false) },
            ...(!isDb ? [{ label: "Pleine largeur", checked: !!page.fullWidth, onClick: () => updatePage(page.id, { fullWidth: !page.fullWidth }, false) }] : []),
            { label: "Verrouiller la page", icon: <Icon name="lock" size={14} />, checked: !!page.locked, onClick: () => updatePage(page.id, { locked: !page.locked }, false) },
            { divider: true },
            {
              label: "Dupliquer",
              icon: <Icon name="copy" size={14} />,
              onClick: () => {
                const id = duplicatePage(page.id);
                if (id) navigate(id);
              },
            },
            ...(openModal ? [{ label: "Déplacer vers…", icon: <Icon name="move" size={14} />, onClick: () => openModal({ move: page.id }) }] : []),
            ...(isDb
              ? [{ label: "Exporter en CSV", icon: <Icon name="download" size={14} />, onClick: () => exportCsv(page, pages) }]
              : [
                  {
                    label: "Exporter en Markdown",
                    icon: <Icon name="download" size={14} />,
                    onClick: async () => {
                      const ed = openEditors.get(page.id);
                      const body = ed ? await ed.blocksToMarkdownLossy(ed.document) : "";
                      saveFile(`${slugify(displayTitle(page))}.md`, `# ${displayTitle(page)}\n\n${body}`, "text/markdown");
                    },
                  },
                  {
                    label: "Importer du Markdown",
                    icon: <Icon name="upload" size={14} />,
                    onClick: async () => {
                      const f = await pickFile(".md,.markdown,.txt,text/markdown,text/plain");
                      if (!f) return;
                      let text = await f.text();
                      const m = text.match(/^#\s+(.+)\n/);
                      if (m && !page.title) {
                        updatePage(page.id, { title: m[1].trim() });
                        text = text.slice(m[0].length);
                      }
                      updatePage(page.id, { initMarkdown: text });
                    },
                  },
                ]),
            { divider: true },
            {
              label: "Mettre à la corbeille",
              icon: <Icon name="trash" size={14} />,
              danger: true,
              onClick: () => {
                trashPage(page.id);
                if (afterTrash) afterTrash();
                else navigate(page.parentId);
              },
            },
          ]}
        />
      )}
    </>
  );
}
