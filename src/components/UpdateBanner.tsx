import { dismissUpdate, installUpdate, useAutoUpdateCheck, useUpdateState, APP_VERSION } from "../lib/updates";
import { isNative } from "../store/sync";
import { Icon } from "../ui/Icon";

export function UpdateBanner() {
  useAutoUpdateCheck();
  const u = useUpdateState();
  if (!u.latest || u.dismissed) return null;
  return (
    <div className="update-banner">
      <Icon name="download" size={16} />
      <span className="update-text">
        {u.status === "installing"
          ? isNative
            ? `Téléchargement de la version ${u.latest}… ${u.progress ?? 0} %`
            : `Installation de la version ${u.latest}… Carnet va redémarrer.`
          : u.status === "permission"
          ? "Autorise « Installer des applis inconnues » pour Carnet, puis appuie à nouveau sur Mettre à jour."
          : u.status === "error"
          ? `Échec de la mise à jour : ${u.error}`
          : `Nouvelle version ${u.latest} disponible (tu as la ${APP_VERSION}).`}
      </span>
      {u.status !== "installing" && (
        <>
          <button className="update-btn" onClick={installUpdate}>
            {u.status === "error" ? "Réessayer" : "Mettre à jour"}
          </button>
          <button className="icon-btn small" title="Plus tard" onClick={dismissUpdate}>
            <Icon name="close" size={14} />
          </button>
        </>
      )}
    </div>
  );
}
