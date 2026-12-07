import { useEffect, useRef, useState } from "react";
import type { Color, DateValue, Filter, FilterOp, PageData, PropDef, PropType, Repeat, SelectOption, Sort } from "../store/types";
import { REMIND_ALLDAY, REMIND_TIMED, REPEAT_LABELS } from "../lib/recurrence";
import { randomColor, setProp, uid, updatePage, updateSchema } from "../store/doc";
import { Icon } from "../ui/Icon";
import { Popover } from "../ui/Popover";

export const PROP_TYPES: { type: PropType; label: string; icon: string }[] = [
  { type: "text", label: "Texte", icon: "text" },
  { type: "number", label: "Nombre", icon: "hash" },
  { type: "select", label: "Sélection", icon: "chevronDown" },
  { type: "multi_select", label: "Sélection multiple", icon: "list" },
  { type: "status", label: "Statut", icon: "circleDot" },
  { type: "date", label: "Date", icon: "calendar" },
  { type: "checkbox", label: "Case à cocher", icon: "checkSquare" },
  { type: "url", label: "URL", icon: "link" },
  { type: "email", label: "E-mail", icon: "mail" },
  { type: "phone", label: "Téléphone", icon: "phone" },
  { type: "created_time", label: "Date de création", icon: "clock" },
  { type: "updated_time", label: "Dernière modification", icon: "clock" },
];

export function propIcon(type: PropType) {
  if (type === "title") return "text";
  return PROP_TYPES.find((t) => t.type === type)?.icon ?? "text";
}

export const COLORS: { id: Color; label: string }[] = [
  { id: "gray", label: "Gris" },
  { id: "brown", label: "Marron" },
  { id: "orange", label: "Orange" },
  { id: "yellow", label: "Jaune" },
  { id: "green", label: "Vert" },
  { id: "blue", label: "Bleu" },
  { id: "purple", label: "Violet" },
  { id: "pink", label: "Rose" },
  { id: "red", label: "Rouge" },
];

const isSelectLike = (t: PropType) => t === "select" || t === "status" || t === "multi_select";

// ---------- Valeurs ----------
export function getValue(row: PageData, prop: PropDef): any {
  switch (prop.type) {
    case "title":
      return row.title;
    case "created_time":
      return row.createdAt;
    case "updated_time":
      return row.updatedAt;
    default:
      return row.props?.[prop.id];
  }
}

function asArray(v: any): string[] {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null || v === "") return [];
  return [String(v)];
}

export function fmtDate(s?: string) {
  if (!s) return "";
  const [y, m, d] = s.split("-").map(Number);
  if (!y) return s;
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(ts?: number) {
  if (!ts) return "";
  return new Date(ts).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtNumber(v: any, prop: PropDef) {
  if (v === undefined || v === null || v === "") return "";
  const n = Number(v);
  if (isNaN(n)) return String(v);
  switch (prop.numberFormat) {
    case "euro":
      return n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
    case "dollar":
      return n.toLocaleString("fr-FR", { style: "currency", currency: "USD" });
    case "percent":
      return n.toLocaleString("fr-FR") + " %";
    default:
      return n.toLocaleString("fr-FR");
  }
}

export function dateOf(v: any): DateValue | null {
  if (!v) return null;
  if (typeof v === "string") return { start: v };
  if (typeof v === "object" && v.start) return v;
  return null;
}

export function valueToText(row: PageData, prop: PropDef): string {
  const v = getValue(row, prop);
  if (v === undefined || v === null) return "";
  switch (prop.type) {
    case "select":
    case "status":
    case "multi_select":
      return asArray(v)
        .map((id) => prop.options?.find((o) => o.id === id)?.name ?? "")
        .filter(Boolean)
        .join(", ");
    case "checkbox":
      return v ? "Oui" : "Non";
    case "date": {
      const d = dateOf(v);
      if (!d) return "";
      let s = fmtDate(d.start) + (d.time ? " " + d.time : "");
      const sameDay = !d.end || d.end === d.start;
      if (!sameDay) s += " → " + fmtDate(d.end) + (d.endTime ? " " + d.endTime : "");
      else if (d.time && d.endTime) s += "–" + d.endTime;
      if (d.repeat) s += " ↻";
      if (d.remind !== undefined) s += " 🔔";
      return s;
    }
    case "created_time":
    case "updated_time":
      return fmtDateTime(v);
    case "number":
      return fmtNumber(v, prop);
    default:
      return Array.isArray(v) ? v.join(", ") : typeof v === "object" ? "" : String(v);
  }
}

function sortKey(row: PageData, prop: PropDef): any {
  const v = getValue(row, prop);
  switch (prop.type) {
    case "number":
      return v === undefined || v === "" ? null : Number(v);
    case "checkbox":
      return v ? 1 : 0;
    case "date": {
      const d = dateOf(v);
      return d ? d.start + (d.time ?? "") : null;
    }
    case "created_time":
    case "updated_time":
      return v ?? null;
    case "select":
    case "status": {
      const idx = prop.options?.findIndex((o) => o.id === asArray(v)[0]) ?? -1;
      return idx === -1 ? null : idx;
    }
    default:
      return valueToText(row, prop).toLowerCase() || null;
  }
}

export function sortRows(rows: PageData[], sorts: Sort[], schema: PropDef[]) {
  const active = sorts.map((s) => ({ s, p: schema.find((p) => p.id === s.propId) })).filter((x) => x.p);
  const res = [...rows].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  if (!active.length) return res;
  return res.sort((a, b) => {
    for (const { s, p } of active) {
      const ka = sortKey(a, p!);
      const kb = sortKey(b, p!);
      if (ka === kb) continue;
      if (ka === null) return 1; // les vides à la fin
      if (kb === null) return -1;
      const c = ka < kb ? -1 : 1;
      return s.dir === "asc" ? c : -c;
    }
    return 0;
  });
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export { todayStr };

function tsToDateStr(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function matchFilter(row: PageData, f: Filter, prop: PropDef | undefined): boolean {
  if (!prop) return true;
  const v = getValue(row, prop);
  const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
  switch (f.op) {
    case "empty":
      return empty;
    case "not_empty":
      return !empty;
    case "checked":
      return !!v;
    case "unchecked":
      return !v;
  }
  if (f.value === undefined || f.value === "" || (Array.isArray(f.value) && !f.value.length)) return true;
  if (isSelectLike(prop.type)) {
    const vals = asArray(v);
    const want = asArray(f.value);
    switch (f.op) {
      case "is":
      case "contains":
        return want.some((w) => vals.includes(w));
      case "is_not":
      case "not_contains":
        return !want.some((w) => vals.includes(w));
    }
    return true;
  }
  if (prop.type === "number") {
    const n = Number(v);
    const w = Number(f.value);
    if (empty) return f.op === "is_not";
    switch (f.op) {
      case "is":
        return n === w;
      case "is_not":
        return n !== w;
      case "gt":
        return n > w;
      case "lt":
        return n < w;
    }
    return true;
  }
  if (prop.type === "date" || prop.type === "created_time" || prop.type === "updated_time") {
    const s = prop.type === "date" ? dateOf(v)?.start : v ? tsToDateStr(v) : undefined;
    const w = f.value === "today" ? todayStr() : f.value;
    if (!s) return false;
    switch (f.op) {
      case "is":
        return s === w;
      case "before":
        return s < w;
      case "after":
        return s > w;
      case "is_not":
        return s !== w;
    }
    return true;
  }
  const text = valueToText(row, prop).toLowerCase();
  const w = String(f.value).toLowerCase();
  switch (f.op) {
    case "contains":
      return text.includes(w);
    case "not_contains":
      return !text.includes(w);
    case "is":
      return text === w;
    case "is_not":
      return text !== w;
  }
  return true;
}

export function opsFor(type: PropType): { op: FilterOp; label: string }[] {
  const empty = [
    { op: "empty" as const, label: "est vide" },
    { op: "not_empty" as const, label: "n'est pas vide" },
  ];
  switch (type) {
    case "checkbox":
      return [
        { op: "checked", label: "est cochée" },
        { op: "unchecked", label: "n'est pas cochée" },
      ];
    case "number":
      return [
        { op: "is", label: "=" },
        { op: "is_not", label: "≠" },
        { op: "gt", label: ">" },
        { op: "lt", label: "<" },
        ...empty,
      ];
    case "select":
    case "status":
      return [{ op: "is", label: "est" }, { op: "is_not", label: "n'est pas" }, ...empty];
    case "multi_select":
      return [{ op: "contains", label: "contient" }, { op: "not_contains", label: "ne contient pas" }, ...empty];
    case "date":
    case "created_time":
    case "updated_time":
      return [
        { op: "is", label: "est le" },
        { op: "before", label: "est avant" },
        { op: "after", label: "est après" },
        ...empty,
      ];
    default:
      return [
        { op: "contains", label: "contient" },
        { op: "not_contains", label: "ne contient pas" },
        { op: "is", label: "est" },
        { op: "is_not", label: "n'est pas" },
        ...empty,
      ];
  }
}

/** Valeurs par défaut d'une nouvelle ligne pour qu'elle reste visible avec les filtres actifs */
export function defaultsFromFilters(filters: Filter[], schema: PropDef[]) {
  const props: Record<string, any> = {};
  for (const f of filters) {
    const p = schema.find((x) => x.id === f.propId);
    if (!p || p.type === "title") continue;
    if ((p.type === "select" || p.type === "status") && f.op === "is" && f.value) props[p.id] = asArray(f.value)[0];
    if (p.type === "multi_select" && f.op === "contains" && f.value) props[p.id] = asArray(f.value);
    if (p.type === "checkbox" && f.op === "checked") props[p.id] = true;
    if ((p.type === "text" || p.type === "url") && f.op === "is" && f.value) props[p.id] = f.value;
  }
  return props;
}

// ---------- Affichage ----------
export function OptionTag({ opt, onRemove }: { opt?: SelectOption; onRemove?: () => void }) {
  if (!opt) return null;
  return (
    <span className={`tag tag-${opt.color}`}>
      {opt.name}
      {onRemove && (
        <button
          className="tag-x"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          ×
        </button>
      )}
    </span>
  );
}

export function PropDisplay({ row, prop, compact }: { row: PageData; prop: PropDef; compact?: boolean }) {
  const v = getValue(row, prop);
  switch (prop.type) {
    case "select":
    case "status":
    case "multi_select":
      return (
        <span className="tags">
          {asArray(v).map((id) => (
            <OptionTag key={id} opt={prop.options?.find((o) => o.id === id)} />
          ))}
        </span>
      );
    case "checkbox":
      return (
        <span className={"checkbox" + (v ? " checked" : "")}>{v ? <Icon name="check" size={12} /> : null}</span>
      );
    case "url":
      return v ? (
        <a className="prop-link" href={/^https?:/.test(v) ? v : "https://" + v} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          {compact ? String(v).replace(/^https?:\/\//, "") : v}
        </a>
      ) : null;
    case "email":
      return v ? (
        <a className="prop-link" href={"mailto:" + v} onClick={(e) => e.stopPropagation()}>
          {v}
        </a>
      ) : null;
    case "phone":
      return v ? (
        <a className="prop-link" href={"tel:" + v} onClick={(e) => e.stopPropagation()}>
          {v}
        </a>
      ) : null;
    default:
      return <span className="prop-text">{valueToText(row, prop)}</span>;
  }
}

// ---------- Édition ----------
export function OptionPicker({
  dbId,
  prop,
  value,
  onChange,
}: {
  dbId: string;
  prop: PropDef;
  value: any;
  onChange: (v: any) => void;
}) {
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<{ opt: SelectOption; anchor: HTMLElement } | null>(null);
  const multi = prop.type === "multi_select";
  const selected = asArray(value);
  const options = prop.options ?? [];
  const filtered = options.filter((o) => o.name.toLowerCase().includes(q.toLowerCase()));
  const exact = options.find((o) => o.name.toLowerCase() === q.trim().toLowerCase());

  const pick = (id: string) => {
    if (multi) onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
    else onChange(selected[0] === id ? undefined : id);
  };

  const create = () => {
    const name = q.trim();
    if (!name) return;
    if (exact) return pick(exact.id);
    const opt: SelectOption = { id: uid(6), name, color: randomColor() };
    updateSchema(dbId, (s) => s.map((p) => (p.id === prop.id ? { ...p, options: [...(p.options ?? []), opt] } : p)));
    if (multi) onChange([...selected, opt.id]);
    else onChange(opt.id);
    setQ("");
  };

  const editOpt = (id: string, patch: Partial<SelectOption> | null) => {
    updateSchema(dbId, (s) =>
      s.map((p) =>
        p.id === prop.id
          ? {
              ...p,
              options: patch === null ? (p.options ?? []).filter((o) => o.id !== id) : (p.options ?? []).map((o) => (o.id === id ? { ...o, ...patch } : o)),
            }
          : p
      )
    );
  };

  return (
    <div className="option-picker">
      <div className="option-input">
        {selected.map((id) => (
          <OptionTag key={id} opt={options.find((o) => o.id === id)} onRemove={() => pick(id)} />
        ))}
        <input
          autoFocus
          value={q}
          placeholder={selected.length ? "" : "Chercher ou créer une option"}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") create();
            if (e.key === "Backspace" && !q && selected.length) pick(selected[selected.length - 1]);
          }}
        />
      </div>
      <div className="menu-header">Sélectionne une option ou crée-en une</div>
      {filtered.map((o) => (
        <div key={o.id} className="option-row" onClick={() => pick(o.id)}>
          <OptionTag opt={o} />
          <span className="spacer" />
          {selected.includes(o.id) && <Icon name="check" size={14} />}
          <button
            className="icon-btn small"
            onClick={(e) => {
              e.stopPropagation();
              setEditing({ opt: o, anchor: e.currentTarget });
            }}
          >
            <Icon name="dots" size={14} />
          </button>
        </div>
      ))}
      {q.trim() && !exact && (
        <div className="option-row" onClick={create}>
          <span className="muted">Créer</span> <OptionTag opt={{ id: "", name: q.trim(), color: "gray" }} />
        </div>
      )}
      {editing && (
        <Popover anchor={editing.anchor} onClose={() => setEditing(null)} placement="right-start">
          <div className="menu" style={{ width: 200 }}>
            <input
              className="input"
              defaultValue={editing.opt.name}
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && setEditing(null)}
              onChange={(e) => e.target.value.trim() && editOpt(editing.opt.id, { name: e.target.value })}
            />
            <button
              className="menu-item danger"
              onClick={() => {
                editOpt(editing.opt.id, null);
                setEditing(null);
              }}
            >
              <span className="menu-icon">
                <Icon name="trash" size={14} />
              </span>
              Supprimer
            </button>
            <div className="menu-header">Couleurs</div>
            {COLORS.map((c) => (
              <button
                key={c.id}
                className="menu-item"
                onClick={() => {
                  editOpt(editing.opt.id, { color: c.id });
                  setEditing({ ...editing, opt: { ...editing.opt, color: c.id } });
                }}
              >
                <span className={`color-dot tag-${c.id}`} />
                <span className="menu-label">{c.label}</span>
                {editing.opt.color === c.id && <Icon name="check" size={14} />}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

/** Retire les champs vides (Yjs n'aime pas les undefined) */
export function cleanDate(d: DateValue): DateValue {
  const o: any = { start: d.start };
  if (d.end) o.end = d.end;
  if (d.time) o.time = d.time;
  if (d.time && d.endTime) o.endTime = d.endTime;
  if (d.repeat) {
    o.repeat = d.repeat;
    if (d.until) o.until = d.until;
    if (d.skip?.length) o.skip = [...d.skip];
  }
  if (typeof d.remind === "number" && d.remind >= 0) o.remind = d.remind;
  return o;
}

/** Menus Rappel + Répéter (éditeur de date et création rapide) */
export function RemindRepeatFields({ d, onChange }: { d: DateValue | null; onChange: (patch: Partial<DateValue>) => void }) {
  const remindList = d?.time ? REMIND_TIMED : REMIND_ALLDAY;
  return (
    <>
      <label>
        Rappel
        <select className="input" value={d?.remind ?? -1} onChange={(e) => onChange({ remind: Number(e.target.value) < 0 ? undefined : Number(e.target.value) })}>
          <option value={-1}>Aucun</option>
          {remindList.map(([m, l]) => (
            <option key={m} value={m}>
              {l}
            </option>
          ))}
          {d?.remind !== undefined && !remindList.some(([m]) => m === d.remind) && <option value={d.remind}>{d.remind} min avant</option>}
        </select>
      </label>
      <label>
        Répéter
        <select className="input" value={d?.repeat ?? ""} onChange={(e) => onChange({ repeat: (e.target.value || undefined) as Repeat | undefined, until: e.target.value ? d?.until : undefined })}>
          <option value="">Jamais</option>
          {(Object.keys(REPEAT_LABELS) as Repeat[]).map((r) => (
            <option key={r} value={r}>
              {REPEAT_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {d?.repeat && (
        <label>
          Jusqu'au (facultatif)
          <input type="date" className="input" value={d.until ?? ""} min={d.start} onChange={(e) => onChange({ until: e.target.value || undefined })} />
        </label>
      )}
    </>
  );
}

function addHour(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${String(Math.min(23, h + 1)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function DateEditor({ value, onChange }: { value: any; onChange: (v: DateValue | undefined) => void }) {
  const d = dateOf(value);
  const [withEnd, setWithEnd] = useState(!!d?.end || !!d?.endTime);
  const [withTime, setWithTime] = useState(!!d?.time);
  const emit = (patch: Partial<DateValue>) => {
    const start = patch.start ?? d?.start ?? todayStr();
    onChange(cleanDate({ ...(d ?? { start }), ...patch, start }));
  };
  return (
    <div className="date-editor">
      <label>
        Début
        <span className="date-row">
          <input type="date" className="input" value={d?.start ?? ""} onChange={(e) => (e.target.value ? emit({ start: e.target.value }) : onChange(undefined))} />
          {withTime && <input type="time" className="input time" value={d?.time ?? ""} onChange={(e) => emit({ time: e.target.value || undefined })} />}
        </span>
      </label>
      {withEnd && (
        <label>
          Fin
          <span className="date-row">
            <input type="date" className="input" value={d?.end ?? d?.start ?? ""} min={d?.start} onChange={(e) => emit({ end: e.target.value || undefined })} />
            {withTime && <input type="time" className="input time" value={d?.endTime ?? ""} onChange={(e) => emit({ endTime: e.target.value || undefined })} />}
          </span>
        </label>
      )}
      <label className="row-check">
        <input
          type="checkbox"
          checked={withEnd}
          onChange={(e) => {
            setWithEnd(e.target.checked);
            if (!d) return;
            if (e.target.checked) emit({ end: d.start, endTime: d.time ? addHour(d.time) : undefined });
            else emit({ end: undefined, endTime: undefined });
          }}
        />
        Date de fin
      </label>
      <label className="row-check">
        <input
          type="checkbox"
          checked={withTime}
          onChange={(e) => {
            setWithTime(e.target.checked);
            if (e.target.checked) emit({ time: d?.time ?? "09:00", endTime: withEnd ? d?.endTime ?? "10:00" : undefined });
            else if (d) emit({ time: undefined, endTime: undefined });
          }}
        />
        Inclure l'heure
      </label>
      <RemindRepeatFields d={d} onChange={emit} />
      <div className="row-actions">
        <button className="btn-text" onClick={() => emit({ start: todayStr() })}>
          Aujourd'hui
        </button>
        <button className="btn-text" onClick={() => onChange(undefined)}>
          Effacer
        </button>
      </div>
    </div>
  );
}

function cleanValue(v: any) {
  // Les objets venant de Yjs sont déjà en lecture seule : on copie
  return v && typeof v === "object" && !Array.isArray(v) ? { ...v } : v;
}

/** Cellule éditable (tableau, panneau de propriétés) */
export function PropCell({ dbId, row, prop, onOpen }: { dbId: string; row: PageData; prop: PropDef; onOpen?: () => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [editingText, setEditingText] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const v = getValue(row, prop);

  const set = (val: any) => {
    if (prop.type === "title") updatePage(row.id, { title: val ?? "" });
    else setProp(row.id, prop.id, cleanValue(val));
  };

  const readonly = prop.type === "created_time" || prop.type === "updated_time";

  if (prop.type === "checkbox") {
    return (
      <div className="cell cell-checkbox" onClick={() => set(!v)}>
        <PropDisplay row={row} prop={prop} />
      </div>
    );
  }

  const textual = ["title", "text", "number", "url", "email", "phone"].includes(prop.type);

  if (textual && editingText) {
    return (
      <div className="cell editing">
        <TextInput
          initial={v ?? ""}
          multiline={prop.type === "text" || prop.type === "title"}
          type={prop.type === "number" ? "number" : "text"}
          onDone={(val) => {
            setEditingText(false);
            if (prop.type === "number") set(val === "" ? undefined : Number(val));
            else set(val);
          }}
        />
      </div>
    );
  }

  return (
    <>
      <div
        ref={ref}
        className={"cell" + (readonly ? " readonly" : "") + (prop.type === "title" ? " cell-title" : "")}
        onClick={() => {
          if (readonly) return;
          // Sur mobile, toucher le titre ouvre la ligne (comme Notion)
          if (prop.type === "title" && onOpen && window.matchMedia("(max-width: 800px)").matches) return onOpen();
          if (textual) setEditingText(true);
          else setAnchor(ref.current);
        }}
      >
        {prop.type === "title" ? (
          <>
            <span className="cell-title-text">{row.icon && <span className="cell-icon">{row.icon}</span>}{row.title || <span className="muted">Sans titre</span>}</span>
            {onOpen && (
              <button
                className="open-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen();
                }}
              >
                <Icon name="maximize" size={12} /> Ouvrir
              </button>
            )}
          </>
        ) : (
          <PropDisplay row={row} prop={prop} compact />
        )}
      </div>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} width={prop.type === "date" ? 260 : 300}>
          {prop.type === "date" ? (
            <DateEditor value={v} onChange={set} />
          ) : (
            <OptionPicker
              dbId={dbId}
              prop={prop}
              value={v}
              onChange={(val) => {
                set(val);
                if (prop.type !== "multi_select") setAnchor(null);
              }}
            />
          )}
        </Popover>
      )}
    </>
  );
}

function TextInput({ initial, onDone, multiline, type }: { initial: any; onDone: (v: string) => void; multiline?: boolean; type?: string }) {
  const [val, setVal] = useState(String(initial ?? ""));
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone(val);
  };
  const ref = useRef<any>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select?.();
  }, []);
  const common = {
    ref,
    value: val,
    className: "cell-input",
    onChange: (e: any) => setVal(e.target.value),
    onBlur: finish,
    onKeyDown: (e: any) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        finish();
      }
      if (e.key === "Escape") {
        done.current = true;
        onDone(String(initial ?? ""));
      }
    },
  };
  return multiline ? <textarea rows={1} {...common} /> : <input type={type} {...common} />;
}

// ---------- Menu d'en-tête de colonne ----------
export function PropertyMenu({
  dbId,
  prop,
  onClose,
  onSort,
  onFilter,
  onHide,
}: {
  dbId: string;
  prop: PropDef;
  onClose: () => void;
  onSort?: (dir: "asc" | "desc") => void;
  onFilter?: () => void;
  onHide?: () => void;
}) {
  const [typeOpen, setTypeOpen] = useState<HTMLElement | null>(null);
  const update = (patch: Partial<PropDef>) => updateSchema(dbId, (s) => s.map((p) => (p.id === prop.id ? { ...p, ...patch } : p)));
  return (
    <div className="menu" style={{ width: 240 }}>
      <input className="input" defaultValue={prop.name} autoFocus onChange={(e) => update({ name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && onClose()} />
      {prop.type !== "title" && (
        <button className="menu-item" onClick={(e) => setTypeOpen(e.currentTarget)}>
          <span className="menu-icon">
            <Icon name={propIcon(prop.type)} size={14} />
          </span>
          <span className="menu-label">Type : {PROP_TYPES.find((t) => t.type === prop.type)?.label}</span>
          <Icon name="chevronRight" size={14} />
        </button>
      )}
      {prop.type === "number" && (
        <>
          <div className="menu-header">Format</div>
          {(
            [
              ["plain", "Nombre"],
              ["euro", "Euro (€)"],
              ["dollar", "Dollar ($)"],
              ["percent", "Pourcentage"],
            ] as const
          ).map(([f, l]) => (
            <button key={f} className="menu-item" onClick={() => update({ numberFormat: f })}>
              <span className="menu-icon" />
              <span className="menu-label">{l}</span>
              {(prop.numberFormat ?? "plain") === f && <Icon name="check" size={14} />}
            </button>
          ))}
        </>
      )}
      <div className="menu-divider" />
      {onSort && (
        <>
          <button className="menu-item" onClick={() => (onSort("asc"), onClose())}>
            <span className="menu-icon">
              <Icon name="arrowUp" size={14} />
            </span>
            Trier croissant
          </button>
          <button className="menu-item" onClick={() => (onSort("desc"), onClose())}>
            <span className="menu-icon">
              <Icon name="arrowDown" size={14} />
            </span>
            Trier décroissant
          </button>
        </>
      )}
      {onFilter && (
        <button className="menu-item" onClick={() => (onFilter(), onClose())}>
          <span className="menu-icon">
            <Icon name="filter" size={14} />
          </span>
          Filtrer
        </button>
      )}
      {onHide && prop.type !== "title" && (
        <button className="menu-item" onClick={() => (onHide(), onClose())}>
          <span className="menu-icon">
            <Icon name="eyeOff" size={14} />
          </span>
          Masquer dans la vue
        </button>
      )}
      {prop.type !== "title" && (
        <>
          <button
            className="menu-item"
            onClick={() => {
              updateSchema(dbId, (s) => {
                const i = s.findIndex((p) => p.id === prop.id);
                const copy = { ...structuredClone(prop), id: uid(6), name: prop.name + " (copie)" };
                s.splice(i + 1, 0, copy);
                return s;
              });
              onClose();
            }}
          >
            <span className="menu-icon">
              <Icon name="copy" size={14} />
            </span>
            Dupliquer la propriété
          </button>
          <button
            className="menu-item danger"
            onClick={() => {
              if (confirm(`Supprimer la propriété « ${prop.name} » ?`)) {
                updateSchema(dbId, (s) => s.filter((p) => p.id !== prop.id));
                onClose();
              }
            }}
          >
            <span className="menu-icon">
              <Icon name="trash" size={14} />
            </span>
            Supprimer la propriété
          </button>
        </>
      )}
      {typeOpen && (
        <Popover anchor={typeOpen} onClose={() => setTypeOpen(null)} placement="right-start">
          <div className="menu">
            {PROP_TYPES.map((t) => (
              <button
                key={t.type}
                className="menu-item"
                onClick={() => {
                  const patch: Partial<PropDef> = { type: t.type };
                  if (isSelectLike(t.type) && !prop.options) patch.options = [];
                  update(patch);
                  setTypeOpen(null);
                }}
              >
                <span className="menu-icon">
                  <Icon name={t.icon} size={14} />
                </span>
                <span className="menu-label">{t.label}</span>
                {prop.type === t.type && <Icon name="check" size={14} />}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

export function addProperty(dbId: string, type: PropType = "text", name?: string) {
  const label = PROP_TYPES.find((t) => t.type === type)?.label ?? "Propriété";
  const p: PropDef = { id: uid(6), name: name ?? label, type };
  if (isSelectLike(type)) p.options = [];
  updateSchema(dbId, (s) => [...s, p]);
  return p.id;
}

export function AddPropertyMenu({ dbId, onClose, onAdded }: { dbId: string; onClose: () => void; onAdded?: (id: string) => void }) {
  return (
    <div className="menu">
      <div className="menu-header">Nouvelle propriété</div>
      {PROP_TYPES.map((t) => (
        <button
          key={t.type}
          className="menu-item"
          onClick={() => {
            const id = addProperty(dbId, t.type);
            onAdded?.(id);
            onClose();
          }}
        >
          <span className="menu-icon">
            <Icon name={t.icon} size={14} />
          </span>
          <span className="menu-label">{t.label}</span>
        </button>
      ))}
    </div>
  );
}
