import { useSyncExternalStore } from "react";
import { sync } from "../store/sync";
import { Icon } from "../ui/Icon";

export function useSyncStatus() {
  return useSyncExternalStore(
    (l) => sync.subscribe(l),
    () => sync.status
  );
}

const LABELS = {
  disabled: "Synchro désactivée",
  connecting: "Connexion…",
  connected: "Synchronisé",
  offline: "Hors ligne",
  unauthorized: "Code incorrect",
} as const;

export function SyncBadge({ onClick, compact }: { onClick?: () => void; compact?: boolean }) {
  const s = useSyncStatus();
  return (
    <button className={"sync-badge sync-" + s} onClick={onClick} title={LABELS[s]}>
      <Icon name={s === "connected" ? "wifi" : "wifiOff"} size={14} />
      {!compact && <span>{LABELS[s]}</span>}
    </button>
  );
}
