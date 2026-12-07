import { isNative } from "../store/sync";

/** Enregistre / partage un fichier. Sur Android on passe par le menu de partage. */
export async function saveFile(name: string, data: string | Uint8Array, mime: string) {
  if (isNative) {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    const base64 = typeof data === "string" ? toBase64(new TextEncoder().encode(data)) : toBase64(data);
    const res = await Filesystem.writeFile({ path: name, data: base64, directory: Directory.Cache });
    await Share.share({ title: name, url: res.uri, dialogTitle: "Enregistrer ou partager" });
    return;
  }
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function toBase64(bytes: Uint8Array) {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

function readAsDataURL(file: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

/**
 * Les fichiers sont stockés directement dans le document (pour fonctionner hors-ligne
 * et se synchroniser avec le reste). Les images sont redimensionnées pour rester légères.
 */
export async function fileToStorableUrl(file: File, maxSide = 1600): Promise<string> {
  if (file.type.startsWith("image/") && !file.type.includes("gif") && !file.type.includes("svg")) {
    const url = await readAsDataURL(file);
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const hasAlpha = file.type.includes("png") || file.type.includes("webp");
    const out = canvas.toDataURL(hasAlpha ? "image/webp" : "image/jpeg", 0.85);
    return out.length < url.length ? out : url;
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("Fichier trop volumineux (15 Mo max) : il serait copié sur chaque appareil.");
  }
  return readAsDataURL(file);
}

export function slugify(s: string) {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "page"
  );
}
