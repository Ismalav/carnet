import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as Y from "yjs";
import type { PageData, ViewType } from "../store/types";
import {
  contentFragment,
  createPage,
  makeDatabase,
  updatePage,
  usePage,
  useWorkspace,
  childrenOf,
  defaultIcon,
  displayTitle,
} from "../store/doc";
import { PageEditor, openEditors } from "../editor/PageEditor";
import { DatabaseView } from "../db/DatabaseView";
import { PropCell, AddPropertyMenu, propIcon, PropertyMenu, fmtDateTime } from "../db/props";
import { EmojiPicker } from "../ui/EmojiPicker";
import { Popover } from "../ui/Popover";
import { Icon } from "../ui/Icon";
import { coverStyle } from "../db/views";
import { fileToStorableUrl, pickFile } from "../lib/files";
import { navigate } from "../lib/router";
import { useIsDark } from "../lib/prefs";
import { TEMPLATES } from "../lib/templates";

export const COVERS = [
  "linear-gradient(135deg,#667eea 0%,#764ba2 100%)",
  "linear-gradient(135deg,#f093fb 0%,#f5576c 100%)",
  "linear-gradient(135deg,#4facfe 0%,#00f2fe 100%)",
  "linear-gradient(135deg,#43e97b 0%,#38f9d7 100%)",
  "linear-gradient(135deg,#fa709a 0%,#fee140 100%)",
  "linear-gradient(135deg,#30cfd0 0%,#330867 100%)",
  "linear-gradient(135deg,#a8edea 0%,#fed6e3 100%)",
  "linear-gradient(135deg,#ff9a9e 0%,#fecfef 100%)",
  "linear-gradient(135deg,#f6d365 0%,#fda085 100%)",
  "linear-gradient(135deg,#0f2027 0%,#2c5364 100%)",
  "#e03e3e",
  "#d9730d",
  "#dfab01",
  "#0f7b6c",
  "#0b6e99",
  "#6940a5",
  "#ad1a72",
  "#37352f",
];

function isFragmentEmpty(frag: Y.XmlFragment) {
  let empty = true;
  const walk = (n: any) => {
    if (!empty) return;
    if (n instanceof Y.XmlText) {
      if (n.length > 0) empty = false;
    } else if (n instanceof Y.XmlElement) {
      if (!["blockGroup", "blockContainer", "paragraph"].includes(n.nodeName)) empty = false;
      else n.toArray().forEach(walk);
    }
  };
  frag.toArray().forEach(walk);
  return empty;
}

function useFragmentEmpty(id: string) {
  const [empty, setEmpty] = useState(() => isFragmentEmpty(contentFragment(id)));
  useEffect(() => {
    const frag = contentFragment(id);
    const update = () => setEmpty(isFragmentEmpty(frag));
    update();
    frag.observeDeep(update);
    return () => frag.unobserveDeep(update);
  }, [id]);
  return empty;
}

export function PageView({ pageId, inPeek }: { pageId: string; inPeek?: boolean }) {
  const page = usePage(pageId);
  const { pages } = useWorkspace();
  const dark = useIsDark();
  const [emojiAnchor, setEmojiAnchor] = useState<HTMLElement | null>(null);
  const [coverAnchor, setCoverAnchor] = useState<HTMLElement | null>(null);

  if (!page) {
    return (
      <div className="page-missing">
        <p>Cette page n'existe pas (ou plus).</p>
        <button className="btn-text" onClick={() => navigate(null)}>
          Retour à l'accueil
        </button>
      </div>
    );
  }

  const parent = page.parentId ? pages.get(page.parentId) : undefined;
  const isRow = parent?.kind === "database";
  const isDb = page.kind === "database";
  const subpages = !isDb ? childrenOf(pages, page.id) : [];
  const locked = !!page.locked || page.trashed;

  return (
    <div
      className={
        "page" +
        (page.fullWidth || isDb ? " full-width" : "") +
        (page.smallText ? " small-text" : "") +
        ` font-${page.font ?? "sans"}` +
        (inPeek ? " in-peek" : "")
      }
    >
      {page.trashed && (
        <div className="trash-banner">
          Cette page est dans la corbeille.
          <button className="btn-text" onClick={() => updatePage(page.id, { trashed: false }, false)}>
            Restaurer
          </button>
        </div>
      )}
      {page.cover && (
        <div className="cover" style={coverStyle(page.cover)}>
          {!locked && (
            <div className="cover-actions">
              <button onClick={(e) => setCoverAnchor(e.currentTarget)}>Changer la couverture</button>
              <button onClick={() => updatePage(page.id, { cover: "" })}>Retirer</button>
            </div>
          )}
        </div>
      )}
      <div className={"page-header" + (page.cover ? " has-cover" : "")}>
        {page.icon && (
          <button className="page-icon" disabled={locked} onClick={(e) => setEmojiAnchor(e.currentTarget)}>
            {page.icon}
          </button>
        )}
        {!locked && (
          <div className="page-header-actions">
            {!page.icon && (
              <button onClick={(e) => setEmojiAnchor(e.currentTarget)}>
                <Icon name="smile" size={14} /> Ajouter une icône
              </button>
            )}
            {!page.cover && (
              <button onClick={() => updatePage(page.id, { cover: COVERS[Math.floor(Math.random() * COVERS.length)] })}>
                <Icon name="image" size={14} /> Ajouter une couverture
              </button>
            )}
          </div>
        )}
        <TitleInput page={page} locked={locked} />
      </div>

      {isRow && parent && <PropertiesPanel db={parent} row={page} />}

      {isDb ? (
        <DatabaseView db={page} />
      ) : (
        <>
          <StartChooser page={page} isRow={isRow} />
          <PageEditor key={page.id} pageId={page.id} dark={dark} editable={!locked} />
          {subpages.length > 0 && <SubpageList pages={subpages} />}
        </>
      )}

      {emojiAnchor && (
        <Popover anchor={emojiAnchor} onClose={() => setEmojiAnchor(null)}>
          <EmojiPicker
            onPick={(e) => {
              updatePage(page.id, { icon: e });
              setEmojiAnchor(null);
            }}
            onRemove={() => {
              updatePage(page.id, { icon: "" });
              setEmojiAnchor(null);
            }}
          />
        </Popover>
      )}
      {coverAnchor && (
        <Popover anchor={coverAnchor} onClose={() => setCoverAnchor(null)} placement="bottom-end">
          <div className="cover-picker">
            <div className="menu-header">Couleurs et dégradés</div>
            <div className="cover-grid">
              {COVERS.map((c) => (
                <button key={c} className="cover-swatch" style={{ background: c }} onClick={() => updatePage(page.id, { cover: c })} />
              ))}
            </div>
            <button
              className="btn-text"
              onClick={async () => {
                const f = await pickFile("image/*");
                if (!f) return;
                const url = await fileToStorableUrl(f, 2000);
                updatePage(page.id, { cover: url });
                setCoverAnchor(null);
              }}
            >
              <Icon name="upload" size={14} /> Importer une image
            </button>
            <button
              className="btn-text"
              onClick={() => {
                const u = prompt("Adresse de l'image (https://…)");
                if (u) updatePage(page.id, { cover: u });
                setCoverAnchor(null);
              }}
            >
              <Icon name="link" size={14} /> Lien vers une image
            </button>
          </div>
        </Popover>
      )}
      <div className="page-footer muted">
        Créée le {fmtDateTime(page.createdAt)} · Modifiée le {fmtDateTime(page.updatedAt)}
      </div>
    </div>
  );
}

function TitleInput({ page, locked }: { page: PageData; locked: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(page.title);
  const focused = useRef(false);

  // Mise à jour depuis un autre appareil (sauf si on est en train de taper)
  useEffect(() => {
    if (!focused.current) setValue(page.title);
  }, [page.title]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = el.scrollHeight + "px";
  }, [value]);

  // Focus automatique sur une nouvelle page
  useEffect(() => {
    if (!page.title && Date.now() - page.createdAt < 5000 && !locked) ref.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.id]);

  return (
    <textarea
      ref={ref}
      className="page-title"
      rows={1}
      placeholder="Sans titre"
      value={value}
      readOnly={locked}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        if (value !== page.title) updatePage(page.id, { title: value });
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/\n/g, "");
        setValue(v);
        updatePage(page.id, { title: v });
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || (e.key === "ArrowDown" && e.currentTarget.selectionStart === value.length)) {
          e.preventDefault();
          const ed = openEditors.get(page.id);
          if (ed) {
            ed.focus();
            try {
              ed.setTextCursorPosition(ed.document[0], "start");
            } catch {}
          }
        }
      }}
    />
  );
}

function PropertiesPanel({ db, row }: { db: PageData; row: PageData }) {
  const [add, setAdd] = useState<HTMLElement | null>(null);
  const [menu, setMenu] = useState<{ propId: string; anchor: HTMLElement } | null>(null);
  const schema = (db.schema ?? []).filter((p) => p.type !== "title");
  return (
    <div className="props-panel">
      {schema.map((p) => (
        <div key={p.id} className="prop-row">
          <button className="prop-name" onClick={(e) => setMenu({ propId: p.id, anchor: e.currentTarget })}>
            <Icon name={propIcon(p.type)} size={14} />
            <span>{p.name}</span>
          </button>
          <div className="prop-value">
            <PropCell dbId={db.id} row={row} prop={p} />
          </div>
        </div>
      ))}
      <button className="btn-text add-prop" onClick={(e) => setAdd(e.currentTarget)}>
        <Icon name="plus" size={14} /> Ajouter une propriété
      </button>
      {add && (
        <Popover anchor={add} onClose={() => setAdd(null)}>
          <AddPropertyMenu dbId={db.id} onClose={() => setAdd(null)} />
        </Popover>
      )}
      {menu && (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)}>
          <PropertyMenu dbId={db.id} prop={(db.schema ?? []).find((p) => p.id === menu.propId)!} onClose={() => setMenu(null)} />
        </Popover>
      )}
      <div className="props-divider" />
    </div>
  );
}

function StartChooser({ page, isRow }: { page: PageData; isRow: boolean }) {
  const empty = useFragmentEmpty(page.id);
  const [dismissed, setDismissed] = useState(false);
  const recent = Date.now() - page.createdAt < 24 * 3600 * 1000;
  if (isRow || !empty || dismissed || !recent || page.locked || page.initMarkdown) return null;
  const db = (t: ViewType) => () => makeDatabase(page.id, t);
  return (
    <div className="start-chooser">
      <div className="muted">Commencer avec :</div>
      <div className="start-options">
        <button onClick={() => setDismissed(true)}>
          <span>📄</span> Page vide
        </button>
        {!isRow && (
          <>
            <button onClick={db("table")}>
              <span>🗃️</span> Tableau
            </button>
            <button onClick={db("board")}>
              <span>🗂️</span> Kanban
            </button>
            <button onClick={db("calendar")}>
              <span>📅</span> Calendrier
            </button>
            <button onClick={db("list")}>
              <span>📋</span> Liste
            </button>
            <button onClick={db("gallery")}>
              <span>🖼️</span> Galerie
            </button>
          </>
        )}
      </div>
      <div className="muted" style={{ marginTop: 8 }}>
        Modèles :
      </div>
      <div className="start-options">
        {TEMPLATES.map((t) => (
          <button
            key={t.name}
            onClick={() => {
              if (t.database) {
                makeDatabase(page.id, t.database.view);
                t.database.setup(page.id);
                updatePage(page.id, { title: page.title || t.title, icon: page.icon || t.icon });
                return;
              }
              updatePage(page.id, {
                title: page.title || t.title,
                icon: page.icon || t.icon,
                initMarkdown: t.markdown!(),
              });
            }}
          >
            <span>{t.icon}</span> {t.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function SubpageList({ pages }: { pages: PageData[] }) {
  return (
    <div className="subpages">
      <div className="menu-header">Sous-pages</div>
      {pages.map((p) => (
        <div key={p.id} className="page-link-block" onClick={() => navigate(p.id)}>
          <span className="page-link-icon">{defaultIcon(p)}</span>
          <span className="page-link-title">{displayTitle(p)}</span>
        </div>
      ))}
    </div>
  );
}

export { createPage };
