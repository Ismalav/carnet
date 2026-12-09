// Page « Colis » : suivi des livraisons, synchronisé PC ↔ téléphone.
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../ui/Icon";
import { Menu } from "../ui/Popover";
import { addParcel, effectiveEta, isDone, removeParcel, updateParcel, useParcels, type Parcel } from "../store/parcels";
import { carrierUrl, detectCarrier, STATUS_ICON, STATUS_LABEL } from "../lib/carriers";
import { checkParcel, etaText, parcelName, trackingApi } from "../lib/tracking";
import { isDesktop } from "../store/sync";
import { getSnapshot, trashPage } from "../store/doc";
import { openPeek } from "../lib/router";
import { ymd } from "../lib/recurrence";

function ago(iso?: string | number | null) {
  if (!iso) return "";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (isNaN(t)) return String(iso);
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 24 * 60) return `il y a ${Math.floor(min / 60)} h`;
  return new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

const tone = (s: string) =>
  s === "Delivered" ? "ok" : s === "OutForDelivery" || s === "AvailableForPickup" ? "go" : s === "DeliveryFailure" || s === "Exception" ? "bad" : s === "pending" || s === "NotFound" ? "wait" : "info";

export function ParcelsPage() {
  const parcels = useParcels();
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [keys, setKeys] = useState<{ k17: string; laposte: string } | null>(null);
  const active = parcels.filter((p) => !isDone(p));
  const done = parcels.filter(isDone);

  useEffect(() => {
    trackingApi()?.keys().then(setKeys);
    const on = () => trackingApi()?.keys().then(setKeys);
    window.addEventListener("carnet:tracking-keys", on);
    return () => window.removeEventListener("carnet:tracking-keys", on);
  }, []);
  const noKey = isDesktop && keys && !keys.k17 && !keys.laposte;

  return (
    <div className="parcels">
      <div className="calpage-head">
        <h1>
          <span>📦</span> Colis
        </h1>
        <span className="spacer" />
        <button className="btn-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} /> <span>Ajouter un colis</span>
        </button>
      </div>

      {noKey && (
        <div className="parcel-notice">
          <b>Active le suivi automatique</b>
          <span>
            Ajoute une clé gratuite 17TRACK (tous transporteurs) ou La Poste (Colissimo / Chronopost) dans <b>Paramètres › Suivi de colis</b>. En attendant, tu peux
            saisir la date de livraison à la main : elle sera ajoutée au calendrier.
          </span>
          <button className="btn" onClick={() => window.dispatchEvent(new Event("carnet:open-settings"))}>
            Ouvrir les paramètres
          </button>
        </div>
      )}
      {!isDesktop && <p className="muted small parcel-hint">Le suivi est fait par ton PC (Carnet ouvert) : les mises à jour arrivent ici automatiquement.</p>}

      {(adding || parcels.length === 0) && <AddParcel onDone={() => setAdding(false)} canCancel={parcels.length > 0} />}

      <div className="parcel-list">
        {active.map((p) => (
          <ParcelCard key={p.id} p={p} />
        ))}
        {!active.length && parcels.length > 0 && <p className="muted pad">Aucun colis en cours 🎉</p>}
      </div>

      {done.length > 0 && (
        <>
          <button className="btn-text parcel-done-toggle" onClick={() => setShowDone(!showDone)}>
            <Icon name={showDone ? "chevronDown" : "chevronRight"} size={14} /> Livrés et archivés ({done.length})
          </button>
          {showDone && (
            <div className="parcel-list done">
              {done.map((p) => (
                <ParcelCard key={p.id} p={p} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function AddParcel({ onDone, canCancel }: { onDone: () => void; canCancel: boolean }) {
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [eta, setEta] = useState("");
  const carrier = useMemo(() => (number.trim().length >= 6 ? detectCarrier(number) : null), [number]);
  const valid = /^[A-Za-z0-9-]{5,50}$/.test(number.replace(/\s+/g, ""));
  const save = () => {
    if (!valid) return;
    addParcel(number, name, eta || null, carrier ?? undefined);
    setNumber("");
    setName("");
    setEta("");
    onDone();
  };
  return (
    <div className="parcel-add">
      <label>
        Numéro de suivi
        <input
          className="input mono"
          autoFocus
          placeholder="Ex. : 6A12345678901"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
        />
        {carrier && <span className="muted small">{carrier.id === "unknown" ? "Transporteur détecté automatiquement au suivi" : `Transporteur : ${carrier.name}`}</span>}
      </label>
      <label>
        Nom (facultatif)
        <input className="input" placeholder="Ex. : Chaussures Zalando" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      </label>
      <label>
        Date de livraison prévue (facultatif — si tu la connais déjà)
        <input type="date" className="input" value={eta} min={ymd(new Date())} onChange={(e) => setEta(e.target.value)} />
      </label>
      <div className="row-actions">
        <button className="btn-primary" disabled={!valid} onClick={save}>
          Suivre ce colis
        </button>
        {canCancel && (
          <button className="btn-text" onClick={onDone}>
            Annuler
          </button>
        )}
      </div>
    </div>
  );
}

function ParcelCard({ p }: { p: Parcel }) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [editEta, setEditEta] = useState(false);
  const [busy, setBusy] = useState(false);
  const eta = effectiveEta(p);
  const last = p.events[0];
  const inCalendar = !!p.eventId && !!getSnapshot().pages.get(p.eventId) && !getSnapshot().pages.get(p.eventId)!.trashed;

  const refresh = async () => {
    if (isDesktop && trackingApi()) {
      setBusy(true);
      await checkParcel(p);
      setBusy(false);
    } else {
      updateParcel(p.id, { refreshRequested: Date.now() });
      setBusy(true);
      setTimeout(() => setBusy(false), 4000);
    }
  };

  return (
    <div className={"parcel-card tone-" + tone(p.status)}>
      <div className="parcel-top">
        <span className="parcel-icon">{STATUS_ICON[p.status] ?? "📦"}</span>
        <div className="parcel-main">
          {renaming ? (
            <input
              className="input"
              autoFocus
              defaultValue={p.name}
              placeholder="Nom du colis"
              onBlur={(e) => {
                updateParcel(p.id, { name: e.target.value.trim() });
                setRenaming(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setRenaming(false);
              }}
            />
          ) : (
            <div className="parcel-name">{parcelName(p)}</div>
          )}
          <div className="parcel-sub muted small">
            {p.carrierName || "Transporteur à détecter"} ·{" "}
            <span className="mono" title="Copier le numéro" onClick={() => navigator.clipboard?.writeText(p.number)}>
              {p.number}
            </span>
          </div>
        </div>
        <span className={"parcel-badge tone-" + tone(p.status)}>{STATUS_LABEL[p.status] ?? p.statusText}</span>
        <button className="icon-btn" title="Actualiser" onClick={refresh} disabled={busy}>
          <Icon name="restore" size={15} className={busy ? "spin" : ""} />
        </button>
        <button className="icon-btn" title="Plus d'actions" onClick={(e) => setMenu(e.currentTarget)}>
          <Icon name="dots" size={15} />
        </button>
      </div>

      <div className="parcel-eta">
        {p.status === "Delivered" ? (
          <span>✅ Livré {p.deliveredAt ? ago(p.deliveredAt) : ""}</span>
        ) : editEta ? (
          <span className="date-row">
            <input
              type="date"
              className="input"
              autoFocus
              defaultValue={p.manualEta ?? eta?.date ?? ""}
              onChange={(e) => e.target.value && updateParcel(p.id, { manualEta: e.target.value })}
              onBlur={() => setEditEta(false)}
            />
            {p.manualEta && (
              <button className="btn-text" onMouseDown={() => updateParcel(p.id, { manualEta: null })}>
                Utiliser la date du transporteur
              </button>
            )}
          </span>
        ) : eta ? (
          <span>
            📅 Livraison prévue <b>{etaText(p)}</b>
            {eta.source && <span className="muted small"> ({eta.source === "toi" ? "saisie par toi" : eta.source})</span>}
            {inCalendar && (
              <button className="btn-text small" onClick={() => openPeek(p.eventId!)}>
                · dans le calendrier 🔔
              </button>
            )}
          </span>
        ) : (
          <span className="muted">
            Pas encore de date de livraison —{" "}
            <button className="btn-text small" onClick={() => setEditEta(true)}>
              la saisir
            </button>
          </span>
        )}
      </div>

      {last && (
        <div className="parcel-last">
          <span>{last.text}</span>
          <span className="muted small">
            {[last.location, ago(last.date)].filter(Boolean).join(" · ")}
          </span>
        </div>
      )}
      {p.error && <div className="parcel-error small">⚠ {p.error}</div>}
      {!last && !p.error && p.lastCheck && <div className="muted small">Vérifié {ago(p.lastCheck)} — le transporteur n'a encore rien publié.</div>}

      {p.events.length > 1 && (
        <button className="btn-text small parcel-history-btn" onClick={() => setOpen(!open)}>
          <Icon name={open ? "chevronDown" : "chevronRight"} size={13} /> Historique ({p.events.length})
        </button>
      )}
      {open && (
        <ol className="parcel-timeline">
          {p.events.map((e, i) => (
            <li key={i}>
              <span className="parcel-dot" />
              <div>
                <div>{e.text}</div>
                <div className="muted small">{[e.location, e.date ? new Date(e.date).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : ""].filter(Boolean).join(" · ")}</div>
              </div>
            </li>
          ))}
        </ol>
      )}

      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: "Renommer", icon: <Icon name="text" size={14} />, onClick: () => setRenaming(true) },
            { label: "Saisir / changer la date prévue", icon: <Icon name="calendar" size={14} />, onClick: () => setEditEta(true) },
            {
              label: "Suivre sur le site du transporteur",
              icon: <Icon name="link" size={14} />,
              onClick: () => window.open(carrierUrl(p.number, p.carrierId), "_blank", "noopener"),
            },
            {
              label: p.archived ? "Remettre dans les colis en cours" : p.status === "Delivered" ? "Archiver" : "Archiver (je l'ai reçu)",
              icon: <Icon name="check" size={14} />,
              onClick: () => updateParcel(p.id, { archived: !p.archived, ...(p.archived ? { refreshRequested: Date.now() } : {}) }),
            },
            { divider: true },
            {
              label: "Supprimer",
              icon: <Icon name="trash" size={14} />,
              danger: true,
              onClick: () => {
                const ev = p.eventId && getSnapshot().pages.get(p.eventId);
                if (ev && !ev.trashed && p.status !== "Delivered") trashPage(ev.id);
                removeParcel(p.id);
              },
            },
          ]}
        />
      )}
    </div>
  );
}
