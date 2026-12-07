// Fenêtre « Rappel rapide » : on écrit, on choisit quand, c'est réglé.
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "../ui/Popover";
import { Icon } from "../ui/Icon";
import { useWorkspace } from "../store/doc";
import { computeReminders, notifPrefs } from "../lib/reminders";
import { cancelReminder, createQuickReminder, parseQuick, presets, whenText } from "../lib/quickReminder";
import { ymd } from "../lib/recurrence";
import { openPeek } from "../lib/router";

const pad = (n: number) => String(n).padStart(2, "0");

export function QuickReminderModal({ onClose }: { onClose: () => void }) {
  const { pages } = useWorkspace();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<{ label: string; at: Date } | null>(null);
  const [custom, setCustom] = useState(false);
  const [cDate, setCDate] = useState(ymd(new Date()));
  const [cTime, setCTime] = useState(() => {
    const d = new Date(Date.now() + 60 * 60000);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [done, setDone] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 20000);
    return () => clearInterval(iv);
  }, []);

  const parsed = useMemo(() => parseQuick(text, now), [text, now]);
  const chips = useMemo(() => presets(now), [now]);
  const customAt = useMemo(() => {
    const [h, m] = cTime.split(":").map(Number);
    const [y, mo, d] = cDate.split("-").map(Number);
    return isNaN(h) || isNaN(y) ? null : new Date(y, mo - 1, d, h, m || 0);
  }, [cDate, cTime]);

  // Priorité : choix manuel > heure écrite dans le texte
  const at = custom ? customAt : picked?.at ?? parsed.at;
  const title = parsed.title || text.trim();
  const past = !!at && at.getTime() < Date.now() - 30000;
  const canSave = !!title && !!at && !past;

  const save = () => {
    if (!canSave) return;
    createQuickReminder(title, at!);
    setDone(`« ${title} » — ${whenText(at!, new Date())}`);
    setText("");
    setPicked(null);
    setCustom(false);
    input.current?.focus();
  };

  const upcoming = useMemo(() => computeReminders(pages, Date.now(), Date.now() + 7 * 86400000).slice(0, 8), [pages, now]);

  return (
    <Modal onClose={onClose} className="quick-reminder">
      <div className="modal-head">
        <h2>⏰ Rappel rapide</h2>
        <button className="icon-btn" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>

      <input
        ref={input}
        className="input big-input"
        autoFocus
        placeholder="Ex. : appeler maman dans 20 min, sortir le linge à 18h…"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setDone(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && save()}
      />

      <div className="qr-chips">
        {chips.map((c) => (
          <button
            key={c.label}
            className={"chip" + (!custom && picked?.label === c.label ? " active" : "")}
            onClick={() => {
              setCustom(false);
              setPicked(picked?.label === c.label ? null : c);
              input.current?.focus();
            }}
          >
            {c.label}
          </button>
        ))}
        <button className={"chip" + (custom ? " active" : "")} onClick={() => setCustom(!custom)}>
          <Icon name="calendar" size={13} /> Autre…
        </button>
      </div>

      {custom && (
        <div className="date-row qr-custom">
          <input type="date" className="input" value={cDate} min={ymd(new Date())} onChange={(e) => e.target.value && setCDate(e.target.value)} />
          <input type="time" className="input time" value={cTime} onChange={(e) => e.target.value && setCTime(e.target.value)} />
        </div>
      )}

      <div className={"qr-when" + (at ? "" : " muted")}>
        <Icon name="clock" size={15} />
        {at ? (past ? <span className="err">Cette heure est déjà passée</span> : <span>{whenText(at, now)}</span>) : <span>Écris une heure (« dans 20 min », « à 18h », « demain 9h ») ou choisis ci-dessus</span>}
      </div>

      <button className="btn-primary big" disabled={!canSave} onClick={save}>
        Créer le rappel
      </button>
      {done && <p className="ok qr-done">✓ Rappel créé : {done}</p>}
      {!notifPrefs().enabled && <p className="err small">Les rappels sont désactivés dans Paramètres › Rappels.</p>}

      {upcoming.length > 0 && (
        <div className="qr-upcoming">
          <div className="side-title">À venir</div>
          {upcoming.map((r) => (
            <div key={r.key} className="qr-item">
              <span className="qr-item-icon">{r.icon}</span>
              <button
                className="qr-item-main"
                onClick={() => {
                  onClose();
                  openPeek(r.pageId);
                }}
              >
                <span className="qr-item-title">{r.title}</span>
                <span className="muted small">{whenText(new Date(r.at), now)}</span>
              </button>
              <button className="icon-btn small" title={r.icon === "⏰" ? "Supprimer ce rappel" : "Retirer l'alerte"} onClick={() => cancelReminder(r.pageId)}>
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
