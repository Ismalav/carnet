// Calendrier global : regroupe tout ce qui a une date dans toutes les bases de données.
import { useEffect, useMemo, useRef, useState } from "react";
import type { DateValue, PageData, PropDef } from "../store/types";
import { createPage, displayTitle, defaultIcon, getOrCreateAgenda, isInTrash, setProp, useWorkspace, metaMap, createDatabase, updateSchema } from "../store/doc";
import { cleanDate, dateOf, todayStr, RemindRepeatFields } from "../db/props";
import { expand } from "../lib/recurrence";
import { openPeek, navigate } from "../lib/router";
import { setPrefs, usePrefs, useIsMobile } from "../lib/prefs";
import { Icon } from "../ui/Icon";
import { Popover } from "../ui/Popover";

type Mode = "month" | "week" | "agenda";

interface Source {
  db: PageData;
  prop: PropDef;
  color: string;
}
interface Ev {
  key: string;
  row: PageData;
  src: Source;
  start: string;
  end: string;
  time?: string;
  endTime?: string;
  recurring?: boolean;
  remind?: boolean;
}

const PALETTE = ["#2383e2", "#e03e3e", "#0f7b6c", "#d9730d", "#6940a5", "#ad1a72", "#c29500", "#64473a", "#4e7c8a"];
const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const HOUR_H = 48;

// ---------- Dates ----------
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s: string, n: number) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const diffDays = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
const mondayOf = (s: string) => addDays(s, -((parse(s).getDay() + 6) % 7));
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
const fromMin = (m: number) => `${pad(Math.floor(Math.min(m, 1439) / 60))}:${pad(Math.min(m, 1439) % 60)}`;

function hashColor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// ---------- Données ----------
function useCalendarData(anchor: string) {
  const { pages } = useWorkspace();
  const prefs = usePrefs();
  return useMemo(() => {
    const agendaId = metaMap.get("agendaDb");
    const sources: Source[] = [];
    pages.forEach((p) => {
      if (p.kind !== "database" || isInTrash(pages, p.id)) return;
      const prop = p.schema?.find((x) => x.type === "date");
      if (!prop) return;
      sources.push({ db: p, prop, color: p.id === agendaId ? PALETTE[0] : hashColor(p.id) });
    });
    sources.sort((a, b) => (a.db.id === agendaId ? -1 : b.db.id === agendaId ? 1 : displayTitle(a.db).localeCompare(displayTitle(b.db))));
    const hidden = new Set(prefs.calHidden ?? []);
    const byDb = new Map(sources.map((s) => [s.db.id, s]));
    const events: Ev[] = [];
    // fenêtre assez large pour toutes les vues autour de la date affichée
    const from = addDays(anchor, -45);
    const to = addDays(anchor, 75);
    pages.forEach((row) => {
      if (row.trashed || !row.parentId) return;
      const src = byDb.get(row.parentId);
      if (!src || hidden.has(src.db.id)) return;
      const d = dateOf(row.props?.[src.prop.id]);
      if (!d?.start) return;
      for (const o of expand(d, from, to)) {
        events.push({ key: row.id + o.start, row, src, start: o.start, end: o.end, time: d.time, endTime: d.endTime, recurring: !!d.repeat, remind: d.remind !== undefined });
      }
    });
    events.sort((a, b) => (a.time ? 1 : 0) - (b.time ? 1 : 0) || (a.time ?? "").localeCompare(b.time ?? "") || a.row.title.localeCompare(b.row.title));
    return { sources, events, hidden };
  }, [pages, prefs.calHidden, anchor]);
}

function eventsOn(events: Ev[], day: string) {
  return events.filter((e) => e.start <= day && e.end >= day);
}

/** Déplace un événement (en conservant sa durée) */
function moveEvent(ev: Ev, day: string, time?: string) {
  const cur = dateOf(ev.row.props?.[ev.src.prop.id]);
  if (!cur) return;
  // pour un événement répété, on décale toute la série
  const delta = diffDays(ev.start, day);
  const next: DateValue = { ...cur, start: addDays(cur.start, delta) };
  if (cur.end) next.end = addDays(cur.end, delta);
  if (time !== undefined) {
    const dur = cur.time && cur.endTime ? toMin(cur.endTime) - toMin(cur.time) : 60;
    next.time = time;
    next.endTime = fromMin(toMin(time) + Math.max(15, dur));
  }
  setProp(ev.row.id, ev.src.prop.id, cleanDate(next));
}

// ---------- Page ----------
export function CalendarPage() {
  const prefs = usePrefs();
  const mobile = useIsMobile();
  const mode: Mode = prefs.calMode ?? (mobile ? "agenda" : "month");
  const [anchor, setAnchor] = useState(todayStr());
  const { sources, events, hidden } = useCalendarData(anchor);
  const [create, setCreate] = useState<{ at: { x: number; y: number } | HTMLElement; day: string; time?: string } | null>(null);
  const [calMenu, setCalMenu] = useState<HTMLElement | null>(null);

  const step = (dir: number) => {
    if (mode === "month") {
      const d = parse(anchor);
      setAnchor(ymd(new Date(d.getFullYear(), d.getMonth() + dir, 1)));
    } else if (mode === "week") setAnchor(addDays(anchor, 7 * dir));
    else setAnchor(addDays(anchor, 30 * dir));
  };

  const title =
    mode === "week"
      ? (() => {
          const mon = parse(mondayOf(anchor));
          const sun = parse(addDays(mondayOf(anchor), 6));
          const sameMonth = mon.getMonth() === sun.getMonth();
          return sameMonth
            ? `${mon.getDate()} – ${sun.getDate()} ${sun.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}`
            : `${mon.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} – ${sun.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}`;
        })()
      : parse(anchor).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

  const onCreate = (at: { x: number; y: number } | HTMLElement, day: string, time?: string) => setCreate({ at, day, time });

  return (
    <div className="calpage">
      <div className="calpage-head">
        <h1>
          <span>📅</span> Calendrier
        </h1>
        <span className="spacer" />
        <button className="btn" onClick={() => window.dispatchEvent(new Event("carnet:open-quick"))} title="Rappel rapide (Ctrl J)">
          ⏰ <span>Rappel</span>
        </button>
        <button className="btn-primary" onClick={(e) => onCreate(e.currentTarget, anchor === todayStr() || mode !== "month" ? todayStr() : anchor)}>
          <Icon name="plus" size={14} /> <span className="hide-mobile">Événement</span>
        </button>
      </div>
      <div className="calpage-toolbar">
        <button className="tool-btn" onClick={() => setAnchor(todayStr())}>
          Aujourd'hui
        </button>
        <button className="icon-btn" onClick={() => step(-1)} title="Précédent">
          <Icon name="chevronLeft" />
        </button>
        <button className="icon-btn" onClick={() => step(1)} title="Suivant">
          <Icon name="chevronRight" />
        </button>
        <h3 className="calpage-title">{title}</h3>
        <span className="spacer" />
        <button className="tool-btn" onClick={(e) => setCalMenu(e.currentTarget)}>
          <Icon name="eye" size={14} /> <span className="hide-mobile">Calendriers</span>
        </button>
        <div className="segmented small">
          {(
            [
              ["month", "Mois"],
              ["week", "Semaine"],
              ["agenda", "Agenda"],
            ] as const
          ).map(([m, l]) => (
            <button key={m} className={mode === m ? "active" : ""} onClick={() => setPrefs({ calMode: m })}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {mode === "month" && <MonthView anchor={anchor} events={events} onCreate={onCreate} />}
      {mode === "week" && <WeekView anchor={anchor} events={events} onCreate={onCreate} />}
      {mode === "agenda" && <AgendaView anchor={anchor} events={events} onCreate={onCreate} />}

      {create && <QuickCreate {...create} sources={sources} onClose={() => setCreate(null)} />}
      {calMenu && (
        <Popover anchor={calMenu} onClose={() => setCalMenu(null)} placement="bottom-end">
          <div className="menu" style={{ width: 260 }}>
            <div className="menu-header">Calendriers affichés</div>
            {!sources.length && <div className="muted pad">Aucune base avec une date pour l'instant.</div>}
            {sources.map((s) => {
              const off = hidden.has(s.db.id);
              return (
                <div key={s.db.id} className="menu-item cal-src">
                  <input
                    type="checkbox"
                    checked={!off}
                    style={{ accentColor: s.color }}
                    onChange={() =>
                      setPrefs((p) => ({
                        calHidden: off ? (p.calHidden ?? []).filter((x) => x !== s.db.id) : [...(p.calHidden ?? []), s.db.id],
                      }))
                    }
                  />
                  <span className="cal-dot" style={{ background: s.color }} />
                  <span className="menu-label">{displayTitle(s.db)}</span>
                  <button className="icon-btn small" title="Ouvrir la base" onClick={() => navigate(s.db.id)}>
                    <Icon name="external" size={12} />
                  </button>
                </div>
              );
            })}
            <div className="menu-divider" />
            <button
              className="menu-item"
              onClick={() => {
                const name = prompt("Nom du nouveau calendrier :");
                if (!name?.trim()) return;
                const id = createDatabase(null, "calendar", name.trim());
                // on garde seulement Nom + Date
                updateSchema(id, (s) => s.filter((p) => p.type === "title" || p.type === "date"));
                setCalMenu(null);
              }}
            >
              <span className="menu-icon">
                <Icon name="plus" size={14} />
              </span>
              Nouveau calendrier
            </button>
          </div>
        </Popover>
      )}
    </div>
  );
}

// ---------- Pastille d'événement ----------
function EventChip({ ev, day, draggable = true }: { ev: Ev; day?: string; draggable?: boolean }) {
  const showTime = ev.time && (!day || day === ev.start);
  return (
    <div
      className={"ev-chip" + (ev.time ? " timed" : "")}
      style={{ ["--ev" as any]: ev.src.color }}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/carnet-event", ev.row.id);
        dragging = ev;
      }}
      onClick={(e) => {
        e.stopPropagation();
        openPeek(ev.row.id);
      }}
      title={`${displayTitle(ev.row)} — ${displayTitle(ev.src.db)}`}
    >
      {showTime && <span className="ev-time">{ev.time}</span>}
      <span className="ev-title">{ev.row.icon ? ev.row.icon + " " : ""}{displayTitle(ev.row)}</span>
      {ev.recurring && <span className="ev-mark">↻</span>}
      {ev.remind && <span className="ev-mark">🔔</span>}
    </div>
  );
}

let dragging: Ev | null = null;

// ---------- Mois ----------
function MonthView({ anchor, events, onCreate }: { anchor: string; events: Ev[]; onCreate: (at: any, day: string) => void }) {
  const month = parse(anchor).getMonth();
  const first = ymd(new Date(parse(anchor).getFullYear(), month, 1));
  const start = mondayOf(first);
  const weeks = parse(addDays(start, 35)).getMonth() === month ? 6 : 5;
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const today = todayStr();
  const [over, setOver] = useState<string | null>(null);
  const [more, setMore] = useState<{ day: string; anchor: HTMLElement } | null>(null);
  const MAX = 4;

  return (
    <div className="month" style={{ gridTemplateRows: `auto repeat(${weeks}, minmax(0, 1fr))` }}>
      {DAYS.map((d) => (
        <div key={d} className="month-dayname">
          {d}
        </div>
      ))}
      {days.map((day) => {
        const list = eventsOn(events, day);
        return (
          <div
            key={day}
            className={"month-cell" + (parse(day).getMonth() !== month ? " out" : "") + (day === today ? " today" : "") + (over === day ? " over" : "")}
            onClick={(e) => onCreate({ x: e.clientX, y: e.clientY }, day)}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              setOver(day);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              if (dragging) moveEvent(dragging, day);
              dragging = null;
            }}
          >
            <div className="month-num">
              <span>{parse(day).getDate() === 1 ? parse(day).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : parse(day).getDate()}</span>
            </div>
            {list.slice(0, list.length > MAX ? MAX - 1 : MAX).map((ev) => (
              <EventChip key={ev.key} ev={ev} day={day} />
            ))}
            {list.length > MAX && (
              <button
                className="month-more"
                onClick={(e) => {
                  e.stopPropagation();
                  setMore({ day, anchor: e.currentTarget });
                }}
              >
                {list.length - MAX + 1} de plus
              </button>
            )}
          </div>
        );
      })}
      {more && (
        <Popover anchor={more.anchor} onClose={() => setMore(null)}>
          <div className="menu" style={{ width: 260 }}>
            <div className="menu-header">{parse(more.day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</div>
            {eventsOn(events, more.day).map((ev) => (
              <EventChip key={ev.key} ev={ev} day={more.day} draggable={false} />
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

// ---------- Semaine ----------
function WeekView({ anchor, events, onCreate }: { anchor: string; events: Ev[]; onCreate: (at: any, day: string, time?: string) => void }) {
  const mobile = useIsMobile();
  const mon = mondayOf(anchor);
  const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const today = todayStr();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = HOUR_H * 7.5;
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  const slotTime = (e: React.MouseEvent | React.DragEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const mins = Math.max(0, Math.min(1425, Math.floor(((e.clientY - r.top) / HOUR_H) * 4) * 15));
    return fromMin(mins);
  };

  return (
    <div className="week">
      <div className="week-head">
        <div className="week-gutter" />
        {days.map((d) => (
          <div key={d} className={"week-dayhead" + (d === today ? " today" : "")}>
            <span>{DAYS[(parse(d).getDay() + 6) % 7]}</span>
            <b>{parse(d).getDate()}</b>
          </div>
        ))}
      </div>
      <div className="week-allday">
        <div className="week-gutter small muted">{mobile ? "" : "Journée"}</div>
        {days.map((d) => (
          <div
            key={d}
            className="week-allday-cell"
            onClick={(e) => onCreate({ x: e.clientX, y: e.clientY }, d)}
            onDragOver={(e) => dragging && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging) {
                const cur = dateOf(dragging.row.props?.[dragging.src.prop.id]);
                if (cur) {
                  const delta = diffDays(dragging.start, d);
                  setProp(dragging.row.id, dragging.src.prop.id, cleanDate({ ...cur, start: addDays(cur.start, delta), end: cur.end ? addDays(cur.end, delta) : undefined, time: undefined, endTime: undefined }));
                }
              }
              dragging = null;
            }}
          >
            {eventsOn(events, d)
              .filter((e) => !e.time)
              .map((ev) => (
                <EventChip key={ev.key} ev={ev} day={d} />
              ))}
          </div>
        ))}
      </div>
      <div className="week-scroll" ref={scrollRef}>
        <div className="week-grid" style={{ height: HOUR_H * 24 }}>
          <div className="week-gutter hours">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="hour-label" style={{ top: h * HOUR_H }}>
                {h ? `${pad(h)}:00` : ""}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const timed = eventsOn(events, d).filter((e) => e.time);
            // Placement en colonnes pour les événements qui se chevauchent
            const placed: { ev: Ev; top: number; height: number; lane: number }[] = [];
            const laneEnds: number[] = [];
            for (const ev of timed) {
              const s = ev.start === d ? toMin(ev.time!) : 0;
              let e2 = ev.end === d || ev.end === ev.start ? (ev.endTime ? toMin(ev.endTime) : s + 60) : 1440;
              if (e2 <= s) e2 = s + 30;
              let lane = laneEnds.findIndex((end) => end <= s);
              if (lane === -1) {
                lane = laneEnds.length;
                laneEnds.push(e2);
              } else laneEnds[lane] = e2;
              placed.push({ ev, top: (s / 60) * HOUR_H, height: Math.max(22, ((e2 - s) / 60) * HOUR_H - 2), lane });
            }
            const lanes = Math.max(1, laneEnds.length);
            return (
              <div
                key={d}
                className={"week-col" + (d === today ? " today" : "")}
                onClick={(e) => {
                  const t = slotTime(e, e.currentTarget);
                  onCreate({ x: e.clientX, y: e.clientY }, d, fromMin(Math.floor(toMin(t) / 30) * 30));
                }}
                onDragOver={(e) => dragging && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging) moveEvent(dragging, d, slotTime(e, e.currentTarget));
                  dragging = null;
                }}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="hour-line" style={{ top: h * HOUR_H }} />
                ))}
                {placed.map(({ ev, top, height, lane }) => (
                  <div
                    key={ev.key}
                    className="week-ev"
                    style={{ top, height, left: `${(lane / lanes) * 100}%`, width: `${100 / lanes}%`, ["--ev" as any]: ev.src.color }}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/carnet-event", ev.row.id);
                      dragging = ev;
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      openPeek(ev.row.id);
                    }}
                  >
                    <b>{displayTitle(ev.row)}</b>
                    <span>
                      {ev.time}
                      {ev.endTime ? `–${ev.endTime}` : ""}
                    </span>
                  </div>
                ))}
                {d === today && <div className="now-line" style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_H }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------- Agenda (liste) ----------
function AgendaView({ anchor, events, onCreate }: { anchor: string; events: Ev[]; onCreate: (at: any, day: string) => void }) {
  const today = todayStr();
  const from = anchor;
  const to = addDays(anchor, 60);
  const days: { day: string; list: Ev[] }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const list = eventsOn(events, d);
    if (list.length || d === today) days.push({ day: d, list });
  }
  return (
    <div className="agenda">
      {days.map(({ day, list }) => (
        <div key={day} className={"agenda-day" + (day === today ? " today" : "")}>
          <div className="agenda-date">
            <b>{parse(day).getDate()}</b>
            <span>{parse(day).toLocaleDateString("fr-FR", { weekday: "short", month: "short" })}</span>
          </div>
          <div className="agenda-list">
            {!list.length && (
              <button className="btn-text" onClick={(e) => onCreate(e.currentTarget, day)}>
                Rien de prévu aujourd'hui — ajouter un événement
              </button>
            )}
            {list.map((ev) => (
              <div key={ev.key} className="agenda-item" onClick={() => openPeek(ev.row.id)}>
                <span className="cal-dot" style={{ background: ev.src.color }} />
                <span className="agenda-time">{ev.time && ev.start === day ? `${ev.time}${ev.endTime ? "–" + ev.endTime : ""}` : "Journée"}</span>
                <span className="agenda-title">
                  {defaultIcon(ev.row) !== "📄" ? defaultIcon(ev.row) + " " : ""}
                  {displayTitle(ev.row)}
                  {ev.recurring && <span className="ev-mark"> ↻</span>}
                  {ev.remind && <span className="ev-mark"> 🔔</span>}
                </span>
                <span className="muted small agenda-src">{displayTitle(ev.src.db)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      {days.length <= 1 && !days[0]?.list.length && <p className="muted pad">Aucun événement dans les 60 prochains jours.</p>}
    </div>
  );
}

// ---------- Création rapide ----------
function QuickCreate({
  at,
  day,
  time,
  sources,
  onClose,
}: {
  at: { x: number; y: number } | HTMLElement;
  day: string;
  time?: string;
  sources: Source[];
  onClose: () => void;
}) {
  const agendaId = metaMap.get("agendaDb");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(day);
  const [allDay, setAllDay] = useState(!time);
  const [start, setStart] = useState(time ?? "09:00");
  const [end, setEnd] = useState(fromMin(toMin(time ?? "09:00") + 60));
  const [target, setTarget] = useState<string>(sources.find((s) => s.db.id === agendaId)?.db.id ?? "__agenda");
  const [extra, setExtra] = useState<Partial<DateValue>>({ remind: time ? 10 : undefined });

  const save = (open = false) => {
    let dbId: string;
    let propId: string;
    if (target === "__agenda") {
      const a = getOrCreateAgenda();
      dbId = a.dbId;
      propId = a.dateProp;
    } else {
      const s = sources.find((x) => x.db.id === target)!;
      dbId = s.db.id;
      propId = s.prop.id;
    }
    const base: DateValue = allDay ? { start: date } : { start: date, end: date, time: start, endTime: end > start ? end : undefined };
    const value: DateValue = { ...base, ...extra };
    if (allDay && value.remind !== undefined && ![0, 1440, 2880, 10080].includes(value.remind)) value.remind = 0;
    const id = createPage({ parentId: dbId, title: title.trim(), props: { [propId]: cleanDate(value) } });
    onClose();
    if (open) openPeek(id);
  };

  return (
    <Popover anchor={at} onClose={onClose} width={300}>
      <div className="quick-create">
        <input
          className="input big-input"
          autoFocus
          placeholder="Titre de l'événement"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
        <input type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <label className="row-check">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Toute la journée
        </label>
        {!allDay && (
          <div className="date-row">
            <input
              type="time"
              className="input"
              value={start}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                const dur = toMin(end) - toMin(start);
                setStart(v);
                setEnd(fromMin(toMin(v) + Math.max(15, dur)));
              }}
            />
            <span className="muted">→</span>
            <input type="time" className="input" value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} />
          </div>
        )}
        <div className="quick-extra">
          <RemindRepeatFields d={{ start: date, time: allDay ? undefined : start, ...extra }} onChange={(p) => setExtra((x) => ({ ...x, ...p }))} />
        </div>
        <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
          {!sources.some((s) => s.db.id === agendaId) && <option value="__agenda">📅 Agenda (nouveau)</option>}
          {sources.map((s) => (
            <option key={s.db.id} value={s.db.id}>
              {defaultIcon(s.db)} {displayTitle(s.db)}
            </option>
          ))}
        </select>
        <div className="row-actions">
          <button className="btn-primary" onClick={() => save()}>
            Créer
          </button>
          <button className="btn-text" onClick={() => save(true)}>
            Créer et ouvrir
          </button>
        </div>
      </div>
    </Popover>
  );
}
