import { useEffect, useMemo, useRef, useState } from "react";
import {
  ancestors,
  defaultIcon,
  deleteForever,
  displayTitle,
  emptyTrash,
  exportBackup,
  importBackup,
  isInTrash,
  movePage,
  plainText,
  restorePage,
  useWorkspace,
  getSnapshot,
} from "../store/doc";
import { isDesktop, isNative, loadSettings, saveSettings, sync, testServer } from "../store/sync";
import { navigate } from "../lib/router";
import { setPrefs, usePrefs } from "../lib/prefs";
import { pickFile, saveFile } from "../lib/files";
import { Modal } from "../ui/Popover";
import { Icon } from "../ui/Icon";
import { useSyncStatus } from "./SyncBadge";
import { fmtDateTime } from "../db/props";
import { APP_VERSION, checkForUpdate, installUpdate, useUpdateState } from "../lib/updates";
import { ensureNativeSetup, testNotification } from "../lib/reminders";
import { applyPairing, pairingUrl } from "../lib/pairing";
import { QrScanner } from "./QrScanner";
import { trackingApi } from "../lib/tracking";

// Scanner disponible sur le téléphone (ou un navigateur en https / localhost avec caméra)
const canScan = !isDesktop && !!navigator.mediaDevices?.getUserMedia;

// ===================== RECHERCHE =====================
export function SearchModal({ onClose }: { onClose: () => void }) {
  const { pages } = useWorkspace();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // Index texte (calculé à l'ouverture)
  const index = useMemo(() => {
    const res: { id: string; text: string }[] = [];
    pages.forEach((p) => {
      if (isInTrash(pages, p.id)) return;
      res.push({ id: p.id, text: plainText(p.id) });
    });
    return res;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    const live = [...pages.values()].filter((p) => !isInTrash(pages, p.id));
    if (!query) return live.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12).map((p) => ({ page: p, snippet: "" }));
    const out: { page: (typeof live)[number]; snippet: string; score: number }[] = [];
    for (const p of live) {
      const title = displayTitle(p).toLowerCase();
      const text = index.find((x) => x.id === p.id)?.text ?? "";
      const lower = text.toLowerCase();
      const ti = title.indexOf(query);
      const ci = lower.indexOf(query);
      const propText = Object.values(p.props ?? {})
        .filter((v) => typeof v === "string")
        .join(" ")
        .toLowerCase();
      if (ti === -1 && ci === -1 && !propText.includes(query)) continue;
      let snippet = "";
      if (ci !== -1) {
        const s = Math.max(0, ci - 40);
        snippet = (s > 0 ? "…" : "") + text.slice(s, ci + query.length + 60).replace(/\s+/g, " ") + "…";
      }
      out.push({ page: p, snippet, score: (ti === 0 ? 0 : ti !== -1 ? 1 : 2) * 1e13 - p.updatedAt });
    }
    return out.sort((a, b) => a.score - b.score).slice(0, 50);
  }, [q, pages, index]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(".search-item.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const open = (id: string) => {
    navigate(id);
    onClose();
  };

  return (
    <Modal onClose={onClose} className="search-modal">
      <div className="search-input-row">
        <Icon name="search" />
        <input
          autoFocus
          placeholder="Rechercher dans Carnet…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSel((s) => Math.min(results.length - 1, s + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => Math.max(0, s - 1));
            } else if (e.key === "Enter" && results[sel]) open(results[sel].page.id);
          }}
        />
      </div>
      <div className="search-results" ref={listRef}>
        <div className="menu-header">{q ? `${results.length} résultat(s)` : "Pages récentes"}</div>
        {results.map((r, i) => {
          const path = ancestors(pages, r.page.id)
            .map((a) => displayTitle(a))
            .join(" / ");
          return (
            <div key={r.page.id} className={"search-item" + (i === sel ? " sel" : "")} onMouseEnter={() => setSel(i)} onClick={() => open(r.page.id)}>
              <span className="search-icon">{defaultIcon(r.page)}</span>
              <div className="search-body">
                <div className="search-title">
                  {displayTitle(r.page)}
                  {path && <span className="muted search-path"> — {path}</span>}
                </div>
                {r.snippet && <div className="search-snippet muted">{r.snippet}</div>}
              </div>
            </div>
          );
        })}
        {!results.length && <div className="muted pad">Aucun résultat.</div>}
      </div>
    </Modal>
  );
}

// ===================== CORBEILLE =====================
export function TrashModal({ onClose }: { onClose: () => void }) {
  const { pages } = useWorkspace();
  const [q, setQ] = useState("");
  const trashed = [...pages.values()]
    .filter((p) => p.trashed && displayTitle(p).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
  return (
    <Modal onClose={onClose}>
      <div className="modal-head">
        <h2>Corbeille</h2>
        <button className="icon-btn" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <input className="input" placeholder="Filtrer…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="trash-list">
        {trashed.map((p) => (
          <div key={p.id} className="trash-item">
            <span>{defaultIcon(p)}</span>
            <div className="trash-body" onClick={() => (navigate(p.id), onClose())}>
              <div>{displayTitle(p)}</div>
              <div className="muted small">Supprimée le {fmtDateTime(p.trashedAt)}</div>
            </div>
            <button className="icon-btn" title="Restaurer" onClick={() => restorePage(p.id)}>
              <Icon name="restore" />
            </button>
            <button
              className="icon-btn danger"
              title="Supprimer définitivement"
              onClick={() => confirm(`Supprimer définitivement « ${displayTitle(p)} » et ses sous-pages ?`) && deleteForever(p.id)}
            >
              <Icon name="trash" />
            </button>
          </div>
        ))}
        {!trashed.length && <div className="muted pad">La corbeille est vide.</div>}
      </div>
      {trashed.length > 0 && (
        <button className="btn-danger" onClick={() => confirm("Vider définitivement la corbeille ?") && emptyTrash()}>
          Vider la corbeille
        </button>
      )}
    </Modal>
  );
}

// ===================== DÉPLACER =====================
export function MoveModal({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const { pages } = useWorkspace();
  const [q, setQ] = useState("");
  const page = pages.get(pageId);
  const forbidden = (id: string) => {
    // la page elle-même et ses descendants
    let cur = pages.get(id);
    let guard = 0;
    while (cur && guard++ < 200) {
      if (cur.id === pageId) return true;
      cur = cur.parentId ? pages.get(cur.parentId) : undefined;
    }
    return false;
  };
  const targets = [...pages.values()]
    .filter((p) => !isInTrash(pages, p.id) && !forbidden(p.id) && displayTitle(p).toLowerCase().includes(q.toLowerCase()))
    .filter((p) => !(p.parentId && pages.get(p.parentId)?.kind === "database"))
    .sort((a, b) => displayTitle(a).localeCompare(displayTitle(b)))
    .slice(0, 100);
  const move = (target: string | null) => {
    movePage(pageId, target);
    onClose();
  };
  return (
    <Modal onClose={onClose}>
      <div className="modal-head">
        <h2>Déplacer « {displayTitle(page)} »</h2>
        <button className="icon-btn" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <input className="input" autoFocus placeholder="Chercher une page de destination…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="trash-list">
        <div className="trash-item clickable" onClick={() => move(null)}>
          <Icon name="home" /> <div className="trash-body">Racine (pages privées)</div>
        </div>
        {targets.map((p) => (
          <div key={p.id} className="trash-item clickable" onClick={() => move(p.id)}>
            <span>{defaultIcon(p)}</span>
            <div className="trash-body">
              {displayTitle(p)}
              {p.kind === "database" && <span className="muted small"> (devient une ligne de la base)</span>}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ===================== PARAMÈTRES =====================
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const prefs = usePrefs();
  return (
    <Modal onClose={onClose} wide>
      <div className="modal-head">
        <h2>Paramètres</h2>
        <button className="icon-btn" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>

      <section className="settings-section">
        <h3>Synchronisation</h3>
        {isDesktop ? <DesktopSyncInfo /> : <SyncForm />}
      </section>

      <section className="settings-section">
        <h3>Apparence</h3>
        <div className="segmented">
          {(
            [
              ["light", "Clair", "sun"],
              ["dark", "Sombre", "moon"],
              ["system", "Système", "settings"],
            ] as const
          ).map(([t, l, i]) => (
            <button key={t} className={prefs.theme === t ? "active" : ""} onClick={() => setPrefs({ theme: t })}>
              <Icon name={i} size={14} /> {l}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <h3>Données</h3>
        <p className="muted">
          Tout est stocké sur tes appareils. La sauvegarde contient l'intégralité de l'espace (pages, bases, images). L'importer <b>fusionne</b> son contenu avec
          l'espace actuel (rien n'est écrasé).
        </p>
        <div className="row-actions">
          <button
            className="btn"
            onClick={() => saveFile(`carnet-sauvegarde-${new Date().toISOString().slice(0, 10)}.carnet`, exportBackup(), "application/octet-stream")}
          >
            <Icon name="download" size={14} /> Exporter une sauvegarde
          </button>
          <button
            className="btn"
            onClick={async () => {
              const f = await pickFile(".carnet,application/octet-stream");
              if (!f) return;
              try {
                importBackup(new Uint8Array(await f.arrayBuffer()));
                alert("Sauvegarde importée.");
              } catch (e) {
                alert("Fichier invalide : " + (e as Error).message);
              }
            }}
          >
            <Icon name="upload" size={14} /> Importer une sauvegarde
          </button>
        </div>
        <p className="muted small">{getSnapshot().pages.size} pages au total.</p>
      </section>

      <DesktopSection />

      <NotificationSection />

      <TrackingSection />

      <VersionSection />

      <section className="settings-section">
        <h3>Raccourcis</h3>
        <ul className="shortcuts">
          <li>
            <span className="kbd">Ctrl K</span> Rechercher
          </li>
          <li>
            <span className="kbd">Ctrl N</span> Nouvelle page
          </li>
          <li>
            <span className="kbd">Ctrl \</span> Afficher / masquer la barre latérale
          </li>
          <li>
            <span className="kbd">/</span> Menu des blocs (dans une page)
          </li>
          <li>
            <span className="kbd">@</span> Lier une page
          </li>
          <li>
            <span className="kbd">Ctrl Z</span> / <span className="kbd">Ctrl Maj Z</span> Annuler / rétablir
          </li>
        </ul>
      </section>
    </Modal>
  );
}

function TrackingKey({ which, label, help, link, linkLabel, current, onChanged }: { which: "k17" | "laposte"; label: string; help: React.ReactNode; link: string; linkLabel: string; current: string; onChanged: () => void }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const api = trackingApi()!;
  const test = async () => {
    setState({ ok: true, text: "Test…" });
    const r = await api.test(which);
    setState(r.ok ? { ok: true, text: "✓ Clé valide" + (r.info ? ` — ${r.info}` : "") } : { ok: false, text: "✗ " + (r.error || "Erreur") });
  };
  return (
    <div className="tracking-key">
      <div className="tracking-key-head">
        <b>{label}</b> {current ? <span className="ok small">enregistrée ({current})</span> : <span className="muted small">non configurée</span>}
      </div>
      <p className="muted small">
        {help}{" "}
        <a href={link} target="_blank" rel="noreferrer">
          {linkLabel}
        </a>
      </p>
      <div className="date-row">
        <input className="input mono" type="password" placeholder={current ? "Remplacer la clé…" : "Colle ta clé ici"} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck={false} />
        <button
          className="btn"
          disabled={!value.trim()}
          onClick={async () => {
            await api.setKey(which, value.trim());
            setValue("");
            onChanged();
            window.dispatchEvent(new Event("carnet:tracking-keys"));
            test();
          }}
        >
          Enregistrer
        </button>
        {current && (
          <>
            <button className="btn" onClick={test}>
              Tester
            </button>
            <button
              className="btn-text"
              onClick={async () => {
                await api.setKey(which, "");
                setState(null);
                onChanged();
                window.dispatchEvent(new Event("carnet:tracking-keys"));
              }}
            >
              Retirer
            </button>
          </>
        )}
      </div>
      {state && <p className={state.ok ? "ok small" : "err small"}>{state.text}</p>}
    </div>
  );
}

function TrackingSection() {
  const [keys, setKeys] = useState<{ k17: string; laposte: string } | null>(null);
  const load = () => trackingApi()?.keys().then(setKeys);
  useEffect(() => {
    load();
  }, []);
  if (!isDesktop && !isNative) return null;
  return (
    <section className="settings-section">
      <h3>Suivi de colis</h3>
      {!isDesktop || !keys ? (
        <p className="muted">Le suivi des colis est fait par ton PC : les clés se règlent dans Carnet sur le PC (Paramètres › Suivi de colis).</p>
      ) : (
        <>
          <p className="muted">
            Ton PC vérifie tes colis régulièrement. Dès qu'une date de livraison est connue, elle est ajoutée au calendrier avec un rappel. Ajoute au moins une clé
            (gratuite) :
          </p>
          <TrackingKey
            which="k17"
            label="17TRACK — tous les transporteurs"
            help={<>Colissimo, Chronopost, Mondial Relay, DPD, GLS, UPS, DHL, AliExpress… 200 numéros offerts à l'inscription. Crée un compte puis copie la « Security Key » (Settings).</>}
            link="https://api.17track.net/"
            linkLabel="Créer un compte 17TRACK"
            current={keys.k17}
            onChanged={load}
          />
          <TrackingKey
            which="laposte"
            label="La Poste — Colissimo, Chronopost, lettre suivie"
            help={<>Sans limite de numéros, mais <b>réservé aux comptes Pro</b> (n° SIRET d'entreprise). Pour un particulier, 17TRACK suffit : il suit aussi La Poste et Colissimo.</>}
            link="https://developer.laposte.fr/"
            linkLabel="Créer un compte La Poste"
            current={keys.laposte}
            onChanged={load}
          />
        </>
      )}
    </section>
  );
}

type DesktopExtras = {
  autoStart?: () => Promise<{ available: boolean; on: boolean }>;
  setAutoStart?: (on: boolean) => Promise<{ available: boolean; on: boolean }>;
  backupInfo?: () => Promise<{ dir: string; last: number | null; count: number } | null>;
  backupNow?: () => Promise<{ dir: string; last: number | null; count: number } | null>;
  openBackups?: () => void;
};

/** PC : démarrage avec Windows et sauvegardes automatiques */
function DesktopSection() {
  const api = window.carnetDesktop as unknown as DesktopExtras | undefined;
  const [auto, setAuto] = useState<{ available: boolean; on: boolean } | null>(null);
  const [bk, setBk] = useState<{ last: number | null; count: number } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api?.autoStart?.().then(setAuto).catch(() => {});
    api?.backupInfo?.()
      .then((b) => b && setBk(b))
      .catch(() => {});
  }, []);
  if (!isDesktop || !api?.backupInfo) return null;
  return (
    <section className="settings-section">
      <h3>Ordinateur</h3>
      {auto?.available && (
        <>
          <label className="row-check">
            <input type="checkbox" checked={auto.on} onChange={async (e) => setAuto((await api.setAutoStart?.(e.target.checked)) ?? null)} /> Lancer Carnet au démarrage de
            Windows (discrètement, dans la barre des tâches)
          </label>
          <p className="muted small">Recommandé : sans ça, après un redémarrage du PC, le téléphone ne se synchronise plus et les rappels et le suivi des colis s'arrêtent tant que Carnet n'est pas ouvert.</p>
        </>
      )}
      <p>
        Sauvegardes automatiques : <b>{bk?.count ?? 0}</b>
        {bk?.last ? <> · dernière {fmtDateTime(bk.last)}</> : null}
      </p>
      <p className="muted small">Une copie de tout l'espace est faite au démarrage, toutes les 6 h en cas de changement et à la fermeture (20 dernières + une par jour sur 30 jours). Si le fichier principal est un jour abîmé, Carnet repart tout seul de la dernière sauvegarde.</p>
      <div className="row-actions">
        <button
          className="btn"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            const b = await api.backupNow?.();
            if (b) setBk(b);
            setSaving(false);
          }}
        >
          {saving ? "Sauvegarde…" : "Sauvegarder maintenant"}
        </button>
        <button className="btn" onClick={() => api.openBackups?.()}>
          Ouvrir le dossier des sauvegardes
        </button>
      </div>
    </section>
  );
}

function NotificationSection() {
  const prefs = usePrefs();
  const [perm, setPerm] = useState<string | null>(null);
  useEffect(() => {
    if (isNative) ensureNativeSetup(false).then(setPerm);
  }, []);
  if (!isDesktop && !isNative) return null;
  const set = (p: Partial<{ notifEnabled: boolean; notifSound: boolean }>) => {
    setPrefs(p);
    window.dispatchEvent(new Event("carnet:notif-prefs"));
  };
  const enabled = prefs.notifEnabled !== false;
  return (
    <section className="settings-section">
      <h3>Rappels</h3>
      <p className="muted">
        Ajoute un rappel à n'importe quelle date (calendrier ou base de données) : 🔔 dans l'éditeur de date.
        {isDesktop
          ? " Sur PC, Carnet affiche ses propres fenêtres de rappel en bas à droite (même fenêtre fermée, tant que Carnet tourne dans la barre des tâches)."
          : " Sur le téléphone, les rappels arrivent en notification même quand Carnet est fermé."}
      </p>
      <label className="row-check">
        <input type="checkbox" checked={enabled} onChange={(e) => set({ notifEnabled: e.target.checked })} /> Activer les rappels
      </label>
      {isDesktop && (
        <label className="row-check">
          <input type="checkbox" checked={prefs.notifSound !== false} disabled={!enabled} onChange={(e) => set({ notifSound: e.target.checked })} /> Jouer un son
        </label>
      )}
      <div className="row-actions notif-test-hint">
        {isNative && perm !== "granted" ? (
          <button className="btn-primary" onClick={async () => setPerm(await ensureNativeSetup(true))}>
            Autoriser les notifications
          </button>
        ) : (
          <button className="btn" disabled={!enabled} onClick={testNotification}>
            🔔 Tester un rappel
          </button>
        )}
      </div>
      {isNative && perm === "denied" && (
        <p className="muted small">Notifications refusées : active-les dans Paramètres Android › Applications › Carnet › Notifications.</p>
      )}
    </section>
  );
}

function VersionSection() {
  const u = useUpdateState();
  const [checked, setChecked] = useState(false);
  if (!isDesktop && !isNative) return null;
  return (
    <section className="settings-section">
      <h3>Version</h3>
      <p>
        Carnet <b>{APP_VERSION}</b>
        {u.latest ? (
          <>
            {" "}
            — nouvelle version <b>{u.latest}</b> disponible.
          </>
        ) : checked && u.status !== "checking" ? (
          " — tu as la dernière version."
        ) : null}
      </p>
      <div className="row-actions">
        {u.latest ? (
          <button className="btn-primary" disabled={u.status === "installing"} onClick={installUpdate}>
            {u.status === "installing" ? "Installation…" : "Mettre à jour"}
          </button>
        ) : (
          <button
            className="btn"
            disabled={u.status === "checking"}
            onClick={async () => {
              await checkForUpdate();
              setChecked(true);
            }}
          >
            {u.status === "checking" ? "Recherche…" : "Rechercher des mises à jour"}
          </button>
        )}
      </div>
      {isNative && <p className="muted small">Les mises à jour du téléphone sont fournies par ton PC (il doit être allumé et Carnet ouvert).</p>}
    </section>
  );
}

function PairingQr() {
  const info = window.carnetDesktop!.serverInfo!;
  const [src, setSrc] = useState("");
  const url = info.addresses.length ? pairingUrl(info.addresses, info.port, info.token) : "";
  useEffect(() => {
    if (!url) return;
    import("qrcode").then((QR) => QR.toDataURL(url, { margin: 1, width: 440, errorCorrectionLevel: "M", color: { dark: "#191919", light: "#ffffff" } }).then(setSrc));
  }, [url]);
  if (!url) return null;
  return (
    <div className="pair-qr">
      <div className="pair-qr-img">{src && <img src={src} alt="QR code d'appairage" />}</div>
      <div className="pair-qr-text">
        <b>Scanne ce QR code avec ton téléphone</b>
        <ol>
          <li>
            Dans l'app Carnet du téléphone : <b>Paramètres › Scanner le QR code</b>.
          </li>
          <li>
            Ou avec l'<b>appareil photo</b> du téléphone : une page s'ouvre pour installer Carnet ou le connecter directement.
          </li>
        </ol>
        <span className="muted small">Le téléphone doit être sur le même Wi-Fi que ce PC.</span>
      </div>
    </div>
  );
}

function DesktopSyncInfo() {
  const info = window.carnetDesktop!.serverInfo!;
  return (
    <div className="sync-info">
      <p>
        Ce PC est le <b>serveur de synchro</b>.
      </p>
      <PairingQr />
      <p className="muted small">Ou saisis à la main une de ces adresses et le code :</p>
      <div className="sync-code-box">
        <div>
          <div className="muted small">Adresse</div>
          {info.addresses.length ? (
            info.addresses.map((a) => (
              <div key={a} className="mono big">
                {a}:{info.port}
              </div>
            ))
          ) : (
            <div className="muted">Aucun réseau détecté</div>
          )}
        </div>
        <div>
          <div className="muted small">Code</div>
          <div className="mono big">{info.token}</div>
        </div>
      </div>
      <ul className="muted small">
        <li>Le téléphone et le PC doivent être sur le même Wi-Fi (ou reliés par Tailscale pour synchroniser de partout).</li>
        <li>Au premier lancement, Windows demande d'autoriser Carnet sur le réseau : accepte pour les « réseaux privés ».</li>
        <li>Fermer la fenêtre laisse Carnet actif dans la zone de notification pour que la synchro continue.</li>
        <li>Données : {info.dataDir}</li>
      </ul>
    </div>
  );
}

export function SyncForm({ onDone }: { onDone?: () => void }) {
  const cur = loadSettings();
  const status = useSyncStatus();
  const [server, setServer] = useState(cur?.server ?? "");
  const [token, setToken] = useState(cur?.token ?? "");
  const [test, setTest] = useState<"" | "ok" | "ko" | "…">("");
  const [scan, setScan] = useState(false);
  const [paired, setPaired] = useState<"" | "…" | "ok" | "ko">("");
  const [manual, setManual] = useState(!!cur || !canScan);
  return (
    <div className="sync-form">
      {canScan && (
        <>
          <button className="btn-primary big scan-btn" onClick={() => setScan(true)}>
            <Icon name="qr" size={18} /> Scanner le QR code du PC
          </button>
          <p className="muted small">Sur le PC : Carnet › Paramètres & synchro, le QR code est affiché en haut.</p>
          {paired === "…" && <p className="muted">Connexion au PC…</p>}
          {paired === "ok" && <p className="ok">✓ Téléphone connecté à ton PC !</p>}
          {paired === "ko" && <p className="err">QR code lu, mais le PC ne répond pas. Vérifie que le téléphone est sur le même Wi-Fi, que Carnet est ouvert sur le PC, et que Carnet a l'autorisation « Appareils à proximité / réseau local » (Paramètres Android › Applications › Carnet › Autorisations).</p>}
          {!manual && (
            <button className="btn-text" onClick={() => setManual(true)}>
              Saisir l'adresse à la main
            </button>
          )}
        </>
      )}
      {scan && (
        <QrScanner
          onClose={() => setScan(false)}
          onResult={async (p) => {
            setScan(false);
            setPaired("…");
            const r = await applyPairing(p);
            setServer(r.server);
            setToken(p.token);
            setPaired(r.ok ? "ok" : "ko");
            if (r.ok && onDone) setTimeout(onDone, 900);
          }}
        />
      )}
      {manual && (
        <>
      <p className="muted">
        Entre l'adresse et le code affichés dans l'app PC (Paramètres → Synchronisation, ou clic droit sur l'icône Carnet de la barre des tâches).
      </p>
      <label>
        Adresse du PC
        <input className="input" placeholder="192.168.1.20:4848" value={server} onChange={(e) => setServer(e.target.value)} inputMode="url" autoCapitalize="off" autoCorrect="off" />
      </label>
      <label>
        Code d'appairage
        <input className="input mono" placeholder="ABCD2345" value={token} onChange={(e) => setToken(e.target.value.toUpperCase())} autoCapitalize="characters" autoCorrect="off" />
      </label>
      <div className="row-actions">
        <button
          className="btn"
          onClick={async () => {
            setTest("…");
            setTest((await testServer(server)) ? "ok" : "ko");
          }}
        >
          Tester
        </button>
        <button
          className="btn-primary"
          disabled={!server.trim() || !token.trim()}
          onClick={() => {
            saveSettings({ server: server.trim(), token: token.trim().toUpperCase() });
            onDone?.();
          }}
        >
          Enregistrer et synchroniser
        </button>
        {cur && (
          <button className="btn-text" onClick={() => saveSettings(null)}>
            Désactiver
          </button>
        )}
      </div>
      {test === "…" && <p className="muted">Test en cours…</p>}
      {test === "ok" && <p className="ok">✓ PC trouvé. Enregistre pour synchroniser.</p>}
      {test === "ko" && <p className="err">✗ PC introuvable. Vérifie l'adresse, que l'app PC est ouverte et que vous êtes sur le même réseau.</p>}
        </>
      )}
      {cur && (
        <p>
          État : <b>{{ disabled: "désactivée", connecting: "connexion…", connected: "synchronisé ✓", offline: "hors ligne (nouvel essai automatique)", unauthorized: "code incorrect" }[status]}</b>{" "}
          {status !== "connected" && (
            <button className="btn-text" onClick={() => sync.retryNow()}>
              Réessayer
            </button>
          )}
        </p>
      )}
    </div>
  );
}

// ===================== PREMIER LANCEMENT (téléphone / navigateur) =====================
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<"choice" | "sync">("choice");
  return (
    <div className="onboarding">
      <div className="onboarding-card">
        <div className="onboarding-logo">📓</div>
        <h1>Bienvenue dans Carnet</h1>
        {step === "choice" ? (
          <>
            <p className="muted">Tes notes, pages et bases de données, stockées chez toi et synchronisées entre ton PC et ton téléphone.</p>
            <button className="btn-primary big" onClick={() => setStep("sync")}>
              Me connecter à mon PC
            </button>
            <button className="btn-text" onClick={onDone}>
              Utiliser sans synchro pour l'instant
            </button>
          </>
        ) : (
          <>
            <SyncForm onDone={onDone} />
            <button className="btn-text" onClick={() => setStep("choice")}>
              Retour
            </button>
          </>
        )}
        {isNative && <p className="muted small">Astuce : la synchro se fait automatiquement dès que le téléphone voit le PC.</p>}
      </div>
    </div>
  );
}
