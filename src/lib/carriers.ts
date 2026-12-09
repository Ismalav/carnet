// Reconnaissance du transporteur à partir du numéro (simple indice ; le PC confirme avec l'API)
// Même logique que electron/tracking.cjs.
export function detectCarrier(raw: string): { id: string; name: string } {
  const n = raw.replace(/\s+/g, "").toUpperCase();
  if (/^\d[A-Z]\d{11}$/.test(n)) return { id: "laposte", name: "Colissimo / La Poste" };
  if (/^[A-Z]{2}\d{9}FR$/.test(n)) return { id: "laposte", name: "La Poste / Chronopost" };
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return { id: "ups", name: "UPS" };
  if (/^TBA\d{9,13}$/.test(n)) return { id: "amazon", name: "Amazon Logistics" };
  if (/^(JJD|JVGL|GM|LX|RX)[0-9A-Z]{8,}$/.test(n) || /^\d{10}$/.test(n)) return { id: "dhl", name: "DHL" };
  if (/^(LP|CNFR|YT|UB|LB)\d{8,}/.test(n) || /^[A-Z]{2}\d{9}(CN|HK|SG)$/.test(n)) return { id: "cainiao", name: "Cainiao / AliExpress" };
  if (/^\d{14}$/.test(n)) return { id: "dpd", name: "DPD" };
  if (/^\d{8}$/.test(n) || /^\d{12}$/.test(n)) return { id: "mondialrelay", name: "Mondial Relay" };
  if (/^\d{11}$/.test(n) || /^[0-9A-Z]{8}$/.test(n)) return { id: "gls", name: "GLS" };
  if (/^\d{16}$/.test(n)) return { id: "colisprive", name: "Colis Privé" };
  if (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(n)) return { id: "post", name: "Poste internationale" };
  return { id: "unknown", name: "Transporteur à détecter" };
}

/** Page de suivi publique (fonctionne sans clé) */
export function carrierUrl(number: string, carrierId?: string) {
  const n = encodeURIComponent(number);
  switch (carrierId) {
    case "laposte":
      return `https://www.laposte.fr/outils/suivre-vos-envois?code=${n}`;
    case "ups":
      return `https://www.ups.com/track?loc=fr_FR&tracknum=${n}`;
    case "dhl":
      return `https://www.dhl.com/fr-fr/home/tracking.html?tracking-id=${n}`;
    case "dpd":
      return `https://trace.dpd.fr/fr/trace/${n}`;
    case "mondialrelay":
      return `https://www.mondialrelay.fr/suivi-de-colis/?numeroExpedition=${n}`;
    case "gls":
      return `https://gls-group.com/FR/fr/suivi-colis/?match=${n}`;
    default:
      return `https://t.17track.net/fr#nums=${n}`;
  }
}

export const STATUS_LABEL: Record<string, string> = {
  pending: "En attente d'informations",
  NotFound: "Pas encore d'informations",
  InfoReceived: "Annoncé par l'expéditeur",
  InTransit: "En transit",
  OutForDelivery: "En cours de livraison",
  AvailableForPickup: "Disponible en point de retrait",
  Delivered: "Livré",
  DeliveryFailure: "Échec de livraison",
  Exception: "Problème signalé",
  Expired: "Suivi expiré",
};

export const STATUS_ICON: Record<string, string> = {
  pending: "⏳",
  NotFound: "⏳",
  InfoReceived: "📋",
  InTransit: "🚚",
  OutForDelivery: "🛵",
  AvailableForPickup: "🏪",
  Delivered: "✅",
  DeliveryFailure: "⚠️",
  Exception: "⚠️",
  Expired: "⌛",
};
