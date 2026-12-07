import { useMemo, useRef, useState } from "react";
import type { DateValue, PageData, PropDef, ViewDef } from "../store/types";
import { duplicatePage, setProp, trashPage, updatePage, updateSchema, uid, randomColor } from "../store/doc";
import { openPeek } from "../lib/router";
import { Icon } from "../ui/Icon";
import { Menu, Popover } from "../ui/Popover";
import { expand } from "../lib/recurrence";
import { AddPropertyMenu, getValue, OptionTag, PropCell, PropDisplay, PropertyMenu, todayStr } from "./props";

export interface ViewProps {
  db: PageData;
  view: ViewDef;
  rows: PageData[];
  schema: PropDef[];
  visibleProps: PropDef[];
  patchView: (p: Partial<ViewDef>) => void;
  newRow: (props?: Record<string, any>, open?: boolean) => string;
}

function rowMenuItems(row: PageData) {
  return [
    { label: "Ouvrir", icon: <Icon name="maximize" size={14} />, onClick: () => openPeek(row.id) },
    { label: "Dupliquer", icon: <Icon name="copy" size={14} />, onClick: () => duplicatePage(row.id) },
    { divider: true },
    { label: "Supprimer", icon: <Icon name="trash" size={14} />, danger: true, onClick: () => trashPage(row.id) },
  ];
}

function isEmptyVal(v: any) {
  return v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && !v.length);
}

// ======================= TABLEAU =======================
export function TableView({ db, view, rows, visibleProps, patchView, newRow }: ViewProps) {
  const [headerMenu, setHeaderMenu] = useState<{ prop: PropDef; anchor: HTMLElement } | null>(null);
  const [addProp, setAddProp] = useState<HTMLElement | null>(null);
  const [rowMenu, setRowMenu] = useState<{ row: PageData; anchor: HTMLElement } | null>(null);
  const [liveWidths, setLiveWidths] = useState<Record<string, number>>({});
  const widthOf = (p: PropDef) => liveWidths[p.id] ?? view.widths?.[p.id] ?? (p.type === "title" ? 260 : p.type === "checkbox" ? 90 : 160);

  const startResize = (e: React.PointerEvent, p: PropDef) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = widthOf(p);
    let w = startW;
    const move = (ev: PointerEvent) => {
      w = Math.max(70, startW + ev.clientX - startX);
      setLiveWidths((s) => ({ ...s, [p.id]: w }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      patchView({ widths: { ...(view.widths ?? {}), [p.id]: w } });
      setLiveWidths({});
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className="table-scroll">
      <div className="db-table">
        <div className="tr th-row">
          <div className="gutter" />
          {visibleProps.map((p) => (
            <div key={p.id} className="th" style={{ width: widthOf(p) }} onClick={(e) => setHeaderMenu({ prop: p, anchor: e.currentTarget })}>
              <Icon name={p.type === "title" ? "text" : (PROP_ICON[p.type] ?? "text")} size={13} />
              <span className="th-name">{p.name}</span>
              <span className="resize-handle" onPointerDown={(e) => startResize(e, p)} onClick={(e) => e.stopPropagation()} />
            </div>
          ))}
          <div className="th th-add" onClick={(e) => setAddProp(e.currentTarget)} title="Ajouter une propriété">
            <Icon name="plus" size={14} />
          </div>
        </div>
        {rows.map((row) => (
          <div key={row.id} className="tr">
            <div className="gutter">
              <button className="icon-btn small row-handle" onClick={(e) => setRowMenu({ row, anchor: e.currentTarget })}>
                <Icon name="grip" size={14} />
              </button>
            </div>
            {visibleProps.map((p) => (
              <div key={p.id} className="td" style={{ width: widthOf(p) }}>
                <PropCell dbId={db.id} row={row} prop={p} onOpen={p.type === "title" ? () => openPeek(row.id) : undefined} />
              </div>
            ))}
            <div className="td td-fill" />
          </div>
        ))}
        <div className="tr add-row" onClick={() => newRow({}, false)}>
          <div className="gutter" />
          <div className="add-row-label">
            <Icon name="plus" size={14} /> Nouveau
          </div>
        </div>
        <div className="table-count">{rows.length} ligne{rows.length > 1 ? "s" : ""}</div>
      </div>

      {headerMenu && (
        <Popover anchor={headerMenu.anchor} onClose={() => setHeaderMenu(null)}>
          <PropertyMenu
            dbId={db.id}
            prop={headerMenu.prop}
            onClose={() => setHeaderMenu(null)}
            onSort={(dir) => patchView({ sorts: [{ propId: headerMenu.prop.id, dir }] })}
            onFilter={() => patchView({ filters: [...view.filters, { id: uid(6), propId: headerMenu.prop.id, op: headerMenu.prop.type === "checkbox" ? "checked" : headerMenu.prop.type === "number" || headerMenu.prop.type === "select" || headerMenu.prop.type === "status" || headerMenu.prop.type.includes("time") || headerMenu.prop.type === "date" ? "is" : "contains" }] })}
            onHide={() => patchView({ hidden: [...view.hidden, headerMenu.prop.id] })}
          />
        </Popover>
      )}
      {addProp && (
        <Popover anchor={addProp} onClose={() => setAddProp(null)} placement="bottom-end">
          <AddPropertyMenu dbId={db.id} onClose={() => setAddProp(null)} />
        </Popover>
      )}
      {rowMenu && <Menu anchor={rowMenu.anchor} onClose={() => setRowMenu(null)} items={rowMenuItems(rowMenu.row)} />}
    </div>
  );
}

const PROP_ICON: Record<string, string> = {
  text: "text",
  number: "hash",
  select: "chevronDown",
  multi_select: "list",
  status: "circleDot",
  date: "calendar",
  checkbox: "checkSquare",
  url: "link",
  email: "mail",
  phone: "phone",
  created_time: "clock",
  updated_time: "clock",
};

// ======================= Carte (Kanban / Galerie) =======================
function CardProps({ row, props }: { row: PageData; props: PropDef[] }) {
  return (
    <div className="card-props">
      {props
        .filter((p) => p.type !== "title" && !isEmptyVal(getValue(row, p)))
        .map((p) => (
          <div key={p.id} className="card-prop" title={p.name}>
            <PropDisplay row={row} prop={p} compact />
          </div>
        ))}
    </div>
  );
}

function CardTitle({ row }: { row: PageData }) {
  return (
    <div className="card-title">
      {row.icon && <span className="card-icon">{row.icon}</span>}
      {row.title || <span className="muted">Sans titre</span>}
    </div>
  );
}

// ======================= KANBAN =======================
export function BoardView({ db, view, rows, schema, visibleProps, patchView, newRow }: ViewProps) {
  const groupProp = schema.find((p) => p.id === view.groupBy && (p.type === "select" || p.type === "status"));
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ row: PageData; anchor: HTMLElement } | null>(null);
  const [colMenu, setColMenu] = useState<{ optId: string; anchor: HTMLElement } | null>(null);

  if (!groupProp) {
    return (
      <div className="empty-view">
        <p>Le Kanban regroupe les lignes selon une propriété « Sélection » ou « Statut ».</p>
        <button
          className="btn-primary"
          onClick={() => {
            const existing = schema.find((p) => p.type === "select" || p.type === "status");
            if (existing) return patchView({ groupBy: existing.id });
            const id = uid(6);
            updateSchema(db.id, (s) => [
              ...s,
              {
                id,
                name: "Statut",
                type: "status",
                options: [
                  { id: uid(6), name: "À faire", color: "red" },
                  { id: uid(6), name: "En cours", color: "yellow" },
                  { id: uid(6), name: "Terminé", color: "green" },
                ],
              },
            ]);
            patchView({ groupBy: id });
          }}
        >
          Grouper par statut
        </button>
      </div>
    );
  }

  const options = groupProp.options ?? [];
  const columns = [{ id: "__none", name: `Sans ${groupProp.name.toLowerCase()}`, color: "gray" as const }, ...options];
  const byCol = new Map<string, PageData[]>(columns.map((c) => [c.id, []]));
  for (const r of rows) {
    const v = getValue(r, groupProp);
    const key = v && byCol.has(v) ? v : "__none";
    byCol.get(key)!.push(r);
  }

  const drop = (colId: string, beforeId?: string) => {
    const id = dragId;
    setDragId(null);
    setOver(null);
    if (!id) return;
    setProp(id, groupProp.id, colId === "__none" ? undefined : colId);
    if (!view.sorts.length) {
      const list = byCol.get(colId)!.filter((r) => r.id !== id);
      const idx = beforeId ? list.findIndex((r) => r.id === beforeId) : -1;
      let order: number;
      if (idx === -1) order = (list.at(-1)?.order ?? 0) + 1;
      else order = ((list[idx - 1]?.order ?? list[idx].order - 1) + list[idx].order) / 2;
      updatePage(id, { order }, false);
    }
  };

  return (
    <div className="board">
      {columns.map((col) => {
        const items = byCol.get(col.id)!;
        if (col.id === "__none" && !items.length && !dragId) return null;
        return (
          <div
            key={col.id}
            className={"board-col" + (over === col.id ? " over" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(col.id);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              drop(col.id);
            }}
          >
            <div className="board-col-head">
              {col.id === "__none" ? <span className="muted">{col.name}</span> : <OptionTag opt={col as any} />}
              <span className="muted count">{items.length}</span>
              <span className="spacer" />
              {col.id !== "__none" && (
                <button className="icon-btn small" onClick={(e) => setColMenu({ optId: col.id, anchor: e.currentTarget })}>
                  <Icon name="dots" size={14} />
                </button>
              )}
              <button className="icon-btn small" onClick={() => newRow({ [groupProp.id]: col.id === "__none" ? undefined : col.id })}>
                <Icon name="plus" size={14} />
              </button>
            </div>
            <div className="board-cards">
              {items.map((row) => (
                <div
                  key={row.id}
                  className={"card" + (dragId === row.id ? " dragging" : "")}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", row.id);
                    setDragId(row.id);
                  }}
                  onDragEnd={() => setDragId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    drop(col.id, row.id);
                  }}
                  onClick={() => openPeek(row.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ row, anchor: e.currentTarget });
                  }}
                >
                  <CardTitle row={row} />
                  <CardProps row={row} props={visibleProps.filter((p) => p.id !== groupProp.id)} />
                  <button
                    className="icon-btn small card-menu"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenu({ row, anchor: e.currentTarget });
                    }}
                  >
                    <Icon name="dots" size={14} />
                  </button>
                </div>
              ))}
              <button className="add-card" onClick={() => newRow({ [groupProp.id]: col.id === "__none" ? undefined : col.id })}>
                <Icon name="plus" size={14} /> Nouveau
              </button>
            </div>
          </div>
        );
      })}
      <button
        className="board-add-col"
        onClick={() => {
          const name = prompt("Nom du nouveau groupe :");
          if (!name?.trim()) return;
          updateSchema(db.id, (s) =>
            s.map((p) => (p.id === groupProp.id ? { ...p, options: [...(p.options ?? []), { id: uid(6), name: name.trim(), color: randomColor() }] } : p))
          );
        }}
      >
        <Icon name="plus" size={14} /> Ajouter un groupe
      </button>
      {menu && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={rowMenuItems(menu.row)} />}
      {colMenu && (
        <Menu
          anchor={colMenu.anchor}
          onClose={() => setColMenu(null)}
          items={[
            {
              label: "Renommer",
              icon: <Icon name="text" size={14} />,
              onClick: () => {
                const cur = options.find((o) => o.id === colMenu.optId);
                const name = prompt("Nouveau nom :", cur?.name);
                if (name?.trim())
                  updateSchema(db.id, (s) =>
                    s.map((p) => (p.id === groupProp.id ? { ...p, options: (p.options ?? []).map((o) => (o.id === colMenu.optId ? { ...o, name: name.trim() } : o)) } : p))
                  );
              },
            },
            {
              label: "Supprimer le groupe",
              icon: <Icon name="trash" size={14} />,
              danger: true,
              onClick: () =>
                updateSchema(db.id, (s) => s.map((p) => (p.id === groupProp.id ? { ...p, options: (p.options ?? []).filter((o) => o.id !== colMenu.optId) } : p))),
            },
          ]}
        />
      )}
    </div>
  );
}

// ======================= LISTE =======================
export function ListView({ rows, visibleProps, newRow }: ViewProps) {
  const [menu, setMenu] = useState<{ row: PageData; anchor: HTMLElement } | null>(null);
  return (
    <div className="list-view">
      {rows.map((row) => (
        <div key={row.id} className="list-row" onClick={() => openPeek(row.id)}>
          <span className="list-icon">{row.icon || "📄"}</span>
          <span className="list-title">{row.title || <span className="muted">Sans titre</span>}</span>
          <span className="spacer" />
          <CardProps row={row} props={visibleProps} />
          <button
            className="icon-btn small"
            onClick={(e) => {
              e.stopPropagation();
              setMenu({ row, anchor: e.currentTarget });
            }}
          >
            <Icon name="dots" size={14} />
          </button>
        </div>
      ))}
      <button className="add-row-label list-add" onClick={() => newRow()}>
        <Icon name="plus" size={14} /> Nouveau
      </button>
      {menu && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={rowMenuItems(menu.row)} />}
    </div>
  );
}

// ======================= GALERIE =======================
export function GalleryView({ rows, visibleProps, newRow }: ViewProps) {
  return (
    <div className="gallery">
      {rows.map((row) => (
        <div key={row.id} className="gallery-card" onClick={() => openPeek(row.id)}>
          <div className="gallery-preview" style={row.cover ? coverStyle(row.cover) : undefined}>
            {!row.cover && <span className="gallery-icon">{row.icon || "📄"}</span>}
          </div>
          <div className="gallery-body">
            <CardTitle row={row} />
            <CardProps row={row} props={visibleProps} />
          </div>
        </div>
      ))}
      <button className="gallery-card gallery-add" onClick={() => newRow()}>
        <Icon name="plus" size={18} /> Nouveau
      </button>
    </div>
  );
}

export function coverStyle(cover: string): React.CSSProperties {
  if (cover.startsWith("data:") || cover.startsWith("http")) return { backgroundImage: `url("${cover}")`, backgroundSize: "cover", backgroundPosition: "center" };
  return { background: cover };
}

// ======================= CALENDRIER =======================
const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseYmd(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(s: string, n: number) {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
function diffDays(a: string, b: string) {
  return Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / 86400000);
}

export function CalendarView({ db, view, rows, schema, visibleProps, newRow, patchView }: ViewProps) {
  const dateProp = schema.find((p) => p.id === view.dateProp && (p.type === "date" || p.type === "created_time" || p.type === "updated_time"));
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const dragRef = useRef<string | null>(null);
  const dragFrom = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [noDateOpen, setNoDateOpen] = useState<HTMLElement | null>(null);

  const range = (row: PageData): { start: string; end: string } | null => {
    if (!dateProp) return null;
    const v = getValue(row, dateProp);
    if (!v) return null;
    if (typeof v === "number") {
      const s = ymd(new Date(v));
      return { start: s, end: s };
    }
    const d: DateValue = typeof v === "string" ? { start: v } : v;
    if (!d.start) return null;
    return { start: d.start, end: d.end && d.end >= d.start ? d.end : d.start };
  };

  const days = useMemo(() => {
    const first = new Date(month);
    const offset = (first.getDay() + 6) % 7; // lundi = 0
    const start = new Date(first);
    start.setDate(1 - offset);
    const res: string[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      res.push(ymd(d));
    }
    // 5 semaines suffisent souvent
    if (parseYmd(res[35]).getMonth() !== month.getMonth()) return res.slice(0, 35);
    return res;
  }, [month]);

  if (!dateProp) {
    return (
      <div className="empty-view">
        <p>Le calendrier place les lignes selon une propriété « Date ».</p>
        <button
          className="btn-primary"
          onClick={() => {
            const existing = schema.find((p) => p.type === "date");
            if (existing) return patchView({ dateProp: existing.id });
            const id = uid(6);
            updateSchema(db.id, (s) => [...s, { id, name: "Date", type: "date" }]);
            patchView({ dateProp: id });
          }}
        >
          Utiliser une propriété Date
        </button>
      </div>
    );
  }

  const byDay = new Map<string, PageData[]>();
  const noDate: PageData[] = [];
  for (const r of rows) {
    const rg = range(r);
    if (!rg) {
      noDate.push(r);
      continue;
    }
    const raw = getValue(r, dateProp);
    const occs = typeof raw === "object" && raw?.repeat ? expand(raw, days[0], days[days.length - 1]) : [rg];
    for (const oc of occs) {
      let d = oc.start;
      let guard = 0;
      while (d <= oc.end && guard++ < 366) {
        if (!byDay.has(d)) byDay.set(d, []);
        byDay.get(d)!.push(r);
        d = addDays(d, 1);
      }
    }
  }

  const today = todayStr();
  const editable = dateProp.type === "date";

  const moveTo = (rowId: string, day: string) => {
    const row = rows.find((r) => r.id === rowId);
    if (!row || !editable) return;
    const rg = range(row);
    if (!rg) return setProp(rowId, dateProp.id, { start: day });
    // décalage depuis le jour de l'occurrence déplacée (toute la série bouge)
    const delta = diffDays(dragFrom.current ?? rg.start, day);
    const cur = getValue(row, dateProp);
    const base = typeof cur === "object" && cur ? { ...cur } : {};
    const hadEnd = !!base.end;
    setProp(rowId, dateProp.id, hadEnd ? { ...base, start: addDays(rg.start, delta), end: addDays(rg.end, delta) } : { ...base, start: addDays(rg.start, delta) });
  };

  return (
    <div className="calendar">
      <div className="cal-head">
        <h3>{month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</h3>
        <span className="spacer" />
        {noDate.length > 0 && (
          <button className="tool-btn" onClick={(e) => setNoDateOpen(e.currentTarget)}>
            {noDate.length} sans date
          </button>
        )}
        <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          <Icon name="chevronLeft" />
        </button>
        <button
          className="tool-btn"
          onClick={() => {
            const d = new Date();
            setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
          }}
        >
          Aujourd'hui
        </button>
        <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
          <Icon name="chevronRight" />
        </button>
      </div>
      <div className="cal-grid">
        {DAYS.map((d) => (
          <div key={d} className="cal-dayname">
            {d}
          </div>
        ))}
        {days.map((day) => {
          const inMonth = parseYmd(day).getMonth() === month.getMonth();
          const items = byDay.get(day) ?? [];
          return (
            <div
              key={day}
              className={"cal-cell" + (inMonth ? "" : " out") + (day === today ? " today" : "") + (over === day ? " over" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(day);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                if (dragRef.current) moveTo(dragRef.current, day);
                dragRef.current = null;
              }}
            >
              <div className="cal-num">
                {editable && (
                  <button className="icon-btn small cal-add" onClick={() => newRow({ [dateProp.id]: { start: day } })}>
                    <Icon name="plus" size={12} />
                  </button>
                )}
                <span>{parseYmd(day).getDate()}</span>
              </div>
              {items.map((r) => (
                <div
                  key={r.id}
                  className="cal-event"
                  draggable={editable}
                  onDragStart={() => {
                    dragRef.current = r.id;
                    dragFrom.current = day;
                  }}
                  onClick={() => openPeek(r.id)}
                  title={r.title}
                >
                  {(() => {
                    const v = getValue(r, dateProp);
                    return typeof v === "object" && v?.time && v.start === day ? <span className="cal-time">{v.time} </span> : null;
                  })()}
                  {r.icon && <span>{r.icon} </span>}
                  {r.title || "Sans titre"}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {noDateOpen && (
        <Popover anchor={noDateOpen} onClose={() => setNoDateOpen(null)} placement="bottom-end">
          <div className="menu" style={{ width: 260 }}>
            {noDate.map((r) => (
              <button key={r.id} className="menu-item" onClick={() => (openPeek(r.id), setNoDateOpen(null))}>
                <span className="menu-icon">{r.icon || "📄"}</span>
                <span className="menu-label">{r.title || "Sans titre"}</span>
              </button>
            ))}
          </div>
        </Popover>
      )}
      <span hidden>{visibleProps.length}</span>
    </div>
  );
}
