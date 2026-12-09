import { useState } from "react";
import type { PageData } from "../store/types";
import {
  childrenOf,
  createPage,
  defaultIcon,
  displayTitle,
  duplicatePage,
  movePage,
  trashPage,
  updatePage,
  useWorkspace,
} from "../store/doc";
import { navigate, navigateView, useRoute } from "../lib/router";
import { setPrefs, usePrefs, useIsMobile } from "../lib/prefs";
import { Icon } from "../ui/Icon";
import { Menu } from "../ui/Popover";
import { SyncBadge } from "./SyncBadge";
import { isDone, useParcels } from "../store/parcels";

export type ModalKind = "search" | "settings" | "trash" | "quick" | { move: string } | null;

export function Sidebar({ openModal }: { openModal: (m: ModalKind) => void }) {
  const { pages } = useWorkspace();
  const prefs = usePrefs();
  const mobile = useIsMobile();
  const route = useRoute();
  const parcelsActive = useParcels().filter((p) => !isDone(p)).length;
  const roots = childrenOf(pages, null);
  const favorites = [...pages.values()]
    .filter((p) => p.favorite && !p.trashed)
    .sort((a, b) => (a.favOrder ?? a.createdAt) - (b.favOrder ?? b.createdAt));

  const newPage = (parentId: string | null = null) => {
    const id = createPage({ parentId });
    if (parentId) setPrefs((p) => ({ expanded: { ...p.expanded, [parentId]: true } }));
    navigate(id);
    if (mobile) setPrefs({ sidebarOpen: false });
  };

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => setPrefs({ sidebarWidth: Math.max(200, Math.min(480, ev.clientX)) });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <>
      {mobile && prefs.sidebarOpen && <div className="sidebar-backdrop" onClick={() => setPrefs({ sidebarOpen: false })} />}
      <aside className={"sidebar" + (prefs.sidebarOpen ? " open" : "")} style={{ width: mobile ? 290 : prefs.sidebarWidth }}>
        <div className="sidebar-head">
          <div className="workspace">
            <span className="ws-avatar">C</span>
            <span className="ws-name">Carnet</span>
          </div>
          <button className="icon-btn" title="Fermer la barre latérale (Ctrl+\)" onClick={() => setPrefs({ sidebarOpen: false })}>
            <Icon name="chevronLeft" />
          </button>
        </div>
        <div className="sidebar-quick">
          <button className="side-item" onClick={() => openModal("search")}>
            <Icon name="search" size={16} /> <span>Rechercher</span>
            <span className="kbd hide-mobile">Ctrl K</span>
          </button>
          <button
            className={"side-item" + (route.view === "calendar" ? " active" : "")}
            onClick={() => {
              navigateView("calendar");
              if (mobile) setPrefs({ sidebarOpen: false });
            }}
          >
            <Icon name="calendar" size={16} /> <span>Calendrier</span>
          </button>
          <button
            className="side-item"
            onClick={() => {
              openModal("quick");
              if (mobile) setPrefs({ sidebarOpen: false });
            }}
          >
            <Icon name="clock" size={16} /> <span>Rappel rapide</span>
            <span className="kbd hide-mobile">Ctrl J</span>
          </button>
          <button
            className={"side-item" + (route.view === "parcels" ? " active" : "")}
            onClick={() => {
              navigateView("parcels");
              if (mobile) setPrefs({ sidebarOpen: false });
            }}
          >
            <Icon name="package" size={16} /> <span>Colis</span>
            {parcelsActive > 0 && <span className="side-count">{parcelsActive}</span>}
          </button>
          <button className="side-item" onClick={() => openModal("settings")}>
            <Icon name="settings" size={16} /> <span>Paramètres & synchro</span>
          </button>
          <button className="side-item" onClick={() => newPage(null)}>
            <Icon name="plus" size={16} /> <span>Nouvelle page</span>
          </button>
        </div>

        <div className="sidebar-scroll">
          {favorites.length > 0 && (
            <div className="side-section">
              <div className="side-title">Favoris</div>
              {favorites.map((p) => (
                <TreeItem key={"f" + p.id} page={p} depth={0} openModal={openModal} newPage={newPage} prefix="fav" />
              ))}
            </div>
          )}
          <div className="side-section">
            <div className="side-title">
              Pages
              <button className="icon-btn small" title="Nouvelle page" onClick={() => newPage(null)}>
                <Icon name="plus" size={14} />
              </button>
            </div>
            {roots.map((p) => (
              <TreeItem key={p.id} page={p} depth={0} openModal={openModal} newPage={newPage} />
            ))}
            {!roots.length && <div className="muted pad">Aucune page. Crée la première !</div>}
            <RootDropZone />
          </div>
        </div>

        <div className="sidebar-foot">
          <button className="side-item" onClick={() => openModal("trash")}>
            <Icon name="trash" size={16} /> <span>Corbeille</span>
          </button>
          <SyncBadge onClick={() => openModal("settings")} />
        </div>
        {!mobile && <div className="sidebar-resize" onPointerDown={startResize} />}
      </aside>
    </>
  );
}

let dragging: string | null = null;

function RootDropZone() {
  const [over, setOver] = useState(false);
  return (
    <div
      className={"root-drop" + (over ? " over" : "")}
      onDragOver={(e) => {
        if (!dragging) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (dragging) movePage(dragging, null);
        dragging = null;
      }}
    />
  );
}

function TreeItem({
  page,
  depth,
  openModal,
  newPage,
  prefix = "",
}: {
  page: PageData;
  depth: number;
  openModal: (m: ModalKind) => void;
  newPage: (parentId: string | null) => void;
  prefix?: string;
}) {
  const { pages } = useWorkspace();
  const prefs = usePrefs();
  const route = useRoute();
  const mobile = useIsMobile();
  const key = prefix + page.id;
  const expanded = !!prefs.expanded[key];
  const isDb = page.kind === "database";
  const kids = isDb ? [] : childrenOf(pages, page.id);
  const [menu, setMenu] = useState<HTMLElement | { x: number; y: number } | null>(null);
  const [drop, setDrop] = useState<"before" | "inside" | "after" | null>(null);
  const [renaming, setRenaming] = useState(false);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPrefs((p) => ({ expanded: { ...p.expanded, [key]: !expanded } }));
  };

  return (
    <div>
      <div
        className={"tree-item" + (route.pageId === page.id ? " active" : "") + (drop ? " drop-" + drop : "")}
        style={{ paddingLeft: 8 + depth * 14 }}
        draggable={!mobile && !renaming}
        onDragStart={(e) => {
          dragging = page.id;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", page.id);
        }}
        onDragEnd={() => (dragging = null)}
        onDragOver={(e) => {
          if (!dragging || dragging === page.id) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const y = (e.clientY - r.top) / r.height;
          setDrop(y < 0.25 ? "before" : y > 0.75 && !expanded ? "after" : isDb ? (y < 0.5 ? "before" : "after") : "inside");
        }}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => {
          e.preventDefault();
          const id = dragging;
          const where = drop;
          setDrop(null);
          dragging = null;
          if (!id || id === page.id) return;
          if (where === "inside") {
            movePage(id, page.id);
            setPrefs((p) => ({ expanded: { ...p.expanded, [key]: true } }));
          } else if (where === "before") movePage(id, page.parentId, page.id);
          else {
            const sibs = childrenOf(pages, page.parentId);
            const next = sibs[sibs.findIndex((s) => s.id === page.id) + 1];
            movePage(id, page.parentId, next?.id ?? null);
          }
        }}
        onClick={() => {
          navigate(page.id);
          if (mobile) setPrefs({ sidebarOpen: false });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <button className="tree-toggle" onClick={toggle} style={{ visibility: isDb ? "hidden" : "visible" }}>
          <Icon name={expanded ? "chevronDown" : "chevronRight"} size={14} />
        </button>
        <span className="tree-icon">{defaultIcon(page)}</span>
        {renaming ? (
          <input
            className="tree-rename"
            autoFocus
            defaultValue={page.title}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              updatePage(page.id, { title: e.target.value });
              setRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <span className="tree-title">{displayTitle(page)}</span>
        )}
        <span className="tree-actions">
          <button
            className="icon-btn small"
            title="Plus d'actions"
            onClick={(e) => {
              e.stopPropagation();
              setMenu(e.currentTarget);
            }}
          >
            <Icon name="dots" size={14} />
          </button>
          {!isDb && (
            <button
              className="icon-btn small"
              title="Ajouter une sous-page"
              onClick={(e) => {
                e.stopPropagation();
                newPage(page.id);
              }}
            >
              <Icon name="plus" size={14} />
            </button>
          )}
        </span>
      </div>
      {expanded && !isDb && (
        <div>
          {kids.map((k) => (
            <TreeItem key={k.id} page={k} depth={depth + 1} openModal={openModal} newPage={newPage} prefix={prefix} />
          ))}
          {!kids.length && (
            <div className="tree-empty muted" style={{ paddingLeft: 30 + depth * 14 }}>
              Aucune sous-page
            </div>
          )}
        </div>
      )}
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            {
              label: page.favorite ? "Retirer des favoris" : "Ajouter aux favoris",
              icon: <Icon name="star" size={14} />,
              onClick: () => updatePage(page.id, { favorite: !page.favorite, favOrder: Date.now() }, false),
            },
            { label: "Renommer", icon: <Icon name="text" size={14} />, onClick: () => setRenaming(true) },
            {
              label: "Dupliquer",
              icon: <Icon name="copy" size={14} />,
              onClick: () => {
                const id = duplicatePage(page.id);
                if (id) navigate(id);
              },
            },
            { label: "Déplacer vers…", icon: <Icon name="move" size={14} />, onClick: () => openModal({ move: page.id }) },
            ...(!isDb ? [{ label: "Nouvelle sous-page", icon: <Icon name="plus" size={14} />, onClick: () => newPage(page.id) }] : []),
            { divider: true },
            {
              label: "Mettre à la corbeille",
              icon: <Icon name="trash" size={14} />,
              danger: true,
              onClick: () => {
                trashPage(page.id);
                if (route.pageId === page.id) navigate(page.parentId);
              },
            },
          ]}
        />
      )}
    </div>
  );
}
