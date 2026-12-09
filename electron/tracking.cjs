// Suivi de colis (côté PC, processus principal) : appelle 17TRACK et/ou l'API Suivi de La Poste.
// Les clés d'API restent sur le PC (userData/tracking.json) ; l'app ne reçoit que les résultats.
const { ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");

const API_17 = process.env.CARNET_TRACK_17_URL || "https://api.17track.net/track/v2.4";
const API_LAPOSTE = process.env.CARNET_TRACK_LAPOSTE_URL || "https://api.laposte.fr/suivi/v2/idships";

// ---------- Détection du transporteur (indice local, pour l'affichage et le choix de l'API) ----------
function detectCarrier(raw) {
  const n = String(raw || "").replace(/\s+/g, "").toUpperCase();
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
  return { id: "unknown", name: "Transporteur inconnu" };
}

// ---------- Statuts communs ----------
// pending · InfoReceived · InTransit · OutForDelivery · AvailableForPickup · Delivered · DeliveryFailure · Exception · Expired · NotFound
const STATUS_TEXT = {
  pending: "En attente d'informations",
  NotFound: "Pas encore d'informations du transporteur",
  InfoReceived: "Colis annoncé par l'expéditeur",
  InTransit: "En transit",
  OutForDelivery: "En cours de livraison",
  AvailableForPickup: "Disponible en point de retrait",
  Delivered: "Livré",
  DeliveryFailure: "Échec de livraison",
  Exception: "Problème signalé",
  Expired: "Suivi expiré",
};

// Tri du plus récent au plus ancien (les dates peuvent avoir des fuseaux différents)
const byDateDesc = (a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0);

const day = (iso) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);
const timeOf = (iso) => {
  const m = typeof iso === "string" && iso.match(/T(\d{2}):(\d{2})/);
  return m && !(m[1] === "00" && m[2] === "00") ? `${m[1]}:${m[2]}` : null;
};

/** ETA « 2026-12-10 » ou fenêtre « 2026-12-10 14:00 → 16:00 » */
function makeEta(fromIso, toIso, source) {
  const d = day(fromIso) || day(toIso);
  if (!d) return null;
  const eta = { date: d, source: source || null };
  const dTo = day(toIso);
  if (dTo && dTo !== d) eta.dateTo = dTo;
  const t1 = timeOf(fromIso);
  const t2 = timeOf(toIso);
  if (t1 && (!dTo || dTo === d)) {
    eta.time = t1;
    if (t2 && t2 !== t1) eta.timeTo = t2;
  }
  return eta;
}

// ---------- 17TRACK ----------
function normalize17(info, carrierName) {
  if (!info) return { status: "pending", events: [] };
  const latest = info.latest_status || {};
  const status = STATUS_TEXT[latest.status] ? latest.status : "InTransit";
  const providers = info.tracking?.providers || [];
  const events = [];
  for (const p of providers)
    for (const e of p.events || [])
      events.push({
        date: e.time_iso || e.time_utc || null,
        text: e.description_translation?.description || e.description || "",
        location: e.location || [e.address?.city, e.address?.country].filter(Boolean).join(", ") || "",
      });
  events.sort(byDateDesc);
  const ed = info.time_metrics?.estimated_delivery_date;
  const delivered = status === "Delivered" ? events[0]?.date || info.latest_event?.time_iso || null : null;
  const provider = providers[0]?.provider?.name;
  return {
    status,
    statusText: STATUS_TEXT[status],
    events: dedupe(events).slice(0, 60),
    eta: ed && (ed.from || ed.to) ? makeEta(ed.from, ed.to, ed.source === "Official" ? "transporteur" : "estimation 17TRACK") : null,
    deliveredAt: delivered,
    carrierName: provider || carrierName,
  };
}

function dedupe(events) {
  const seen = new Set();
  return events.filter((e) => {
    const k = e.date + "|" + e.text;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function post17(key, endpoint, body) {
  const r = await fetch(`${API_17}/${endpoint}`, {
    method: "POST",
    headers: { "17token": key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (r.status === 401) throw new Error("Clé 17TRACK refusée");
  if (r.status === 429) throw new Error("17TRACK : trop de requêtes, nouvel essai plus tard");
  if (!r.ok) throw new Error(`17TRACK a répondu ${r.status}`);
  const j = await r.json();
  if (j.code !== 0) throw new Error(j.data?.errors?.[0]?.message || `17TRACK : erreur ${j.code}`);
  return j.data || {};
}

async function track17(key, parcel) {
  const number = parcel.number;
  let registered = !!parcel.registered17;
  if (!registered) {
    const d = await post17(key, "register", [{ number }]);
    const rej = d.rejected?.[0]?.error;
    if (d.accepted?.length || rej?.code === -18019901 /* déjà enregistré */) registered = true;
    // Refus définitifs : on ne réessaie plus tout seul (seulement avec le bouton Actualiser)
    else if (rej?.code === -18019903 || /not support registration|cannot be detected|carrier/i.test(rej?.message || ""))
      return { ok: false, registered17: false, permanent: true, error: "Transporteur introuvable pour ce numéro. Vérifie que c'est bien le numéro de suivi (dans l'e-mail d'expédition) et pas le numéro de commande." };
    else if (rej?.code === -18019908) return { ok: false, registered17: false, permanent: true, error: "Quota 17TRACK épuisé (numéros gratuits utilisés). Tu peux saisir la date à la main." };
    else if (rej?.code === -18010012) return { ok: false, registered17: false, permanent: true, error: "Format de numéro invalide" };
    else if (rej) return { ok: false, registered17: false, permanent: true, error: "17TRACK refuse ce numéro (" + (rej.message || rej.code) + ")" };
  }
  const d = await post17(key, "gettrackinfo", [{ number }]);
  const acc = d.accepted?.[0];
  if (!acc) {
    const rej = d.rejected?.[0]?.error;
    if (rej?.code === -18019909 || !rej) return { ok: true, registered17: registered, source: "17track", status: "pending", statusText: STATUS_TEXT.pending, events: [] };
    return { ok: false, registered17: registered, error: rej.message || "Suivi indisponible" };
  }
  return { ok: true, registered17: registered, source: "17track", ...normalize17(acc.track_info, null) };
}

// ---------- La Poste (Colissimo, Chronopost, courrier suivi) ----------
function laposteStatus(shipment, events) {
  const last = (events[0]?.text || "").toLowerCase();
  if (shipment.isFinal && (shipment.deliveryDate || /livr/.test(last))) return "Delivered";
  if (/est livr|a été livr|remis au destinataire|distribu/.test(last)) return "Delivered";
  if (/en cours de livraison|en livraison|livreur/.test(last)) return "OutForDelivery";
  if (/disponible|point de retrait|bureau de poste|consigne|en instance|attend d'être retiré/.test(last)) return "AvailableForPickup";
  if (/n'a pas pu être livr|absent|échec|adresse (incorrecte|incomplète)/.test(last)) return "DeliveryFailure";
  if (/retour|retourné|anomalie|incident|bloqu/.test(last)) return "Exception";
  if (/prêt à être expédié|attend d'être remis|en préparation/.test(last)) return "InfoReceived";
  return events.length ? "InTransit" : "pending";
}

function normalizeLaPoste(j) {
  const s = j.shipment || {};
  const events = (Array.isArray(s.event) ? s.event : [])
    .map((e) => ({ date: e.date || null, text: e.label || e.shortLabel || e.code || "", location: e.siteName || e.location || "" }))
    .sort(byDateDesc);
  const status = laposteStatus(s, events);
  // Date prévue : estimDate, sinon l'étape 5 de la frise (« prévue le … »)
  const planned = s.estimDate || (Array.isArray(s.timeline) ? s.timeline.find((t) => t.id === 5 && t.date && !t.status)?.date : null);
  return {
    status,
    statusText: STATUS_TEXT[status],
    events: dedupe(events).slice(0, 60),
    eta: status !== "Delivered" && planned ? makeEta(planned, null, "La Poste") : null,
    deliveredAt: status === "Delivered" ? s.deliveryDate || events[0]?.date || null : null,
    carrierName: s.product ? `La Poste · ${s.product}` : "La Poste",
  };
}

async function trackLaPoste(key, parcel) {
  const r = await fetch(`${API_LAPOSTE}/${encodeURIComponent(parcel.number)}?lang=fr_FR`, {
    headers: { "X-Okapi-Key": key, Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  let j = null;
  try {
    j = await r.json();
  } catch {}
  if (r.status === 401 || r.status === 403) throw new Error("Clé La Poste refusée");
  if (r.status === 404 || j?.returnCode === 404) return { ok: false, notFound: true, error: "Numéro inconnu de La Poste" };
  if (r.status === 429) throw new Error("La Poste : trop de requêtes, nouvel essai plus tard");
  if (!r.ok && r.status !== 207) throw new Error(j?.returnMessage || j?.message || `La Poste a répondu ${r.status}`);
  if (!j?.shipment) return { ok: false, error: j?.returnMessage || "Réponse La Poste inattendue" };
  return { ok: true, source: "laposte", ...normalizeLaPoste(j) };
}

// ---------- Clés ----------
function setupTracking({ userDataDir }) {
  const file = path.join(userDataDir, "tracking.json");
  let keys = {};
  try {
    keys = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {}
  const save = () => fs.writeFileSync(file, JSON.stringify(keys, null, 2));
  const mask = (k) => (k ? "•••• " + k.slice(-4) : "");

  ipcMain.handle("carnet:tracking-keys", () => ({ k17: mask(keys.k17), laposte: mask(keys.laposte) }));

  ipcMain.handle("carnet:tracking-set-key", (_e, which, value) => {
    if (which !== "k17" && which !== "laposte") return false;
    const v = String(value || "").trim();
    if (v) keys[which] = v;
    else delete keys[which];
    save();
    return true;
  });

  ipcMain.handle("carnet:tracking-test", async (_e, which) => {
    try {
      if (which === "k17") {
        if (!keys.k17) return { ok: false, error: "Aucune clé" };
        const r = await fetch(`${API_17}/getquota`, { method: "POST", headers: { "17token": keys.k17, "Content-Type": "application/json" }, body: "[]", signal: AbortSignal.timeout(15000) });
        if (r.status === 401) return { ok: false, error: "Clé refusée par 17TRACK" };
        const j = await r.json();
        const q = j.data?.quota_remain ?? j.data?.accepted?.[0]?.quota_remain;
        return j.code === 0 ? { ok: true, info: q !== undefined ? `${q} numéros restants` : "" } : { ok: false, error: j.data?.errors?.[0]?.message || "Erreur 17TRACK" };
      }
      if (which === "laposte") {
        if (!keys.laposte) return { ok: false, error: "Aucune clé" };
        const r = await fetch(`${API_LAPOSTE}/6A00000000000?lang=fr_FR`, { headers: { "X-Okapi-Key": keys.laposte, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        if (r.status === 401 || r.status === 403) return { ok: false, error: "Clé refusée par La Poste" };
        return { ok: true, info: "" }; // 404 (numéro bidon) = clé acceptée
      }
    } catch (e) {
      return { ok: false, error: "Pas de réponse : " + e.message };
    }
    return { ok: false, error: "?" };
  });

  ipcMain.handle("carnet:track", async (_e, parcel) => {
    const carrier = detectCarrier(parcel.number);
    const base = { carrierId: carrier.id, carrierName: carrier.name };
    try {
      // La Poste d'abord pour ses numéros (gratuit, sans quota), 17TRACK pour tout le reste
      if (keys.laposte && carrier.id === "laposte") {
        const r = await trackLaPoste(keys.laposte, parcel);
        if (r.ok || !keys.k17) return { ...base, ...r };
      }
      if (keys.k17) return { ...base, ...(await track17(keys.k17, parcel)) };
      return { ...base, ok: false, noKey: true, error: "Aucune clé de suivi configurée sur le PC" };
    } catch (e) {
      return { ...base, ok: false, error: e.message || String(e) };
    }
  });
}

module.exports = { setupTracking, detectCarrier, normalize17, normalizeLaPoste, makeEta, STATUS_TEXT };
