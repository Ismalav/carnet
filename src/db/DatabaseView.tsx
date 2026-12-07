import { useMemo, useState } from "react";
import type { Filter, PageData, PropDef, ViewDef, ViewType } from "../store/types";
import {
  childrenOf,
  createPage,
  defaultView,
  uid,
  updateSchema,
  updateView,
  updateViews,
  useWorkspace,
} from "../store/doc";
import { setPrefs, usePrefs } from "../lib/prefs";
import { openPeek } from "../lib/router";
import { Icon } from "../ui/Icon";
import { Menu, Popover } from "../ui/Popover";
import { AddPropertyMenu, defaultsFromFilters, matchFilter, opsFor, propIcon, sortRows, valueToText } from "./props";
import { BoardView, CalendarView, GalleryView, ListView, TableView } from "./views";

export const VIEW_TYPES: { type: ViewType; label: string; icon: string }[] = [
  { type: "table", label: "Tableau", icon: "table" },
  { type: "board", label: "Kanban", icon: "board" },
  { type: "list", label: "Liste", icon: "list" },
  { type: "gallery", label: "Galerie", icon: "gallery" },
  { type: "calendar", label: "Calendrier", icon: "calendar" },
];

export function DatabaseView({ db }: { db: PageData }) {
  const { pages } = useWorkspace();
  const prefs = usePrefs();
  const schema = db.schema ?? [];
  const views = db.views?.length ? db.views : [defaultView("table", schema)];
  const viewId = prefs.viewByDb[db.id];
  const view = views.find((v) => v.id === viewId) ?? views[0];
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [menu, setMenu] = useState<{ kind: string; anchor: HTMLElement; viewId?: string } | null>(null);

  const allRows = useMemo(() => childrenOf(pages, db.id), [pages, db.id]);
  const rows = useMemo(() => {
    let r = allRows.filter((row) => view.filters.every((f) => matchFilter(row, f, schema.find((p) => p.id === f.propId))));
    if (search.trim()) {
      const q = search.toLowerCase();
      r = r.filter((row) => schema.some((p) => valueToText(row, p).toLowerCase().includes(q)));
    }
    return sortRows(r, view.sorts, schema);
  }, [allRows, view, schema, search]);

  const setView = (id: string) => setPrefs((p) => ({ viewByDb: { ...p.viewByDb, [db.id]: id } }));
  const patchView = (patch: Partial<ViewDef>) => {
    if (!db.views?.length) updateViews(db.id, () => [{ ...view, ...patch }]);
    else updateView(db.id, view.id, patch);
  };

  const newRow = (props: Record<string, any> = {}, open = true) => {
    const id = createPage({ parentId: db.id, props: { ...defaultsFromFilters(view.filters, schema), ...props } });
    if (open) openPeek(id);
    return id;
  };

  const visibleProps = schema.filter((p) => !view.hidden.includes(p.id));

  const common = { db, view, rows, schema, visibleProps, patchView, newRow };

  return (
    <div className="database">
      <div className="db-toolbar">
        <div className="view-tabs">
          {views.map((v) => (
            <button
              key={v.id}
              className={"view-tab" + (v.id === view.id ? " active" : "")}
              onClick={(e) => (v.id === view.id ? setMenu({ kind: "view", anchor: e.currentTarget, viewId: v.id }) : setView(v.id))}
            >
              <Icon name={VIEW_TYPES.find((t) => t.type === v.type)?.icon ?? "table"} size={14} />
              {v.name}
            </button>
          ))}
          <button className="icon-btn" title="Ajouter une vue" onClick={(e) => setMenu({ kind: "addView", anchor: e.currentTarget })}>
            <Icon name="plus" size={14} />
          </button>
        </div>
        <div className="db-actions">
          {view.type === "board" && (
            <button className="tool-btn" onClick={(e) => setMenu({ kind: "group", anchor: e.currentTarget })}>
              Grouper{view.groupBy ? ` : ${schema.find((p) => p.id === view.groupBy)?.name ?? "?"}` : ""}
            </button>
          )}
          {view.type === "calendar" && (
            <button className="tool-btn" onClick={(e) => setMenu({ kind: "dateProp", anchor: e.currentTarget })}>
              Date{view.dateProp ? ` : ${schema.find((p) => p.id === view.dateProp)?.name ?? "?"}` : ""}
            </button>
          )}
          <button className={"tool-btn" + (view.filters.length ? " active" : "")} onClick={(e) => setMenu({ kind: "filter", anchor: e.currentTarget })}>
            <Icon name="filter" size={14} /> <span className="hide-mobile">Filtrer</span>
            {view.filters.length ? ` ${view.filters.length}` : ""}
          </button>
          <button className={"tool-btn" + (view.sorts.length ? " active" : "")} onClick={(e) => setMenu({ kind: "sort", anchor: e.currentTarget })}>
            <Icon name="sort" size={14} /> <span className="hide-mobile">Trier</span>
            {view.sorts.length ? ` ${view.sorts.length}` : ""}
          </button>
          <button className="tool-btn" onClick={(e) => setMenu({ kind: "props", anchor: e.currentTarget })}>
            <Icon name="eye" size={14} /> <span className="hide-mobile">Propriétés</span>
          </button>
          {searchOpen ? (
            <input
              className="input db-search"
              autoFocus
              placeholder="Rechercher…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onBlur={() => !search && setSearchOpen(false)}
            />
          ) : (
            <button className="tool-btn" onClick={() => setSearchOpen(true)}>
              <Icon name="search" size={14} />
            </button>
          )}
          <button className="btn-primary" onClick={() => newRow()}>
            Nouveau
          </button>
        </div>
      </div>

      {view.type === "table" && <TableView {...common} />}
      {view.type === "board" && <BoardView {...common} />}
      {view.type === "list" && <ListView {...common} />}
      {view.type === "gallery" && <GalleryView {...common} />}
      {view.type === "calendar" && <CalendarView {...common} />}

      {menu?.kind === "addView" && (
        <Menu
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          items={VIEW_TYPES.map((t) => ({
            label: t.label,
            icon: <Icon name={t.icon} size={14} />,
            onClick: () => {
              const v = defaultView(t.type, schema);
              updateViews(db.id, (vs) => [...(vs.length ? vs : views), v]);
              setView(v.id);
            },
          }))}
        />
      )}
      {menu?.kind === "view" && (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)}>
          <div className="menu" style={{ width: 220 }}>
            <input className="input" defaultValue={view.name} autoFocus onChange={(e) => patchView({ name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && setMenu(null)} />
            <div className="menu-header">Disposition</div>
            {VIEW_TYPES.map((t) => (
              <button
                key={t.type}
                className="menu-item"
                onClick={() => {
                  const d = defaultView(t.type, schema);
                  patchView({ type: t.type, groupBy: view.groupBy ?? d.groupBy, dateProp: view.dateProp ?? d.dateProp });
                }}
              >
                <span className="menu-icon">
                  <Icon name={t.icon} size={14} />
                </span>
                <span className="menu-label">{t.label}</span>
                {view.type === t.type && <Icon name="check" size={14} />}
              </button>
            ))}
            <div className="menu-divider" />
            <button
              className="menu-item"
              onClick={() => {
                const copy = { ...structuredClone(view), id: uid(), name: view.name + " (copie)" };
                updateViews(db.id, (vs) => [...(vs.length ? vs : views), copy]);
                setView(copy.id);
                setMenu(null);
              }}
            >
              <span className="menu-icon">
                <Icon name="copy" size={14} />
              </span>
              Dupliquer la vue
            </button>
            {views.length > 1 && (
              <button
                className="menu-item danger"
                onClick={() => {
                  updateViews(db.id, (vs) => vs.filter((v) => v.id !== view.id));
                  setMenu(null);
                }}
              >
                <span className="menu-icon">
                  <Icon name="trash" size={14} />
                </span>
                Supprimer la vue
              </button>
            )}
          </div>
        </Popover>
      )}
      {menu?.kind === "group" && (
        <Menu
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          items={[
            { header: "Grouper par" },
            ...schema
              .filter((p) => p.type === "select" || p.type === "status")
              .map((p) => ({ label: p.name, icon: <Icon name={propIcon(p.type)} size={14} />, checked: view.groupBy === p.id, onClick: () => patchView({ groupBy: p.id }) })),
            { divider: true },
            {
              label: "Nouvelle propriété Statut",
              icon: <Icon name="plus" size={14} />,
              onClick: () => {
                const id = uid(6);
                updateSchema(db.id, (s) => [...s, { id, name: "Statut", type: "status", options: [] }]);
                patchView({ groupBy: id });
              },
            },
          ]}
        />
      )}
      {menu?.kind === "dateProp" && (
        <Menu
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          items={[
            { header: "Afficher selon" },
            ...schema
              .filter((p) => p.type === "date" || p.type === "created_time" || p.type === "updated_time")
              .map((p) => ({ label: p.name, icon: <Icon name="calendar" size={14} />, checked: view.dateProp === p.id, onClick: () => patchView({ dateProp: p.id }) })),
            { divider: true },
            {
              label: "Nouvelle propriété Date",
              icon: <Icon name="plus" size={14} />,
              onClick: () => {
                const id = uid(6);
                updateSchema(db.id, (s) => [...s, { id, name: "Date", type: "date" }]);
                patchView({ dateProp: id });
              },
            },
          ]}
        />
      )}
      {menu?.kind === "filter" && (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} placement="bottom-end">
          <FilterEditor schema={schema} filters={view.filters} onChange={(filters) => patchView({ filters })} />
        </Popover>
      )}
      {menu?.kind === "sort" && (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} placement="bottom-end">
          <SortEditor schema={schema} view={view} onChange={(sorts) => patchView({ sorts })} />
        </Popover>
      )}
      {menu?.kind === "props" && (
        <Popover anchor={menu.anchor} onClose={() => setMenu(null)} placement="bottom-end">
          <PropsVisibility db={db} view={view} patchView={patchView} />
        </Popover>
      )}
    </div>
  );
}

function PropsVisibility({ db, view, patchView }: { db: PageData; view: ViewDef; patchView: (p: Partial<ViewDef>) => void }) {
  const [add, setAdd] = useState<HTMLElement | null>(null);
  const schema = db.schema ?? [];
  return (
    <div className="menu" style={{ width: 260 }}>
      <div className="menu-header">Propriétés affichées</div>
      {schema.map((p) => {
        const hidden = view.hidden.includes(p.id);
        return (
          <button
            key={p.id}
            className="menu-item"
            disabled={p.type === "title"}
            onClick={() => patchView({ hidden: hidden ? view.hidden.filter((h) => h !== p.id) : [...view.hidden, p.id] })}
          >
            <span className="menu-icon">
              <Icon name={propIcon(p.type)} size={14} />
            </span>
            <span className="menu-label">{p.name}</span>
            <Icon name={hidden ? "eyeOff" : "eye"} size={14} className={hidden ? "muted" : ""} />
          </button>
        );
      })}
      <div className="menu-divider" />
      <button className="menu-item" onClick={(e) => setAdd(e.currentTarget)}>
        <span className="menu-icon">
          <Icon name="plus" size={14} />
        </span>
        Nouvelle propriété
      </button>
      {add && (
        <Popover anchor={add} onClose={() => setAdd(null)} placement="right-start">
          <AddPropertyMenu dbId={db.id} onClose={() => setAdd(null)} />
        </Popover>
      )}
    </div>
  );
}

function FilterEditor({ schema, filters, onChange }: { schema: PropDef[]; filters: Filter[]; onChange: (f: Filter[]) => void }) {
  const set = (id: string, patch: Partial<Filter>) => onChange(filters.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  return (
    <div className="filter-editor">
      {!filters.length && <div className="muted pad">Aucun filtre. Les lignes doivent respecter tous les filtres.</div>}
      {filters.map((f) => {
        const prop = schema.find((p) => p.id === f.propId);
        const ops = prop ? opsFor(prop.type) : [];
        const needsValue = !["empty", "not_empty", "checked", "unchecked"].includes(f.op);
        return (
          <div key={f.id} className="filter-row">
            <select className="input" value={f.propId} onChange={(e) => {
              const p = schema.find((x) => x.id === e.target.value)!;
              set(f.id, { propId: p.id, op: opsFor(p.type)[0].op, value: undefined });
            }}>
              {schema.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select className="input" value={f.op} onChange={(e) => set(f.id, { op: e.target.value as any })}>
              {ops.map((o) => (
                <option key={o.op} value={o.op}>
                  {o.label}
                </option>
              ))}
            </select>
            {needsValue && prop && (
              <>
                {prop.type === "select" || prop.type === "status" || prop.type === "multi_select" ? (
                  <select className="input" value={f.value ?? ""} onChange={(e) => set(f.id, { value: e.target.value })}>
                    <option value="">—</option>
                    {(prop.options ?? []).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                ) : prop.type === "date" || prop.type === "created_time" || prop.type === "updated_time" ? (
                  <span className="filter-date">
                    <input type="date" className="input" value={f.value === "today" ? "" : f.value ?? ""} onChange={(e) => set(f.id, { value: e.target.value })} />
                    <label className="row-check">
                      <input type="checkbox" checked={f.value === "today"} onChange={(e) => set(f.id, { value: e.target.checked ? "today" : "" })} />
                      aujourd'hui
                    </label>
                  </span>
                ) : (
                  <input className="input" type={prop.type === "number" ? "number" : "text"} value={f.value ?? ""} placeholder="Valeur…" onChange={(e) => set(f.id, { value: e.target.value })} />
                )}
              </>
            )}
            <button className="icon-btn" onClick={() => onChange(filters.filter((x) => x.id !== f.id))}>
              <Icon name="close" size={14} />
            </button>
          </div>
        );
      })}
      <button
        className="btn-text"
        onClick={() => {
          const p = schema[0];
          onChange([...filters, { id: uid(6), propId: p.id, op: opsFor(p.type)[0].op }]);
        }}
      >
        <Icon name="plus" size={14} /> Ajouter un filtre
      </button>
    </div>
  );
}

function SortEditor({ schema, view, onChange }: { schema: PropDef[]; view: ViewDef; onChange: (s: ViewDef["sorts"]) => void }) {
  const sorts = view.sorts;
  return (
    <div className="filter-editor">
      {!sorts.length && <div className="muted pad">Aucun tri. Ordre manuel.</div>}
      {sorts.map((s, i) => (
        <div key={i} className="filter-row">
          <select className="input" value={s.propId} onChange={(e) => onChange(sorts.map((x, j) => (j === i ? { ...x, propId: e.target.value } : x)))}>
            {schema.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select className="input" value={s.dir} onChange={(e) => onChange(sorts.map((x, j) => (j === i ? { ...x, dir: e.target.value as any } : x)))}>
            <option value="asc">Croissant</option>
            <option value="desc">Décroissant</option>
          </select>
          <button className="icon-btn" onClick={() => onChange(sorts.filter((_, j) => j !== i))}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
      <button className="btn-text" onClick={() => onChange([...sorts, { propId: schema[0].id, dir: "asc" }])}>
        <Icon name="plus" size={14} /> Ajouter un tri
      </button>
    </div>
  );
}
